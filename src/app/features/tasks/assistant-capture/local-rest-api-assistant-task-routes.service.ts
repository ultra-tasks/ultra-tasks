import { Injectable, inject } from '@angular/core';
import { Action, Store } from '@ngrx/store';
import typia from 'typia';
import {
  ASSISTANT_ADVANCED_TASK_PATH,
  ASSISTANT_REVISION_SCOPES,
  ASSISTANT_TASK_COMMAND_PATH,
  ASSISTANT_TASK_TOOLS,
  AssistantProjectAccess,
  AssistantTaskCommand,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import { DateService } from '../../../core/date/date.service';
import {
  createErrorResponse,
  createSuccessResponse,
} from '../../../core/electron/local-rest-api-response';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { isReducerRejectedAction } from '../../../root-store/meta/reducer-failure-guard.meta-reducer';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { markAssistantTaskAction } from '../../../util/assistant-task-origin';
import { isTodayWithOffset } from '../../../util/is-today.util';
import { TaskArchiveService } from '../../archive/task-archive.service';
import { GlobalConfigService } from '../../config/global-config.service';
import { LocalExternalSyncSuppressionService } from '../../integrations/local-external-sync-suppression.service';
import { INBOX_PROJECT } from '../../project/project.const';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { Section } from '../../section/section.model';
import { selectSectionsByContextIdMap } from '../../section/store/section.selectors';
import { selectAllTags, selectTodayTagTaskIds } from '../../tag/store/tag.reducer';
import { TODAY_TAG } from '../../tag/tag.const';
import { selectAllTaskRepeatCfgs } from '../../task-repeat-cfg/store/task-repeat-cfg.selectors';
import { WorkContextType } from '../../work-context/work-context.model';
import { RecentlyDeletedStoreService } from '../recently-deleted/recently-deleted-store.service';
import { addSubTask, setCurrentTask, unsetCurrentTask } from '../store/task.actions';
import {
  selectAllTasksInActiveProjects,
  selectCurrentTaskId,
  selectTaskEntities,
  selectTaskEntitiesInActiveProjects,
} from '../store/task.selectors';
import { Task, TaskArchive } from '../task.model';
import { getTaskPriority } from '../task-priority.const';
import { TaskService } from '../task.service';
import { TaskTimeSyncService } from '../task-time-sync.service';
import { isWontDoTask } from '../util/is-wont-do-task';
import {
  getDeadlineAutoPlanDecision,
  getDeadlineAutoPlanFields,
} from '../util/get-deadline-auto-plan-fields';
import {
  areAssistantTaskFieldsValid,
  getAssistantTaskChanges,
} from './assistant-task-fields';
import {
  AssistantTaskAdvancedCommand,
  isTaskPlacement,
  prepareAssistantTaskSetting,
} from './assistant-task-advanced-actions';
import {
  getAssistantProjectDoneTasks,
  prepareAssistantTaskPlacement,
} from './assistant-task-placement';
import {
  isAssistantSeriesInProject,
  isPersonalAssistantTask,
} from './assistant-task-series';
import {
  getAssistantTaskRevisionBasis,
  hashAssistantTaskBasis,
} from './assistant-task-revision';

const scopesForCommand = {
  create: 'tasks:create',
  update: 'tasks:edit',
  set_completed: 'tasks:complete',
} as const;
const MAX_RECENT_CREATES = 1024;

const allowsProject = (
  access: AssistantProjectAccess,
  projectId: string | undefined,
): boolean =>
  !!projectId && (access.projectIds === null || access.projectIds.includes(projectId));

const hasLinkedOrRecurringBehavior = (task: Task): boolean =>
  !isPersonalAssistantTask(task) || !!task.repeatCfgId;

const unchangedField = (current: unknown, next: unknown): boolean =>
  current === next ||
  (current == null && next == null) ||
  (Array.isArray(current) &&
    Array.isArray(next) &&
    current.length === next.length &&
    current.every((value, index) => value === next[index]));

const taskSummary = (task: Task, visibleParentId?: string): Partial<Task> => {
  const {
    id,
    title,
    isDone,
    projectId,
    tagIds,
    dueDay,
    dueWithTime,
    deadlineDay,
    deadlineWithTime,
    timeEstimate,
    timeSpent,
  } = task;
  return {
    id,
    title,
    isDone,
    projectId,
    parentId: visibleParentId,
    tagIds,
    dueDay,
    dueWithTime,
    deadlineDay,
    deadlineWithTime,
    timeEstimate,
    timeSpent,
  };
};

/** The named MCP connection API. The general REST API cannot enter these routes. */
@Injectable({ providedIn: 'root' })
export class LocalRestApiAssistantTaskRoutesService {
  private readonly _store = inject(Store);
  private readonly _taskService = inject(TaskService);
  private readonly _dates = inject(DateService);
  private readonly _archive = inject(TaskArchiveService);
  private readonly _trash = inject(RecentlyDeletedStoreService);
  private readonly _hydration = inject(HydrationStateService);
  private readonly _capture = inject(OperationCaptureService);
  private readonly _flush = inject(OperationWriteFlushService);
  private readonly _config = inject(GlobalConfigService);
  private readonly _externalSync = inject(LocalExternalSyncSuppressionService);
  private readonly _taskTimeSync = inject(TaskTimeSyncService);
  private readonly _tasks = this._store.selectSignal(selectAllTasksInActiveProjects);
  private readonly _allEntities = this._store.selectSignal(selectTaskEntities);
  private readonly _currentTaskId = this._store.selectSignal(selectCurrentTaskId);
  private readonly _activeEntities = this._store.selectSignal(
    selectTaskEntitiesInActiveProjects,
  );
  private readonly _projects = this._store.selectSignal(selectUnarchivedProjects);
  private readonly _sectionsByProject = this._store.selectSignal(
    selectSectionsByContextIdMap,
  );
  private readonly _tags = this._store.selectSignal(selectAllTags);
  private readonly _todayOrder = this._store.selectSignal(selectTodayTagTaskIds);
  private readonly _repeatConfigs = this._store.selectSignal(selectAllTaskRepeatCfgs);
  private readonly _recentCreates = new Set<string>();

  async handle(
    request: LocalRestApiRequestPayload,
  ): Promise<LocalRestApiResponsePayload | undefined> {
    const { assistantAccess: access, requestId, method, path, query } = request;
    if (!access || request.source !== 'mcp') return undefined;
    if (method === 'POST' && path === ASSISTANT_TASK_COMMAND_PATH) {
      return this._write(requestId, access, request.body);
    }
    if (method === 'POST' && path === ASSISTANT_ADVANCED_TASK_PATH) {
      return this._advancedWrite(requestId, access, request.body);
    }
    if (method !== 'GET' || !path.startsWith('/assistant/')) return undefined;
    if (!access.scopes.includes('tasks:read'))
      return this._err(requestId, 'NOT_PERMITTED', 403);

    if (path === '/assistant/tasks') {
      const title = typeof query.query === 'string' ? query.query.toLowerCase() : '';
      const today = this._dates.todayStr();
      const offset = this._dates.getStartOfNextDayDiffMs();
      const doneOrder = query.order === 'project_done';
      const project = doneOrder
        ? this._projects().find(
            ({ id }) => id === query.projectId && allowsProject(access, id),
          )
        : undefined;
      if (doneOrder && !project) return this._err(requestId, 'PROJECT_NOT_FOUND', 404);
      const source = project
        ? getAssistantProjectDoneTasks(project, (id) => this._visibleTask(id, access))
        : this._tasks();
      const tasks = source.filter((task) => {
        if (
          !allowsProject(access, task.projectId) ||
          (task.isDone && !doneOrder && query.includeDone !== 'true')
        )
          return false;
        if (title && !task.title.toLowerCase().includes(title)) return false;
        if (query.projectId && task.projectId !== query.projectId) return false;
        if (query.tagId === TODAY_TAG.id) {
          return task.dueWithTime && new Date(task.dueWithTime).getTime() > 0
            ? isTodayWithOffset(task.dueWithTime, today, offset)
            : task.dueDay === today;
        }
        return typeof query.tagId !== 'string' || task.tagIds.includes(query.tagId);
      });
      return createSuccessResponse(
        requestId,
        200,
        tasks.map((task) => this._summary(task, access)),
      );
    }

    if (path === '/assistant/projects') {
      return createSuccessResponse(
        requestId,
        200,
        this._projects()
          .filter((project) => allowsProject(access, project.id))
          .map(({ id, title }) => ({ id, title })),
      );
    }

    if (path === '/assistant/tags') {
      const allowed = this._allowedTags(access);
      return createSuccessResponse(
        requestId,
        200,
        this._tags()
          .filter(({ id }) => allowed.has(id))
          .map(({ id, title }) => ({ id, title })),
      );
    }

    if (path === '/assistant/sections') {
      if (!access.scopes.includes(ASSISTANT_TASK_TOOLS.list_task_sections)) {
        return this._err(requestId, 'NOT_PERMITTED', 403);
      }
      const projectId = typeof query.projectId === 'string' ? query.projectId : undefined;
      if (
        !projectId ||
        !allowsProject(access, projectId) ||
        !this._projects().some(({ id }) => id === projectId)
      ) {
        return this._err(requestId, 'PROJECT_NOT_FOUND', 404);
      }
      return createSuccessResponse(
        requestId,
        200,
        this._projectSections(projectId).map(({ id, title }) => ({ id, title })),
      );
    }

    const match = /^\/assistant\/tasks\/([^/]+)$/.exec(path);
    if (!match) return undefined;
    const task = this._visibleTask(match[1], access);
    if (!task) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    const mayReadNotes = access.scopes.includes('tasks:read_notes');
    if (query.includeNotes === 'true' && !mayReadNotes) {
      return this._err(requestId, 'NOT_PERMITTED', 403);
    }
    const canRequestWrites = ASSISTANT_REVISION_SCOPES.some((scope) =>
      access.scopes.includes(scope),
    );
    const basis = getAssistantTaskRevisionBasis(task, access);
    const revision = canRequestWrites ? await hashAssistantTaskBasis(basis) : undefined;
    const current = this._visibleTask(task.id, access);
    if (!current) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    if (getAssistantTaskRevisionBasis(current, access) !== basis) {
      return this._err(requestId, 'TASK_CHANGED', 409);
    }
    return createSuccessResponse(requestId, 200, {
      ...this._summary(current, access),
      subTaskIds: current.subTaskIds.filter((id) => !!this._visibleTask(id, access)),
      ...(query.includeNotes === 'true' && { notes: current.notes }),
      ...(revision && { revision }),
      isWontDo: isWontDoTask(current),
      created: current.created,
      doneOn: current.doneOn ?? null,
      priority: getTaskPriority(current.priority),
      remindAt: current.remindAt ?? null,
      deadlineRemindAt: current.deadlineRemindAt ?? null,
      ...(access.scopes.includes('tasks:organize') && {
        sectionId:
          this._projectSections(current.projectId).find((section) =>
            section.taskIds.includes(current.id),
          )?.id ?? null,
        projectList: current.parentId
          ? null
          : this._projects()
                .find(({ id }) => id === current.projectId)
                ?.backlogTaskIds.includes(current.id)
            ? 'backlog'
            : 'active',
      }),
      ...(access.scopes.includes('tasks:time') && {
        timeSpentOnDay: current.timeSpentOnDay,
        isTimerRunning: current.id === this._currentTaskId(),
      }),
    });
  }

  private async _write(
    requestId: string,
    access: AssistantProjectAccess,
    body: unknown,
  ): Promise<LocalRestApiResponsePayload> {
    if (!typia.equals<AssistantTaskCommand>(body))
      return this._err(requestId, 'INVALID_INPUT', 400);
    if (!access.scopes.includes(scopesForCommand[body.command]))
      return this._err(requestId, 'NOT_PERMITTED', 403);
    const blocked = this._blockedWrite(requestId);
    if (blocked) return blocked;
    if (body.command === 'create') return this._create(requestId, access, body);
    if (!access.scopes.includes('tasks:read'))
      return this._err(requestId, 'NOT_PERMITTED', 403);

    const task = this._visibleTask(body.id, access);
    if (!task) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    const recurringCompletion =
      body.command === 'set_completed' &&
      this._canConsiderRecurringCompletion(task, access);
    if (
      !this._canWrite(task, access) &&
      !recurringCompletion &&
      !this._canEditRecurringCopy(task, access, body)
    )
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);
    const mayReadNotes = access.scopes.includes('tasks:read_notes');
    const basis = getAssistantTaskRevisionBasis(task, access);
    const [revision, archive] = await Promise.all([
      hashAssistantTaskBasis(basis),
      recurringCompletion ? this._archive.load() : undefined,
    ]);
    const current = this._visibleTask(body.id, access);
    if (!current) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    if (
      !this._canWrite(current, access) &&
      !this._canEditRecurringCopy(current, access, body) &&
      !(archive && this._canCompleteRecurrence(current, access, archive))
    )
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);
    if (body.command === 'set_completed' && current.isDone === body.isDone) {
      return this._receipt(requestId, current.id, 'unchanged');
    }
    if (
      revision !== body.expectedRevision ||
      getAssistantTaskRevisionBasis(current, access) !== basis
    ) {
      return this._err(requestId, 'TASK_CHANGED', 409);
    }

    let changes: Partial<Task>;
    if (body.command === 'set_completed') {
      changes = { isDone: body.isDone };
    } else {
      const input = body.changes;
      if (!areAssistantTaskFieldsValid(input) || !Object.keys(input).length) {
        return this._err(requestId, 'INVALID_INPUT', 400);
      }
      if (input.notes !== undefined && !mayReadNotes) {
        return this._err(requestId, 'NOT_PERMITTED', 403);
      }
      if (input.notes !== undefined && (current.notes?.length ?? 0) > 8192) {
        return this._err(requestId, 'NOTES_TOO_LARGE', 409);
      }
      if (
        input.tagIds &&
        (current.parentId || !this._tagsAreAllowed(input.tagIds, access))
      ) {
        return this._err(requestId, 'INVALID_INPUT', 400);
      }
      changes = getAssistantTaskChanges(input);
      if (
        (changes.deadlineDay !== undefined &&
          !unchangedField(current.deadlineDay, changes.deadlineDay)) ||
        (changes.deadlineWithTime !== undefined &&
          !unchangedField(current.deadlineWithTime, changes.deadlineWithTime))
      ) {
        changes = { ...changes, deadlineRemindAt: null };
        const before = { ...current, ...changes };
        const planned = this._planDeadline(
          before,
          current.parentId ? this._visibleTask(current.parentId, access) : undefined,
        );
        if (planned !== before) {
          changes = {
            ...changes,
            dueDay: planned.dueDay,
            ...(planned.dueWithTime !== undefined && {
              dueWithTime: planned.dueWithTime,
            }),
            ...(planned.hasPlannedTime !== undefined && {
              hasPlannedTime: planned.hasPlannedTime,
            }),
          };
        }
      }
      const dueChanged =
        (changes.dueDay !== undefined &&
          !unchangedField(current.dueDay, changes.dueDay)) ||
        (changes.dueWithTime !== undefined &&
          !unchangedField(current.dueWithTime, changes.dueWithTime));
      if (dueChanged && current.remindAt != null) {
        // A generic task patch cannot clear remindAt on released clients. Let
        // the user handle reminders tied to an existing schedule in the app.
        return this._err(requestId, 'TASK_HAS_REMINDER', 409);
      }
    }
    if (
      Object.entries(changes).every(([key, next]) =>
        unchangedField(current[key as keyof Task], next),
      )
    ) {
      return this._receipt(requestId, current.id, 'unchanged');
    }
    return this._persist(
      requestId,
      current.id,
      'updated',
      TaskSharedActions.updateTask({
        task: { id: current.id, changes },
        isIgnoreShortSyntax: true,
      }),
    );
  }

  private async _advancedWrite(
    requestId: string,
    access: AssistantProjectAccess,
    body: unknown,
  ): Promise<LocalRestApiResponsePayload> {
    if (
      !typia.equals<AssistantTaskAdvancedCommand>(body) ||
      !/^[a-f0-9]{64}$/.test(body.expectedRevision)
    ) {
      return this._err(requestId, 'INVALID_INPUT', 400);
    }
    if (
      !access.scopes.includes('tasks:read') ||
      !access.scopes.includes(ASSISTANT_TASK_TOOLS[body.action])
    ) {
      return this._err(requestId, 'NOT_PERMITTED', 403);
    }
    const blocked = this._blockedWrite(requestId);
    if (blocked) return blocked;
    const task = this._visibleTask(body.id, access);
    if (!task) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    const recurringCompletion =
      body.action === 'mark_task_wont_do' &&
      this._canConsiderRecurringCompletion(task, access);
    if (!this._canWrite(task, access) && !recurringCompletion)
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);

    // A matching timer can be stopped even after more time accrued after reading it.
    if (body.action === 'set_task_timer' && !body.args.running) {
      if (this._currentTaskId() !== task.id)
        return this._receipt(requestId, task.id, 'unchanged');
      this._taskTimeSync.flushOne(task.id);
      return this._persist(requestId, task.id, 'updated', unsetCurrentTask());
    }

    const basis = getAssistantTaskRevisionBasis(task, access);
    const [revision, archive] = await Promise.all([
      hashAssistantTaskBasis(basis),
      recurringCompletion ? this._archive.load() : undefined,
    ]);
    const current = this._visibleTask(task.id, access);
    if (!current) return this._err(requestId, 'TASK_NOT_FOUND', 404);
    if (
      !this._canWrite(current, access) &&
      !(archive && this._canCompleteRecurrence(current, access, archive))
    )
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);
    if (
      revision !== body.expectedRevision ||
      getAssistantTaskRevisionBasis(current, access) !== basis
    ) {
      return this._err(requestId, 'TASK_CHANGED', 409);
    }

    if (body.action === 'set_task_timer') {
      if (this._currentTaskId() === current.id)
        return this._receipt(requestId, current.id, 'unchanged');
      if (this._currentTaskId()) return this._err(requestId, 'TIMER_BUSY', 409);
      if (current.isDone || this._movableChildren(current, access)?.length !== 0) {
        return this._err(requestId, 'UNSUPPORTED_TASK', 409);
      }
      return this._persist(
        requestId,
        current.id,
        'updated',
        setCurrentTask({ id: current.id }),
      );
    }

    if (body.action === 'set_task_time' && this._currentTaskId() === current.id) {
      return this._err(requestId, 'TIMER_BUSY', 409);
    }
    if (
      body.action === 'set_task_time' &&
      this._movableChildren(current, access)?.length !== 0
    ) {
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);
    }
    const project = this._projects().find(({ id }) => id === current.projectId);
    if (!project) return this._err(requestId, 'PROJECT_NOT_FOUND', 404);
    const result = isTaskPlacement(body)
      ? prepareAssistantTaskPlacement(body, {
          task: current,
          project,
          sections: this._projectSections(current.projectId),
          findProject: (id) =>
            allowsProject(access, id)
              ? this._projects().find((item) => item.id === id)
              : undefined,
          findTask: (id) => this._visibleTask(id, access),
          canWrite: (item) => this._canWrite(item, access),
          getChildren: (item) => this._movableChildren(item, access),
          today: this._dates.todayStr(),
        })
      : prepareAssistantTaskSetting(current, body, this._dates.todayStr());
    if ('error' in result) {
      const status =
        result.error === 'INVALID_INPUT'
          ? 400
          : result.error === 'UNSUPPORTED_TASK'
            ? 409
            : 404;
      return this._err(requestId, result.error, status);
    }
    if (!result.action) return this._receipt(requestId, current.id, 'unchanged');
    if (body.action === 'set_task_time') {
      const nowBlocked = this._blockedWrite(requestId);
      if (nowBlocked) return nowBlocked;
      this._taskTimeSync.flushOne(current.id);
    }
    return this._persist(requestId, current.id, 'updated', result.action);
  }

  private _projectSections(projectId: string): Section[] {
    return (this._sectionsByProject().get(projectId) ?? []).filter(
      (section) => section.contextType === WorkContextType.PROJECT,
    );
  }

  private _movableChildren(
    task: Task,
    access: AssistantProjectAccess,
  ): Task[] | undefined {
    const ids = new Set(task.subTaskIds);
    for (const candidate of Object.values(this._allEntities())) {
      if (candidate?.parentId === task.id) ids.add(candidate.id);
    }
    const children: Task[] = [];
    for (const id of ids) {
      const child = this._visibleTask(id, access);
      if (
        !child ||
        child.projectId !== task.projectId ||
        child.parentId !== task.id ||
        child.subTaskIds.length ||
        !this._canWrite(child, access)
      )
        return undefined;
      children.push(child);
    }
    return children;
  }

  private async _create(
    requestId: string,
    access: AssistantProjectAccess,
    command: Extract<AssistantTaskCommand, { command: 'create' }>,
  ): Promise<LocalRestApiResponsePayload> {
    const { id, parentId, projectId } = command;
    if (
      !/^mcp_[A-Za-z0-9_-]+$/.test(id) ||
      !areAssistantTaskFieldsValid(command) ||
      (parentId !== undefined &&
        (projectId !== undefined || command.tagIds !== undefined))
    ) {
      return this._err(requestId, 'INVALID_INPUT', 400);
    }

    if (!this._allEntities()[id]) {
      const [archived, trash] = await Promise.all([
        this._archive.getByIdBatch([id]),
        this._trash.getAll(),
      ]);
      if (
        archived.has(id) ||
        trash.some(
          (entry) =>
            entry.id === id || entry.subTasks.some((subTask) => subTask.id === id),
        )
      ) {
        return this._err(requestId, 'REQUEST_REUSED', 409);
      }
    }

    const parent =
      parentId === undefined ? undefined : this._visibleTask(parentId, access);
    if (parentId !== undefined && !parent)
      return this._err(requestId, 'TASK_NOT_FOUND', 404);
    if (parent && (parent.parentId || hasLinkedOrRecurringBehavior(parent)))
      return this._err(requestId, 'UNSUPPORTED_TASK', 409);
    const target = parent?.projectId ?? projectId ?? INBOX_PROJECT.id;
    if (
      !allowsProject(access, target) ||
      !this._projects().some(({ id: activeId }) => activeId === target)
    ) {
      return this._err(requestId, 'PROJECT_NOT_FOUND', 404);
    }

    const existing = this._allEntities()[id];
    if (existing) {
      return this._visibleTask(id, access) &&
        existing.projectId === target &&
        existing.parentId === parentId
        ? this._receipt(requestId, id, 'unchanged')
        : this._err(requestId, 'REQUEST_REUSED', 409);
    }
    // The recently-deleted sidecar saves asynchronously. Cover the gap after
    // deletion so an immediate retry cannot recreate the task from this session.
    if (this._recentCreates.has(id)) return this._err(requestId, 'REQUEST_REUSED', 409);
    if (command.tagIds && !this._tagsAreAllowed(command.tagIds, access)) {
      return this._err(requestId, 'INVALID_INPUT', 400);
    }
    if (parent && this._currentTaskId() === parent.id) {
      return this._err(requestId, 'PARENT_IS_TRACKED', 409);
    }

    const tracking = this._config.cfg()?.timeTracking;
    const defaultEstimate =
      (parent ? tracking?.defaultEstimateSubTasks : tracking?.defaultEstimate) || 0;
    const task = this._taskService.createNewTaskWithDefaults({
      title: command.title.trim(),
      id,
      additional: {
        ...getAssistantTaskChanges(command),
        timeEstimate: command.timeEstimate || defaultEstimate,
        ...(parentId !== undefined && { parentId }),
      },
      workContextId: target,
      workContextType: WorkContextType.PROJECT,
    });
    const action =
      parentId !== undefined
        ? addSubTask({
            task: this._planDeadline(task, parent),
            parentId,
            isIgnoreShortSyntax: true,
          })
        : TaskSharedActions.addTask({
            task,
            workContextId: target,
            workContextType: WorkContextType.PROJECT,
            isAddToBacklog: false,
            isAddToBottom: false,
            isIgnoreShortSyntax: true,
            ...getDeadlineAutoPlanFields(
              this._dates,
              task.deadlineDay,
              task.deadlineWithTime,
            ),
          });
    return this._persist(requestId, id, 'created', action);
  }

  private _planDeadline(task: Task, parent?: Task): Task {
    const today = this._dates.todayStr();
    const context = {
      today,
      startOfNextDayDiffMs: this._dates.getStartOfNextDayDiffMs(),
    };
    const decision = getDeadlineAutoPlanDecision(
      task,
      context,
      new Set(this._todayOrder()),
      parent,
    );
    return decision.shouldUpdateDueDay
      ? {
          ...task,
          dueDay: today,
          ...(decision.shouldClearDueWithTime && {
            dueWithTime: null,
            hasPlannedTime: false,
          }),
        }
      : task;
  }

  private _allowedTags(access: AssistantProjectAccess): Set<string> {
    if (access.projectIds === null) return new Set(this._tags().map(({ id }) => id));
    const used = new Set<string>();
    for (const task of this._tasks()) {
      if (allowsProject(access, task.projectId))
        for (const id of task.tagIds) used.add(id);
    }
    return used;
  }

  private _tagsAreAllowed(ids: string[], access: AssistantProjectAccess): boolean {
    const allowed = this._allowedTags(access);
    const known = new Set(this._tags().map(({ id }) => id));
    return ids.every((id) => id !== TODAY_TAG.id && allowed.has(id) && known.has(id));
  }

  private _visibleTask(id: string, access: AssistantProjectAccess): Task | undefined {
    const entities = this._activeEntities();
    const task = Object.hasOwn(entities, id) ? entities[id] : undefined;
    return task && allowsProject(access, task.projectId) ? task : undefined;
  }

  private _canWrite(task: Task, access: AssistantProjectAccess): boolean {
    if (hasLinkedOrRecurringBehavior(task)) return false;
    if (!task.parentId) return true;
    const parent = this._visibleTask(task.parentId, access);
    return (
      !!parent &&
      parent.projectId === task.projectId &&
      !parent.parentId &&
      !hasLinkedOrRecurringBehavior(parent)
    );
  }

  private _canConsiderRecurringCompletion(
    task: Task,
    access: AssistantProjectAccess,
  ): boolean {
    return (
      !!task.repeatCfgId &&
      !task.parentId &&
      isPersonalAssistantTask(task) &&
      access.scopes.includes('tasks:recurrence')
    );
  }

  private _canEditRecurringCopy(
    task: Task,
    access: AssistantProjectAccess,
    command: Exclude<AssistantTaskCommand, { command: 'create' }>,
  ): boolean {
    return (
      command.command === 'update' &&
      this._canConsiderRecurringCompletion(task, access) &&
      // Unlike updating a child template or a series schedule, these fields
      // update only this occurrence through the ordinary updateTask action.
      Object.keys(command.changes).every((key) =>
        ['title', 'notes', 'timeEstimate'].includes(key),
      ) &&
      this._repeatConfigs().some(
        (cfg) => cfg.id === task.repeatCfgId && cfg.projectId === task.projectId,
      )
    );
  }

  private _canCompleteRecurrence(
    task: Task,
    access: AssistantProjectAccess,
    archive: TaskArchive,
  ): boolean {
    const id = task.repeatCfgId;
    if (!id || !this._canConsiderRecurringCompletion(task, access)) return false;
    const config = this._repeatConfigs().find((item) => item.id === id);
    return (
      config?.projectId === task.projectId &&
      isAssistantSeriesInProject(this._allEntities(), id, task.projectId) &&
      isAssistantSeriesInProject(archive.entities, id, task.projectId)
    );
  }

  private _summary(task: Task, access: AssistantProjectAccess): Partial<Task> {
    const parent = task.parentId && this._visibleTask(task.parentId, access);
    return taskSummary(task, parent ? parent.id : undefined);
  }

  private _blockedWrite(requestId: string): LocalRestApiResponsePayload | undefined {
    if (this._hydration.isApplyingRemoteOps())
      return this._err(requestId, 'APP_BUSY', 503);
    if (this._capture.hasUnrecoveredPersistFailure())
      return this._err(requestId, 'PERSIST_DEGRADED', 503);
    return undefined;
  }

  private _receipt(
    requestId: string,
    id: string,
    status: 'created' | 'updated' | 'unchanged',
  ): Promise<LocalRestApiResponsePayload> {
    return this._persist(requestId, id, status);
  }

  private async _persist(
    requestId: string,
    id: string,
    status: 'created' | 'updated' | 'unchanged',
    action?: Action,
  ): Promise<LocalRestApiResponsePayload> {
    const blocked = this._blockedWrite(requestId);
    if (blocked) return blocked;
    if (action) {
      this._externalSync.suppress(action);
      this._store.dispatch(markAssistantTaskAction(action));
      if (isReducerRejectedAction(action))
        return this._err(requestId, 'INVALID_INPUT', 409);
      if (status === 'created') {
        this._recentCreates.add(id);
        if (this._recentCreates.size > MAX_RECENT_CREATES) {
          const oldest = this._recentCreates.values().next().value;
          if (oldest) this._recentCreates.delete(oldest);
        }
      }
    }
    try {
      await this._flush.flushPendingWrites();
    } catch {
      return this._err(requestId, 'OUTCOME_UNKNOWN', 503);
    }
    return this._capture.hasUnrecoveredPersistFailure()
      ? this._err(requestId, 'OUTCOME_UNKNOWN', 503)
      : createSuccessResponse(requestId, 200, { id, status });
  }

  private _err(
    requestId: string,
    code: string,
    status: number,
  ): LocalRestApiResponsePayload {
    return createErrorResponse(requestId, status, code, code);
  }
}
