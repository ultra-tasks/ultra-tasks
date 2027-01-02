import type { MARKETPLACE_PUBLIC_CAPABILITY } from './marketplace-submissions.model';

/** Exact public release listed by the maintainer-controlled catalog. */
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
  readonly capability: typeof MARKETPLACE_PUBLIC_CAPABILITY;
  readonly artifactUrl: string;
}

export interface MarketplaceCatalog {
  readonly schemaVersion: 2;
  readonly revision: number;
  readonly entries: readonly MarketplaceCatalogEntry[];
  readonly revoked?: readonly string[];
}

/** Ultra Tasks publishes these itself, so nobody independent reviewed them. */
export const isOfficialEntry = ({
  owner,
}: Pick<MarketplaceCatalogEntry, 'owner'>): boolean =>
  owner.toLowerCase() === 'ultra-tasks';
