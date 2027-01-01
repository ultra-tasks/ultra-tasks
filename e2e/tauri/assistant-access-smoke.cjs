// Checks the assistant (MCP) endpoint of a built Tauri app over HTTP:
//   node e2e/tauri/assistant-access-smoke.cjs <path to the app executable>
// Uses an isolated profile; quit any app using port 3876 before running. Linux
// needs a display (xvfb-run). Access is switched on through the settings file, so
// no WebView automation is needed and every platform runs the same checks.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const executable = process.argv[2];
if (!executable) throw new Error('Pass the path to the built Tauri executable');

const PORT = 3876;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ultra-tauri-mcp-'));
// Only Linux can move the default profile. Elsewhere the account profile is the
// one that takes a directory; it stays signed out.
const isLinux = process.platform === 'linux';
const profile = path.join(root, isLinux ? 'app.ultratasks.tauri' : 'account');
const settingsFile = path.join(
  profile,
  isLinux ? 'assistant-access.json' : 'account-assistant-access.json',
);
const appArgs = isLinux ? [] : ['--account-sync', '--account-profile-dir', profile];
let app;

const launch = async () => {
  app = spawn(executable, appArgs, {
    stdio: 'inherit',
    env: { ...process.env, ...(isLinux ? { XDG_DATA_HOME: root } : {}) },
  });
  await once(app, 'spawn');
};

const quit = async () => {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, 'exit');
  app.kill();
  await exited;
};

const poll = async (description, check, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    if (app.exitCode !== null) throw new Error(`The app exited (${app.exitCode})`);
    try {
      last = await check();
      if (last === true) return;
    } catch (error) {
      last = error.message;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting until ${description}: ${JSON.stringify(last)}`);
};

const newConnection = (name, scopes, projectIds) => {
  const id = randomBytes(12).toString('hex');
  const key = `sp_mcp_connection_${id}_${randomBytes(32).toString('base64url')}`;
  const verifier = createHash('sha256').update(key).digest('hex');
  return { key, stored: { id, verifier, name, client: 'other', scopes, projectIds } };
};

const send = (body, { method = 'POST', url = '/mcp', headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port: PORT, method, path: url, headers, timeout: 60_000 },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: text ? JSON.parse(text) : undefined,
          });
        });
      },
    );
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('MCP request timed out')));
    request.end(body ?? undefined);
  });

const rpc = (key, method, params, headers = {}) =>
  send(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
      ...headers,
    },
  });

const call = async (key, name, args = {}) => {
  const reply = await rpc(key, 'tools/call', { name, arguments: args });
  assert.equal(reply.status, 200);
  assert.ok(reply.body.result, `Expected a tool result: ${JSON.stringify(reply.body)}`);
  return reply.body.result;
};

const data = async (...args) => {
  const result = await call(...args);
  assert.ok(!result.isError, JSON.stringify(result.content));
  return result.structuredContent;
};

const checkRefusals = async (key) => {
  const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  const auth = { Authorization: `Bearer ${key}` };
  const status = async (options, body = ping) => (await send(body, options)).status;

  assert.equal(await status({ headers: auth }), 200);
  assert.equal(await status({ headers: { ...auth, Host: 'attacker.example' } }), 403);
  for (const Origin of ['https://attacker.example', 'null', 'tauri://localhost']) {
    assert.equal(await status({ headers: { ...auth, Origin } }), 403);
  }
  assert.equal(await status({ headers: auth, url: '/tasks' }), 404);
  // Without a body: Node sends one on GET unframed, which breaks the next request.
  assert.equal(await status({ headers: auth, method: 'GET' }, null), 405);
  const unauthorized = await send(ping);
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers['www-authenticate'], 'Bearer');
  assert.equal(await status({ headers: { Authorization: `Bearer ${key}x` } }), 401);
  assert.equal(await status({ headers: auth }, 'x'.repeat(64 * 1024 + 1)), 413);
  assert.equal(await status({ headers: auth }, '{'), 400);
  assert.equal(
    await status({ headers: { ...auth, 'MCP-Protocol-Version': '2026-07-28' } }),
    400,
  );
  const notification = JSON.stringify({
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  assert.equal(await status({ headers: auth }, notification), 202);
};

const checkTasks = async (manager, outsider) => {
  const { result } = (
    await rpc(manager, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} })
  ).body;
  assert.equal(result.protocolVersion, '2025-11-25');
  assert.equal(result.serverInfo.name, 'ultra-tasks');

  const toolNames = async (key) =>
    (await rpc(key, 'tools/list')).body.result.tools.map(({ name }) => name);
  assert.ok((await toolNames(manager)).includes('delete_tasks'));
  const outsiderTools = await toolNames(outsider);
  assert.ok(outsiderTools.includes('list_tasks'));
  assert.ok(!outsiderTools.includes('add_task'));

  const newTask = {
    requestId: 'smoke-tauri-add',
    title: 'Tauri MCP task',
    notes: 'Notes für später',
    projectId: 'INBOX_PROJECT',
  };
  const { id, status } = await data(manager, 'add_task', newTask);
  assert.equal(status, 'created');
  assert.deepEqual(await data(manager, 'add_task', newTask), { id, status: 'unchanged' });

  const read = async () =>
    (await data(manager, 'get_task', { id, includeNotes: true })).task;
  const before = await read();
  assert.equal(before.notes, newTask.notes);
  const edit = {
    id,
    expectedRevision: before.revision,
    changes: { title: 'Renamed Tauri task', dueDay: '2099-05-04' },
  };
  assert.equal((await data(manager, 'update_task', edit)).status, 'updated');
  const stale = await call(manager, 'update_task', edit);
  assert.match(stale.content[0].text, /^TASK_CHANGED:/);

  const after = await read();
  assert.equal(after.title, edit.changes.title);
  assert.equal(after.dueDay, edit.changes.dueDay);
  await data(manager, 'set_task_completed', {
    id,
    expectedRevision: after.revision,
    isDone: true,
  });
  assert.equal((await read()).isDone, true);

  // The other connection is limited to a project that does not hold the task.
  const visible = await data(outsider, 'list_tasks', { includeDone: true });
  assert.deepEqual(visible.tasks, []);
  assert.equal((await call(outsider, 'get_task', { id })).isError, true);
  return id;
};

(async () => {
  const manager = newConnection(
    'Smoke manager',
    [
      'tasks:read',
      'tasks:read_notes',
      'tasks:create',
      'tasks:edit',
      'tasks:complete',
      'tasks:delete',
    ],
    null,
  );
  const outsider = newConnection('Smoke outsider', ['tasks:read'], ['another-project']);
  try {
    if (!isLinux) {
      // The app only accepts an account profile that it created itself.
      await launch();
      await poll('the profile exists', () => fs.existsSync(path.join(profile, 'vault')));
      await quit();
    }
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({ isEnabled: true, connections: [manager.stored, outsider.stored] }),
      { mode: 0o600 },
    );

    const ready = async () => (await data(manager.key, 'get_status')).isReady === true;
    await launch();
    await poll('the app answers assistants', ready);
    await checkRefusals(manager.key);
    const id = await checkTasks(manager.key, outsider.key);
    await quit();

    await launch();
    await poll('the app answers after a restart', ready);
    const { task } = await data(manager.key, 'get_task', { id });
    assert.equal(task.title, 'Renamed Tauri task');
    console.log('Tauri assistant access smoke passed');
  } finally {
    await quit();
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      // WebView2 can hold its files a little longer. Never hide a failed check.
      console.warn(`Could not remove the test profile (${error.code})`);
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
