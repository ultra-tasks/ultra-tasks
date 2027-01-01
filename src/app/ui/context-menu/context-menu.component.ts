import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { InputModalityDetector } from '@angular/cdk/a11y';
import {
  MatMenu,
  MatMenuContent,
  MatMenuItem,
  MatMenuTrigger,
} from '@angular/material/menu';
import { MatIconButton } from '@angular/material/button';
import { NgTemplateOutlet } from '@angular/common';
import { take } from 'rxjs/operators';
import { isTouchActive } from '../../util/input-intent';
import { UI_LONG_PRESS_DURATION, UI_LONG_PRESS_MOVE_TOLERANCE_PX } from '../ui.const';
import { toFixedPosition } from '../../util/to-fixed-position';
import { performHapticFeedback } from '../../util/haptic-feedback';

@Component({
  selector: 'context-menu',
  imports: [MatMenu, MatMenuTrigger, MatMenuContent, NgTemplateOutlet],
  templateUrl: './context-menu.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
})
export class ContextMenuComponent implements OnInit {
  leftClickTriggerEl = input<HTMLElement | MatMenuItem | MatIconButton | undefined>();
  rightClickTriggerEl = input.required<HTMLElement | MatMenuItem | MatIconButton>();
  contextMenu = input.required<TemplateRef<any>>();
  allowedSelectors = input<string>('');
  isEnabled = input<boolean>(true);
  // Opens the menu on a stationary touch long-press of the right-click trigger.
  // Off by default: most triggers sit in drag lists where long-press means drag.
  // Read once on init, like the trigger elements: bind a constant.
  isTouchLongPress = input<boolean>(false);

  readonly contextMenuTriggerEl = viewChild.required('contextMenuTriggerEl', {
    read: MatMenuTrigger,
  });
  private readonly _menu = viewChild.required(MatMenu);
  private readonly _injector = inject(Injector);
  private readonly _inputModality = inject(InputModalityDetector);

  private readonly _triggerElRef = viewChild.required<unknown, ElementRef<HTMLElement>>(
    'contextMenuTriggerEl',
    { read: ElementRef },
  );
  contextMenuPosition: { x: string; y: string } = { x: '0px', y: '0px' };
  private _longPressTimeout: number | undefined;
  private _isDestroyed = false;
  private _leftClickEl: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this._isDestroyed = true;
      window.clearTimeout(this._longPressTimeout);
    });
  }

  ngOnInit(): void {
    const tEl = this.rightClickTriggerEl();
    const el = tEl instanceof HTMLElement ? tEl : (tEl as any)._elementRef.nativeElement;

    // On touch devices, skip contextmenu/longpress to avoid conflicting
    // with cdkDragStartDelay. The context menu is still accessible via the
    // leftClickTriggerEl (three-dots / more_vert button), or via
    // isTouchLongPress, which tells a long-press from a drag by movement.
    el.addEventListener('contextmenu', (ev) => {
      if (!isTouchActive()) {
        this.openContextMenu(ev);
      } else if (this.isTouchLongPress()) {
        // The long-press handler below opens it; keep the browser's own
        // long-press menu or text selection out of the way.
        ev.preventDefault();
      }
    });
    el.addEventListener('longPressIOS', (ev) => {
      if (!isTouchActive()) {
        this.openContextMenu(ev);
      }
    });

    if (this.isTouchLongPress()) {
      this._initTouchLongPress(el);
    }

    const leftClickEl = this.leftClickTriggerEl();
    if (leftClickEl) {
      const htmlLeftClickEl =
        leftClickEl instanceof HTMLElement
          ? leftClickEl
          : (leftClickEl as any)._elementRef.nativeElement;
      // A menu button: `aria-expanded` also keeps a hover-revealed button on
      // screen while its menu is open, so focus can return to it.
      htmlLeftClickEl.setAttribute('aria-haspopup', 'menu');
      htmlLeftClickEl.setAttribute('aria-expanded', 'false');
      this._leftClickEl = htmlLeftClickEl;
      htmlLeftClickEl.addEventListener('click', (ev) => {
        this.openContextMenu(ev);
      });
    }
  }

  private _initTouchLongPress(el: HTMLElement): void {
    let start: { x: number; y: number } | undefined;
    let isOpenedByPress = false;

    el.addEventListener(
      'touchstart',
      (ev: TouchEvent) => {
        window.clearTimeout(this._longPressTimeout);
        isOpenedByPress = false;
        // A row that is animating out (e.g. in a closing drawer) is still in the
        // DOM and still receives touches after its component is destroyed.
        if (this._isDestroyed || ev.touches.length !== 1) {
          start = undefined;
          return;
        }
        start = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
        this._longPressTimeout = window.setTimeout(() => {
          isOpenedByPress = this.openContextMenu(ev);
          if (isOpenedByPress) {
            performHapticFeedback('longPress');
          }
        }, UI_LONG_PRESS_DURATION);
      },
      { passive: true },
    );
    el.addEventListener(
      'touchmove',
      (ev: TouchEvent) => {
        if (!start) {
          return;
        }
        const t = ev.touches[0];
        const distance = Math.abs(t.clientX - start.x) + Math.abs(t.clientY - start.y);
        if (distance >= UI_LONG_PRESS_MOVE_TOLERANCE_PX) {
          window.clearTimeout(this._longPressTimeout);
          start = undefined;
          // Holding on and then moving is a drag: let it have the gesture.
          if (isOpenedByPress) {
            isOpenedByPress = false;
            this.contextMenuTriggerEl().closeMenu();
          }
        }
      },
      { passive: true },
    );
    el.addEventListener('touchend', (ev: TouchEvent) => {
      window.clearTimeout(this._longPressTimeout);
      start = undefined;
      if (isOpenedByPress) {
        // Suppresses the click that would follow: it would navigate the row,
        // or land on the menu backdrop and close the menu again.
        ev.preventDefault();
        isOpenedByPress = false;
      }
    });
    el.addEventListener(
      'touchcancel',
      () => {
        window.clearTimeout(this._longPressTimeout);
        start = undefined;
        isOpenedByPress = false;
      },
      { passive: true },
    );
  }

  private openContextMenu(event: TouchEvent | MouseEvent): boolean {
    // When disabled the menu must stay inert (e.g. the background menu is only
    // valid on the work-view, not on unrelated pages like Habits). See #7734.
    if (!this.isEnabled()) {
      return false;
    }

    // If allowedSelectors is provided, check if the target matches any of the selectors
    const allowedSelectors = this.allowedSelectors();
    if (allowedSelectors) {
      const target = event.target as HTMLElement;
      const selectors = allowedSelectors.split(',').map((s) => s.trim());

      // Check if the target matches any of the allowed selectors
      let isAllowed = false;
      for (const selector of selectors) {
        if (target.matches(selector)) {
          isAllowed = true;
          break;
        }
      }

      // If target doesn't match any selector, don't open the menu
      if (!isAllowed) {
        return false;
      }
    }

    event.preventDefault();
    event.stopPropagation();
    const x = 'touches' in event ? event.touches[0].clientX : event.clientX;
    const rawY = 'touches' in event ? event.touches[0].clientY : event.clientY;
    const safeAreaTop =
      parseInt(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--safe-area-inset-top',
        ),
        10,
      ) || 0;
    const y = Math.max(rawY, safeAreaTop);
    const fixedPos = toFixedPosition(this._triggerElRef().nativeElement, { x, y });
    this.contextMenuPosition.x = fixedPos.x + 'px';
    this.contextMenuPosition.y = fixedPos.y + 'px';
    const contextMenuTriggerEl = this.contextMenuTriggerEl();
    contextMenuTriggerEl.menuData = {
      x: this.contextMenuPosition.x,
      y: this.contextMenuPosition.y,
    };
    if (!contextMenuTriggerEl.menuOpen) {
      const focusOrigin = this._getFocusOrigin(event);
      const isFromLeftClickEl =
        !!this._leftClickEl && event.currentTarget === this._leftClickEl;
      contextMenuTriggerEl.openMenu();
      this._initMenuKeyboard(focusOrigin, isFromLeftClickEl);
    }
    return true;
  }

  /**
   * The menu's items live in another component's template (the one passed as
   * `contextMenu`), which MatMenu's own item query cannot see. So it neither
   * moves focus into the panel nor handles the arrow keys, and closing it
   * returns focus to the hidden trigger div, i.e. to <body>. Do those here.
   */
  private _initMenuKeyboard(
    focusOrigin: HTMLElement | null,
    isFromLeftClickEl: boolean,
  ): void {
    const isOpenedByKeyboard = this._inputModality.mostRecentModality === 'keyboard';
    const menu = this._menu();
    if (isFromLeftClickEl) {
      this._leftClickEl?.setAttribute('aria-expanded', 'true');
    }
    menu.closed.pipe(take(1)).subscribe((reason) => {
      const active = document.activeElement;
      const panel = document.getElementById(menu.panelId);
      const isFocusInMenuOrLost =
        !active || active === document.body || !!panel?.contains(active);
      // Before aria-expanded drops: that may hide a hover-revealed button.
      if (
        focusOrigin?.isConnected &&
        isFocusInMenuOrLost &&
        (isOpenedByKeyboard || reason === 'keydown' || reason === 'tab')
      ) {
        focusOrigin.focus();
      }
      this._leftClickEl?.setAttribute('aria-expanded', 'false');
    });
    afterNextRender(
      () => {
        const panel = document.getElementById(menu.panelId);
        if (!panel) {
          return;
        }
        panel.addEventListener('keydown', (ev) => this._onPanelKeydown(ev, panel));
        if (!panel.contains(document.activeElement)) {
          (this._getMenuItems(panel)[0] ?? panel).focus();
        }
      },
      { injector: this._injector },
    );
  }

  private _onPanelKeydown(ev: KeyboardEvent, panel: HTMLElement): void {
    const items = this._getMenuItems(panel);
    if (!items.length) {
      return;
    }
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (ev.key === 'ArrowDown') {
      next = (index + 1) % items.length;
    } else if (ev.key === 'ArrowUp') {
      next = index <= 0 ? items.length - 1 : index - 1;
    } else if (ev.key === 'Home') {
      next = 0;
    } else if (ev.key === 'End') {
      next = items.length - 1;
    }
    if (next !== null) {
      ev.preventDefault();
      items[next].focus();
    }
  }

  private _getMenuItems(panel: HTMLElement): HTMLElement[] {
    return Array.from(
      panel.querySelectorAll<HTMLElement>('.mat-mdc-menu-item:not([disabled])'),
    ).filter((item) => item.closest('.mat-mdc-menu-panel') === panel);
  }

  /** The control the menu was opened from, to return focus to on close. */
  private _getFocusOrigin(event: TouchEvent | MouseEvent): HTMLElement | null {
    const target = event.currentTarget;
    if (target instanceof HTMLElement && target.tabIndex >= 0) {
      return target;
    }
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  }
}
