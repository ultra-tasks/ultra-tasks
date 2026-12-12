const fs = require('node:fs/promises');
const http = require('node:http');
const { once } = require('node:events');
const { execFile } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const { expect } = require('@playwright/test');
const {
  addTask,
  createElectronLauncher,
  initialize,
  withElectron,
  withTauri,
} = require('./profile-migration-smoke.cjs');

const ROOT = path.resolve(__dirname, '../..');
const execFileAsync = promisify(execFile);
const TAURI_ORIGIN = 'http://tauri.localhost';
const API = '/api/v2/accounts';
const LOGIN = /\/login\/finish$/;
const REFRESH = /\/sessions\/refresh$/;
const CHANGES = /\/scopes\/([^/]+)\/changes$/;
const TRANSACTION = /\/scopes\/([^/]+)\/transactions$/;
const PASSWORD = 'test password for encrypted accounts';
const TASK_PREFIX = 'Account cutover smoke ';

// The sibling account harness exercises the actual account routes and PostgreSQL
// SQL against an isolated in-memory database. It does not install the production
// CORS middleware. This loopback proxy models an operator allowing the app origin
// and records only method, route and status for assertions. It forwards auth, sync
// and WebSocket traffic without inspecting request or response bodies.
async function openAccountProxy(upstream) {
  const requests = [];
  const sockets = new Set();
  const headersFor = (request) => ({ ...request.headers, host: upstream.host });
  const server = http.createServer((request, response) => {
    if (!request.url?.startsWith(`${API}/`)) {
      response.writeHead(404).end();
      return;
    }
    const origin = request.headers.origin;
    if (origin && origin !== TAURI_ORIGIN && origin !== 'null') {
      response.writeHead(403).end();
      return;
    }
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
    }
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      response.setHeader('Access-Control-Allow-Private-Network', 'true');
      response.writeHead(204).end();
      return;
    }
    const forwarded = http.request(
      new URL(request.url, upstream),
      { method: request.method, headers: headersFor(request) },
      (answer) => {
        requests.push({
          device: origin === TAURI_ORIGIN ? 'tauri' : 'electron',
          method: request.method,
          route: request.url.split('?')[0],
          status: answer.statusCode,
        });
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    forwarded.on('error', () => response.destroy());
    request.pipe(forwarded);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (request, socket, head) => {
    if (!request.url?.startsWith(`${API}/`)) {
      socket.destroy();
      return;
    }
    const forwarded = http.request(new URL(request.url, upstream), {
      method: request.method,
      headers: headersFor(request),
    });
    forwarded.on('upgrade', (answer, remote, upstreamHead) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\n');
      for (let index = 0; index < answer.rawHeaders.length; index += 2) {
        socket.write(`${answer.rawHeaders[index]}: ${answer.rawHeaders[index + 1]}\r\n`);
      }
      socket.write('\r\n');
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) remote.write(head);
      socket.pipe(remote).pipe(socket);
      remote.on('error', () => socket.destroy());
      socket.on('error', () => remote.destroy());
      socket.on('close', () => remote.destroy());
    });
    forwarded.on('response', () => socket.destroy());
    forwarded.on('error', () => socket.destroy());
    forwarded.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    received: (device, pattern) =>
      requests.filter(
        (request) =>
          request.device === device &&
          request.status >= 200 &&
          request.status < 300 &&
          pattern.test(request.route),
      ),
    close: async () => {
      const closed = once(server, 'close');
      server.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}

async function openAccount(page) {
  await page.evaluate(() => {
    window.location.hash = '#/native-sync';
  });
  const account = page.locator('native-sync');
  await expect(account).toBeVisible({ timeout: 30_000 });
  return account;
}

async function signIn(page, origin, email) {
  const account = await openAccount(page);
  const custom = account.getByRole('radio', { name: 'Custom server', exact: true });
  if (await custom.count()) await custom.check();
  await account.locator('input[name="server"]').fill(origin);
  await account.locator('input[name="identifier"]').fill(email);
  await account.locator('input[name="password"]').fill(PASSWORD);
  await account.locator('button[type="submit"]').first().click();
}

async function expectSynced(page) {
  const account = await openAccount(page);
  await expect
    .poll(
      async () => {
        // The first completed connection can navigate from Account to the workspace.
        if (!(await account.isVisible())) await openAccount(page);
        return (await account.locator('.status-label').allTextContents()).map((text) =>
          text.trim(),
        );
      },
      { timeout: 60_000 },
    )
    .toEqual(['Up to date']);
  await expect(account.locator('[role="alert"]')).toHaveCount(0);
}

async function syncNow(page) {
  const account = await openAccount(page);
  const button = account.getByRole('button', { name: 'Sync now', exact: true });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await button.click();
  await expectSynced(page);
}

async function openTasks(page) {
  await page.evaluate(() => {
    window.location.hash = '#/tag/TODAY/tasks';
  });
  await page.waitForURL((url) => url.hash.startsWith('#/tag/TODAY/tasks'));
  await expect(page.locator('main.main-content')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('native-sync')).toBeHidden();
}

async function expectTasks(page, titles) {
  await openTasks(page);
  await expect
    .poll(
      async () =>
        (await page.locator('task task-title').allTextContents())
          .map((title) => title.trim())
          .filter((title) => title.startsWith(TASK_PREFIX))
          .sort(),
      { timeout: 60_000, message: 'each expected task is visible exactly once' },
    )
    .toEqual([...titles].sort());
}

async function assertVaultUnavailableToPage(page) {
  expect(
    await page.evaluate(async () => {
      const core = window.__TAURI__?.core;
      const available = typeof core?.invoke === 'function';
      if (!available) return false;
      const secondClaim = window.consumeTauriAccountSessionStore?.() ?? null;
      const accepted = await core
        .invoke('protected_account_session', { method: 'load', capability: 'invalid' })
        .then(
          () => true,
          () => false,
        );
      return (
        window.__ULTRA_TASKS_TAURI_ACCOUNT_SYNC__ === true &&
        secondClaim === null &&
        !accepted
      );
    }),
  ).toBe(true);
}

async function validateHarness() {
  const url = new URL(process.env.E2E_ULTRA_URL ?? 'http://127.0.0.1:4244');
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.href !== `${url.origin}/`
  ) {
    throw new Error('E2E_ULTRA_URL must be the disposable account harness on 127.0.0.1');
  }
  const response = await fetch(new URL('/provider-migration-ready', url), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok || (await response.json()).ready !== true) {
    throw new Error('The disposable account harness is not ready');
  }
  return url;
}

async function verifyTauriIsolatedLauncher(executable) {
  // An older executable would ignore the account flags and open the user's normal profile.
  if (
    !(await fs.readFile(executable)).includes(
      Buffer.from('--account-profile-dir requires an absolute directory'),
    )
  ) {
    throw new Error(
      'Build an account-mode Tauri executable before launching the disposable profile',
    );
  }
  const imageName = path.basename(executable);
  const { stdout } = await execFileAsync('tasklist.exe', [
    '/FO',
    'CSV',
    '/NH',
    '/FI',
    `IMAGENAME eq ${imageName}`,
  ]);
  if (stdout.toLowerCase().includes(`"${imageName.toLowerCase()}"`)) {
    throw new Error(
      'Close the existing Tauri instance before running the disposable account smoke',
    );
  }
}

async function runSmoke() {
  if (process.platform !== 'win32') throw new Error('This smoke requires Windows');
  const executable = process.env.ULTRA_ELECTRON_EXECUTABLE;
  if (!executable)
    throw new Error('Set ULTRA_ELECTRON_EXECUTABLE to the Electron runtime');
  const tauri = path.resolve(
    process.env.ULTRA_TAURI_EXECUTABLE ??
      path.join(ROOT, 'src-tauri/.target/release/ultra-tasks-tauri.exe'),
  );
  const renderer = path.resolve(
    process.env.ULTRA_TAURI_RENDERER ?? path.join(ROOT, 'dist/tauri/browser/index.html'),
  );
  await Promise.all(
    [executable, tauri, renderer, path.join(ROOT, 'electron/main.js')].map((file) =>
      fs.access(file),
    ),
  );
  const upstream = await validateHarness();
  const mailbox = process.env.E2E_TAURI_ACCOUNT ?? 'empty';
  if (!/^[a-z][a-z0-9]+$/.test(mailbox))
    throw new Error('Select a seeded harness username');
  const email = `${mailbox}@example.test`;
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'ultra-account-cutover-'));
  const electron = {
    executable: path.resolve(executable),
    launcher: path.join(temporary, 'electron-launcher'),
    profile: path.join(temporary, 'electron-profile'),
    downloads: path.join(temporary, 'downloads'),
    renderer,
  };
  const tauriProfile = path.join(temporary, 'tauri-account-profile');
  const tauriVault = path.join(tauriProfile, 'vault/account-session.v1.dpapi');
  const electronVault = path.join(electron.profile, 'account-session.enc');
  const seed = `${TASK_PREFIX}before cutover`;
  const fromTauri = `${TASK_PREFIX}from Tauri`;
  const fromElectron = `${TASK_PREFIX}from Electron`;
  const rollback = `${TASK_PREFIX}while Electron was closed`;
  const proxy = await openAccountProxy(upstream);
  try {
    await fs.mkdir(electron.downloads);
    await fs.mkdir(tauriProfile);
    await createElectronLauncher(electron.launcher);
    await withElectron(electron, async (source) => {
      await initialize(source, /\bisElectron\b/, true, pathToFileURL(renderer).href);
      await openTasks(source);
      await addTask(source, seed);
      await signIn(source, proxy.origin, email);
      await expectSynced(source);
      await expectTasks(source, [seed]);
      await fs.access(electronVault);
      console.log(
        'Disposable Electron signed in and committed its initial account dataset',
      );
      await verifyTauriIsolatedLauncher(tauri);
      await withTauri(
        tauri,
        tauriProfile,
        async (target) => {
          await initialize(target, /\bisTauri\b/, true);
          await expectTasks(target, []);
          await assertVaultUnavailableToPage(target);
          await signIn(target, proxy.origin, email);
          // Fresh client draws the account's baseline. No local backup is imported.
          await expectTasks(target, [seed]);
          await expectSynced(target);
          const ciphertext = await fs.readFile(tauriVault);
          expect(ciphertext.length).toBeGreaterThan(100);
          expect(ciphertext.includes(Buffer.from(PASSWORD))).toBe(false);
          expect(proxy.received('tauri', LOGIN)).toHaveLength(1);
          expect(proxy.received('electron', LOGIN)).toHaveLength(1);
          expect(proxy.received('tauri', CHANGES).length).toBeGreaterThan(0);

          await openTasks(target);
          await addTask(target, fromTauri);
          await syncNow(target);
          await syncNow(source);
          await expectTasks(source, [seed, fromTauri]);
          await addTask(source, fromElectron);
          await syncNow(source);
          await syncNow(target);
          await expectTasks(target, [seed, fromTauri, fromElectron]);
          console.log(
            'Fresh Tauri sign-in downloaded the existing data and synced both directions',
          );
        },
        { accountSync: true },
      );
    });

    const originalElectronVault = await fs.readFile(electronVault);
    const tauriRefreshes = proxy.received('tauri', REFRESH).length;
    await withTauri(
      tauri,
      tauriProfile,
      async (target) => {
        await initialize(target, /\bisTauri\b/, false);
        await expectSynced(target);
        expect(proxy.received('tauri', LOGIN)).toHaveLength(1);
        expect(proxy.received('tauri', REFRESH).length).toBeGreaterThan(tauriRefreshes);
        await expectTasks(target, [seed, fromTauri, fromElectron]);
        const transactions = proxy.received('tauri', TRANSACTION).length;
        await addTask(target, rollback);
        await syncNow(target);
        expect(proxy.received('tauri', TRANSACTION).length).toBeGreaterThan(transactions);
      },
      { accountSync: true },
    );

    expect((await fs.readFile(electronVault)).equals(originalElectronVault)).toBe(true);
    const electronRefreshes = proxy.received('electron', REFRESH).length;
    await withElectron(electron, async (source) => {
      await initialize(source, /\bisElectron\b/, false);
      await expectSynced(source);
      await expectTasks(source, [seed, fromTauri, fromElectron, rollback]);
      expect(proxy.received('electron', LOGIN)).toHaveLength(1);
      expect(proxy.received('electron', REFRESH).length).toBeGreaterThan(
        electronRefreshes,
      );
      console.log(
        'Tauri restored its protected session and Electron received edits made after cutover',
      );
      await withTauri(
        tauri,
        tauriProfile,
        async (target) => {
          await initialize(target, /\bisTauri\b/, false);
          await expectSynced(target);
          const account = await openAccount(target);
          await account.locator('details.account-options > summary').click();
          await account.getByRole('button', { name: 'Sign out of this device' }).click();
          await expect(
            account.getByRole('button', { name: 'Sync now', exact: true }),
          ).toHaveCount(0);
          await expect
            .poll(async () => {
              try {
                await fs.access(tauriVault);
                return true;
              } catch (error) {
                if (error.code === 'ENOENT') return false;
                throw error;
              }
            })
            .toBe(false);
        },
        { accountSync: true },
      );
      await syncNow(source);
      await expectTasks(source, [seed, fromTauri, fromElectron, rollback]);
    });

    const observedScopes = new Set(
      ['electron', 'tauri'].flatMap((device) =>
        proxy.received(device, CHANGES).map(({ route }) => CHANGES.exec(route)[1]),
      ),
    );
    expect(observedScopes.size).toBe(1);
    console.log(
      '1 passed (real Electron and Tauri sign-in, bidirectional account sync, DPAPI relaunch, and rollback to Electron)',
    );
  } finally {
    await proxy.close();
    await fs.rm(temporary, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 250,
    });
  }
}

runSmoke().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
