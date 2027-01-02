/** What the operating system asks for; it only names the button and the setting. */
export type AppLockMethod = 'touchId' | 'faceId' | 'windowsHello' | 'biometrics';

export interface AppLockSupport {
  method: AppLockMethod;
  /** A fingerprint, face or PIN is set up, so the lock can be switched on. */
  isReady: boolean;
}

/**
 * - `verified`: the operating system confirmed the person.
 * - `canceled`: nobody was confirmed (dismissed, no match); ask again.
 * - `unavailable`: this device can't confirm anyone (no device password or PIN).
 * - `error`: the check itself broke.
 */
export type AppLockResult = 'verified' | 'canceled' | 'unavailable' | 'error';
