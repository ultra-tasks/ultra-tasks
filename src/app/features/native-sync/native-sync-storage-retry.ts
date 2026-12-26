import { EncryptedSyncStorage } from '@sp/sync-providers/ultra-tasks';

/**
 * The installed account SDK 0.1.6 predates its large IndexedDB read recovery.
 * Retry the read, never the write or clear. Remove this compatibility guard
 * when the published SDK contains the equivalent bounded recovery.
 */
export class NativeSyncStorageRetry extends EncryptedSyncStorage {
  override async load(): ReturnType<EncryptedSyncStorage['load']> {
    let firstFailure: DOMException | undefined;
    for (const delay of [0, 100, 500, 1500]) {
      if (delay) await new Promise<void>((resolve) => setTimeout(resolve, delay));
      try {
        const state = await super.load();
        // A missing row after a read failure is not a clean empty account.
        if (state === null && firstFailure) throw firstFailure;
        return state;
      } catch (error) {
        if (
          !(error instanceof DOMException) ||
          (error.name !== 'UnknownError' && error.name !== 'DataError') ||
          error.message !== 'Failed to read large IndexedDB value'
        ) {
          throw error;
        }
        firstFailure ??= error;
      }
    }
    throw firstFailure!;
  }
}
