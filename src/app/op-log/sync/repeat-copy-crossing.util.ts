import { deepEqual, extractActionPayload } from '@sp/sync-core';
import { isRepeatableTaskId } from '../../features/task-repeat-cfg/get-repeatable-task-id.util';
import { EntityConflict, Operation, OpType } from '../core/operation.types';
import { isMultiEntityOperation } from '../util/get-op-entity-ids.util';
import { aggregateEntityConflict } from './conflict-field-patch.util';
import { isScheduleForTimeOp, NOISE_FIELDS } from './conflict-disjoint-merge.util';
import { createLWWUpdateOp } from './lww-update-op.util';

/**
 * Every device creates a repeat copy itself, under the same id. So two creates
 * of one copy are not two edits: a device that opens the app before it synced
 * makes a blank copy, often long after another device completed its own.
 * Resolved by time, that blank copy won and the done was undone everywhere.
 *
 * Only what was done to the copies after their creation competes here:
 * - This device only created the copy: the other one's applies.
 * - It also edited the copy: its edits are resolved as for any other task. The
 *   other device's create counts as older than they are.
 *
 * Devices on a release without this still send a blank copy as the newer one.
 */
export interface RepeatCopyCrossings {
  conflicts: EntityConflict[];
  /** Local creations the other device's copy replaces; they are never uploaded. */
  supersededOpIds: string[];
}

const isCreate = (op: Operation): boolean =>
  op.opType === OpType.Create && !isMultiEntityOperation(op);

const taskOf = (op: Operation): Record<string, unknown> | undefined => {
  const task = extractActionPayload(op.payload)?.['task'];
  return task !== null && typeof task === 'object'
    ? (task as Record<string, unknown>)
    : undefined;
};

/** A series with a start time schedules its copy the same way on every device. */
const isSameSchedule = (a: Operation, b: Operation): boolean => {
  if (!isScheduleForTimeOp(a) || a.actionType !== b.actionType) return false;
  const [x, y] = [extractActionPayload(a.payload), extractActionPayload(b.payload)];
  return x?.['dueWithTime'] === y?.['dueWithTime'] && x?.['remindAt'] === y?.['remindAt'];
};

/**
 * The other device's create, as the fields in which its copy differs from ours,
 * e.g. after the series was renamed. The task exists here already, so the
 * create itself would change nothing and the two copies would stay different.
 */
const asDifference = (
  remote: Operation,
  local: Operation,
  timestamp: number,
): Operation => {
  const [theirs, ours] = [taskOf(remote) ?? {}, taskOf(local) ?? {}];
  const fields = [...new Set([...Object.keys(theirs), ...Object.keys(ours)])].filter(
    (field) =>
      (field === 'created' || !NOISE_FIELDS.has(field)) &&
      !deepEqual(theirs[field] ?? null, ours[field] ?? null),
  );
  const row = createLWWUpdateOp(
    remote.entityType,
    remote.entityId as string,
    Object.fromEntries(fields.map((field) => [field, theirs[field]])),
    remote.clientId,
    remote.vectorClock,
    timestamp,
    'patch',
    undefined,
    true,
  );
  return { ...row, id: remote.id, schemaVersion: remote.schemaVersion };
};

const resolveCrossing = (
  entityConflicts: EntityConflict[],
): { conflict: EntityConflict; supersededOpIds: string[] } | undefined => {
  const conflict = aggregateEntityConflict(entityConflicts);
  const { localOps, remoteOps } = conflict;
  const localCreate = localOps.find(isCreate);
  const remoteCreate = remoteOps.find(isCreate);
  if (!localCreate || !remoteCreate) return undefined;

  const isCreation = (op: Operation, otherSide: Operation[]): boolean =>
    isCreate(op) || otherSide.some((other) => isSameSchedule(op, other));
  const localEdits = localOps.filter((op) => !isCreation(op, remoteOps));
  const beforeLocalEdits = Math.min(...localEdits.map(({ timestamp }) => timestamp)) - 1;
  return {
    conflict: {
      ...conflict,
      localOps: localEdits.length > 0 ? localEdits : [{ ...localCreate, timestamp: 0 }],
      remoteOps: remoteOps.map((op) => {
        const timestamp = isCreation(op, localOps)
          ? Math.min(op.timestamp, beforeLocalEdits)
          : op.timestamp;
        return op === remoteCreate
          ? asDifference(op, localCreate, timestamp)
          : { ...op, timestamp };
      }),
    },
    supersededOpIds: localOps
      .filter((op) => !localEdits.includes(op))
      .map(({ id }) => id),
  };
};

/** Takes the creations out of conflicts between two copies of one repeat day. */
export const resolveRepeatCopyCrossings = (
  conflicts: EntityConflict[],
): RepeatCopyCrossings => {
  const byEntity = new Map<string, EntityConflict[]>();
  for (const conflict of conflicts) {
    if (conflict.entityType !== 'TASK' || !isRepeatableTaskId(conflict.entityId))
      continue;
    byEntity.set(conflict.entityId, [
      ...(byEntity.get(conflict.entityId) ?? []),
      conflict,
    ]);
  }
  const replaced = new Map<EntityConflict, EntityConflict[]>();
  const supersededOpIds: string[] = [];
  for (const entityConflicts of byEntity.values()) {
    const crossing = resolveCrossing(entityConflicts);
    if (!crossing) continue;
    entityConflicts.forEach((conflict, index) =>
      replaced.set(conflict, index === 0 ? [crossing.conflict] : []),
    );
    supersededOpIds.push(...crossing.supersededOpIds);
  }
  return {
    conflicts:
      replaced.size > 0
        ? conflicts.flatMap((conflict) => replaced.get(conflict) ?? [conflict])
        : conflicts,
    supersededOpIds,
  };
};
