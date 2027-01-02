import {
  ApplicationRef,
  computed,
  createComponent,
  DOCUMENT,
  EnvironmentInjector,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import type {
  AppLockResult,
  AppLockSupport,
} from '../../../../electron/shared-with-frontend/app-lock.model';
import { T } from '../../t.const';
import { IS_MAC } from '../../util/is-mac';
import { lsSetItem, readBoolLS } from '../../util/ls-util';
import { BannerId } from '../banner/banner.model';
import { BannerService } from '../banner/banner.service';
import { Log } from '../log';
import { SnackService } from '../snack/snack.service';
import { APP_LOCK_HOST } from './app-lock-host';
import { AppLockScreenComponent } from './app-lock-screen/app-lock-screen.component';

export const APP_LOCK_KEY = 'ultraTasksAppLock';
/** Away for this long (in the background, minimized or in the tray) locks the app. */
export const APP_LOCK_AFTER_MS = 60_000;
export const APP_LOCK_POLL_MS = 5_000;
/** Hides the app under the lock screen, see `styles/components/_app-lock.scss`. */
export const APP_LOCKED_CLASS = 'isAppLocked';

/**
 * - `covered`: hidden while the app is in the background, for the app switcher.
 * - `locked`: hidden until the operating system confirms the person.
 */
export type AppLockState = 'open' | 'covered' | 'locked';

const BLOCKED_EVENTS = ['keydown', 'keypress', 'keyup', 'paste', 'drop'] as const;

/**
 * Optional lock in front of the app, on this device only: never synced, and not
 * part of signing in. It hides the tasks; it does not encrypt them.
 *
 * It must never cost anyone their tasks. So the operating system always offers the
 * device's own PIN or password too, and where nothing can confirm the person any
 * more (`unavailable`), or the check itself breaks (`error`), the app opens.
 */
@Injectable({ providedIn: 'root' })
export class AppLockService {
  private readonly _host = inject(APP_LOCK_HOST);
  private readonly _document = inject(DOCUMENT);
  private readonly _appRef = inject(ApplicationRef);
  private readonly _envInjector = inject(EnvironmentInjector);
  private readonly _translate = inject(TranslateService);
  private readonly _snackService = inject(SnackService);
  private readonly _bannerService = inject(BannerService);

  private readonly _isEnabled = signal(!!this._host && readBoolLS(APP_LOCK_KEY, false));
  readonly isEnabled = this._isEnabled.asReadonly();

  private readonly _support = signal<AppLockSupport | null>(null);
  /** Null while unknown, and where this device has no such lock. */
  readonly support = this._support.asReadonly();

  private readonly _state = signal<AppLockState>('open');
  readonly state = this._state.asReadonly();
  readonly isLocked = computed(() => this._state() === 'locked');

  /** Why the last attempt did not open the app. */
  private readonly _failure = signal<'canceled' | 'error' | null>(null);
  readonly failure = this._failure.asReadonly();

  private _attempt = 0;
  private _hasAsked = false;
  private _awaySince: number | null = null;
  private _pollTimer?: ReturnType<typeof setInterval>;
  private _focusBefore: Element | null = null;
  private _isStarted = false;
  private _removeScreen: (() => void) | null = null;

  /** Before the first render, so that a locked start never shows a task. */
  init(): void | Promise<void> {
    if (!this._host) {
      return;
    }
    void this.refreshSupport();
    if (this._host.loadEnabled) {
      return this._host
        .loadEnabled()
        .then((isEnabled) => this._isEnabled.set(isEnabled))
        .catch((e) => Log.err('App lock setting could not be read', e))
        .then(() => this._lockOnStart());
    }
    this._lockOnStart();
  }

  private _lockOnStart(): void {
    if (this._isEnabled()) {
      this._start();
      this.lock();
    }
  }

  async refreshSupport(): Promise<void> {
    try {
      this._support.set((await this._host?.getSupport()) ?? null);
    } catch (e) {
      Log.err('App lock support check failed', e);
    }
  }

  /** Switches the lock on once the person got through it, so it is known to work. */
  async enable(): Promise<void> {
    const result = await this._verify();
    if (result === 'verified') {
      if (await this._save(true)) {
        this._start();
      }
    } else if (result !== 'canceled') {
      this._snackService.open({ type: 'ERROR', msg: T.APP_LOCK.ENABLE_FAILED });
    }
  }

  async disable(): Promise<void> {
    if (!(await this._save(false))) {
      return;
    }
    this._stopPolling();
    this._setPreviewHidden(false);
    this._bannerService.dismiss(BannerId.AppLockUnavailable);
  }

  /** The switch shows what was saved, so that the next start does not surprise anyone. */
  private async _save(isEnabled: boolean): Promise<boolean> {
    try {
      await this._host?.saveEnabled?.(isEnabled);
    } catch (e) {
      Log.err('App lock setting could not be saved', e);
      this._snackService.open({ type: 'ERROR', msg: T.APP_LOCK.SAVE_FAILED });
      return false;
    }
    lsSetItem(APP_LOCK_KEY, isEnabled);
    this._isEnabled.set(isEnabled);
    return true;
  }

  lock(): void {
    if (!this._isEnabled() || this._state() === 'locked') {
      return;
    }
    this._hasAsked = false;
    this._failure.set(null);
    this._hide('locked');
    this._askOnce();
  }

  async unlock(): Promise<void> {
    this._hasAsked = true;
    const attempt = ++this._attempt;
    this._failure.set(null);
    const result = await this._verify();
    if (this._state() !== 'locked') {
      return;
    }
    if (result === 'verified') {
      this._open();
    } else if (result === 'unavailable') {
      this._open();
      // Not a snack: the first view after a start closes those.
      this._bannerService.open({
        id: BannerId.AppLockUnavailable,
        ico: 'lock_open',
        msg: T.APP_LOCK.OPENED_WITHOUT_CHECK,
      });
    } else if (attempt === this._attempt) {
      // An older prompt that made way for a newer one has nothing to say.
      this._failure.set(result);
    }
  }

  /** The way in when the check is broken. Dismissing the prompt does not offer it. */
  openWithoutCheck(): void {
    if (this._failure() === 'error') {
      this._open();
    }
  }

  private _start(): void {
    this._setPreviewHidden(true);
    if (this._isStarted) {
      return;
    }
    this._isStarted = true;
    const win = this._document.defaultView as Window;
    // Window capture runs before the app's own shortcut and paste listeners. Default
    // actions stay, so Tab and Enter still work on the lock screen.
    for (const type of BLOCKED_EVENTS) {
      win.addEventListener(type, this._blockWhileLocked, true);
    }
    if (this._host?.isWindowHidden) {
      win.addEventListener('blur', () => this._startPolling());
      win.addEventListener('focus', () => this._onWindowFocus());
    } else {
      this._document.addEventListener('visibilitychange', () =>
        this._onVisibilityChange(),
      );
    }
  }

  private readonly _blockWhileLocked = (ev: Event): void => {
    if (this._state() === 'locked') {
      ev.stopImmediatePropagation();
    }
  };

  // PHONES
  // ------
  private _onVisibilityChange(): void {
    if (this._document.hidden) {
      if (this._isEnabled() && this._state() === 'open') {
        this._awaySince = Date.now();
        this._hide('covered');
      }
      return;
    }
    if (this._state() === 'covered') {
      if (this._isAwayTooLong()) {
        this.lock();
      } else {
        this._open();
      }
    }
    this._awaySince = null;
    this._askOnce();
  }

  // DESKTOP
  // -------
  private _startPolling(): void {
    if (this._pollTimer || !this._isEnabled() || this._state() !== 'open') {
      return;
    }
    this._pollTimer = setInterval(() => void this._checkWindow(), APP_LOCK_POLL_MS);
    void this._checkWindow();
  }

  private _stopPolling(): void {
    clearInterval(this._pollTimer);
    this._pollTimer = undefined;
    this._awaySince = null;
  }

  private async _checkWindow(): Promise<void> {
    const timer = this._pollTimer;
    const isHidden = await this._host?.isWindowHidden?.().catch(() => false);
    if (!timer || timer !== this._pollTimer) {
      return;
    }
    if (!isHidden) {
      this._awaySince = null;
      return;
    }
    this._awaySince ??= Date.now();
    this._lockIfAwayTooLong();
  }

  private _onWindowFocus(): void {
    // A hidden page's timers can be late, so the clock decides here too.
    this._lockIfAwayTooLong();
    this._stopPolling();
    this._askOnce();
  }

  private _lockIfAwayTooLong(): void {
    if (this._isAwayTooLong()) {
      this._stopPolling();
      this.lock();
    }
  }

  // ------
  private _isAwayTooLong(): boolean {
    if (this._awaySince === null) {
      return false;
    }
    const away = Date.now() - this._awaySince;
    // Negative: the clock was set back.
    return away < 0 || away >= APP_LOCK_AFTER_MS;
  }

  /** One prompt per lock without a click; the button asks again. */
  private _askOnce(): void {
    const isInFront = this._host?.isWindowHidden
      ? this._document.hasFocus()
      : !this._document.hidden;
    if (this._state() === 'locked' && !this._hasAsked && isInFront) {
      void this.unlock();
    }
  }

  private async _verify(): Promise<AppLockResult> {
    try {
      // Part of the system's prompt. macOS puts it in a sentence: "… is trying to ….".
      const key =
        this._host?.isWindowHidden && IS_MAC ? T.APP_LOCK.REASON_MAC : T.APP_LOCK.REASON;
      const reason = await firstValueFrom(this._translate.get(key));
      return (await this._host?.verify(reason)) ?? 'error';
    } catch (e) {
      Log.err('App lock check failed', e);
      return 'error';
    }
  }

  private _setPreviewHidden(isHidden: boolean): void {
    this._host
      ?.setPreviewHidden?.(isHidden)
      .catch((e) => Log.err('App switcher preview could not be changed', e));
  }

  private _hide(state: 'covered' | 'locked'): void {
    if (this._state() === 'open') {
      this._focusBefore = this._document.activeElement;
      const host = this._document.createElement('app-lock-screen');
      this._document.body.append(host);
      const screen = createComponent(AppLockScreenComponent, {
        environmentInjector: this._envInjector,
        hostElement: host,
      });
      this._appRef.attachView(screen.hostView);
      this._removeScreen = () => {
        this._appRef.detachView(screen.hostView);
        screen.destroy();
        host.remove();
      };
      this._document.body.classList.add(APP_LOCKED_CLASS);
    }
    this._state.set(state);
  }

  private _open(): void {
    this._state.set('open');
    this._failure.set(null);
    this._document.body.classList.remove(APP_LOCKED_CLASS);
    this._removeScreen?.();
    this._removeScreen = null;
    (this._focusBefore as HTMLElement | null)?.focus?.();
    this._focusBefore = null;
  }
}
