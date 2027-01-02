const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

const REPOSITORY = 'ultra-tasks/ultra-tasks';
const CAPABILITY = 'task-report';
const MAX_ZIP_BYTES = 10 * 1024 * 1024;
const MAX_MEMBER_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const SOURCE_FILES = ['manifest.json', 'summary.json'];
const MANIFEST_KEYS = new Set([
  'id',
  'name',
  'description',
  'version',
  'manifestVersion',
  'hooks',
  'permissions',
  'ultraTasks',
  'minSupVersion',
  'type',
]);
const CAPABILITY_KEYS = new Set(['formatVersion', 'apiVersion', 'publicCapability']);
const REPORT_KEYS = ['schemaVersion', 'heading', 'period', 'format', 'sections'];
const SECTION_KEYS = ['title', 'tasks', 'rows', 'columns', 'layout', 'totals'];
const PERIODS = [
  'today',
  'yesterday',
  'lastWorkday',
  'thisWeek',
  'lastWeek',
  'thisMonth',
  'lastMonth',
  'all',
];
const FORMATS = ['markdown', 'csv'];
const TASK_FILTERS = ['all', 'worked', 'done', 'planned', 'open'];
const ROWS = ['task', 'day', 'project'];
const LAYOUTS = ['table', 'list'];
const COLUMNS = [
  'date',
  'title',
  'project',
  'tags',
  'due',
  'done',
  'estimate',
  'tracked',
];
const PROJECT_COLUMNS = ['project', 'estimate', 'tracked'];
const MAX_SECTIONS = 6;
const GITHUB_API = 'https://api.github.com';
const GITHUB_DOWNLOAD_ORIGINS = new Set([
  'https://github.com',
  'https://objects.githubusercontent.com',
  'https://release-assets.githubusercontent.com',
]);
const NONCE = /^[0-9a-f]{32}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const OWNER = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
const REPO = /^(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i;
const VERSION = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const PLUGIN_ID = /^[a-z0-9-]+\.[a-z0-9][a-z0-9._-]{0,100}$/;
const SUBMISSION_MARKER = 'ultra-tasks-marketplace-submission:v1';
const STATUS_MARKER = 'ultra-tasks-marketplace-status:v1';

class MarketplaceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MarketplaceError';
  }
}

class GitHubError extends Error {
  constructor(status) {
    super('GitHub returned HTTP ' + status);
    this.status = status;
  }
}

const isId = (value) => Number.isSafeInteger(value) && value > 0;
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value);

function parseMarker(body, marker) {
  if (typeof body !== 'string' || body.length > 65_536) return null;
  const opener = '<!-- ' + marker;
  const lines = body.replaceAll('\r\n', '\n').split('\n');
  const start = lines.indexOf(opener);
  if (start === -1 || start !== lines.lastIndexOf(opener)) return null;
  const end = lines.indexOf('-->', start + 1);
  if (end === -1) return null;
  try {
    const markerData = JSON.parse(lines.slice(start + 1, end).join('\n'));
    return isRecord(markerData) ? markerData : null;
  } catch {
    return null;
  }
}

function encodeMarker(marker, data) {
  const json = JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return '<!-- ' + marker + '\n' + json + '\n-->';
}

function parseSubmission(body) {
  const data = parseMarker(body, SUBMISSION_MARKER);
  if (!isRecord(data) || typeof data.releaseUrl !== 'string') return null;
  const release =
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/tag\/(v?[^/]+)$/.exec(
      data.releaseUrl,
    );
  if (!release) return null;
  const [, owner, repository, tag] = release;
  const releaseVersion = tag.replace(/^v/, '');
  if (
    !OWNER.test(owner) ||
    !REPO.test(repository) ||
    !VERSION.test(releaseVersion) ||
    !matches(NONCE, data.nonce) ||
    !matches(PLUGIN_ID, data.pluginId) ||
    !data.pluginId.startsWith(owner.toLowerCase() + '.') ||
    data.version !== releaseVersion ||
    ![data.repositoryId, data.ownerId, data.releaseId, data.assetId].every(isId) ||
    !matches(COMMIT, data.sourceCommit) ||
    !matches(DIGEST, data.sha256) ||
    typeof data.smokeTest !== 'string' ||
    !data.smokeTest.trim() ||
    data.smokeTest.length > 600 ||
    data.authorHasPermission !== true
  ) {
    return null;
  }
  // Select known values and fix their order so GitHub Markdown and unrelated
  // JSON fields cannot change what a reviewer authorizes.
  return {
    nonce: data.nonce,
    releaseUrl: data.releaseUrl,
    pluginId: data.pluginId,
    version: data.version,
    repositoryId: data.repositoryId,
    ownerId: data.ownerId,
    releaseId: data.releaseId,
    assetId: data.assetId,
    sourceCommit: data.sourceCommit,
    sha256: data.sha256,
    smokeTest: data.smokeTest,
    authorHasPermission: true,
    owner,
    repository,
    tag,
  };
}

async function boundedBody(response, limit) {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new MarketplaceError(
      'The release response is larger than the supported limit.',
    );
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) {
      throw new MarketplaceError(
        'The release response is larger than the supported limit.',
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function githubApi(token, fetchFn = fetch) {
  return async (
    path,
    {
      method = 'GET',
      body,
      allowMissing = false,
      accept = 'application/vnd.github+json',
    } = {},
  ) => {
    const url = new URL(GITHUB_API + path);
    if (url.origin !== GITHUB_API || !path.startsWith('/'))
      throw new Error('Invalid API path');
    const headers = {
      Accept: accept,
      'User-Agent': 'Ultra-Tasks-Marketplace-Workflow',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetchFn(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (allowMissing && response.status === 404) return null;
      throw new GitHubError(response.status);
    }
    return response.status === 204
      ? null
      : JSON.parse(await boundedBody(response, MAX_RESPONSE_BYTES));
  };
}

function inspectSummaryArchive(zip) {
  try {
    const output = execFileSync(
      process.env.MARKETPLACE_PYTHON || 'python3',
      [join(__dirname, 'inspect-marketplace-zip.py')],
      {
        encoding: 'utf8',
        input: zip,
        maxBuffer: 200 * 1024,
        timeout: 15_000,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    return JSON.parse(output);
  } catch {
    throw new MarketplaceError(
      'The ZIP must contain only bounded, valid manifest.json and summary.json files.',
    );
  }
}

function validateManifest(manifest, submission) {
  const config = manifest?.ultraTasks;
  const name = manifest?.name;
  const description = manifest?.description;
  if (
    !isRecord(manifest) ||
    Object.keys(manifest).some((key) => !MANIFEST_KEYS.has(key)) ||
    manifest.id !== submission.pluginId ||
    manifest.version !== submission.version ||
    manifest.manifestVersion !== 1 ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 80 ||
    typeof description !== 'string' ||
    !description.trim() ||
    description.trim().length > 500 ||
    !isRecord(config) ||
    Object.keys(config).some((key) => !CAPABILITY_KEYS.has(key)) ||
    config?.formatVersion !== 1 ||
    config?.apiVersion !== 1 ||
    config?.publicCapability !== CAPABILITY ||
    !Array.isArray(manifest.hooks) ||
    manifest.hooks.length !== 0 ||
    !Array.isArray(manifest.permissions) ||
    manifest.permissions.length !== 0 ||
    (manifest.minSupVersion !== undefined &&
      typeof manifest.minSupVersion !== 'string') ||
    (manifest.type !== undefined && manifest.type !== 'standard')
  ) {
    throw new MarketplaceError('The manifest does not match the task-report format.');
  }
  return { name: name.trim(), description: description.trim() };
}

const hasExactKeys = (data, keys) =>
  isRecord(data) &&
  Object.keys(data).length === keys.length &&
  keys.every((key) => Object.hasOwn(data, key));
const isReportText = (value) =>
  typeof value === 'string' && !!value && value === value.trim() && value.length <= 120;

function isReportSection(section) {
  if (!hasExactKeys(section, SECTION_KEYS)) return false;
  const { title, tasks, rows, columns, layout, totals } = section;
  return (
    isReportText(title) &&
    TASK_FILTERS.includes(tasks) &&
    ROWS.includes(rows) &&
    LAYOUTS.includes(layout) &&
    typeof totals === 'boolean' &&
    Array.isArray(columns) &&
    columns.every((column) => COLUMNS.includes(column)) &&
    new Set(columns).size === columns.length &&
    columns.includes(rows === 'project' ? 'project' : 'title') &&
    (rows !== 'project' || columns.every((column) => PROJECT_COLUMNS.includes(column))) &&
    (rows === 'day' || !columns.includes('date')) &&
    (rows !== 'day' || tasks === 'worked')
  );
}

/** Keep in step with `parseMarketplaceReportDefinition` in the app. */
function validateSummary(summary) {
  if (
    !hasExactKeys(summary, REPORT_KEYS) ||
    summary.schemaVersion !== 2 ||
    !isReportText(summary.heading) ||
    !PERIODS.includes(summary.period) ||
    !FORMATS.includes(summary.format) ||
    !Array.isArray(summary.sections) ||
    !summary.sections.length ||
    summary.sections.length > MAX_SECTIONS ||
    !summary.sections.every(isReportSection) ||
    (summary.format === 'csv' && summary.sections.length > 1)
  ) {
    throw new MarketplaceError('summary.json does not match the report format.');
  }
}

async function verifyMemberSource(sourceApi, repo, entry, name, expected) {
  if (
    entry?.type !== 'blob' ||
    !['100644', '100755'].includes(entry.mode) ||
    !matches(COMMIT, entry.sha) ||
    !isId(entry.size) ||
    entry.size > MAX_MEMBER_BYTES
  ) {
    throw new MarketplaceError(
      'Add a regular ' + name + ' file at the root of the tagged source.',
    );
  }
  const blob = await sourceApi(repo + '/git/blobs/' + entry.sha);
  const bytes =
    typeof blob?.content === 'string' && blob.encoding === 'base64'
      ? Buffer.from(blob.content, 'base64')
      : null;
  if (
    blob?.sha !== entry.sha ||
    bytes?.byteLength !== entry.size ||
    sha256(bytes) !== expected
  ) {
    throw new MarketplaceError('The ZIP ' + name + ' differs from the tagged source.');
  }
}

async function verifySourceMembers(sourceApi, repo, commit, memberHashes) {
  // The Contents API follows symlinks to regular files. Check the two exact
  // paths and Git modes in the tagged commit's root tree before reading blobs.
  const treeSha = (await sourceApi(repo + '/git/commits/' + commit))?.tree?.sha;
  if (!matches(COMMIT, treeSha)) throw new Error('Invalid tagged source commit');
  const root = await sourceApi(repo + '/git/trees/' + treeSha);
  if (root?.truncated !== false || !Array.isArray(root.tree)) {
    throw new MarketplaceError('The tagged source root could not be verified.');
  }
  await Promise.all(
    SOURCE_FILES.map((name) =>
      verifyMemberSource(
        sourceApi,
        repo,
        root.tree.find((entry) => entry.path === name),
        name,
        memberHashes?.[name],
      ),
    ),
  );
}

async function resolveTag(sourceApi, repo, tag) {
  let object = (await sourceApi(repo + '/git/ref/tags/' + encodeURIComponent(tag)))
    ?.object;
  for (
    let depth = 0;
    depth < 4 && object?.type === 'tag' && matches(COMMIT, object.sha);
    depth += 1
  ) {
    object = (await sourceApi(repo + '/git/tags/' + object.sha))?.object;
  }
  return object?.type === 'commit' && matches(COMMIT, object.sha) ? object.sha : null;
}

async function downloadZip(url, size, fetchFn) {
  let next = new URL(url);
  const signal = AbortSignal.timeout(45_000);
  for (let hop = 0; hop <= 3; hop += 1) {
    if (!GITHUB_DOWNLOAD_ORIGINS.has(next.origin) || next.username || next.password) {
      throw new MarketplaceError('GitHub returned an unsupported download address.');
    }
    const response = await fetchFn(next, { redirect: 'manual', signal });
    if (
      [301, 302, 303, 307, 308].includes(response.status) &&
      response.headers.has('location')
    ) {
      await response.body?.cancel();
      next = new URL(response.headers.get('location'), next);
    } else if (response.status === 200) {
      return boundedBody(response, size);
    } else {
      await response.body?.cancel();
      if (
        response.status >= 500 ||
        response.status === 408 ||
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.has('retry-after') ||
            response.headers.get('x-ratelimit-remaining') === '0'))
      ) {
        throw new GitHubError(response.status);
      }
      break;
    }
  }
  throw new MarketplaceError('The release ZIP could not be downloaded from GitHub.');
}

async function verifySourceRelease(
  submission,
  { sourceApi = githubApi(), fetchFn = fetch, readArchive = inspectSummaryArchive } = {},
) {
  const repo = '/repos/' + submission.owner + '/' + submission.repository;
  const [repoData, release, commit, license] = await Promise.all([
    sourceApi(repo),
    sourceApi(repo + '/releases/tags/' + encodeURIComponent(submission.tag)),
    resolveTag(sourceApi, repo, submission.tag),
    sourceApi(repo + '/license?ref=' + submission.sourceCommit, { allowMissing: true }),
  ]);
  if (
    repoData?.private !== false ||
    repoData?.id !== submission.repositoryId ||
    repoData?.owner?.id !== submission.ownerId ||
    repoData?.owner?.login !== submission.owner ||
    repoData?.name !== submission.repository ||
    commit !== submission.sourceCommit ||
    release?.id !== submission.releaseId ||
    release?.tag_name !== submission.tag ||
    release?.draft !== false ||
    release?.prerelease !== false
  ) {
    throw new MarketplaceError(
      'The public repository, tagged source commit, or release identity has changed.',
    );
  }
  const spdx = license?.license?.spdx_id;
  if (!matches(/^[A-Za-z0-9.-]{1,70}$/, spdx) || /^(noassertion|other)$/i.test(spdx)) {
    throw new MarketplaceError('Add a recognizable license to the tagged source commit.');
  }
  if (typeof release.body !== 'string' || !release.body.trim()) {
    throw new MarketplaceError('Add release notes to the GitHub release.');
  }
  const assets = Array.isArray(release.assets)
    ? release.assets.filter((asset) => asset?.name === 'plugin.zip')
    : [];
  const [asset] = assets;
  const downloadUrl =
    'https://github.com/' +
    submission.owner +
    '/' +
    submission.repository +
    '/releases/download/' +
    submission.tag +
    '/plugin.zip';
  if (
    assets.length !== 1 ||
    asset.id !== submission.assetId ||
    asset.state !== 'uploaded' ||
    asset.browser_download_url !== downloadUrl ||
    typeof asset.digest !== 'string' ||
    asset.digest.toLowerCase() !== 'sha256:' + submission.sha256 ||
    !isId(asset.size) ||
    asset.size > MAX_ZIP_BYTES
  ) {
    throw new MarketplaceError(
      'The expected plugin.zip asset, size, or digest has changed.',
    );
  }
  const zip = await downloadZip(downloadUrl, asset.size, fetchFn);
  if (zip.length !== asset.size || sha256(zip) !== submission.sha256) {
    throw new MarketplaceError('The downloaded ZIP does not match the submitted digest.');
  }
  const { manifest, summary, memberHashes } = readArchive(zip);
  const listing = validateManifest(manifest, submission);
  validateSummary(summary);
  await verifySourceMembers(sourceApi, repo, submission.sourceCommit, memberHashes);
  return { zip, ...listing };
}

module.exports = {
  CAPABILITY,
  COMMIT,
  DIGEST,
  GITHUB_API,
  GitHubError,
  MarketplaceError,
  REPOSITORY,
  STATUS_MARKER,
  SUBMISSION_MARKER,
  VERSION,
  encodeMarker,
  githubApi,
  isId,
  matches,
  inspectSummaryArchive,
  parseMarker,
  parseSubmission,
  sha256,
  validateManifest,
  validateSummary,
  verifySourceRelease,
};
