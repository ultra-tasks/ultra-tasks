import {
  ackWidgetDoneQueueOnceWritten,
  getTaskDoneChangesToApply,
  getWidgetListRoute,
} from './android-widget.effects';
import { Task } from '../../tasks/task.model';
import { Dictionary } from '@ngrx/entity';
import { Project } from '../../project/project.model';
import { Tag } from '../../tag/tag.model';

/**
 * The effects themselves are gated by IS_ANDROID_WEB_VIEW (false in tests), so
 * we test the drain decision logic directly (repo convention, see
 * android-sync-bridge.effects.spec.ts).
 */
describe('AndroidWidgetEffects - getTaskDoneChangesToApply', () => {
  const entities = (...tasks: { id: string; isDone?: boolean }[]): Dictionary<Task> =>
    Object.fromEntries(
      tasks.map((t) => [t.id, { id: t.id, isDone: !!t.isDone } as Task]),
    );

  it('should mark undone tasks done', () => {
    expect(
      getTaskDoneChangesToApply(
        '{"a":true,"b":true}',
        entities({ id: 'a' }, { id: 'b' }),
      ),
    ).toEqual([
      { id: 'a', isDone: true },
      { id: 'b', isDone: true },
    ]);
  });

  it('should mark done tasks undone', () => {
    expect(
      getTaskDoneChangesToApply('{"a":false}', entities({ id: 'a', isDone: true })),
    ).toEqual([{ id: 'a', isDone: false }]);
  });

  it('should skip tasks deleted since the tap', () => {
    expect(
      getTaskDoneChangesToApply('{"gone":true,"a":true}', entities({ id: 'a' })),
    ).toEqual([{ id: 'a', isDone: true }]);
  });

  it('should skip tasks already in the target state (no redundant update ops)', () => {
    expect(
      getTaskDoneChangesToApply(
        '{"a":true,"b":true}',
        entities({ id: 'a', isDone: true }, { id: 'b' }),
      ),
    ).toEqual([{ id: 'b', isDone: true }]);
  });

  it('should treat a done→undone round trip as a no-op', () => {
    // last-wins map: tapping done then undone before the app runs → target false
    expect(getTaskDoneChangesToApply('{"a":false}', entities({ id: 'a' }))).toEqual([]);
  });

  it('should return empty for invalid JSON', () => {
    expect(getTaskDoneChangesToApply('not json', entities({ id: 'a' }))).toEqual([]);
  });

  it('should return empty for non-object JSON', () => {
    expect(getTaskDoneChangesToApply('["a"]', entities({ id: 'a' }))).toEqual([]);
    expect(getTaskDoneChangesToApply('null', entities({ id: 'a' }))).toEqual([]);
  });

  it('should skip non-boolean target values', () => {
    expect(getTaskDoneChangesToApply('{"a":"true"}', entities({ id: 'a' }))).toEqual([]);
  });
});

describe('AndroidWidgetEffects - ackWidgetDoneQueueOnceWritten', () => {
  it('should acknowledge the read queue only after the op writes finished', async () => {
    const calls: string[] = [];
    let finishFlush!: () => void;
    const done = ackWidgetDoneQueueOnceWritten('{"a":true}', {
      flushPendingWrites: () =>
        new Promise<void>((resolve) => {
          finishFlush = () => {
            calls.push('flushed');
            resolve();
          };
        }),
      hasUnrecoveredPersistFailure: () => false,
      hasDeferredActions: () => false,
      ack: (queueJson) => calls.push(`ack ${queueJson}`),
    });

    await Promise.resolve();
    expect(calls).toEqual([]);

    finishFlush();
    await done;
    expect(calls).toEqual(['flushed', 'ack {"a":true}']);
  });

  it('should keep the queue when the op writes did not finish', async () => {
    const ack = jasmine.createSpy('ack');
    await ackWidgetDoneQueueOnceWritten('{"a":true}', {
      flushPendingWrites: () => Promise.reject(new Error('flush timeout')),
      hasUnrecoveredPersistFailure: () => false,
      hasDeferredActions: () => false,
      ack,
    });
    expect(ack).not.toHaveBeenCalled();
  });

  it('should keep the queue when an op write failed', async () => {
    const ack = jasmine.createSpy('ack');
    await ackWidgetDoneQueueOnceWritten('{"a":true}', {
      flushPendingWrites: () => Promise.resolve(),
      hasUnrecoveredPersistFailure: () => true,
      hasDeferredActions: () => false,
      ack,
    });
    expect(ack).not.toHaveBeenCalled();
  });

  it('should keep the queue while a tap applied during a sync is still unwritten', async () => {
    const ack = jasmine.createSpy('ack');
    await ackWidgetDoneQueueOnceWritten('{"a":true}', {
      flushPendingWrites: () => Promise.resolve(),
      hasUnrecoveredPersistFailure: () => false,
      hasDeferredActions: () => true,
      ack,
    });
    expect(ack).not.toHaveBeenCalled();
  });
});

describe('AndroidWidgetEffects - getWidgetListRoute', () => {
  const projects = { work: { id: 'work' } as Project };
  const tags = { errands: { id: 'errands' } as Tag };

  it('should route a project widget to the selected project task list', () => {
    expect(getWidgetListRoute('work', projects, tags)).toBe('project/work/tasks');
  });

  it('should route a tag widget to the selected tag task list', () => {
    expect(getWidgetListRoute('tag:errands', projects, tags)).toBe('tag/errands/tasks');
  });

  it('should leave the current route unchanged when the selected list was deleted', () => {
    expect(getWidgetListRoute('deleted', projects, tags)).toBeNull();
    expect(getWidgetListRoute('tag:deleted', projects, tags)).toBeNull();
    // a project id is never looked up as a tag, nor the other way round
    expect(getWidgetListRoute('errands', projects, tags)).toBeNull();
    expect(getWidgetListRoute('tag:work', projects, tags)).toBeNull();
  });
});
