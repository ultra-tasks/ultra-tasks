import type { AccountSessionStoreApi } from '../../../../electron/shared-with-frontend/account-session-api';
import type {
  NativeGlassMaterial,
  NativeGlassState,
} from '../../../../electron/shared-with-frontend/native-glass.model';
import type {
  AppLockResult,
  AppLockSupport,
} from '../../../../electron/shared-with-frontend/app-lock.model';
import { IS_MAC } from '../../util/is-mac';

interface TauriApi {
  core: {
    isTauri(): boolean;
    invoke<T>(command: string, args?: Record<string, unknown> | Uint8Array): Promise<T>;
  };
  event: {
    listen<T>(
      event: string,
      callback: (event: { payload: T }) => void,
    ): Promise<() => void>;
  };
}

type TauriWindow = Window &
  Partial<Record<'__TAURI__', TauriApi>> &
  Partial<Record<'__ULTRA_TASKS_TAURI_ACCOUNT_SYNC__', boolean>> & {
    consumeTauriAccountSessionStore?: () => AccountSessionStoreApi | null;
  };

// Tauri v2 injects the documented global API before the renderer's modules load.
const desktopWindow = typeof window === 'undefined' ? undefined : (window as TauriWindow);
const tauriApi = desktopWindow?.__TAURI__;
const claimAccountSessionStore = desktopWindow?.consumeTauriAccountSessionStore;

export const IS_TAURI = tauriApi?.core?.isTauri?.() === true;
export const IS_TAURI_ACCOUNT_SYNC =
  IS_TAURI && desktopWindow?.__ULTRA_TASKS_TAURI_ACCOUNT_SYNC__ === true;

export const getTauriApi = (): TauriApi => {
  if (!tauriApi || !IS_TAURI) {
    throw new Error('Tauri desktop APIs are unavailable');
  }
  return tauriApi;
};

export interface TauriOAuthAnswer {
  code: string | null;
  error: string | null;
  state: string | null;
}

export interface TauriAssistantRequest {
  requestId: number;
  connectionId: string;
  /** What the user granted this connection, as stored. */
  grant: unknown;
  body: string;
  mcpMethod: string | null;
  protocolVersion: string | null;
}

/** Requests from AI assistants that the host accepted (see assistant_server.rs). */
export const tauriAssistantBridge = {
  listen: (callback: (request: TauriAssistantRequest) => void): Promise<() => void> =>
    getTauriApi().event.listen<TauriAssistantRequest>(
      'assistant:request',
      ({ payload }) => callback(payload),
    ),
  ready: (): Promise<void> => getTauriApi().core.invoke('assistant_bridge_ready'),
  isAllowed: (requestId: number): Promise<boolean> =>
    getTauriApi().core.invoke('assistant_request_allowed', { requestId }),
  respond: (reply: {
    requestId: number;
    status: number;
    body: string | null;
    isUse: boolean;
  }): Promise<void> => getTauriApi().core.invoke('assistant_respond', reply),
};

export const tauriDesktop = {
  consumeAccountSessionStore: (): AccountSessionStoreApi | null =>
    IS_TAURI_ACCOUNT_SYNC ? (claimAccountSessionStore?.() ?? null) : null,
  listenForAddTask: (callback: () => void): Promise<() => void> =>
    getTauriApi().event.listen('desktop:add-task', callback),
  listenForClose: (callback: (requestId: number) => void): Promise<() => void> =>
    getTauriApi().event.listen<number>('desktop:close-requested', ({ payload }) =>
      callback(payload),
    ),
  listenForCloseExpiry: (callback: (requestId: number) => void): Promise<() => void> =>
    getTauriApi().event.listen<number>('desktop:close-expired', ({ payload }) =>
      callback(payload),
    ),
  /** The macOS window always has the blurred material behind the page. */
  getNativeGlassMaterial: (): NativeGlassMaterial | null =>
    IS_TAURI && IS_MAC ? 'vibrancy' : null,
  setNativeGlass: ({ isEnabled, themeSource }: NativeGlassState): void => {
    const theme = isEnabled && themeSource !== 'system' ? themeSource : null;
    void getTauriApi().core.invoke('set_window_theme', { theme });
  },
  getAppLockSupport: (): Promise<AppLockSupport | null> =>
    getTauriApi().core.invoke('app_lock_support'),
  verifyAppLock: (reason: string): Promise<AppLockResult> =>
    getTauriApi().core.invoke('app_lock_verify', { reason }),
  /** One setting for the local and the account profile, whose web storage is separate. */
  loadAppLockEnabled: (): Promise<boolean> =>
    getTauriApi().core.invoke('app_lock_is_enabled'),
  saveAppLockEnabled: (isEnabled: boolean): Promise<void> =>
    getTauriApi().core.invoke('app_lock_set_enabled', { isEnabled }),
  isAppWindowHidden: (): Promise<boolean> =>
    getTauriApi().core.invoke('app_lock_is_window_hidden'),
  ready: (): Promise<void> => getTauriApi().core.invoke('desktop_ready'),
  /** Whether closing the window hides it to the tray instead of quitting. */
  setCloseToTray: (isEnabled: boolean): Promise<void> =>
    getTauriApi().core.invoke('set_close_to_tray', { isEnabled }),
  completeClose: (requestId: number, allow: boolean): Promise<void> =>
    getTauriApi().core.invoke('complete_close', { requestId, allow }),
  showOrFocus: (): Promise<void> => getTauriApi().core.invoke('show_or_focus'),
  requestAttention: (): Promise<void> => getTauriApi().core.invoke('request_attention'),
  /** Waits for the browser on a local port, and returns it. Only one sign-in at a time. */
  preparePluginOAuth: (port?: number): Promise<number> =>
    getTauriApi().core.invoke('prepare_plugin_oauth', { port }),
  listenForPluginOAuth: (
    callback: (answer: TauriOAuthAnswer) => void,
  ): Promise<() => void> =>
    getTauriApi().event.listen<TauriOAuthAnswer>('plugin-oauth:callback', ({ payload }) =>
      callback(payload),
    ),
  /** See tauri-fetch.ts for what the bytes hold. */
  webRequest: (frame: Uint8Array): Promise<ArrayBuffer | number[]> =>
    getTauriApi().core.invoke('web_request', frame),
  openExternal: (url: string): Promise<void> =>
    getTauriApi().core.invoke('open_external', { url }),
  saveTextFile: (filename: string, data: string): Promise<boolean> =>
    getTauriApi().core.invoke('save_text_file', { filename, data }),
  /** Restarts the app into its local or its account profile, which keep separate data. */
  switchProfile: (profile: 'local' | 'account', handover?: string): Promise<void> =>
    getTauriApi().core.invoke('switch_profile', { profile, handover }),
  /** Tasks taken along from the local profile. They stay until they are cleared. */
  loadAccountHandover: (): Promise<string | null> =>
    getTauriApi().core.invoke('load_account_handover'),
  clearAccountHandover: (): Promise<void> =>
    getTauriApi().core.invoke('clear_account_handover'),
  /** Automatic backups of the open profile. Files are addressed by name only. */
  backupFolder: (): Promise<string> => getTauriApi().core.invoke('backup_folder'),
  openBackupFolder: (): Promise<void> => getTauriApi().core.invoke('open_backup_folder'),
  /** Newest first. */
  listBackups: (): Promise<{ name: string; created: number }[]> =>
    getTauriApi().core.invoke('list_backups'),
  loadBackup: (name: string): Promise<string> =>
    getTauriApi().core.invoke('load_backup', { name }),
  saveBackup: (name: string, data: string): Promise<void> =>
    getTauriApi().core.invoke('save_backup', { name, data }),
  removeBackups: (names: string[]): Promise<void> =>
    getTauriApi().core.invoke('remove_backups', { names }),
  showNotification: (title: string, body: string): Promise<void> =>
    getTauriApi().core.invoke('show_notification', { title, body }),
};
