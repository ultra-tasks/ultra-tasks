const {
  CAPABILITY,
  COMMIT,
  DIGEST,
  GitHubError,
  MarketplaceError,
  REPOSITORY,
  matches,
} = require('./marketplace-release');

const REF = 'heads/marketplace-catalog';
const CATALOG_PATH = 'marketplace/catalog.json';
const STATE_PATH = 'marketplace/publication-state.json';
const RAW_BASE =
  'https://raw.githubusercontent.com/' + REPOSITORY + '/marketplace-catalog/';
const REPO_API = '/repos/' + REPOSITORY;
const MAX_CATALOG_BYTES = 512 * 1024;
const artifactPath = (digest) => 'marketplace/artifacts/' + digest + '.zip';

function catalogMutation(catalog, state, submission, change) {
  const current = catalog.entries.find((entry) => entry.id === submission.pluginId);
  const revocations = new Set(state.revoked);
  if (change.type === 'revoke') {
    if (
      revocations.has(submission.sha256) &&
      catalog.revoked?.includes(submission.sha256)
    )
      return null;
    revocations.add(submission.sha256);
    const revoked = [...revocations];
    return {
      catalog: {
        ...catalog,
        revision: catalog.revision + 1,
        entries: catalog.entries.filter((entry) => entry.sha256 !== submission.sha256),
        revoked,
      },
      state: { ...state, revoked },
    };
  }
  if (revocations.has(submission.sha256)) {
    throw new MarketplaceError('This ZIP digest was revoked. Submit a new build.');
  }
  const source = state.sources[submission.pluginId];
  const sameSource =
    source?.repositoryId === submission.repositoryId &&
    source?.ownerId === submission.ownerId;
  if ((current || source) && !sameSource) {
    throw new MarketplaceError(
      'This plugin ID is already bound to a different repository.',
    );
  }
  if (
    current?.version === submission.version &&
    current.sha256 === submission.sha256 &&
    current.commit === submission.sourceCommit &&
    current.tag === submission.tag &&
    current.owner === submission.owner &&
    current.repository === submission.repository &&
    current.issueNumber === change.issueNumber
  ) {
    return null;
  }
  const version = submission.version.split('.').map(Number);
  const previous = source?.version?.split('.').map(Number);
  const versionChange = previous
    ? version.map((value, index) => value - previous[index]).find((delta) => delta !== 0)
    : 1;
  if (!versionChange || versionChange < 0) {
    throw new MarketplaceError(
      'Publish a version newer than the previous public release.',
    );
  }

  const entry = {
    id: submission.pluginId,
    name: change.manifest.name,
    description: change.manifest.description,
    owner: submission.owner,
    repository: submission.repository,
    version: submission.version,
    tag: submission.tag,
    commit: submission.sourceCommit,
    sha256: submission.sha256,
    issueNumber: change.issueNumber,
    reviewedAt: change.reviewedAt,
    publishedAt: change.publishedAt,
    capability: CAPABILITY,
    artifactUrl: RAW_BASE + artifactPath(submission.sha256),
  };
  return {
    catalog: {
      ...catalog,
      revision: catalog.revision + 1,
      entries: [...catalog.entries.filter(({ id }) => id !== entry.id), entry].sort(
        (a, b) => a.id.localeCompare(b.id),
      ),
      revoked: [...revocations],
    },
    state: {
      ...state,
      sources: {
        ...state.sources,
        [entry.id]: {
          ownerId: submission.ownerId,
          repositoryId: submission.repositoryId,
          version: entry.version,
        },
      },
    },
  };
}

async function readFile(github, path, commit) {
  const file = await github(REPO_API + '/contents/' + path + '?ref=' + commit);
  if (
    file?.type !== 'file' ||
    file.encoding !== 'base64' ||
    typeof file.content !== 'string'
  ) {
    throw new Error('Unexpected Marketplace state file');
  }
  return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
}

async function readCatalog(github) {
  const ref = await github(REPO_API + '/git/ref/' + REF, { allowMissing: true });
  if (!ref) {
    return {
      commit: null,
      catalog: { schemaVersion: 1, revision: 0, entries: [], revoked: [] },
      state: { revoked: [], sources: {} },
    };
  }
  const commit = ref.object?.sha;
  if (!matches(COMMIT, commit)) throw new Error('Invalid Marketplace branch reference');
  const [catalog, state] = await Promise.all([
    readFile(github, CATALOG_PATH, commit),
    readFile(github, STATE_PATH, commit),
  ]);
  if (
    catalog?.schemaVersion !== 1 ||
    !Number.isSafeInteger(catalog.revision) ||
    catalog.revision < 1 ||
    !Array.isArray(catalog.entries) ||
    !Array.isArray(state?.revoked) ||
    !state.revoked.every((digest) => matches(DIGEST, digest)) ||
    new Set(state.revoked).size !== state.revoked.length ||
    catalog.entries.some((entry) => state.revoked.includes(entry?.sha256)) ||
    (catalog.revoked !== undefined &&
      (!Array.isArray(catalog.revoked) ||
        catalog.revoked.length !== state.revoked.length ||
        !catalog.revoked.every((digest, index) => digest === state.revoked[index]))) ||
    !state.sources ||
    typeof state.sources !== 'object' ||
    Array.isArray(state.sources)
  ) {
    throw new Error('Invalid Marketplace publication state');
  }
  return { commit, catalog, state };
}

async function commitCatalog(github, parent, mutation, zip, digest) {
  const indexContents = JSON.stringify(mutation.catalog, null, 2) + '\n';
  const stateContents = JSON.stringify(mutation.state, null, 2) + '\n';
  if (
    [indexContents, stateContents].some(
      (value) => Buffer.byteLength(value) > MAX_CATALOG_BYTES,
    )
  ) {
    throw new MarketplaceError('The pilot catalog has reached its supported size.');
  }
  const baseTree = parent
    ? (await github(REPO_API + '/git/commits/' + parent)).tree?.sha
    : null;
  if (parent && !matches(COMMIT, baseTree)) throw new Error('Invalid Marketplace tree');
  const tree = [
    { path: CATALOG_PATH, mode: '100644', type: 'blob', content: indexContents },
    { path: STATE_PATH, mode: '100644', type: 'blob', content: stateContents },
  ];
  if (zip) {
    const blob = await github(REPO_API + '/git/blobs', {
      method: 'POST',
      body: { content: zip.toString('base64'), encoding: 'base64' },
    });
    if (!matches(COMMIT, blob?.sha)) throw new Error('Invalid Marketplace archive blob');
    tree.push({
      path: artifactPath(digest),
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    });
  } else if (parent) {
    // Digest-addressed paths may be removed during revocation. The old commits
    // remain reachable, but the branch's canonical artifact URL stops serving it.
    const artifact = await github(
      REPO_API + '/contents/' + artifactPath(digest) + '?ref=' + parent,
      {
        allowMissing: true,
        accept: 'application/vnd.github.object+json',
      },
    );
    if (artifact)
      tree.push({ path: artifactPath(digest), mode: '100644', type: 'blob', sha: null });
  }
  const createdTree = await github(REPO_API + '/git/trees', {
    method: 'POST',
    body: { ...(baseTree ? { base_tree: baseTree } : {}), tree },
  });
  if (!matches(COMMIT, createdTree?.sha))
    throw new Error('Invalid updated Marketplace tree');
  const createdCommit = await github(REPO_API + '/git/commits', {
    method: 'POST',
    body: {
      message: 'Update Marketplace catalog to revision ' + mutation.catalog.revision,
      tree: createdTree.sha,
      parents: parent ? [parent] : [],
    },
  });
  if (!matches(COMMIT, createdCommit?.sha))
    throw new Error('Invalid updated Marketplace commit');
  await github(REPO_API + '/git/refs' + (parent ? '/' + REF : ''), {
    method: parent ? 'PATCH' : 'POST',
    body: parent
      ? { sha: createdCommit.sha, force: false }
      : { sha: createdCommit.sha, ref: 'refs/' + REF },
  });
}

async function confirmedRevision(github, submission, change) {
  try {
    const { catalog, state } = await readCatalog(github);
    return catalogMutation(catalog, state, submission, change) === null
      ? catalog.revision
      : null;
  } catch {
    return null;
  }
}

async function updateCatalog(github, submission, change) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { catalog, state, commit } = await readCatalog(github);
    const mutation = catalogMutation(catalog, state, submission, change);
    if (!mutation) return catalog.revision;
    try {
      await commitCatalog(
        github,
        commit,
        mutation,
        change.manifest?.zip,
        submission.sha256,
      );
      return mutation.catalog.revision;
    } catch (error) {
      if (
        error instanceof GitHubError &&
        [409, 422].includes(error.status) &&
        attempt < 2
      ) {
        // Concurrent publications use non-forced updates. Rebase the decision on
        // the new index, taking the updated version and revocation state into account.
        continue;
      }
      // A timeout or interrupted response can arrive after GitHub commits the
      // update. Only report failure if rereading the branch cannot confirm it.
      if (
        !(error instanceof GitHubError) ||
        [408, 409, 422].includes(error.status) ||
        error.status >= 500
      ) {
        const confirmed = await confirmedRevision(github, submission, change);
        if (confirmed !== null) return confirmed;
      }
      throw error;
    }
  }
}

module.exports = { catalogMutation, updateCatalog };
