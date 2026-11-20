(() => {
  // WebView2 installs initialization scripts in subframes as well.
  if (window !== window.top || location.origin !== 'http://tauri.localhost') return;

  const capability = '__VAULT_CAPABILITY__';
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const request = (method, value) =>
    invoke('protected_account_session', { __proto__: null, capability, method, value });

  // Consume before loading plugins. Account mode does not run plugin scripts:
  // the one-shot boundary prevents ambient IPC access, not same-realm interception.
  let store = Object.freeze({
    load: () => request('load'),
    save: async (value) => {
      await request('save', value);
    },
    clear: async () => {
      await request('clear');
    },
    // Device-trust markers have a separate lifecycle and are not persisted here.
    loadDeviceToken: async () => null,
    saveDeviceToken: async () => {},
    forgetDeviceToken: async () => {},
  });
  Object.defineProperties(window, {
    __ULTRA_TASKS_TAURI_ACCOUNT_SYNC__: { value: true },
    consumeTauriAccountSessionStore: {
      value: () => {
        const claimed = store;
        store = null;
        return claimed;
      },
    },
  });
})();
