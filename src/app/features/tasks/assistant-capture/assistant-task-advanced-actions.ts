import { Action } from '@ngrx/store';
import { parseTimeSpentBody } from '../../../core/electron/local-rest-api-task-time';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { Task, TaskPriority } from '../task.model';
import { getTaskPriority } from '../task-priority.const';
import { getWontDoChanges, isWontDoTask } from '../util/is-wont-do-task';

interface AssistantPlacement {
  afterTaskId: string | null;
}

type SettingCommand =
  | { action: 'mark_task_wont_do'; args: Record<string, never> }
  | { action: 'set_task_priority'; args: { priority: TaskPriority | null } }
  | { action: 'set_task_reminder'; args: { remindAt: number | null } }
  | { action: 'set_task_deadline_reminder'; args: { remindAt: number | null } }
  | { action: 'set_task_time'; args: { date: string; duration: number } };

export type AssistantTaskPlacementCommand =
  | { action: 'move_task_to_project'; args: { projectId: string } }
  | {
      action: 'move_task_to_section';
      args: AssistantPlacement & { sectionId: string | null };
    }
  | {
      action: 'move_task_in_project';
      args: AssistantPlacement & { list: 'active' | 'backlog' };
    }
  | { action: 'reparent_subtask'; args: AssistantPlacement & { parentId: string } }
  | { action: 'make_task_subtask'; args: AssistantPlacement & { parentId: string } }
  | { action: 'promote_subtask'; args: AssistantPlacement };

export type AssistantTaskAdvancedCommand = { id: string; expectedRevision: string } & (
  | SettingCommand
  | AssistantTaskPlacementCommand
  | { action: 'set_task_timer'; args: { running: boolean } }
);

export type AssistantTaskActionResult =
  | { action?: Action }
  | {
      error:
        | 'INVALID_INPUT'
        | 'UNSUPPORTED_TASK'
        | 'PROJECT_NOT_FOUND'
        | 'TASK_NOT_FOUND';
    };

export const isTaskPlacement = (
  command: AssistantTaskAdvancedCommand,
): command is AssistantTaskAdvancedCommand & AssistantTaskPlacementCommand =>
  command.action === 'move_task_to_project' ||
  command.action === 'move_task_to_section' ||
  command.action === 'move_task_in_project' ||
  command.action === 'reparent_subtask' ||
  command.action === 'make_task_subtask' ||
  command.action === 'promote_subtask';

const updateFields = (task: Task, changes: Partial<Task>): AssistantTaskActionResult => ({
  action: TaskSharedActions.updateTask({ task: { id: task.id, changes } }),
});

export const prepareAssistantTaskSetting = (
  task: Task,
  command: SettingCommand,
  today: string,
): AssistantTaskActionResult => {
  if (command.action === 'mark_task_wont_do') {
    return isWontDoTask(task) ? {} : updateFields(task, getWontDoChanges(Date.now()));
  }
  if (command.action === 'set_task_priority') {
    const { priority } = command.args;
    return getTaskPriority(task.priority) === priority
      ? {}
      : updateFields(task, { priority });
  }

  if (command.action === 'set_task_time') {
    const parsed = parseTimeSpentBody(command.args, today, 'PUT');
    if ('error' in parsed) return { error: 'INVALID_INPUT' };
    if (task.subTaskIds.length) return { error: 'UNSUPPORTED_TASK' };
    const { date, duration } = parsed;
    const previous = task.timeSpentOnDay?.[date];
    if (duration === (previous ?? 0) && (duration !== 0 || previous === undefined)) {
      return {};
    }
    const timeSpentOnDay = { ...task.timeSpentOnDay };
    if (duration === 0) delete timeSpentOnDay[date];
    else timeSpentOnDay[date] = duration;
    return updateFields(task, { timeSpentOnDay });
  }

  const { remindAt } = command.args;
  if (
    remindAt !== null &&
    (!Number.isSafeInteger(remindAt) || remindAt <= 0 || remindAt > 8.64e15)
  ) {
    return { error: 'INVALID_INPUT' };
  }
  if (command.action === 'set_task_deadline_reminder') {
    if ((task.deadlineRemindAt ?? null) === remindAt) return {};
    if (task.deadlineWithTime == null && !task.deadlineDay)
      return { error: 'UNSUPPORTED_TASK' };
    return {
      action: TaskSharedActions.setDeadline({
        taskId: task.id,
        ...(task.deadlineWithTime != null
          ? { deadlineWithTime: task.deadlineWithTime }
          : { deadlineDay: task.deadlineDay ?? undefined }),
        ...(remindAt === null ? {} : { deadlineRemindAt: remindAt }),
        isSkipSnack: true,
      }),
    };
  }

  if ((task.remindAt ?? null) === remindAt) return {};
  if (remindAt === null) {
    return {
      action: TaskSharedActions.dismissReminderOnly({ id: task.id, isSkipSnack: true }),
    };
  }
  if (task.dueWithTime == null || task.isDone) return { error: 'UNSUPPORTED_TASK' };
  return {
    action: TaskSharedActions.reScheduleTaskWithTime({
      task,
      dueWithTime: task.dueWithTime,
      remindAt,
      isMoveToBacklog: false,
    }),
  };
};
