import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { strToU8, zipSync } from 'fflate';
import { IS_ELECTRON_TOKEN } from '../app.constants';
import { MarketplaceCatalogEntry } from './marketplace-catalog.model';
import { MarketplaceCatalogService } from './marketplace-catalog.service';
import {
  MARKETPLACE_SUBMISSIONS_KEY,
  marketplaceIssueUrl,
  marketplaceReviewBinding,
  MarketplaceSubmission,
  MarketplaceSubmissionError,
} from './marketplace-submissions.model';
import { MarketplaceSubmissionsService } from './marketplace-submissions.service';
import {
  RepoPluginRelease,
  RepoPluginReleaseService,
} from './repo-plugin-release.service';

const owner = 'studio-tools';
const repository = 'focus-snapshot';
const sourceCommit = '3'.repeat(40);
const tagObject = '4'.repeat(40);
const releaseTemplate = {
  owner,
  repository,
  repositoryUrl: 'https://github.com/studio-tools/focus-snapshot',
  repositoryId: 1,
  ownerId: 2,
  releaseId: 3,
  assetId: 4,
  tag: 'v1.0.0',
  notes: 'First public release',
};
const releaseUrl = releaseTemplate.repositoryUrl + '/releases/tag/' + releaseTemplate.tag;
const manifest = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  description: 'Make a summary of selected tasks.',
  version: '1.0.0',
  manifestVersion: 1,
  minSupVersion: '1.0.0',
  hooks: [],
  permissions: [],
  ultraTasks: {
    formatVersion: 1,
    apiVersion: 1,
    publicCapability: 'task-report',
  },
};
const issueNumber = 42;
const createdAt = '2026-11-18T12:00:00Z';
const issueUrl = marketplaceIssueUrl(issueNumber);

const makeArchive = async (
  includeScript = false,
): Promise<{ file: File; release: RepoPluginRelease }> => {
  const files: Record<string, Uint8Array> = {};
  files['manifest.json'] = strToU8(JSON.stringify(manifest));
  files['summary.json'] = strToU8(
    JSON.stringify({
      schemaVersion: 2,
      heading: 'Focus Snapshot',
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
  );
  if (includeScript) files['plugin.js'] = strToU8('throw new Error("never loaded");');
  const bytes = Uint8Array.from(zipSync(files));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return {
    file: new File([bytes], 'plugin.zip'),
    release: { ...releaseTemplate, size: bytes.length, sha256 },
  };
};

describe('MarketplaceSubmissionsService', () => {
  let service: MarketplaceSubmissionsService;
  let releases: jasmine.SpyObj<RepoPluginReleaseService>;
  let sha256: string;
  let fetchMock: jasmine.Spy;
  let openExternal: jasmine.Spy;
  let clipboard: jasmine.Spy;
  let catalog: jasmine.Spy;
  let cachedEntries: ReturnType<typeof signal<readonly MarketplaceCatalogEntry[]>>;
  let revoked: ReturnType<typeof signal<ReadonlySet<string>>>;
  let previousElectron: PropertyDescriptor | undefined;
  let issue: Record<string, unknown>;
  let comments: unknown[];
  let binding: string;

  beforeEach(async () => {
    localStorage.removeItem(MARKETPLACE_SUBMISSIONS_KEY);
    const archive = await makeArchive();
    sha256 = archive.release.sha256;
    releases = jasmine.createSpyObj('RepoPluginReleaseService', ['resolve', 'download']);
    releases.resolve.and.resolveTo(archive.release);
    releases.download.and.resolveTo(archive.file);
    openExternal = jasmine.createSpy('openExternalUrl');
    previousElectron = Object.getOwnPropertyDescriptor(window, 'ea');
    Object.defineProperty(window, 'ea', {
      configurable: true,
      value: { openExternalUrl: openExternal },
    });
    clipboard = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    catalog = jasmine.createSpy('refresh').and.resolveTo([]);
    cachedEntries = signal([]);
    revoked = signal(new Set<string>());
    comments = [];
    issue = {
      number: issueNumber,
      state: 'open',
      html_url: issueUrl,
      created_at: createdAt,
    };
    fetchMock = spyOn(window, 'fetch').and.callFake(async (raw) => {
      const url = new URL(raw instanceof Request ? raw.url : raw);
      if (url.pathname.includes('/git/ref/tags/'))
        return Response.json({ object: { type: 'tag', sha: tagObject } });
      if (url.pathname.includes('/git/tags/'))
        return Response.json({ object: { type: 'commit', sha: sourceCommit } });
      if (url.pathname.endsWith('/license'))
        return Response.json({ license: { spdx_id: 'MIT' } });
      if (url.pathname === '/search/issues') return Response.json({ items: [issue] });
      if (url.pathname.endsWith('/issues/42/comments')) return Response.json(comments);
      if (url.pathname.endsWith('/issues/42'))
        return Response.json({ ...issue, comments: comments.length });
      return new Response(null, { status: 404 });
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: IS_ELECTRON_TOKEN, useValue: true },
        { provide: RepoPluginReleaseService, useValue: releases },
        {
          provide: MarketplaceCatalogService,
          useValue: {
            entries: cachedEntries,
            revoked,
            refresh: async () => {
              const next = await catalog();
              if (next) cachedEntries.set(next);
              return next;
            },
          },
        },
      ],
    });
    service = TestBed.inject(MarketplaceSubmissionsService);
  });

  afterEach(() => {
    localStorage.removeItem(MARKETPLACE_SUBMISSIONS_KEY);
    if (previousElectron) Object.defineProperty(window, 'ea', previousElectron);
    else Reflect.deleteProperty(window, 'ea');
  });

  const createDraft = async (): Promise<MarketplaceSubmission> => {
    const preview = await service.preview(releaseUrl);
    const submission = service.submit(preview, 'Select two tasks.\nOpen the summary.');
    const browserDraft = new URL(openExternal.calls.mostRecent().args[0]);
    issue['body'] = browserDraft.searchParams.get('body');
    binding = await marketplaceReviewBinding(issue, issueNumber, submission);
    return submission;
  };

  const reviewComment = (
    submission: MarketplaceSubmission,
    phase: string,
    id: number,
    author = 'github-actions[bot]',
    digest = sha256,
    message?: string,
  ): Record<string, unknown> => ({
    id,
    user: {
      login: author,
      type: author.endsWith('[bot]') ? 'Bot' : 'User',
      id: 41898282,
    },
    created_at: createdAt,
    body:
      '<!-- ultra-tasks-marketplace-status:v1\n' +
      JSON.stringify({
        nonce: submission.nonce,
        pluginId: manifest.id,
        version: manifest.version,
        sha256: digest,
        sourceCommit,
        phase,
        binding,
        message,
      }) +
      '\n-->',
  });

  const catalogEntry = (
    digest = sha256,
    commit = sourceCommit,
  ): MarketplaceCatalogEntry => ({
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    owner,
    repository,
    version: manifest.version,
    tag: releaseTemplate.tag,
    commit,
    sha256: digest,
    issueNumber,
    reviewedAt: createdAt,
    publishedAt: createdAt,
    capability: 'task-report',
    artifactUrl:
      'https://raw.githubusercontent.com/ultra-tasks/ultra-tasks/marketplace-catalog/marketplace/artifacts/' +
      digest +
      '.zip',
  });

  it('requires an exact public tag and supported capability before preparing a draft', async () => {
    await expectAsync(service.preview(releaseTemplate.repositoryUrl)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'invalidRelease' }),
    );
    expect(releases.resolve).not.toHaveBeenCalled();
    const archive = await makeArchive(true);
    releases.resolve.and.resolveTo(archive.release);
    releases.download.and.resolveTo(archive.file);
    await expectAsync(service.preview(releaseUrl)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'unsupported' }),
    );
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('pins the verified source and ZIP in a durable draft before opening GitHub', async () => {
    const draft = await createDraft();
    const browserDraft = new URL(openExternal.calls.mostRecent().args[0]);
    expect(browserDraft.origin + browserDraft.pathname).toBe(
      'https://github.com/ultra-tasks/ultra-tasks/issues/new',
    );
    expect(browserDraft.searchParams.get('template')).toBe('marketplace_release.md');
    expect(browserDraft.searchParams.get('body')).toContain(draft.nonce);
    expect(browserDraft.searchParams.get('body')).toContain(sourceCommit);
    expect(browserDraft.searchParams.get('body')).toContain(sha256);
    expect(JSON.parse(localStorage.getItem(MARKETPLACE_SUBMISSIONS_KEY) ?? '[]')).toEqual(
      [jasmine.objectContaining({ nonce: draft.nonce, phase: 'awaiting-issue' })],
    );
    service.reopenSubmission(draft.nonce);
    expect(openExternal.calls.mostRecent().args[0]).toBe(browserDraft.href);
    expect(fetchMock.calls.allArgs().map(([url]) => url)).toContain(
      'https://api.github.com/repos/studio-tools/focus-snapshot/git/ref/tags/v1.0.0',
    );
  });

  it('cannot bind a different issue or accept a user comment or altered approval', async () => {
    const draft = await createDraft();
    expect(() =>
      service.refresh(draft.nonce, 'https://github.com/other/repo/issues/42'),
    ).toThrowError(MarketplaceSubmissionError);
    comments = [
      reviewComment(draft, 'checking', 1),
      reviewComment(draft, 'review', 2),
      reviewComment(draft, 'approved', 3, 'publisher'),
      reviewComment(draft, 'approved', 4, 'github-actions[bot]', 'b'.repeat(64)),
    ];
    const tracked = await service.refresh(draft.nonce);
    expect(tracked.issueUrl).toBe(issueUrl);
    expect(tracked.phase).toBe('review');
    expect(tracked.draftNotes).toBeUndefined();
    await expectAsync(service.requestPublish(draft.nonce)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'notApproved' }),
    );
    expect(clipboard).not.toHaveBeenCalled();
    issue['body'] = String(issue['body']).replace(sourceCommit, 'b'.repeat(40));
    await expectAsync(service.refresh(draft.nonce)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'invalidIssue' }),
    );
  });

  it('prepares a publish request for the fresh approved digest and opens the tracked issue', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'approved', 1)];
    const result = await service.requestPublish(draft.nonce);
    expect(result.phase).toBe('approved');
    expect(result.publishRequested).toBeTrue();
    expect(clipboard).toHaveBeenCalledOnceWith('/publish-marketplace ' + sha256);
    expect(openExternal.calls.mostRecent().args[0]).toBe(issueUrl + '#new_comment_field');
    comments.push(reviewComment(draft, 'changes', 2));
    await expectAsync(service.requestPublish(draft.nonce)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'notApproved' }),
    );
    expect(clipboard).toHaveBeenCalledTimes(1);
  });

  it('requires fresh review when the original issue instructions change', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'approved', 1)];
    await service.refresh(draft.nonce);
    issue['body'] = String(issue['body']).replaceAll(
      'Select two tasks.',
      'Select three tasks.',
    );
    await expectAsync(service.requestPublish(draft.nonce)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'notApproved' }),
    );
    expect(clipboard).not.toHaveBeenCalled();
  });

  it('matches the exact Discover entry before offering a live listing', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'publishing', 1)];
    catalog.and.resolveTo([catalogEntry('b'.repeat(64))]);
    let result = await service.refresh(draft.nonce, issueUrl);
    expect(result.phase).toBe('publishing');
    expect(result.live).toBeFalse();
    catalog.and.resolveTo([catalogEntry(sha256, 'c'.repeat(40))]);
    result = await service.refresh(draft.nonce);
    expect(result.live).toBeFalse();
    catalog.and.resolveTo([catalogEntry()]);
    result = await service.refresh(draft.nonce);
    expect(result.phase).toBe('published');
    expect(result.live).toBeTrue();
    expect(result.activity.at(-1)?.phase).toBe('published');
  });

  it('ends the local publish handoff when the workflow reports a failed attempt', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'approved', 1)];
    await service.requestPublish(draft.nonce);

    expect((await service.refresh(draft.nonce)).publishRequested).toBeTrue();
    comments.push(
      reviewComment(draft, 'publishing', 2),
      reviewComment(
        draft,
        'approved',
        3,
        undefined,
        undefined,
        'Please retry publishing.',
      ),
    );
    const failed = await service.refresh(draft.nonce);
    expect(failed.phase).toBe('approved');
    expect(failed.publishRequested).toBeFalse();
    expect(failed.message).toBe('Please retry publishing.');

    expect((await service.requestPublish(draft.nonce)).publishRequested).toBeTrue();
  });

  it('recognizes an exact catalog commit even while GitHub still shows approval', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'approved', 1)];
    catalog.and.resolveTo([catalogEntry()]);
    const result = await service.refresh(draft.nonce);

    expect(result.phase).toBe('published');
    expect(result.live).toBeTrue();
    await expectAsync(service.requestPublish(draft.nonce)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'notApproved' }),
    );
    expect(clipboard).not.toHaveBeenCalled();
  });

  it('updates a tracked release as the catalog replaces or revokes it', async () => {
    const draft = await createDraft();
    comments = [reviewComment(draft, 'published', 1)];
    const entry = catalogEntry();
    catalog.and.resolveTo([entry]);
    await service.refresh(draft.nonce);

    cachedEntries.set([{ ...entry, version: '1.0.1', sha256: 'b'.repeat(64) }]);
    expect(service.submissions()[0]).toEqual(
      jasmine.objectContaining({
        phase: 'published',
        live: false,
      }),
    );
    revoked.set(new Set([entry.sha256]));
    expect(service.submissions()[0]).toEqual(
      jasmine.objectContaining({
        phase: 'revoked',
        live: false,
      }),
    );
  });
});
