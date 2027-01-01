import { inject, Injectable, NgZone } from '@angular/core';
import { LOCAL_REST_API_TIMEOUT_MS } from '../../../../electron/shared-with-frontend/local-rest-api.model';
import {
  AssistantAuthorization,
  authorizeConnection,
  parseConnectionInput,
} from '../../../../electron/mcp/assistant-access-policy';
import {
  isAcceptedProtocolHeader,
  McpHttpReply,
  unsupportedVersionReply,
} from '../../../../electron/mcp/mcp-protocol';
import {
  handleAuthorizedMcpRequest,
  isSuccessfulReply,
} from '../../../../electron/mcp/mcp-request';
import {
  ForwardToRenderer,
  RendererTimeoutError,
} from '../../../../electron/mcp/mcp-tools';
import { environment } from '../../../environments/environment';
import { Log } from '../log';
import { tauriAssistantBridge, TauriAssistantRequest } from '../platform/tauri-desktop';
import { LocalRestApiHandlerService } from './local-rest-api-handler.service';

const withTimeout = async <T>(work: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new RendererTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Answers assistant (MCP) requests in the Tauri app. The Rust host checked the
 * key and the request; the protocol and tools are the ones Electron runs in its
 * main process.
 */
@Injectable({ providedIn: 'root' })
export class TauriAssistantBridgeService {
  private readonly _handler = inject(LocalRestApiHandlerService);
  private readonly _ngZone = inject(NgZone);

  async init(): Promise<void> {
    await tauriAssistantBridge.listen((request) => {
      void this._ngZone
        .run(() => this._answer(request))
        // Without details: they can carry request content.
        .catch(() => Log.err('Tauri: Could not answer an assistant request'));
    });
    await tauriAssistantBridge.ready();
  }

  private async _answer(request: TauriAssistantRequest): Promise<void> {
    const reply = await this._run(request);
    await tauriAssistantBridge.respond({
      requestId: request.requestId,
      status: reply.status,
      body: reply.body === undefined ? null : JSON.stringify(reply.body),
      isUse: isSuccessfulReply(reply),
    });
  }

  private async _run(request: TauriAssistantRequest): Promise<McpHttpReply> {
    if (!isAcceptedProtocolHeader(request.protocolVersion ?? undefined)) {
      return unsupportedVersionReply();
    }
    // The settings file could hold a grant this version does not know.
    const grant = parseConnectionInput(request.grant) ?? { scopes: [], projectIds: [] };
    const authorization = authorizeConnection(request.connectionId, grant);
    let current: AssistantAuthorization | undefined = authorization;
    const refresh = async (): Promise<void> => {
      const isAllowed = await tauriAssistantBridge
        .isAllowed(request.requestId)
        .catch(() => false);
      current = isAllowed ? authorization : undefined;
    };

    // The host owns the grant, so ask again right before a call reaches the
    // task data, and once more before its answer is handed out.
    const forward: ForwardToRenderer = async ({ timeoutMs, query, ...call }) => {
      await refresh();
      if (!current) {
        return {
          status: 403,
          body: { ok: false, error: { code: 'NOT_PERMITTED', message: '' } },
        };
      }
      const { status, body } = await withTimeout(
        this._handler.handleRequest({
          ...call,
          requestId: crypto.randomUUID(),
          query: query ?? {},
        }),
        timeoutMs ?? LOCAL_REST_API_TIMEOUT_MS,
      );
      await refresh();
      return { status, body };
    };

    return handleAuthorizedMcpRequest({
      rawBody: request.body,
      mcpMethod: request.mcpMethod ?? undefined,
      serverVersion: environment.version,
      authorization,
      getAuthorization: () => current,
      forward,
    });
  }
}
