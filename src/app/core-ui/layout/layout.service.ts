import { computed, inject, Injectable, signal } from '@angular/core';
import {
  hideAddTaskBar,
  hideIssuePanel,
  hideNonTaskSidePanelContent,
  hideTaskViewCustomizerPanel,
  showAddTaskBar,
  toggleIssuePanel,
  toggleShowNotes,
  toggleTaskViewCustomizerPanel,
} from './store/layout.actions';
import { Observable } from 'rxjs';
import { select, Store } from '@ngrx/store';
import {
  LayoutState,
  selectActivePluginId,
  selectIsShowAddTaskBar,
  selectIsShowIssuePanel,
  selectIsShowNotes,
  selectIsShowPluginPanel,
  selectIsShowTaskViewCustomizerPanel,
} from './store/layout.reducer';
import { map } from 'rxjs/operators';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { PREFERS_REDUCED_MOTION } from '../../util/prefers-reduced-motion';
import { isInputElement } from '../../util/dom-element';

// Mirror $layout-xs and $layout-sm in styles/mixins/_media-queries.scss: `mq(xs, max)`
// and `mq(sm, max)` are exactly these two queries.
const XS_BREAKPOINT = 600;
const SM_BREAKPOINT = 960;
const maxWidthMediaQuery = (breakpoint: number): string =>
  `(max-width: ${breakpoint - 1}px)`;
const XS_MEDIA_QUERY = maxWidthMediaQuery(XS_BREAKPOINT);
const COMPACT_SHELL_MEDIA_QUERY = maxWidthMediaQuery(SM_BREAKPOINT);
const initialMatch = (query: string): boolean =>
  typeof window !== 'undefined' ? window.matchMedia(query).matches : false;
const initialXsMatch = initialMatch(XS_MEDIA_QUERY);
const initialCompactShellMatch = initialMatch(COMPACT_SHELL_MEDIA_QUERY);

@Injectable({
  providedIn: 'root',
})
export class LayoutService {
  private static readonly _TASK_ACTION_DELAY = 50;
  private static readonly _TASK_FOCUS_RETRY_DELAY = 250;
  private static readonly _TASK_FOCUS_MAX_RETRIES = 16;
  private static readonly _TASK_HIGHLIGHT_DURATION = 3000;
  private static readonly _TASK_HIGHLIGHT_CLASS = 'highlight-searched-task';
  // How far below the routed page's host element its scroller can sit (Today: 3, Upcoming: 2).
  private static readonly _PAGE_SCROLLER_MAX_DEPTH = 5;

  private _store$ = inject<Store<LayoutState>>(Store);
  private _breakPointObserver = inject(BreakpointObserver);
  private _previouslyFocusedElement: HTMLElement | null = null;
  private _pendingFocusTaskId: string | null = null; // store new task id until user closes the bar
  private _pendingTaskRevealTimeout?: number;
  private _pendingTaskHighlightTimeout?: number;
  private _highlightedTaskEl: HTMLElement | null = null;

  // Signal to trigger sidebar focus
  private _focusSideNavTrigger = signal(0);
  readonly focusSideNavTrigger = this._focusSideNavTrigger.asReadonly();

  // Signal to trigger sidebar compact/full mode toggle
  private _toggleSideNavModeTrigger = signal(0);
  readonly toggleSideNavModeTrigger = this._toggleSideNavModeTrigger.asReadonly();

  // Observable versions (needed for shepherd)
  readonly isShowAddTaskBar$: Observable<boolean> = this._store$.pipe(
    select(selectIsShowAddTaskBar),
  );
  readonly isShowIssuePanel$: Observable<boolean> = this._store$.pipe(
    select(selectIsShowIssuePanel),
  );

  readonly selectedTimeView = signal<'week' | 'month' | 'day'>('week');
  readonly isWorkViewScrolled = signal<boolean>(false);
  /** The side nav is open as the phone layout's overlay menu. */
  readonly isMobileSideNavOpen = signal<boolean>(false);
  readonly isShowAddTaskBar = toSignal(this.isShowAddTaskBar$, { initialValue: false });

  /** The phone shell: bottom nav, drawer and full-screen pages (below 600px). */
  readonly isXs = toSignal(
    this._breakPointObserver
      .observe(XS_MEDIA_QUERY)
      .pipe(map((result) => result.matches)),
    { initialValue: initialXsMatch },
  );

  /**
   * Phones in landscape, small tablets, unfolded foldables and split-screen
   * windows (below 960px, which includes the phone shell). The desktop shell
   * still renders here, but its side nav is the 56px rail and the right panel
   * (task, notes, plugin panels) is a bottom sheet: an expanded nav and a side
   * panel leave a list column too narrow to read. `isXs` stays the switch for
   * the phone-only shell (bottom nav, drawer).
   */
  readonly isCompactShell = toSignal(
    this._breakPointObserver
      .observe(COMPACT_SHELL_MEDIA_QUERY)
      .pipe(map((result) => result.matches)),
    { initialValue: initialCompactShellMatch },
  );

  // Computed signal for mobile bottom nav visibility
  // Shows bottom nav on small screens (< 600px)
  readonly isShowMobileBottomNav = computed(() => {
    return this.isXs();
  });

  // private _isWorkViewUrl(url: string): boolean {
  //   return url.includes('/active/') || url.includes('/tag/') || url.includes('/project/');
  // }

  readonly isShowNotes = toSignal(this._store$.pipe(select(selectIsShowNotes)), {
    initialValue: false,
  });

  readonly isShowTaskViewCustomizerPanel = toSignal(
    this._store$.pipe(select(selectIsShowTaskViewCustomizerPanel)),
    { initialValue: false },
  );

  readonly isShowIssuePanel = toSignal(this.isShowIssuePanel$, { initialValue: false });

  // The plugin side panel's open state and which plugin owns it. Exposed for
  // the header's action-row reveal: a plugin panel's toggle sits at the row's
  // end exactly like the built-in panel toggles do.
  readonly isShowPluginPanel = toSignal(
    this._store$.pipe(select(selectIsShowPluginPanel)),
    { initialValue: false },
  );

  readonly activePluginId = toSignal(this._store$.pipe(select(selectActivePluginId)), {
    initialValue: null,
  });

  // Signal to track if any panel is currently being resized
  readonly isPanelResizing = signal(false);

  showAddTaskBar(): void {
    // Store currently focused element if it's a task
    const activeElement = document.activeElement as HTMLElement;
    if (activeElement && activeElement.id && activeElement.id.startsWith('t-')) {
      this._previouslyFocusedElement = activeElement;
    }
    this._store$.dispatch(showAddTaskBar());
  }

  setPendingFocusTaskId(taskId: string | null): void {
    // Add-task bar can emit multiple creations before user closes it; remember the last one.
    this._pendingFocusTaskId = taskId;
  }

  /** @param newTaskId Task to focus; `null` focuses none. */
  hideAddTaskBar(newTaskId?: string | null): void {
    this._store$.dispatch(hideAddTaskBar());
    const focusTaskId = newTaskId ?? this._pendingFocusTaskId ?? undefined;
    this._pendingFocusTaskId = null;
    if (newTaskId === null) {
      this._previouslyFocusedElement = null;
      return;
    }

    // Focus the last-created (or previously-focused) task with preventScroll
    // so keyboard navigation works without causing a scroll jump.
    // The actual scroll already happened when the task was added (see
    // scrollToNewTask).
    if (focusTaskId) {
      this._runForTaskElement(
        focusTaskId,
        (newTaskElement) => {
          newTaskElement.focus({ preventScroll: true });
          this._previouslyFocusedElement = null;
        },
        () => this._focusPreviousTaskOrFallback(),
      );
      return;
    }

    window.setTimeout(() => {
      this._focusPreviousTaskOrFallback();
    }, LayoutService._TASK_ACTION_DELAY);
  }

  scrollToNewTask(taskId: string): void {
    this._runForTaskElement(taskId, (el) => {
      this._scrollTaskElementIntoView(el);
    });
  }

  focusTaskInViewIfPossible(taskId: string): HTMLElement | null {
    // A newer jump wins: an older one still retrying must not take the focus back.
    if (this._pendingTaskRevealTimeout) {
      window.clearTimeout(this._pendingTaskRevealTimeout);
      this._pendingTaskRevealTimeout = undefined;
    }

    const el = document.getElementById(`t-${taskId}`);
    if (!el || !this._isTaskElementReady(el)) {
      return null;
    }

    this._scrollTaskElementIntoView(el);
    el.focus({ preventScroll: true });
    return el;
  }

  focusTaskInViewWhenReady(
    taskId: string,
    onSuccess?: (el: HTMLElement) => void,
    retriesLeft: number = LayoutService._TASK_FOCUS_MAX_RETRIES,
  ): void {
    const el = this.focusTaskInViewIfPossible(taskId);
    if (el) {
      onSuccess?.(el);
      return;
    }

    if (retriesLeft <= 0) {
      return;
    }

    const focusedBefore = document.activeElement;
    this._pendingTaskRevealTimeout = window.setTimeout(() => {
      this._pendingTaskRevealTimeout = undefined;
      // Someone who moved on to a text field since, e.g. by opening the search
      // again, keeps it. The field the jump started in may still be closing.
      const focused = document.activeElement;
      if (
        focused !== focusedBefore &&
        focused instanceof HTMLElement &&
        isInputElement(focused)
      ) {
        return;
      }
      this.focusTaskInViewWhenReady(taskId, onSuccess, retriesLeft - 1);
    }, LayoutService._TASK_FOCUS_RETRY_DELAY);
  }

  /**
   * Draws a temporary attention highlight on a task revealed by a SEARCH jump,
   * so it stays findable even after the focus outline is gone. Deliberately not
   * called from the reveal itself: `focusItem` is set by every navigation caller
   * (reminder snacks, tracked-task pill, issue creation, calendar banner), and
   * only search implies the user asked where the task is — so the callers opt in
   * via `isFromSearch`.
   *
   * Mirrors the note reveal in NotesComponent, but deliberately uses its own
   * class name: the note reveal strips `.highlight-searched-item` from every
   * element in the document, and `focusItem` is a query param shared by tasks
   * and notes, so a note reveal would otherwise cut a live task highlight short.
   * Only one task is highlighted at a time. (#5476)
   */
  highlightTaskBriefly(el: HTMLElement): void {
    if (this._pendingTaskHighlightTimeout) {
      window.clearTimeout(this._pendingTaskHighlightTimeout);
      this._pendingTaskHighlightTimeout = undefined;
    }
    this._highlightedTaskEl?.classList.remove(LayoutService._TASK_HIGHLIGHT_CLASS);
    el.classList.add(LayoutService._TASK_HIGHLIGHT_CLASS);
    this._highlightedTaskEl = el;
    this._pendingTaskHighlightTimeout = window.setTimeout(() => {
      this._pendingTaskHighlightTimeout = undefined;
      el.classList.remove(LayoutService._TASK_HIGHLIGHT_CLASS);
      if (this._highlightedTaskEl === el) {
        this._highlightedTaskEl = null;
      }
    }, LayoutService._TASK_HIGHLIGHT_DURATION);
  }

  /**
   * Scrolls the routed page back to its top, wherever its scroller is: the page itself
   * (secondary pages, Calendar, Boards) or one of the boxes inside it (the task list,
   * Upcoming). What the bottom nav does when its active tab is tapped again.
   */
  scrollPageToTop(): void {
    const page = document.querySelector('.route-wrapper > router-outlet + *');
    if (!page) {
      return;
    }
    const behavior: ScrollBehavior = PREFERS_REDUCED_MOTION() ? 'auto' : 'smooth';
    const scrollUp = (el: Element, depthLeft: number): void => {
      if (el.scrollTop > 0) {
        el.scrollTo({ top: 0, behavior });
      }
      if (depthLeft > 0) {
        for (const child of Array.from(el.children)) {
          scrollUp(child, depthLeft - 1);
        }
      }
    };
    scrollUp(page, LayoutService._PAGE_SCROLLER_MAX_DEPTH);
  }

  private _runForTaskElement(
    taskId: string,
    cb: (el: HTMLElement) => void,
    onNotFound?: () => void,
  ): void {
    window.setTimeout(() => {
      const el = document.getElementById(`t-${taskId}`);
      if (el && this._isTaskElementReady(el)) {
        cb(el);
      } else {
        onNotFound?.();
      }
    }, LayoutService._TASK_ACTION_DELAY);
  }

  private _isTaskElementReady(el: HTMLElement): boolean {
    return (
      document.body.contains(el) &&
      el.getClientRects().length > 0 &&
      el.getBoundingClientRect().height > 0
    );
  }

  private _scrollTaskElementIntoView(el: HTMLElement): void {
    const scrollContainer = this._getNearestScrollableAncestor(el);
    if (!scrollContainer) {
      el.scrollIntoView({
        behavior: 'auto',
        block: 'center',
        inline: 'nearest',
      });
      return;
    }

    const elementRect = el.getBoundingClientRect();
    // Not `el.offsetTop`: a task row's offsetParent is its own task-list
    // (`position: relative`), so inside a section, group or sub-task list that
    // value is the offset within that list and the reveal scrolled to the top.
    const relativeTop =
      this._getOffsetTopToRoot(el) - this._getOffsetTopToRoot(scrollContainer);
    const containerCenterOffset = scrollContainer.clientHeight / 2;
    const elementCenterOffset = elementRect.height / 2;
    const centeredTop = relativeTop - containerCenterOffset + elementCenterOffset;
    scrollContainer.scrollTop = Math.max(centeredTop, 0);
  }

  /**
   * Layout offset summed over the whole offsetParent chain, so two elements can
   * be compared whatever positioned ancestors sit between them.
   */
  private _getOffsetTopToRoot(el: HTMLElement): number {
    let top = 0;
    let current: HTMLElement | null = el;
    while (current) {
      top += current.offsetTop;
      current = current.offsetParent as HTMLElement | null;
    }
    return top;
  }

  private _getNearestScrollableAncestor(el: HTMLElement): HTMLElement | null {
    let current: HTMLElement | null = el.parentElement;

    while (current) {
      const style = window.getComputedStyle(current);
      const overflowY = style.overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
        current.scrollHeight > current.clientHeight
      ) {
        return current;
      }
      current = current.parentElement;
    }

    return null;
  }

  private _focusPreviousTaskOrFallback(): void {
    if (
      this._previouslyFocusedElement &&
      document.body.contains(this._previouslyFocusedElement)
    ) {
      this._previouslyFocusedElement.focus({ preventScroll: true });
      this._previouslyFocusedElement = null;
      return;
    }

    // Final fallback to keep keyboard navigation working.
    const tEl = document.getElementsByTagName('task');
    if (tEl && tEl[0]) {
      (tEl[0] as HTMLElement).focus({ preventScroll: true });
    }
  }

  toggleNotes(): void {
    this._store$.dispatch(toggleShowNotes());
  }

  hideNotes(): void {
    this._store$.dispatch(hideNonTaskSidePanelContent());
  }

  /** Compatibility entry point for the saved shortcut: opens the Integrations page. */
  toggleAddTaskPanel(): void {
    this._store$.dispatch(toggleIssuePanel());
  }

  hideAddTaskPanel(): void {
    this._store$.dispatch(hideIssuePanel());
  }

  toggleTaskViewCustomizerPanel(): void {
    this._store$.dispatch(toggleTaskViewCustomizerPanel());
  }

  hideTaskViewCustomizerPanel(): void {
    this._store$.dispatch(hideTaskViewCustomizerPanel());
  }

  focusSideNav(): void {
    // Trigger the focus signal - components listening to this signal will handle the focus
    this._focusSideNavTrigger.update((value) => value + 1);
  }

  toggleSideNavMode(): void {
    this._toggleSideNavModeTrigger.update((value) => value + 1);
  }

  // Schedule Day Panel controls
}
