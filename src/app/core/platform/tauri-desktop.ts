import type { AccountSessionStoreApi } from '../../../../electron/shared-with-frontend/account-session-api';

interface TauriApi {
  core: {
    isTauri(): boolean;
    invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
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

const getTauriApi = (): TauriApi => {
  if (!tauriApi || !IS_TAURI) {
    throw new Error('Tauri desktop APIs are unavailable');
  }
  return tauriApi;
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
  ready: (): Promise<void> => getTauriApi().core.invoke('desktop_ready'),
  completeClose: (requestId: number, allow: boolean): Promise<void> =>
    getTauriApi().core.invoke('complete_close', { requestId, allow }),
  showOrFocus: (): Promise<void> => getTauriApi().core.invoke('show_or_focus'),
  requestAttention: (): Promise<void> => getTauriApi().core.invoke('request_attention'),
  openExternal: (url: string): Promise<void> =>
    getTauriApi().core.invoke('open_external', { url }),
  saveTextFile: (filename: string, data: string): Promise<boolean> =>
    getTauriApi().core.invoke('save_text_file', { filename, data }),
  showNotification: (title: string, body: string): Promise<void> =>
    getTauriApi().core.invoke('show_notification', { title, body }),
};
