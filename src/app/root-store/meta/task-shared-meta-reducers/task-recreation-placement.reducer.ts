import { RootState } from '../../root-state';
import { Project } from '../../../features/project/project.model';
import {
  PROJECT_FEATURE_NAME,
  projectAdapter,
} from '../../../features/project/store/project.reducer';
import { TAG_FEATURE_NAME, tagAdapter } from '../../../features/tag/store/tag.reducer';
import { TODAY_TAG } from '../../../features/tag/tag.const';
import { Task } from '../../../features/tasks/task.model';
import {
  parseTaskRecreationPlacement,
  parsePlacementAnchor,
  insertByPlacementAnchor,
} from '../../../op-log/sync/task-recreation-placement.util';

/** A missing task has no receiving-state position to preserve. Restore only its
 * own membership, not any other task's placement. Existing tasks deliberately
 * retain their existing position (a concurrent reorder may already have won).
 */
export const restoreRecreatedRootPlacement = (
  state: RootState,
  task: Task,
  metadata: unknown,
): RootState => {
  if (task.parentId || typeof task.projectId !== 'string') return state;
  const placement = parseTaskRecreationPlacement(metadata, task.id, task.projectId);
  if (!placement) return state;
  const project = state[PROJECT_FEATURE_NAME].entities[task.projectId] as
    | Project
    | undefined;
  let result = state;
  if (
    project?.id === task.projectId &&
    placement.project &&
    (placement.project.list !== 'backlogTaskIds' || project.isEnableBacklog)
  ) {
    const { list, anchor } = placement.project;
    const otherList = list === 'taskIds' ? 'backlogTaskIds' : 'taskIds';
    result = {
      ...result,
      [PROJECT_FEATURE_NAME]: projectAdapter.updateOne(
        {
          id: project.id,
          changes: {
            [list]: insertByPlacementAnchor(project[list], task.id, anchor),
            [otherList]: project[otherList].filter((id) => id !== task.id),
          },
        },
        result[PROJECT_FEATURE_NAME],
      ),
    };
  }
  const today = result[TAG_FEATURE_NAME].entities[TODAY_TAG.id];
  if (today?.id === TODAY_TAG.id && today.taskIds.includes(task.id) && placement.today) {
    result = {
      ...result,
      [TAG_FEATURE_NAME]: tagAdapter.updateOne(
        {
          id: TODAY_TAG.id,
          changes: {
            taskIds: insertByPlacementAnchor(today.taskIds, task.id, placement.today),
          },
        },
        result[TAG_FEATURE_NAME],
      ),
    };
  }
  return result;
};

/** A scheduling patch may position only the task it just inserted into Today. */
export const restoreNewTodayPlacement = (
  state: RootState,
  taskId: string,
  metadata: unknown,
): RootState => {
  const anchor = parsePlacementAnchor(metadata, taskId);
  const today = state[TAG_FEATURE_NAME].entities[TODAY_TAG.id];
  if (!anchor || !today?.taskIds.includes(taskId)) return state;
  return {
    ...state,
    [TAG_FEATURE_NAME]: tagAdapter.updateOne(
      {
        id: TODAY_TAG.id,
        changes: { taskIds: insertByPlacementAnchor(today.taskIds, taskId, anchor) },
      },
      state[TAG_FEATURE_NAME],
    ),
  };
};
