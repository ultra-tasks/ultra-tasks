import { ActionType, EntityConflict, Operation, OpType } from '../core/operation.types';
import { resolveRepeatCopyCrossings } from './repeat-copy-crossing.util';

const COPY = 'rpt_weekly_2026-06-22';

const op = (id: string, overrides: Partial<Operation> = {}): Operation => ({
  id,
  actionType: ActionType.TASK_SHARED_UPDATE,
  opType: OpType.Update,
  entityType: 'TASK',
  entityId: COPY,
  payload: {
    actionPayload: { task: { id: COPY, changes: { isDone: true } } },
    entityChanges: [],
  },
  clientId: id[0],
  vectorClock: { [id[0]]: 1 },
  timestamp: 1000,
  schemaVersion: 1,
  ...overrides,
});

const create = (
  id: string,
  timestamp: number,
  title = 'Weekly',
  entityId = COPY,
): Operation =>
  op(id, {
    actionType: ActionType.TASK_SHARED_ADD,
    opType: OpType.Create,
    entityId,
    timestamp,
    payload: { actionPayload: { task: { id: entityId, title } }, entityChanges: [] },
  });

const conflict = (
  localOps: Operation[],
  remoteOps: Operation[],
  entityId = COPY,
): EntityConflict => ({
  entityType: 'TASK',
  entityId,
  localOps,
  remoteOps,
  suggestedResolution: 'manual',
});

describe('resolveRepeatCopyCrossings', () => {
  it('lets the other copy win when this device only created its own', () => {
    const local = create('L1', 9000);
    const result = resolveRepeatCopyCrossings([
      conflict([local], [create('R1', 1000), op('R2', { timestamp: 2000 })]),
    ]);
    expect(result.supersededOpIds).toEqual(['L1']);
    expect(result.conflicts.length).toBe(1);
    expect(result.conflicts[0].localOps[0].timestamp).toBe(0);
    expect(result.conflicts[0].remoteOps.map(({ timestamp }) => timestamp)).toEqual([
      1000, 2000,
    ]);
  });

  it('puts a later blank copy before the edits of this device', () => {
    const done = op('L2', { timestamp: 2000 });
    const result = resolveRepeatCopyCrossings([
      conflict([create('L1', 1000), done], [create('R1', 9000)]),
    ]);
    expect(result.supersededOpIds).toEqual(['L1']);
    expect(result.conflicts[0].localOps).toEqual([done]);
    expect(result.conflicts[0].remoteOps[0]).toEqual(
      jasmine.objectContaining({ id: 'R1', timestamp: 1999 }),
    );
  });

  it('resolves the conflicts of one copy together', () => {
    const local = [create('L1', 9000)];
    const { conflicts } = resolveRepeatCopyCrossings([
      conflict(local, [create('R1', 1000)]),
      conflict(local, [op('R2', { timestamp: 2000 })]),
    ]);
    expect(conflicts.map(({ remoteOps }) => remoteOps.map(({ id }) => id))).toEqual([
      ['R1', 'R2'],
    ]);
  });

  it('leaves other tasks and copies without two creates alone', () => {
    const conflicts = [
      conflict(
        [create('L1', 1000, 'a', 'task')],
        [create('R1', 2000, 'b', 'task')],
        'task',
      ),
      conflict([op('L2')], [create('R2', 2000)]),
    ];
    const result = resolveRepeatCopyCrossings(conflicts);
    expect(result.conflicts).toBe(conflicts);
    expect(result.supersededOpIds).toEqual([]);
  });
});
