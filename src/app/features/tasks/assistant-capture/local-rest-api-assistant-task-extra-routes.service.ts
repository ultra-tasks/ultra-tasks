import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Action, Store } from '@ngrx/store';
import { firstValueFrom, of, timeout } from 'rxjs';
import {
  ASSISTANT_TASK_TOOLS,
  AssistantAdvancedTaskRequest,
  AssistantProjectAccess,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import { LOCAL_REST_API_FEATURE_ROUTES } from '../../../core/electron/local-rest-api-feature-routes';
import {
  createErrorResponse,
  createSuccessResponse,
} from '../../../core/electron/local-rest-api-response';
import { ArchiveOperationHandler } from '../../../op-log/apply/archive-operation-handler.service';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { isReducerRejectedAction } from '../../../root-store/meta/reducer-failure-guard.meta-reducer';
import { T } from '../../../t.const';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { markAssistantTaskAction } from '../../../util/assistant-task-origin';
import { TaskArchiveService } from '../../archive/task-archive.service';
import { LocalExternalSyncSuppressionService } from '../../integrations/local-external-sync-suppression.service';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { LocalRestApiTaskRepeatCfgRoutesService } from '../../task-repeat-cfg/local-rest-api-task-repeat-cfg-routes.service';
import { TaskRepeatCfg } from '../../task-repeat-cfg/task-repeat-cfg.model';
import { TaskRepeatCfgService } from '../../task-repeat-cfg/task-repeat-cfg.service';
import { RecentlyDeletedService } from '../recently-deleted/recently-deleted.service';
import { RecentlyDeletedEntry } from '../recently-deleted/recently-deleted.util';
import {
  selectTaskEntities,
  selectTaskEntitiesInActiveProjects,
} from '../store/task.selectors';
import {
  addTaskAttachment,
  deleteTaskAttachment,
  updateTaskAttachment,
} from '../task-attachment/task-attachment.actions';
import { Task, TaskWithSubTasks } from '../task.model';
import { getTaskPriority } from '../task-priority.const';
import { TaskService } from '../task.service';
import { nanoid } from 'nanoid';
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
import {
  isAssistantSeriesInProject,
  isPersonalAssistantTask,
} from './assistant-task-series';

const ARCHIVE_PAGE_SIZE = 30;
const MAX_APPROVAL_SECONDS = 25;
const MAX_DELETE_ROOTS = 20;
const MAX_DELETE_TASKS = 100;
type Reply = LocalRestApiResponsePayload;
type Grant = AssistantProjectAccess;
type Entities = Record<string, Task | undefined>;
type TaskVersion = { id: string; expectedRevision: string };

const error = (requestId: string, code: string, status = 409): Reply =>
  createErrorResponse(requestId, status, code, code);

const isPersonalTask = isPersonalAssistantTask;

const findTask = (entities: Entities, id: string): Task | undefined =>
  Object.hasOwn(entities, id) ? entities[id] : undefined;

const urlForLink = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
};

const parseTaskVersion = (raw: unknown): TaskVersion | undefined =>
  isAssistantRecord(raw) &&
  hasOnlyAssistantKeys(raw, ['id', 'expectedRevision']) &&
  isAssistantId(raw.id) &&
  isAssistantRevision(raw.expectedRevision)
    ? { id: raw.id, expectedRevision: raw.expectedRevision }
    : undefined;

/** Private MCP routes backed by the same archive, trash, repeat and attachment paths as the app. */
@Injectable({ providedIn: 'root' })
export class LocalRestApiAssistantTaskExtraRoutesService {
  private readonly _store = inject(Store);
  private readonly _taskService = inject(TaskService);
  private readonly _archive = inject(TaskArchiveService);
  private readonly _archiveOps = inject(ArchiveOperationHandler);
  private readonly _trash = inject(RecentlyDeletedService);
  private readonly _hydration = inject(HydrationStateService);
  private readonly _capture = inject(OperationCaptureService);
  private readonly _flush = inject(OperationWriteFlushService);
  private readonly _external = inject(LocalExternalSyncSuppressionService);
  private readonly _dialog = inject(MatDialog);
  private readonly _document = inject(DOCUMENT);
  private readonly _repeatService = inject(TaskRepeatCfgService);
  private readonly _repeatRoutes = inject(LOCAL_REST_API_FEATURE_ROUTES).find(
    (route): route is LocalRestApiTaskRepeatCfgRoutesService =>
      route instanceof LocalRestApiTaskRepeatCfgRoutesService,
  );
  private readonly _active = this._store.selectSignal(selectTaskEntitiesInActiveProjects);
  private readonly _all = this._store.selectSignal(selectTaskEntities);
  private readonly _projects = this._store.selectSignal(selectUnarchivedProjects);
  private _isConfirming = false;

  async handle({
    requestId,
    source,
    assistantAccess: grant,
    body,
  }: LocalRestApiRequestPayload): Promise<Reply> {
    if (!grant || source !== 'mcp') return error(requestId, 'NOT_PERMITTED', 403);
    const command = parseAssistantAdvancedInput(body);
    if (!command) return error(requestId, 'INVALID_INPUT', 400);
    if (
      !grant.scopes.includes('tasks:read') ||
      !grant.scopes.includes(ASSISTANT_TASK_TOOLS[command.action])
    )
      return error(requestId, 'NOT_PERMITTED', 403);

    const { action, id, args, expectedRevision } = command;
    switch (action) {
      case 'list_archived_tasks':
      case 'list_deleted_tasks':
        return this._list(requestId, grant, command);
      case 'delete_tasks':
        return this._delete(requestId, grant, args);
      case 'restore_archived_task':
      case 'restore_deleted_task':
        if (!id || !expectedRevision || Object.keys(args).length)
          return error(requestId, 'INVALID_INPUT', 400);
        return this._restore(
          requestId,
          grant,
          { id, expectedRevision },
          action === 'restore_deleted_task',
        );
      default:
        if (!id) return error(requestId, 'INVALID_INPUT', 400);
    }

    const task = this._activeTask(id, grant);
    if (!task) return error(requestId, 'TASK_NOT_FOUND', 404);
    if (action === 'get_task_recurrence' || action === 'set_task_recurrence') {
      return this._recurrence(requestId, grant, task, command);
    }
    if (action === 'list_task_attachments') {
      if (Object.keys(args).length) return error(requestId, 'INVALID_INPUT', 400);
      return createSuccessResponse(requestId, 200, {
        attachments: task.attachments.slice(0, 100).flatMap((attachment) => {
          if (!attachment.id) return [];
          const url =
            attachment.type === 'LINK' ? urlForLink(attachment.path) : undefined;
          return [
            {
              id: attachment.id,
              type: attachment.type,
              ...(url && { url, title: attachment.title?.slice(0, 500) }),
            },
          ];
        }),
        truncated: task.attachments.length > 100,
      });
    }
    if (!expectedRevision) return error(requestId, 'INVALID_INPUT', 400);
    const valid = await this._validateActiveVersion(grant, { id, expectedRevision });
    if (!valid) return error(requestId, 'TASK_CHANGED');
    if (!this._writable(valid, grant)) return error(requestId, 'UNSUPPORTED_TASK');
    const blocked = this._blocked(requestId);
    if (blocked) return blocked;
    if (action === 'archive_task')
      return this._archiveTask(requestId, valid, grant, args);
    return this._attachmentCommand(requestId, valid, command);
  }

  private _projectAllowed(projectId: Task['projectId'], grant: Grant): boolean {
    return (
      !!projectId &&
      (grant.projectIds === null || grant.projectIds.includes(projectId)) &&
      this._projects().some((project) => project.id === projectId)
    );
  }

  private _activeTask(id: string, grant: Grant): Task | undefined {
    const task = findTask(this._active(), id);
    return task && this._projectAllowed(task.projectId, grant) ? task : undefined;
  }

  private _writable(task: Task, grant: Grant): boolean {
    if (!isPersonalTask(task)) return false;
    if (!task.parentId) return true;
    const parent = this._activeTask(task.parentId, grant);
    return (
      !!parent &&
      !parent.parentId &&
      parent.projectId === task.projectId &&
      isPersonalTask(parent)
    );
  }

  private async _validateActiveVersion(
    grant: Grant,
    version: TaskVersion,
  ): Promise<Task | undefined> {
    const task = this._activeTask(version.id, grant);
    if (!task) return undefined;
    const basis = getAssistantTaskRevisionBasis(task, grant);
    if ((await hashAssistantTaskBasis(basis)) !== version.expectedRevision)
      return undefined;
    const current = this._activeTask(task.id, grant);
    return current && getAssistantTaskRevisionBasis(current, grant) === basis
      ? current
      : undefined;
  }

  private _family(
    task: Task,
    entities: Entities,
    grant: Grant,
  ): TaskWithSubTasks | undefined {
    if (!this._projectAllowed(task.projectId, grant) || !isPersonalTask(task))
      return undefined;
    const subTasks = Object.values(entities).filter(
      (sub): sub is Task => sub?.parentId === task.id,
    );
    if (
      subTasks.length !== task.subTaskIds.length ||
      subTasks.some(
        (sub) =>
          !task.subTaskIds.includes(sub.id) ||
          !isPersonalTask(sub) ||
          sub.projectId !== task.projectId ||
          sub.subTaskIds.length,
      )
    )
      return undefined;
    return { ...task, subTasks };
  }

  private _familyBasis(task: TaskWithSubTasks, grant: Grant, deletedAt?: number): string {
    return JSON.stringify([
      deletedAt,
      getAssistantTaskRevisionBasis(task, grant),
      task.subTasks.map((sub) => getAssistantTaskRevisionBasis(sub, grant)).sort(),
    ]);
  }

  private async _list(
    requestId: string,
    grant: Grant,
    { action, args }: AssistantAdvancedTaskRequest,
  ): Promise<Reply> {
    const { query, projectId, cursor, limit = ARCHIVE_PAGE_SIZE } = args;
    if (
      !hasOnlyAssistantKeys(args, ['query', 'projectId', 'cursor', 'limit']) ||
      (query !== undefined && (typeof query !== 'string' || query.length > 200)) ||
      (projectId !== undefined && !isAssistantId(projectId)) ||
      (cursor !== undefined && !isAssistantId(cursor)) ||
      typeof limit !== 'number' ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      return error(requestId, 'INVALID_INPUT', 400);
    const lowerQuery = typeof query === 'string' ? query.toLowerCase() : '';
    const matches = (task: Task): boolean =>
      this._projectAllowed(task.projectId, grant) &&
      isPersonalTask(task) &&
      (!projectId || task.projectId === projectId) &&
      (!cursor || task.id > cursor) &&
      (!lowerQuery || task.title.toLowerCase().includes(lowerQuery));

    let filtered: { task: TaskWithSubTasks; deletedAt?: number }[];
    if (action === 'list_archived_tasks') {
      const { entities } = await this._archive.load();
      // Index families once instead of scanning the entire archive per result.
      const children = new Map<string, Task[]>();
      const candidates: Task[] = [];
      for (const task of Object.values(entities)) {
        if (!task) continue;
        if (task.parentId) {
          const siblings = children.get(task.parentId) ?? [];
          siblings.push(task);
          children.set(task.parentId, siblings);
        } else if (matches(task)) candidates.push(task);
      }
      filtered = candidates.flatMap((task) => {
        const subTasks = children.get(task.id) ?? [];
        const family = this._family(
          task,
          Object.fromEntries(subTasks.map((sub) => [sub.id, sub])),
          grant,
        );
        return family ? [{ task: family }] : [];
      });
    } else {
      filtered = (await this._trash.getEntries()).flatMap((entry) => {
        if (!matches(entry.task)) return [];
        const task = this._trashFamily(entry, grant);
        return task ? [{ task, deletedAt: entry.deletedAt }] : [];
      });
    }
    const sorted = filtered.sort((a, b) =>
      a.task.id === b.task.id ? 0 : a.task.id < b.task.id ? -1 : 1,
    );
    const tasks = await Promise.all(
      sorted.slice(0, limit).map(async ({ task, deletedAt }) => ({
        id: task.id,
        title: task.title.slice(0, 500),
        projectId: task.projectId,
        subtaskCount: task.subTasks.length,
        ...(deletedAt !== undefined && { deletedAt }),
        revision: await hashAssistantTaskBasis(this._familyBasis(task, grant, deletedAt)),
      })),
    );
    const truncated = sorted.length > tasks.length;
    return createSuccessResponse(requestId, 200, {
      tasks,
      truncated,
      ...(truncated && { nextCursor: tasks[tasks.length - 1].id }),
    });
  }

  private _trashFamily(
    entry: RecentlyDeletedEntry,
    grant: Grant,
  ): TaskWithSubTasks | undefined {
    return this._family(
      entry.task,
      Object.fromEntries(entry.subTasks.map((sub) => [sub.id, sub])),
      grant,
    );
  }

  private async _archiveTask(
    requestId: string,
    task: Task,
    grant: Grant,
    args: Record<string, unknown>,
  ): Promise<Reply> {
    if (Object.keys(args).length) return error(requestId, 'INVALID_INPUT', 400);
    const family = this._family(task, this._all(), grant);
    if (!family || task.parentId) return error(requestId, 'UNSUPPORTED_TASK');
    return this._persist(requestId, { id: task.id, status: 'archived' }, () =>
      this._taskService.moveToArchive(family),
    );
  }

  private async _restore(
    requestId: string,
    grant: Grant,
    version: TaskVersion,
    fromTrash: boolean,
  ): Promise<Reply> {
    const read = async (): Promise<
      { task: TaskWithSubTasks; trash?: RecentlyDeletedEntry } | undefined
    > => {
      if (fromTrash) {
        const trash = (await this._trash.getEntries()).find(
          ({ id }) => id === version.id,
        );
        const task = trash && this._trashFamily(trash, grant);
        return task ? { task, trash } : undefined;
      }
      const { entities } = await this._archive.load();
      const snapshot = findTask(entities, version.id);
      const task = snapshot && this._family(snapshot, entities, grant);
      return (task && !task.parentId && { task }) || undefined;
    };
    const snapshot = await read();
    if (!snapshot) return error(requestId, 'TASK_NOT_FOUND', 404);
    const basis = this._familyBasis(snapshot.task, grant, snapshot.trash?.deletedAt);
    if ((await hashAssistantTaskBasis(basis)) !== version.expectedRevision)
      return error(requestId, 'TASK_CHANGED');
    if (
      fromTrash &&
      (
        await this._archive.getByIdBatch([
          snapshot.task.id,
          ...snapshot.task.subTasks.map(({ id }) => id),
        ])
      ).size !== 0
    ) {
      return error(requestId, 'TASK_CHANGED');
    }
    const current = await read();
    if (
      !current ||
      this._familyBasis(current.task, grant, current.trash?.deletedAt) !== basis ||
      [current.task, ...current.task.subTasks].some(
        (task) => !!findTask(this._all(), task.id),
      )
    )
      return error(requestId, 'TASK_CHANGED');
    return this._persist(requestId, { id: version.id, status: 'restored' }, async () => {
      if (current.trash) await this._trash.restore(current.trash);
      else this._taskService.restoreTask(current.task, current.task.subTasks);
      await this._archiveOps.whenLocalOperationsSettled();
      const ids = [current.task.id, ...current.task.subTasks.map(({ id }) => id)];
      if (
        ids.some((id) => !this._activeTask(id, grant)) ||
        (!current.trash && (await this._archive.getByIdBatch(ids)).size !== 0) ||
        (current.trash &&
          (await this._trash.getEntries()).some(({ id }) => id === version.id))
      ) {
        throw new Error('Restore was not verified');
      }
    });
  }

  private async _delete(
    requestId: string,
    grant: Grant,
    args: Record<string, unknown>,
  ): Promise<Reply> {
    const { tasks } = args;
    if (
      !hasOnlyAssistantKeys(args, ['tasks']) ||
      !Array.isArray(tasks) ||
      tasks.length === 0 ||
      tasks.length > MAX_DELETE_ROOTS
    ) {
      return error(requestId, 'INVALID_INPUT', 400);
    }
    const versions = tasks.map(parseTaskVersion);
    if (versions.some((version) => !version))
      return error(requestId, 'INVALID_INPUT', 400);
    const ids = versions.flatMap((version) => (version ? [version.id] : []));
    if (new Set(ids).size !== ids.length) return error(requestId, 'INVALID_INPUT', 400);
    if (this._approvalUnavailable()) return error(requestId, 'APPROVAL_REQUIRED');
    const blocked = this._blocked(requestId);
    if (blocked) return blocked;

    const validateSelection = async (): Promise<TaskWithSubTasks[] | undefined> => {
      const matches = await Promise.all(
        versions.map((version) => version && this._validateActiveVersion(grant, version)),
      );
      const families: TaskWithSubTasks[] = [];
      for (const match of matches) {
        // Each asynchronous hash may have finished earlier than its siblings.
        if (!match) return undefined;
        const task = this._activeTask(match.id, grant);
        if (
          !task ||
          getAssistantTaskRevisionBasis(task, grant) !==
            getAssistantTaskRevisionBasis(match, grant) ||
          !this._writable(task, grant) ||
          task.repeatCfgId ||
          (task.parentId && ids.includes(task.parentId))
        )
          return undefined;
        if (task.parentId && this._activeTask(task.parentId, grant)?.repeatCfgId)
          return undefined;
        const family = this._family(task, this._all(), grant);
        if (!family || family.subTasks.some((sub) => !!sub.repeatCfgId)) return undefined;
        families.push(family);
      }
      return families;
    };
    const selection = await validateSelection();
    if (!selection) return error(requestId, 'TASK_CHANGED');
    const affected = selection.flatMap((task) => [task, ...task.subTasks]);
    if (affected.length > MAX_DELETE_TASKS) return error(requestId, 'INVALID_INPUT', 400);
    const basis = selection.map((task) => this._familyBasis(task, grant));
    if (this._approvalUnavailable()) return error(requestId, 'APPROVAL_REQUIRED');

    this._isConfirming = true;
    try {
      const titles = affected
        .map((task) => this._escapeForDialog(task.title || task.id))
        .join(', ');
      const dialog = this._dialog.open<DialogConfirmComponent, unknown, boolean>(
        DialogConfirmComponent,
        {
          data: {
            title: T.G.DELETE,
            message: T.GCF.MISC.ASSISTANT_ACCESS.DELETE_TOOL_CONFIRM,
            translateParams: { titles },
            okTxt: T.G.DELETE,
            isDestructive: true,
          },
          restoreFocus: true,
        },
      );
      const approved = await firstValueFrom(
        dialog
          .afterClosed()
          .pipe(timeout({ first: MAX_APPROVAL_SECONDS * 1000, with: () => of(false) })),
        { defaultValue: false },
      );
      if (approved !== true) {
        dialog.close(false);
        return error(requestId, 'APPROVAL_DECLINED');
      }
      const current = await validateSelection();
      if (
        !current ||
        current.some((task, index) => this._familyBasis(task, grant) !== basis[index])
      )
        return error(requestId, 'TASK_CHANGED');
      return this._persist(requestId, { ids, status: 'deleted' }, () =>
        this._taskService.removeMultipleTasks(ids),
      );
    } finally {
      this._isConfirming = false;
    }
  }

  private _escapeForDialog(title: string): string {
    return title.slice(0, 300).replace(/[&<>"']/g, (character) => {
      switch (character) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        default:
          return '&#39;';
      }
    });
  }

  private _approvalUnavailable(): boolean {
    return (
      this._isConfirming ||
      this._document.visibilityState !== 'visible' ||
      this._dialog.openDialogs?.some(
        ({ componentInstance }) => componentInstance instanceof DialogConfirmComponent,
      )
    );
  }

  private _attachmentCommand(
    requestId: string,
    task: Task,
    { action, args }: AssistantAdvancedTaskRequest,
  ): Promise<Reply> {
    const { attachmentId, title, url } = args;
    const path = urlForLink(url);
    const isTitleValid =
      title === undefined ||
      (typeof title === 'string' && title.trim().length > 0 && title.length <= 500);
    if (!isTitleValid || (url !== undefined && !path))
      return Promise.resolve(error(requestId, 'INVALID_INPUT', 400));
    if (action === 'add_task_link') {
      if (!path || !hasOnlyAssistantKeys(args, ['title', 'url']))
        return Promise.resolve(error(requestId, 'INVALID_INPUT', 400));
      const label = typeof title === 'string' ? title.trim() : undefined;
      const existing = task.attachments.find(
        (attachment) =>
          attachment.type === 'LINK' &&
          attachment.path === path &&
          (!label || label === attachment.title),
      );
      if (existing)
        return Promise.resolve(
          createSuccessResponse(requestId, 200, {
            id: task.id,
            attachmentId: existing.id,
            status: 'unchanged',
          }),
        );
      const id = nanoid();
      return this._attachmentReceipt(
        requestId,
        task.id,
        id,
        addTaskAttachment({
          taskId: task.id,
          taskAttachment: {
            id,
            type: 'LINK',
            path,
            title: label ?? new URL(path).hostname,
            icon: 'link',
          },
        }),
      );
    }

    if (!isAssistantId(attachmentId))
      return Promise.resolve(error(requestId, 'INVALID_INPUT', 400));
    const existing = task.attachments.find(
      (attachment) => attachment.id === attachmentId,
    );
    if (!existing) return Promise.resolve(error(requestId, 'ATTACHMENT_NOT_FOUND', 404));
    if (
      action === 'remove_task_attachment' &&
      hasOnlyAssistantKeys(args, ['attachmentId'])
    ) {
      return this._attachmentReceipt(
        requestId,
        task.id,
        attachmentId,
        deleteTaskAttachment({ taskId: task.id, id: attachmentId }),
      );
    }
    if (
      action !== 'update_task_attachment' ||
      !hasOnlyAssistantKeys(args, ['attachmentId', 'title', 'url']) ||
      (title === undefined && !path) ||
      (path && existing.type !== 'LINK')
    )
      return Promise.resolve(error(requestId, 'INVALID_INPUT', 400));
    const changes = {
      ...(typeof title === 'string' && { title: title.trim() }),
      ...(path && { path }),
    };
    return this._attachmentReceipt(
      requestId,
      task.id,
      attachmentId,
      updateTaskAttachment({
        taskId: task.id,
        taskAttachment: { id: attachmentId, changes },
      }),
    );
  }

  private _attachmentReceipt(
    requestId: string,
    id: string,
    attachmentId: string,
    action: Action,
  ): Promise<Reply> {
    return this._persist(requestId, { id, attachmentId, status: 'updated' }, () => {
      this._external.suppress(action);
      this._store.dispatch(markAssistantTaskAction(action));
      if (isReducerRejectedAction(action))
        throw new Error('Attachment action was rejected');
    });
  }

  private async _recurrence(
    requestId: string,
    grant: Grant,
    task: Task,
    command: AssistantAdvancedTaskRequest,
  ): Promise<Reply> {
    if (!this._writable(task, grant) || task.parentId || !this._repeatRoutes)
      return error(requestId, 'UNSUPPORTED_TASK');
    const configs = await firstValueFrom(this._repeatService.taskRepeatCfgs$);
    const cfg = configs.find(({ id }) => id === task.repeatCfgId);
    if (task.repeatCfgId && (!cfg || cfg.projectId !== task.projectId))
      return error(requestId, 'UNSUPPORTED_TASK');
    const schedule = cfg ? this._publicSchedule(cfg) : null;
    const recurrenceBasis = this._recurrenceBasis(task, cfg, grant);
    const revision = await hashAssistantTaskBasis(recurrenceBasis);

    if (command.action === 'get_task_recurrence') {
      if (Object.keys(command.args).length) return error(requestId, 'INVALID_INPUT', 400);
      return createSuccessResponse(requestId, 200, {
        id: task.id,
        recurrence: schedule,
        template: cfg ? this._publicTemplate(cfg, grant) : null,
        revision,
      });
    }

    const { schedule: next, template } = command.args;
    if (
      !hasOnlyAssistantKeys(command.args, ['schedule', 'template']) ||
      (next === undefined) === (template === undefined) ||
      (next !== undefined &&
        next !== null &&
        (!isAssistantRecord(next) || Object.hasOwn(next, 'template'))) ||
      (template !== undefined &&
        (!isAssistantRecord(template) ||
          !Object.keys(template).length ||
          !hasOnlyAssistantKeys(template, [
            'title',
            'notes',
            'defaultEstimate',
            'priority',
          ])))
    )
      return error(requestId, 'INVALID_INPUT', 400);
    if (isAssistantRecord(template)) {
      if (!cfg) return error(requestId, 'UNSUPPORTED_TASK');
      if (
        ((Object.hasOwn(template, 'title') ||
          Object.hasOwn(template, 'defaultEstimate')) &&
          !grant.scopes.includes('tasks:edit')) ||
        (Object.hasOwn(template, 'notes') &&
          (!grant.scopes.includes('tasks:edit') ||
            !grant.scopes.includes('tasks:read_notes'))) ||
        (Object.hasOwn(template, 'priority') && !grant.scopes.includes('tasks:organize'))
      )
        return error(requestId, 'NOT_PERMITTED', 403);
    }
    if (command.expectedRevision !== revision) return error(requestId, 'TASK_CHANGED');
    if (!cfg && next === null)
      return createSuccessResponse(requestId, 200, { id: task.id, status: 'unchanged' });

    const family = this._family(task, this._all(), grant);
    if (!family || family.subTasks.some((sub) => !!sub.repeatCfgId))
      return error(requestId, 'UNSUPPORTED_TASK');
    if (cfg) {
      const archive = await this._archive.load();
      if (
        !task.projectId ||
        !isAssistantSeriesInProject(this._all(), cfg.id, task.projectId) ||
        !isAssistantSeriesInProject(archive.entities, cfg.id, task.projectId)
      )
        return error(requestId, 'UNSUPPORTED_TASK');
    }
    const blocked = this._blocked(requestId);
    if (blocked) return blocked;
    const result = await this._repeatRoutes.handle(
      {
        requestId,
        source: 'mcp',
        query: {},
        method: next === null ? 'DELETE' : cfg ? 'PATCH' : 'POST',
        path: cfg ? `/task-repeat-cfgs/${cfg.id}` : '/task-repeat-cfgs',
        body:
          template !== undefined
            ? { template }
            : cfg || next === null
              ? next
              : { ...(isAssistantRecord(next) ? next : {}), taskId: task.id },
      },
      (latest) => {
        const current = this._activeTask(task.id, grant);
        const currentFamily = current && this._family(current, this._all(), grant);
        return (
          this._blocked(requestId) ||
          (!current ||
          !currentFamily ||
          this._familyBasis(currentFamily, grant) !== this._familyBasis(family, grant) ||
          !this._writable(current, grant) ||
          current.repeatCfgId !== task.repeatCfgId ||
          (latest &&
            (latest.projectId !== current.projectId ||
              !isAssistantSeriesInProject(this._all(), latest.id, current.projectId))) ||
          this._recurrenceBasis(current, latest, grant) !== recurrenceBasis
            ? error(requestId, 'TASK_CHANGED')
            : undefined)
        );
      },
    );
    if (!result?.body.ok) return result ?? error(requestId, 'OUTCOME_UNKNOWN');
    return this._finishWrite(requestId, { id: task.id, status: 'updated' }, async () => {
      await this._archiveOps.whenLocalOperationsSettled();
      const current = this._activeTask(task.id, grant);
      if (
        !current ||
        (next === null &&
          (current.repeatCfgId ||
            Object.values((await this._archive.load()).entities).some(
              (entry) => entry?.repeatCfgId === cfg?.id,
            ))) ||
        (next !== null && !current.repeatCfgId)
      )
        throw new Error('Recurrence change was not verified');
    });
  }

  private _recurrenceBasis(
    task: Task,
    cfg: TaskRepeatCfg | undefined,
    grant: Grant,
  ): string {
    return JSON.stringify([
      getAssistantTaskRevisionBasis(task, grant),
      cfg?.id,
      cfg?.projectId,
      cfg && this._publicSchedule(cfg),
      cfg?.title,
      cfg?.defaultEstimate,
      cfg?.priority,
      // Use the whole authorized value for concurrency even if the response is bounded.
      grant.scopes.includes('tasks:read_notes') ? cfg?.notes : undefined,
    ]);
  }

  private _publicTemplate(cfg: TaskRepeatCfg, grant: Grant): object {
    return {
      title: cfg.title?.slice(0, 500) ?? null,
      defaultEstimate: cfg.defaultEstimate ?? 0,
      priority: getTaskPriority(cfg.priority),
      ...(grant.scopes.includes('tasks:read_notes') && {
        notes: cfg.notes?.slice(0, 8192) ?? '',
        ...((cfg.notes?.length ?? 0) > 8192 && { notesTruncated: true }),
      }),
    };
  }

  private _publicSchedule(cfg: TaskRepeatCfg): object {
    const {
      quickSetting,
      startDate,
      repeatCycle,
      repeatEvery,
      monday,
      tuesday,
      wednesday,
      thursday,
      friday,
      saturday,
      sunday,
      isPaused,
      skipOverdue,
      startTime,
      repeatUntilDay,
      repeatFromCompletionDate,
      waitForCompletion,
    } = cfg;
    return {
      quickSetting,
      startDate,
      repeatCycle,
      repeatEvery,
      monday,
      tuesday,
      wednesday,
      thursday,
      friday,
      saturday,
      sunday,
      isPaused,
      skipOverdue,
      startTime,
      repeatUntilDay,
      repeatFromCompletionDate,
      waitForCompletion,
    };
  }

  private _blocked(requestId: string): Reply | undefined {
    if (this._hydration.isApplyingRemoteOps()) return error(requestId, 'APP_BUSY', 503);
    if (this._capture.hasUnrecoveredPersistFailure())
      return error(requestId, 'PERSIST_DEGRADED', 503);
    return undefined;
  }

  private async _persist(
    requestId: string,
    data: object,
    operation: () => unknown,
  ): Promise<Reply> {
    const blocked = this._blocked(requestId);
    if (blocked) return blocked;
    return this._finishWrite(requestId, data, operation);
  }

  private async _finishWrite(
    requestId: string,
    data: object,
    operation: () => unknown,
  ): Promise<Reply> {
    try {
      await operation();
      await this._flush.flushPendingWrites();
    } catch {
      return error(requestId, 'OUTCOME_UNKNOWN', 503);
    }
    return this._capture.hasUnrecoveredPersistFailure()
      ? error(requestId, 'OUTCOME_UNKNOWN', 503)
      : createSuccessResponse(requestId, 200, data);
  }
}
