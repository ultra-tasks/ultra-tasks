import type { RecordChange } from '@sp/sync-providers/ultra-tasks';
import { isRepeatableTaskId } from '../task-repeat-cfg/get-repeatable-task-id.util';

interface TaskDocument {
  path: string[];
  data: Record<string, unknown>;
}

/**
 * The repeat copy as its series created it, before this device completed it.
 *
 * Every device creates the copy of a day itself, under the same id, so a copy the
 * account has not seen yet has no common version to merge from. Without one, a
 * blank copy and a completed copy replace each other whole. Merged from this
 * version, the completion is an edit and a blank copy is none.
 */
export const pristineRepeatCopy = (change: RecordChange): TaskDocument | undefined => {
  if (change.deleted || change.entityType !== 'personal.document') return undefined;
  const { path, data } = change.value as TaskDocument;
  if (
    path.length !== 3 ||
    path[0] !== 'task' ||
    path[1] !== 'entities' ||
    !isRepeatableTaskId(path[2])
  )
    return undefined;
  const pristine: Record<string, unknown> = { ...data, isDone: false };
  delete pristine['doneOn'];
  return { path, data: pristine };
};
