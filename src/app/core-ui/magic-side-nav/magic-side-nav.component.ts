import { TaskMultiDragService } from '../../features/tasks/task-multi-drag.service';
/* eslint-disable @typescript-eslint/naming-convention */
import {
  afterNextRender,
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  Injector,
  input,
  linkedSignal,
  OnDestroy,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RouterModule } from '@angular/router';
import { NavItemComponent } from './nav-item/nav-item.component';
import { NavListTreeComponent } from './nav-list/nav-list-tree.component';
import { NavItem } from './magic-side-nav.model';
import { LS } from '../../core/persistence/storage-keys.const';
import { MagicNavConfigService } from './magic-nav-config.service';
import { lsSetItem, readBoolLS, readNumberLSBounded } from '../../util/ls-util';
import { getPointerPosition } from '../../util/get-pointer-position';
import { MatMenuModule } from '@angular/material/menu';
import { NavMatMenuComponent } from './nav-mat-menu/nav-mat-menu.component';
import { TaskService } from '../../features/tasks/task.service';
import { LayoutService } from '../layout/layout.service';
import { magicSideNavAnimations } from './magic-side-nav.animations';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map, take } from 'rxjs/operators';
import { Subscription } from 'rxjs';
import { TaskExternalDragService } from '../../features/tasks/task-external-drag.service';
import { Log } from '../../core/log';
import { TODAY_TAG } from '../../features/tag/tag.const';
import { DragDropRegistry } from '@angular/cdk/drag-drop';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { WorkContextType } from '../../features/work-context/work-context.model';
import { HISTORY_STATE } from '../../app.constants';
import { SwipeDirective } from '../../ui/swipe-gesture/swipe.directive';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { IS_MAC } from '../../util/is-mac';
import { isTouchActive } from '../../util/input-intent';

// 56px = 24px icon + 16px (var(--s2)) padding on each side, so the left-aligned
// nav icons sit centered in the collapsed rail.
const COLLAPSED_WIDTH = 56;
const FOCUS_DELAY_MS = 10;
const INITIAL_ENTER_ANIMATION_DURATION_MS = 425;
// `--transition-duration-l` (320ms) plus a 50ms buffer — the duration the panel
// animates its width over (`--sidenav-transition-duration` in the stylesheet).
// The timeout is a fixed timer rather than a `transitionend` listener, so the
// buffer is what keeps it from firing before the width has settled and clipping
// the last of the collapse; the two numbers have to move together.
const SIDENAV_WIDTH_ANIMATION_DURATION_MS = 370;
/** Where requestIdleCallback is missing (iOS WKWebView): after boot settles. */
const MOBILE_NAV_PRERENDER_FALLBACK_DELAY_MS = 2000;

@Component({
  selector: 'magic-side-nav',
  standalone: true,
  imports: [
    RouterModule,
    NavItemComponent,
    NavListTreeComponent,
    MatMenuModule,
    NavMatMenuComponent,
    SwipeDirective,
    CdkTrapFocus,
    TranslatePipe,
  ],
  templateUrl: './magic-side-nav.component.html',
  styleUrl: './magic-side-nav.component.scss',
  host: {
    '[style.width.px]': 'hostWidthSignal()',
    '[class.animate]': 'animateWidth()',
    '[class.initial-shell-enter]': 'playInitialShellEnter()',
    '[class.initial-enter]': 'playInitialEnter()',
    '[class.initializing]': '!areTransitionsReady()',
    '[class.resizing]': 'isResizing()',
  },
  animations: magicSideNavAnimations,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MagicSideNavComponent implements OnDestroy, AfterViewInit {
  private readonly _globalConfig = inject(GlobalConfigService);
  readonly searchShortcut = computed(() => {
    const combo = this._globalConfig.cfg()?.keyboard?.showSearchBar;
    return IS_MAC && combo === 'Ctrl+F' ? '⌘F / Ctrl+F' : combo;
  });
  readonly navigationItems = computed(() => {
    const isMobile = this.isMobile();
    const isListed = (item: NavItem): boolean =>
      isMobile ? !item.desktopOnly : !item.mobileOnly;
    const items = this.config()
      .items.filter(isListed)
      .map((item) =>
        item.type === 'menu'
          ? { ...item, children: item.children.filter(isListed) }
          : item,
      );
    const ordered = [
      ...items.filter((item) => item.id === 'search'),
      ...items.filter((item) => item.id !== 'search'),
    ];
    // Hiding rows can leave a separator first or beside another one.
    const tidy: NavItem[] = [];
    for (const item of ordered) {
      const previous = tidy[tidy.length - 1];
      if (item.type === 'separator') {
        if (!previous) {
          continue;
        }
        if (previous.type === 'separator') {
          tidy.pop();
        }
      }
      tidy.push(item);
    }
    while (tidy[tidy.length - 1]?.type === 'separator') {
      tidy.pop();
    }
    return tidy;
  });
  /**
   * The phone drawer keeps Help and Settings in a footer that stays on screen, so they
   * are not at the end of a scroll that runs to 1,100px and more.
   */
  readonly footerItems = computed(() =>
    this.isMobile() ? this.navigationItems().filter((item) => item.pinBottom) : [],
  );
  /** What scrolls: every row on desktop, every row but the footer's on the phone. */
  readonly listItems = computed(() => {
    const items = this.navigationItems();
    if (!this.isMobile()) {
      return items;
    }
    const body = items.filter((item) => !item.pinBottom);
    // The separator that sat above the footer rows has nothing left to separate.
    while (body[body.length - 1]?.type === 'separator') {
      body.pop();
    }
    return body;
  });

  private readonly _elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _injector = inject(Injector);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _sideNavConfigService = inject(MagicNavConfigService);
  private readonly _taskService = inject(TaskService);
  private readonly _layoutService = inject(LayoutService);
  private readonly _dataInitStateService = inject(DataInitStateService);
  private readonly _router = inject(Router);
  private _dragDropRegistry = inject(DragDropRegistry);
  private _multiDrag = inject(TaskMultiDragService);
  private _externalDragService = inject(TaskExternalDragService);
  private _pointerUpSubscription: Subscription | null = null;

  // Use service's computed signal directly
  readonly config = this._sideNavConfigService.navConfig;
  private readonly _isDataLoaded = toSignal(
    this._dataInitStateService.isAllDataLoadedInitially$,
    { initialValue: false },
  );
  readonly isDataLoaded = computed(
    () => this._isDataLoaded() && this._sideNavConfigService.areInitialTreesReady(),
  );
  readonly WorkContextType = WorkContextType;
  readonly T = T;
  /** The phone shell: the nav is the full-screen drawer behind Browse. */
  readonly isMobile = this._layoutService.isXs;
  /**
   * Below 960px (and from 600px up, where the nav is not the drawer) the nav is the 56px
   * rail, whatever the saved choice says. An expanded 260px panel next to a page that
   * is already under 700px wide leaves a list column too narrow to read.
   */
  readonly isCompactShell = this._layoutService.isCompactShell;
  private readonly _initialState = this._getInitialState();

  activeWorkContextId = input<string | null>(null);

  // The active work context stays set while another page (Planner, Search...)
  // is open, so its row is only marked current on the context's own pages:
  // its task list and its worklog, history and metrics pages alike.
  private readonly _isOnWorkContextRoute = toSignal(
    this._router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => /^\/(project|tag)\//.test(event.urlAfterRedirects)),
    ),
    { initialValue: /^\/(project|tag)\//.test(this._router.url) },
  );
  readonly currentWorkContextId = computed(() =>
    this._isOnWorkContextRoute() ? this.activeWorkContextId() : null,
  );

  // Externally controlled mobile overlay visibility
  mobileVisibleChange = output<boolean>();

  /**
   * The saved expanded/collapsed choice (`SUP_NAV_SIDEBAR_EXPANDED`). Only the user's own
   * toggle or drag changes it: the rail that the compact shell forces never does, so
   * the choice is back when the window grows again.
   */
  isFullMode = signal(this._initialState.isFullMode);
  /** The user opened the rail in the compact shell. Not saved; reset on entering it. */
  private readonly _isExpandedInCompact = signal(false);
  /** What is on screen in the desktop shell: the saved choice, or the compact rail. */
  readonly isExpanded = computed(() =>
    this.isCompactShell() ? this._isExpandedInCompact() : this.isFullMode(),
  );
  showMobileMenuOverlay = signal(false);
  /** One first-use line in the open phone drawer: the row menus open on a long press. */
  readonly isRowMenuHintShown = signal(false);
  readonly isMobileNavOpen = computed(
    () => this.isMobile() && this.showMobileMenuOverlay(),
  );
  // Set once the main thread is idle after the nav data has loaded.
  private readonly _isIdlePrerendered = signal(false);
  // Sticky: once rendered, the mobile drawer is hidden rather than destroyed, so
  // later opens skip rebuilding every nav row (#10820). Boot skips it, but it is
  // built hidden while idle afterwards: otherwise the first tap after each app
  // start creates every row inside the tap (#10820).
  readonly isMobileNavRendered = linkedSignal<boolean, boolean>({
    source: () => this.isMobileNavOpen() || this._isIdlePrerendered(),
    computation: (isRendered, previous) => isRendered || !!previous?.value,
  });
  // True during the drawer's enter animation. Swipe is off so the touch from the
  // toggle button is not captured as a swipe, and taps are ignored so repeated
  // taps on a slow device do not hit the drawer row that slid under the
  // finger (#10820: "Create New Tag" opened instead).
  isOpeningMobileNav = signal(false);
  private _focusBeforeMobileNavOpen: HTMLElement | null = null;

  // Animate only for compactMode/fullMode toggle
  animateWidth = signal(false);
  areTransitionsReady = signal(false);
  playInitialShellEnter = signal(false);
  playInitialEnter = signal(false);
  private _hasPlayedInitialShellEnter = false;
  private _hasPlayedInitialEnter = false;
  private _animateTimeoutId: number | null = null;
  private _initialShellEnterTimeoutId: number | null = null;
  private _initialEnterTimeoutId: number | null = null;

  // Resize functionality
  currentWidth = signal(this._initialState.currentWidth);
  // Use values directly from config for min/max/thresholds
  isResizing = signal(false);
  startX = signal(0);
  startWidth = signal(0);

  // Computed values
  sidenavWidth = computed(() => {
    // The phone drawer is full screen: its width comes from the stylesheet.
    if (this.isMobile()) return null;
    if (!this.isExpanded()) return COLLAPSED_WIDTH;
    return this.currentWidth();
  });

  // Host width as computed signal: don't reserve space on mobile overlay
  readonly hostWidthSignal = computed(() => (this.isMobile() ? 0 : this.sidenavWidth()));

  // Commonly used derived state for template readability
  readonly showText = computed(() => this.isExpanded() || this.isMobile());

  // Keep stable references for event listeners to ensure proper cleanup
  private readonly _onDrag: (event: MouseEvent) => void = (event: MouseEvent) =>
    this._handleDrag(event);
  private readonly _onDragEnd: () => void = () => this._handleDragEnd();

  constructor() {
    // The drawer exists only in the phone shell: it starts closed when the layout enters
    // it, and is closed (with its history entry) when the layout leaves it.
    let wasMobile = this.isMobile();
    effect(() => {
      const isMobile = this.isMobile();
      if (isMobile !== wasMobile) {
        untracked(() => this._closeDrawerForLayoutChange(wasMobile && !isMobile));
      }
      wasMobile = isMobile;
    });

    // The rail the compact shell forces is the default there: an expansion the user asked
    // for in one stretch of the compact range does not follow them back into it.
    effect(() => {
      if (this.isCompactShell()) {
        untracked(() => this._isExpandedInCompact.set(false));
      }
    });

    // Emit mobile visible changes to parent while in mobile mode
    effect(() => {
      if (this.isMobile()) {
        this.mobileVisibleChange.emit(this.showMobileMenuOverlay());
      }
    });

    // Project and tag menus open on a long press, which nothing on screen says: the first
    // time the drawer opens on touch, one line does. Remembered on this device only.
    effect(() => {
      const isOpen = this.isMobile() && this.showMobileMenuOverlay();
      untracked(() => this._syncRowMenuHint(isOpen));
    });

    effect((onCleanup) => {
      if (!this.isMobile() || !this.isDataLoaded() || this.isMobileNavRendered()) {
        return;
      }
      const prerender = (): void => this._isIdlePrerendered.set(true);
      if (typeof requestIdleCallback === 'function') {
        const handle = requestIdleCallback(prerender);
        onCleanup(() => cancelIdleCallback(handle));
      } else {
        const handle = window.setTimeout(
          prerender,
          MOBILE_NAV_PRERENDER_FALLBACK_DELAY_MS,
        );
        onCleanup(() => window.clearTimeout(handle));
      }
    });

    // Lets app-level overlays (onboarding tips) step aside while the menu is open.
    effect(() => {
      this._layoutService.isMobileSideNavOpen.set(
        this.isMobile() && this.showMobileMenuOverlay(),
      );
    });

    // The drawer is no longer destroyed on close, so the focus trap does not
    // restore focus by itself; hand it back to where it was before opening.
    effect(() => {
      const isOpen = this.isMobileNavOpen();
      untracked(() => {
        if (isOpen) {
          this._focusBeforeMobileNavOpen = document.activeElement as HTMLElement | null;
          return;
        }
        const previous = this._focusBeforeMobileNavOpen;
        this._focusBeforeMobileNavOpen = null;
        // Resized to desktop: the drawer became the regular nav, keep focus there.
        if (!this.isMobile()) return;
        const active = document.activeElement as HTMLElement | null;
        if (active && this._elementRef.nativeElement.contains(active)) {
          // Blur first: with no focusable opener, focus would stay on a hidden row.
          active.blur();
          previous?.focus();
        }
      });
    });

    // Sync history state with mobile menu visibility status
    effect(() => {
      this.syncMobileNavHistory(this.showMobileMenuOverlay());
    });

    effect(() => {
      const isFullMode = this.isFullMode();
      if (!this.isMobile()) {
        lsSetItem(LS.NAV_SIDEBAR_EXPANDED, isFullMode.toString());
      }
    });

    effect(() => {
      const width = this.currentWidth();
      if (!this.isMobile()) {
        lsSetItem(LS.NAV_SIDEBAR_WIDTH, width.toString());
      }
    });

    // LayoutService is root-provided and outlives this component, which is
    // destroyed and rebuilt when focus mode opens/closes. Only presses made
    // after construction count, otherwise the last one replays on every rebuild.
    const initialFocusTrigger = untracked(() =>
      this._layoutService.focusSideNavTrigger(),
    );
    const initialModeTrigger = untracked(() =>
      this._layoutService.toggleSideNavModeTrigger(),
    );

    // Listen for focus trigger from LayoutService
    effect(() => {
      const trigger = this._layoutService.focusSideNavTrigger();
      if (trigger > initialFocusTrigger) {
        // Small delay to ensure DOM is ready
        window.setTimeout(() => {
          this.toggleNavFocus();
        });
      }
    });

    effect(() => {
      const trigger = this._layoutService.toggleSideNavModeTrigger();
      if (trigger > initialModeTrigger) {
        untracked(() => {
          if (!this.isMobile()) this.toggleSideNavMode();
        });
      }
    });

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        this.areTransitionsReady.set(true);
      });
    });

    effect(() => {
      if (
        this._hasPlayedInitialShellEnter ||
        !this.areTransitionsReady() ||
        this.playInitialShellEnter() ||
        this._initialShellEnterTimeoutId != null
      ) {
        return;
      }

      this._hasPlayedInitialShellEnter = true;
      this.playInitialShellEnter.set(true);
      this._initialShellEnterTimeoutId = window.setTimeout(() => {
        this.playInitialShellEnter.set(false);
        this._initialShellEnterTimeoutId = null;
      }, INITIAL_ENTER_ANIMATION_DURATION_MS);
    });

    effect(() => {
      if (
        this._hasPlayedInitialEnter ||
        !this.areTransitionsReady() ||
        !this.isDataLoaded() ||
        this.playInitialEnter() ||
        this._initialEnterTimeoutId != null
      ) {
        return;
      }

      this._hasPlayedInitialEnter = true;
      this.playInitialEnter.set(true);
      this._initialEnterTimeoutId = window.setTimeout(() => {
        this.playInitialEnter.set(false);
        this._initialEnterTimeoutId = null;
      }, INITIAL_ENTER_ANIMATION_DURATION_MS);
    });

    this._router.events
      .pipe(
        filter((event): event is NavigationStart => event instanceof NavigationStart),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe(() => {
        if (this.isMobile() && this.showMobileMenuOverlay()) {
          // Closing for a route change must not call history.back() and cancel it.
          const state = { ...window.history.state };
          delete state[HISTORY_STATE.MOBILE_NAVIGATION];
          window.history.replaceState(state, '');
          this.showMobileMenuOverlay.set(false);
        }
      });
  }

  ngOnDestroy(): void {
    if (this._animateTimeoutId != null) {
      window.clearTimeout(this._animateTimeoutId);
      this._animateTimeoutId = null;
    }

    if (this._initialShellEnterTimeoutId != null) {
      window.clearTimeout(this._initialShellEnterTimeoutId);
      this._initialShellEnterTimeoutId = null;
    }

    if (this._initialEnterTimeoutId != null) {
      window.clearTimeout(this._initialEnterTimeoutId);
      this._initialEnterTimeoutId = null;
    }

    if (this._pointerUpSubscription) {
      this._pointerUpSubscription.unsubscribe();
      this._pointerUpSubscription = null;
    }
  }

  ngAfterViewInit(): void {
    // Listen for global pointer releases while a drag is active
    this._pointerUpSubscription = this._dragDropRegistry.pointerUp.subscribe((event) => {
      this._handlePointerUp(event);
    });
  }

  onNavKeyDown(event: KeyboardEvent): void {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      this._handleArrowNavigation(event);
    } else if (event.key === 'Escape') {
      this._handleEscapeKey(event);
    }
  }

  private _getInitialState(): {
    currentWidth: number;
    isFullMode: boolean;
  } {
    const config = this.config();

    // Read whatever the layout is at construction. A phone that starts in portrait used
    // to take the defaults here and never look again, so rotating it to landscape showed
    // the default width instead of the saved one (and, being saved, replaced it).
    return {
      currentWidth:
        readNumberLSBounded(LS.NAV_SIDEBAR_WIDTH, config.minWidth, config.maxWidth) ??
        config.defaultWidth,
      isFullMode: readBoolLS(LS.NAV_SIDEBAR_EXPANDED, config.fullModeByDefault),
    };
  }

  toggleMobileNav(): void {
    // A second toggle while the drawer slides in is a repeated tap, not a
    // request to close. Closed by any other path (back, route, item), the
    // next tap opens it again.
    // shortcut: an earlier open's timer may end a quick reopen's guard early —
    // track and clear the timer if that ever shows up as a misfire.
    if (this.isOpeningMobileNav() && this.showMobileMenuOverlay()) return;
    const isOpening = !this.showMobileMenuOverlay();
    this.showMobileMenuOverlay.update((show) => !show);

    if (isOpening && this.isMobile()) {
      this.isOpeningMobileNav.set(true);
      // Count from the render that starts the slide-in: a slow first render
      // would otherwise use up the window before the drawer moves.
      afterNextRender(
        () => {
          window.setTimeout(() => {
            this.isOpeningMobileNav.set(false);
          }, 300); // Match animation duration (225ms) + buffer
        },
        { injector: this._injector },
      );
    }
  }

  onMobileNavSwipeRight(): void {
    if (this.isMobile() && this.showMobileMenuOverlay()) {
      this.toggleMobileNav();
    }
  }

  /** Handle "back" button to hide mobile menu overlay */
  @HostListener('window:popstate') onBack(): void {
    // Bypasses the opening guard: a swallowed back would lose the history entry.
    if (this.isMobile() && this.showMobileMenuOverlay()) {
      this.showMobileMenuOverlay.set(false);
    }
  }

  /** Synchronize window history state with the visibility of the mobile menu overlay */
  syncMobileNavHistory(isVisible: boolean): void {
    if (!this.isMobile()) return;

    const historyState = window.history.state?.[HISTORY_STATE.MOBILE_NAVIGATION];
    const hasState = historyState !== undefined;

    // Mobile menu is hidden and already no state in history - nothing to do
    if (!isVisible && !hasState) return;

    // Mobile menu is visible - update history state
    if (isVisible) {
      const args = { state: { [HISTORY_STATE.MOBILE_NAVIGATION]: true }, title: '' };
      if (!hasState) window.history.pushState(args.state, args.title);
      else window.history.replaceState(args.state, args.title);
    }

    // Mobile menu is hidden but still has state in history - restore it.
    // Not while a navigation is in flight (e.g. a nav tap closed the menu): the
    // popstate would cancel that navigation and drop the tap. The leftover
    // entry costs one extra back press.
    else if (!this._router.currentNavigation()) window.history.back();
  }

  toggleSideNavMode(): void {
    this._enableWidthAnimation();
    if (this.isCompactShell()) {
      // Opens or closes the rail for now; the saved choice stays as it was.
      this._isExpandedInCompact.update((isExpanded) => !isExpanded);
      return;
    }
    const newFullMode = !this.isFullMode();
    this.isFullMode.set(newFullMode);
  }

  /** Shows the hint on the first open of the drawer under touch, and never again. */
  private _syncRowMenuHint(isDrawerOpen: boolean, isTouch = isTouchActive()): void {
    if (!isDrawerOpen) {
      this.isRowMenuHintShown.set(false);
      return;
    }
    // Nothing to long-press without a project or a tag.
    const hasRows =
      this._sideNavConfigService.hasAnyProjects() ||
      this._sideNavConfigService.hasAnyTags();
    if (isTouch && hasRows && !readBoolLS(LS.NAV_ROW_MENU_HINT_SEEN, false)) {
      this.isRowMenuHintShown.set(true);
      lsSetItem(LS.NAV_ROW_MENU_HINT_SEEN, true);
    }
  }

  /**
   * Closes the drawer when the layout changes under it (rotation, resize, folding).
   * Leaving the phone shell also pops the history entry the open drawer pushed:
   * `syncMobileNavHistory` only runs for the phone shell, so nothing else would, and
   * the next Back would be spent on a page that looks the same.
   */
  private _closeDrawerForLayoutChange(isLeavingMobile: boolean): void {
    this.showMobileMenuOverlay.set(false);
    if (
      isLeavingMobile &&
      window.history.state?.[HISTORY_STATE.MOBILE_NAVIGATION] !== undefined
    ) {
      window.history.back();
    }
  }

  isGroupExpanded(item: NavItem): boolean {
    // Use the service as the source of truth for all expansion state
    if (item.id === 'projects') {
      return this._sideNavConfigService.isProjectsExpanded();
    } else if (item.id === 'tags') {
      return this._sideNavConfigService.isTagsExpanded();
    }
    // For other groups, default to expanded (or extend service to manage all groups)
    return true;
  }

  onItemClick(item: NavItem): void {
    if (item.type === 'tree') {
      // All groups now handled consistently through service
      if (item.action) {
        item.action();
      }
      return;
    }

    // Single dispatcher for everything but tree items
    this._sideNavConfigService.onNavItemClick(item);

    if (this.isMobile()) {
      this.showMobileMenuOverlay.set(false);
    }
  }

  // Resize functionality
  onResizeStart(event: MouseEvent): void {
    // The compact shell has a fixed rail: dragging it would change the saved width
    // and choice from a layout that is not showing them.
    if (!this.config().resizable || this.isMobile() || this.isCompactShell()) return;

    this.isResizing.set(true);
    this._layoutService.isPanelResizing.set(true);
    this.startX.set(event.clientX);
    this.startWidth.set(this.isFullMode() ? this.currentWidth() : COLLAPSED_WIDTH);

    document.addEventListener('mousemove', this._onDrag);
    document.addEventListener('mouseup', this._onDragEnd);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    event.preventDefault();
  }

  private _handleDrag(event: MouseEvent): void {
    if (!this.isResizing()) return;

    const deltaX =
      // this.config().position === 'right'
      //   ? this.startX() - event.clientX
      event.clientX - this.startX();

    const potentialWidth = this.startWidth() + deltaX;
    const { collapseThreshold, expandThreshold, minWidth, maxWidth } = this.config();

    // Handle seamless mode transitions
    if (this.isFullMode()) {
      // Currently fullMode - check for compactMode threshold
      if (potentialWidth < collapseThreshold) {
        // Auto-switch to compactMode without releasing mouse
        this.isFullMode.set(false);

        // Reset starting point for continued dragging from compactMode state
        this.startWidth.set(COLLAPSED_WIDTH);
        this.startX.set(event.clientX);

        return;
      }

      // Normal resize when fullMode
      const newWidth = Math.max(minWidth, Math.min(maxWidth, potentialWidth));
      this.currentWidth.set(newWidth);
    } else {
      // Currently compactMode - check for fullMode threshold
      const compactModeWidth = COLLAPSED_WIDTH;
      const draggedWidth = compactModeWidth + deltaX;

      if (draggedWidth > expandThreshold) {
        // Auto-switch to fullMode without releasing mouse
        this.isFullMode.set(true);
        const newWidth = expandThreshold + 20; // Start slightly beyond threshold
        this.currentWidth.set(newWidth);

        // Reset starting point for continued dragging from fullMode state
        this.startWidth.set(this.currentWidth());
        this.startX.set(event.clientX);

        return;
      }
    }
  }

  private _handleDragEnd(): void {
    if (!this.isResizing()) return;

    this.isResizing.set(false);
    this._layoutService.isPanelResizing.set(false);
    document.removeEventListener('mousemove', this._onDrag);
    document.removeEventListener('mouseup', this._onDragEnd);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // Final width already persisted continuously; no-op here
  }

  private _enableWidthAnimation(): void {
    if (this._animateTimeoutId != null) {
      window.clearTimeout(this._animateTimeoutId);
      this._animateTimeoutId = null;
    }
    this.animateWidth.set(true);
    // Slightly longer than --sidenav-transition-duration to ensure cleanup runs
    // after the width has settled instead of cutting it short
    this._animateTimeoutId = window.setTimeout(() => {
      this.animateWidth.set(false);
      this._animateTimeoutId = null;
    }, SIDENAV_WIDTH_ANIMATION_DURATION_MS);
  }

  private _handleArrowNavigation(event: KeyboardEvent): void {
    // Get all focusable elements in the nav
    const focusableElements = this._getFocusableNavElements();

    if (focusableElements.length === 0) {
      return;
    }

    const activeElement = document.activeElement as HTMLElement;
    const currentIndex = focusableElements.indexOf(activeElement);

    event.preventDefault();
    event.stopPropagation();

    let nextIndex: number;
    if (currentIndex === -1) {
      // No nav element focused, focus first element
      nextIndex = 0;
    } else if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % focusableElements.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex = currentIndex === 0 ? focusableElements.length - 1 : currentIndex - 1;
    } else {
      return;
    }

    focusableElements[nextIndex]?.focus();
  }

  private _getFocusableNavElements(): HTMLElement[] {
    const nav = document.querySelector('.nav-sidenav');
    if (!nav) {
      return [];
    }

    // Get the sidenav toggle button first (if visible)
    const toggleButton = nav.querySelector('.mode-toggle') as HTMLElement;
    const focusableElements: HTMLElement[] = [];

    if (toggleButton) {
      const styles = window.getComputedStyle(toggleButton);
      if (styles.display !== 'none' && styles.visibility !== 'hidden') {
        toggleButton.setAttribute('tabindex', '0');
        focusableElements.push(toggleButton);
      }
    }

    // Get all nav-link elements (these are the actual clickable items)
    // Also get any mat-menu-item elements which are used for nav items
    const selector = '.nav-link, [mat-menu-item]';
    const allElements = Array.from(nav.querySelectorAll(selector)) as HTMLElement[];

    // Filter to only get elements within the nav-list
    const navList = nav.querySelector('.nav-list');
    if (!navList) {
      return focusableElements; // Return just the toggle if no nav list
    }

    const navListElements = allElements.filter((el) => {
      // Make sure the element is inside nav-list
      const isInNavList = navList.contains(el);

      // Check if it's actually interactive (button or link)
      const tagName = el.tagName.toLowerCase();
      const isInteractive = tagName === 'button' || tagName === 'a';

      // Check visibility
      const styles = window.getComputedStyle(el);
      const isVisible =
        styles.display !== 'none' &&
        styles.visibility !== 'hidden' &&
        styles.opacity !== '0';

      // Exclude settings buttons and other non-navigation buttons
      const isSettingsBtn = el.classList.contains('additional-btn');

      return isInNavList && isInteractive && isVisible && !isSettingsBtn;
    });

    // Set tabindex on nav list elements to make them focusable
    navListElements.forEach((el) => {
      if (!el.hasAttribute('tabindex') || el.getAttribute('tabindex') === '-1') {
        el.setAttribute('tabindex', '0');
      }
    });

    // Combine toggle button (if present) with nav list elements
    const allFocusable = [...focusableElements, ...navListElements];

    return allFocusable;
  }

  private _handleEscapeKey(event: KeyboardEvent): void {
    // Unfocus any currently focused navigation element
    const activeElement = document.activeElement as HTMLElement;
    const navSidebar = document.querySelector('.nav-sidenav');

    // Check if the currently focused element is within the navigation
    if (navSidebar && navSidebar.contains(activeElement)) {
      event.preventDefault();
      event.stopPropagation();

      if (this.isMobile() && this.showMobileMenuOverlay()) {
        this.showMobileMenuOverlay.set(false);
        return;
      }

      this._unfocusNavAndFocusTask();
    }
  }

  private _unfocusNavAndFocusTask(): void {
    const activeElement = document.activeElement as HTMLElement;
    if (activeElement?.blur) {
      activeElement.blur();
    }
    setTimeout(() => {
      this._taskService.focusFirstTaskIfVisible();
    }, FOCUS_DELAY_MS);
  }

  // Public method to toggle nav focus (for keyboard shortcuts)
  toggleNavFocus(): void {
    // Check if any nav element is currently focused
    const activeElement = document.activeElement as HTMLElement;
    const navSidebar = document.querySelector('.nav-sidenav');
    const isNavFocused = navSidebar && navSidebar.contains(activeElement);

    // If on mobile
    if (this.isMobile()) {
      if (this.showMobileMenuOverlay()) {
        // If mobile overlay is open and nav is focused, close it
        if (isNavFocused) {
          this.showMobileMenuOverlay.set(false);
          this._unfocusNavAndFocusTask();
        } else {
          // Mobile overlay is open but nav not focused, focus it
          this._focusFirstNavElement();
        }
      } else {
        // Mobile overlay is closed, open it and focus
        this.showMobileMenuOverlay.set(true);
        setTimeout(() => {
          this._focusFirstNavElement();
        });
      }
      return;
    }

    // Desktop behavior: toggle focus
    if (isNavFocused) {
      // Nav is already focused, unfocus it
      this._unfocusNavAndFocusTask();
    } else {
      // Nav is not focused, focus it
      this._focusFirstNavElement();
    }
  }

  private _focusFirstNavElement(): void {
    const focusableElements = this._getFocusableNavElements();
    if (focusableElements.length > 0) {
      focusableElements[0].focus();
    }
  }

  private _handlePointerUp(event: MouseEvent | TouchEvent): void {
    const ids = [...this._multiDrag.ids()];
    if (ids.length > 1) {
      if (this._multiDrag.isCancelled()) return;
      const position = getPointerPosition(event);
      const projectId = position
        ? document
            .elementFromPoint(position.x, position.y)
            ?.closest('nav-item[data-project-id]')
            ?.getAttribute('data-project-id')
        : null;
      if (projectId) {
        this._externalDragService.setCancelNextDrop(true);
        this._externalDragService
          .activeDragRef()
          ?.ended.pipe(take(1))
          .subscribe(() => {
            void this._multiDrag.moveToProject(projectId, ids);
          });
      }
      return;
    }
    const draggedTask = this._externalDragService.activeTask();

    // exclude recurring tasks
    if (!draggedTask || draggedTask.repeatCfgId) {
      return;
    }

    const pointerPos = getPointerPosition(event);
    if (!pointerPos) {
      return;
    }

    const navItemElement = document
      .elementFromPoint(pointerPos.x, pointerPos.y)
      ?.closest('nav-item');
    if (!navItemElement) {
      return;
    }

    if (navItemElement.hasAttribute('data-project-id')) {
      // Task is dropped on a project

      // Exclude subtasks dragged on projects
      if (draggedTask.parentId) {
        return;
      }

      const projectId = navItemElement.getAttribute('data-project-id');
      Log.debug('Task dropped on Project', { taskId: draggedTask.id, projectId });

      // We do not want to change the order of the task list if we drop
      // to a project or a tag in the main nav
      // As there is no way to to cancel a cdk drag action properly,
      // we mark the next drop action to be ignored
      this._externalDragService.setCancelNextDrop(true);

      // also we want the drag action to be finished, before we move the task
      // to a different project, otherwise the drag action might throw an error,
      // if the dom element is removed before the return animation has finished
      const dragref = this._externalDragService.activeDragRef();
      dragref?.ended.pipe(take(1)).subscribe(() => {
        this._taskService.moveToProject(draggedTask, projectId!);
      });
    } else if (navItemElement.hasAttribute('data-tag-id')) {
      // Task is dropped on a tag
      const tagId = navItemElement.getAttribute('data-tag-id');
      Log.debug('Task dropped on Tag', { taskId: draggedTask.id, tagId });

      this._externalDragService.setCancelNextDrop(true);

      // Special case: "Today" tag means to schedule task for today
      if (tagId === TODAY_TAG.id) {
        this._taskService.addToToday(draggedTask);
      } else {
        if (!draggedTask.tagIds.includes(tagId!)) {
          // tag not yet assigned to task, add it
          this._taskService.updateTags(draggedTask, [...draggedTask.tagIds, tagId!]);
        } else {
          // tag already assigned to task, remove it
          this._taskService.updateTags(
            draggedTask,
            draggedTask.tagIds.filter((t) => t !== tagId),
          );
        }
      }
    }

    this._externalDragService.setActiveTask(null);
  }
}
