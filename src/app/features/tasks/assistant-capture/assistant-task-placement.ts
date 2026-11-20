import {
  moveProjectTaskInBacklogList,
  moveProjectTaskToBacklogList,
  moveProjectTaskToRegularList,
} from '../../project/store/project.actions';
import { Project } from '../../project/project.model';
import { Section } from '../../section/section.model';
import {
  addTaskToSection,
  removeTaskFromSection,
} from '../../section/store/section.actions';
import { moveTaskInTodayList } from '../../work-context/store/work-context-meta.actions';
import { WorkContextType } from '../../work-context/work-context.model';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import {
  doneTaskOrderBetween,
  doneTaskOrderKey,
  sortDoneTasksByProjectOrder,
} from '../done-task-order';
import { moveSubTask } from '../store/task.actions';
import { Task } from '../task.model';
import { canApplyConvertToSubTask } from '../util/can-convert-task-to-sub-task';
import {
  AssistantTaskActionResult,
  AssistantTaskPlacementCommand,
} from './assistant-task-advanced-actions';

interface PlacementContext {
  task: Task;
  project: Project;
  sections: Section[];
  findProject: (id: string) => Project | undefined;
  findTask: (id: string) => Task | undefined;
  canWrite: (task: Task) => boolean;
  getChildren: (task: Task) => Task[] | undefined;
  today: string;
}

const hasAnchor = (
  ids: readonly string[],
  taskId: string,
  afterTaskId: string | null,
  permitted: (anchor: string) => boolean,
): boolean =>
  afterTaskId === null ||
  (afterTaskId !== taskId && ids.includes(afterTaskId) && permitted(afterTaskId));

const isAtPosition = (
  ids: readonly string[],
  taskId: string,
  afterTaskId: string | null,
): boolean => {
  const index = ids.indexOf(taskId);
  return (
    index >= 0 && (index === 0 ? afterTaskId === null : ids[index - 1] === afterTaskId)
  );
};

export const getAssistantProjectDoneTasks = (
  project: Project,
  findTask: PlacementContext['findTask'],
): Task[] =>
  sortDoneTasksByProjectOrder(
    [...new Set(project.taskIds)]
      .map(findTask)
      .filter(
        (candidate): candidate is Task =>
          !!candidate?.isDone &&
          !candidate.parentId &&
          candidate.projectId === project.id,
      ),
  );

const prepareCompletedPlacement = (
  context: PlacementContext,
  afterTaskId: string | null,
): AssistantTaskActionResult => {
  const { task, project, findTask } = context;
  const completed = getAssistantProjectDoneTasks(project, findTask);
  const currentIndex = completed.findIndex(({ id }) => id === task.id);
  if (currentIndex < 0) return { error: 'UNSUPPORTED_TASK' };
  const remaining = completed.filter(({ id }) => id !== task.id);
  const anchorIndex =
    afterTaskId === null ? -1 : remaining.findIndex(({ id }) => id === afterTaskId);
  if (afterTaskId !== null && anchorIndex < 0) return { error: 'INVALID_INPUT' };
  const destination = anchorIndex + 1;
  if (destination === currentIndex) return {};
  const lower = destination ? doneTaskOrderKey(remaining[destination - 1]) : null;
  const upper = remaining[destination] ? doneTaskOrderKey(remaining[destination]) : null;
  return {
    action: TaskSharedActions.updateTask({
      task: {
        id: task.id,
        changes: {
          doneOrder: {
            projectId: project.id,
            doneOn: task.doneOn ?? null,
            key: doneTaskOrderBetween(lower, upper, task.id),
          },
        },
      },
      isIgnoreShortSyntax: true,
    }),
  };
};

export const prepareAssistantTaskPlacement = (
  command: AssistantTaskPlacementCommand,
  context: PlacementContext,
): AssistantTaskActionResult => {
  const { task, project, findTask, canWrite } = context;
  const taskId = task.id;
  const isChildOf = (id: string, parentId: string): boolean => {
    const child = findTask(id);
    return child?.parentId === parentId && child.projectId === project.id;
  };
  if (command.action === 'promote_subtask') {
    if (!task.parentId || task.isDone || context.getChildren(task)?.length !== 0) {
      return { error: 'UNSUPPORTED_TASK' };
    }
    const parent = findTask(task.parentId);
    if (
      !parent ||
      parent.projectId !== project.id ||
      !canWrite(parent) ||
      !parent.subTaskIds.includes(taskId)
    ) {
      return { error: 'UNSUPPORTED_TASK' };
    }
    const { afterTaskId } = command.args;
    if (
      !hasAnchor(project.taskIds, taskId, afterTaskId, (anchor) => {
        const neighbor = findTask(anchor);
        return (
          !!neighbor &&
          !neighbor.parentId &&
          !neighbor.isDone &&
          neighbor.projectId === project.id
        );
      })
    )
      return { error: 'INVALID_INPUT' };
    return {
      action: TaskSharedActions.convertToMainTask({
        task,
        parentTagIds: parent.tagIds,
        afterTaskId,
        today: context.today,
        modified: Date.now(),
      }),
    };
  }
  if (command.action === 'make_task_subtask') {
    const { parentId, afterTaskId } = command.args;
    const parent = findTask(parentId);
    if (!parent) return { error: 'TASK_NOT_FOUND' };
    if (
      parent.projectId !== project.id ||
      !canWrite(parent) ||
      !canApplyConvertToSubTask(task, parent) ||
      context.getChildren(task)?.length !== 0
    ) {
      return { error: 'UNSUPPORTED_TASK' };
    }
    if (
      !hasAnchor(parent.subTaskIds, taskId, afterTaskId, (anchor) =>
        isChildOf(anchor, parentId),
      )
    ) {
      return { error: 'INVALID_INPUT' };
    }
    return {
      action: TaskSharedActions.convertToSubTask({
        taskId,
        targetParentId: parentId,
        afterTaskId,
      }),
    };
  }
  if (command.action === 'reparent_subtask') {
    const { parentId, afterTaskId } = command.args;
    if (!task.parentId || context.getChildren(task)?.length !== 0 || parentId === taskId)
      return { error: 'UNSUPPORTED_TASK' };
    const source = findTask(task.parentId);
    const target = findTask(parentId);
    if (!source || !target) return { error: 'TASK_NOT_FOUND' };
    if (
      source.parentId ||
      target.parentId ||
      !canWrite(source) ||
      !canWrite(target) ||
      source.projectId !== task.projectId ||
      target.projectId !== task.projectId ||
      !source.subTaskIds.includes(taskId)
    )
      return { error: 'UNSUPPORTED_TASK' };
    if (
      !hasAnchor(target.subTaskIds, taskId, afterTaskId, (anchor) =>
        isChildOf(anchor, parentId),
      )
    ) {
      return { error: 'INVALID_INPUT' };
    }
    if (parentId === source.id && isAtPosition(target.subTaskIds, taskId, afterTaskId))
      return {};
    return {
      action: moveSubTask({
        taskId,
        srcTaskId: source.id,
        targetTaskId: parentId,
        afterTaskId,
      }),
    };
  }

  if (task.parentId) return { error: 'UNSUPPORTED_TASK' };
  if (command.action === 'move_task_to_project') {
    const target = context.findProject(command.args.projectId);
    if (!target) return { error: 'PROJECT_NOT_FOUND' };
    if (target.id === project.id) return {};
    const children = context.getChildren(task);
    if (!children) return { error: 'UNSUPPORTED_TASK' };
    return {
      action: TaskSharedActions.moveToOtherProject({
        task: { ...task, subTasks: children },
        targetProjectId: target.id,
      }),
    };
  }

  // The project Done list uses ranks rather than the open list's task IDs.
  if (task.isDone) {
    return command.action === 'move_task_in_project' && command.args.list === 'active'
      ? prepareCompletedPlacement(context, command.args.afterTaskId)
      : { error: 'UNSUPPORTED_TASK' };
  }
  const { afterTaskId } = command.args;
  const isTopLevelAnchor = (anchor: string): boolean => {
    const candidate = findTask(anchor);
    return (
      !!candidate &&
      candidate.projectId === project.id &&
      !candidate.parentId &&
      !candidate.isDone
    );
  };
  const sections = context.sections;
  const sourceSections = sections.filter((section) => section.taskIds.includes(taskId));
  if (sourceSections.length > 1) return { error: 'UNSUPPORTED_TASK' };
  const source = sourceSections[0];

  if (command.action === 'move_task_to_section') {
    const { sectionId } = command.args;
    if (!project.taskIds.includes(taskId)) return { error: 'UNSUPPORTED_TASK' };
    const target = sections.find((section) => section.id === sectionId);
    if (sectionId !== null && !target) return { error: 'INVALID_INPUT' };
    // The existing cross-section action declares two entities and can stop
    // sync on a concurrent order change. Only use its single-section forms.
    if (source && target && source.id !== target.id) return { error: 'UNSUPPORTED_TASK' };
    const candidates = target
      ? target.taskIds
      : project.taskIds.filter(
          (id) => !sections.some((section) => section.taskIds.includes(id)),
        );
    if (!hasAnchor(candidates, taskId, afterTaskId, isTopLevelAnchor))
      return { error: 'INVALID_INPUT' };
    if (isAtPosition(candidates, taskId, afterTaskId)) return {};
    if (target)
      return {
        action: addTaskToSection({
          sectionId: target.id,
          taskId,
          afterTaskId,
          sourceSectionId: source?.id ?? null,
        }),
      };
    if (source)
      return {
        action: removeTaskFromSection({
          sectionId: source.id,
          taskId,
          workContextId: project.id,
          workContextType: WorkContextType.PROJECT,
          workContextAfterTaskId: afterTaskId,
        }),
      };
    return {
      action: moveTaskInTodayList({
        taskId,
        afterTaskId,
        workContextId: project.id,
        workContextType: WorkContextType.PROJECT,
        src: 'UNDONE',
        target: 'UNDONE',
      }),
    };
  }

  if (source) return { error: 'UNSUPPORTED_TASK' };
  const inBacklog = project.backlogTaskIds.includes(taskId);
  if (!inBacklog && !project.taskIds.includes(taskId))
    return { error: 'UNSUPPORTED_TASK' };
  const toBacklog = command.args.list === 'backlog';
  if (toBacklog && !project.isEnableBacklog) return { error: 'UNSUPPORTED_TASK' };
  const candidates = toBacklog ? project.backlogTaskIds : project.taskIds;
  if (
    !hasAnchor(
      candidates,
      taskId,
      afterTaskId,
      (anchor) =>
        isTopLevelAnchor(anchor) &&
        !sections.some((section) => section.taskIds.includes(anchor)),
    )
  )
    return { error: 'INVALID_INPUT' };
  if (inBacklog === toBacklog && isAtPosition(candidates, taskId, afterTaskId)) return {};
  const props = { taskId, afterTaskId, workContextId: project.id };
  if (toBacklog)
    return {
      action: inBacklog
        ? moveProjectTaskInBacklogList(props)
        : moveProjectTaskToBacklogList(props),
    };
  return {
    action: inBacklog
      ? moveProjectTaskToRegularList({ ...props, src: 'BACKLOG', target: 'UNDONE' })
      : moveTaskInTodayList({
          ...props,
          workContextType: WorkContextType.PROJECT,
          src: 'UNDONE',
          target: 'UNDONE',
        }),
  };
};
