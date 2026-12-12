/** Exact public desktop release listed by the maintainer-controlled catalog. */
export interface MarketplaceCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly owner: string;
  readonly repository: string;
  readonly version: string;
  readonly tag: string;
  readonly commit: string;
  readonly sha256: string;
  readonly issueNumber: number;
  readonly reviewedAt: string;
  readonly publishedAt: string;
  readonly capability: 'selected-tasks-summary';
  readonly artifactUrl: string;
}

export interface MarketplaceCatalog {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly entries: readonly MarketplaceCatalogEntry[];
  readonly revoked?: readonly string[];
}
