import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, first } from 'rxjs/operators';
import { SyncCycleGuardService } from '../../op-log/sync/sync-cycle-guard.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SYNC_WAIT_TIMEOUT_MS } from './sync.const';

/** Retry once after the active sync drains, but never against a different target. */
export const retrySyncAfterGuard = async (
  guard: SyncCycleGuardService,
  providerManager: SyncProviderManager,
  destroyRef: DestroyRef,
  sync: () => Promise<unknown>,
): Promise<void> => {
  const epoch = providerManager.syncEpoch;
  const syncIfCurrent = (): void => {
    if (providerManager.syncEpoch === epoch) {
      void sync();
    }
  };
  if (await guard.waitUntilFree(SYNC_WAIT_TIMEOUT_MS)) {
    syncIfCurrent();
  } else if (providerManager.syncEpoch === epoch) {
    // A timeout is not a claim on the cycle. Retry once when it actually becomes idle.
    guard.isActive$
      .pipe(
        filter((active) => !active),
        first(),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(() => {
        void Promise.resolve().then(syncIfCurrent);
      });
  }
};
