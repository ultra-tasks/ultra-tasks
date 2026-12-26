import type { PersistentAction } from '../core/persistent-action.interface';
import { ActionType } from '../core/action-types.enum';
import type { RootState } from '../../root-store/root-state';
import { TODAY_TAG } from '../../features/tag/tag.const';

// Snapshot the actual insertion at reducer time, not when the async op-log
// write eventually acquires its lock. Deferred actions retain this same intent.
const beforeTaskIds = new WeakMap<PersistentAction, string>();

export const captureTodayPlanPlacement = (
  action: PersistentAction,
  before: unknown,
  after: unknown,
): void => {
  if (action.type !== ActionType.TASK_SHARED_PLAN_FOR_TODAY || action.meta.isRemote) {
    return;
  }
  const ids: unknown = action['taskIds'];
  if (!Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== 'string') return;
  const id = ids[0];
  const previous = before as Partial<RootState> | undefined;
  const next = after as Partial<RootState> | undefined;
  const task = previous?.tasks?.entities?.[id];
  const oldList = previous?.tag?.entities?.[TODAY_TAG.id]?.taskIds;
  const newList = next?.tag?.entities?.[TODAY_TAG.id]?.taskIds;
  if (!Array.isArray(oldList) || !Array.isArray(newList)) return;
  const anchor = oldList[0];
  if (
    task &&
    !task.parentId &&
    typeof anchor === 'string' &&
    anchor !== id &&
    !oldList.includes(id) &&
    newList[0] === id &&
    newList[1] === anchor
  ) {
    beforeTaskIds.set(action, anchor);
  }
};

export const getTodayPlanBeforeTaskId = (action: PersistentAction): string | undefined =>
  beforeTaskIds.get(action);
