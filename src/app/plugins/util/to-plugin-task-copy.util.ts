import { TaskCopy } from '../../features/tasks/task.model';

/** A task as plugins get it: without the nested subtask objects of the view model. */
export const toPluginTaskCopy = (
  task: (TaskCopy & { subTasks?: unknown }) | null | undefined,
): TaskCopy | null => {
  if (!task) {
    return null;
  }

  const taskCopy = { ...task };
  delete taskCopy.subTasks;
  return taskCopy;
};
