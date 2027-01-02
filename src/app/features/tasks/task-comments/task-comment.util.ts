import { nanoid } from 'nanoid';
import { Task } from '../task.model';
import {
  TASK_COMMENT_KEY_PREFIX,
  TaskComment,
  TaskCommentEntry,
  TaskCommentKey,
  TaskWithComments,
} from './task-comment.model';

export const isTaskCommentKey = (key: string): key is TaskCommentKey =>
  key.startsWith(TASK_COMMENT_KEY_PREFIX);

export const createTaskCommentKey = (): TaskCommentKey =>
  `${TASK_COMMENT_KEY_PREFIX}${nanoid()}`;

const getComment = (task: Task, key: string): TaskComment | null => {
  if (!isTaskCommentKey(key)) return null;
  const value: unknown = (task as TaskWithComments)[key];
  if (typeof value !== 'object' || value === null) return null;
  const { text, created } = value as Partial<TaskComment>;
  return typeof text === 'string' && typeof created === 'number'
    ? (value as TaskComment)
    : null;
};

/** The comments of a task, oldest first, without the removed ones. */
export const getTaskComments = (task: Task): TaskCommentEntry[] => {
  const comments: TaskCommentEntry[] = [];
  for (const key of Object.keys(task)) {
    const comment = getComment(task, key);
    if (comment) comments.push({ ...comment, key: key as TaskCommentKey });
  }
  return comments.sort(
    (a, b) => a.created - b.created || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
};

/** As `getTaskComments().length`, without building the list for every row. */
export const countTaskComments = (task: Task): number => {
  let count = 0;
  for (const key in task) {
    if (getComment(task, key)) count++;
  }
  return count;
};
