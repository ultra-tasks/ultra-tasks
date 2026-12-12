/**
 * Assistant access: an opt-in MCP endpoint at /mcp on the local REST API
 * listener. Everything here is device-local and owned by the Electron main
 * process; none of it is part of the synced config.
 */

export const ASSISTANT_ACCESS_PATH = '/mcp';

export const LEGACY_ASSISTANT_ACCESS_SCOPES = [
  'tasks:read',
  'tasks:read_notes',
  'tasks:capture',
] as const;

export const ASSISTANT_ACCESS_SCOPES = [
  ...LEGACY_ASSISTANT_ACCESS_SCOPES,
  'tasks:create',
  'tasks:edit',
  'tasks:complete',
  'tasks:organize',
  'tasks:time',
  'tasks:recurrence',
  'tasks:attachments',
  'tasks:lifecycle',
  'tasks:delete',
] as const;

export type AssistantAccessScope = (typeof ASSISTANT_ACCESS_SCOPES)[number];

export const ASSISTANT_REVISION_SCOPES: readonly AssistantAccessScope[] = [
  'tasks:edit',
  'tasks:complete',
  'tasks:organize',
  'tasks:time',
  'tasks:recurrence',
  'tasks:attachments',
  'tasks:lifecycle',
  'tasks:delete',
];

export const ASSISTANT_ACCESS_CLIENTS = [
  'codex',
  'claude-code',
  'claude-desktop',
  'gemini-cli',
  'vscode',
  'cursor',
  'lmstudio',
  'ollama-codex',
  'other',
] as const;
export type AssistantAccessClient = (typeof ASSISTANT_ACCESS_CLIENTS)[number];

export interface AssistantProjectAccess {
  scopes: AssistantAccessScope[];
  /** `null` grants all projects. With a list, a task must belong to a listed project. */
  projectIds: string[] | null;
}

export interface AssistantAccessConnectionInput extends AssistantProjectAccess {
  name: string;
  client?: AssistantAccessClient;
}

export interface AssistantAccessConnection extends AssistantAccessConnectionInput {
  id: string;
  /** Last valid request since Ultra Tasks started. */
  lastUsedAt?: number;
}

export interface AssistantAccessState {
  isEnabled: boolean;
  scopes: AssistantAccessScope[];
  hasCredential: boolean;
  connections: AssistantAccessConnection[];
  /** Whether the shared loopback listener is up. */
  isListening: boolean;
  error?: 'PORT_IN_USE' | 'PERMISSION_DENIED' | 'UNKNOWN';
}

export interface AssistantAccessCredentialResult {
  /** Shown once; only a verifier is kept on disk. */
  credential: string;
  state: AssistantAccessState;
}

export interface AssistantAccessConnectionCredentialResult extends AssistantAccessCredentialResult {
  connectionId: string;
}

/**
 * Internal renderer route for capture. Main only forwards it for MCP calls and
 * marks them `source: 'mcp'`; the renderer rejects it from any other source, so
 * it is not reachable through the REST API.
 */
export const ASSISTANT_CAPTURE_PATH = '/assistant/capture';
export const ASSISTANT_TASK_COMMAND_PATH = '/assistant/task-command';
export const ASSISTANT_ADVANCED_TASK_PATH = '/assistant/task-advanced';
export const ASSISTANT_EXTRA_TASK_PATH = '/assistant/task-extra';
export const ASSISTANT_BATCH_TASK_PATH = '/assistant/task-batch';

export const ASSISTANT_TASK_TOOLS = {
  set_task_priority: 'tasks:organize',
  set_task_reminder: 'tasks:organize',
  set_task_deadline_reminder: 'tasks:organize',
  list_task_sections: 'tasks:organize',
  move_task_to_project: 'tasks:organize',
  move_task_to_section: 'tasks:organize',
  move_task_in_project: 'tasks:organize',
  reparent_subtask: 'tasks:organize',
  promote_subtask: 'tasks:organize',
  make_task_subtask: 'tasks:organize',
  mark_task_wont_do: 'tasks:complete',
  set_task_time: 'tasks:time',
  set_task_timer: 'tasks:time',
  get_task_recurrence: 'tasks:recurrence',
  set_task_recurrence: 'tasks:recurrence',
  list_task_attachments: 'tasks:attachments',
  add_task_link: 'tasks:attachments',
  update_task_attachment: 'tasks:attachments',
  remove_task_attachment: 'tasks:attachments',
  list_archived_tasks: 'tasks:lifecycle',
  archive_task: 'tasks:lifecycle',
  restore_archived_task: 'tasks:lifecycle',
  list_deleted_tasks: 'tasks:delete',
  delete_tasks: 'tasks:delete',
  bulk_edit_tasks: 'tasks:organize',
  restore_deleted_task: 'tasks:delete',
} as const satisfies Record<string, AssistantAccessScope>;

export type AssistantTaskTool = keyof typeof ASSISTANT_TASK_TOOLS;

export interface AssistantAdvancedTaskRequest {
  action: AssistantTaskTool;
  id?: string;
  expectedRevision?: string;
  args: Record<string, unknown>;
}

// A capture waits for the op to reach IndexedDB, which can take longer than the
// REST API's 15s budget when many writes are queued.
export const ASSISTANT_CAPTURE_TIMEOUT_MS = 45000;

export type AssistantCaptureResult =
  | { status: 'created'; id: string }
  | { status: 'APP_BUSY' | 'PERSIST_DEGRADED' | 'OUTCOME_UNKNOWN'; id?: string };

interface AssistantTaskFields {
  title: string;
  notes?: string;
  tagIds?: string[];
  timeEstimate?: number;
}

interface AssistantTaskDates {
  dueDay: string;
  dueWithTime: number;
  deadlineDay: string;
  deadlineWithTime: number;
}

export type AssistantTaskCommand =
  | ({
      command: 'create';
      id: string;
      projectId?: string;
      parentId?: string;
    } & AssistantTaskFields &
      Partial<AssistantTaskDates>)
  | {
      command: 'update';
      id: string;
      expectedRevision: string;
      changes: Partial<AssistantTaskFields> & {
        [K in keyof AssistantTaskDates]?: AssistantTaskDates[K] | null;
      };
    }
  | { command: 'set_completed'; id: string; expectedRevision: string; isDone: boolean };
