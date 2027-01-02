import { Task } from '../../../../features/tasks/task.model';
import {
  TaskComment,
  TaskCommentFields,
} from '../../../../features/tasks/task-comments/task-comment.model';
import { getTaskComments } from '../../../../features/tasks/task-comments/task-comment.util';
import { TaskSharedActions } from '../../../../root-store/meta/task-shared.actions';
import { executeIntent, viewOf } from './sync-fuzz-actions';
import { FuzzDevice, SyncFuzzHarness } from './sync-fuzz-harness';

type Changes = Partial<Task> & TaskCommentFields;

const comment = (text: string, created = 1): TaskComment => ({ text, created });
const ID = 't1';

describe('comments written on two devices at once', () => {
  let harness: SyncFuzzHarness;
  let a: FuzzDevice;
  let b: FuzzDevice;

  const taskOn = async (device: FuzzDevice): Promise<Task> => {
    const { tasks } = viewOf(await harness.as(device, () => harness.state()));
    return tasks.find(({ id }) => id === ID) as Task;
  };
  const change = async (device: FuzzDevice, changes: Changes): Promise<void> => {
    harness.tick();
    await harness.as(device, () =>
      harness.dispatch(TaskSharedActions.updateTask({ task: { id: ID, changes } })),
    );
  };

  beforeEach(async () => {
    harness = await SyncFuzzHarness.create();
    a = await harness.addDevice('A');
    b = await harness.addDevice('B');
    await harness.as(a, () => executeIntent(harness, ['addTask', ID, 'P']));
    await change(a, { comment_old: comment('old') });
    await harness.sync(a);
    await harness.sync(b);
  });
  afterEach(() => SyncFuzzHarness.dispose());

  /** Syncs in this order, restarts both and adds a new device. */
  const textsAfterSync = async (
    order: FuzzDevice[],
  ): Promise<{ texts: string[]; title: string }[]> => {
    for (let round = 0; round < 3; round++) {
      harness.tick();
      for (const device of order) await harness.sync(device);
    }
    const fresh = await harness.addDevice('N');
    await harness.sync(fresh);
    for (const device of order) await harness.restart(device);
    expect(harness.events).toEqual([]);
    const result: { texts: string[]; title: string }[] = [];
    for (const device of [...order, fresh]) {
      const task = await taskOn(device);
      result.push({ texts: getTaskComments(task).map((c) => c.text), title: task.title });
    }
    return result;
  };

  for (const isAFirst of [true, false]) {
    const order = (): FuzzDevice[] => (isAFirst ? [a, b] : [b, a]);

    describe(isAFirst ? 'earlier writer syncs first' : 'later writer syncs first', () => {
      it('keeps both comments', async () => {
        await change(a, { comment_a: comment('from A', 2) });
        await change(b, { comment_b: comment('from B', 3) });
        for (const { texts } of await textsAfterSync(order())) {
          expect(texts).toEqual(['old', 'from A', 'from B']);
        }
      });

      it('keeps a comment beside an edit of the task', async () => {
        await change(a, { comment_a: comment('from A', 2) });
        await change(b, { title: 'Renamed' });
        for (const result of await textsAfterSync(order())) {
          expect(result).toEqual({ texts: ['old', 'from A'], title: 'Renamed' });
        }
      });

      it('keeps a new comment beside the removal of another', async () => {
        await change(a, { comment_old: null });
        await change(b, { comment_b: comment('from B', 3) });
        for (const { texts } of await textsAfterSync(order())) {
          expect(texts).toEqual(['from B']);
        }
      });

      it('settles on the later of two edits of one comment', async () => {
        await change(a, { comment_old: comment('edit A') });
        await change(b, { comment_old: comment('edit B') });
        for (const { texts } of await textsAfterSync(order())) {
          expect(texts).toEqual(['edit B']);
        }
      });
    });
  }
});
