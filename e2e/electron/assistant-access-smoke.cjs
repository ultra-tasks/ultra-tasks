// Run after npm run electron:build and npm run buildFrontend:prod:es6.
// Uses an isolated profile; quit any app using port 3876 before running.
// Optionally pass a packaged Electron executable as the first argument, or set
// ULTRA_TASKS_MCP_SMOKE_APP_DIR to a separate unpackaged build directory.
const { _electron: electron, expect } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sp-mcp-real-'));
const xdgDir = path.join(profile, 'xdg');
fs.mkdirSync(xdgDir);
let app;
let key;
let id;
const endpoint = 'http://127.0.0.1:3876/mcp';
async function rpc(method, params, headers = {}) {
  // Node fetch replaces Host; use HTTP directly to exercise the rebinding check.
  return new Promise((resolve, reject) => {
    const request = http.request(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          ...headers,
        },
        timeout: 60000,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('error', reject);
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, body: JSON.parse(body) });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('MCP request timed out')));
    request.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  });
}
async function call(name, args = {}, accessKey = key) {
  const reply = await rpc(
    'tools/call',
    { name, arguments: args },
    { Authorization: `Bearer ${accessKey}` },
  );
  assert.equal(reply.status, 200);
  assert.ok(reply.body.result, 'Expected tool result');
  return reply.body.result;
}
async function waitUntilReady() {
  // expect.poll stops at the first thrown error, and right after a launch or
  // reload the listener or renderer may not answer yet. Returning the message
  // keeps polling and shows the last error if it times out.
  await expect
    .poll(
      async () => {
        try {
          return (await call('get_status')).structuredContent.isReady;
        } catch (error) {
          return error.message;
        }
      },
      { timeout: 60000 },
    )
    .toBe(true);
}
async function launch() {
  app = await electron.launch({
    ...(process.argv[2] ? { executablePath: process.argv[2] } : {}),
    args: [
      ...(process.argv[2] ? [] : [process.env.ULTRA_TASKS_MCP_SMOKE_APP_DIR || '.']),
      `--user-data-dir=${profile}`,
      '--no-sandbox',
      '--disable-gpu',
    ],
    env: {
      ...process.env,
      NODE_ENV: 'PROD',
      SP_FORCE_LOCAL_REST_API: '0',
      // The single-instance lock is acquired before --user-data-dir is applied.
      XDG_CONFIG_HOME: xdgDir,
      XDG_CACHE_HOME: xdgDir,
      XDG_DATA_HOME: xdgDir,
    },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.ea?.getAssistantAccessState);
  await page.evaluate(() => {
    for (const key of [
      'SUP_ONBOARDING_PRESET_DONE',
      'SUP_ONBOARDING_HINTS_DONE',
      'SUP_IS_SHOW_TOUR',
      'SUP_EXAMPLE_TASKS_CREATED',
    ])
      localStorage.setItem(key, 'true');
  });
  return page;
}

async function exerciseNamedConnections(page) {
  const projectTitle = 'MCP scoped project';
  await page.keyboard.press('Shift+P');
  const projectDialog = page.locator('dialog-create-project');
  await projectDialog.locator('input[type="text"]').first().fill(projectTitle);
  await projectDialog.getByRole('button', { name: 'Save' }).click();
  await expect(projectDialog).toBeHidden();
  const { projects } = (await call('list_projects')).structuredContent;
  const projectId = projects.find(({ title }) => title === projectTitle)?.id;
  assert.ok(projectId, 'The project created in the UI should be available to MCP');

  const manager = await page.evaluate(
    (projectId) =>
      window.ea.createAssistantAccessConnection({
        name: 'Smoke manager',
        client: 'other',
        projectIds: ['INBOX_PROJECT', projectId],
        scopes: [
          'tasks:read',
          'tasks:read_notes',
          'tasks:create',
          'tasks:edit',
          'tasks:complete',
        ],
      }),
    projectId,
  );
  const restricted = await page.evaluate(
    (projectId) =>
      window.ea.createAssistantAccessConnection({
        name: 'Smoke scoped assistant',
        client: 'other',
        projectIds: [projectId],
        scopes: ['tasks:read', 'tasks:edit'],
      }),
    projectId,
  );
  const manage = (name, args) => call(name, args, manager.credential);
  const scoped = (name, args) => call(name, args, restricted.credential);

  const createArgs = {
    requestId: 'smoke-inbox-add',
    title: 'Named MCP task #literal',
    notes: 'Named MCP private note',
    projectId: 'INBOX_PROJECT',
    timeEstimate: 60000,
  };
  const created = (await manage('add_task', createArgs)).structuredContent;
  assert.equal(created?.status, 'created');
  const taskId = created.id;
  const retried = (await manage('add_task', createArgs)).structuredContent;
  assert.deepEqual(retried, { id: taskId, status: 'unchanged' });
  const inboxTasks = (await manage('list_tasks', { projectId: 'INBOX_PROJECT' }))
    .structuredContent.tasks;
  assert.deepEqual(
    inboxTasks.filter(({ title }) => title === createArgs.title).map(({ id }) => id),
    [taskId],
  );

  const readTask = async () =>
    (await manage('get_task', { id: taskId, includeNotes: true })).structuredContent.task;
  const before = await readTask();
  assert.match(before.revision, /^[a-f0-9]{64}$/);
  assert.equal(before.notes, createArgs.notes);
  assert.equal(before.title, createArgs.title);
  assert.deepEqual(before.tagIds, []);
  const change = {
    id: taskId,
    expectedRevision: before.revision,
    changes: { title: 'Edited MCP task', dueDay: '2099-05-04', timeEstimate: 120000 },
  };
  assert.deepEqual((await manage('update_task', change)).structuredContent, {
    id: taskId,
    status: 'updated',
  });
  const after = await readTask();
  assert.equal(after.title, change.changes.title);
  assert.equal(after.dueDay, change.changes.dueDay);
  assert.equal(after.timeEstimate, change.changes.timeEstimate);
  assert.notEqual(after.revision, before.revision);

  const stale = await manage('update_task', {
    ...change,
    changes: { title: 'This stale edit must fail' },
  });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /^TASK_CHANGED:/);

  const completion = { id: taskId, expectedRevision: after.revision, isDone: true };
  assert.equal(
    (await manage('set_task_completed', completion)).structuredContent?.status,
    'updated',
  );
  const completed = await readTask();
  assert.equal(completed.isDone, true);
  assert.equal(
    (
      await manage('set_task_completed', {
        ...completion,
        expectedRevision: completed.revision,
        isDone: false,
      })
    ).structuredContent?.status,
    'updated',
  );
  assert.equal((await readTask()).isDone, false);

  const projectTask = (
    await manage('add_task', {
      requestId: 'smoke-project-add',
      title: 'Visible to scoped assistant',
      notes: 'Out of scope notes',
      projectId,
    })
  ).structuredContent;
  assert.equal(projectTask?.status, 'created');
  const scopedTasks = (await scoped('list_tasks')).structuredContent.tasks;
  assert.deepEqual(
    scopedTasks.map(({ id }) => id),
    [projectTask.id],
  );
  assert.deepEqual((await scoped('list_projects')).structuredContent.projects, [
    { id: projectId, title: projectTitle },
  ]);
  const inaccessible = await scoped('get_task', { id: taskId });
  assert.equal(inaccessible.isError, true);
  assert.match(inaccessible.content[0].text, /^TASK_NOT_FOUND:/);
  const notes = await scoped('get_task', { id: projectTask.id, includeNotes: true });
  assert.equal(notes.isError, true);
  assert.match(notes.content[0].text, /^NOTES_NOT_PERMITTED:/);
  const denied = await scoped('update_task', {
    id: taskId,
    expectedRevision: (await readTask()).revision,
    changes: { title: 'This cross-project edit must fail' },
  });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /^TASK_NOT_FOUND:/);
  assert.equal((await readTask()).title, after.title);

  await page.evaluate(
    (id) => window.ea.revokeAssistantAccessConnection(id),
    restricted.connectionId,
  );
  assert.equal(
    (await rpc('ping', {}, { Authorization: `Bearer ${restricted.credential}` })).status,
    401,
  );
  assert.equal((await readTask()).id, taskId);
  await page.evaluate(() => {
    location.hash = '/integrations';
  });
  const assistantCard = page.getByRole('region', { name: 'Assistant access' });
  await expect(assistantCard).toBeVisible();
  await assistantCard.getByRole('button', { name: 'Settings' }).click();
  const settings = page.locator('formly-assistant-access-settings');
  await expect(settings.getByText('Smoke manager', { exact: true })).toBeVisible();
  await expect(settings.getByText('Smoke scoped assistant', { exact: true })).toHaveCount(
    0,
  );
  return { credential: manager.credential, taskId };
}

(async () => {
  try {
    let page = await launch();
    assert.equal(
      (await page.evaluate(() => window.ea.getAssistantAccessState())).isEnabled,
      false,
    );
    assert.equal(
      (await page.evaluate(() => window.ea.setAssistantAccessEnabled(true))).isListening,
      true,
      'Temporary-profile listener did not bind',
    );
    key = (await page.evaluate(() => window.ea.rotateAssistantAccessCredential()))
      .credential;
    assert.equal(
      (
        await rpc('initialize', {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'smoke', version: '1' },
        })
      ).status,
      200,
    );
    assert.equal((await rpc('ping', {}, { Authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await rpc('ping', {}, { Origin: 'https://example.com' })).status, 403);
    assert.equal((await rpc('ping', {}, { Host: 'example.com' })).status, 403);
    await page.evaluate(() =>
      window.ea.setAssistantAccessScopes(['tasks:read', 'tasks:capture']),
    );
    await waitUntilReady();
    const created = await call('create_task', {
      title: 'MCP smoke #literal',
      notes: 'smoke note',
    });
    assert.equal(created.structuredContent?.status, 'created');
    id = created.structuredContent.id;
    const task = (await call('get_task', { id })).structuredContent.task;
    assert.equal(task.title, 'MCP smoke #literal');
    assert.equal(task.projectId, 'INBOX_PROJECT');
    assert.deepEqual(task.tagIds, []);
    assert.equal(task.notes, undefined);
    assert.equal((await call('get_task', { id, includeNotes: true })).isError, true);
    await page.evaluate(() =>
      window.ea.setAssistantAccessScopes([
        'tasks:read',
        'tasks:read_notes',
        'tasks:capture',
      ]),
    );
    assert.equal(
      (await call('get_task', { id, includeNotes: true })).structuredContent.task.notes,
      'smoke note',
    );
    await page.evaluate(() => window.ea.setLocalRestApiEnabled(true));
    await app.close();
    app = undefined;
    page = await launch();
    await waitUntilReady();
    assert.equal((await fetch('http://127.0.0.1:3876/health')).status, 200);
    assert.equal(
      (await call('get_task', { id })).structuredContent.task.title,
      'MCP smoke #literal',
    );
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].minimize(),
    );
    assert.equal((await call('get_task', { id })).isError, undefined);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
    assert.equal((await call('get_task', { id })).structuredContent.task.id, id);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show());
    assert.equal((await call('get_task', { id })).structuredContent.task.id, id);
    // The hash router can canonicalize a file URL to its directory. Chromium
    // then cannot reload the directory, so reload the document entry point.
    const documentUrl = await page.evaluate(() =>
      location.protocol === 'file:'
        ? new URL('index.html', document.baseURI).href
        : location.href,
    );
    await page.goto(documentUrl, { waitUntil: 'domcontentloaded' });
    await waitUntilReady();
    assert.equal((await call('get_task', { id })).structuredContent.task.id, id);
    const manager = await exerciseNamedConnections(page);
    await app.close();
    app = undefined;
    page = await launch();
    await waitUntilReady();
    assert.equal(
      (await call('get_task', { id: manager.taskId }, manager.credential))
        .structuredContent.task.title,
      'Edited MCP task',
    );
    await page.evaluate(() => window.ea.rotateAssistantAccessCredential());
    assert.equal((await rpc('ping', {})).status, 401);
    console.log(
      'PASS: real Electron capture, named task editing, scoped grants, revocation, restart, reload and rotation',
    );
  } finally {
    if (app) await app.close();
    // Late Electron profile writes can cause transient ENOTEMPTY after exit
    // (#10296); async removal retries and picks up newly created files.
    await fs.promises.rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
