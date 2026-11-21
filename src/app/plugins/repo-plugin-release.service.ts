import { Injectable } from '@angular/core';
import { MAX_PLUGIN_ZIP_SIZE } from './plugin.const';

const GITHUB = 'https://github.com';
const GITHUB_API = 'https://api.github.com';
const GITHUB_DOWNLOAD_ORIGINS = new Set([
  GITHUB,
  'https://release-assets.githubusercontent.com',
  'https://objects.githubusercontent.com',
]);
const OWNER_PATTERN = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPO_PATTERN = /^(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i;
const TAG_PATTERN = /^[a-z\d_.+-]+(?:\/[a-z\d_.+-]+)*$/i;
const DIGEST_PATTERN = /^sha256:([a-f\d]{64})$/i;
const ARCHIVE_NAME = 'plugin.zip';
const METADATA_SIZE_LIMIT = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

/** The GitHub identities and exact archive previewed before a local approval. */
export interface RepoPluginRelease {
  readonly repositoryId: number;
  readonly ownerId: number;
  readonly owner: string;
  readonly repository: string;
  readonly repositoryUrl: string;
  readonly releaseId: number;
  readonly assetId: number;
  readonly tag: string;
  readonly notes: string;
  readonly sha256: string;
  readonly size: number;
}

export type RepoPluginReleaseFailure =
  | 'invalidUrl'
  | 'unavailable'
  | 'missingRelease'
  | 'missingArchive'
  | 'tooLarge'
  | 'verification'
  | 'download';

export class RepoPluginReleaseError extends Error {
  override name = 'RepoPluginReleaseError';

  constructor(readonly reason: RepoPluginReleaseFailure) {
    super(reason);
  }
}

interface GitHubRepoUrl {
  owner: string;
  repository: string;
  tag?: string;
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

const isOwner = (value: unknown): value is string =>
  typeof value === 'string' && OWNER_PATTERN.test(value);

const isRepository = (value: unknown): value is string =>
  typeof value === 'string' && REPO_PATTERN.test(value);

const isTag = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 128 &&
  TAG_PATTERN.test(value) &&
  !value.split('/').some((part) => part === '.' || part === '..');

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const parseRepoUrl = (raw: string): GitHubRepoUrl => {
  try {
    const url = new URL(raw.trim());
    if (
      url.origin === GITHUB &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    ) {
      const parts = url.pathname.replace(/\/$/, '').slice(1).split('/');
      const [owner, repo, section, kind, ...tagParts] = parts;
      const repository = parts.length === 2 ? repo?.replace(/\.git$/i, '') : repo;
      if (isOwner(owner) && isRepository(repository)) {
        if (parts.length === 2) {
          return { owner, repository };
        }
        if (section === 'releases' && kind === 'tag') {
          const tag = decodeURIComponent(tagParts.join('/'));
          if (isTag(tag)) {
            return { owner, repository, tag };
          }
        }
      }
    }
  } catch {
    // Malformed URLs and percent escapes are rejected before making network requests.
  }
  throw new RepoPluginReleaseError('invalidUrl');
};

const archivePath = (tag: string): string =>
  '/releases/download/' +
  tag.split('/').map(encodeURIComponent).join('/') +
  '/' +
  ARCHIVE_NAME;

export const readBoundedRepoResponse = async (
  response: Response,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> => {
  if (!response.body) {
    throw new RepoPluginReleaseError('download');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get('content-length')) > limit) {
      throw new RepoPluginReleaseError('tooLarge');
    }
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        throw new RepoPluginReleaseError('tooLarge');
      }
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
};

const requestSignal = (signal?: AbortSignal): AbortSignal => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
};

@Injectable({ providedIn: 'root' })
export class RepoPluginReleaseService {
  /** Resolve a public GitHub release without sending credentials or downloading plugin code. */
  async resolve(raw: string, signal?: AbortSignal): Promise<RepoPluginRelease> {
    const requested = parseRepoUrl(raw);
    const repoData = asRecord(
      await this._getMetadata(
        '/repos/' + requested.owner + '/' + requested.repository,
        'unavailable',
        signal,
      ),
    );
    const owner = asRecord(repoData?.['owner']);
    const repositoryId = repoData?.['id'];
    const ownerId = owner?.['id'];
    const ownerName = owner?.['login'];
    const repository = repoData?.['name'];
    if (
      repoData?.['private'] !== false ||
      !isId(repositoryId) ||
      !isId(ownerId) ||
      !isOwner(ownerName) ||
      !isRepository(repository) ||
      ownerName.toLowerCase() !== requested.owner.toLowerCase() ||
      repository.toLowerCase() !== requested.repository.toLowerCase()
    ) {
      throw new RepoPluginReleaseError('unavailable');
    }

    const fullName = ownerName + '/' + repository;
    const suffix = requested.tag ? 'tags/' + encodeURIComponent(requested.tag) : 'latest';
    const release = asRecord(
      await this._getMetadata(
        '/repos/' + fullName + '/releases/' + suffix,
        'missingRelease',
        signal,
      ),
    );
    const releaseId = release?.['id'];
    const tag = release?.['tag_name'];
    if (
      !isId(releaseId) ||
      !isTag(tag) ||
      release?.['draft'] !== false ||
      release?.['prerelease'] !== false ||
      (requested.tag && requested.tag !== tag)
    ) {
      throw new RepoPluginReleaseError('missingRelease');
    }

    const assets: unknown = release?.['assets'];
    const archives: Record<string, unknown>[] = (Array.isArray(assets) ? assets : [])
      .map(asRecord)
      .filter(
        (asset): asset is Record<string, unknown> => asset?.['name'] === ARCHIVE_NAME,
      );
    if (archives.length !== 1 || archives[0]['state'] !== 'uploaded') {
      throw new RepoPluginReleaseError('missingArchive');
    }
    const archive = archives[0];
    const assetId = archive['id'];
    const size = archive['size'];
    const digest = archive['digest'];
    const repositoryUrl = GITHUB + '/' + fullName;
    const sha256 =
      typeof digest === 'string' ? DIGEST_PATTERN.exec(digest)?.[1] : undefined;
    if (
      !isId(assetId) ||
      !isId(size) ||
      !sha256 ||
      !this._isArchiveUrl(archive['browser_download_url'], fullName, tag)
    ) {
      throw new RepoPluginReleaseError('verification');
    }
    if (size > MAX_PLUGIN_ZIP_SIZE) {
      throw new RepoPluginReleaseError('tooLarge');
    }
    const notes = release?.['body'];
    return {
      repositoryId,
      ownerId,
      owner: ownerName,
      repository,
      repositoryUrl,
      releaseId,
      assetId,
      tag,
      notes: typeof notes === 'string' ? notes : '',
      sha256: sha256.toLowerCase(),
      size,
    };
  }

  /** Follow public release redirects, then verify the ZIP against the advertised digest. */
  async download(release: RepoPluginRelease, signal?: AbortSignal): Promise<File> {
    const { owner, repository, tag, size, sha256 } = release;
    if (
      !isOwner(owner) ||
      !isRepository(repository) ||
      !isTag(tag) ||
      !isId(size) ||
      !/^[a-f\d]{64}$/.test(sha256)
    ) {
      throw new RepoPluginReleaseError('verification');
    }
    if (size > MAX_PLUGIN_ZIP_SIZE) {
      throw new RepoPluginReleaseError('tooLarge');
    }
    try {
      const response = await fetch(
        GITHUB + '/' + owner + '/' + repository + archivePath(tag),
        {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: requestSignal(signal),
        },
      );
      if (!response.ok || response.status !== 200) {
        void response.body?.cancel().catch(() => undefined);
        throw new RepoPluginReleaseError('download');
      }
      if (!GITHUB_DOWNLOAD_ORIGINS.has(new URL(response.url).origin)) {
        void response.body?.cancel().catch(() => undefined);
        throw new RepoPluginReleaseError('verification');
      }
      // Bound the stream by GitHub's advertised size even if Content-Length is missing.
      const bytes = await readBoundedRepoResponse(response, size);
      const actual = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('');
      if (bytes.byteLength !== size || actual !== sha256) {
        throw new RepoPluginReleaseError('verification');
      }
      return new File([bytes], ARCHIVE_NAME, { type: 'application/zip' });
    } catch (error) {
      if (error instanceof RepoPluginReleaseError) throw error;
      throw new RepoPluginReleaseError('download');
    }
  }

  private async _getMetadata(
    path: string,
    notFound: 'unavailable' | 'missingRelease',
    signal?: AbortSignal,
  ): Promise<unknown> {
    try {
      const response = await fetch(GITHUB_API + path, {
        headers: { Accept: 'application/vnd.github+json' },
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: requestSignal(signal),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw new RepoPluginReleaseError(
          response.status === 404 ? notFound : 'unavailable',
        );
      }
      return JSON.parse(
        new TextDecoder().decode(
          await readBoundedRepoResponse(response, METADATA_SIZE_LIMIT),
        ),
      );
    } catch (error) {
      if (error instanceof RepoPluginReleaseError) throw error;
      throw new RepoPluginReleaseError('unavailable');
    }
  }

  private _isArchiveUrl(url: unknown, fullName: string, tag: string): boolean {
    if (typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      const [owner, repo, ...path] = decodeURIComponent(parsed.pathname)
        .slice(1)
        .split('/');
      return (
        parsed.origin === GITHUB &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash &&
        (owner + '/' + repo).toLowerCase() === fullName.toLowerCase() &&
        path.join('/') === 'releases/download/' + tag + '/' + ARCHIVE_NAME
      );
    } catch {
      return false;
    }
  }
}
