import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBVersionChangeEvent, forceCloseDatabase } from 'fake-indexeddb';
import {
  CachedLinkedPlugin,
  CachedPlugin,
  PluginCacheService,
} from './plugin-cache.service';

const MANUAL_ID = 'manual-plugin';
const LINKED_ID = 'author.linked-plugin';

const linkedPlugin: CachedLinkedPlugin = {
  id: LINKED_ID,
  manifest: JSON.stringify({ id: LINKED_ID, version: '1.0.0' }),
  code: 'linked code',
  uploadDate: 123,
  linkedEnabled: false,
  linkedRelease: {
    repositoryId: 1,
    ownerId: 2,
    owner: 'author',
    repository: 'linked-plugin',
    releaseId: 3,
    assetId: 4,
    tag: 'v1.0.0',
    sha256: 'a'.repeat(64),
  },
};

/** Read the database and object store that 0.4 enumerates at startup. */
const readLegacyCache = (): Promise<CachedPlugin[]> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open('SUPPluginCache', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('plugins');
      const read = transaction.objectStore('plugins').getAll();
      transaction.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });

describe('PluginCacheService connection lifecycle', () => {
  let service: PluginCacheService;
  let connection: IDBDatabase;
  let open: jasmine.Spy;

  beforeEach(() => {
    const factory = new IDBFactory();
    open = spyOn(indexedDB, 'open').and.callFake((name, version) => {
      const request = factory.open(name, version);
      request.addEventListener('success', () => (connection = request.result));
      return request;
    });
    TestBed.configureTestingModule({ providers: [PluginCacheService] });
    service = TestBed.inject(PluginCacheService);
  });

  afterEach(() => connection?.close());

  it('reopens a browser-closed connection and preserves cached plugins', async () => {
    await service.storePlugin('plugin-1', '{}', 'code');
    expect((await service.getPlugin('plugin-1'))?.code).toBe('code');
    const closed = new Promise<void>((resolve) =>
      connection.addEventListener('close', () => resolve(), { once: true }),
    );
    // fake-indexeddb types this argument as a constructor instead of a connection.
    forceCloseDatabase(connection as unknown as Parameters<typeof forceCloseDatabase>[0]);
    await closed;

    expect((await service.getPlugin('plugin-1'))?.code).toBe('code');
    await service.storePlugin('plugin-2', '{}', 'new code');
    await service.removePlugin('plugin-1');
    expect(await service.getPlugin('plugin-1')).toBeNull();
    expect((await service.getPlugin('plugin-2'))?.code).toBe('new code');
    // Once for each manual-cache connection, once for the linked cache.
    expect(open).toHaveBeenCalledTimes(3);
  });

  it('closes on versionchange and reopens on the next access', async () => {
    await service.storePlugin('plugin-1', '{}', 'code');
    const oldConnection = connection;
    const close = spyOn(oldConnection, 'close').and.callThrough();
    oldConnection.dispatchEvent(new IDBVersionChangeEvent('versionchange'));

    expect((await service.getPlugin('plugin-1'))?.code).toBe('code');
    expect(close).toHaveBeenCalledTimes(1);
    expect(connection).not.toBe(oldConnection);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('reuses a healthy connection', async () => {
    await service.storePlugin('plugin-1', '{}', 'code');
    await service.getPlugin('plugin-1');
    expect(open).toHaveBeenCalledTimes(1);
  });

  for (const operation of ['read', 'write'] as const) {
    it(`retries a ${operation} before the closed connection emits its close event`, async () => {
      await service.storePlugin('plugin-1', '{}', 'code');
      connection.close();

      if (operation === 'write') {
        await service.storePlugin('plugin-2', '{}', 'new code');
        expect((await service.getPlugin('plugin-2'))?.code).toBe('new code');
      } else {
        expect((await service.getPlugin('plugin-1'))?.code).toBe('code');
      }
      expect(open).toHaveBeenCalledTimes(2);
    });
  }
});

describe('PluginCacheService', () => {
  let service: PluginCacheService;

  beforeEach(() => {
    service = TestBed.inject(PluginCacheService);
  });

  it('round-trips complete legacy ZIP data', async () => {
    await service.storePlugin(
      MANUAL_ID,
      '{"id":"manual-plugin"}',
      'manual code',
      '<main></main>',
      '<svg></svg>',
      { en: '{"title":"Plugin"}' },
      '{"type":"object"}',
    );

    await expectAsync(service.getPlugin(MANUAL_ID)).toBeResolvedTo({
      id: MANUAL_ID,
      manifest: '{"id":"manual-plugin"}',
      code: 'manual code',
      indexHtml: '<main></main>',
      icon: '<svg></svg>',
      translations: { en: '{"title":"Plugin"}' },
      configSchema: '{"type":"object"}',
      uploadDate: jasmine.any(Number),
    });
    await expectAsync(service.getPlugin('missing-plugin')).toBeResolvedTo(null);
  });

  it('keeps linked code out of the database that earlier clients enumerate', async () => {
    await service.storePlugin(MANUAL_ID, '{"id":"manual-plugin"}', 'manual code');
    await service.storeLinkedPlugin(linkedPlugin);

    const legacy = await readLegacyCache();
    expect(legacy.map(({ id }) => id)).toEqual([MANUAL_ID]);
    expect((await service.getAllPlugins()).map(({ id }) => id)).toEqual([
      MANUAL_ID,
      LINKED_ID,
    ]);
    await expectAsync(service.getPlugin(LINKED_ID)).toBeResolvedTo(linkedPlugin);
  });

  it('keeps approval and the prior build in the linked cache during an update', async () => {
    await service.storeLinkedPlugin(linkedPlugin);
    const release = linkedPlugin.linkedRelease;
    await service.setLinkedPluginEnabled(LINKED_ID, release.sha256, true);

    const replacement = {
      ...linkedPlugin,
      code: 'updated linked code',
      linkedEnabled: true,
      linkedRelease: { ...release, releaseId: 5, sha256: 'b'.repeat(64) },
    };
    await service.storeLinkedPlugin(replacement, release.sha256);

    await expectAsync(service.getPlugin(LINKED_ID)).toBeResolvedTo({
      ...replacement,
      previousLinkedVersion: { ...linkedPlugin, linkedEnabled: true },
    });
    expect(await readLegacyCache()).toEqual([]);
  });

  it('prefers a manual replacement installed after downgrading and removes both copies', async () => {
    await service.storeLinkedPlugin(linkedPlugin);
    await service.storePlugin(LINKED_ID, linkedPlugin.manifest, 'manual replacement');

    expect((await service.getPlugin(LINKED_ID))?.code).toBe('manual replacement');
    expect((await service.getAllPlugins()).map(({ code }) => code)).toEqual([
      'manual replacement',
    ]);
    await service.removePlugin(LINKED_ID);
    await expectAsync(service.getPlugin(LINKED_ID)).toBeResolvedTo(null);
  });

  it('clears both caches', async () => {
    await service.storePlugin(MANUAL_ID, '{"id":"manual-plugin"}', 'manual code');
    await service.storeLinkedPlugin(linkedPlugin);

    await service.clearCache();

    expect(await readLegacyCache()).toEqual([]);
    await expectAsync(service.getAllPlugins()).toBeResolvedTo([]);
  });
});
