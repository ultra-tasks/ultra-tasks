import { Injectable, Injector, inject } from '@angular/core';
import {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../../../../electron/shared-with-frontend/local-rest-api.model';
import {
  ASSISTANT_CAPTURE_PATH,
  ASSISTANT_BATCH_TASK_PATH,
  ASSISTANT_EXTRA_TASK_PATH,
} from '../../../../../electron/shared-with-frontend/assistant-access.model';
import { LocalRestApiFeatureRoutes } from '../../../core/electron/local-rest-api-feature-routes';
import {
  createErrorResponse,
  createSuccessResponse,
} from '../../../core/electron/local-rest-api-response';
import {
  AssistantCaptureService,
  parseAssistantCaptureInput,
} from './assistant-capture.service';
import { INBOX_PROJECT } from '../../project/project.const';

/** The assistant (MCP) capture route, provided as a LOCAL_REST_API_FEATURE_ROUTES entry. */
@Injectable({ providedIn: 'root' })
export class LocalRestApiAssistantCaptureRoutesService implements LocalRestApiFeatureRoutes {
  private readonly _assistantCaptureService = inject(AssistantCaptureService);
  private readonly _injector = inject(Injector);

  async handle(
    request: LocalRestApiRequestPayload,
  ): Promise<LocalRestApiResponsePayload | undefined> {
    // Only the main process can mark a request as coming from assistant (MCP)
    // access; over plain REST this route does not exist.
    if (request.source !== 'mcp' || !request.path.startsWith('/assistant/')) {
      return undefined;
    }
    if (request.path !== ASSISTANT_CAPTURE_PATH || request.method !== 'POST') {
      if (!request.assistantAccess) return undefined;
      if (request.path === ASSISTANT_BATCH_TASK_PATH && request.method === 'POST') {
        const { AssistantTaskBatchService } =
          await import('./assistant-task-batch.service');
        return this._injector.get(AssistantTaskBatchService).handle(request);
      }
      if (request.path === ASSISTANT_EXTRA_TASK_PATH && request.method === 'POST') {
        const { LocalRestApiAssistantTaskExtraRoutesService } =
          await import('./local-rest-api-assistant-task-extra-routes.service');
        return this._injector
          .get(LocalRestApiAssistantTaskExtraRoutesService)
          .handle(request);
      }
      const { LocalRestApiAssistantTaskRoutesService } =
        await import('./local-rest-api-assistant-task-routes.service');
      return this._injector.get(LocalRestApiAssistantTaskRoutesService).handle(request);
    }
    const access = request.assistantAccess;
    if (
      access &&
      (!access.scopes.includes('tasks:capture') ||
        (access.projectIds !== null && !access.projectIds.includes(INBOX_PROJECT.id)))
    ) {
      return createErrorResponse(
        request.requestId,
        403,
        'NOT_PERMITTED',
        'Inbox capture is not granted',
      );
    }

    const input = parseAssistantCaptureInput(request.body);
    if (!input) {
      return createErrorResponse(
        request.requestId,
        400,
        'INVALID_INPUT',
        'Invalid capture',
      );
    }
    return createSuccessResponse(
      request.requestId,
      200,
      await (access
        ? this._assistantCaptureService.capture(input, true)
        : this._assistantCaptureService.capture(input)),
    );
  }
}
