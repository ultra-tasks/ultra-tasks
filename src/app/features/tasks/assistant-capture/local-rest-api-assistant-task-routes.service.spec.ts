import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import {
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
import { selectAllTags, selectTodayTagTaskIds } from '../../tag/store/tag.reducer';
import { DEFAULT_TAG } from '../../tag/tag.const';
import { RecentlyDeletedStoreService } from '../recently-deleted/recently-deleted-store.service';
import {
  selectAllTasksInActiveProjects,
  selectTaskEntities,
  selectTaskEntitiesInActiveProjects,
} from '../store/task.selectors';
import { DEFAULT_TASK, Task } from '../task.model';
import { TaskService } from '../task.service';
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

  const readTask = async (id = inboxTask.id): Promise<{ revision: string }> => {
    const response = await send({ path: '/assistant/tasks/' + id });
    expect(response?.status).toBe(200);
    if (!response?.body.ok) throw new Error('Expected a readable task');
    return response.body.data as { revision: string };
  };

  beforeEach(() => {
    flush = jasmine.createSpy('flushPendingWrites').and.resolveTo();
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
          ],
        }),
        {
          provide: DateService,
          useValue: { todayStr: () => '2026-11-19', getStartOfNextDayDiffMs: () => 0 },
        },
        {
          provide: TaskArchiveService,
          useValue: { getByIdBatch: async () => new Map() },
        },
        { provide: RecentlyDeletedStoreService, useValue: { getAll: async () => [] } },
        { provide: HydrationStateService, useValue: { isApplyingRemoteOps: isApplying } },
        {
          provide: OperationCaptureService,
          useValue: { hasUnrecoveredPersistFailure: () => false },
        },
        { provide: OperationWriteFlushService, useValue: { flushPendingWrites: flush } },
        { provide: GlobalConfigService, useValue: { cfg: () => undefined } },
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
});
