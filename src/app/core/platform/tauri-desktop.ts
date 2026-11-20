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

// Tauri v2 injects the documented global API before the renderer's modules load.
const tauriApi =
  typeof window === 'undefined'
    ? undefined
    : (window as Window & Partial<Record<'__TAURI__', TauriApi>>).__TAURI__;

export const IS_TAURI = tauriApi?.core?.isTauri?.() === true;

const getTauriApi = (): TauriApi => {
  if (!tauriApi || !IS_TAURI) {
    throw new Error('Tauri desktop APIs are unavailable');
  }
  return tauriApi;
};

export const tauriDesktop = {
  listenForAddTask: (callback: () => void): Promise<() => void> =>
    getTauriApi().event.listen('desktop:add-task', callback),
  listenForClose: (callback: (requestId: number) => void): Promise<() => void> =>
    getTauriApi().event.listen<number>('desktop:close-requested', ({ payload }) =>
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
