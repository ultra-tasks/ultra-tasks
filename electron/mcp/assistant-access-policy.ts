import {
  ASSISTANT_ACCESS_CLIENTS,
  ASSISTANT_ACCESS_SCOPES,
  AssistantAccessConnectionInput,
  AssistantAccessScope,
  AssistantProjectAccess,
} from '../shared-with-frontend/assistant-access.model';

/**
 * What a grant may contain and what it allows. Free of Electron and Node, so
 * the Electron main process and the Tauri renderer apply the same rules.
 */

const ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

export interface AssistantAuthorization {
  scopes: readonly AssistantAccessScope[];
  connectionId?: string;
  projectAccess?: AssistantProjectAccess;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Keeps only known scopes, in canonical order. Task notes and revision-based
 * writes depend on read access.
 */
export const normalizeScopes = (
  input: unknown,
  allowedScopes: readonly AssistantAccessScope[],
): AssistantAccessScope[] => {
  if (!Array.isArray(input)) {
    return [];
  }
  const requested = allowedScopes.filter((scope) => input.includes(scope));
  return requested.includes('tasks:read')
    ? requested
    : requested.filter((scope) => scope === 'tasks:capture' || scope === 'tasks:create');
};

const isProjectSelection = (value: unknown): value is string[] | null =>
  value === null ||
  (Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && ENTITY_ID_PATTERN.test(id)));

export const parseConnectionInput = (
  input: unknown,
): AssistantAccessConnectionInput | undefined => {
  if (!isRecord(input)) {
    return undefined;
  }
  const { name, client, scopes, projectIds } = input;
  const clientId = ASSISTANT_ACCESS_CLIENTS.find((value) => value === client);
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    (client !== undefined && clientId === undefined) ||
    !Array.isArray(scopes) ||
    scopes.some((scope) => !ASSISTANT_ACCESS_SCOPES.includes(scope)) ||
    !isProjectSelection(projectIds)
  ) {
    return undefined;
  }
  return {
    name: name.trim(),
    ...(clientId ? { client: clientId } : {}),
    scopes: normalizeScopes(scopes, ASSISTANT_ACCESS_SCOPES),
    projectIds: projectIds === null ? null : [...new Set<string>(projectIds)],
  };
};

export const validatedConnectionInput = (
  input: unknown,
): AssistantAccessConnectionInput => {
  const parsed = parseConnectionInput(input);
  if (!parsed) {
    throw new Error('Invalid assistant connection');
  }
  return parsed;
};

/** The arrays are passed through: a changed grant is recognised by identity. */
export const authorizeConnection = (
  connectionId: string,
  { scopes, projectIds }: AssistantProjectAccess,
): AssistantAuthorization => ({
  // An Inbox-only permission is useful only when the connection can use Inbox.
  scopes:
    projectIds === null || projectIds.includes('INBOX_PROJECT')
      ? scopes
      : scopes.filter((scope) => scope !== 'tasks:capture'),
  connectionId,
  projectAccess: { scopes, projectIds },
});
