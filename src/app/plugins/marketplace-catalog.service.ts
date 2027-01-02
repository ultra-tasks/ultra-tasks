import { computed, Injectable, signal } from '@angular/core';
import { MarketplaceCatalog, MarketplaceCatalogEntry } from './marketplace-catalog.model';
import { MARKETPLACE_PUBLIC_CAPABILITY } from './marketplace-submissions.model';

const CATALOG_BASE =
  'https://raw.githubusercontent.com/ultra-tasks/ultra-tasks/marketplace-catalog/marketplace';
// 0.5.0 reads catalog.json and rejects it whole if it lists a report it doesn't know.
export const MARKETPLACE_CATALOG_URL = CATALOG_BASE + '/catalog-v2.json';
const CACHE_KEY = 'ultra-marketplace-catalog-v2';
const MAX_CATALOG_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const EMPTY_ENTRIES: readonly MarketplaceCatalogEntry[] = [];
const EMPTY_REVOCATIONS: ReadonlySet<string> = new Set();
const OWNER = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPOSITORY = /^(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i;
const PLUGIN_ID = /^[a-z0-9-]+\.[a-z0-9][a-z0-9._-]{0,100}$/;
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const COMMIT = /^[a-f\d]{40}$/;
const SHA256 = /^[a-f\d]{64}$/;
const UTC_TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value);

const isText = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' && value.length <= maxLength && value.trim().length > 0;

const isTimestamp = (value: unknown): value is string =>
  matches(value, UTC_TIMESTAMP) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export const marketplaceArtifactUrl = (sha256: string): string =>
  CATALOG_BASE + '/artifacts/' + sha256 + '.zip';

export const parseMarketplaceCatalogEntry = (
  value: unknown,
): MarketplaceCatalogEntry | null => {
  const data = asRecord(value);
  if (!data) return null;
  const {
    id,
    name,
    description,
    owner,
    repository,
    version,
    tag,
    commit,
    sha256,
    issueNumber,
    reviewedAt,
    publishedAt,
    capability,
    artifactUrl,
  } = data;
  if (
    !matches(owner, OWNER) ||
    !matches(repository, REPOSITORY) ||
    !matches(id, PLUGIN_ID) ||
    !id.startsWith(owner.toLowerCase() + '.') ||
    !isText(name, 120) ||
    !isText(description, 1000) ||
    !matches(version, VERSION) ||
    (tag !== version && tag !== 'v' + version) ||
    !matches(commit, COMMIT) ||
    !matches(sha256, SHA256) ||
    !isPositiveInteger(issueNumber) ||
    !isTimestamp(reviewedAt) ||
    !isTimestamp(publishedAt) ||
    publishedAt < reviewedAt ||
    capability !== MARKETPLACE_PUBLIC_CAPABILITY ||
    artifactUrl !== marketplaceArtifactUrl(sha256)
  ) {
    return null;
  }
  return Object.freeze({
    id,
    name,
    description,
    owner,
    repository,
    version,
    tag,
    commit,
    sha256,
    issueNumber,
    reviewedAt,
    publishedAt,
    capability,
    artifactUrl,
  });
};

const parseCatalog = (raw: string): MarketplaceCatalog | null => {
  const data = asRecord(JSON.parse(raw));
  const revision = data?.['revision'];
  const rawEntries: unknown = data?.['entries'];
  if (data?.['schemaVersion'] !== 2 || !isPositiveInteger(revision)) return null;
  if (!Array.isArray(rawEntries)) return null;
  const rawRevocations = data['revoked'] === undefined ? [] : data['revoked'];
  if (
    !Array.isArray(rawRevocations) ||
    !rawRevocations.every((digest: unknown): digest is string => matches(digest, SHA256))
  ) {
    return null;
  }

  const revoked = new Set<string>(rawRevocations);
  const ids = new Set<string>();
  const issues = new Set<number>();
  const entries: MarketplaceCatalogEntry[] = [];
  for (const rawEntry of rawEntries) {
    // A later app version may add kinds of plugins this one can't show.
    const capability = asRecord(rawEntry)?.['capability'];
    if (typeof capability === 'string' && capability !== MARKETPLACE_PUBLIC_CAPABILITY) {
      continue;
    }
    const entry = parseMarketplaceCatalogEntry(rawEntry);
    if (
      !entry ||
      ids.has(entry.id) ||
      issues.has(entry.issueNumber) ||
      revoked.has(entry.sha256)
    ) {
      return null;
    }
    ids.add(entry.id);
    issues.add(entry.issueNumber);
    entries.push(entry);
  }
  return {
    schemaVersion: 2,
    revision,
    entries: Object.freeze(entries),
    revoked: [...revoked].sort(),
  };
};

const readCatalogResponse = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Catalog response has no body');

  try {
    let bytes = 0;
    let text = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    if (Number(response.headers.get('content-length')) > MAX_CATALOG_BYTES) {
      throw new Error('Catalog exceeds size limit');
    }
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_CATALOG_BYTES) throw new Error('Catalog exceeds size limit');
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
};

/** Lists reviewed release metadata. This service never downloads or runs plugin code. */
@Injectable({ providedIn: 'root' })
export class MarketplaceCatalogService {
  private readonly _catalog = signal<MarketplaceCatalog | null>(this._readCache());
  private _pending: Promise<readonly MarketplaceCatalogEntry[] | null> | null = null;
  readonly entries = computed(() => this._catalog()?.entries ?? EMPTY_ENTRIES);
  readonly hasAcceptedCatalog = computed(() => this._catalog() !== null);
  readonly revoked = computed<ReadonlySet<string>>(() => {
    const revoked = this._catalog()?.revoked;
    return revoked?.length ? new Set(revoked) : EMPTY_REVOCATIONS;
  });

  /** A failed or stale network response leaves the last accepted catalog visible. */
  refresh(): Promise<readonly MarketplaceCatalogEntry[] | null> {
    this._pending ??= this._refresh().finally(() => {
      this._pending = null;
    });
    return this._pending;
  }

  private async _refresh(): Promise<readonly MarketplaceCatalogEntry[] | null> {
    try {
      const response = await fetch(MARKETPLACE_CATALOG_URL, {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        // The publisher bootstraps the live catalog on its first release.
        if (response.status === 404 && !this._catalog()) return EMPTY_ENTRIES;
        return null;
      }
      const parsed = parseCatalog(await readCatalogResponse(response));
      if (!parsed) return null;

      const current = this._catalog();
      const revoked = new Set([...(current?.revoked ?? []), ...(parsed.revoked ?? [])]);
      if (parsed.entries.some((entry) => revoked.has(entry.sha256))) return null;
      const next = { ...parsed, revoked: [...revoked].sort() };
      if (current) {
        if (next.revision < current.revision) return null;
        if (next.revision === current.revision) {
          return JSON.stringify(next) === JSON.stringify(current)
            ? current.entries
            : null;
        }
      }
      this._catalog.set(next);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      } catch {
        // An older persisted catalog could allow a revoked report after restart.
        // Clear it if the accepted catalog cannot be durably replaced.
        try {
          localStorage.removeItem(CACHE_KEY);
        } catch {
          // Storage may be disabled. Retain the accepted live copy for this session.
        }
      }
      return next.entries;
    } catch {
      return null;
    }
  }

  private _readCache(): MarketplaceCatalog | null {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw && raw.length <= MAX_CATALOG_BYTES ? parseCatalog(raw) : null;
    } catch {
      return null;
    }
  }
}
