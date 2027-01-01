import {
  getRepeatableSubTaskId,
  getRepeatableTaskId,
} from '../../../../features/task-repeat-cfg/get-repeatable-task-id.util';
import { addTaskRepeatCfgToTask } from '../../../../features/task-repeat-cfg/store/task-repeat-cfg.actions';
import { DEFAULT_TASK_REPEAT_CFG } from '../../../../features/task-repeat-cfg/task-repeat-cfg.model';
import { addSubTask } from '../../../../features/tasks/store/task.actions';
import { DEFAULT_TASK, Task } from '../../../../features/tasks/task.model';
import { WorkContextType } from '../../../../features/work-context/work-context.model';
import { TaskSharedActions } from '../../../../root-store/meta/task-shared.actions';
import { executeIntent, SETUP_INTENTS, viewOf } from './sync-fuzz-actions';
import { FuzzDevice, SyncFuzzHarness } from './sync-fuzz-harness';

const DAY = '2020-01-06';
const COPY_ID = getRepeatableTaskId('weekly', DAY);
const SUB_ID = getRepeatableSubTaskId(COPY_ID, 0);
const INBOX = 'INBOX_PROJECT';
const DUE_WITH_TIME = new Date(2020, 0, 6, 9).getTime();

interface Series {
  title?: string;
  isScheduled?: boolean;
  hasSubTask?: boolean;
}

/**
 * Every device creates the copy of a repeat day itself, under the same id
 * (getRepeatableTaskId). A device that opens the app before it has synced makes
 * a blank copy, often long after another device completed its own. That blank
 * copy holds no edit of the user, so it must never undo one.
 */
describe('a blank repeat copy beside an edited copy of the same day', () => {
  let harness: SyncFuzzHarness;
  let desktop: FuzzDevice;
  let phone: FuzzDevice;

  beforeEach(async () => {
    harness = await SyncFuzzHarness.create();
    desktop = await harness.addDevice('D');
    phone = await harness.addDevice('P');
    for (const intent of SETUP_INTENTS) {
      await harness.as(desktop, () => executeIntent(harness, intent));
    }
    await harness.as(desktop, () =>
      harness.dispatch(
        addTaskRepeatCfgToTask({
          taskId: 't3',
          taskRepeatCfg: {
            ...DEFAULT_TASK_REPEAT_CFG,
            id: 'weekly',
            title: 'Weekly',
            projectId: INBOX,
            startDate: '2019-12-02',
          },
        }),
      ),
    );
    await harness.sync(desktop);
    await harness.sync(phone);
  });
  afterEach(() => SyncFuzzHarness.dispose());

  /** The ops TaskRepeatCfgService makes for one copy. */
  const createCopy = (device: FuzzDevice, series: Series = {}): Promise<void> =>
    harness.as(device, async () => {
      const task = {
        ...DEFAULT_TASK,
        id: COPY_ID,
        title: series.title ?? 'Weekly',
        projectId: INBOX,
        repeatCfgId: 'weekly',
        dueDay: DAY,
        created: new Date(2020, 0, 6, 12).getTime(),
      } as Task;
      await harness.dispatch(
        TaskSharedActions.addTask({
          task,
          workContextId: INBOX,
          workContextType: WorkContextType.PROJECT,
          isAddToBacklog: false,
          isAddToBottom: false,
        }),
      );
      if (series.isScheduled) {
        await harness.dispatch(
          TaskSharedActions.scheduleTaskWithTime({
            task,
            dueWithTime: DUE_WITH_TIME,
            remindAt: DUE_WITH_TIME,
            isMoveToBacklog: false,
          }),
        );
      }
      if (series.hasSubTask) {
        await harness.dispatch(
          addSubTask({
            task: {
              ...DEFAULT_TASK,
              id: SUB_ID,
              title: 'Step',
              parentId: COPY_ID,
              projectId: INBOX,
              created: Date.now(),
            } as Task,
            parentId: COPY_ID,
          }),
        );
      }
    });

  const update = (
    device: FuzzDevice,
    changes: Partial<Task>,
    id: string = COPY_ID,
  ): Promise<void> =>
    harness.as(device, async () => {
      await harness.dispatch(TaskSharedActions.updateTask({ task: { id, changes } }));
    });

  /** TaskService.setDone, and the reminder that its effect dismisses. */
  const complete = async (device: FuzzDevice, series: Series = {}): Promise<void> => {
    await update(device, { isDone: true });
    if (series.isScheduled) {
      await harness.as(device, () =>
        harness.dispatch(TaskSharedActions.dismissReminderOnly({ id: COPY_ID })),
      );
    }
  };

  const pick = (task: Task | undefined): Record<string, unknown> | undefined =>
    task && {
      title: task.title,
      isDone: task.isDone,
      hasDoneOn: !!task.doneOn,
      notes: task.notes ?? '',
      dueWithTime: task.dueWithTime ?? null,
      remindAt: task.remindAt ?? null,
    };

  const expectEverywhere = async (
    expected: Record<string, unknown> | undefined,
    id: string = COPY_ID,
  ): Promise<void> => {
    for (let round = 0; round < 3; round++) {
      harness.tick();
      await harness.sync(phone);
      await harness.sync(desktop);
    }
    await harness.restart(phone);
    await harness.restart(desktop);
    const reinstalled = await harness.addDevice('N');
    await harness.sync(reinstalled);
    const on = (device: FuzzDevice): Promise<Record<string, unknown> | undefined> =>
      harness.as(device, async () =>
        pick(viewOf(await harness.state()).tasks.find((t) => t.id === id) as Task),
      );
    expect(harness.events).toEqual([]);
    expect({
      phone: await on(phone),
      desktop: await on(desktop),
      reinstalled: await on(reinstalled),
    }).toEqual({ phone: expected, desktop: expected, reinstalled: expected });
  };

  const DONE = {
    title: 'Weekly',
    isDone: true,
    hasDoneOn: true,
    notes: '',
    dueWithTime: null,
    remindAt: null,
  };

  for (const isScheduled of [false, true]) {
    const series: Series = { isScheduled };
    const expected = { ...DONE, dueWithTime: isScheduled ? DUE_WITH_TIME : null };
    const kind = isScheduled ? 'with a reminder' : 'for the day';

    it(`stays done when an unsynced device adds its blank copy later (${kind})`, async () => {
      await createCopy(phone, series);
      await complete(phone, series);
      await harness.sync(phone);
      harness.tick();
      await createCopy(desktop, series);
      await harness.sync(desktop);
      await expectEverywhere(expected);
    });

    it(`stays done when the later blank copy syncs first (${kind})`, async () => {
      await createCopy(phone, series);
      await complete(phone, series);
      harness.tick();
      await createCopy(desktop, series);
      await harness.sync(desktop);
      await harness.sync(phone);
      await expectEverywhere(expected);
    });

    it(`stays done when only its creation synced before the blank copy (${kind})`, async () => {
      await createCopy(phone, series);
      await harness.sync(phone);
      await complete(phone, series);
      harness.tick();
      await createCopy(desktop, series);
      await harness.sync(desktop);
      await harness.sync(phone);
      await expectEverywhere(expected);
    });
  }

  for (const phoneFirst of [true, false]) {
    it(`keeps the edits of both copies (${phoneFirst ? 'done' : 'notes'} syncs first)`, async () => {
      await createCopy(phone);
      await complete(phone);
      harness.tick();
      await createCopy(desktop);
      await update(desktop, { notes: 'Bring keys' });
      for (const device of phoneFirst ? [phone, desktop] : [desktop, phone]) {
        await harness.sync(device);
      }
      await expectEverywhere({ ...DONE, notes: 'Bring keys' });
    });
  }

  it('agrees on one title when the series was renamed on one device only', async () => {
    await createCopy(phone, { title: 'Weekly review' });
    await complete(phone);
    await harness.sync(phone);
    harness.tick();
    await createCopy(desktop);
    await harness.sync(desktop);
    await expectEverywhere({ ...DONE, title: 'Weekly review' });
  });

  it('keeps an edit beside a create that another device made differently', async () => {
    await createCopy(phone, { title: 'Weekly review' });
    await complete(phone);
    harness.tick();
    await createCopy(desktop);
    await harness.sync(desktop);
    await harness.sync(phone);
    await expectEverywhere(DONE);
  });

  it('stays deleted when an unsynced device adds its blank copy later', async () => {
    await createCopy(phone);
    await harness.as(phone, async () => {
      const task = viewOf(await harness.state()).tasks.find((t) => t.id === COPY_ID);
      await harness.dispatch(
        TaskSharedActions.deleteTask({ task: { ...(task as Task), subTasks: [] } }),
      );
    });
    await harness.sync(phone);
    harness.tick();
    await createCopy(desktop);
    await harness.sync(desktop);
    await expectEverywhere(undefined);
  });

  it('keeps a completed subtask beside a later blank copy', async () => {
    await createCopy(phone, { hasSubTask: true });
    await update(phone, { isDone: true }, SUB_ID);
    await harness.sync(phone);
    harness.tick();
    await createCopy(desktop, { hasSubTask: true });
    await harness.sync(desktop);
    await expectEverywhere({ ...DONE, title: 'Step' }, SUB_ID);
  });

  it('leaves a copy open that was reopened after it was done', async () => {
    await createCopy(phone);
    await complete(phone);
    await update(phone, { isDone: false });
    await harness.sync(phone);
    harness.tick();
    await createCopy(desktop);
    await harness.sync(desktop);
    await expectEverywhere({ ...DONE, isDone: false, hasDoneOn: false });
  });
});
