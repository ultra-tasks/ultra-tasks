import { computed, inject, Injectable, signal } from '@angular/core';
import { IS_ELECTRON_TOKEN } from '../app.constants';
import { MarketplaceCatalogService } from './marketplace-catalog.service';
import { readMarketplaceSummaryPackage } from './marketplace-summary';
import {
  readBoundedRepoResponse,
  RepoPluginReleaseService,
} from './repo-plugin-release.service';
import {
  asMarketplaceRecord,
  isMarketplaceId,
  isStoredMarketplaceSubmission,
  issueMatchesSubmission,
  makeMarketplaceIssueDraft,
  MARKETPLACE_GITHUB_REPO,
  MARKETPLACE_SUBMISSIONS_KEY,
  marketplaceIssueUrl,
  marketplaceReviewBinding,
  MarketplaceSubmission,
  MarketplaceSubmissionActivity,
  MarketplaceSubmissionError,
  MarketplaceSubmissionPreview,
  parseMarketplaceIssueNumber,
  readMarketplaceStatus,
} from './marketplace-submissions.model';

export type {
  MarketplaceSubmission,
  MarketplaceSubmissionActivity,
  MarketplaceSubmissionPhase,
  MarketplaceSubmissionPreview,
} from './marketplace-submissions.model';
export { MarketplaceSubmissionError } from './marketplace-submissions.model';

const GITHUB_API = 'https://api.github.com';
const REVIEW_API = '/repos/' + MARKETPLACE_GITHUB_REPO;
const RELEASE_URL =
  /^https:\/\/github\.com\/[^/?#]+\/[^/?#]+\/releases\/tag\/v?(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\/?$/i;
const SHA1 = /^[a-f0-9]{40}$/;
const SPDX_LICENSE = /^(?!NOASSERTION$|OTHER$)[a-z0-9.-]{1,70}$/i;
const RESPONSE_LIMIT = 2 * 1024 * 1024;
const COMMENTS_PER_PAGE = 30;
const MAX_COMMENT_PAGES = 10;

/** Desktop author workflow. GitHub owns identity, review decisions and publication. */
@Injectable({ providedIn: 'root' })
export class MarketplaceSubmissionsService {
  private readonly _desktop = inject(IS_ELECTRON_TOKEN);
  private readonly _releases = inject(RepoPluginReleaseService);
  private readonly _catalog = inject(MarketplaceCatalogService);
  private readonly _previews = new WeakSet<MarketplaceSubmissionPreview>();
  private readonly _refreshes = new Map<string, Promise<MarketplaceSubmission>>();
  private readonly _submissions = signal(this._readStorage());
  readonly submissions = computed<readonly MarketplaceSubmission[]>(() =>
    this._submissions().map((submission) => this._withCatalogStatus(submission)),
  );

  async preview(
    raw: string,
    abortSignal?: AbortSignal,
  ): Promise<MarketplaceSubmissionPreview> {
    this._assertDesktop();
    const url = raw.trim();
    if (!RELEASE_URL.test(url)) throw new MarketplaceSubmissionError('invalidRelease');
    try {
      const release = await this._releases.resolve(url, abortSignal);
      const repoApi = '/repos/' + release.owner + '/' + release.repository;
      const [archive, sourceCommit] = await Promise.all([
        this._releases.download(release, abortSignal),
        this._sourceCommit(repoApi, release.tag, abortSignal),
      ]);
      const [{ manifest }, licenseData] = await Promise.all([
        readMarketplaceSummaryPackage(archive, release.sha256).catch((cause) => {
          throw new MarketplaceSubmissionError('unsupported', { cause });
        }),
        this._githubJson(repoApi + '/license?ref=' + sourceCommit, abortSignal).catch(
          (error) => {
            if (
              error instanceof MarketplaceSubmissionError &&
              error.reason === 'notFound'
            ) {
              throw new MarketplaceSubmissionError('unsupported', { cause: error });
            }
            throw error;
          },
        ),
      ]);
      const license = asMarketplaceRecord(
        asMarketplaceRecord(licenseData)?.['license'],
      )?.['spdx_id'];
      if (typeof license !== 'string' || !SPDX_LICENSE.test(license)) {
        throw new MarketplaceSubmissionError('unsupported');
      }
      if (
        !release.notes.trim() ||
        !manifest.id.startsWith(release.owner.toLowerCase() + '.') ||
        manifest.version !== release.tag.replace(/^v/, '')
      )
        throw new MarketplaceSubmissionError('unsupported');
      abortSignal?.throwIfAborted();
      const presentation: typeof manifest = Object.freeze({
        ...manifest,
      });
      const preview = Object.freeze({
        manifest: presentation,
        release: Object.freeze({ ...release }),
        sourceCommit,
        license,
      });
      this._previews.add(preview);
      return preview;
    } catch (cause) {
      abortSignal?.throwIfAborted();
      if (
        cause instanceof MarketplaceSubmissionError &&
        (cause.reason === 'unsupported' || cause.reason === 'previewFailed')
      )
        throw cause;
      throw new MarketplaceSubmissionError('previewFailed', { cause });
    }
  }

  submit(preview: MarketplaceSubmissionPreview, steps: string): MarketplaceSubmission {
    this._assertDesktop();
    if (!this._previews.has(preview))
      throw new MarketplaceSubmissionError('invalidRelease');
    const { manifest, release } = preview;
    if (
      this.submissions().some(
        (entry) =>
          entry.repositoryId === release.repositoryId &&
          entry.releaseId === release.releaseId &&
          entry.sha256 === release.sha256 &&
          entry.phase !== 'closed',
      )
    )
      throw new MarketplaceSubmissionError('duplicate');
    const createdAt = new Date().toISOString();
    const submission: MarketplaceSubmission = {
      nonce: crypto.randomUUID().replace(/-/g, ''),
      pluginId: manifest.id,
      name: manifest.name.trim(),
      description: manifest.description?.trim() ?? '',
      version: manifest.version,
      owner: release.owner,
      repository: release.repository,
      repositoryId: release.repositoryId,
      ownerId: release.ownerId,
      releaseId: release.releaseId,
      assetId: release.assetId,
      releaseUrl:
        release.repositoryUrl + '/releases/tag/' + encodeURIComponent(release.tag),
      license: preview.license,
      sourceCommit: preview.sourceCommit,
      sha256: release.sha256,
      permissions: manifest.permissions,
      createdAt,
      phase: 'awaiting-issue',
      activity: [{ phase: 'awaiting-issue', date: createdAt }],
      draftNotes: steps.trim(),
    };
    const url = makeMarketplaceIssueDraft(
      submission,
      submission.draftNotes ?? '',
      submission.license,
    );
    this._save(submission);
    this._open(url);
    return submission;
  }

  reopenSubmission(nonce: string): void {
    this._assertDesktop();
    const submission = this._get(nonce);
    this._open(
      submission.issueUrl ??
        makeMarketplaceIssueDraft(
          submission,
          submission.draftNotes ?? '',
          submission.license,
        ),
    );
  }

  refresh(nonce: string, issueUrl?: string): Promise<MarketplaceSubmission> {
    this._assertDesktop();
    const existing = this._refreshes.get(nonce);
    if (existing) return existing;
    const requested = issueUrl?.trim()
      ? parseMarketplaceIssueNumber(issueUrl)
      : undefined;
    const refresh = this._refresh(this._get(nonce), requested).finally(() => {
      this._refreshes.delete(nonce);
    });
    this._refreshes.set(nonce, refresh);
    return refresh;
  }

  async requestPublish(nonce: string): Promise<MarketplaceSubmission> {
    const submission = await this.refresh(nonce);
    if (submission.phase !== 'approved' || !submission.issueUrl) {
      throw new MarketplaceSubmissionError('notApproved');
    }
    try {
      await navigator.clipboard.writeText('/publish-marketplace ' + submission.sha256);
    } catch (cause) {
      throw new MarketplaceSubmissionError('clipboard', { cause });
    }
    const current = this._get(nonce);
    if (
      current.phase !== 'approved' ||
      current.reviewCommentId !== submission.reviewCommentId
    ) {
      throw new MarketplaceSubmissionError('notApproved');
    }
    const updated = { ...current, publishRequested: true };
    this._save(updated);
    this._open(submission.issueUrl + '#new_comment_field');
    return updated;
  }

  private async _refresh(
    submission: MarketplaceSubmission,
    requested?: number,
  ): Promise<MarketplaceSubmission> {
    if (requested && submission.issueNumber && submission.issueNumber !== requested) {
      throw new MarketplaceSubmissionError('invalidIssue');
    }
    const number =
      requested ?? submission.issueNumber ?? (await this._findIssue(submission));
    if (!number) throw new MarketplaceSubmissionError('notFound');
    const issue = asMarketplaceRecord(
      await this._githubJson(REVIEW_API + '/issues/' + number),
    );
    const binding = await marketplaceReviewBinding(issue, number, submission);
    const comments = await this._readStatuses(
      issue?.['comments'],
      number,
      submission,
      binding,
    );
    const latest = comments[comments.length - 1];
    if (
      submission.phase === 'published' ||
      comments.some(({ phase }) =>
        ['approved', 'publishing', 'published'].includes(phase),
      )
    ) {
      await this._catalog.refresh();
    }
    const phase =
      latest?.phase === 'published'
        ? 'published'
        : issue?.['state'] === 'closed'
          ? 'closed'
          : (latest?.phase ?? 'checking');
    const issueDate =
      typeof issue?.['created_at'] === 'string'
        ? issue['created_at']
        : submission.createdAt;
    const activity: MarketplaceSubmissionActivity[] = [
      { phase: 'awaiting-issue', date: submission.createdAt },
      ...(comments[0]?.phase === 'checking'
        ? []
        : [{ phase: 'checking' as const, date: issueDate }]),
      ...comments.map(({ phase: status, date, message, reviewer }) => ({
        phase: status,
        date,
        message,
        reviewer,
      })),
    ];
    if (phase === 'closed') {
      const date =
        typeof issue?.['updated_at'] === 'string' ? issue['updated_at'] : issueDate;
      activity.push({ phase, date });
    }
    const updated = this._withCatalogStatus({
      ...submission,
      issueNumber: number,
      issueUrl: marketplaceIssueUrl(number),
      phase,
      activity,
      message: latest?.message,
      reviewer: latest?.reviewer,
      reviewCommentId: latest?.id,
      publishRequested:
        phase === 'approved' &&
        submission.publishRequested === true &&
        latest?.id === submission.reviewCommentId,
      draftNotes: undefined,
    });
    if (updated.phase === 'published' && phase !== 'published') {
      const date =
        typeof issue?.['updated_at'] === 'string' ? issue['updated_at'] : issueDate;
      activity.push({ phase: 'published', date });
    }
    this._save(updated);
    return updated;
  }

  private _withCatalogStatus(submission: MarketplaceSubmission): MarketplaceSubmission {
    if (this._catalog.revoked().has(submission.sha256)) {
      if (submission.phase === 'revoked') return submission;
      return {
        ...submission,
        phase: 'revoked',
        live: false,
        publishRequested: false,
        message: submission.phase === 'changes' ? submission.message : undefined,
      };
    }
    const live =
      submission.issueNumber !== undefined &&
      submission.phase !== 'changes' &&
      this._catalog
        .entries()
        .some(
          (entry) =>
            entry.issueNumber === submission.issueNumber &&
            entry.id === submission.pluginId &&
            entry.version === submission.version &&
            entry.commit === submission.sourceCommit &&
            entry.sha256 === submission.sha256,
        );
    if (live) {
      return submission.phase === 'published' && submission.live
        ? submission
        : { ...submission, phase: 'published', live: true, publishRequested: false };
    }
    return submission.live === false ? submission : { ...submission, live: false };
  }

  private async _findIssue(
    submission: MarketplaceSubmission,
  ): Promise<number | undefined> {
    const query = new URLSearchParams({
      q:
        'repo:' +
        MARKETPLACE_GITHUB_REPO +
        ' is:issue in:body "' +
        submission.nonce +
        '"',
      per_page: '10',
    });
    const data = asMarketplaceRecord(await this._githubJson('/search/issues?' + query));
    const items: unknown = data?.['items'];
    if (!Array.isArray(items)) throw new MarketplaceSubmissionError('unavailable');
    const matches = items.map(asMarketplaceRecord).filter((item) => {
      const number = item?.['number'];
      return isMarketplaceId(number) && issueMatchesSubmission(item, number, submission);
    });
    if (matches.length !== 1) return undefined;
    return matches[0]?.['number'] as number;
  }

  private async _readStatuses(
    count: unknown,
    issueNumber: number,
    submission: MarketplaceSubmission,
    binding: string,
  ): Promise<NonNullable<ReturnType<typeof readMarketplaceStatus>>[]> {
    if (count === 0) return [];
    if (!isMarketplaceId(count)) throw new MarketplaceSubmissionError('unavailable');
    const lastPage = Math.ceil(count / COMMENTS_PER_PAGE);
    const statuses = new Map<
      number,
      NonNullable<ReturnType<typeof readMarketplaceStatus>>
    >();
    // Bound requests on unusually long public threads. An unavailable refresh
    // leaves the last verified status visible.
    for (
      let page = Math.max(1, lastPage - MAX_COMMENT_PAGES + 1);
      page <= lastPage;
      page++
    ) {
      const comments = await this._githubJson(
        REVIEW_API +
          '/issues/' +
          issueNumber +
          '/comments?per_page=' +
          COMMENTS_PER_PAGE +
          '&page=' +
          page,
      );
      if (!Array.isArray(comments)) throw new MarketplaceSubmissionError('unavailable');
      for (const comment of comments) {
        const parsed = readMarketplaceStatus(comment, submission, binding);
        if (parsed) statuses.set(parsed.id, parsed);
      }
    }
    if (!statuses.size && lastPage > MAX_COMMENT_PAGES)
      throw new MarketplaceSubmissionError('unavailable');
    return [...statuses.values()].sort((a, b) => a.id - b.id);
  }

  private async _sourceCommit(
    repoApi: string,
    tag: string,
    abortSignal?: AbortSignal,
  ): Promise<string> {
    const reference = await this._githubJson(
      repoApi + '/git/ref/tags/' + encodeURIComponent(tag),
      abortSignal,
    );
    let target = asMarketplaceRecord(asMarketplaceRecord(reference)?.['object']);
    for (let depth = 0; depth <= 4; depth++) {
      const sha = target?.['sha'];
      if (typeof sha !== 'string' || !SHA1.test(sha)) break;
      if (target?.['type'] === 'commit') return sha;
      if (target?.['type'] !== 'tag' || depth === 4) break;
      const annotated = await this._githubJson(repoApi + '/git/tags/' + sha, abortSignal);
      target = asMarketplaceRecord(asMarketplaceRecord(annotated)?.['object']);
    }
    throw new MarketplaceSubmissionError('previewFailed');
  }

  private async _githubJson(path: string, abortSignal?: AbortSignal): Promise<unknown> {
    try {
      const timeout = AbortSignal.timeout(15_000);
      const response = await fetch(GITHUB_API + path, {
        headers: { Accept: 'application/vnd.github+json' },
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw new MarketplaceSubmissionError(
          response.status === 404 ? 'notFound' : 'unavailable',
        );
      }
      return JSON.parse(
        new TextDecoder().decode(await readBoundedRepoResponse(response, RESPONSE_LIMIT)),
      );
    } catch (cause) {
      if (cause instanceof MarketplaceSubmissionError) throw cause;
      throw new MarketplaceSubmissionError('unavailable', { cause });
    }
  }

  private _get(nonce: string): MarketplaceSubmission {
    const submission = this.submissions().find((item) => item.nonce === nonce);
    if (!submission) throw new MarketplaceSubmissionError('notFound');
    return submission;
  }

  private _readStorage(): readonly MarketplaceSubmission[] {
    if (!this._desktop) return [];
    try {
      const data: unknown = JSON.parse(
        localStorage.getItem(MARKETPLACE_SUBMISSIONS_KEY) ?? '[]',
      );
      return Array.isArray(data) ? data.filter(isStoredMarketplaceSubmission) : [];
    } catch {
      return [];
    }
  }

  private _save(submission: MarketplaceSubmission): void {
    const all = this._submissions();
    const next = all.some((item) => item.nonce === submission.nonce)
      ? all.map((item) => (item.nonce === submission.nonce ? submission : item))
      : [submission, ...all];
    try {
      localStorage.setItem(MARKETPLACE_SUBMISSIONS_KEY, JSON.stringify(next));
    } catch (cause) {
      throw new MarketplaceSubmissionError('storage', { cause });
    }
    this._submissions.set(next);
  }

  private _assertDesktop(): void {
    if (!this._desktop) throw new MarketplaceSubmissionError('unsupported');
  }

  private _open(url: string): void {
    window.ea.openExternalUrl(url);
  }
}
