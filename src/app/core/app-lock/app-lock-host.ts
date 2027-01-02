import { InjectionToken } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  AppLockResult,
  AppLockSupport,
} from '../../../../electron/shared-with-frontend/app-lock.model';
import { IS_ELECTRON, IS_TAURI } from '../../app.constants';
import { tauriDesktop } from '../platform/tauri-desktop';

/** The app around the page, which can ask the operating system who is there. */
export interface AppLockHost {
  /** Null where the operating system has nothing to ask with. */
  getSupport(): Promise<AppLockSupport | null>;
  verify(reason: string): Promise<AppLockResult>;
  /**
   * Tauri only: its local and account profiles have separate web storage, so the host
   * keeps the setting for both.
   */
  loadEnabled?(): Promise<boolean>;
  saveEnabled?(isEnabled: boolean): Promise<void>;
  /** Desktop only: minimized or in the tray. Phones report this as page visibility. */
  isWindowHidden?(): Promise<boolean>;
  /** Phones only: keeps the tasks out of the app switcher's picture. */
  setPreviewHidden?(isHidden: boolean): Promise<void>;
}

/** `AppLockPlugin.swift` and `AppLockPlugin.kt`. */
interface AppLockPlugin {
  getSupport(): Promise<{ support?: AppLockSupport | null }>;
  verify(options: { reason: string }): Promise<{ result: AppLockResult }>;
  setPreviewHidden(options: { isHidden: boolean }): Promise<void>;
}

const createHost = (): AppLockHost | null => {
  if (IS_ELECTRON || IS_TAURI) {
    const desktop = IS_TAURI ? tauriDesktop : window.ea;
    return {
      getSupport: () => desktop.getAppLockSupport(),
      verify: (reason) => desktop.verifyAppLock(reason),
      isWindowHidden: () => desktop.isAppWindowHidden(),
      ...(IS_TAURI && {
        loadEnabled: () => tauriDesktop.loadAppLockEnabled(),
        saveEnabled: (isEnabled: boolean) => tauriDesktop.saveAppLockEnabled(isEnabled),
      }),
    };
  }
  // The old Android shell has no Capacitor bridge, and so no lock.
  if (Capacitor.isNativePlatform()) {
    const plugin = registerPlugin<AppLockPlugin>('AppLock');
    return {
      getSupport: async () => (await plugin.getSupport()).support ?? null,
      verify: async (reason) => (await plugin.verify({ reason })).result,
      setPreviewHidden: (isHidden) => plugin.setPreviewHidden({ isHidden }),
    };
  }
  return null;
};

export const APP_LOCK_HOST = new InjectionToken<AppLockHost | null>('APP_LOCK_HOST', {
  providedIn: 'root',
  factory: createHost,
});
