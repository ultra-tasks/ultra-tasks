import { EncryptedSyncStorage, randomKey } from '@sp/sync-providers/ultra-tasks';
import { NativeSyncStorageRetry } from './native-sync-storage-retry';

describe('NativeSyncStorageRetry', () => {
  const context = { serverId: 'fixture-server', accountId: 'fixture-account' };
  const transient = (): DOMException =>
    new DOMException('Failed to read large IndexedDB value', 'UnknownError');

  it('reads the same encrypted pending outbox after a transient failure, without writing or clearing', async () => {
    const storage = new NativeSyncStorageRetry(
      randomKey(),
      context,
      'retry-' + randomKey(),
    );
    const state = {
      v: 2,
      scopes: { personal: { uncertain: { mutationId: 'synthetic-pending' } } },
      pins: {},
      migrations: {},
    } as unknown as NonNullable<Awaited<ReturnType<EncryptedSyncStorage['load']>>>;
    await storage.save(state);
    const original = EncryptedSyncStorage.prototype.load;
    let attempt = 0;
    const load = spyOn(EncryptedSyncStorage.prototype, 'load').and.callFake(function (
      this: EncryptedSyncStorage,
    ) {
      return ++attempt === 1 ? Promise.reject(transient()) : original.call(this);
    });
    const save = spyOn(EncryptedSyncStorage.prototype, 'save').and.callThrough();
    const clear = spyOn(EncryptedSyncStorage.prototype, 'clear').and.callThrough();
    try {
      expect(await storage.load()).toEqual(state);
      expect(load).toHaveBeenCalledTimes(2);
      expect(save).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
    } finally {
      await storage.clear();
    }
  });

  it('never allows a missing row to clear a previously unreadable outbox', async () => {
    const load = spyOn(EncryptedSyncStorage.prototype, 'load').and.returnValues(
      Promise.reject(transient()),
      Promise.resolve(null),
      Promise.resolve(null),
      Promise.resolve(null),
    );
    const storage = new NativeSyncStorageRetry(randomKey(), context);
    await expectAsync(storage.load()).toBeRejectedWith(
      jasmine.objectContaining({
        name: 'UnknownError',
        message: 'Failed to read large IndexedDB value',
      }),
    );
    expect(load).toHaveBeenCalledTimes(4);
    // The production retry budget includes 2.1s of actual backoff.
  }, 6000);

  it('does not retry an authentic encrypted row under the wrong key', async () => {
    const db = 'retry-auth-' + randomKey();
    const storage = new NativeSyncStorageRetry(randomKey(), context, db);
    await storage.save({
      v: 2,
      scopes: {},
      pins: {},
      migrations: {},
    } as unknown as NonNullable<Awaited<ReturnType<EncryptedSyncStorage['load']>>>);
    const load = spyOn(EncryptedSyncStorage.prototype, 'load').and.callThrough();
    try {
      await expectAsync(
        new NativeSyncStorageRetry(randomKey(), context, db).load(),
      ).toBeRejected();
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      await storage.clear();
    }
  });

  it('does not retry an irrecoverable missing file or a clean absence', async () => {
    const load = spyOn(EncryptedSyncStorage.prototype, 'load').and.rejectWith(
      new DOMException('Data lost due to missing file', 'NotReadableError'),
    );
    const storage = new NativeSyncStorageRetry(randomKey(), context);
    await expectAsync(storage.load()).toBeRejectedWith(
      jasmine.objectContaining({
        name: 'NotReadableError',
        message: 'Data lost due to missing file',
      }),
    );
    expect(load).toHaveBeenCalledTimes(1);
    load.calls.reset();
    load.and.resolveTo(null);
    expect(await storage.load()).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
