import { AssistantAuthorization } from './assistant-access-policy';
import {
  handleMcpMessage,
  INVALID_REQUEST,
  McpHttpReply,
  parseErrorReply,
} from './mcp-protocol';
import { ForwardToRenderer, isToolGranted, listGrantedTools, runTool } from './mcp-tools';

/**
 * Runs one authenticated MCP request. Shared by Electron's HTTP handler and the
 * Tauri renderer, so it uses neither Electron nor Node APIs.
 */

export interface AuthorizedMcpRequest {
  rawBody: string;
  /** The `Mcp-Method` header. */
  mcpMethod?: string;
  serverVersion: string;
  /** The grant when the request was accepted. */
  authorization: AssistantAuthorization;
  /** The grant the same key has now, or undefined once it lost access. */
  getAuthorization: () => AssistantAuthorization | undefined;
  forward: ForwardToRenderer;
}

export const isSuccessfulReply = (reply: McpHttpReply): boolean =>
  reply.status === 200 && !!reply.body && 'result' in reply.body;

export const handleAuthorizedMcpRequest = async ({
  rawBody,
  mcpMethod,
  serverVersion,
  authorization,
  getAuthorization,
  forward: forwardToRenderer,
}: AuthorizedMcpRequest): Promise<McpHttpReply> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return parseErrorReply();
  }

  // A named request uses the same permissions from dispatch through response.
  // Drop its result if the key was rotated or its grant changed mid-flight.
  const getCurrentAuthorization = (): AssistantAuthorization | undefined => {
    const current = getAuthorization();
    if (
      authorization.projectAccess &&
      (current?.projectAccess?.scopes !== authorization.projectAccess.scopes ||
        current.projectAccess.projectIds !== authorization.projectAccess.projectIds)
    ) {
      return undefined;
    }
    return current;
  };
  const getScopes = (): AssistantAuthorization['scopes'] =>
    getCurrentAuthorization()?.scopes ?? [];
  const forward: ForwardToRenderer = (request) => {
    const current = getCurrentAuthorization();
    if (!current) {
      return Promise.resolve({
        status: 403,
        body: { ok: false, error: { code: 'NOT_PERMITTED', message: '' } },
      });
    }
    if (!current.projectAccess) {
      return forwardToRenderer(request);
    }
    const needsScopedRoute = request.method === 'GET' && request.path !== '/status';
    return forwardToRenderer({
      ...request,
      path: needsScopedRoute ? `/assistant${request.path}` : request.path,
      source: 'mcp',
      assistantAccess: current.projectAccess,
    });
  };

  try {
    return await handleMcpMessage(
      parsed,
      { mcpMethod },
      {
        serverVersion,
        listTools: () => listGrantedTools(getScopes()),
        hasTool: (name) => isToolGranted(name, getScopes()),
        callTool: (name, args) =>
          runTool(name, args, getScopes, forward, authorization.connectionId),
      },
    );
  } catch {
    // Never the exception text: it can carry request content.
    return {
      status: 500,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: { code: INVALID_REQUEST, message: 'Internal error' },
      },
    };
  }
};
