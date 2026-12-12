import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, timeout } from 'rxjs';
import { AssistantProjectAccess } from '../../../../../electron/shared-with-frontend/assistant-access.model';
import {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import {
  createErrorResponse,
  createSuccessResponse,
} from '../../../core/electron/local-rest-api-response';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { isReducerRejectedAction } from '../../../root-store/meta/reducer-failure-guard.meta-reducer';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { T } from '../../../t.const';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { msToString } from '../../../ui/duration/ms-to-string.pipe';
import { markAssistantTaskAction } from '../../../util/assistant-task-origin';
import { escapeHtml } from '../../../util/escape-html';
import { LocalExternalSyncSuppressionService } from '../../integrations/local-external-sync-suppression.service';
import { INBOX_PROJECT } from '../../project/project.const';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { selectTaskEntitiesInActiveProjects } from '../store/task.selectors';
import { getTaskPriority, TASK_PRIORITY_LABEL_KEY } from '../task-priority.const';
import { Task, TaskPriority } from '../task.model';
import {
  hasOnlyAssistantKeys,
  isAssistantId,
  isAssistantRecord,
  isAssistantRevision,
  parseAssistantAdvancedInput,
} from './assistant-advanced-input';
import {
  getAssistantTaskRevisionBasis,
  hashAssistantTaskBasis,
} from './assistant-task-revision';
import { isPersonalAssistantTask } from './assistant-task-series';

const MAX_TASKS = 20;
const APPROVAL_MS = 25_000;
type Reply = LocalRestApiResponsePayload;
type Version = { id: string; expectedRevision: string };
type Changes = {
  priority?: TaskPriority | null;
  timeEstimate?: number;
  isDone?: boolean;
};
type Snapshot = { task: Task; basis: string; projectTitle: string };

const reject = (requestId: string, code: string, status = 409): Reply =>
  createErrorResponse(requestId, status, code, code);

const isVersion = (value: unknown): value is Version =>
  isAssistantRecord(value) &&
  hasOnlyAssistantKeys(value, ['id', 'expectedRevision']) &&
  isAssistantId(value.id) &&
  isAssistantRevision(value.expectedRevision);

const parseChanges = (value: unknown): Changes | undefined => {
  if (
    !isAssistantRecord(value) ||
    !hasOnlyAssistantKeys(value, ['priority', 'timeEstimate', 'isDone'])
  )
    return undefined;
  const { priority, timeEstimate, isDone } = value;
  if (
    (priority === undefined && timeEstimate === undefined && isDone === undefined) ||
    (priority !== undefined &&
      priority !== null &&
      priority !== 1 &&
      priority !== 2 &&
      priority !== 3) ||
    (timeEstimate !== undefined &&
      (typeof timeEstimate !== 'number' ||
        !Number.isSafeInteger(timeEstimate) ||
        timeEstimate < 0)) ||
    (isDone !== undefined && typeof isDone !== 'boolean')
  )
    return undefined;
  return { priority, timeEstimate, isDone };
};

const changedFields = (
  task: Task,
  { priority, timeEstimate, isDone }: Changes,
): Changes => ({
  ...(priority !== undefined &&
    getTaskPriority(task.priority) !== priority && { priority }),
  ...(timeEstimate !== undefined &&
    task.timeEstimate !== timeEstimate && { timeEstimate }),
  ...(isDone !== undefined && task.isDone !== isDone && { isDone }),
});

/** A bounded workflow of ordinary, independently replayable task updates. */
@Injectable({ providedIn: 'root' })
export class AssistantTaskBatchService {
  private readonly _store = inject(Store);
  private readonly _active = this._store.selectSignal(selectTaskEntitiesInActiveProjects);
  private readonly _projects = this._store.selectSignal(selectUnarchivedProjects);
  private readonly _hydration = inject(HydrationStateService);
  private readonly _capture = inject(OperationCaptureService);
  private readonly _flush = inject(OperationWriteFlushService);
  private readonly _external = inject(LocalExternalSyncSuppressionService);
  private readonly _dialog = inject(MatDialog);
  private readonly _document = inject(DOCUMENT);
  private readonly _translate = inject(TranslateService);
  private _isConfirming = false;

  async handle({
    requestId,
    source,
    assistantAccess: access,
    body,
  }: LocalRestApiRequestPayload): Promise<Reply> {
    if (
      source !== 'mcp' ||
      !access?.scopes.includes('tasks:read') ||
      !access.scopes.includes('tasks:organize')
    ) {
      return reject(requestId, 'NOT_PERMITTED', 403);
    }
    const request = parseAssistantAdvancedInput(body);
    if (
      request?.action !== 'bulk_edit_tasks' ||
      request.id ||
      request.expectedRevision ||
      !hasOnlyAssistantKeys(request.args, ['tasks', 'changes'])
    )
      return reject(requestId, 'INVALID_INPUT', 400);

    const { tasks } = request.args;
    const changes = parseChanges(request.args.changes);
    if (
      !changes ||
      !Array.isArray(tasks) ||
      tasks.length < 1 ||
      tasks.length > MAX_TASKS ||
      !tasks.every(isVersion) ||
      new Set(tasks.map(({ id }) => id)).size !== tasks.length
    )
      return reject(requestId, 'INVALID_INPUT', 400);
    if (
      (changes.timeEstimate !== undefined && !access.scopes.includes('tasks:edit')) ||
      (changes.isDone !== undefined && !access.scopes.includes('tasks:complete'))
    ) {
      return reject(requestId, 'NOT_PERMITTED', 403);
    }
    const blocked = this._blocked(requestId);
    if (blocked) return blocked;

    const initial = this._selection(tasks, changes, access);
    if ('error' in initial)
      return reject(
        requestId,
        initial.error,
        initial.error === 'TASK_NOT_FOUND' ? 404 : 409,
      );
    const revisions = await Promise.all(
      initial.map(({ basis }) => hashAssistantTaskBasis(basis)),
    );
    if (
      !tasks.every(
        ({ expectedRevision }, index) => expectedRevision === revisions[index],
      ) ||
      !this._selectionMatches(initial, tasks, changes, access)
    )
      return reject(requestId, 'TASK_CHANGED');

    const updates = initial.flatMap(({ task, projectTitle }) => {
      const patch = changedFields(task, changes);
      return Object.keys(patch).length
        ? [{ id: task.id, title: task.title, projectTitle, changes: patch }]
        : [];
    });
    const changedIds = new Set(updates.map(({ id }) => id));
    const unchangedIds = tasks.map(({ id }) => id).filter((id) => !changedIds.has(id));
    if (!updates.length) {
      return createSuccessResponse(requestId, 200, {
        status: 'unchanged',
        updatedIds: [],
        unchangedIds,
      });
    }
    if (
      this._isConfirming ||
      this._document.visibilityState !== 'visible' ||
      this._dialog.openDialogs.some(
        ({ componentInstance }) => componentInstance instanceof DialogConfirmComponent,
      )
    ) {
      return reject(requestId, 'APPROVAL_REQUIRED');
    }

    this._isConfirming = true;
    try {
      const dialog = this._dialog.open<DialogConfirmComponent, unknown, boolean>(
        DialogConfirmComponent,
        {
          data: {
            title: T.G.EDIT,
            message: T.GCF.MISC.ASSISTANT_ACCESS.BULK_TOOL_CONFIRM,
            translateParams: {
              titles: updates
                .map(({ id, title, projectTitle }) =>
                  escapeHtml(
                    (title || id).slice(0, 240) + ' (' + projectTitle.slice(0, 60) + ')',
                  ),
                )
                .join(', '),
              changes: escapeHtml(this._describeChanges(changes)),
            },
            okTxt: T.G.SAVE,
          },
          restoreFocus: true,
        },
      );
      const approved = await firstValueFrom(
        dialog.afterClosed().pipe(timeout({ first: APPROVAL_MS, with: () => of(false) })),
        { defaultValue: false },
      );
      if (approved !== true) {
        dialog.close(false);
        return reject(requestId, 'APPROVAL_DECLINED');
      }
      if (!this._selectionMatches(initial, tasks, changes, access))
        return reject(requestId, 'TASK_CHANGED');
      const blockedAfterApproval = this._blocked(requestId);
      if (blockedAfterApproval) return blockedAfterApproval;
      return await this._apply(requestId, updates, unchangedIds);
    } finally {
      this._isConfirming = false;
    }
  }

  private _selection(
    versions: readonly Version[],
    changes: Changes,
    access: AssistantProjectAccess,
  ): Snapshot[] | { error: 'TASK_NOT_FOUND' | 'UNSUPPORTED_TASK' } {
    const entities = this._active();
    const projects = new Map(this._projects().map((project) => [project.id, project]));
    const parents =
      changes.timeEstimate === undefined
        ? undefined
        : new Set(Object.values(entities).map((task) => task?.parentId));
    const selected: Snapshot[] = [];
    for (const { id } of versions) {
      const task = Object.hasOwn(entities, id) ? entities[id] : undefined;
      const project = task?.projectId ? projects.get(task.projectId) : undefined;
      if (
        !task ||
        !project ||
        (access.projectIds !== null && !access.projectIds.includes(project.id))
      ) {
        return { error: 'TASK_NOT_FOUND' };
      }
      if (
        task.parentId ||
        task.repeatCfgId ||
        !isPersonalAssistantTask(task) ||
        (parents && (task.subTaskIds.length || parents.has(task.id)))
      )
        return { error: 'UNSUPPORTED_TASK' };
      selected.push({
        task,
        basis: getAssistantTaskRevisionBasis(task, access),
        projectTitle:
          project.id === INBOX_PROJECT.id
            ? this._translate.instant(T.G.INBOX_PROJECT_TITLE)
            : project.title,
      });
    }
    return selected;
  }

  private _selectionMatches(
    initial: readonly Snapshot[],
    versions: readonly Version[],
    changes: Changes,
    access: AssistantProjectAccess,
  ): boolean {
    const current = this._selection(versions, changes, access);
    return (
      !('error' in current) &&
      current.every(({ basis }, index) => basis === initial[index].basis)
    );
  }

  private _describeChanges({ priority, timeEstimate, isDone }: Changes): string {
    const t = (key: string): string => this._translate.instant(key);
    const labels: string[] = [];
    if (priority !== undefined) {
      labels.push(
        t(T.F.TASK.CMP.PRIORITY) +
          ' ' +
          t(
            priority === null
              ? T.F.TASK.CMP.PRIORITY_NONE
              : TASK_PRIORITY_LABEL_KEY[priority],
          ),
      );
    }
    if (timeEstimate === 0) {
      labels.push(t(T.F.TASK.CMP.CLEAR_ESTIMATE));
    } else if (timeEstimate !== undefined) {
      const components = [msToString(timeEstimate, true, true)];
      if (timeEstimate % 1000) components.push((timeEstimate % 1000) + ' ms');
      labels.push(t(T.F.TASK.CMP.ESTIMATE) + ' ' + components.filter(Boolean).join(' '));
    }
    if (isDone !== undefined) {
      labels.push(t(isDone ? T.F.TASK.CMP.MARK_DONE : T.F.TASK.CMP.MARK_UNDONE));
    }
    return labels.join(', ');
  }

  private _blocked(requestId: string): Reply | undefined {
    if (this._hydration.isApplyingRemoteOps()) return reject(requestId, 'APP_BUSY', 503);
    if (this._capture.hasUnrecoveredPersistFailure())
      return reject(requestId, 'PERSIST_DEGRADED', 503);
    return undefined;
  }

  private async _apply(
    requestId: string,
    updates: { id: string; changes: Changes }[],
    unchangedIds: string[],
  ): Promise<Reply> {
    let interrupted = false;
    try {
      for (const { id, changes } of updates) {
        const action = TaskSharedActions.updateTask({
          task: { id, changes },
          isIgnoreShortSyntax: true,
        });
        this._external.suppress(action);
        this._store.dispatch(markAssistantTaskAction(action));
        if (isReducerRejectedAction(action)) {
          interrupted = true;
          break;
        }
      }
    } catch {
      interrupted = true;
    }
    try {
      await this._flush.flushPendingWrites();
    } catch {
      return reject(requestId, 'OUTCOME_UNKNOWN', 503);
    }
    return interrupted || this._capture.hasUnrecoveredPersistFailure()
      ? reject(requestId, 'OUTCOME_UNKNOWN', 503)
      : createSuccessResponse(requestId, 200, {
          status: 'updated',
          updatedIds: updates.map(({ id }) => id),
          unchangedIds,
        });
  }
}
