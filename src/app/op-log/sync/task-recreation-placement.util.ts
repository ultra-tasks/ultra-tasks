import { ActionType, extractActionPayload, Operation } from '../core/operation.types';
import { getOpEntityIds } from '../util/get-op-entity-ids.util';

/** Relative placement of one recreated root task, never a whole-list overwrite.
 * Anchors are authenticated as part of the LWW payload, and only affect the task
 * being recreated. When an anchor is no longer present, use the other or fall
 * back to an end of the list. Legacy clients ignore the optional metadata.
 */
export interface TaskRecreationPlacement {
  projectId: string;
  project?: { list: 'taskIds' | 'backlogTaskIds'; anchor: PlacementAnchor };
  today?: PlacementAnchor;
}

export interface PlacementAnchor {
  previous: string | null;
  next: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const capturePlacementAnchor = (
  ids: unknown,
  taskId: string,
): PlacementAnchor | undefined => {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return undefined;
  const index = ids.indexOf(taskId);
  return index < 0
    ? undefined
    : { previous: index > 0 ? ids[index - 1] : null, next: ids[index + 1] ?? null };
};

export const captureTaskRecreationPlacement = (
  taskId: string,
  projectId: string,
  project: unknown,
  today: unknown,
): TaskRecreationPlacement | undefined => {
  if (!isRecord(project) || project['id'] !== projectId) return undefined;
  const regular = capturePlacementAnchor(project['taskIds'], taskId);
  const backlog = capturePlacementAnchor(project['backlogTaskIds'], taskId);
  const todayAnchor = isRecord(today)
    ? capturePlacementAnchor(today['taskIds'], taskId)
    : undefined;
  const projectPlacement = regular
    ? { list: 'taskIds' as const, anchor: regular }
    : backlog
      ? { list: 'backlogTaskIds' as const, anchor: backlog }
      : undefined;
  if (!projectPlacement && !todayAnchor) return undefined;
  return { projectId, project: projectPlacement, today: todayAnchor };
};

export const parsePlacementAnchor = (
  value: unknown,
  taskId: string,
): PlacementAnchor | undefined => {
  if (!isRecord(value)) return undefined;
  const { previous, next } = value;
  const valid = (id: unknown): id is string | null =>
    id === null || (typeof id === 'string' && id !== taskId);
  if (!valid(previous) || !valid(next) || (previous !== null && previous === next)) {
    return undefined;
  }
  return { previous, next };
};

export const parseTaskRecreationPlacement = (
  value: unknown,
  taskId: string,
  projectId: string,
): TaskRecreationPlacement | undefined => {
  if (!isRecord(value) || value['projectId'] !== projectId) return undefined;
  const project = value['project'];
  const list = isRecord(project) ? project['list'] : undefined;
  const anchor = isRecord(project)
    ? parsePlacementAnchor(project['anchor'], taskId)
    : undefined;
  const today = parsePlacementAnchor(value['today'], taskId);
  return {
    projectId,
    project:
      anchor && (list === 'taskIds' || list === 'backlogTaskIds')
        ? { list, anchor }
        : undefined,
    today,
  };
};

export const insertByPlacementAnchor = (
  ids: readonly string[],
  taskId: string,
  anchor: PlacementAnchor,
): string[] => {
  const result = ids.filter((id) => id !== taskId);
  const previous = anchor.previous === null ? -1 : result.indexOf(anchor.previous);
  const next = anchor.next === null ? -1 : result.indexOf(anchor.next);
  const index =
    previous >= 0
      ? previous + 1
      : next >= 0
        ? next
        : anchor.previous === null && anchor.next !== null
          ? 0
          : result.length;
  result.splice(index, 0, taskId);
  return result;
};

/** Only a validated single-root semantic plan can give a stale dueDay patch a Today anchor. */
export const hasExplicitTodayPlan = (
  ops: readonly Operation[],
  taskId: string | undefined,
  day: unknown,
): boolean =>
  typeof day === 'string' &&
  !!taskId &&
  ops.some((op) => {
    if (
      op.actionType !== ActionType.TASK_SHARED_PLAN_FOR_TODAY ||
      op.entityType !== 'TASK' ||
      op.entityId !== taskId ||
      getOpEntityIds(op).length !== 1
    )
      return false;
    const p = extractActionPayload(op.payload);
    return (
      Array.isArray(p['taskIds']) &&
      p['taskIds'].length === 1 &&
      p['taskIds'][0] === taskId &&
      p['today'] === day &&
      (p['parentTaskMap'] === undefined ||
        (isRecord(p['parentTaskMap']) && !p['parentTaskMap'][taskId]))
    );
  });
