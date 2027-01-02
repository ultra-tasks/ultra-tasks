import type { WebFetchFactory } from '@sp/sync-providers/platform';
import { IS_TAURI } from '../../../core/platform/tauri-desktop';
import { tauriFetch } from '../../../core/platform/tauri-fetch';

/**
 * Factory shape (rather than a stored reference) so the lookup happens
 * at call time: Capacitor's `native-bridge.js` patches `window.fetch`
 * asynchronously during boot, and `CapacitorWebFetch` holds the original
 * unpatched fetch needed on iOS to bypass URLSession.shared.
 */
export const APP_WEB_FETCH: WebFetchFactory = () =>
  IS_TAURI
    ? tauriFetch
    : (((globalThis as Record<string, unknown>).CapacitorWebFetch as typeof fetch) ??
      fetch);
