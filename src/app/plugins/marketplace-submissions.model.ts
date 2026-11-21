import type { MarketplaceSummaryManifest } from './marketplace-summary';
import type { RepoPluginRelease } from './repo-plugin-release.service';

export const MARKETPLACE_GITHUB_REPO = 'ultra-tasks/ultra-tasks';
export const MARKETPLACE_REVIEW_URL = 'https://github.com/' + MARKETPLACE_GITHUB_REPO;
export const MARKETPLACE_SUBMISSIONS_KEY = 'marketplace-submissions-v1';
export const MARKETPLACE_PUBLIC_CAPABILITY = 'selected-tasks-summary';

export type MarketplaceSubmissionPhase =
  | 'awaiting-issue'
  | 'checking'
  | 'review'
  | 'changes'
  | 'approved'
  | 'publishing'
  | 'published'
  | 'revoked'
  | 'closed';

export interface MarketplaceSubmissionActivity {
  readonly phase: MarketplaceSubmissionPhase;
  readonly date: string;
  readonly message?: string;
  readonly reviewer?: string;
}

export interface MarketplaceSubmissionPreview {
  readonly manifest: MarketplaceSummaryManifest;
  readonly release: Readonly<RepoPluginRelease>;
  readonly license: string;
  readonly sourceCommit: string;
}

/** The same exact release is bound to the issue, approval, and public ZIP. */
export interface MarketplaceSubmissionIdentity {
  readonly nonce: string;
  readonly releaseUrl: string;
  readonly pluginId: string;
  readonly version: string;
  readonly repositoryId: number;
  readonly ownerId: number;
  readonly releaseId: number;
  readonly assetId: number;
  readonly sourceCommit: string;
  readonly sha256: string;
}

export interface MarketplaceSubmission extends MarketplaceSubmissionIdentity {
  readonly name: string;
  readonly description: string;
  readonly owner: string;
  readonly repository: string;
  readonly license: string;
  readonly permissions?: readonly string[];
  readonly allowedHosts?: readonly string[];
  readonly draftNotes?: string;
  readonly createdAt: string;
  readonly phase: MarketplaceSubmissionPhase;
  readonly issueNumber?: number;
  readonly issueUrl?: string;
  readonly message?: string;
  readonly reviewer?: string;
  readonly activity: readonly MarketplaceSubmissionActivity[];
  readonly reviewCommentId?: number;
  readonly publishRequested?: boolean;
  readonly live?: boolean;
}

export type MarketplaceSubmissionFailure =
  | 'invalidRelease'
  | 'previewFailed'
  | 'unsupported'
  | 'invalidDetails'
  | 'duplicate'
  | 'invalidIssue'
  | 'notFound'
  | 'unavailable'
  | 'storage'
  | 'clipboard'
  | 'notApproved';

export class MarketplaceSubmissionError extends Error {
  override readonly name = 'MarketplaceSubmissionError';

  constructor(
    readonly reason: MarketplaceSubmissionFailure,
    options?: ErrorOptions,
  ) {
    super(reason, options);
  }
}

const SUBMISSION_MARKER = 'ultra-tasks-marketplace-submission:v1';
const STATUS_MARKER = 'ultra-tasks-marketplace-status:v1';
const BOT_PHASES: readonly MarketplaceSubmissionPhase[] = [
  'checking',
  'review',
  'changes',
  'approved',
  'publishing',
  'published',
];
const EXACT_FIELDS = [
  'nonce',
  'releaseUrl',
  'pluginId',
  'version',
  'repositoryId',
  'ownerId',
  'releaseId',
  'assetId',
  'sourceCommit',
  'sha256',
] as const satisfies readonly (keyof MarketplaceSubmissionIdentity)[];
const STATUS_FIELDS = ['nonce', 'pluginId', 'version', 'sourceCommit', 'sha256'] as const;

export const asMarketplaceRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const isMarketplaceId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

const readMarker = (body: unknown, name: string): Record<string, unknown> | null => {
  if (typeof body !== 'string') return null;
  const normalized = body.replace(/\r\n/g, '\n');
  const marker = '<!-- ' + name + '\n';
  const lines = normalized.split('\n');
  const start = lines.indexOf(marker.trimEnd());
  if (start === -1 || start !== lines.lastIndexOf(marker.trimEnd())) return null;
  const end = lines.indexOf('-->', start + 1);
  if (end === -1) return null;
  try {
    return asMarketplaceRecord(JSON.parse(lines.slice(start + 1, end).join('\n')));
  } catch {
    return null;
  }
};

export const marketplaceIssueUrl = (number: number): string =>
  MARKETPLACE_REVIEW_URL + '/issues/' + number;

export const parseMarketplaceIssueNumber = (raw: string): number => {
  const number =
    /^https:\/\/github\.com\/ultra-tasks\/ultra-tasks\/issues\/([1-9]\d{0,14})\/?$/i.exec(
      raw.trim(),
    )?.[1];
  if (!number || !isMarketplaceId(Number(number))) {
    throw new MarketplaceSubmissionError('invalidIssue');
  }
  return Number(number);
};

export const makeMarketplaceIssueDraft = (
  identity: MarketplaceSubmissionIdentity,
  smokeTest: string,
  license: string,
): string => {
  const exact = Object.fromEntries(EXACT_FIELDS.map((key) => [key, identity[key]]));
  const payload = JSON.stringify({ ...exact, smokeTest, authorHasPermission: true })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
  const body = [
    'Public Marketplace release review',
    '',
    'Submission ID: ' + identity.nonce,
    'Release: ' + identity.releaseUrl,
    'License: ' + license,
    '',
    'I own this repository or have permission to submit it.',
    '',
    'Steps for the reviewer:',
    '',
    ...smokeTest.split(/\r?\n/).map((line) => '    ' + line),
    '',
    '<!-- ' + SUBMISSION_MARKER,
    payload,
    '-->',
  ].join('\n');
  const url = new URL(MARKETPLACE_REVIEW_URL + '/issues/new');
  url.search = new URLSearchParams({
    template: 'marketplace_release.md',
    title: '[Marketplace] ' + identity.pluginId + ' ' + identity.version,
    body,
  }).toString();
  if (!smokeTest || smokeTest.length > 600 || url.href.length > 7600) {
    throw new MarketplaceSubmissionError('invalidDetails');
  }
  return url.href;
};

export const issueMatchesSubmission = (
  issue: Record<string, unknown> | null,
  number: number,
  submission: MarketplaceSubmissionIdentity,
): boolean => !!matchingIssuePayload(issue, number, submission);

const matchingIssuePayload = (
  issue: Record<string, unknown> | null,
  number: number,
  submission: MarketplaceSubmissionIdentity,
): Record<string, unknown> | null => {
  if (
    !issue ||
    issue['number'] !== number ||
    issue['html_url'] !== marketplaceIssueUrl(number) ||
    issue['pull_request']
  )
    return null;
  const payload = readMarker(issue['body'], SUBMISSION_MARKER);
  return payload &&
    typeof payload['smokeTest'] === 'string' &&
    payload['smokeTest'].trim() &&
    payload['smokeTest'].length <= 600 &&
    payload['authorHasPermission'] === true &&
    EXACT_FIELDS.every((field) => payload[field] === submission[field])
    ? payload
    : null;
};

/** Match the workflow's normalization before trusting a status for the issue. */
export const marketplaceReviewBinding = async (
  issue: Record<string, unknown> | null,
  number: number,
  submission: MarketplaceSubmission,
): Promise<string> => {
  const payload = matchingIssuePayload(issue, number, submission);
  if (!payload) throw new MarketplaceSubmissionError('invalidIssue');
  const normalized = {
    ...Object.fromEntries(EXACT_FIELDS.map((field) => [field, submission[field]])),
    smokeTest: payload['smokeTest'],
    authorHasPermission: true,
    owner: submission.owner,
    repository: submission.repository,
    tag: submission.releaseUrl.split('/').at(-1),
  };
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(normalized)),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
};

export const readMarketplaceStatus = (
  comment: unknown,
  submission: MarketplaceSubmissionIdentity,
  binding: string,
): (MarketplaceSubmissionActivity & { id: number }) | null => {
  const record = asMarketplaceRecord(comment);
  const user = asMarketplaceRecord(record?.['user']);
  if (
    user?.['login'] !== 'github-actions[bot]' ||
    user['type'] !== 'Bot' ||
    user['id'] !== 41898282
  )
    return null;
  const status = readMarker(record?.['body'], STATUS_MARKER);
  const phase = status?.['phase'] as MarketplaceSubmissionPhase | undefined;
  const date = record?.['created_at'];
  const id = record?.['id'];
  if (
    !status ||
    !phase ||
    !BOT_PHASES.includes(phase) ||
    status['binding'] !== binding ||
    !STATUS_FIELDS.every((field) => status[field] === submission[field]) ||
    !isDate(date) ||
    !isMarketplaceId(id)
  )
    return null;
  return {
    phase,
    id,
    date,
    message:
      typeof status['message'] === 'string'
        ? status['message'].slice(0, 1600)
        : undefined,
    reviewer:
      typeof status['reviewer'] === 'string'
        ? status['reviewer'].slice(0, 39)
        : undefined,
  };
};

/** Local records may predate a status addition or be edited outside the app. */
export const isStoredMarketplaceSubmission = (
  value: unknown,
): value is MarketplaceSubmission => {
  const data = asMarketplaceRecord(value);
  if (!data) return false;
  const {
    nonce,
    sha256,
    sourceCommit,
    issueNumber,
    issueUrl,
    createdAt,
    phase,
    activity,
  } = data;
  return (
    EXACT_FIELDS.every((field) =>
      field.endsWith('Id') && field !== 'pluginId'
        ? isMarketplaceId(data[field])
        : typeof data[field] === 'string',
    ) &&
    ['name', 'description', 'owner', 'repository', 'license'].every(
      (field) => typeof data[field] === 'string',
    ) &&
    typeof nonce === 'string' &&
    /^[a-f0-9]{32}$/.test(nonce) &&
    typeof sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(sha256) &&
    typeof sourceCommit === 'string' &&
    /^[a-f0-9]{40}$/.test(sourceCommit) &&
    (issueNumber === undefined
      ? issueUrl === undefined
      : isMarketplaceId(issueNumber) && issueUrl === marketplaceIssueUrl(issueNumber)) &&
    isDate(createdAt) &&
    [...BOT_PHASES, 'awaiting-issue', 'revoked', 'closed'].includes(
      phase as MarketplaceSubmissionPhase,
    ) &&
    Array.isArray(activity) &&
    activity.every((item) => typeof item?.phase === 'string' && isDate(item.date))
  );
};
