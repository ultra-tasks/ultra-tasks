import { DEFAULT_TASK } from '../task.model';
import { TaskWithComments } from './task-comment.model';
import { getTaskCopyFields } from '../util/copy-task';
import {
  countTaskComments,
  createTaskCommentKey,
  getTaskComments,
  isTaskCommentKey,
} from './task-comment.util';

describe('task comment util', () => {
  const task: TaskWithComments = {
    ...DEFAULT_TASK,
    id: 't',
    projectId: 'p',
    comment_b: { text: 'second', created: 2 },
    comment_a: { text: 'first', created: 1 },
    comment_gone: null,
  };

  it('should list the comments oldest first, without removed ones', () => {
    expect(getTaskComments(task).map(({ key, text }) => [key, text])).toEqual([
      ['comment_a', 'first'],
      ['comment_b', 'second'],
    ]);
    expect(countTaskComments(task)).toBe(2);
  });

  it('should order comments of the same moment the same way on every device', () => {
    const a = { text: 'a', created: 1 };
    const b = { text: 'b', created: 1 };
    const keysOf = (t: TaskWithComments): string[] =>
      getTaskComments(t).map(({ key }) => key);
    const base = { ...DEFAULT_TASK, id: 't', projectId: 'p' };
    expect(keysOf({ ...base, comment_x: a, comment_y: b })).toEqual(
      keysOf({ ...base, comment_y: b, comment_x: a }),
    );
  });

  it('should skip a field that is not a comment', () => {
    const broken = { ...task, comment_bad: 'x', comment_odd: { text: 1 } };
    expect(countTaskComments(broken as unknown as TaskWithComments)).toBe(2);
  });

  it('should create keys that are read back as comments', () => {
    expect(isTaskCommentKey(createTaskCommentKey())).toBeTrue();
    expect(createTaskCommentKey()).not.toBe(createTaskCommentKey());
  });

  it('should not copy comments to a duplicated task', () => {
    const copy = getTaskCopyFields(task, 10);
    expect(Object.keys(copy).filter(isTaskCommentKey)).toEqual([]);
  });
});
