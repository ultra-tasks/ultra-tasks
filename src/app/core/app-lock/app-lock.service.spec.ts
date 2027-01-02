import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import type { AppLockResult } from '../../../../electron/shared-with-frontend/app-lock.model';
import { T } from '../../t.const';
import { BannerService } from '../banner/banner.service';
import { SnackService } from '../snack/snack.service';
import { APP_LOCK_HOST, AppLockHost } from './app-lock-host';
import {
  APP_LOCK_AFTER_MS,
  APP_LOCK_KEY,
  APP_LOCK_POLL_MS,
  APP_LOCKED_CLASS,
  AppLockService,
} from './app-lock.service';

describe('AppLockService', () => {
  let service: AppLockService;
  let verify: jasmine.Spy<(reason: string) => Promise<AppLockResult>>;
  let snackOpen: jasmine.Spy;
  let setPreviewHidden: jasmine.Spy;
  let isPageHidden: boolean;
  let isWindowHidden: boolean;
  const added: [EventTarget, string, EventListenerOrEventListenerObject][] = [];

  const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };
  const isHidden = (): boolean => document.body.classList.contains(APP_LOCKED_CLASS);
  const screenEl = (): HTMLElement | null => document.querySelector('app-lock-screen');

  const setup = ({
    kind = 'phone' as 'phone' | 'desktop' | 'web',
    stored = {} as Pick<AppLockHost, 'loadEnabled' | 'saveEnabled'>,
  } = {}): void => {
    const base: AppLockHost = {
      getSupport: async () => ({ method: 'touchId', isReady: true }),
      verify,
      ...stored,
    };
    const host: AppLockHost | null =
      kind === 'web'
        ? null
        : kind === 'phone'
          ? { ...base, setPreviewHidden }
          : { ...base, isWindowHidden: async () => isWindowHidden };
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        { provide: APP_LOCK_HOST, useValue: host },
        { provide: SnackService, useValue: { open: snackOpen } },
      ],
    });
    service = TestBed.inject(AppLockService);
  };
  const setPageHidden = (val: boolean): void => {
    isPageHidden = val;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2027, 0, 2, 9));
    localStorage.setItem(APP_LOCK_KEY, 'true');
    verify = jasmine.createSpy('verify').and.resolveTo('canceled');
    snackOpen = jasmine.createSpy('open');
    setPreviewHidden = jasmine.createSpy('setPreviewHidden').and.resolveTo();
    isPageHidden = false;
    isWindowHidden = false;
    spyOnProperty(document, 'hidden').and.callFake(() => isPageHidden);
    spyOn(document, 'hasFocus').and.returnValue(true);
    // The service lives as long as the app; here its listeners must go again.
    for (const target of [window, document]) {
      const original = target.addEventListener.bind(target);
      spyOn(target as Window, 'addEventListener').and.callFake(((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean,
      ) => {
        added.push([target, type, listener]);
        original(type, listener, options);
      }) as typeof window.addEventListener);
    }
  });

  afterEach(async () => {
    await service.disable();
    for (const [target, type, listener] of added.splice(0)) {
      target.removeEventListener(type, listener, true);
      target.removeEventListener(type, listener);
    }
    jasmine.clock().uninstall();
    localStorage.removeItem(APP_LOCK_KEY);
    document.body.classList.remove(APP_LOCKED_CLASS);
    screenEl()?.remove();
  });

  it('is off until someone turns it on', () => {
    localStorage.removeItem(APP_LOCK_KEY);
    setup();
    service.init();
    expect(service.state()).toBe('open');
    expect(verify).not.toHaveBeenCalled();
  });

  it('never locks in a browser, whatever is stored', () => {
    setup({ kind: 'web' });
    service.init();
    service.lock();
    expect(service.state()).toBe('open');
  });

  it('locks by the setting the app around the page keeps, before the first render', async () => {
    // Signing in opens the Tauri app with empty web storage.
    localStorage.removeItem(APP_LOCK_KEY);
    setup({ kind: 'desktop', stored: { loadEnabled: async () => true } });
    await service.init();
    expect(service.isLocked()).toBeTrue();
  });

  it('follows that setting when it was turned off elsewhere', async () => {
    setup({ kind: 'desktop', stored: { loadEnabled: async () => false } });
    await service.init();
    expect(service.state()).toBe('open');
  });

  it('still starts, with its own copy, when that setting cannot be read', async () => {
    setup({
      kind: 'desktop',
      stored: { loadEnabled: () => Promise.reject(new Error('disk')) },
    });
    await service.init();
    expect(service.isLocked()).toBeTrue();
  });

  it('only switches once the setting is saved', async () => {
    localStorage.removeItem(APP_LOCK_KEY);
    verify.and.resolveTo('verified');
    const saveEnabled = jasmine
      .createSpy('saveEnabled')
      .and.rejectWith(new Error('disk'));
    setup({ kind: 'desktop', stored: { loadEnabled: async () => false, saveEnabled } });
    await service.init();
    await service.enable();
    expect(service.isEnabled()).toBeFalse();
    expect(snackOpen.calls.mostRecent().args[0].msg).toBe(T.APP_LOCK.SAVE_FAILED);
    saveEnabled.and.resolveTo();
    await service.enable();
    expect(saveEnabled).toHaveBeenCalledWith(true);
    expect(service.isEnabled()).toBeTrue();
  });

  it('hides the app at once on start and opens it after the check', async () => {
    let confirm!: (result: AppLockResult) => void;
    verify.and.returnValue(new Promise((resolve) => (confirm = resolve)));
    setup();
    service.init();
    expect(isHidden()).toBeTrue();
    expect(screenEl()).not.toBeNull();
    await flush();
    expect(verify).toHaveBeenCalledTimes(1);
    confirm('verified');
    await flush();
    expect(service.state()).toBe('open');
    expect(isHidden()).toBeFalse();
    expect(screenEl()).toBeNull();
  });

  it('stays locked when dismissed, asks again only by button, and offers no way around', async () => {
    setup();
    service.init();
    await flush();
    expect(service.failure()).toBe('canceled');
    setPageHidden(true);
    setPageHidden(false);
    await flush();
    expect(verify).toHaveBeenCalledTimes(1);
    service.openWithoutCheck();
    expect(service.isLocked()).toBeTrue();
    verify.and.resolveTo('verified');
    await service.unlock();
    expect(service.state()).toBe('open');
  });

  it('opens, and says so, where the device can no longer confirm anyone', async () => {
    verify.and.resolveTo('unavailable');
    setup();
    service.init();
    await flush();
    expect(service.state()).toBe('open');
    expect(service.isEnabled()).toBeTrue();
    const banner = TestBed.inject(BannerService);
    expect(banner.activeBanner()?.msg).toBe(T.APP_LOCK.OPENED_WITHOUT_CHECK);
    await service.disable();
    expect(banner.activeBanner()).toBeNull();
  });

  it('offers a way in when the check itself breaks', async () => {
    verify.and.rejectWith(new Error('broken'));
    setup();
    service.init();
    await flush();
    expect(service.isLocked()).toBeTrue();
    expect(service.failure()).toBe('error');
    service.openWithoutCheck();
    expect(service.state()).toBe('open');
  });

  it('ignores the answer of a prompt that made way for a newer one', async () => {
    const answers: ((result: AppLockResult) => void)[] = [];
    verify.and.callFake(() => new Promise((resolve) => answers.push(resolve)));
    setup();
    service.init();
    await flush();
    void service.unlock();
    await flush();
    answers[0]('error');
    await flush();
    expect(service.failure()).toBeNull();
    answers[1]('verified');
    await flush();
    expect(service.state()).toBe('open');
  });

  it('keeps shortcuts and pasted text away from the hidden app', () => {
    setup();
    service.init();
    const onKey = jasmine.createSpy('onKey');
    document.addEventListener('keydown', onKey);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
    expect(onKey).not.toHaveBeenCalled();
    service['_open']();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  describe('turning it on', () => {
    beforeEach(() => {
      localStorage.removeItem(APP_LOCK_KEY);
      setup();
      service.init();
    });

    it('needs one successful check', async () => {
      verify.and.resolveTo('verified');
      await service.enable();
      expect(service.isEnabled()).toBeTrue();
      expect(localStorage.getItem(APP_LOCK_KEY)).toBe('true');
      expect(setPreviewHidden).toHaveBeenCalledOnceWith(true);
      expect(service.state()).toBe('open');
      await service.disable();
      expect(localStorage.getItem(APP_LOCK_KEY)).toBe('false');
      expect(setPreviewHidden).toHaveBeenCalledWith(false);
    });

    it('stays off otherwise, with a message unless it was dismissed', async () => {
      await service.enable();
      expect(snackOpen).not.toHaveBeenCalled();
      verify.and.resolveTo('unavailable');
      await service.enable();
      expect(snackOpen).toHaveBeenCalledTimes(1);
      expect(service.isEnabled()).toBeFalse();
      expect(localStorage.getItem(APP_LOCK_KEY)).toBeNull();
    });
  });

  describe('on a phone', () => {
    beforeEach(async () => {
      verify.and.resolveTo('verified');
      setup();
      service.init();
      await flush();
      verify.calls.reset();
    });

    it('covers the tasks in the background and opens again after a short look away', () => {
      setPageHidden(true);
      expect(service.state()).toBe('covered');
      expect(isHidden()).toBeTrue();
      jasmine.clock().tick(APP_LOCK_AFTER_MS - 1);
      setPageHidden(false);
      expect(service.state()).toBe('open');
      expect(verify).not.toHaveBeenCalled();
    });

    it('asks after a minute away', () => {
      verify.and.returnValue(new Promise(() => {}));
      setPageHidden(true);
      jasmine.clock().tick(APP_LOCK_AFTER_MS);
      setPageHidden(false);
      expect(service.isLocked()).toBeTrue();
    });
  });

  describe('on a computer', () => {
    beforeEach(async () => {
      verify.and.resolveTo('verified');
      setup({ kind: 'desktop' });
      service.init();
      await flush();
      verify.and.returnValue(new Promise(() => {}));
    });
    const pass = async (ms: number): Promise<void> => {
      for (let past = 0; past < ms; past += APP_LOCK_POLL_MS) {
        jasmine.clock().tick(APP_LOCK_POLL_MS);
        await flush();
      }
    };

    it('stays open next to another window', async () => {
      window.dispatchEvent(new Event('blur'));
      await pass(APP_LOCK_AFTER_MS * 3);
      window.dispatchEvent(new Event('focus'));
      expect(service.state()).toBe('open');
    });

    it('locks after a minute minimized or in the tray', async () => {
      isWindowHidden = true;
      window.dispatchEvent(new Event('blur'));
      await flush();
      await pass(APP_LOCK_AFTER_MS - APP_LOCK_POLL_MS);
      expect(service.state()).toBe('open');
      await pass(APP_LOCK_POLL_MS);
      expect(service.isLocked()).toBeTrue();
    });

    it('goes by the clock when the timers of a hidden page stood still', async () => {
      isWindowHidden = true;
      window.dispatchEvent(new Event('blur'));
      await flush();
      jasmine.clock().mockDate(new Date(2027, 0, 2, 10));
      window.dispatchEvent(new Event('focus'));
      expect(service.isLocked()).toBeTrue();
    });
  });
});
