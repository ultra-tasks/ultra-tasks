import {
  ASSISTANT_CAPTURE_TIMEOUT_MS,
  ASSISTANT_TASK_COMMAND_PATH,
} from '../shared-with-frontend/assistant-access.model';
import { DUE_DATE_PATTERN } from './capture-args';
import { McpToolResult } from './mcp-protocol';
import {
  MAX_NOTES_CHARS,
  MAX_TITLE_CHARS,
  TASK_REVISION_PATTERN,
  ForwardToRenderer,
  ToolSpec,
  fail,
  failFromRenderer,
  findUnknownArg,
  invalid,
  isRecord,
  ok,
  optionalId,
} from './mcp-tool-kit';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const taskFields = {
  title: { type: 'string', minLength: 1, maxLength: MAX_TITLE_CHARS },
  notes: { type: 'string', maxLength: MAX_NOTES_CHARS },
  tagIds: { type: 'array', items: { type: 'string' }, maxItems: 50, uniqueItems: true },
  timeEstimate: { type: 'integer', minimum: 0, description: 'Estimated milliseconds.' },
};
const day = { type: 'string', pattern: DUE_DATE_PATTERN };
const time = {
  type: 'integer',
  minimum: 1,
  maximum: 8.64e15,
  description: 'Unix timestamp in milliseconds.',
};
const editDates = {
  dueDay: { ...day, type: ['string', 'null'] },
  dueWithTime: { ...time, type: ['integer', 'null'] },
  deadlineDay: { ...day, type: ['string', 'null'] },
  deadlineWithTime: { ...time, type: ['integer', 'null'] },
};
const existingTaskArgs = {
  id: { type: 'string', description: 'Task id from get_task.' },
  expectedRevision: {
    type: 'string',
    pattern: TASK_REVISION_PATTERN.source,
    description: 'The exact revision last returned by get_task for this task.',
  },
};

// Web Crypto, because these tools also run in the Tauri renderer.
const sha256Hex = async (text: string): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
};

const sendCommand = async (
  forward: ForwardToRenderer,
  body: Record<string, unknown>,
): Promise<McpToolResult> => {
  let reply;
  try {
    reply = await forward({
      method: 'POST',
      path: ASSISTANT_TASK_COMMAND_PATH,
      source: 'mcp',
      timeoutMs: ASSISTANT_CAPTURE_TIMEOUT_MS,
      body,
    });
  } catch {
    return fail(
      'OUTCOME_UNKNOWN',
      'The change may have been saved. Check the task before retrying.',
    );
  }
  if (!reply.body.ok || !isRecord(reply.body.data)) {
    return failFromRenderer(reply);
  }
  const { id, status } = reply.body.data;
  if (
    typeof id !== 'string' ||
    (status !== 'created' && status !== 'updated' && status !== 'unchanged')
  ) {
    return fail(
      'OUTCOME_UNKNOWN',
      'The app did not confirm the outcome. Check before retrying.',
    );
  }
  return ok({ id, status });
};

const addTask: ToolSpec = {
  scope: 'tasks:create',
  isMutation: true,
  definition: {
    name: 'add_task',
    description:
      'Adds a personal task to an allowed project, or under an allowed top-level task. ' +
      'Defaults to Inbox when no project or parent is specified. A subtask inherits its project ' +
      'and cannot have its own tags. Use a new requestId for each task, and the same one only ' +
      'when retrying the same creation.',
    inputSchema: {
      type: 'object',
      properties: {
        ...taskFields,
        requestId: { type: 'string', pattern: REQUEST_ID_PATTERN.source },
        projectId: { type: 'string' },
        parentId: { type: 'string' },
        dueDay: day,
        dueWithTime: time,
        deadlineDay: day,
        deadlineWithTime: time,
      },
      required: ['title', 'requestId'],
      additionalProperties: false,
    },
  },
  run: async (args, _scopes, forward, _getScopes, connectionId) => {
    const unknownArg = findUnknownArg(
      args,
      Object.keys(addTask.definition.inputSchema.properties),
    );
    if (unknownArg) {
      return invalid(unknownArg);
    }
    const { requestId, ...fields } = args;
    if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
      return invalid(
        'requestId must be 8 to 100 ASCII letters, digits, underscores, or hyphens',
      );
    }
    if (!connectionId) {
      return fail('NOT_PERMITTED', 'A named connection is required.');
    }
    const id = `mcp_${await sha256Hex(`${connectionId}:${requestId}`)}`;
    return sendCommand(forward, { command: 'create', id, ...fields });
  },
};

const updateTask: ToolSpec = {
  scope: 'tasks:edit',
  isMutation: true,
  definition: {
    name: 'update_task',
    description:
      'Changes the specified fields of one personal task. Get its current revision first. ' +
      'Omit fields to leave them alone. Use null to clear a date or time. ' +
      'A day and a timestamp are alternative formats for a due date or deadline. ' +
      'Changing notes requires permission to read task notes.',
    inputSchema: {
      type: 'object',
      properties: {
        ...existingTaskArgs,
        changes: {
          type: 'object',
          properties: { ...taskFields, ...editDates },
          minProperties: 1,
          additionalProperties: false,
        },
      },
      required: ['id', 'expectedRevision', 'changes'],
      additionalProperties: false,
    },
  },
  run: async (args, _scopes, forward) => {
    const unknownArg = findUnknownArg(args, ['id', 'expectedRevision', 'changes']);
    if (unknownArg) {
      return invalid(unknownArg);
    }
    const error = validateExistingTaskArgs(args);
    if (error) {
      return error;
    }
    const { id, expectedRevision, changes } = args;
    if (!isRecord(changes) || Object.keys(changes).length === 0) {
      return invalid('changes must be a non-empty object of task fields');
    }
    const unknownChange = findUnknownArg(changes, [
      ...Object.keys(taskFields),
      ...Object.keys(editDates),
    ]);
    if (unknownChange) {
      return invalid(unknownChange);
    }
    return sendCommand(forward, { command: 'update', id, expectedRevision, changes });
  },
};

const validateExistingTaskArgs = (
  args: Record<string, unknown>,
): McpToolResult | undefined => {
  if (typeof optionalId(args, 'id') !== 'string') {
    return invalid('id must be a task id');
  }
  if (
    typeof args.expectedRevision !== 'string' ||
    !TASK_REVISION_PATTERN.test(args.expectedRevision)
  ) {
    return invalid('expectedRevision must be the revision returned by get_task');
  }
  return undefined;
};

const setTaskCompleted: ToolSpec = {
  scope: 'tasks:complete',
  isMutation: true,
  definition: {
    name: 'set_task_completed',
    description:
      'Sets the completion status of one personal task. Use isDone true to complete it ' +
      'or false to reopen it. Get its current revision first.',
    inputSchema: {
      type: 'object',
      properties: { ...existingTaskArgs, isDone: { type: 'boolean' } },
      required: ['id', 'expectedRevision', 'isDone'],
      additionalProperties: false,
    },
  },
  run: async (args, _scopes, forward) => {
    const unknownArg = findUnknownArg(args, ['id', 'expectedRevision', 'isDone']);
    if (unknownArg) {
      return invalid(unknownArg);
    }
    const error = validateExistingTaskArgs(args);
    if (error) {
      return error;
    }
    const { id, expectedRevision, isDone } = args;
    if (typeof isDone !== 'boolean') {
      return invalid('isDone must be a boolean');
    }
    return sendCommand(forward, {
      command: 'set_completed',
      id,
      expectedRevision,
      isDone,
    });
  },
};

export const TASK_WRITE_TOOLS = [addTask, updateTask, setTaskCompleted];
