import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { androidInterface } from './android-interface';
import { ANDROID_WIDGET_DATA_KEY, AndroidWidgetData } from './android-widget.model';
import {
  resolveRemoteCurrentTask,
  selectAndroidWidgetData,
} from './store/android-widget.selectors';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { TrackingPresenceService } from '../tracking-presence/tracking-presence.service';
import { DroidLog } from '../../core/log';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { SuperSyncProvider } from '@sp/sync-providers/super-sync';

/**
 * The server sequence number up to which this device has applied Ultra Tasks sync
 * changes, or null with another or no provider. The widget works without it, so a
 * failed read must not cost the push. Waits for the provider to load: the first
 * push after a start would otherwise lack the number.
 */
export const getSuperSyncSeq = async (
  providerManager: Pick<
    SyncProviderManager,
    'activeProviderId$' | 'getProviderById' | 'isLocalDataFromOtherTarget'
  >,
): Promise<number | null> => {
  try {
    if (
      (await firstValueFrom(providerManager.activeProviderId$)) !==
      SyncProviderId.SuperSync
    ) {
      return null;
    }
    const provider = await providerManager.getProviderById(SyncProviderId.SuperSync);
    // Right after a switch the tasks here are still those of the other account
    if (!provider || (await providerManager.isLocalDataFromOtherTarget(provider))) {
      return null;
    }
    return await (provider as SuperSyncProvider).getLastServerSeq();
  } catch (e) {
    DroidLog.err('Failed to read the sync position for the widget', e);
    return null;
  }
};

/**
 * Pushes the current today-task snapshot to the native KeyValStore for the home
 * screen widget. Dedupes against the last successfully pushed blob so every
 * trigger path (state change, pause, post-sync) can call it unconditionally.
 */
@Injectable({ providedIn: 'root' })
export class WidgetDataService {
  private _store = inject(Store);
  private _trackingPresence = inject(TrackingPresenceService);
  private _providerManager = inject(SyncProviderManager);
  private _lastPushedJson: string | null = null;
  private _pendingPush: Promise<void> = Promise.resolve();

  /** Runs pushes one after another, so an older state never lands after a newer one. */
  pushCurrent(): Promise<void> {
    this._pendingPush = this._pendingPush.then(() =>
      this._pushCurrentNow().catch((e) => DroidLog.err('Failed to push widget data', e)),
    );
    return this._pendingPush;
  }

  private async _pushCurrentNow(): Promise<void> {
    // Before the state: sync stores this position only after applying the changes
    // up to it, so the state read next contains at least those.
    const syncedSeq = await getSuperSyncSeq(this._providerManager);
    const data = await firstValueFrom(this._store.select(selectAndroidWidgetData));
    // The selector only knows about local tracking; when nothing is tracked here,
    // fall back to the last-known remote tracking-presence session (SuperSync
    // only) so the widget can still say "tracking on <device>".
    let currentTask = data.currentTask;
    if (!currentTask) {
      const taskEntities = await firstValueFrom(this._store.select(selectTaskEntities));
      currentTask = resolveRemoteCurrentTask(
        this._trackingPresence.remoteSessionView(),
        taskEntities,
      );
    }
    const payload: AndroidWidgetData = {
      ...data,
      currentTask,
      ...(syncedSeq !== null && { syncedSeq }),
    };
    const json = JSON.stringify(payload);
    // Compare the WHOLE blob, not just the tasks: at day rollover the list is often
    // byte-identical and only the staleness stamp moves, and that push is the single
    // thing that un-outdates the widget. Narrowing this key would silently restore
    // #9098. (Not unit-tested — androidInterface is a module-level window capture, so
    // this method is unreachable from Karma; see android-widget.effects.ts for the
    // codebase's export-the-pure-logic pattern.)
    if (json === this._lastPushedJson) {
      return;
    }
    try {
      await androidInterface.saveToDbWrapped(ANDROID_WIDGET_DATA_KEY, json);
      androidInterface.updateWidget?.();
      // only remember successful pushes, so a failed one is retried next trigger
      this._lastPushedJson = json;
    } catch (e) {
      DroidLog.err('Failed to push widget data', e);
    }
  }
}
