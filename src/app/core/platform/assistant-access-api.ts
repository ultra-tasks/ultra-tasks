import type {
  AssistantAccessConnection,
  AssistantAccessState,
} from '../../../../electron/shared-with-frontend/assistant-access.model';
import type { ElectronAPI } from '../../../../electron/electronAPI.d';
import { validatedConnectionInput } from '../../../../electron/mcp/assistant-access-policy';
import { getTauriApi, IS_TAURI } from './tauri-desktop';

/** The device-local assistant (MCP) access settings of the desktop host. */
export type AssistantAccessApi = Pick<
  ElectronAPI,
  | 'getAssistantAccessState'
  | 'setAssistantAccessEnabled'
  | 'setAssistantAccessScopes'
  | 'rotateAssistantAccessCredential'
  | 'createAssistantAccessConnection'
  | 'updateAssistantAccessConnection'
  | 'rotateAssistantAccessConnectionCredential'
  | 'revokeAssistantAccessConnection'
>;

interface TauriAccessState {
  isEnabled: boolean;
  isListening: boolean;
  error?: AssistantAccessState['error'];
  connections: AssistantAccessConnection[];
}

interface TauriIssuedKey {
  credential: string;
  connectionId: string;
  state: TauriAccessState;
}

// Tauri never had the single shared key that predates named connections.
const withoutLegacyKey = (state: TauriAccessState): AssistantAccessState => ({
  ...state,
  scopes: [],
  hasCredential: false,
});

const withState = <T extends TauriIssuedKey>(
  issued: T,
): T & { state: AssistantAccessState } => ({
  ...issued,
  state: withoutLegacyKey(issued.state),
});

const rejectLegacyKey = (): Promise<never> =>
  Promise.reject(new Error('The shared assistant key is not available'));

const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  getTauriApi().core.invoke<T>(`assistant_access_${command}`, args);

export const tauriAssistantAccess: AssistantAccessApi = {
  getAssistantAccessState: async () => withoutLegacyKey(await invoke('state')),
  setAssistantAccessEnabled: async (isEnabled) =>
    withoutLegacyKey(await invoke('set_enabled', { isEnabled })),
  setAssistantAccessScopes: rejectLegacyKey,
  rotateAssistantAccessCredential: rejectLegacyKey,
  createAssistantAccessConnection: async (input) =>
    withState(await invoke('create', { grant: validatedConnectionInput(input) })),
  updateAssistantAccessConnection: async (id, input) =>
    withoutLegacyKey(
      await invoke('update', { id, grant: validatedConnectionInput(input) }),
    ),
  rotateAssistantAccessConnectionCredential: async (id) =>
    withState(await invoke('rotate', { id })),
  revokeAssistantAccessConnection: async (id) =>
    withoutLegacyKey(await invoke('revoke', { id })),
};

export const getAssistantAccessApi = (): AssistantAccessApi | undefined =>
  IS_TAURI ? tauriAssistantAccess : window.ea;
