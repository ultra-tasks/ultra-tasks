import {
  ASSISTANT_ADVANCED_TASK_PATH,
  ASSISTANT_BATCH_TASK_PATH,
  ASSISTANT_CAPTURE_TIMEOUT_MS,
  ASSISTANT_EXTRA_TASK_PATH,
  ASSISTANT_TASK_TOOLS,
  AssistantAdvancedTaskRequest,
  AssistantTaskTool,
} from '../shared-with-frontend/assistant-access.model';
import { DUE_DATE_PATTERN } from './capture-args';
import {
  byteLength,
  fail,
  failFromRenderer,
  findUnknownArg,
  invalid,
  isRecord,
  MAX_NOTES_CHARS,
  MAX_RESPONSE_BYTES,
  MAX_TITLE_CHARS,
  ok,
  optionalId,
  TASK_REVISION_PATTERN,
  ToolSpec,
  UNTRUSTED_NOTE,
} from './mcp-tool-kit';

const id = { type: 'string' };
const idOrNull = { type: ['string', 'null'] };
const revision = { type: 'string', pattern: TASK_REVISION_PATTERN.source };
const reminderTime = { type: ['integer', 'null'], minimum: 1, maximum: 8.64e15 };
const link = { type: 'string', maxLength: 2048, description: 'An HTTP or HTTPS URL.' };
const title = { type: 'string', maxLength: 500 };
const page = {
  projectId: id,
  cursor: id,
  query: { type: 'string', maxLength: 200 },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
};

const schedule = {
  type: ['object', 'null'],
  additionalProperties: false,
  properties: {
    quickSetting: {
      type: 'string',
      enum: [
        'DAILY',
        'MONDAY_TO_FRIDAY',
        'WEEKLY_CURRENT_WEEKDAY',
        'MONTHLY_CURRENT_DATE',
        'MONTHLY_FIRST_DAY',
        'MONTHLY_LAST_DAY',
        'MONTHLY_NTH_WEEKDAY',
        'YEARLY_CURRENT_DATE',
        'CUSTOM',
      ],
    },
    startDate: { type: 'string', pattern: DUE_DATE_PATTERN },
    repeatCycle: { type: 'string', enum: ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] },
    repeatEvery: { type: 'integer', minimum: 1, maximum: 1000 },
    monday: { type: 'boolean' },
    tuesday: { type: 'boolean' },
    wednesday: { type: 'boolean' },
    thursday: { type: 'boolean' },
    friday: { type: 'boolean' },
    saturday: { type: 'boolean' },
    sunday: { type: 'boolean' },
    isPaused: { type: 'boolean' },
    skipOverdue: { type: 'boolean' },
    startTime: { type: ['string', 'null'], pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
    repeatUntilDay: { type: ['string', 'null'], pattern: DUE_DATE_PATTERN },
    repeatFromCompletionDate: { type: 'boolean' },
    waitForCompletion: { type: 'boolean' },
  },
};

const recurrenceTemplate = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1, maxLength: MAX_TITLE_CHARS },
    notes: { type: 'string', maxLength: MAX_NOTES_CHARS },
    defaultEstimate: {
      type: 'integer',
      minimum: 0,
      description: 'Estimated milliseconds.',
    },
    priority: { type: ['integer', 'null'], enum: [1, 2, 3, null] },
  },
};

interface AdvancedToolOptions {
  action: AssistantTaskTool;
  description: string;
  path?: string;
  task?: 'read' | 'write';
  isMutation?: boolean;
  fields?: Record<string, unknown>;
  required?: string[];
}

const tool = ({
  action,
  description,
  path = ASSISTANT_ADVANCED_TASK_PATH,
  task,
  isMutation = task === 'write',
  fields = {},
  required = [],
}: AdvancedToolOptions): ToolSpec => {
  const properties = {
    ...(task && { id }),
    ...(task === 'write' && { expectedRevision: revision }),
    ...fields,
  };
  const requiredKeys = [
    ...(task ? ['id'] : []),
    ...(task === 'write' ? ['expectedRevision'] : []),
    ...required,
  ];
  return {
    scope: ASSISTANT_TASK_TOOLS[action],
    isMutation,
    definition: {
      name: action,
      description: isMutation ? description : `${description} ${UNTRUSTED_NOTE}`,
      annotations: {
        readOnlyHint: !isMutation,
        ...(isMutation && {
          destructiveHint:
            action === 'delete_tasks' || action === 'remove_task_attachment',
        }),
      },
      inputSchema: {
        type: 'object',
        properties,
        required: requiredKeys,
        additionalProperties: false,
      },
    },
    run: async (input, scopes, forward, _getScopes, connectionId) => {
      if (!connectionId || !scopes.includes('tasks:read'))
        return fail(
          'NOT_PERMITTED',
          'A named connection with task read access is required.',
        );
      const unknown = findUnknownArg(input, Object.keys(properties));
      if (unknown) return invalid(unknown);
      const missing = requiredKeys.find((key) => !Object.hasOwn(input, key));
      if (missing) return invalid(`${missing} is required`);
      const { id: taskId, expectedRevision, ...args } = input;
      if (
        (task && typeof optionalId(input, 'id') !== 'string') ||
        (task === 'write' &&
          (typeof expectedRevision !== 'string' ||
            !TASK_REVISION_PATTERN.test(expectedRevision)))
      ) {
        return invalid(
          'Use the task id and exact revision returned by the corresponding read tool.',
        );
      }
      if (
        action === 'list_task_sections' &&
        typeof optionalId(input, 'projectId') !== 'string'
      )
        return invalid('projectId must be a project id');
      const body: AssistantAdvancedTaskRequest = {
        action,
        args,
        ...(typeof taskId === 'string' && { id: taskId }),
        ...(typeof expectedRevision === 'string' && { expectedRevision }),
      };
      try {
        const reply = await forward(
          action === 'list_task_sections'
            ? {
                method: 'GET',
                path: '/sections',
                query: { projectId: String(args.projectId) },
              }
            : {
                method: 'POST',
                path,
                body,
                timeoutMs: isMutation ? ASSISTANT_CAPTURE_TIMEOUT_MS : undefined,
              },
        );
        if (!reply.body.ok) return failFromRenderer(reply);
        const data =
          action === 'list_task_sections'
            ? { sections: reply.body.data }
            : reply.body.data;
        return isRecord(data) && byteLength(data) <= MAX_RESPONSE_BYTES
          ? ok(data)
          : fail(
              'RESPONSE_TOO_LARGE',
              'The result exceeds the response limit. Use a narrower query if available.',
            );
      } catch {
        return isMutation
          ? fail(
              'OUTCOME_UNKNOWN',
              'The app did not confirm the result. Check the task before retrying.',
            )
          : fail('APP_UNAVAILABLE', 'The app did not answer the request.');
      }
    },
  };
};

const extra = (options: AdvancedToolOptions): ToolSpec =>
  tool({ ...options, path: ASSISTANT_EXTRA_TASK_PATH });

export const ADVANCED_TASK_TOOLS: ToolSpec[] = [
  tool({
    action: 'mark_task_wont_do',
    task: 'write',
    description: 'Finish a task as Won’t do instead of completing it.',
  }),
  tool({
    action: 'set_task_priority',
    task: 'write',
    description: 'Set task priority to 1 (low), 2 (medium), 3 (high), or null to clear.',
    fields: { priority: { type: ['integer', 'null'], minimum: 1, maximum: 3 } },
    required: ['priority'],
  }),
  tool({
    action: 'set_task_reminder',
    task: 'write',
    description:
      'Set the scheduled task reminder to a Unix timestamp in milliseconds, or null to clear it.',
    fields: { remindAt: reminderTime },
    required: ['remindAt'],
  }),
  tool({
    action: 'set_task_deadline_reminder',
    task: 'write',
    description:
      'Set the deadline reminder to a Unix timestamp in milliseconds, or null to clear it.',
    fields: { remindAt: reminderTime },
    required: ['remindAt'],
  }),
  tool({
    action: 'list_task_sections',
    description: 'List sections in an allowed project.',
    fields: { projectId: id },
    required: ['projectId'],
  }),
  tool({
    action: 'move_task_to_project',
    task: 'write',
    description:
      'Move a personal top-level task and its subtasks to another allowed project.',
    fields: { projectId: id },
    required: ['projectId'],
  }),
  tool({
    action: 'move_task_to_section',
    task: 'write',
    description:
      'Move or reorder a task in a project section. Use null for no section or to place it first.',
    fields: { sectionId: idOrNull, afterTaskId: idOrNull },
    required: ['sectionId', 'afterTaskId'],
  }),
  tool({
    action: 'move_task_in_project',
    task: 'write',
    description:
      'Place an open task in its project task list or backlog. Use active to reorder a completed task among completed tasks. Pass a task in the destination list as afterTaskId, or null to place it first.',
    fields: {
      list: { type: 'string', enum: ['active', 'backlog'] },
      afterTaskId: idOrNull,
    },
    required: ['list', 'afterTaskId'],
  }),
  tool({
    action: 'reparent_subtask',
    task: 'write',
    description:
      'Move or reorder a subtask under a top-level task in the same allowed project. Use null to place it first.',
    fields: { parentId: id, afterTaskId: idOrNull },
    required: ['parentId', 'afterTaskId'],
  }),
  tool({
    action: 'promote_subtask',
    task: 'write',
    description: 'Convert a subtask to a top-level task in the same project.',
    fields: { afterTaskId: idOrNull },
    required: ['afterTaskId'],
  }),
  tool({
    action: 'make_task_subtask',
    task: 'write',
    description:
      'Convert a top-level leaf task into a subtask under an eligible task in the same project.',
    fields: { parentId: id, afterTaskId: idOrNull },
    required: ['parentId', 'afterTaskId'],
  }),
  tool({
    action: 'set_task_time',
    task: 'write',
    description:
      'Set the exact time logged for one task and local calendar day, in milliseconds. Zero clears the day.',
    fields: {
      date: { type: 'string', pattern: DUE_DATE_PATTERN },
      duration: { type: 'integer', minimum: 0, maximum: 86400000 },
    },
    required: ['date', 'duration'],
  }),
  tool({
    action: 'set_task_timer',
    task: 'write',
    description:
      'Start or stop tracking time for this authorized task. This cannot switch away from another running task.',
    fields: { running: { type: 'boolean' } },
    required: ['running'],
  }),
  extra({
    action: 'get_task_recurrence',
    task: 'read',
    description:
      'Read this task’s recurrence schedule, template for future occurrences, and current recurrence revision.',
  }),
  extra({
    action: 'set_task_recurrence',
    task: 'write',
    description:
      'Use the revision from get_task_recurrence. Pass either schedule to create or edit a series (null stops it), or template to change title, notes, estimate, or priority for future occurrences of an existing series. Template title, estimate, and notes require Edit tasks, notes also require note access, and priority requires Organize tasks.',
    fields: { schedule, template: recurrenceTemplate },
  }),
  extra({
    action: 'list_task_attachments',
    task: 'read',
    description:
      'List task attachments and their ids. Only web links include a destination.',
  }),
  extra({
    action: 'add_task_link',
    task: 'write',
    description: 'Add a web link to a task. An identical existing link is reused.',
    fields: { url: link, title },
    required: ['url'],
  }),
  extra({
    action: 'update_task_attachment',
    task: 'write',
    description: 'Rename a task attachment or change its web URL if it is a link.',
    fields: { attachmentId: id, title, url: link },
    required: ['attachmentId'],
  }),
  extra({
    action: 'remove_task_attachment',
    task: 'write',
    description: 'Remove an attachment from the task by its attachment id.',
    fields: { attachmentId: id },
    required: ['attachmentId'],
  }),
  extra({
    action: 'list_archived_tasks',
    description: 'List top-level archived tasks with revisions for restoration.',
    fields: page,
  }),
  extra({
    action: 'archive_task',
    task: 'write',
    description: 'Archive an active top-level task and its subtasks. This is reversible.',
  }),
  extra({
    action: 'restore_archived_task',
    task: 'write',
    description:
      'Restore an archived task and its subtasks. Use the revision returned by list_archived_tasks.',
  }),
  extra({
    action: 'list_deleted_tasks',
    description:
      'List recoverable tasks in Recently deleted with revisions for restoration.',
    fields: page,
  }),
  extra({
    action: 'delete_tasks',
    isMutation: true,
    description:
      'Move up to twenty authorized tasks and their subtasks to Recently deleted. The desktop user must approve the exact request.',
    fields: {
      tasks: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: { id, expectedRevision: revision },
          required: ['id', 'expectedRevision'],
        },
      },
    },
    required: ['tasks'],
  }),
  extra({
    action: 'restore_deleted_task',
    task: 'write',
    description:
      'Restore a task from Recently deleted. Use the revision returned by list_deleted_tasks.',
  }),
  tool({
    action: 'bulk_edit_tasks',
    path: ASSISTANT_BATCH_TASK_PATH,
    isMutation: true,
    description:
      'Set priority, estimate, or completion for up to twenty personal tasks. The desktop user must approve the exact changes.',
    fields: {
      tasks: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: { id, expectedRevision: revision },
          required: ['id', 'expectedRevision'],
        },
      },
      changes: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: {
          priority: { type: ['integer', 'null'], minimum: 1, maximum: 3 },
          timeEstimate: { type: 'integer', minimum: 0 },
          isDone: { type: 'boolean' },
        },
      },
    },
    required: ['tasks', 'changes'],
  }),
];
