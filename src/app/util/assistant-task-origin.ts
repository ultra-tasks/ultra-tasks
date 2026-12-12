import type { Action } from '@ngrx/store';

// The originating renderer uses action identity to limit local side effects.
// The action payload stays unchanged for persistence and sync replay.
const assistantTaskActions = new WeakSet<Action>();

export const markAssistantTaskAction = <A extends Action>(action: A): A => {
  assistantTaskActions.add(action);
  return action;
};

export const isAssistantTaskAction = (action: Action): boolean =>
  assistantTaskActions.has(action);
