import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import {
  ASSISTANT_ADVANCED_TASK_PATH,
  ASSISTANT_TASK_COMMAND_PATH,
  AssistantProjectAccess,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import { DateService } from '../../../core/date/date.service';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { TaskArchiveService } from '../../archive/task-archive.service';
import { GlobalConfigService } from '../../config/global-config.service';
import { DEFAULT_PROJECT, INBOX_PROJECT } from '../../project/project.const';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { selectSectionsByContextIdMap } from '../../section/store/section.selectors';
import { selectAllTags, selectTodayTagTaskIds } from '../../tag/store/tag.reducer';
import { DEFAULT_TAG } from '../../tag/tag.const';
import { selectAllTaskRepeatCfgs } from '../../task-repeat-cfg/store/task-repeat-cfg.selectors';
import { DEFAULT_TASK_REPEAT_CFG } from '../../task-repeat-cfg/task-repeat-cfg.model';
import { WorkContextType } from '../../work-context/work-context.model';
import { doneTaskOrderBetween, doneTaskOrderKey } from '../done-task-order';
import { RecentlyDeletedStoreService } from '../recently-deleted/recently-deleted-store.service';
import {
  selectAllTasksInActiveProjects,
  selectCurrentTaskId,
  selectTaskEntities,
  selectTaskEntitiesInActiveProjects,
} from '../store/task.selectors';
import { unsetCurrentTask } from '../store/task.actions';
import { DEFAULT_TASK, Task } from '../task.model';
import { TaskService } from '../task.service';
import { TaskTimeSyncService } from '../task-time-sync.service';
import { LocalRestApiAssistantTaskRoutesService } from './local-rest-api-assistant-task-routes.service';

describe('LocalRestApiAssistantTaskRoutesService', () => {
  const access: AssistantProjectAccess = {
    scopes: ['tasks:read', 'tasks:create', 'tasks:edit', 'tasks:complete'],
    projectIds: [INBOX_PROJECT.id],
  };
  const inboxTask: Task = {
    ...DEFAULT_TASK,
    id: 'inbox-task',
    title: 'Inbox task',
    projectId: INBOX_PROJECT.id,
    notes: 'Private note',
    tagIds: ['inbox-tag'],
    subTaskIds: ['private-task'],
  };
  const advancedAccess: AssistantProjectAccess = {
    ...access,
    scopes: [...access.scopes, 'tasks:organize', 'tasks:time'],
  };
  const privateTask: Task = {
    ...DEFAULT_TASK,
    id: 'private-task',
    title: 'Other project',
    projectId: 'private',
    tagIds: ['private-tag'],
  };
  let service: LocalRestApiAssistantTaskRoutesService;
  let store: MockStore;
  let flush: jasmine.Spy;
  let isApplying: jasmine.Spy;
  let flushTime: jasmine.Spy;
  let loadArchive: jasmine.Spy;

  const send = (
    options: Partial<LocalRestApiRequestPayload>,
  ): Promise<LocalRestApiResponsePayload | undefined> =>
    service.handle({
      requestId: 'mcp-test',
      source: 'mcp',
      method: 'GET',
      path: '/assistant/tasks',
      assistantAccess: access,
      query: {},
      ...options,
    });

  const write = (
    body: unknown,
    assistantAccess = access,
  ): Promise<LocalRestApiResponsePayload | undefined> =>
    send({ method: 'POST', path: ASSISTANT_TASK_COMMAND_PATH, body, assistantAccess });

  const advancedWrite = (
    body: unknown,
    assistantAccess = advancedAccess,
  ): Promise<LocalRestApiResponsePayload | undefined> =>
    send({ method: 'POST', path: ASSISTANT_ADVANCED_TASK_PATH, body, assistantAccess });

  const setTasks = (tasks: Task[]): void => {
    const entities = Object.fromEntries(tasks.map((task) => [task.id, task]));
    store.overrideSelector(selectTaskEntities, entities);
    store.overrideSelector(selectTaskEntitiesInActiveProjects, entities);
    store.overrideSelector(selectAllTasksInActiveProjects, tasks);
    store.refreshState();
  };

  const expectCode = (response: Awaited<ReturnType<typeof send>>, code: string): void => {
    expect(response?.body).toEqual(
      jasmine.objectContaining({ ok: false, error: jasmine.objectContaining({ code }) }),
    );
  };

  const readTask = async (
    id = inboxTask.id,
    assistantAccess = access,
  ): Promise<{ revision: string }> => {
    const response = await send({ path: '/assistant/tasks/' + id, assistantAccess });
    expect(response?.status).toBe(200);
    if (!response?.body.ok) throw new Error('Expected a readable task');
    return response.body.data as { revision: string };
  };

  beforeEach(() => {
    flush = jasmine.createSpy('flushPendingWrites').and.resolveTo();
    flushTime = jasmine.createSpy('flushOne');
    loadArchive = jasmine.createSpy('load').and.resolveTo({ ids: [], entities: {} });
    isApplying = jasmine.createSpy('isApplyingRemoteOps').and.returnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [
            {
              selector: selectUnarchivedProjects,
              value: [
                INBOX_PROJECT,
                { ...DEFAULT_PROJECT, id: 'private', title: 'Private' },
              ],
            },
            {
              selector: selectAllTags,
              value: [
                { ...DEFAULT_TAG, id: 'inbox-tag', title: 'Inbox tag' },
                { ...DEFAULT_TAG, id: 'private-tag', title: 'Private tag' },
              ],
            },
            { selector: selectTodayTagTaskIds, value: [] },
            { selector: selectCurrentTaskId, value: null },
            { selector: selectSectionsByContextIdMap, value: new Map() },
            { selector: selectAllTaskRepeatCfgs, value: [] },
          ],
        }),
        {
          provide: DateService,
          useValue: { todayStr: () => '2026-11-19', getStartOfNextDayDiffMs: () => 0 },
        },
        {
          provide: TaskArchiveService,
          useValue: { getByIdBatch: async () => new Map(), load: loadArchive },
        },
        { provide: RecentlyDeletedStoreService, useValue: { getAll: async () => [] } },
        { provide: HydrationStateService, useValue: { isApplyingRemoteOps: isApplying } },
        {
          provide: OperationCaptureService,
          useValue: { hasUnrecoveredPersistFailure: () => false },
        },
        { provide: OperationWriteFlushService, useValue: { flushPendingWrites: flush } },
        { provide: GlobalConfigService, useValue: { cfg: () => undefined } },
        { provide: TaskTimeSyncService, useValue: { flushOne: flushTime } },
        {
          provide: TaskService,
          useValue: {
            createNewTaskWithDefaults: ({
              id,
              title,
              additional,
              workContextId,
            }: {
              id: string;
              title: string;
              additional: Partial<Task>;
              workContextId: string;
            }) => ({
              ...DEFAULT_TASK,
              ...additional,
              id,
              title,
              projectId: workContextId,
            }),
          },
        },
      ],
    });
    store = TestBed.inject(MockStore);
    setTasks([inboxTask, privateTask]);
    service = TestBed.inject(LocalRestApiAssistantTaskRoutesService);
  });

  it('limits listing, tag names, details, and child IDs to the authorized projects', async () => {
    const results = await send({});
    expect(results?.body).toEqual(
      jasmine.objectContaining({
        ok: true,
        data: [jasmine.objectContaining({ id: inboxTask.id })],
      }),
    );
    expect((await send({ path: '/assistant/tags' }))?.body).toEqual({
      ok: true,
      data: [{ id: 'inbox-tag', title: 'Inbox tag' }],
    });
    expectCode(
      await send({ path: '/assistant/tasks/' + privateTask.id }),
      'TASK_NOT_FOUND',
    );
    expectCode(
      await send({
        path: '/assistant/tasks/' + inboxTask.id,
        query: { includeNotes: 'true' },
      }),
      'NOT_PERMITTED',
    );
    const detail = await readTask();
    expect(detail).toEqual(jasmine.objectContaining({ subTaskIds: [] }));
    expect(detail).not.toEqual(jasmine.objectContaining({ notes: jasmine.any(String) }));
  });

  it('lists completed project tasks in display order and excludes subtasks and other projects', async () => {
    const recent = { ...inboxTask, id: 'recent', isDone: true, doneOn: 300 };
    const older = { ...inboxTask, id: 'older', isDone: true, doneOn: 100 };
    const pinned = {
      ...older,
      doneOrder: {
        projectId: older.projectId,
        doneOn: older.doneOn,
        key: doneTaskOrderBetween(null, doneTaskOrderKey(recent), older.id),
      },
    };
    const sub = { ...recent, id: 'sub', parentId: recent.id };
    setTasks([recent, pinned, inboxTask, sub, { ...privateTask, isDone: true }]);
    store.overrideSelector(selectUnarchivedProjects, [
      {
        ...INBOX_PROJECT,
        taskIds: [recent.id, sub.id, inboxTask.id, pinned.id, privateTask.id],
      },
      { ...DEFAULT_PROJECT, id: 'private' },
    ]);
    store.refreshState();

    const response = await send({
      query: { order: 'project_done', projectId: INBOX_PROJECT.id },
    });
    expect(response?.body).toEqual({
      ok: true,
      data: [
        jasmine.objectContaining({ id: pinned.id }),
        jasmine.objectContaining({ id: recent.id }),
      ],
    });
    expectCode(
      await send({ query: { order: 'project_done', projectId: 'private' } }),
      'PROJECT_NOT_FOUND',
    );
  });

  it('requires a fresh revision after a deadline change even when the modified timestamp is unchanged', async () => {
    const { revision } = await readTask();
    setTasks([{ ...inboxTask, deadlineDay: '2026-11-21' }, privateTask]);
    const dispatch = spyOn(store, 'dispatch');
    expectCode(
      await write({
        command: 'update',
        id: inboxTask.id,
        expectedRevision: revision,
        changes: { title: 'Rename' },
      }),
      'TASK_CHANGED',
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('returns creation and completion dates in named task details', async () => {
    const created = 1_800_000_000_000;
    const doneOn = created + 60_000;
    setTasks([{ ...inboxTask, created, doneOn, wontDoOn: doneOn, isDone: true }]);
    const detail = await readTask(inboxTask.id, advancedAccess);
    expect(detail).toEqual(jasmine.objectContaining({ created, doneOn, isWontDo: true }));
  });

  it('rejects chronology fields in a task update', async () => {
    setTasks([{ ...inboxTask, isDone: true, doneOn: 1_800_000_000_000 }]);
    const { revision } = await readTask();
    const command = { command: 'update', id: inboxTask.id, expectedRevision: revision };
    const dispatch = spyOn(store, 'dispatch');
    expectCode(
      await write({ ...command, changes: { created: 1_800_000_000_000 } }),
      'INVALID_INPUT',
    );
    expectCode(
      await write({ ...command, changes: { doneOn: 1_800_000_060_000 } }),
      'INVALID_INPUT',
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('keeps private note changes out of a revision for a connection without note access', async () => {
    const { revision } = await readTask();
    setTasks([{ ...inboxTask, notes: 'Different private note' }, privateTask]);
    expect((await readTask()).revision).toBe(revision);
    const readOnly = await send({
      path: '/assistant/tasks/' + inboxTask.id,
      assistantAccess: { ...access, scopes: ['tasks:read'] },
    });
    expect(readOnly?.body).toEqual(jasmine.objectContaining({ ok: true }));
    expect(readOnly?.body).not.toEqual(
      jasmine.objectContaining({
        data: jasmine.objectContaining({ revision: jasmine.any(String) }),
      }),
    );
  });

  it('hides an out-of-scope parent and rejects writes that could update its aggregates', async () => {
    setTasks([{ ...inboxTask, parentId: privateTask.id }, privateTask]);
    const detail = await readTask();
    expect(detail).not.toEqual(jasmine.objectContaining({ parentId: privateTask.id }));
    const dispatch = spyOn(store, 'dispatch');
    expectCode(
      await write({
        command: 'set_completed',
        id: inboxTask.id,
        expectedRevision: detail.revision,
        isDone: true,
      }),
      'UNSUPPORTED_TASK',
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('dispatches one literal update with replay-safe schedule and deadline clears', async () => {
    setTasks([
      { ...inboxTask, dueWithTime: 1_800_000_000_000, deadlineDay: '2026-11-21' },
      privateTask,
    ]);
    const { revision } = await readTask();
    const dispatch = spyOn(store, 'dispatch');
    const reply = await write({
      command: 'update',
      id: inboxTask.id,
      expectedRevision: revision,
      changes: { title: 'Literal #tag', dueDay: '2026-11-22', deadlineDay: null },
    });
    expect(reply?.body).toEqual({
      ok: true,
      data: { id: inboxTask.id, status: 'updated' },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: {
          id: inboxTask.id,
          changes: {
            title: 'Literal #tag',
            dueDay: '2026-11-22',
            dueWithTime: null,
            hasPlannedTime: false,
            deadlineDay: null,
            deadlineWithTime: null,
            deadlineRemindAt: null,
          },
        },
        isIgnoreShortSyntax: true,
      }),
    );
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('rejects writes without trusted source and notes permission', async () => {
    const { revision } = await readTask();
    const dispatch = spyOn(store, 'dispatch');
    expect(
      await send({
        method: 'POST',
        path: ASSISTANT_TASK_COMMAND_PATH,
        source: undefined,
      }),
    ).toBeUndefined();
    expectCode(
      await write({
        command: 'update',
        id: inboxTask.id,
        expectedRevision: revision,
        changes: { notes: 'Overwrite' },
      }),
      'NOT_PERMITTED',
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('rechecks write readiness immediately before dispatch and acknowledges uncertain persistence', async () => {
    const { revision } = await readTask();
    const dispatch = spyOn(store, 'dispatch');
    isApplying.and.returnValues(false, true);
    const complete = {
      command: 'set_completed',
      id: inboxTask.id,
      expectedRevision: revision,
      isDone: true,
    };
    expectCode(await write(complete), 'APP_BUSY');
    expect(dispatch).not.toHaveBeenCalled();
    isApplying.and.returnValue(false);
    flush.and.rejectWith(new Error('no durable write'));
    expectCode(await write(complete), 'OUTCOME_UNKNOWN');
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('requires organize permission and dispatches one durable priority change', async () => {
    const { revision } = await readTask(inboxTask.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    const command = {
      action: 'set_task_priority',
      id: inboxTask.id,
      expectedRevision: revision,
      args: { priority: 3 },
    };
    expectCode(await advancedWrite(command, access), 'NOT_PERMITTED');
    expect(dispatch).not.toHaveBeenCalled();
    expect((await advancedWrite(command))?.body).toEqual({
      ok: true,
      data: { id: inboxTask.id, status: 'updated' },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: { id: inboxTask.id, changes: { priority: 3 } },
      }),
    );
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('clears a scheduled reminder through the established reminder action', async () => {
    setTasks([
      { ...inboxTask, dueWithTime: 1_800_000_000_000, remindAt: 1_799_999_940_000 },
    ]);
    const { revision } = await readTask(inboxTask.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    await advancedWrite({
      action: 'set_task_reminder',
      id: inboxTask.id,
      expectedRevision: revision,
      args: { remindAt: null },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.dismissReminderOnly({ id: inboxTask.id, isSkipSnack: true }),
    );
  });

  it('marks a task as won’t do with a single matching completion stamp', async () => {
    const { revision } = await readTask();
    const dispatch = spyOn(store, 'dispatch');
    const stamp = Date.now();
    spyOn(Date, 'now').and.returnValue(stamp);
    const result = await advancedWrite(
      {
        action: 'mark_task_wont_do',
        id: inboxTask.id,
        expectedRevision: revision,
        args: {},
      },
      access,
    );
    expect(result?.status).toBe(200);
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: {
          id: inboxTask.id,
          changes: { isDone: true, doneOn: stamp, wontDoOn: stamp },
        },
      }),
    );
  });

  it('checks the recurrence grant and the archived series before completing a repeating task', async () => {
    const recurringAccess: AssistantProjectAccess = {
      ...access,
      scopes: [...access.scopes, 'tasks:recurrence'],
    };
    const repeatCfgId = 'series';
    const task = { ...inboxTask, subTaskIds: [], repeatCfgId };
    setTasks([task]);
    store.overrideSelector(selectAllTaskRepeatCfgs, [
      { ...DEFAULT_TASK_REPEAT_CFG, id: repeatCfgId, projectId: task.projectId },
    ]);
    store.refreshState();
    const { revision } = await readTask(task.id, recurringAccess);
    const complete = {
      command: 'set_completed',
      id: task.id,
      expectedRevision: revision,
      isDone: true,
    };
    const dispatch = spyOn(store, 'dispatch');
    expectCode(await write(complete), 'UNSUPPORTED_TASK');
    const archived = { ...privateTask, repeatCfgId };
    loadArchive.and.resolveTo({
      ids: [archived.id],
      entities: { [archived.id]: archived },
    });
    expectCode(await write(complete, recurringAccess), 'UNSUPPORTED_TASK');
    expect(dispatch).not.toHaveBeenCalled();
    loadArchive.and.resolveTo({ ids: [], entities: {} });
    expect((await write(complete, recurringAccess))?.status).toBe(200);
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: { id: task.id, changes: { isDone: true } },
        isIgnoreShortSyntax: true,
      }),
    );
  });

  it('edits only the title and estimate of an authorized repeating copy', async () => {
    const recurringAccess: AssistantProjectAccess = {
      ...access,
      scopes: [...access.scopes, 'tasks:recurrence'],
    };
    const task = { ...inboxTask, subTaskIds: [], repeatCfgId: 'series' };
    const cfg = {
      ...DEFAULT_TASK_REPEAT_CFG,
      id: task.repeatCfgId,
      projectId: task.projectId,
    };
    setTasks([task]);
    store.overrideSelector(selectAllTaskRepeatCfgs, [cfg]);
    store.refreshState();
    const { revision } = await readTask(task.id, recurringAccess);
    const update = {
      command: 'update',
      id: task.id,
      expectedRevision: revision,
      changes: { title: 'Rename this occurrence', timeEstimate: 60_000 },
    };
    const dispatch = spyOn(store, 'dispatch');
    expectCode(await write(update), 'UNSUPPORTED_TASK');
    expectCode(
      await write({ ...update, changes: { notes: 'A new note' } }, recurringAccess),
      'NOT_PERMITTED',
    );
    expectCode(
      await write({ ...update, changes: { dueDay: '2026-12-01' } }, recurringAccess),
      'UNSUPPORTED_TASK',
    );
    expectCode(
      await write({ ...update, expectedRevision: 'a'.repeat(64) }, recurringAccess),
      'TASK_CHANGED',
    );
    store.overrideSelector(selectAllTaskRepeatCfgs, [{ ...cfg, projectId: 'private' }]);
    store.refreshState();
    expectCode(await write(update, recurringAccess), 'UNSUPPORTED_TASK');
    expect(dispatch).not.toHaveBeenCalled();
    store.overrideSelector(selectAllTaskRepeatCfgs, [cfg]);
    store.refreshState();
    expect((await write(update, recurringAccess))?.status).toBe(200);
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: { id: task.id, changes: update.changes },
        isIgnoreShortSyntax: true,
      }),
    );
  });

  it('sets an exact worklog day and stops only an authorized running timer', async () => {
    const date = '2026-11-18';
    setTasks([
      { ...inboxTask, subTaskIds: [], timeSpentOnDay: { [date]: 100 } },
      privateTask,
    ]);
    const { revision } = await readTask(inboxTask.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    await advancedWrite({
      action: 'set_task_time',
      id: inboxTask.id,
      expectedRevision: revision,
      args: { date, duration: 0 },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: { id: inboxTask.id, changes: { timeSpentOnDay: {} } },
      }),
    );
    expect(flushTime).toHaveBeenCalledOnceWith(inboxTask.id);

    dispatch.calls.reset();
    store.overrideSelector(selectCurrentTaskId, privateTask.id);
    store.refreshState();
    const timer = {
      action: 'set_task_timer',
      id: inboxTask.id,
      expectedRevision: revision,
      args: { running: true },
    };
    expectCode(await advancedWrite(timer), 'TIMER_BUSY');
    await advancedWrite({ ...timer, args: { running: false } });
    expect(dispatch).not.toHaveBeenCalled();

    store.overrideSelector(selectCurrentTaskId, inboxTask.id);
    store.refreshState();
    await advancedWrite({
      ...timer,
      expectedRevision: 'a'.repeat(64),
      args: { running: false },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(unsetCurrentTask());
  });

  it('requires an authorized destination and rejects cross-section movement', async () => {
    const section = {
      id: 'one',
      title: 'One',
      contextId: INBOX_PROJECT.id,
      contextType: WorkContextType.PROJECT,
      taskIds: [inboxTask.id],
      isExpanded: true,
    };
    store.overrideSelector(
      selectSectionsByContextIdMap,
      new Map([[INBOX_PROJECT.id, [section, { ...section, id: 'two', taskIds: [] }]]]),
    );
    store.overrideSelector(selectUnarchivedProjects, [
      { ...INBOX_PROJECT, taskIds: [inboxTask.id] },
      { ...DEFAULT_PROJECT, id: 'private', title: 'Private' },
    ]);
    store.refreshState();
    const { revision } = await readTask(inboxTask.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    expectCode(
      await advancedWrite({
        action: 'move_task_to_project',
        id: inboxTask.id,
        expectedRevision: revision,
        args: { projectId: 'private' },
      }),
      'PROJECT_NOT_FOUND',
    );
    expectCode(
      await advancedWrite({
        action: 'move_task_to_section',
        id: inboxTask.id,
        expectedRevision: revision,
        args: { sectionId: 'two', afterTaskId: null },
      }),
      'UNSUPPORTED_TASK',
    );
    expect(dispatch).not.toHaveBeenCalled();
    expect(
      (
        await send({
          path: '/assistant/sections',
          query: { projectId: INBOX_PROJECT.id },
          assistantAccess: advancedAccess,
        })
      )?.body.ok,
    ).toBeTrue();
    expectCode(
      await send({
        path: '/assistant/sections',
        query: { projectId: 'private' },
        assistantAccess: advancedAccess,
      }),
      'PROJECT_NOT_FOUND',
    );
    expectCode(
      await send({ path: '/assistant/sections', query: { projectId: INBOX_PROJECT.id } }),
      'NOT_PERMITTED',
    );
  });

  it('reorders completed project tasks by rank without changing completion or accepting a stale order', async () => {
    const task = { ...inboxTask, subTaskIds: [], isDone: true, doneOn: 4000 };
    const anchor = { ...task, id: 'anchor-done', doneOn: 3000 };
    const next = { ...task, id: 'next-done', doneOn: 2000 };
    const open = { ...task, id: 'open-task', isDone: false, doneOn: undefined };
    const hidden = { ...privateTask, isDone: true, doneOn: 1000 };
    const others = [anchor, next, open, hidden];
    setTasks([task, ...others]);
    store.overrideSelector(selectUnarchivedProjects, [
      { ...INBOX_PROJECT, taskIds: [next.id, task.id, open.id, hidden.id, anchor.id] },
    ]);
    store.refreshState();
    const { revision } = await readTask(task.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    const move = (
      afterTaskId: string | null,
      expectedRevision = revision,
      list = 'active',
    ): ReturnType<typeof advancedWrite> =>
      advancedWrite({
        action: 'move_task_in_project',
        id: task.id,
        expectedRevision,
        args: { list, afterTaskId },
      });

    expectCode(await move(hidden.id), 'INVALID_INPUT');
    expectCode(await move(open.id), 'INVALID_INPUT');
    expectCode(await move(null, revision, 'backlog'), 'UNSUPPORTED_TASK');
    expect((await move(null))?.body).toEqual({
      ok: true,
      data: { id: task.id, status: 'unchanged' },
    });
    expect(dispatch).not.toHaveBeenCalled();

    const doneOrder = {
      projectId: task.projectId,
      doneOn: task.doneOn,
      key: doneTaskOrderBetween(
        doneTaskOrderKey(anchor),
        doneTaskOrderKey(next),
        task.id,
      ),
    };
    expect((await move(anchor.id))?.body).toEqual({
      ok: true,
      data: { id: task.id, status: 'updated' },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.updateTask({
        task: { id: task.id, changes: { doneOrder } },
        isIgnoreShortSyntax: true,
      }),
    );

    setTasks([{ ...task, doneOrder }, ...others]);
    expectCode(await move(null), 'TASK_CHANGED');
    const fresh = await readTask(task.id, advancedAccess);
    expect((await move(anchor.id, fresh.revision))?.body).toEqual({
      ok: true,
      data: { id: task.id, status: 'unchanged' },
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('converts tasks only between an authorized top-level parent and its project', async () => {
    const child = { ...inboxTask, id: 'child', parentId: inboxTask.id, subTaskIds: [] };
    const parent = { ...inboxTask, subTaskIds: [child.id] };
    const leaf = { ...child, id: 'leaf', parentId: undefined };
    setTasks([parent, child, leaf, privateTask]);
    store.overrideSelector(selectUnarchivedProjects, [
      { ...INBOX_PROJECT, taskIds: [parent.id, leaf.id] },
    ]);
    store.refreshState();
    const { revision } = await readTask(child.id, advancedAccess);
    const dispatch = spyOn(store, 'dispatch');
    expectCode(
      await advancedWrite({
        action: 'reparent_subtask',
        id: child.id,
        expectedRevision: revision,
        args: { parentId: privateTask.id, afterTaskId: null },
      }),
      'TASK_NOT_FOUND',
    );
    await advancedWrite({
      action: 'promote_subtask',
      id: child.id,
      expectedRevision: revision,
      args: { afterTaskId: parent.id },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        type: TaskSharedActions.convertToMainTask.type,
        afterTaskId: parent.id,
      }),
    );
    dispatch.calls.reset();
    await advancedWrite({
      action: 'make_task_subtask',
      id: leaf.id,
      expectedRevision: (await readTask(leaf.id, advancedAccess)).revision,
      args: { parentId: parent.id, afterTaskId: child.id },
    });
    expect(dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.convertToSubTask({
        taskId: leaf.id,
        targetParentId: parent.id,
        afterTaskId: child.id,
      }),
    );
  });
});
