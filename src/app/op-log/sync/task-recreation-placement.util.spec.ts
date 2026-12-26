import { ActionType, OpType, Operation } from '../core/operation.types';
import {
  captureTaskRecreationPlacement,
  hasExplicitTodayPlan,
  insertByPlacementAnchor,
  parseTaskRecreationPlacement,
} from './task-recreation-placement.util';

describe('task recreation relative placement', () => {
  it('captures only adjacent anchors and the regular/backlog list', () => {
    expect(
      captureTaskRecreationPlacement(
        't',
        'p',
        { id: 'p', taskIds: ['x'], backlogTaskIds: ['a', 't', 'b'] },
        { taskIds: ['t', 'z'] },
      ),
    ).toEqual({
      projectId: 'p',
      project: { list: 'backlogTaskIds', anchor: { previous: 'a', next: 'b' } },
      today: { previous: null, next: 'z' },
    });
  });
  it('inserts the task without disturbing the other tasks and falls back to the surviving anchor', () => {
    expect(
      insertByPlacementAnchor(['a', 'peer', 'b'], 't', { previous: 'a', next: 'b' }),
    ).toEqual(['a', 't', 'peer', 'b']);
    expect(
      insertByPlacementAnchor(['peer', 'b'], 't', { previous: 'a', next: 'b' }),
    ).toEqual(['peer', 't', 'b']);
  });
  it('only treats a single explicitly dated root plan as Today placement proof', () => {
    const plan: Operation = {
      id: 'plan',
      actionType: ActionType.TASK_SHARED_PLAN_FOR_TODAY,
      opType: OpType.Update,
      entityType: 'TASK',
      entityId: 't',
      vectorClock: { A: 1 },
      clientId: 'A',
      timestamp: 1,
      schemaVersion: 4,
      payload: {
        actionPayload: { taskIds: ['t'], today: '2026-12-25' },
        entityChanges: [],
      },
    };
    expect(hasExplicitTodayPlan([plan], 't', '2026-12-25')).toBeTrue();
    expect(hasExplicitTodayPlan([plan], 't', '2026-12-26')).toBeFalse();
    expect(
      hasExplicitTodayPlan([{ ...plan, entityIds: ['t', 'other'] }], 't', '2026-12-25'),
    ).toBeFalse();
    expect(
      hasExplicitTodayPlan(
        [
          {
            ...plan,
            payload: {
              actionPayload: {
                taskIds: ['t'],
                today: '2026-12-25',
                parentTaskMap: { t: 'p' },
              },
              entityChanges: [],
            },
          },
        ],
        't',
        '2026-12-25',
      ),
    ).toBeFalse();
  });
  it('refuses mismatched projects, self-anchors, and arbitrary list names', () => {
    expect(
      parseTaskRecreationPlacement({ projectId: 'other' }, 't', 'p'),
    ).toBeUndefined();
    expect(
      parseTaskRecreationPlacement(
        {
          projectId: 'p',
          project: { list: 'other', anchor: { previous: 't', next: null } },
          today: { previous: 't', next: null },
        },
        't',
        'p',
      ),
    ).toEqual({ projectId: 'p', project: undefined, today: undefined });
  });
});
