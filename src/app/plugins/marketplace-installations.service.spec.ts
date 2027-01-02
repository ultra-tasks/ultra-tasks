import { TestBed } from '@angular/core/testing';
import { strToU8, zipSync } from 'fflate';
import { MarketplaceCatalogEntry } from './marketplace-catalog.model';
import {
  marketplaceArtifactUrl,
  MARKETPLACE_CATALOG_URL,
  MarketplaceCatalogService,
} from './marketplace-catalog.service';
import {
  MarketplaceInstallationError,
  MarketplaceInstallationsService,
} from './marketplace-installations.service';
import { MarketplaceReportOptions, MarketplaceReportTask } from './marketplace-report';

const CACHE_KEY = 'ultra-marketplace-catalog-v2';
const INSTALLATIONS_KEY = 'ultra-marketplace-installations-v2';
const PLUGIN_ID = 'studio-tools.focus-snapshot';
const TASKS: readonly MarketplaceReportTask[] = [
  {
    id: 'task',
    title: 'Review design',
    project: '',
    tags: [],
    subTaskIds: [],
    isDone: false,
    timeEstimate: 0,
    timeSpentOnDay: {},
  },
];
const OPTIONS: MarketplaceReportOptions = {
  period: 'all',
  format: 'markdown',
  today: '2027-01-06',
  firstDayOfWeek: 1,
  labels: {
    date: 'Date',
    title: 'Task',
    project: 'Project',
    tags: 'Tags',
    due: 'Due',
    done: 'Done',
    estimate: 'Estimate',
    tracked: 'Tracked',
    total: 'Total',
    empty: 'Nothing',
    noProject: 'No project',
  },
};

const makePackage = async (
  version: string,
  heading: string,
  issueNumber: number,
  manifestId = PLUGIN_ID,
): Promise<{ entry: MarketplaceCatalogEntry; bytes: ArrayBuffer }> => {
  const name = 'Focus Snapshot';
  const description = 'Summarizes only selected tasks.';
  const manifestPath = 'manifest.json';
  const summaryPath = 'summary.json';
  const zip = zipSync({
    [manifestPath]: strToU8(
      JSON.stringify({
        id: manifestId,
        name,
        description,
        version,
        manifestVersion: 1,
        hooks: [],
        permissions: [],
        ultraTasks: {
          formatVersion: 1,
          apiVersion: 1,
          publicCapability: 'task-report',
        },
      }),
    ),
    [summaryPath]: strToU8(
      JSON.stringify({
        schemaVersion: 2,
        heading,
        period: 'all',
        format: 'markdown',
        sections: [
          {
            title: 'Tasks',
            tasks: 'all',
            rows: 'task',
            columns: ['title'],
            layout: 'list',
            totals: false,
          },
        ],
      }),
    ),
  });
  const bytes = new ArrayBuffer(zip.byteLength);
  new Uint8Array(bytes).set(zip);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
  return {
    entry: {
      id: PLUGIN_ID,
      name,
      description,
      owner: 'studio-tools',
      repository: 'focus-snapshot',
      version,
      tag: 'v' + version,
      commit: 'b'.repeat(40),
      sha256,
      issueNumber,
      reviewedAt: '2026-11-18T12:00:00.000Z',
      publishedAt: '2026-11-18T12:00:01.000Z',
      capability: 'task-report',
      artifactUrl: marketplaceArtifactUrl(sha256),
    },
    bytes,
  };
};

describe('MarketplaceInstallationsService', () => {
  let service: MarketplaceInstallationsService;
  let catalog: MarketplaceCatalogService;
  let fetchSpy: jasmine.Spy<typeof fetch>;
  let index: {
    readonly schemaVersion: 2;
    readonly revision: number;
    readonly entries: readonly MarketplaceCatalogEntry[];
    readonly revoked?: readonly string[];
  };
  let artifacts: Map<string, ArrayBuffer>;
  let savedCache: string | null;
  let savedInstallations: string | null;
  let first: Awaited<ReturnType<typeof makePackage>>;
  let second: Awaited<ReturnType<typeof makePackage>>;

  const serve = async (input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === MARKETPLACE_CATALOG_URL) return Response.json(index);
    const bytes = artifacts.get(url);
    return bytes ? new Response(bytes) : new Response(null, { status: 404 });
  };

  beforeEach(async () => {
    savedCache = localStorage.getItem(CACHE_KEY);
    savedInstallations = localStorage.getItem(INSTALLATIONS_KEY);
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(INSTALLATIONS_KEY);
    [first, second] = await Promise.all([
      makePackage('1.0.0', 'First report', 42),
      makePackage('2.0.0', 'Updated report', 43),
    ]);
    index = { schemaVersion: 2, revision: 1, entries: [first.entry] };
    artifacts = new Map([
      [first.entry.artifactUrl, first.bytes],
      [second.entry.artifactUrl, second.bytes],
    ]);
    fetchSpy = spyOn(window, 'fetch').and.callFake(serve);
    catalog = TestBed.inject(MarketplaceCatalogService);
    service = TestBed.inject(MarketplaceInstallationsService);
  });

  afterEach(() => {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(INSTALLATIONS_KEY);
    if (savedCache !== null) localStorage.setItem(CACHE_KEY, savedCache);
    if (savedInstallations !== null)
      localStorage.setItem(INSTALLATIONS_KEY, savedInstallations);
  });

  it('freshly verifies and installs only the exact approved release and turns it on', async () => {
    const installed = await service.install(first.entry);

    expect(installed.entry).toEqual(first.entry);
    expect(installed.enabled).toBeTrue();
    expect(fetchSpy).toHaveBeenCalledWith(
      first.entry.artifactUrl,
      jasmine.objectContaining({
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      }),
    );
    const result = service.render(PLUGIN_ID, TASKS, OPTIONS).text;
    expect(result).toContain('First report');
    expect(result).toContain('Review design');
    expect(localStorage.getItem(INSTALLATIONS_KEY)).not.toContain('Review design');
  });

  it('accepts a download served through the native proxy of the phone apps', async () => {
    fetchSpy.and.callFake(async (input) => {
      const response = await serve(input);
      Object.defineProperty(response, 'url', { value: 'https://localhost/_proxy_?u=x' });
      return response;
    });
    expect((await service.install(first.entry)).entry).toEqual(first.entry);
  });

  it('persists the accepted report and local opt-in for offline use after restart', async () => {
    await service.install(first.entry);
    fetchSpy.and.rejectWith(new Error('offline'));
    const reloaded = TestBed.runInInjectionContext(
      () => new MarketplaceInstallationsService(),
    );

    expect(reloaded.installations()[0].entry.sha256).toBe(first.entry.sha256);
    expect(await catalog.refresh()).toBeNull();
    expect(reloaded.render(PLUGIN_ID, TASKS, OPTIONS).text).toContain('First report');
    reloaded.setEnabled(PLUGIN_ID, false);
    expect(() => reloaded.render(PLUGIN_ID, TASKS, OPTIONS)).toThrowError(
      MarketplaceInstallationError,
      'disabled',
    );
    reloaded.remove(PLUGIN_ID);
    expect(reloaded.installations()).toEqual([]);
  });

  it('keeps the accepted report until the user explicitly approves a verified update', async () => {
    await service.install(first.entry);
    index = { schemaVersion: 2, revision: 2, entries: [second.entry] };
    await catalog.refresh();
    expect(service.render(PLUGIN_ID, TASKS, OPTIONS).text).toContain('First report');

    artifacts.set(second.entry.artifactUrl, first.bytes);
    await expectAsync(service.update(second.entry, first.entry.sha256)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'invalidPackage' }),
    );
    expect(service.render(PLUGIN_ID, TASKS, OPTIONS).text).toContain('First report');

    artifacts.set(second.entry.artifactUrl, second.bytes);
    const updated = await service.update(second.entry, first.entry.sha256);
    expect(updated.enabled).toBeTrue();
    expect(service.render(PLUGIN_ID, TASKS, OPTIONS).text).toContain('Updated report');
  });

  it('refuses a different source approval or an archive with a mismatched plugin ID', async () => {
    await expectAsync(
      service.install({ ...first.entry, issueNumber: 99 }),
    ).toBeRejectedWith(jasmine.objectContaining({ reason: 'stale' }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const inconsistent = await makePackage(
      '1.0.0',
      'Mismatched identity',
      42,
      'studio-tools.other',
    );
    index = { schemaVersion: 2, revision: 2, entries: [inconsistent.entry] };
    artifacts.set(inconsistent.entry.artifactUrl, inconsistent.bytes);
    await expectAsync(service.install(inconsistent.entry)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'invalidPackage' }),
    );
    expect(service.installations()).toEqual([]);
  });

  it('blocks known revoked builds offline while retaining the opt-in for a separately approved replacement', async () => {
    await service.install(first.entry);
    index = { schemaVersion: 2, revision: 2, entries: [], revoked: [first.entry.sha256] };
    await catalog.refresh();
    fetchSpy.and.rejectWith(new Error('offline'));
    expect(service.installations()[0].enabled).toBeTrue();
    expect(service.revoked().has(first.entry.sha256)).toBeTrue();
    expect(() => service.setEnabled(PLUGIN_ID, true)).toThrowError(
      MarketplaceInstallationError,
      'revoked',
    );
    expect(() => service.render(PLUGIN_ID, TASKS, OPTIONS)).toThrowError(
      MarketplaceInstallationError,
      'revoked',
    );

    fetchSpy.and.callFake(serve);
    index = {
      schemaVersion: 2,
      revision: 3,
      entries: [second.entry],
      revoked: [first.entry.sha256],
    };
    await service.update(second.entry, first.entry.sha256);
    expect(service.render(PLUGIN_ID, TASKS, OPTIONS).text).toContain('Updated report');
  });

  it('does not install a build revoked while its archive is downloading', async () => {
    let completeDownload!: (response: Response) => void;
    const download = new Promise<Response>((resolve) => {
      completeDownload = resolve;
    });
    let announceStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      announceStarted = resolve;
    });
    fetchSpy.and.callFake((input) => {
      if (input === first.entry.artifactUrl) {
        announceStarted();
        return download;
      }
      return serve(input);
    });

    const installing = service.install(first.entry);
    await started;
    index = { schemaVersion: 2, revision: 2, entries: [], revoked: [first.entry.sha256] };
    await catalog.refresh();
    completeDownload(new Response(first.bytes));
    await expectAsync(installing).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'revoked' }),
    );
    expect(service.installations()).toEqual([]);
  });
});
