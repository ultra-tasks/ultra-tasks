import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { firstValueFrom, of, Subject } from 'rxjs';
import {
  ASSISTANT_ADVANCED_TASK_PATH,
  AssistantAdvancedTaskRequest,
  AssistantProjectAccess,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import { LocalRestApiResponsePayload } from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import { LOCAL_REST_API_FEATURE_ROUTES } from '../../../core/electron/local-rest-api-feature-routes';
import { ArchiveOperationHandler } from '../../../op-log/apply/archive-operation-handler.service';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { TaskArchiveService } from '../../archive/task-archive.service';
import { LocalExternalSyncSuppressionService } from '../../integrations/local-external-sync-suppression.service';
import { DEFAULT_PROJECT, INBOX_PROJECT } from '../../project/project.const';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { TaskRepeatCfgService } from '../../task-repeat-cfg/task-repeat-cfg.service';
import { RecentlyDeletedService } from '../recently-deleted/recently-deleted.service';
import { RecentlyDeletedEntry } from '../recently-deleted/recently-deleted.util';
import {
  selectTaskEntities,
  selectTaskEntitiesInActiveProjects,
} from '../store/task.selectors';
import { DEFAULT_TASK, Task } from '../task.model';
import { TaskService } from '../task.service';
import { getAssistantTaskRevision } from './assistant-task-revision';
import { LocalRestApiAssistantTaskExtraRoutesService } from './local-rest-api-assistant-task-extra-routes.service';

describe('LocalRestApiAssistantTaskExtraRoutesService', () => {
  const privateProject = {
    ...DEFAULT_PROJECT,
    id: 'private-project',
    title: 'Private project',
  };
  const scoped: AssistantProjectAccess = {
    scopes: ['tasks:read', 'tasks:lifecycle', 'tasks:delete', 'tasks:attachments'],
    projectIds: [INBOX_PROJECT.id],
  };
  const allProjects: AssistantProjectAccess = { ...scoped, projectIds: null };
  const makeTask = (id: string, changes: Partial<Task> = {}): Task => ({
    ...DEFAULT_TASK,
    id,
    title: id,
    projectId: INBOX_PROJECT.id,
    ...changes,
  });
  const root = makeTask('root', { title: '<b>Review</b> & sign', subTaskIds: ['child'] });
  const child = makeTask('child', { parentId: root.id });
  const privateTask = makeTask('private-root', { projectId: privateProject.id });

  let routes: LocalRestApiAssistantTaskExtraRoutesService;
  let store: MockStore;
  let taskService: jasmine.SpyObj<TaskService>;
  let archive: jasmine.SpyObj<TaskArchiveService>;
  let trash: jasmine.SpyObj<RecentlyDeletedService>;
  let flush: jasmine.Spy;
  let visibility: jasmine.Spy;
  let openDialog: jasmine.Spy;
  let closeDialog: jasmine.Spy;
  let dialogOpened: Subject<void>;
  let approval: Subject<boolean>;

  const entities = (tasks: Task[]): Record<string, Task> =>
    Object.fromEntries(tasks.map((task) => [task.id, task]));

  const active = (tasks: Task[]): void => {
    store.overrideSelector(selectTaskEntities, entities(tasks));
    store.overrideSelector(selectTaskEntitiesInActiveProjects, entities(tasks));
    store.refreshState();
  };

  const archived = (tasks: Task[]): void => {
    archive.load.and.resolveTo({
      ids: tasks.map((task) => task.id),
      entities: entities(tasks),
    });
  };

  const trashEntry = (entryRoot: Task, ...subTasks: Task[]): RecentlyDeletedEntry => ({
    id: entryRoot.id,
    task: entryRoot,
    subTasks,
    deletedAt: 1_700_000_000_000,
  });

  const send = (
    action: AssistantAdvancedTaskRequest['action'],
    input: Omit<AssistantAdvancedTaskRequest, 'action'> = { args: {} },
    assistantAccess = scoped,
  ): Promise<LocalRestApiResponsePayload> =>
    routes.handle({
      requestId: 'assistant-test',
      source: 'mcp',
      method: 'POST',
      path: ASSISTANT_ADVANCED_TASK_PATH,
      query: {},
      body: { action, ...input },
      assistantAccess,
    });

  const version = async (
    task: Task,
    grant = scoped,
  ): Promise<{ id: string; expectedRevision: string }> => ({
    id: task.id,
    expectedRevision: await getAssistantTaskRevision(task, grant),
  });

  const deleteInput = async (
    target = root,
  ): Promise<{ args: Record<string, unknown> }> => ({
    args: { tasks: [await version(target)] },
  });

  const expectError = (
    result: LocalRestApiResponsePayload,
    code: string,
    status = 409,
  ): void => {
    expect(result.status).toBe(status);
    expect(result.body).toEqual(
      jasmine.objectContaining({ ok: false, error: jasmine.objectContaining({ code }) }),
    );
  };

  const data = (result: LocalRestApiResponsePayload): unknown => {
    expect(result.status).toBe(200);
    if (!result.body.ok) throw new Error('Expected a successful assistant response');
    return result.body.data;
  };

  beforeEach(() => {
    taskService = jasmine.createSpyObj<TaskService>('TaskService', [
      'removeMultipleTasks',
      'moveToArchive',
      'restoreTask',
    ]);
    archive = jasmine.createSpyObj<TaskArchiveService>('TaskArchiveService', ['load']);
    trash = jasmine.createSpyObj<RecentlyDeletedService>('RecentlyDeletedService', [
      'getEntries',
      'restore',
    ]);
    flush = jasmine.createSpy('flushPendingWrites').and.resolveTo();
    visibility = spyOnProperty(document, 'visibilityState', 'get').and.returnValue(
      'visible',
    );
    dialogOpened = new Subject();
    approval = new Subject();
    closeDialog = jasmine.createSpy('close');
    openDialog = jasmine.createSpy('open').and.callFake(() => {
      dialogOpened.next();
      return { afterClosed: () => approval, close: closeDialog };
    });

    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [
            {
              selector: selectUnarchivedProjects,
              value: [INBOX_PROJECT, privateProject],
            },
          ],
        }),
        { provide: TaskService, useValue: taskService },
        { provide: TaskArchiveService, useValue: archive },
        {
          provide: ArchiveOperationHandler,
          useValue: { whenLocalOperationsSettled: async () => undefined },
        },
        { provide: RecentlyDeletedService, useValue: trash },
        {
          provide: HydrationStateService,
          useValue: { isApplyingRemoteOps: () => false },
        },
        {
          provide: OperationCaptureService,
          useValue: { hasUnrecoveredPersistFailure: () => false },
        },
        { provide: OperationWriteFlushService, useValue: { flushPendingWrites: flush } },
        {
          provide: LocalExternalSyncSuppressionService,
          useValue: { suppress: () => undefined },
        },
        { provide: TaskRepeatCfgService, useValue: {} },
        { provide: MatDialog, useValue: { open: openDialog } },
        { provide: LOCAL_REST_API_FEATURE_ROUTES, useValue: [] },
      ],
    });
    store = TestBed.inject(MockStore);
    active([root, child, privateTask]);
    archived([]);
    trash.getEntries.and.resolveTo([]);
    routes = TestBed.inject(LocalRestApiAssistantTaskExtraRoutesService);
  });

  it('requires the app to be visible and refuses to queue a hidden approval', async () => {
    visibility.and.returnValue('hidden');

    expectError(await send('delete_tasks', await deleteInput()), 'APPROVAL_REQUIRED');
    expect(openDialog).not.toHaveBeenCalled();
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
  });

  it('requires the app to remain visible while checking the requested revisions', async () => {
    visibility.and.returnValues('visible', 'hidden');
    openDialog.and.returnValue({ afterClosed: () => of(false), close: closeDialog });

    expectError(await send('delete_tasks', await deleteInput()), 'APPROVAL_REQUIRED');
    expect(openDialog).not.toHaveBeenCalled();
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
  });

  it('shows the escaped task family and only deletes after the user explicitly approves', async () => {
    const opened = firstValueFrom(dialogOpened);
    const result = send('delete_tasks', await deleteInput());
    await opened;

    expect(openDialog).toHaveBeenCalledOnceWith(
      DialogConfirmComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          isDestructive: true,
          translateParams: { titles: '&lt;b&gt;Review&lt;/b&gt; &amp; sign, child' },
        }),
      }),
    );
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();

    approval.next(true);
    expect(data(await result)).toEqual({ ids: [root.id], status: 'deleted' });
    expect(taskService.removeMultipleTasks).toHaveBeenCalledOnceWith([root.id]);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('honors approval cancellation without mutating or flushing', async () => {
    openDialog.and.returnValue({ afterClosed: () => of(false), close: closeDialog });

    expectError(await send('delete_tasks', await deleteInput()), 'APPROVAL_DECLINED');
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it('refuses a stale root revision before asking for approval', async () => {
    const input = await deleteInput();
    active([{ ...root, title: 'Renamed before approval' }, child, privateTask]);

    expectError(await send('delete_tasks', input), 'TASK_CHANGED');
    expect(openDialog).not.toHaveBeenCalled();
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
  });

  for (const change of [
    { label: 'a subtask changed', task: { ...child, title: 'New child text' } },
    {
      label: 'a subtask moved outside the grant',
      task: { ...child, projectId: privateProject.id },
    },
  ]) {
    it('does not delete a confirmed family when ' + change.label, async () => {
      const opened = firstValueFrom(dialogOpened);
      const result = send('delete_tasks', await deleteInput());
      await opened;
      active([root, change.task, privateTask]);

      approval.next(true);
      expectError(await result, 'TASK_CHANGED');
      expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
      expect(flush).not.toHaveBeenCalled();
    });
  }

  it('lists only complete authorized families from archive and trash', async () => {
    const mixed = makeTask('mixed-root', { subTaskIds: ['foreign-child'] });
    const foreign = makeTask('foreign-child', {
      parentId: mixed.id,
      projectId: privateProject.id,
    });
    archived([root, child, mixed, foreign, privateTask]);
    trash.getEntries.and.resolveTo([
      trashEntry(root, child),
      trashEntry(mixed, foreign),
      trashEntry(privateTask),
    ]);

    for (const action of ['list_archived_tasks', 'list_deleted_tasks'] as const) {
      expect(data(await send(action))).toEqual(
        jasmine.objectContaining({
          tasks: [jasmine.objectContaining({ id: root.id, subtaskCount: 1 })],
        }),
      );
      expect(
        data(await send(action, { args: { projectId: privateProject.id } })),
      ).toEqual({
        tasks: [],
        truncated: false,
      });
    }
  });

  it('denies cross-project archive, delete and restore even with revisions from broader access', async () => {
    expectError(
      await send('archive_task', {
        ...(await version(privateTask, allProjects)),
        args: {},
      }),
      'TASK_NOT_FOUND',
      404,
    );
    expectError(
      await send('delete_tasks', {
        args: { tasks: [await version(privateTask, allProjects)] },
      }),
      'TASK_CHANGED',
    );

    active([root, child]);
    archived([privateTask]);
    trash.getEntries.and.resolveTo([trashEntry(privateTask)]);
    for (const [list, restore] of [
      ['list_archived_tasks', 'restore_archived_task'],
      ['list_deleted_tasks', 'restore_deleted_task'],
    ] as const) {
      const known = data(await send(list, { args: {} }, allProjects)) as {
        tasks: { revision: string }[];
      };
      const expectedRevision = known.tasks[0].revision;
      expectError(
        await send(restore, { id: privateTask.id, expectedRevision, args: {} }),
        'TASK_NOT_FOUND',
        404,
      );
    }
    expect(taskService.moveToArchive).not.toHaveBeenCalled();
    expect(taskService.removeMultipleTasks).not.toHaveBeenCalled();
    expect(openDialog).not.toHaveBeenCalled();
    expect(taskService.restoreTask).not.toHaveBeenCalled();
    expect(trash.restore).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it('does not return stored file or command paths, including legacy titles that echo their path', async () => {
    const filePath = '/private-folder/local.txt';
    const commandPath = 'legacy-command --private-value';
    const savedImagePath = '/private-folder/original.png';
    const own = makeTask('with-attachments', {
      attachments: [
        { id: 'file', type: 'FILE', path: filePath, title: filePath },
        { id: 'command', type: 'COMMAND', path: commandPath, title: commandPath },
        {
          id: 'image',
          type: 'IMG',
          path: '/private-folder/current.png',
          originalImgPath: savedImagePath,
          title: 'Screenshot',
        },
        {
          id: 'web',
          type: 'LINK',
          path: 'HTTPS://EXAMPLE.invalid/public',
          title: 'Public page',
        },
        {
          id: 'local-url',
          type: 'LINK',
          path: 'file:///private-folder/local.txt',
          title: 'Old local link',
        },
      ],
    });
    active([own, { ...privateTask, attachments: own.attachments }]);

    const result = data(await send('list_task_attachments', { id: own.id, args: {} }));
    expect(result).toEqual(
      jasmine.objectContaining({
        attachments: jasmine.arrayContaining([
          jasmine.objectContaining({ id: 'web', url: 'https://example.invalid/public' }),
        ]),
      }),
    );
    const wire = JSON.stringify(result);
    for (const secret of [
      filePath,
      commandPath,
      savedImagePath,
      '/private-folder/current.png',
    ]) {
      expect(wire).not.toContain(secret);
    }
    expect(wire).not.toContain('"path"');
    expect(wire).not.toContain('file:');
    expectError(
      await send('list_task_attachments', { id: privateTask.id, args: {} }),
      'TASK_NOT_FOUND',
      404,
    );
  });

  it('rejects non-HTTP links and embedded credentials for both adding and updating', async () => {
    const own = makeTask('with-link', {
      attachments: [{ id: 'existing', type: 'LINK', path: 'https://example.invalid/' }],
    });
    active([own]);
    const current = await version(own);
    const dispatch = spyOn(store, 'dispatch');

    for (const url of [
      'file:///private-folder/secrets.txt',
      'command:blocked',
      'ftp://example.invalid/',
      'https://user:secret@example.invalid/',
    ]) {
      expectError(
        await send('add_task_link', { ...current, args: { url } }),
        'INVALID_INPUT',
        400,
      );
      expectError(
        await send('update_task_attachment', {
          ...current,
          args: { attachmentId: 'existing', url },
        }),
        'INVALID_INPUT',
        400,
      );
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });
});
