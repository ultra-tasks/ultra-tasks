import { Task } from '../task.model';

export const TASK_COMMENT_KEY_PREFIX = 'comment_';

/** The field of a task that holds one comment. */
export type TaskCommentKey = `comment_${string}`;

/** A dated remark on a task, stored on the task itself. */
export interface TaskComment {
  text: string;
  created: number;
  edited?: number;
}

export interface TaskCommentEntry extends TaskComment {
  key: TaskCommentKey;
}

/**
 * A task has one field per comment instead of a list, so that comments written
 * on two devices at once are different fields and the field-level merge keeps
 * both. A removed comment stays as `null`, as `undefined` does not survive the
 * wire. Clients without comments ignore the fields and keep them.
 *
 * Not part of `TaskCopy`: an index signature there would apply to every code
 * path that handles tasks generically. Read through `getTaskComments()`, which
 * checks the shape, and write through `TaskCommentService`.
 */
export type TaskCommentFields = { [key in TaskCommentKey]?: TaskComment | null };

export type TaskWithComments = Task & TaskCommentFields;
