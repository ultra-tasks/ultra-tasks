const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const {
  CAPABILITY,
  GitHubError,
  REPOSITORY,
  STATUS_MARKER,
  SUBMISSION_MARKER,
  encodeMarker,
  parseMarker,
  parseSubmission,
  sha256,
  validateManifest,
  validateSummary,
  verifySourceRelease,
} = require('./marketplace-release');
const { runWorkflow } = require('./marketplace-workflow');
const { catalogMutation, updateCatalog } = require('./marketplace-catalog-publication');

const packageBytes = Buffer.from('example ZIP bytes');
const payload = {
  nonce: 'ce'.repeat(16),
  releaseUrl: 'https://github.com/studio-tools/focus-snapshot/releases/tag/v1.0.0',
  pluginId: 'studio-tools.focus-snapshot',
  version: '1.0.0',
  repositoryId: 120,
  ownerId: 123,
  releaseId: 330,
  assetId: 450,
  sourceCommit: 'ba'.repeat(20),
  sha256: sha256(packageBytes),
  smokeTest: 'Select two tasks and run Focus Snapshot.',
  authorHasPermission: true,
};
const submissionBody = encodeMarker(SUBMISSION_MARKER, payload);
const submission = parseSubmission(submissionBody);
const manifest = {
  id: payload.pluginId,
  version: payload.version,
  name: 'Focus Snapshot',
  description: 'Create a local summary of selected tasks.',
  manifestVersion: 1,
  permissions: [],
  hooks: [],
  ultraTasks: {
    formatVersion: 1,
    apiVersion: 1,
    publicCapability: CAPABILITY,
  },
};
const summary = {
  schemaVersion: 2,
  heading: 'Focus Snapshot',
  period: 'all',
  format: 'markdown',
  sections: [
    {
      title: 'Tasks',
      tasks: 'all',
      rows: 'task',
      columns: ['title', 'tracked'],
      layout: 'table',
      totals: true,
    },
  ],
};
const section = (changes) => ({ sections: [{ ...summary.sections[0], ...changes }] });
const verified = {
  zip: packageBytes,
  name: manifest.name,
  description: manifest.description,
};

test('submission markers preserve review steps and reject loose or ambiguous releases', () => {
  const body = encodeMarker(SUBMISSION_MARKER, {
    ...payload,
    smokeTest: 'Sample text --> <END>',
  });
  assert.equal(parseSubmission(body).smokeTest, 'Sample text --> <END>');
  assert.equal(parseSubmission(submissionBody + '\n' + submissionBody), null);
  for (const invalid of [
    { releaseUrl: payload.releaseUrl + '?next=other' },
    { releaseUrl: 'https://github.com.example.com/a/b/releases/tag/v1.0.0' },
    { version: '1.1.0' },
    { pluginId: 'other.focus-snapshot' },
    { authorHasPermission: false },
  ]) {
    assert.equal(
      parseSubmission(encodeMarker(SUBMISSION_MARKER, { ...payload, ...invalid })),
      null,
    );
  }
});

function sourceFixture(overrides = {}) {
  const repo = '/repos/studio-tools/focus-snapshot';
  const treeSha = '4a'.repeat(20);
  const download =
    'https://github.com/studio-tools/focus-snapshot/releases/download/v1.0.0/plugin.zip';
  const source = {
    'manifest.json': Buffer.from(JSON.stringify(manifest)),
    'summary.json': Buffer.from(JSON.stringify(summary)),
  };
  const entries = Object.entries(source).map(([path, bytes], index) => ({
    path,
    type: 'blob',
    mode: '100644',
    size: bytes.length,
    sha: (index ? '6e' : '5d').repeat(20),
  }));
  const routes = new Map([
    [
      repo,
      {
        private: false,
        id: payload.repositoryId,
        owner: { login: 'studio-tools', id: payload.ownerId },
        name: 'focus-snapshot',
      },
    ],
    [
      repo + '/releases/tags/v1.0.0',
      {
        draft: false,
        prerelease: false,
        id: payload.releaseId,
        tag_name: 'v1.0.0',
        body: 'Release notes',
        assets: [
          {
            name: 'plugin.zip',
            id: payload.assetId,
            state: 'uploaded',
            browser_download_url: download,
            digest: 'sha256:' + payload.sha256,
            size: packageBytes.length,
          },
        ],
      },
    ],
    [repo + '/git/ref/tags/v1.0.0', { object: { type: 'tag', sha: 'ab'.repeat(20) } }],
    [
      repo + '/git/tags/' + 'ab'.repeat(20),
      { object: { type: 'commit', sha: payload.sourceCommit } },
    ],
    [repo + '/license?ref=' + payload.sourceCommit, { license: { spdx_id: 'MIT' } }],
    [repo + '/git/commits/' + payload.sourceCommit, { tree: { sha: treeSha } }],
    [repo + '/git/trees/' + treeSha, { truncated: false, tree: entries }],
    ...entries.map(({ path, sha }) => [
      repo + '/git/blobs/' + sha,
      {
        sha,
        encoding: 'base64',
        content: source[path].toString('base64'),
      },
    ]),
  ]);
  return {
    sourceApi: async (route) => {
      assert(routes.has(route), route);
      return routes.get(route);
    },
    fetchFn: async (request) => {
      if (request.href === download) {
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              overrides.redirect ??
              'https://release-assets.githubusercontent.com/archive',
          },
        });
      }
      assert.equal(request.href, 'https://release-assets.githubusercontent.com/archive');
      return new Response(overrides.bytes ?? packageBytes, {
        status: overrides.downloadStatus ?? 200,
      });
    },
    readArchive: () => ({
      manifest: { ...manifest, ...overrides.manifest },
      summary: { ...summary, ...overrides.summary },
      memberHashes: Object.fromEntries(
        Object.entries(source).map(([path, bytes]) => [path, sha256(bytes)]),
      ),
    }),
    routes,
    entries,
  };
}

test('verifies the exact tagged asset then admits the single pilot capability', async () => {
  assert.deepEqual(await verifySourceRelease(submission, sourceFixture()), verified);
  await assert.rejects(
    verifySourceRelease(
      submission,
      sourceFixture({ bytes: Buffer.alloc(packageBytes.length) }),
    ),
    /submitted digest/,
  );
  await assert.rejects(
    verifySourceRelease(
      submission,
      sourceFixture({ redirect: 'https://example.com/private' }),
    ),
    /unsupported download address/,
  );
  for (const restricted of [
    { iFrame: true },
    { type: 'unexpected' },
    { minSupVersion: 1 },
    { permissions: ['nodeExecution'] },
    { allowedHosts: ['example.com'] },
    { hooks: ['onReady'] },
    { ultraTasks: { ...manifest.ultraTasks, publicCapability: 'other' } },
    { ultraTasks: { ...manifest.ultraTasks, executable: true } },
  ]) {
    await assert.rejects(
      verifySourceRelease(submission, sourceFixture({ manifest: restricted })),
      /task-report format/,
    );
  }
  const withoutLicense = sourceFixture();
  withoutLicense.routes.set(
    '/repos/studio-tools/focus-snapshot/license?ref=' + payload.sourceCommit,
    null,
  );
  await assert.rejects(
    verifySourceRelease(submission, withoutLicense),
    /recognizable license/,
  );
  withoutLicense.routes.set(
    '/repos/studio-tools/focus-snapshot/license?ref=' + payload.sourceCommit,
    { license: { spdx_id: 'OTHER' } },
  );
  await assert.rejects(
    verifySourceRelease(submission, withoutLicense),
    /recognizable license/,
  );
});

test('requires an inert summary and the exact JSON bytes from the tagged source', async () => {
  for (const invalid of [
    { schemaVersion: true },
    { heading: ' whitespace ' },
    { period: 'nextWeek' },
    { format: 'html' },
    { sections: [] },
    { format: 'csv', sections: [summary.sections[0], summary.sections[0]] },
    section({ columns: ['tracked'] }),
    section({ columns: ['title', 'title'] }),
    section({ columns: ['title', 'notes'] }),
    section({ columns: ['title', 'date'] }),
    section({ rows: 'day' }),
    section({ rows: 'project', columns: ['project', 'title'] }),
    section({ totals: 'yes' }),
    { network: 'https://example.com' },
  ]) {
    await assert.rejects(
      verifySourceRelease(submission, sourceFixture({ summary: invalid })),
      /summary.json does not match/,
    );
  }
  const source = sourceFixture();
  const entry = source.entries.find(({ path }) => path === 'summary.json');
  const route = '/repos/studio-tools/focus-snapshot/git/blobs/' + entry.sha;
  const changed = Buffer.from(JSON.stringify(summary) + '\n');
  entry.size = changed.length;
  source.routes.set(route, {
    ...source.routes.get(route),
    content: changed.toString('base64'),
  });
  await assert.rejects(
    verifySourceRelease(submission, source),
    /ZIP summary.json differs from the tagged source/,
  );
  entry.mode = '120000';
  await assert.rejects(
    verifySourceRelease(submission, source),
    /regular summary.json file/,
  );
});

test('keeps a submission retryable when the GitHub download is temporarily unavailable', async () => {
  const pilot = issueFixture();
  for (const downloadStatus of [429, 503]) {
    pilot.verifier(() =>
      verifySourceRelease(submission, sourceFixture({ downloadStatus })),
    );
    await assert.rejects(
      pilot.preflight(),
      (error) => error instanceof GitHubError && error.status === downloadStatus,
    );
    assert.deepEqual(pilot.phases(), ['checking']);
  }
  pilot.verifier(async () => verified);
  await pilot.preflight();
  assert.deepEqual(pilot.phases(), ['checking', 'review']);
});

test('preserves status when legitimate review notes quote a protocol marker', async () => {
  const pilot = issueFixture();
  const smokeTest =
    'Check that the sample comment shows <!-- ' + STATUS_MARKER + ' as text.';
  pilot.issue.body =
    'Review notes:\n\n    <!-- ' +
    SUBMISSION_MARKER +
    '\n\n' +
    encodeMarker(SUBMISSION_MARKER, { ...payload, smokeTest });
  await pilot.preflight();
  assert.deepEqual(pilot.phases(), ['checking', 'review']);
  await pilot.decide();
  assert.deepEqual(pilot.phases(), ['checking', 'review', 'approved']);
});

function issueFixture() {
  const author = { id: 22, login: 'contributor', type: 'User' };
  const reviewer = { id: 43, login: 'reviewer', type: 'User' };
  const bot = { id: 41898282, login: 'github-actions[bot]', type: 'Bot' };
  const issue = { number: 42, body: submissionBody, state: 'open', user: author };
  const repository = { full_name: REPOSITORY };
  const comments = [];
  const changes = [];
  let permission = 'maintain';
  let verify = async () => verified;
  const apiPath = '/repos/' + REPOSITORY;
  const github = async (route, request) => {
    if (route === apiPath + '/issues/42') return issue;
    if (route === apiPath + '/issues/42/comments?per_page=100&page=1') return comments;
    if (route === apiPath + '/issues/42/comments' && request?.method === 'POST') {
      comments.push({ id: comments.length + 1, body: request.body.body, user: bot });
      return;
    }
    if (route.startsWith(apiPath + '/issues/comments/')) {
      return comments.find(({ id }) => id === Number(route.split('/').at(-1)));
    }
    if (route === apiPath + '/collaborators/reviewer/permission') {
      return { permission: 'write', role_name: permission, user: reviewer };
    }
    throw new Error('Unexpected GitHub call ' + route);
  };
  const run = (eventName, event, triggeringActor) =>
    runWorkflow({
      event: { ...event, repository },
      eventName,
      triggeringActor,
      github,
      verify,
      catalog: async (_api, packageSubmission, change) => {
        changes.push({ submission: packageSubmission, ...change });
      },
    });
  const requestPublish = async (user = author, digest = payload.sha256) => {
    const comment = {
      id: comments.length + 1,
      user,
      body: '/publish-marketplace ' + digest,
    };
    comments.push(comment);
    await run('issue_comment', { action: 'created', issue, comment });
  };
  return {
    issue,
    author,
    reviewer,
    comments,
    changes,
    requestPublish,
    permission: (role) => {
      permission = role;
    },
    verifier: (replacement) => {
      verify = replacement;
    },
    preflight: () => run('issues', { action: 'opened', issue }),
    decide: (inputs = {}, sender = reviewer, triggeringActor = sender.login) =>
      run(
        'workflow_dispatch',
        {
          sender,
          inputs: {
            issue_number: '42',
            decision: 'approve',
            sha256: payload.sha256,
            attested: 'true',
            ...inputs,
          },
        },
        triggeringActor,
      ),
    phases: () =>
      comments
        .filter(({ user }) => user === bot)
        .map(({ body }) => parseMarker(body, STATUS_MARKER)?.phase),
  };
}

test('only the issue author can publish the exact approved archive', async () => {
  const pilot = issueFixture();
  await pilot.preflight();
  assert.deepEqual(pilot.phases(), ['checking', 'review']);
  await pilot.requestPublish();
  assert.equal(pilot.changes.length, 0);
  await assert.rejects(pilot.decide({}, pilot.author), /independent/);
  pilot.permission('write');
  await assert.rejects(pilot.decide(), /maintenance permissions/);
  pilot.permission('maintain');
  await assert.rejects(pilot.decide({ attested: 'false' }), /attestation/);
  await assert.rejects(
    pilot.decide({}, pilot.reviewer, pilot.author.login),
    /independent/,
  );
  await pilot.decide();
  await pilot.requestPublish(pilot.reviewer);
  await pilot.requestPublish(pilot.author, 'a'.repeat(64));
  assert.equal(pilot.changes.length, 0);
  await pilot.requestPublish();
  await pilot.requestPublish();
  assert.deepEqual(pilot.phases(), [
    'checking',
    'review',
    'approved',
    'publishing',
    'published',
  ]);
  assert.equal(pilot.changes.length, 1);
  assert.equal(pilot.changes[0].submission.sha256, sha256(pilot.changes[0].manifest.zip));
});

test('changes to the submission or self-written approval comments cannot authorize publication', async () => {
  const pilot = issueFixture();
  await pilot.preflight();
  await pilot.decide();
  const approved = pilot.comments.at(-1).body;
  pilot.issue.body = encodeMarker(SUBMISSION_MARKER, {
    ...payload,
    smokeTest: 'Edited.',
  });
  pilot.comments.push({
    id: 10,
    body: approved,
    user: { ...pilot.author, login: 'github-actions[bot]' },
  });
  await pilot.requestPublish();
  assert.equal(pilot.changes.length, 0);
});

test('a publication request removed during verification leaves the release approved', async () => {
  const pilot = issueFixture();
  await pilot.preflight();
  await pilot.decide();
  pilot.verifier(async () => {
    const index = pilot.comments.findIndex(({ user }) => user === pilot.author);
    pilot.comments.splice(index, 1);
    return verified;
  });
  await assert.rejects(pilot.requestPublish(), /removed or edited/);
  assert.equal(pilot.changes.length, 0);
  assert.equal(pilot.phases().at(-1), 'approved');
});

test('a digest remains revocable by a maintainer if the author closes or edits the issue', async () => {
  const pilot = issueFixture();
  await pilot.preflight();
  await pilot.decide();
  await pilot.requestPublish();
  pilot.issue.state = 'closed';
  pilot.issue.body = 'The author edited the issue after publication.';
  await pilot.decide({ decision: 'revoke', feedback: 'Remove from Discover.' });
  assert.equal(pilot.changes.at(-1).type, 'revoke');
  assert.equal(pilot.changes.at(-1).submission.sha256, payload.sha256);
  assert.equal(pilot.phases().at(-1), 'changes');
});

test('a maintainer may approve an official submission, but nobody else their own', async () => {
  const official = {
    ...payload,
    releaseUrl: 'https://github.com/ultra-tasks/timesheet/releases/tag/v1.0.0',
    pluginId: 'ultra-tasks.timesheet',
  };
  const pilot = issueFixture();
  pilot.issue.body = encodeMarker(SUBMISSION_MARKER, official);
  pilot.issue.user = pilot.reviewer;
  await pilot.preflight();
  pilot.permission('write');
  await assert.rejects(pilot.decide(), /maintenance permissions/);
  pilot.permission('maintain');
  await pilot.decide();
  await pilot.requestPublish(pilot.reviewer);
  assert.equal(pilot.phases().at(-1), 'published');

  const outside = issueFixture();
  outside.issue.user = outside.reviewer;
  await outside.preflight();
  await assert.rejects(outside.decide(), /independent/);
});

test('every official report in the repository passes the release checks', () => {
  const root = join(__dirname, '../packages/plugin-dev/marketplace-examples');
  const names = readdirSync(root);
  assert(names.length >= 5);
  for (const name of names) {
    const read = (file) => JSON.parse(readFileSync(join(root, name, file), 'utf8'));
    const source = read('manifest.json');
    assert.equal(source.id, 'ultra-tasks.' + name);
    validateManifest(source, { pluginId: source.id, version: source.version });
    validateSummary(read('summary.json'));
  }
});

const firstChange = {
  type: 'publish',
  issueNumber: 42,
  manifest: verified,
  reviewedAt: '2026-11-18T00:00:00.000Z',
  publishedAt: '2026-11-19T00:00:00.000Z',
};
const emptyCatalog = { schemaVersion: 2, revision: 0, entries: [] };
const emptyState = { revoked: [], sources: {} };

test('catalog revisions upgrade the same owner and repository and permanently retire a revoked digest', () => {
  const first = catalogMutation(emptyCatalog, emptyState, submission, firstChange);
  const entry = first.catalog.entries[0];
  assert.equal(first.catalog.revision, 1);
  assert.deepEqual(first.catalog.revoked, []);
  assert.equal(entry.commit, payload.sourceCommit);
  assert.equal(
    entry.artifactUrl,
    'https://raw.githubusercontent.com/' +
      REPOSITORY +
      '/marketplace-catalog/marketplace/artifacts/' +
      payload.sha256 +
      '.zip',
  );
  assert.equal(
    catalogMutation(first.catalog, first.state, submission, firstChange),
    null,
  );
  assert.throws(
    () =>
      catalogMutation(
        first.catalog,
        first.state,
        { ...submission, sourceCommit: 'db'.repeat(20) },
        firstChange,
      ),
    /newer than the previous public release/,
  );
  assert.throws(
    () =>
      catalogMutation(
        first.catalog,
        first.state,
        { ...submission, repositoryId: submission.repositoryId + 1 },
        firstChange,
      ),
    /different repository/,
  );
  const newer = {
    ...submission,
    version: '1.1.0',
    tag: 'v1.1.0',
    sha256: '5b'.repeat(32),
  };
  for (const impostor of [
    { ...newer, repositoryId: 431 },
    { ...newer, ownerId: 432 },
  ]) {
    assert.throws(
      () => catalogMutation(first.catalog, first.state, impostor, firstChange),
      /different repository/,
    );
  }
  const next = catalogMutation(first.catalog, first.state, newer, {
    ...firstChange,
    issueNumber: 43,
  });
  assert.equal(next.catalog.revision, 2);
  assert.deepEqual(
    next.catalog.entries.map(({ version }) => version),
    ['1.1.0'],
  );
  const revoked = catalogMutation(next.catalog, next.state, newer, { type: 'revoke' });
  assert.equal(revoked.catalog.revision, 3);
  assert.deepEqual(revoked.catalog.entries, []);
  assert.deepEqual(revoked.catalog.revoked, [newer.sha256]);
  assert.deepEqual(revoked.catalog.revoked, revoked.state.revoked);
  const nextValidRelease = {
    ...newer,
    version: '1.2.0',
    tag: 'v1.2.0',
    sha256: '6c'.repeat(32),
  };
  const upgraded = catalogMutation(revoked.catalog, revoked.state, nextValidRelease, {
    ...firstChange,
    issueNumber: 44,
  });
  const laterRevocation = catalogMutation(upgraded.catalog, upgraded.state, submission, {
    type: 'revoke',
  });
  assert.deepEqual(laterRevocation.catalog.revoked, [newer.sha256, submission.sha256]);
  assert.equal(laterRevocation.catalog.entries[0].sha256, nextValidRelease.sha256);
  assert.throws(
    () => catalogMutation(revoked.catalog, revoked.state, newer, firstChange),
    /digest was revoked/,
  );
  assert.throws(
    () => catalogMutation(revoked.catalog, revoked.state, submission, firstChange),
    /version newer/,
  );
});

test('the first catalog exposes the index and digest-addressed ZIP in a single reference change', async () => {
  const changes = [];
  const github = async (route, request = {}) => {
    const path = route.replace('/repos/' + REPOSITORY + '/git/', '');
    changes.push({ path, ...request });
    if (path.startsWith('ref/')) return null;
    return { sha: 'ab'.repeat(20) };
  };
  const rev = await updateCatalog(github, submission, firstChange);
  assert.equal(rev, 1);
  assert.deepEqual(
    changes.map(({ path }) => path),
    ['ref/heads/marketplace-catalog', 'blobs', 'trees', 'commits', 'refs'],
  );
  assert.deepEqual(Buffer.from(changes[1].body.content, 'base64'), packageBytes);
  assert.equal(changes[2].body.tree[0].path, 'marketplace/catalog-v2.json');
  assert.equal(
    changes[2].body.tree[2].path,
    'marketplace/artifacts/' + payload.sha256 + '.zip',
  );
  assert.equal(changes[4].body.ref, 'refs/heads/marketplace-catalog');
});

test('recovers a completed catalog publish when the reference response fails', async () => {
  const updated = catalogMutation(emptyCatalog, emptyState, submission, firstChange);
  const commit = 'cd'.repeat(20);
  const calls = [];
  let published = false;
  const github = async (route, request = {}) => {
    calls.push(route);
    if (route.endsWith('/git/ref/heads/marketplace-catalog')) {
      return published ? { object: { sha: commit } } : null;
    }
    if (route.endsWith('/git/refs')) {
      published = true;
      throw new GitHubError(503);
    }
    if (route.includes('/contents/marketplace/')) {
      assert(published);
      assert(route.endsWith('?ref=' + commit));
      const data = route.includes('/catalog-v2.json') ? updated.catalog : updated.state;
      return {
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(data)).toString('base64'),
      };
    }
    assert.equal(request.method, 'POST');
    return { sha: commit };
  };
  assert.equal(await updateCatalog(github, submission, firstChange), 1);
  assert.equal(calls.filter((path) => path.endsWith('/git/refs')).length, 1);
});

test('revokes published archives using GitHub Contents metadata without requiring a base64 body', async () => {
  const existing = catalogMutation(emptyCatalog, emptyState, submission, firstChange);
  const commit = 'cd'.repeat(20);
  let deletion;
  const github = async (route, request = {}) => {
    if (route.endsWith('/git/ref/heads/marketplace-catalog')) {
      return { object: { sha: commit } };
    }
    if (route.endsWith('/git/commits/' + commit)) return { tree: { sha: commit } };
    if (route.includes('/contents/marketplace/artifacts/')) {
      assert.equal(request.accept, 'application/vnd.github.object+json');
      return { type: 'file', encoding: 'none', content: '' };
    }
    if (route.includes('/contents/marketplace/')) {
      const data = route.includes('/catalog-v2.json') ? existing.catalog : existing.state;
      return {
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(data)).toString('base64'),
      };
    }
    if (route.endsWith('/git/trees')) {
      deletion = request.body.tree.find(({ sha }) => sha === null);
    }
    return { sha: commit };
  };
  assert.equal(await updateCatalog(github, submission, { type: 'revoke' }), 2);
  assert.equal(deletion.path, 'marketplace/artifacts/' + submission.sha256 + '.zip');
});

test('a competing initial publication is kept when a non-forced reference change is retried', async () => {
  const firstSubmission = {
    ...submission,
    pluginId: 'studio-tools.first-release',
    sha256: '78'.repeat(32),
  };
  const concurrentlyPublished = catalogMutation(
    emptyCatalog,
    emptyState,
    firstSubmission,
    {
      ...firstChange,
      issueNumber: 41,
    },
  );
  const commit = 'cd'.repeat(20);
  const outputs = [];
  let concurrentCommit = null;
  const github = async (route, request = {}) => {
    const file = route.includes('/contents/marketplace/');
    const endpoint = route.slice(('/repos/' + REPOSITORY + '/git/').length);
    if (file) {
      assert(route.endsWith('?ref=' + commit));
      const data = route.includes('/catalog-v2.json')
        ? concurrentlyPublished.catalog
        : concurrentlyPublished.state;
      return {
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(data)).toString('base64'),
      };
    }
    if (endpoint === 'ref/heads/marketplace-catalog') return concurrentCommit;
    if (request.method === 'POST' && endpoint === 'refs') {
      concurrentCommit = { object: { sha: commit } };
      throw new GitHubError(422);
    }
    if (endpoint === 'refs/heads/marketplace-catalog')
      assert.equal(request.body.force, false);
    if (endpoint === 'commits/' + commit) return { tree: { sha: 'de'.repeat(20) } };
    if (endpoint === 'trees') outputs.push(JSON.parse(request.body.tree[0].content));
    return { sha: 'ab'.repeat(20) };
  };
  assert.equal(await updateCatalog(github, submission, firstChange), 2);
  assert.equal(outputs.length, 2);
  assert.deepEqual(
    outputs[1].entries.map(({ id }) => id),
    [firstSubmission.pluginId, submission.pluginId],
  );
});
