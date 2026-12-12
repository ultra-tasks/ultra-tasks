import { Task } from '../task.model';
import { parseDueDay } from '../agent-capture/capture-schedule';

export interface AssistantTaskFields {
  title?: string;
  notes?: string;
  tagIds?: string[];
  dueDay?: string | null;
  dueWithTime?: number | null;
  deadlineDay?: string | null;
  deadlineWithTime?: number | null;
  timeEstimate?: number;
}

const isTimestamp = (value: unknown): boolean =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= 8.64e15;

export const areAssistantTaskFieldsValid = (fields: AssistantTaskFields): boolean => {
  const {
    title,
    notes,
    dueDay,
    dueWithTime,
    deadlineDay,
    deadlineWithTime,
    timeEstimate,
  } = fields;
  return (
    (title === undefined || (title.trim().length > 0 && title.length <= 500)) &&
    (notes === undefined || notes.length <= 8192) &&
    (fields.tagIds === undefined || fields.tagIds.length <= 50) &&
    (timeEstimate === undefined ||
      (Number.isSafeInteger(timeEstimate) && timeEstimate >= 0)) &&
    (dueDay == null || !!parseDueDay(dueDay)) &&
    (dueWithTime == null || isTimestamp(dueWithTime)) &&
    (deadlineDay == null || !!parseDueDay(deadlineDay)) &&
    (deadlineWithTime == null || isTimestamp(deadlineWithTime)) &&
    !(dueDay && dueWithTime) &&
    !(deadlineDay && deadlineWithTime)
  );
};

export const getAssistantTaskChanges = (fields: AssistantTaskFields): Partial<Task> => {
  const {
    title,
    notes,
    tagIds,
    timeEstimate,
    dueDay,
    dueWithTime,
    deadlineDay,
    deadlineWithTime,
  } = fields;
  return {
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(notes === undefined ? {} : { notes }),
    ...(tagIds === undefined ? {} : { tagIds: [...new Set(tagIds)] }),
    ...(timeEstimate === undefined ? {} : { timeEstimate }),
    ...(dueDay === undefined && dueWithTime === undefined
      ? {}
      : {
          dueDay: dueWithTime ? null : (dueDay ?? null),
          dueWithTime: dueWithTime ?? null,
          hasPlannedTime: !!dueWithTime,
        }),
    ...(deadlineDay === undefined && deadlineWithTime === undefined
      ? {}
      : {
          deadlineDay: deadlineWithTime ? null : (deadlineDay ?? null),
          deadlineWithTime: deadlineWithTime ?? null,
        }),
  };
};

// Task.modified is optional and several app commands (e.g. setDeadline) do
// not update it. The revision covers the actual fields we can overwrite and
// the effects of scheduling or completing a task.
export const assistantTaskRevisionBasis = (task: Task, includeNotes: boolean): string =>
  JSON.stringify([
    task.id,
    task.projectId,
    task.parentId,
    task.title,
    includeNotes ? task.notes : undefined,
    task.tagIds,
    task.timeEstimate,
    task.dueDay,
    task.dueWithTime,
    task.hasPlannedTime,
    task.remindAt,
    task.deadlineDay,
    task.deadlineWithTime,
    task.deadlineRemindAt,
    task.isDone,
    task.doneOn,
    task.wontDoOn,
  ]);
