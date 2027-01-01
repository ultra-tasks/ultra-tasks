import { AssistantAccessConnectionInput } from '../../../../electron/shared-with-frontend/assistant-access.model';
import { getAssistantAccessApi, tauriAssistantAccess } from './assistant-access-api';

describe('assistant access API', () => {
  const invalid = { name: ' ', scopes: [], projectIds: null };
  const shownError = 'Invalid assistant connection';

  it('uses the Electron bridge outside Tauri', () => {
    const original = window.ea;
    const ea = {} as typeof window.ea;
    window.ea = ea;
    expect(getAssistantAccessApi()).toBe(ea);
    window.ea = original;
  });

  it('never sends an invalid connection to the Tauri host', async () => {
    const input = invalid as AssistantAccessConnectionInput;
    await expectAsync(
      tauriAssistantAccess.createAssistantAccessConnection(input),
    ).toBeRejectedWithError(shownError);
    await expectAsync(
      tauriAssistantAccess.updateAssistantAccessConnection('id', input),
    ).toBeRejectedWithError(shownError);
  });
});
