import { computed, inject, Injectable, signal } from '@angular/core';
import { IS_ELECTRON_TOKEN } from '../app.constants';
import { MarketplaceCatalogEntry } from './marketplace-catalog.model';
import {
  marketplaceArtifactUrl,
  MarketplaceCatalogService,
  parseMarketplaceCatalogEntry,
} from './marketplace-catalog.service';
import {
  MarketplaceSummaryDefinition,
  MarketplaceSummaryLabels,
  MarketplaceSummaryTask,
  parseMarketplaceSummaryDefinition,
  readMarketplaceSummaryPackage,
  renderMarketplaceSummary,
} from './marketplace-summary';
import { MAX_PLUGIN_ZIP_SIZE } from './plugin.const';
import { readBoundedRepoResponse } from './repo-plugin-release.service';
import { compareVersions } from './util/community-plugin.util';

const STORAGE_KEY = 'ultra-marketplace-installations-v1';
const FETCH_TIMEOUT_MS = 15_000;

export interface MarketplaceInstallation {
  readonly entry: MarketplaceCatalogEntry;
  readonly definition: MarketplaceSummaryDefinition;
  readonly enabled: boolean;
}

type InstallationFailure =
  | 'unavailable'
  | 'stale'
  | 'revoked'
  | 'invalidPackage'
  | 'storage'
  | 'notInstalled'
  | 'disabled'
  | 'unsupported';

export class MarketplaceInstallationError extends Error {
  override readonly name = 'MarketplaceInstallationError';

  constructor(
    readonly reason: InstallationFailure,
    options?: ErrorOptions,
  ) {
    super(reason, options);
  }
}

const sameRelease = (a: MarketplaceCatalogEntry, b: MarketplaceCatalogEntry): boolean =>
  a.id === b.id &&
  a.version === b.version &&
  a.sha256 === b.sha256 &&
  a.issueNumber === b.issueNumber &&
  a.commit === b.commit;

/** Keeps reviewed desktop reports and their approvals separate from JavaScript plugins. */
@Injectable({ providedIn: 'root' })
export class MarketplaceInstallationsService {
  private readonly _desktop = inject(IS_ELECTRON_TOKEN);
  private readonly _catalog = inject(MarketplaceCatalogService);
  private readonly _installed = signal(this._readStorage());
  readonly installations = this._installed.asReadonly();
  readonly revoked = this._catalog.revoked;
  readonly runnable = computed(() =>
    this._catalog.hasAcceptedCatalog()
      ? this.installations().filter(
          ({ enabled, entry }) => enabled && !this.revoked().has(entry.sha256),
        )
      : [],
  );

  install(
    entry: MarketplaceCatalogEntry,
    abortSignal?: AbortSignal,
  ): Promise<MarketplaceInstallation> {
    return this._accept(entry, undefined, abortSignal);
  }

  update(
    entry: MarketplaceCatalogEntry,
    fromSha256: string,
    abortSignal?: AbortSignal,
  ): Promise<MarketplaceInstallation> {
    return this._accept(entry, fromSha256, abortSignal);
  }

  setEnabled(id: string, enabled: boolean): void {
    this._assertDesktop();
    const previous = this._find(id);
    if (!previous) throw new MarketplaceInstallationError('notInstalled');
    if (enabled) this._assertAllowed(previous.entry.sha256);
    if (enabled === previous.enabled) return;
    this._replace(id, Object.freeze({ ...previous, enabled }));
  }

  remove(id: string): void {
    this._assertDesktop();
    if (this._find(id)) this._replace(id);
  }

  render(
    id: string,
    selectedTasks: readonly MarketplaceSummaryTask[],
    labels?: MarketplaceSummaryLabels,
  ): string {
    this._assertDesktop();
    const installed = this._find(id);
    if (!installed) throw new MarketplaceInstallationError('notInstalled');
    this._assertAllowed(installed.entry.sha256);
    if (!installed.enabled) throw new MarketplaceInstallationError('disabled');
    return renderMarketplaceSummary(installed.definition, selectedTasks, labels);
  }

  private async _accept(
    entry: MarketplaceCatalogEntry,
    fromSha256: string | undefined,
    abortSignal?: AbortSignal,
  ): Promise<MarketplaceInstallation> {
    this._assertDesktop();
    abortSignal?.throwIfAborted();
    const requested = parseMarketplaceCatalogEntry(entry);
    if (!requested) throw new MarketplaceInstallationError('stale');
    this._assertPrevious(requested, fromSha256);
    if (this.revoked().has(requested.sha256))
      throw new MarketplaceInstallationError('revoked');

    const latest = await this._catalog.refresh();
    abortSignal?.throwIfAborted();
    if (!latest) throw new MarketplaceInstallationError('unavailable');
    this._assertAllowed(requested.sha256);
    const reviewed = latest.find((release) => sameRelease(release, requested));
    if (!reviewed) throw new MarketplaceInstallationError('stale');

    const file = await this._download(reviewed.sha256, abortSignal);
    let summary: Awaited<ReturnType<typeof readMarketplaceSummaryPackage>>;
    try {
      summary = await readMarketplaceSummaryPackage(file, reviewed.sha256);
    } catch (cause) {
      throw new MarketplaceInstallationError('invalidPackage', { cause });
    }
    abortSignal?.throwIfAborted();
    if (
      summary.manifest.id !== reviewed.id ||
      summary.manifest.version !== reviewed.version
    ) {
      throw new MarketplaceInstallationError('invalidPackage');
    }

    // A concurrent removal, update, or revocation invalidates the old decision.
    this._assertAllowed(reviewed.sha256);
    if (!this._catalog.entries().some((release) => sameRelease(release, reviewed))) {
      throw new MarketplaceInstallationError('stale');
    }
    const previous = this._assertPrevious(reviewed, fromSha256);
    const accepted = Object.freeze({
      entry: reviewed,
      definition: summary.definition,
      enabled: previous?.enabled ?? false,
    });
    this._replace(reviewed.id, accepted);
    return accepted;
  }

  private async _download(sha256: string, abortSignal?: AbortSignal): Promise<File> {
    const url = marketplaceArtifactUrl(sha256);
    try {
      const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
      const response = await fetch(url, {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
      });
      if (!response.ok || (response.url && response.url !== url)) {
        void response.body?.cancel().catch(() => undefined);
        throw new MarketplaceInstallationError('unavailable');
      }
      const bytes = await readBoundedRepoResponse(response, MAX_PLUGIN_ZIP_SIZE);
      return new File([bytes], 'plugin.zip', { type: 'application/zip' });
    } catch (cause) {
      abortSignal?.throwIfAborted();
      if (cause instanceof MarketplaceInstallationError) throw cause;
      throw new MarketplaceInstallationError('unavailable', { cause });
    }
  }

  private _assertPrevious(
    entry: MarketplaceCatalogEntry,
    fromSha256: string | undefined,
  ): MarketplaceInstallation | undefined {
    const previous = this._find(entry.id);
    if (fromSha256 === undefined) {
      if (previous) throw new MarketplaceInstallationError('stale');
    } else if (
      !previous ||
      previous.entry.sha256 !== fromSha256 ||
      compareVersions(entry.version, previous.entry.version) !== 1
    ) {
      throw new MarketplaceInstallationError('stale');
    }
    return previous;
  }

  private _assertDesktop(): void {
    if (!this._desktop) throw new MarketplaceInstallationError('unsupported');
  }

  private _assertAllowed(sha256: string): void {
    if (this.revoked().has(sha256)) throw new MarketplaceInstallationError('revoked');
    if (!this._catalog.hasAcceptedCatalog()) {
      throw new MarketplaceInstallationError('unavailable');
    }
  }

  private _find(id: string): MarketplaceInstallation | undefined {
    return this.installations().find((installation) => installation.entry.id === id);
  }

  private _replace(id: string, received?: MarketplaceInstallation): void {
    const previous = this.installations();
    const next = previous.filter((installation) => installation.entry.id !== id);
    if (received) {
      const index = previous.findIndex((installation) => installation.entry.id === id);
      next.splice(index === -1 ? next.length : index, 0, received);
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (cause) {
      throw new MarketplaceInstallationError('storage', { cause });
    }
    this._installed.set(Object.freeze(next));
  }

  private _readStorage(): readonly MarketplaceInstallation[] {
    if (!this._desktop) return [];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      if (!Array.isArray(saved)) return [];
      const knownIds = new Set<string>();
      const installed: MarketplaceInstallation[] = [];
      for (const item of saved) {
        const entry = parseMarketplaceCatalogEntry(item?.entry);
        if (!entry || knownIds.has(entry.id) || typeof item.enabled !== 'boolean') {
          continue;
        }
        try {
          const definition = parseMarketplaceSummaryDefinition(item.definition);
          installed.push(Object.freeze({ entry, definition, enabled: item.enabled }));
          knownIds.add(entry.id);
        } catch {
          // An invalid local report cannot run. Keep other records available.
        }
      }
      return Object.freeze(installed);
    } catch {
      return [];
    }
  }
}
