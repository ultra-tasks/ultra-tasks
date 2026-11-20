import {
  ASSISTANT_TASK_TOOLS,
  AssistantAdvancedTaskRequest,
  AssistantTaskTool,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';

export const isAssistantRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isAssistantId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);

export const isAssistantRevision = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export const hasOnlyAssistantKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean => Object.keys(value).every((key) => keys.includes(key));

export const parseAssistantAdvancedInput = (
  raw: unknown,
): AssistantAdvancedTaskRequest | undefined => {
  if (
    !isAssistantRecord(raw) ||
    !hasOnlyAssistantKeys(raw, ['action', 'id', 'expectedRevision', 'args'])
  )
    return undefined;
  const { action, id, expectedRevision, args } = raw;
  if (
    typeof action !== 'string' ||
    !Object.hasOwn(ASSISTANT_TASK_TOOLS, action) ||
    !isAssistantRecord(args) ||
    (id !== undefined && !isAssistantId(id)) ||
    (expectedRevision !== undefined && !isAssistantRevision(expectedRevision))
  )
    return undefined;
  return { action: action as AssistantTaskTool, id, expectedRevision, args };
};
