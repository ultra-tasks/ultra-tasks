import type { AssistantAccessClient } from '../../../../electron/shared-with-frontend/assistant-access.model';
import { T } from '../../t.const';

const labels = T.GCF.MISC.ASSISTANT_ACCESS;
const KEY_PLACEHOLDER = '<ACCESS_KEY>';

// The keys are the fixed IDs persisted with the connection.
/* eslint-disable @typescript-eslint/naming-convention */
export const ASSISTANT_CLIENT_LABELS: Record<AssistantAccessClient, string> = {
  codex: 'Codex',
  'claude-code': 'Claude Code',
  'claude-desktop': 'Claude Desktop',
  'gemini-cli': 'Gemini CLI',
  vscode: 'VS Code Copilot',
  cursor: 'Cursor',
  lmstudio: labels.CLIENT_LM_STUDIO,
  'ollama-codex': labels.CLIENT_OLLAMA,
  other: labels.CLIENT_OTHER,
};
/* eslint-enable @typescript-eslint/naming-convention */

export interface AssistantClientSetup {
  instructions: string;
  snippet?: string;
  documentation?: string;
}

export const getAssistantClientSetup = (
  client: AssistantAccessClient,
  url: string,
  connectionId: string,
): AssistantClientSetup => {
  const serverName = `ultra-tasks-${connectionId.slice(0, 8)}`;
  const authorization = `Bearer ${KEY_PLACEHOLDER}`;
  const headers = { Authorization: authorization };
  const json = (entry: object): string =>
    JSON.stringify({ mcpServers: { [serverName]: entry } }, null, 2);

  switch (client) {
    case 'codex':
    case 'ollama-codex':
      return {
        instructions: client === 'codex' ? labels.SETUP_CODEX : labels.SETUP_OLLAMA,
        snippet: `[mcp_servers.${serverName}]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }`,
      };
    case 'claude-code':
      return {
        instructions: labels.SETUP_CLAUDE_CODE,
        snippet: `claude mcp add --scope user --transport http ${serverName} ${url} --header "Authorization: ${authorization}"`,
      };
    case 'claude-desktop':
      return {
        instructions: labels.SETUP_CLAUDE_DESKTOP,
        documentation: 'https://github.com/ultra-tasks/ultra-tasks/tree/main/tools/mcpb',
      };
    case 'gemini-cli':
      return {
        instructions: labels.SETUP_GEMINI,
        snippet: json({ httpUrl: url, headers }),
      };
    case 'vscode':
      return {
        instructions: labels.SETUP_VSCODE,
        snippet: json({ type: 'http', url, headers, tools: ['*'] }),
      };
    case 'cursor':
      return { instructions: labels.SETUP_CURSOR, snippet: json({ url, headers }) };
    case 'lmstudio':
      return { instructions: labels.SETUP_LM_STUDIO, snippet: json({ url, headers }) };
    case 'other':
      return { instructions: labels.SETUP_OTHER, snippet: url };
  }
};
