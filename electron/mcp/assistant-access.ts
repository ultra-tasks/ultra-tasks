import { app, ipcMain } from 'electron';
import { warn } from 'electron-log/main';
import { createHash, randomBytes } from 'crypto';
import { join } from 'path';
import { timingSafeEqualLenient } from '../crypto-utils';
import { IPC } from '../shared-with-frontend/ipc-events.const';
import { SimpleStoreKey } from '../shared-with-frontend/simple-store.const';
import {
  ASSISTANT_ACCESS_SCOPES,
  ASSISTANT_ACCESS_CLIENTS,
  LEGACY_ASSISTANT_ACCESS_SCOPES,
  AssistantAccessConnection,
  AssistantAccessConnectionCredentialResult,
  AssistantAccessConnectionInput,
  AssistantAccessCredentialResult,
  AssistantAccessScope,
  AssistantAccessState,
  AssistantProjectAccess,
} from '../shared-with-frontend/assistant-access.model';
import { loadSimpleStoreAll, saveSimpleStore } from '../simple-store';
import { readSecretFile, writeSecretFile } from '../secure-file';

/**
 * Device-local settings and credential for assistant (MCP) access.
 *
 * The switch and legacy scopes live in the simple store. Named connections
 * keep each grant and its SHA-256 verifier together in a private file. Keys
 * are shown once and never stored; none of this is in synced config.
 */

const VERIFIER_LABEL = 'assistant access verifier';
const VERIFIER_PATTERN = /^[a-f0-9]{64}$/;
const CREDENTIAL_PREFIX = 'sp_mcp_';
const CONNECTION_CREDENTIAL_PREFIX = 'sp_mcp_connection_';
const CONNECTION_CREDENTIAL_PATTERN =
  /^sp_mcp_connection_([0-9a-f]{24})_[A-Za-z0-9_-]{43}$/;
const CONNECTION_ID_PATTERN = /^[0-9a-f]{24}$/;
const ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;
const CONNECTIONS_LABEL = 'assistant access connections';

interface StoredConnection extends AssistantAccessConnectionInput {
  id: string;
  verifier: string;
}

export interface AssistantAuthorization {
  scopes: readonly AssistantAccessScope[];
  connectionId?: string;
  projectAccess?: AssistantProjectAccess;
}

interface PersistedSettings {
  isEnabled: boolean;
  scopes: AssistantAccessScope[];
}

let isEnabled = false;
let scopes: AssistantAccessScope[] = [];
let verifier: Buffer | undefined = undefined;
let connections = new Map<string, StoredConnection>();
const lastUsed = new Map<string, number>();
let isInitialized = false;
// Resolves once the persisted settings are in memory; every change waits for it
// so a write at startup cannot replace stored scopes with the defaults.
let loaded: Promise<void> = Promise.resolve();
let onListenerNeedChanged: () => Promise<void> = async () => undefined;
let getListenerStatus: () => Pick<
  AssistantAccessState,
  'isListening' | 'error'
> = () => ({
  isListening: false,
});

const getVerifierFilePath = (): string =>
  join(app.getPath('userData'), 'assistant-access-verifier');

const getConnectionsFilePath = (): string =>
  join(app.getPath('userData'), 'assistant-access-connections');

const hashCredential = (credential: string): Buffer =>
  createHash('sha256').update(credential, 'utf8').digest();

/**
 * Keeps only known scopes, in canonical order. Task notes and revision-based
 * writes depend on read access.
 */
const normalizeScopes = (
  input: unknown,
  allowedScopes: readonly AssistantAccessScope[],
): AssistantAccessScope[] => {
  if (!Array.isArray(input)) {
    return [];
  }
  const requested = allowedScopes.filter((scope) => input.includes(scope));
  return requested.includes('tasks:read')
    ? requested
    : requested.filter(
        (scope) =>
          scope !== 'tasks:read_notes' &&
          scope !== 'tasks:edit' &&
          scope !== 'tasks:complete',
      );
};

const toPersisted = (): PersistedSettings => ({ isEnabled, scopes: [...scopes] });

const persist = async (next: PersistedSettings): Promise<void> => {
  await saveSimpleStore(SimpleStoreKey.ASSISTANT_ACCESS, next);
};

export const isAssistantAccessEnabled = (): boolean => isEnabled;

/** The connection id selects a verifier. Only the full key authenticates. */
export const authenticateAssistantCredential = (
  candidate: string | undefined,
): AssistantAuthorization | undefined => {
  if (!isEnabled || !candidate) {
    return undefined;
  }
  const connectionId = CONNECTION_CREDENTIAL_PATTERN.exec(candidate)?.[1];
  if (connectionId) {
    const connection = connections.get(connectionId);
    if (
      !connection ||
      !timingSafeEqualLenient(
        hashCredential(candidate),
        Buffer.from(connection.verifier, 'hex'),
      )
    ) {
      return undefined;
    }
    const projectAccess: AssistantProjectAccess = {
      scopes: connection.scopes,
      projectIds: connection.projectIds,
    };
    // An Inbox-only permission is useful only when the connection can use Inbox.
    const effectiveScopes =
      connection.projectIds === null || connection.projectIds.includes('INBOX_PROJECT')
        ? connection.scopes
        : connection.scopes.filter((scope) => scope !== 'tasks:capture');
    return { scopes: effectiveScopes, connectionId, projectAccess };
  }
  return verifier && timingSafeEqualLenient(hashCredential(candidate), verifier)
    ? { scopes }
    : undefined;
};

export const recordAssistantRequest = (connectionId: string): void => {
  lastUsed.set(connectionId, Date.now());
};

const toConnection = ({
  id,
  name,
  client,
  scopes: connectionScopes,
  projectIds,
}: StoredConnection): AssistantAccessConnection => {
  const lastUsedAt = lastUsed.get(id);
  return {
    id,
    name,
    ...(client ? { client } : {}),
    scopes: [...connectionScopes],
    projectIds: projectIds === null ? null : [...projectIds],
    ...(lastUsedAt !== undefined ? { lastUsedAt } : {}),
  };
};

export const getAssistantAccessState = (): AssistantAccessState => ({
  isEnabled,
  scopes: [...scopes],
  hasCredential: !!verifier,
  connections: [...connections.values()].map(toConnection),
  ...getListenerStatus(),
});

// Changes run one at a time: each persists a snapshot built from the state the
// previous change left, so two overlapping changes cannot write a stale switch
// or scope list that comes back at the next launch.
let changeQueue: Promise<unknown> = Promise.resolve();
const enqueue = <T>(change: () => Promise<T>): Promise<T> => {
  const run = changeQueue.then(() => loaded).then(change);
  changeQueue = run.catch(() => undefined);
  return run;
};

const setEnabled = (next: boolean): Promise<AssistantAccessState> =>
  enqueue(async () => {
    // Persist first: the switch must not report "off" and come back on at the
    // next launch.
    await persist({ ...toPersisted(), isEnabled: next });
    isEnabled = next;
    await onListenerNeedChanged();
    return getAssistantAccessState();
  });

const setScopes = (input: unknown): Promise<AssistantAccessState> =>
  enqueue(async () => {
    const next = normalizeScopes(input, LEGACY_ASSISTANT_ACCESS_SCOPES);
    await persist({ ...toPersisted(), scopes: next });
    // Tools read the scopes when they run and again before answering, so a
    // narrowed grant also applies to calls already in flight.
    scopes = next;
    return getAssistantAccessState();
  });

const rotateCredential = (): Promise<AssistantAccessCredentialResult> =>
  enqueue(async () => {
    const credential = CREDENTIAL_PREFIX + randomBytes(32).toString('base64url');
    const nextVerifier = hashCredential(credential);
    // Durable before live, so a failed write can never bring the old credential
    // back on the next launch.
    writeSecretFile(getVerifierFilePath(), nextVerifier.toString('hex'), VERIFIER_LABEL);
    verifier = nextVerifier;
    return { credential, state: getAssistantAccessState() };
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isProjectSelection = (value: unknown): value is string[] | null =>
  value === null ||
  (Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && ENTITY_ID_PATTERN.test(id)));

const parseConnectionInput = (
  input: unknown,
): AssistantAccessConnectionInput | undefined => {
  if (!isRecord(input)) {
    return undefined;
  }
  const { name, client, scopes: connectionScopes, projectIds } = input;
  const clientId = ASSISTANT_ACCESS_CLIENTS.find((value) => value === client);
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    (client !== undefined && clientId === undefined) ||
    !Array.isArray(connectionScopes) ||
    connectionScopes.some((scope) => !ASSISTANT_ACCESS_SCOPES.includes(scope)) ||
    !isProjectSelection(projectIds)
  ) {
    return undefined;
  }
  return {
    name: name.trim(),
    ...(clientId ? { client: clientId } : {}),
    scopes: normalizeScopes(connectionScopes, ASSISTANT_ACCESS_SCOPES),
    projectIds: projectIds === null ? null : [...new Set<string>(projectIds)],
  };
};

const validatedConnectionInput = (input: unknown): AssistantAccessConnectionInput => {
  const parsed = parseConnectionInput(input);
  if (!parsed) {
    throw new Error('Invalid assistant connection');
  }
  return parsed;
};

const findConnection = (id: unknown): StoredConnection => {
  const connection = typeof id === 'string' ? connections.get(id) : undefined;
  if (!connection) {
    throw new Error('Assistant connection not found');
  }
  return connection;
};

const saveConnections = (next: Map<string, StoredConnection>): void => {
  // One atomic file keeps a key verifier and its permissions in sync if a save fails.
  writeSecretFile(
    getConnectionsFilePath(),
    JSON.stringify([...next.values()]),
    CONNECTIONS_LABEL,
  );
  connections = next;
};

const saveConnection = (connection: StoredConnection): void => {
  const next = new Map(connections);
  next.set(connection.id, connection);
  saveConnections(next);
};

const issueConnectionCredential = (
  id: string,
  input: AssistantAccessConnectionInput,
): AssistantAccessConnectionCredentialResult => {
  const credential = `${CONNECTION_CREDENTIAL_PREFIX}${id}_${randomBytes(32).toString('base64url')}`;
  saveConnection({ ...input, id, verifier: hashCredential(credential).toString('hex') });
  lastUsed.delete(id);
  return { credential, connectionId: id, state: getAssistantAccessState() };
};

const loadConnections = (): void => {
  const stored = readSecretFile(
    getConnectionsFilePath(),
    /^\[[\s\S]*\]$/,
    CONNECTIONS_LABEL,
  );
  if (!stored) {
    return;
  }
  try {
    const records: unknown = JSON.parse(stored);
    if (!Array.isArray(records)) {
      return;
    }
    for (const record of records) {
      if (!isRecord(record)) {
        continue;
      }
      const { id, verifier: connectionVerifier } = record;
      const input = parseConnectionInput(record);
      if (
        input &&
        typeof id === 'string' &&
        CONNECTION_ID_PATTERN.test(id) &&
        typeof connectionVerifier === 'string' &&
        VERIFIER_PATTERN.test(connectionVerifier)
      ) {
        connections.set(id, { ...input, id, verifier: connectionVerifier });
      }
    }
  } catch {
    warn('[assistant-access] Ignoring malformed connection settings');
  }
};

const loadPersisted = async (): Promise<void> => {
  let stored: unknown;
  try {
    stored = (await loadSimpleStoreAll())[SimpleStoreKey.ASSISTANT_ACCESS];
  } catch (error) {
    warn('[assistant-access] Could not read settings — staying off', error);
    return;
  }
  if (typeof stored !== 'object' || stored === null) {
    return;
  }
  const record = stored as Record<string, unknown>;
  scopes = normalizeScopes(record.scopes, LEGACY_ASSISTANT_ACCESS_SCOPES);
  isEnabled = record.isEnabled === true;
  void onListenerNeedChanged();
};

export interface AssistantAccessHooks {
  /**
   * Called whenever the listener may need to start or stop; resolves once a
   * resulting listen() has bound or failed.
   */
  onListenerNeedChanged: () => Promise<void>;
  getListenerStatus: () => Pick<AssistantAccessState, 'isListening' | 'error'>;
}

export const initAssistantAccess = (hooks: AssistantAccessHooks): void => {
  if (isInitialized) {
    return;
  }
  isInitialized = true;
  onListenerNeedChanged = hooks.onListenerNeedChanged;
  getListenerStatus = hooks.getListenerStatus;

  // Nothing is read before userData is final: this runs from
  // initIpcInterfaces(), before start-app.ts applies --user-data-dir, and
  // reading earlier would pick up another profile's grant and key. Until then
  // access stays off and every key is rejected.
  loaded = app.whenReady().then(() => {
    const stored = readSecretFile(
      getVerifierFilePath(),
      VERIFIER_PATTERN,
      VERIFIER_LABEL,
    );
    verifier = stored ? Buffer.from(stored, 'hex') : undefined;
    loadConnections();
    return loadPersisted();
  });

  ipcMain.handle(IPC.ASSISTANT_ACCESS_GET_STATE, async () => {
    await loaded;
    return getAssistantAccessState();
  });
  ipcMain.handle(IPC.ASSISTANT_ACCESS_SET_ENABLED, (_ev, next: unknown) => {
    if (typeof next !== 'boolean') {
      throw new Error('Invalid enabled value');
    }
    return setEnabled(next);
  });
  ipcMain.handle(IPC.ASSISTANT_ACCESS_SET_SCOPES, (_ev, next: unknown) =>
    setScopes(next),
  );
  ipcMain.handle(IPC.ASSISTANT_ACCESS_ROTATE_CREDENTIAL, () => rotateCredential());
  ipcMain.handle(IPC.ASSISTANT_ACCESS_CREATE_CONNECTION, (_ev, input: unknown) =>
    enqueue(async () =>
      issueConnectionCredential(
        randomBytes(12).toString('hex'),
        validatedConnectionInput(input),
      ),
    ),
  );
  ipcMain.handle(
    IPC.ASSISTANT_ACCESS_UPDATE_CONNECTION,
    (_ev, id: unknown, input: unknown) =>
      enqueue(async () => {
        const connection = findConnection(id);
        saveConnection({
          ...validatedConnectionInput(input),
          id: connection.id,
          verifier: connection.verifier,
        });
        return getAssistantAccessState();
      }),
  );
  ipcMain.handle(IPC.ASSISTANT_ACCESS_ROTATE_CONNECTION, (_ev, id: unknown) =>
    enqueue(async () => {
      const connection = findConnection(id);
      return issueConnectionCredential(connection.id, connection);
    }),
  );
  ipcMain.handle(IPC.ASSISTANT_ACCESS_REVOKE_CONNECTION, (_ev, id: unknown) =>
    enqueue(async () => {
      const connection = findConnection(id);
      const next = new Map(connections);
      next.delete(connection.id);
      saveConnections(next);
      lastUsed.delete(connection.id);
      return getAssistantAccessState();
    }),
  );
};
