import { AccountClient } from '@sp/sync-providers/ultra-tasks';
import { tauriDesktop } from '../../core/platform/tauri-desktop';
import { T } from '../../t.const';
import { signInWithPasskey } from './native-passkey-sign-in';

describe('Tauri passkey sign-in', () => {
  const server = 'https://account.example.test';
  const flow = {
    url: `${server}/account/mfa?ticket=test-ticket`,
    ticket: 'test-ticket',
    deviceSecret: 'test-device-proof',
  };
  let account: jasmine.SpyObj<AccountClient>;
  let openExternal: jasmine.Spy<typeof tauriDesktop.openExternal>;
  let openPopup: jasmine.Spy<typeof window.open>;
  let finishLogin: jasmine.Spy<() => Promise<void>>;

  beforeEach(() => {
    account = jasmine.createSpyObj<AccountClient>('account', [
      'startBrowserMfa',
      'pollBrowserMfa',
    ]);
    account.capabilities = {
      protocol: 2,
      serverId: 'test-server',
      features: { browserMfa: true },
    };
    account.startBrowserMfa.and.resolveTo(flow);
    account.pollBrowserMfa.and.resolveTo(true);
    openExternal = spyOn(tauriDesktop, 'openExternal').and.resolveTo();
    openPopup = spyOn(window, 'open').and.returnValue(null);
    finishLogin = jasmine.createSpy('finishLogin').and.resolveTo();
  });

  it('waits for the native browser to open before polling for approval', async () => {
    let finishOpening!: () => void;
    const opened = new Promise<void>((resolve) => {
      finishOpening = resolve;
    });
    const opening = new Promise<void>((resolve) => {
      openExternal.and.callFake(() => {
        resolve();
        return opened;
      });
    });

    const pending = signInWithPasskey(account, server, () => account, finishLogin, true);
    await opening;
    expect(openExternal).toHaveBeenCalledOnceWith(flow.url);
    expect(account.pollBrowserMfa).not.toHaveBeenCalled();
    expect(openPopup).not.toHaveBeenCalled();

    finishOpening();
    await pending;
    expect(account.pollBrowserMfa).toHaveBeenCalledOnceWith(flow);
    expect(finishLogin).toHaveBeenCalledTimes(1);
  });

  it('leaves the two-factor step available when the native browser cannot open', async () => {
    openExternal.and.rejectWith('Could not open the external link');

    await expectAsync(
      signInWithPasskey(account, server, () => account, finishLogin, true),
    ).toBeRejectedWithError(T.NATIVE_SYNC.ERROR_PASSKEY);
    expect(openPopup).not.toHaveBeenCalled();
    expect(account.pollBrowserMfa).not.toHaveBeenCalled();
    expect(finishLogin).not.toHaveBeenCalled();
  });

  it('refuses to open a passkey URL from another server', async () => {
    account.startBrowserMfa.and.resolveTo({ ...flow, url: 'https://wrong.example.test' });

    await expectAsync(
      signInWithPasskey(account, server, () => account, finishLogin, true),
    ).toBeRejectedWithError(T.NATIVE_SYNC.ERROR_PASSKEY);
    expect(openExternal).not.toHaveBeenCalled();
    expect(openPopup).not.toHaveBeenCalled();
  });

  it('does not open the browser after the attempt is abandoned', async () => {
    await expectAsync(
      signInWithPasskey(account, server, () => undefined, finishLogin, true),
    ).toBeRejectedWithError(T.NATIVE_SYNC.ERROR_PASSKEY);
    expect(openExternal).not.toHaveBeenCalled();
    expect(account.pollBrowserMfa).not.toHaveBeenCalled();
  });

  it('does not finish an attempt abandoned while approval is polled', async () => {
    let current: AccountClient | undefined = account;
    account.pollBrowserMfa.and.callFake(async () => {
      current = undefined;
      return true;
    });

    await expectAsync(
      signInWithPasskey(account, server, () => current, finishLogin, true),
    ).toBeRejectedWithError(T.NATIVE_SYNC.ERROR_PASSKEY);
    expect(finishLogin).not.toHaveBeenCalled();
  });
});
