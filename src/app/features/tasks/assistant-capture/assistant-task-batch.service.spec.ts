import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, Subject } from 'rxjs';
import {
  ASSISTANT_BATCH_TASK_PATH,
  AssistantProjectAccess,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import { LocalRestApiResponsePayload } from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import { HydrationStateService } from '../../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { isAssistantTaskAction } from '../../../util/assistant-task-origin';
import { LocalExternalSyncSuppressionService } from '../../integrations/local-external-sync-suppression.service';
import { DEFAULT_PROJECT, INBOX_PROJECT } from '../../project/project.const';
import { selectUnarchivedProjects } from '../../project/store/project.selectors';
import { selectTaskEntitiesInActiveProjects } from '../store/task.selectors';
import { DEFAULT_TASK, Task } from '../task.model';
import { AssistantTaskBatchService } from './assistant-task-batch.service';
import { getAssistantTaskRevision } from './assistant-task-revision';

describe('AssistantTaskBatchService', () => {
  const grant: AssistantProjectAccess = {
    scopes: ['tasks:read', 'tasks:organize', 'tasks:edit', 'tasks:complete'],
    projectIds: [INBOX_PROJECT.id],
  };
  const privateProject = { ...DEFAULT_PROJECT, id: 'private', title: 'Private' };
  const task = (id: string, title = id): Task => ({
    ...DEFAULT_TASK,
    id,
    title,
    projectId: INBOX_PROJECT.id,
  });
  const first = task('first', '<b>First</b>');
  const second = task('second');
  const third = task('third');

  let service: AssistantTaskBatchService;
  let store: MockStore;
  let suppression: LocalExternalSyncSuppressionService;
  let flush: jasmine.Spy;
  let approval: Subject<boolean>;
  let opened: Subject<void>;
  let openDialog: jasmine.Spy;
  let visible: jasmine.Spy;

  const setTasks = (tasks: Task[]): void => {
    const entities = Object.fromEntries(tasks.map((entry) => [entry.id, entry]));
    store.overrideSelector(selectTaskEntitiesInActiveProjects, entities);
    store.refreshState();
  };

  const versions = (
    tasks: Task[],
    access = grant,
  ): Promise<{ id: string; expectedRevision: string }[]> =>
    Promise.all(
      tasks.map(async (entry) => ({
        id: entry.id,
        expectedRevision: await getAssistantTaskRevision(entry, access),
      })),
    );

  const send = (
    tasks: { id: string; expectedRevision: string }[],
    changes: object,
    assistantAccess = grant,
  ): Promise<LocalRestApiResponsePayload> =>
    service.handle({
      requestId: 'test-batch',
      method: 'POST',
      query: {},
      path: ASSISTANT_BATCH_TASK_PATH,
      source: 'mcp',
      assistantAccess,
      body: { action: 'bulk_edit_tasks', args: { tasks, changes } },
    });

  const expectError = (reply: LocalRestApiResponsePayload, code: string): void => {
    expect(reply.body).toEqual(
      jasmine.objectContaining({ ok: false, error: jasmine.objectContaining({ code }) }),
    );
  };

  beforeEach(() => {
    approval = new Subject();
    opened = new Subject();
    openDialog = jasmine.createSpy('openDialog').and.callFake(() => {
      opened.next();
      return { afterClosed: () => approval, close: jasmine.createSpy('close') };
    });
    visible = spyOnProperty(document, 'visibilityState', 'get').and.returnValue(
      'visible',
    );
    flush = jasmine.createSpy('flushPendingWrites').and.resolveTo();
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
        {
          provide: HydrationStateService,
          useValue: { isApplyingRemoteOps: () => false },
        },
        {
          provide: OperationCaptureService,
          useValue: { hasUnrecoveredPersistFailure: () => false },
        },
        { provide: OperationWriteFlushService, useValue: { flushPendingWrites: flush } },
        { provide: MatDialog, useValue: { open: openDialog, openDialogs: [] } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });
    store = TestBed.inject(MockStore);
    suppression = TestBed.inject(LocalExternalSyncSuppressionService);
    setTasks([first, second, third]);
    service = TestBed.inject(AssistantTaskBatchService);
  });

  it('previews the changes and dispatches independent suppressed ops only after approval', async () => {
    const dispatch = spyOn(store, 'dispatch');
    const approvalShown = firstValueFrom(opened);
    const changes = { priority: 2, timeEstimate: 3_600_000, isDone: true };
    const result = send(await versions([first, second]), changes);
    await approvalShown;

    expect(openDialog).toHaveBeenCalledOnceWith(
      DialogConfirmComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          translateParams: jasmine.objectContaining({
            titles: jasmine.stringContaining('&lt;b&gt;First&lt;/b&gt;'),
            changes: jasmine.stringContaining('1h'),
          }),
        }),
      }),
    );
    expect(dispatch).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();

    approval.next(true);
    expect((await result).body).toEqual({
      ok: true,
      data: { status: 'updated', updatedIds: [first.id, second.id], unchangedIds: [] },
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
    for (const [index, target] of [first, second].entries()) {
      const [action] = dispatch.calls.argsFor(index);
      expect(action).toEqual(
        jasmine.objectContaining({
          type: TaskSharedActions.updateTask.type,
          task: { id: target.id, changes },
        }),
      );
      expect(typeof action === 'object' && isAssistantTaskAction(action)).toBeTrue();
      expect(suppression.isSuppressed(action)).toBeTrue();
    }
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('rejects missing per-field grants, duplicate targets and hidden approval', async () => {
    const selected = await versions([first]);
    const limited: AssistantProjectAccess = {
      ...grant,
      scopes: ['tasks:read', 'tasks:organize'],
    };
    expectError(await send(selected, { timeEstimate: 1 }, limited), 'NOT_PERMITTED');
    expectError(await send(selected, { isDone: false }, limited), 'NOT_PERMITTED');
    expectError(await send([...selected, ...selected], { priority: 2 }), 'INVALID_INPUT');

    visible.and.returnValue('hidden');
    expectError(await send(selected, { priority: 2 }, limited), 'APPROVAL_REQUIRED');
    expect(openDialog).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it('blocks the whole approved batch if a later task moved outside the project grant', async () => {
    const dispatch = spyOn(store, 'dispatch');
    const approvalShown = firstValueFrom(opened);
    const storedVersions = await versions([first, second]);
    const result = send(storedVersions, { priority: 3 });
    await approvalShown;
    setTasks([first, { ...second, projectId: privateProject.id }]);

    approval.next(true);
    expectError(await result, 'TASK_CHANGED');
    expect(dispatch).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it('rejects a stale revision and a derived parent estimate before prompting', async () => {
    const oldVersion = await versions([first]);
    const parent = { ...first, subTaskIds: [second.id], title: 'Changed title' };
    const child = { ...second, parentId: first.id };
    setTasks([parent, child]);

    expectError(await send(oldVersion, { priority: 3 }), 'TASK_CHANGED');
    expectError(
      await send(await versions([parent]), { timeEstimate: 1000 }),
      'UNSUPPORTED_TASK',
    );
    expectError(await send(await versions([child]), { priority: 3 }), 'UNSUPPORTED_TASK');
    expect(openDialog).not.toHaveBeenCalled();
  });

  it('stops a partially dispatched batch and waits for pending writes before reporting uncertainty', async () => {
    let attempts = 0;
    const dispatch = spyOn(store, 'dispatch');
    const suppress = spyOn(suppression, 'suppress').and.callFake(() => {
      if (++attempts === 2)
        throw new Error('simulated failure preparing the second dispatch');
    });
    const approvalShown = firstValueFrom(opened);
    const result = send(await versions([first, second, third]), { priority: 2 });
    await approvalShown;

    approval.next(true);
    expectError(await result, 'OUTCOME_UNKNOWN');
    expect(suppress).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
