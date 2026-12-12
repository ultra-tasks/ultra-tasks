import { AssistantProjectAccess } from '../../../../../electron/shared-with-frontend/assistant-access.model';
import { Task } from '../task.model';
import { assistantTaskRevisionBasis } from './assistant-task-fields';

const salt = crypto.randomUUID();

export const getAssistantTaskRevisionBasis = (
  task: Task,
  access: AssistantProjectAccess,
): string =>
  JSON.stringify([
    assistantTaskRevisionBasis(task, access.scopes.includes('tasks:read_notes')),
    task.priority,
    task.repeatCfgId,
    access.scopes.includes('tasks:organize') ? task.doneOrder : undefined,
    access.scopes.includes('tasks:time') ? task.timeSpentOnDay : undefined,
    access.scopes.includes('tasks:attachments') ? task.attachments : undefined,
  ]);

export const hashAssistantTaskBasis = async (basis: string): Promise<string> => {
  const bytes = new TextEncoder().encode(salt + basis);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
};

export const getAssistantTaskRevision = (
  task: Task,
  access: AssistantProjectAccess,
): Promise<string> => hashAssistantTaskBasis(getAssistantTaskRevisionBasis(task, access));
