import { Task } from '../task.model';

export const isPersonalAssistantTask = (task: Task): boolean =>
  !task.issueId && !task.issueProviderId && !task.issueType && !task.integration;

type TaskEntities = Record<string, Task | undefined>;

/** Check both declared links and child-side membership before allowing a series effect. */
export const isAssistantSeriesInProject = (
  entities: TaskEntities,
  repeatCfgId: string,
  projectId: string,
): boolean => {
  const tasks = Object.values(entities).filter((task): task is Task => !!task);
  const childIds = new Map<string, string[]>();
  for (const task of tasks) {
    if (task.parentId) {
      const siblings = childIds.get(task.parentId);
      if (siblings) siblings.push(task.id);
      else childIds.set(task.parentId, [task.id]);
    }
  }
  return tasks
    .filter((task) => task.repeatCfgId === repeatCfgId)
    .every((parent) => {
      if (
        parent.parentId ||
        parent.projectId !== projectId ||
        !isPersonalAssistantTask(parent)
      )
        return false;
      const members = new Set([...parent.subTaskIds, ...(childIds.get(parent.id) ?? [])]);
      return [...members].every((id) => {
        const child = Object.hasOwn(entities, id) ? entities[id] : undefined;
        return (
          !!child &&
          child.parentId === parent.id &&
          child.projectId === projectId &&
          isPersonalAssistantTask(child) &&
          !child.repeatCfgId &&
          !child.subTaskIds.length &&
          !childIds.has(child.id)
        );
      });
    });
};
