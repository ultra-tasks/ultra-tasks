import { inject, Injectable, Injector } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { createEffect } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { combineLatest, merge } from 'rxjs';
import {
  concatMap,
  debounceTime,
  filter,
  first,
  map,
  pairwise,
  startWith,
  switchMap,
  tap,
} from 'rxjs/operators';
import { IS_ANDROID_WEB_VIEW } from '../../../util/is-android-web-view';
import { androidInterface } from '../android-interface';
import { WidgetDataService } from '../widget-data.service';
import { TrackingPresenceService } from '../../tracking-presence/tracking-presence.service';
import { TaskService } from '../../tasks/task.service';
import { SnackService } from '../../../core/snack/snack.service';
import { DroidLog } from '../../../core/log';
import { T } from '../../../t.const';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { DataInitStateService } from '../../../core/data-init/data-init-state.service';
import { selectAndroidWidgetData } from './android-widget.selectors';
import { selectTaskEntities } from '../../tasks/store/task.selectors';
import { Dictionary } from '@ngrx/entity';
import { Task } from '../../tasks/task.model';
import { selectProjectFeatureState } from '../../project/store/project.selectors';
import { selectTagFeatureState } from '../../tag/store/tag.reducer';
import { Tag } from '../../tag/tag.model';
import { Project } from '../../project/project.model';
import { Router } from '@angular/router';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { SyncProviderManager } from '../../../op-log/sync-providers/provider-manager.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { getDeferredActions } from '../../../op-log/capture/operation-capture.meta-reducer';

/**
 * Decides which queued widget checkbox taps become setDone()/setUnDone() calls.
 * The queue is a last-wins map `{taskId: targetIsDone}`; missing tasks (deleted
 * since the tap) and tasks already in the target state are skipped so stale
 * queue entries never produce redundant update ops. Exported for direct
 * testing — the effect itself is gated by IS_ANDROID_WEB_VIEW.
 */
export const getTaskDoneChangesToApply = (
  queueJson: string,
  taskEntities: Dictionary<Task>,
): { id: string; isDone: boolean }[] => {
  let targets: unknown;
  try {
    targets = JSON.parse(queueJson);
  } catch (e) {
    DroidLog.err('Failed to parse widget done queue', e);
    return [];
  }
  if (typeof targets !== 'object' || targets === null || Array.isArray(targets)) {
    return [];
  }
  return Object.entries(targets as Record<string, unknown>)
    .filter(([id, isDone]) => {
      const task = taskEntities[id];
      return typeof isDone === 'boolean' && !!task && task.isDone !== isDone;
    })
    .map(([id, isDone]) => ({ id, isDone: isDone as boolean }));
};

export type WidgetDoneAckDeps = {
  flushPendingWrites: () => Promise<void>;
  hasUnrecoveredPersistFailure: () => boolean;
  hasDeferredActions: () => boolean;
  ack: (queueJson: string) => void;
};

/**
 * Removes drained taps from the native queue only once their ops are in the op
 * log. A WebView that Android has frozen applies a tap in memory but cannot
 * write it, and the process may be killed before it can
 * (docs/plans/2026-10-30-narrow-mobile-background-sync.md § 17). Taps left in
 * the queue are read again by the next drain, which skips the ones whose task
 * already has the target state.
 */
export const ackWidgetDoneQueueOnceWritten = async (
  queueJson: string,
  deps: WidgetDoneAckDeps,
): Promise<void> => {
  try {
    await deps.flushPendingWrites();
  } catch (e) {
    DroidLog.err('Widget done queue kept: op writes did not finish', e);
    return;
  }
  // The flush also resolves after a failed write; such a change exists only in
  // memory and is gone after the reload the user is asked for.
  if (deps.hasUnrecoveredPersistFailure()) {
    DroidLog.err('Widget done queue kept: an op write failed');
    return;
  }
  // A tap applied while remote ops were being applied is buffered, not counted
  // by the flush, and stays buffered until its op is written.
  if (deps.hasDeferredActions()) {
    DroidLog.log('Widget done queue kept: a change is still buffered');
    return;
  }
  deps.ack(queueJson);
};

/** Marks a queued widget open request as a tag; a bare id is a project. */
const WIDGET_TAG_KEY_PREFIX = 'tag:';

/**
 * The route a project or tag widget tap opens, from the key native queued
 * (`TaskListWidgetProvider` / `WidgetSource` in Kotlin), or null when the list
 * is gone so the current route stays.
 */
export const getWidgetListRoute = (
  key: string,
  projects: Dictionary<Project>,
  tags: Dictionary<Tag>,
): string | null => {
  if (key.startsWith(WIDGET_TAG_KEY_PREFIX)) {
    const tagId = key.slice(WIDGET_TAG_KEY_PREFIX.length);
    return tags[tagId] ? `tag/${tagId}/tasks` : null;
  }
  return projects[key] ? `project/${key}/tasks` : null;
};

@Injectable()
export class AndroidWidgetEffects {
  private _store = inject(Store);
  private _injector = inject(Injector);
  private _widgetDataService = inject(WidgetDataService);
  private _trackingPresence = inject(TrackingPresenceService);
  private _taskService = inject(TaskService);
  private _snackService = inject(SnackService);
  private _hydrationState = inject(HydrationStateService);
  private _dataInitState = inject(DataInitStateService);
  private _router = inject(Router);
  private _opWriteFlush = inject(OperationWriteFlushService);
  private _opCapture = inject(OperationCaptureService);

  // The selector emission is only a change trigger; pushCurrent() re-reads the
  // store at push time (fresher than debounce-stale data) and dedupes itself.
  pushOnStateChange$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        this._store.select(selectAndroidWidgetData).pipe(
          filter(() => !this._hydrationState.isApplyingRemoteOps()),
          debounceTime(500),
          tap(() => this._widgetDataService.pushCurrent()),
        ),
      { dispatch: false },
    );

  // Remote tracking-presence (SuperSync only) lives in a service signal, not the
  // store, so store-selector emissions never fire for it — this is its own
  // trigger for the widget's currentTask fallback.
  pushOnRemoteSessionChange$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        toObservable(this._trackingPresence.remoteSessionView, {
          injector: this._injector,
        }).pipe(
          filter(() => !this._hydrationState.isApplyingRemoteOps()),
          debounceTime(500),
          tap(() => this._widgetDataService.pushCurrent()),
        ),
      { dispatch: false },
    );

  // The guard above drops ALL emissions while remote ops are applied and nothing
  // re-emits afterwards, so without this the widget would miss synced changes
  // until the next local edit. Push once whenever the sync window closes.
  pushOnSyncWindowEnd$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        this._hydrationState.isInSyncWindow$.pipe(
          pairwise(),
          filter(([wasInWindow, isInWindow]) => wasInWindow && !isInWindow),
          tap(() => this._widgetDataService.pushCurrent()),
        ),
      { dispatch: false },
    );

  // A new login: the background worker reads that account from now on, and must not
  // lay its changes over a snapshot of the tasks synced with the previous one.
  pushOnSyncAccountChange$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        this._dataInitState.isAllDataLoadedInitially$.pipe(
          first(),
          switchMap(
            () => this._injector.get(SyncProviderManager).currentProviderPrivateCfg$,
          ),
          filter(() => !this._hydrationState.isApplyingRemoteOps()),
          tap(() => this._widgetDataService.pushCurrent()),
        ),
      { dispatch: false },
    );

  // Last chance to hand the freshest state to the widget before the WebView may
  // be frozen or killed in the background — deliberately not debounced.
  pushOnPause$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        androidInterface.onPause$.pipe(tap(() => this._widgetDataService.pushCurrent())),
      { dispatch: false },
    );

  // Single delivery path for widget done-taps: cold start by startWith (the
  // native onResume call runs before this bundle defines onResume$ and is
  // dropped), background→foreground by onResume$, taps while the app is alive
  // by the contentless native drain signal. The queue read does not clear, so
  // overlapping triggers read the same taps; only the first finds a task to change.
  drainWidgetDoneQueue$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        merge(
          androidInterface.onResume$,
          androidInterface.onWidgetDoneDrainRequest$,
        ).pipe(
          startWith(undefined),
          concatMap(() =>
            this._dataInitState.isAllDataLoadedInitially$.pipe(
              first(),
              switchMap(() => this._store.select(selectTaskEntities).pipe(first())),
            ),
          ),
          tap((taskEntities) => this._drainDoneQueue(taskEntities)),
        ),
      { dispatch: false },
    );

  drainWidgetProjectOpenQueue$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        androidInterface.onWidgetProjectOpenDrainRequest$.pipe(
          tap(() => {
            const projectId = androidInterface.getWidgetProjectToOpen?.();
            if (projectId) {
              androidInterface.onWidgetProjectOpen$.next(projectId);
            }
          }),
        ),
      { dispatch: false },
    );

  openWidgetProject$ =
    IS_ANDROID_WEB_VIEW &&
    createEffect(
      () =>
        androidInterface.onWidgetProjectOpen$.pipe(
          concatMap((key) =>
            this._dataInitState.isAllDataLoadedInitially$.pipe(
              first(),
              switchMap(() =>
                combineLatest([
                  this._store.select(selectProjectFeatureState),
                  this._store.select(selectTagFeatureState),
                ]).pipe(
                  first(),
                  map(([projectState, tagState]) =>
                    getWidgetListRoute(key, projectState.entities, tagState.entities),
                  ),
                ),
              ),
            ),
          ),
          filter((route): route is string => route !== null),
          tap((route) => this._router.navigate([route])),
        ),
      { dispatch: false },
    );

  private _drainDoneQueue(taskEntities: Dictionary<Task>): void {
    const ack = androidInterface.ackWidgetDoneQueue?.bind(androidInterface);
    // A native shell without ack (legacy online-mode APK) only has get-and-clear.
    const queueJson = ack
      ? androidInterface.peekWidgetDoneQueue?.()
      : androidInterface.getWidgetDoneQueue?.();
    if (!queueJson) {
      return;
    }
    const changes = getTaskDoneChangesToApply(queueJson, taskEntities);
    for (const change of changes) {
      if (change.isDone) {
        this._taskService.setDone(change.id);
      } else {
        this._taskService.setUnDone(change.id);
      }
    }
    DroidLog.log('Drained widget done queue', { changeCount: changes.length });

    if (changes.length > 0) {
      this._snackService.open({
        type: 'SUCCESS',
        msg: T.F.ANDROID.WIDGET_TASKS_UPDATED,
        translateParams: { count: changes.length },
      });
    }

    if (ack) {
      void ackWidgetDoneQueueOnceWritten(queueJson, {
        flushPendingWrites: () => this._opWriteFlush.flushPendingWrites(),
        hasUnrecoveredPersistFailure: () =>
          this._opCapture.hasUnrecoveredPersistFailure(),
        hasDeferredActions: () => getDeferredActions().length > 0,
        ack,
      });
    }
  }
}
