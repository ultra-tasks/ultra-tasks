import { TestBed } from '@angular/core/testing';
import { LocalRestApiResponsePayload } from '../../../../electron/shared-with-frontend/local-rest-api.model';
import { tauriAssistantBridge, TauriAssistantRequest } from '../platform/tauri-desktop';
import { LocalRestApiHandlerService } from './local-rest-api-handler.service';
import { TauriAssistantBridgeService } from './tauri-assistant-bridge.service';

describe('TauriAssistantBridgeService', () => {
  let send: (request: TauriAssistantRequest) => void;
  let handler: jasmine.SpyObj<LocalRestApiHandlerService>;
  let isAllowed: jasmine.Spy;
  let replied: Promise<Parameters<typeof tauriAssistantBridge.respond>[0]>;

  const request = (
    method: string,
    params?: unknown,
    overrides: Partial<TauriAssistantRequest> = {},
  ): TauriAssistantRequest => ({
    requestId: 7,
    connectionId: 'a'.repeat(24),
    grant: { name: 'Codex', scopes: ['tasks:read'], projectIds: ['project-1'] },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    mcpMethod: null,
    protocolVersion: null,
    ...overrides,
  });

  const listTasks = (overrides?: Partial<TauriAssistantRequest>): TauriAssistantRequest =>
    request('tools/call', { name: 'list_tasks', arguments: {} }, overrides);

  const answer = async (
    sent: TauriAssistantRequest,
  ): Promise<{ status: number; isUse: boolean; text: string }> => {
    send(sent);
    const { requestId, status, isUse, body } = await replied;
    expect(requestId).toBe(7);
    return { status, isUse, text: body ?? '' };
  };

  beforeEach(async () => {
    handler = jasmine.createSpyObj<LocalRestApiHandlerService>('handler', [
      'handleRequest',
    ]);
    handler.handleRequest.and.resolveTo({
      requestId: 'x',
      status: 200,
      body: { ok: true, data: [{ id: 'task-1', title: 'Visible task' }] },
    });
    spyOn(tauriAssistantBridge, 'listen').and.callFake(async (callback) => {
      send = callback;
      return () => undefined;
    });
    spyOn(tauriAssistantBridge, 'ready').and.resolveTo();
    isAllowed = spyOn(tauriAssistantBridge, 'isAllowed').and.resolveTo(true);
    replied = new Promise((resolve) => {
      spyOn(tauriAssistantBridge, 'respond').and.callFake(async (reply) =>
        resolve(reply),
      );
    });
    TestBed.configureTestingModule({
      providers: [{ provide: LocalRestApiHandlerService, useValue: handler }],
    });
    await TestBed.inject(TauriAssistantBridgeService).init();
  });

  it('accepts requests only once it listens', () => {
    expect(tauriAssistantBridge.listen).toHaveBeenCalledBefore(
      tauriAssistantBridge.ready as jasmine.Spy,
    );
  });

  it('runs a granted tool with the grant of the connection', async () => {
    const reply = await answer(listTasks());

    expect(reply.status).toBe(200);
    expect(reply.isUse).toBeTrue();
    expect(reply.text).toContain('Visible task');
    const payload = handler.handleRequest.calls.mostRecent().args[0];
    expect(payload.path).toBe('/assistant/tasks');
    expect(payload.source).toBe('mcp');
    expect(payload.assistantAccess).toEqual({
      scopes: ['tasks:read'],
      projectIds: ['project-1'],
    });
  });

  it('does not touch the tasks once the grant changed', async () => {
    isAllowed.and.resolveTo(false);

    const reply = await answer(listTasks());

    expect(handler.handleRequest).not.toHaveBeenCalled();
    expect(reply.text).toContain('NOT_PERMITTED');
  });

  it('withholds data when the grant changed while it was read', async () => {
    isAllowed.and.returnValues(Promise.resolve(true), Promise.resolve(false));

    const reply = await answer(listTasks());

    expect(reply.text).toContain('NOT_PERMITTED');
    expect(reply.text).not.toContain('Visible task');
  });

  it('treats a host that cannot confirm the grant as a refusal', async () => {
    isAllowed.and.rejectWith(new Error('unavailable'));

    await answer(listTasks());

    expect(handler.handleRequest).not.toHaveBeenCalled();
  });

  it('grants nothing for stored settings it does not understand', async () => {
    const grant = { name: 'Codex', scopes: ['tasks:everything'], projectIds: null };

    const reply = await answer(listTasks({ grant }));

    expect(handler.handleRequest).not.toHaveBeenCalled();
    expect(reply.text).toContain('Unknown tool');
  });

  it('refuses an unsupported protocol version', async () => {
    const reply = await answer(request('ping', {}, { protocolVersion: '2026-07-28' }));

    expect(reply.status).toBe(400);
    expect(reply.isUse).toBeFalse();
  });

  it('reports a request that outlasts its time limit', async () => {
    jasmine.clock().install();
    try {
      let started!: () => void;
      const isStarted = new Promise<void>((resolve) => (started = resolve));
      handler.handleRequest.and.callFake(() => {
        started();
        return new Promise<LocalRestApiResponsePayload>(() => undefined);
      });
      send(listTasks());
      await isStarted;
      jasmine.clock().tick(15_000);

      expect((await replied).body).toContain('APP_UNAVAILABLE');
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
