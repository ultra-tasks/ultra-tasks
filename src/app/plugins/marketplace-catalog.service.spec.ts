import { MarketplaceCatalogEntry } from './marketplace-catalog.model';
import {
  MARKETPLACE_CATALOG_URL,
  MarketplaceCatalogService,
} from './marketplace-catalog.service';

const CACHE_KEY = 'ultra-marketplace-catalog-v2';
const SHA256 = 'a'.repeat(64);
const ENTRY: MarketplaceCatalogEntry = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  description: 'Summarizes the tasks you select.',
  owner: 'studio-tools',
  repository: 'focus-snapshot',
  version: '1.2.3',
  tag: 'v1.2.3',
  commit: 'b'.repeat(40),
  sha256: SHA256,
  issueNumber: 42,
  reviewedAt: '2026-11-18T12:00:00.000Z',
  publishedAt: '2026-11-18T12:00:01.000Z',
  capability: 'task-report',
  artifactUrl: new URL(`artifacts/${SHA256}.zip`, MARKETPLACE_CATALOG_URL).href,
};

const index = (revision: number, entries: readonly MarketplaceCatalogEntry[] = [ENTRY]) =>
  ({ schemaVersion: 2, revision, entries }) as const;
const catalogResponse = (
  revision: number,
  entries?: readonly MarketplaceCatalogEntry[],
): Response => Response.json(index(revision, entries));

describe('MarketplaceCatalogService', () => {
  let service: MarketplaceCatalogService;
  let fetchSpy: jasmine.Spy<typeof fetch>;
  let originalCache: string | null;

  beforeEach(() => {
    originalCache = localStorage.getItem(CACHE_KEY);
    localStorage.removeItem(CACHE_KEY);
    fetchSpy = spyOn(window, 'fetch');
    service = new MarketplaceCatalogService();
  });

  afterEach(() => {
    if (originalCache === null) localStorage.removeItem(CACHE_KEY);
    else localStorage.setItem(CACHE_KEY, originalCache);
  });

  it('lists exact reviewed metadata from the single authoritative endpoint', async () => {
    fetchSpy.and.resolveTo(catalogResponse(1));

    expect(service.entries()).toEqual([]);
    expect(await service.refresh()).toEqual([ENTRY]);
    expect(service.entries()).toEqual([ENTRY]);
    expect(fetchSpy).toHaveBeenCalledOnceWith(
      MARKETPLACE_CATALOG_URL,
      jasmine.objectContaining({
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: jasmine.any(AbortSignal),
      }),
    );
  });

  it('keeps the last verified revision accessible after closing or going offline', async () => {
    fetchSpy.and.resolveTo(catalogResponse(2));
    await service.refresh();
    const restarted = new MarketplaceCatalogService();
    expect(restarted.entries()).toEqual([ENTRY]);

    fetchSpy.and.rejectWith(new Error('offline'));
    expect(await restarted.refresh()).toBeNull();
    expect(restarted.entries()).toEqual([ENTRY]);
  });

  it('shows an empty catalog before the first publication but retains known releases when missing', async () => {
    fetchSpy.and.returnValues(
      Promise.resolve(new Response(null, { status: 404 })),
      Promise.resolve(catalogResponse(1)),
      Promise.resolve(new Response(null, { status: 404 })),
    );
    expect(await service.refresh()).toEqual([]);
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
    expect(await service.refresh()).toEqual([ENTRY]);
    expect(await service.refresh()).toBeNull();
    expect(service.entries()).toEqual([ENTRY]);
  });

  it('accepts a delisting and refuses older or conflicting revisions', async () => {
    fetchSpy.and.returnValues(
      Promise.resolve(catalogResponse(4)),
      Promise.resolve(catalogResponse(5, [])),
      Promise.resolve(catalogResponse(4)),
      Promise.resolve(catalogResponse(5)),
      Promise.resolve(catalogResponse(5, [])),
    );

    expect(await service.refresh()).toEqual([ENTRY]);
    expect(await service.refresh()).toEqual([]);
    expect(await service.refresh()).toBeNull();
    expect(await service.refresh()).toBeNull();
    expect(await service.refresh()).toEqual([]);
    expect(service.entries()).toEqual([]);
    expect(new MarketplaceCatalogService().entries()).toEqual([]);
  });

  it('keeps cumulative revocations after restart and rejects reintroduced releases', async () => {
    fetchSpy.and.returnValues(
      Promise.resolve(catalogResponse(4)),
      Promise.resolve(Response.json({ ...index(5, []), revoked: [SHA256] })),
      Promise.resolve(catalogResponse(6)),
      Promise.resolve(catalogResponse(7, [])),
    );

    expect(await service.refresh()).toEqual([ENTRY]);
    expect(await service.refresh()).toEqual([]);
    expect(service.revoked().has(SHA256)).toBeTrue();
    expect(await service.refresh()).toBeNull();
    expect(await service.refresh()).toEqual([]);

    const restarted = new MarketplaceCatalogService();
    expect(restarted.hasAcceptedCatalog()).toBeTrue();
    expect(restarted.entries()).toEqual([]);
    expect(restarted.revoked().has(SHA256)).toBeTrue();
  });

  it('refuses a wrong schema, wrong artifact URL, inconsistent identity, and duplicate rows', async () => {
    const malformedCatalogs = [
      { ...index(1), schemaVersion: 1 },
      index(1, [{ ...ENTRY, artifactUrl: 'https://example.com/package.zip' }]),
      index(1, [{ ...ENTRY, artifactUrl: ENTRY.artifactUrl + '?query=1' }]),
      index(1, [{ ...ENTRY, owner: 'unrelated' }]),
      index(1, [{ ...ENTRY, sha256: 'c'.repeat(64) }]),
      index(1, [{ ...ENTRY, tag: 'v2.0.0' }]),
      index(1, [{ ...ENTRY, publishedAt: '2026-11-17T12:00:01.000Z' }]),
      index(1, [ENTRY, ENTRY]),
      index(1, [ENTRY, { ...ENTRY, id: 'studio-tools.other' }]),
      { ...index(1), entries: [{ ...ENTRY, capability: 1 }] },
      { ...index(1), revoked: null },
      { ...index(1), revoked: ['malformed'] },
      { ...index(1), revoked: [SHA256] },
    ];
    for (const catalog of malformedCatalogs) {
      fetchSpy.and.resolveTo(Response.json(catalog));
      expect(await service.refresh()).toBeNull();
      expect(service.entries()).toEqual([]);
    }
  });

  it('skips kinds of plugins a later version may add instead of losing the catalog', async () => {
    const later = { ...ENTRY, id: 'studio-tools.later', capability: 'interactive' };
    fetchSpy.and.resolveTo(Response.json({ ...index(1), entries: [later, ENTRY] }));
    expect(await service.refresh()).toEqual([ENTRY]);
  });

  it('bounds an untrusted response body without depending on Content-Length', async () => {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const MAX_CATALOG_BYTES = 512 * 1024;
        controller.enqueue(new Uint8Array(MAX_CATALOG_BYTES + 1));
      },
    });
    fetchSpy.and.resolveTo(new Response(body));

    expect(await service.refresh()).toBeNull();
    expect(service.entries()).toEqual([]);
  });

  it('shares an in-flight refresh across the Discover and submissions views', async () => {
    fetchSpy.and.resolveTo(catalogResponse(1));
    const first = service.refresh();
    const second = service.refresh();

    expect(second).toBe(first);
    expect(await first).toEqual([ENTRY]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
