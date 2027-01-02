const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const { _electron, chromium, expect } = require('@playwright/test');
const { decrypt } = require('@sp/sync-core');
const { overrideWebView2 } = require('./webview2-overrides.cjs');

const execFileAsync = promisify(execFile);
const repo = path.resolve(__dirname, '../..');
const backupFixture = path.join(repo, 'e2e/fixtures/test-backup-with-archives.json');
const archiveTitles = [
  'E2E Archive Import - Young Archived Task 1',
  'E2E Archive Import - Young Archived Task 2',
  'E2E Archive Import - Old Archived Task',
];
const passphrase = 'Disposable migration passphrase';
const activeTitle = 'Electron profile migration active task';
const tauriOnlyTitle = 'Task made in the Tauri trial';
const issueId = 'migration-smoke-jira';
const issuePassword = 'Synthetic_issue_credential_for_migration';

async function seedBackup(file) {
  const fixture = JSON.parse(await fs.readFile(backupFixture, 'utf8'));
  fixture.data.issueProvider = {
    ids: [issueId],
    entities: {
      [issueId]: {
        id: issueId,
        issueProviderKey: 'JIRA',
        isEnabled: true,
        isAutoPoll: false,
        isAutoAddToBacklog: false,
        _isBlockAccess: false,
        host: 'https://migration-smoke.invalid',
        userName: 'migration-smoke',
        password: issuePassword,
        usePAT: true,
        isAllowSelfSignedCertificate: false,
        searchJqlQuery: '',
        autoAddBacklogJqlQuery: '',
        isWorklogEnabled: false,
        isAddWorklogOnSubTaskDone: false,
        worklogDialogDefaultTime: 'AllTime',
        isUpdateIssueFromLocal: false,
        isShowComponents: false,
        isCheckToReAssignTicketOnTaskStart: false,
        storyPointFieldId: null,
        isTransitionIssuesEnabled: false,
        transitionConfig: { IN_PROGRESS: 'DO_NOT', DONE: 'DO_NOT' },
        availableTransitions: [],
        userToAssignOnDone: null,
      },
    },
  };
  await fs.writeFile(file, JSON.stringify(fixture), { flag: 'wx' });
}

async function createElectronLauncher(directory) {
  await fs.mkdir(directory);
  await fs.writeFile(
    path.join(directory, 'package.json'),
    JSON.stringify({ name: 'ultra-tasks-migration-smoke', main: 'launch.cjs' }),
  );
  // Set the paths before the actual Electron code takes its single-instance
  // lock, initializes IPC, or requests shell integration on Windows.
  await fs.writeFile(
    path.join(directory, 'launch.cjs'),
    `
      const { app, shell } = require('electron');
      const path = require('node:path');
      const profile = process.env.SP_MIGRATION_ELECTRON_PROFILE;
      app.setPath('appData', path.dirname(profile));
      app.setPath('userData', profile);
      app.setPath('sessionData', profile);
      app.setPath('downloads', process.env.SP_MIGRATION_DOWNLOADS);
      app.setAsDefaultProtocolClient = () => false;
      shell.openExternal = async () => { throw new Error('External links disabled in test'); };
      shell.showItemInFolder = () => {};
      require(${JSON.stringify(path.join(repo, 'electron/main.js'))});
    `,
  );
}

async function initialize(page, bodyClass, fresh, startUrl) {
  await expect(page.locator('body')).toHaveClass(bodyClass, { timeout: 30_000 });
  if (fresh) {
    await page.evaluate(() => {
      for (const key of [
        'SUP_ONBOARDING_PRESET_DONE',
        'SUP_ONBOARDING_HINTS_DONE',
        'SUP_IS_SHOW_TOUR',
        'SUP_EXAMPLE_TASKS_CREATED',
      ]) {
        localStorage.setItem(key, 'true');
      }
    });
    const loaded = page.waitForEvent('console', {
      predicate: (message) => message.text().includes('[SP_ALL] All Data was loaded'),
      timeout: 30_000,
    });
    if (startUrl) await page.goto(startUrl, { waitUntil: 'domcontentloaded' });
    else await page.reload({ waitUntil: 'domcontentloaded' });
    await loaded;
  }
  await expect(page.locator('.route-wrapper').first()).toBeVisible({ timeout: 30_000 });
}

async function withElectron({ executable, launcher, profile, downloads, renderer }, run) {
  const rendererUrl = pathToFileURL(renderer);
  const electron = await _electron.launch({
    executablePath: executable,
    args: [
      launcher,
      `--custom-url=${rendererUrl.href}`,
      `--user-data-dir=${profile}`,
      '--disable-tray',
    ],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      SP_MIGRATION_ELECTRON_PROFILE: profile,
      SP_MIGRATION_DOWNLOADS: downloads,
    },
    timeout: 60_000,
  });
  try {
    const page = await electron.firstWindow();
    await page.waitForURL(
      (url) =>
        url.protocol === rendererUrl.protocol && url.pathname === rendererUrl.pathname,
    );
    await expect
      .poll(() =>
        page.evaluate(() => window.ea?.getUserDataPath()).catch(() => undefined),
      )
      .toBe(profile);
    await run(page, electron);
  } finally {
    await electron.close();
  }
}

async function reservePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function connectToTauri(child, port) {
  const endpoint = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Tauri exited before WebView2 opened (${child.exitCode})`);
    }
    const response = await fetch(`${endpoint}/json/list`, {
      signal: AbortSignal.timeout(1_000),
    }).catch(() => undefined);
    if (
      response?.ok &&
      (await response.json()).some((target) => target.type === 'page')
    ) {
      return chromium.connectOverCDP(endpoint, { timeout: 10_000 });
    }
    await delay(200);
  }
  throw new Error('Timed out waiting for packaged Tauri');
}

async function closeTauri(page, child) {
  // Closing hides to the tray by default; this smoke needs the app to quit.
  await page.evaluate(() =>
    window.__TAURI__.core.invoke('set_close_to_tray', { isEnabled: false }),
  );
  const exited = once(child, 'exit');
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `if (!(Get-Process -Id ${child.pid} -ErrorAction Stop).CloseMainWindow()) { throw 'Could not close Tauri' }`,
    ],
    { windowsHide: true, timeout: 10_000 },
  );
  const timer = new AbortController();
  try {
    const [code] = await Promise.race([
      exited,
      delay(20_000, null, { signal: timer.signal }).then(() => {
        throw new Error('Tauri did not quit after closing its window');
      }),
    ]);
    expect(code).toBe(0);
  } finally {
    timer.abort();
  }
}

async function withTauri(executable, profile, run, { accountSync = false } = {}) {
  const port = await reservePort();
  const args = accountSync ? ['--account-sync', '--account-profile-dir', profile] : [];
  const webView2 = await overrideWebView2(executable, {
    port,
    userDataFolder: accountSync ? undefined : profile,
  });
  let child;
  let browser;
  try {
    child = spawn(executable, args, { env: webView2.env, stdio: 'inherit' });
    await once(child, 'spawn');
    browser = await connectToTauri(child, port);
    const [context] = browser.contexts();
    const page = context
      .pages()
      .find((candidate) => !candidate.url().startsWith('devtools:'));
    expect(page).toBeDefined();
    await page.waitForURL((url) => url.hostname === 'tauri.localhost');
    await run(page);
    await closeTauri(page, child);
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        if (child?.pid && child.exitCode === null && child.signalCode === null) {
          const exited = once(child, 'exit');
          child.kill();
          await exited;
        }
      } finally {
        await webView2.restore();
      }
    }
  }
}

async function openImportAndExport(page) {
  const settings = page.locator('config-page');
  if (!(await settings.isVisible())) {
    await page.locator('magic-side-nav .tour-settingsMenuBtn').first().click();
  }
  const panel = page.locator('file-imex');
  if (!(await panel.isVisible())) {
    await settings.getByRole('button', { name: 'Import & export', exact: true }).click();
  }
  await expect(panel).toBeVisible();
}

async function closeSettings(page) {
  const header = page.locator('.settings-window-header');
  if (await header.isVisible()) {
    await header.getByRole('button', { name: 'Close' }).click();
    await expect(header).toBeHidden();
  }
}

async function addTask(page, title) {
  const input = page.locator('add-task-bar.global .main-input').first();
  if (!(await input.isVisible())) {
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Shift+A');
  }
  await input.fill(title);
  const saved = page.waitForEvent('console', {
    predicate: (message) =>
      message.text().includes('OperationCaptureService: Processed action'),
    timeout: 20_000,
  });
  await input.press('Enter');
  await expect(page.locator('task').filter({ hasText: title })).toBeVisible();
  await saved;
  if (await input.isVisible()) await input.press('Escape');
}

async function readCurrentEntries(page, stores) {
  return page.evaluate(async (names) => {
    if (!(await indexedDB.databases()).some(({ name }) => name === 'SUP_OPS')) return [];
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('SUP_OPS');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction(names);
      return await Promise.all(
        names.map(
          (store) =>
            new Promise((resolve, reject) => {
              const request = tx.objectStore(store).get('current');
              request.onsuccess = () => resolve(request.result);
              request.onerror = () => reject(request.error);
            }),
        ),
      );
    } finally {
      db.close();
    }
  }, stores);
}

async function archivedTaskTitles(page) {
  const archives = await readCurrentEntries(page, ['archive_young', 'archive_old']);
  return archives.flatMap((archive) =>
    Object.values(archive?.data?.task?.entities ?? {}).map((task) => task.title),
  );
}

async function assertIssueCredential(page, isEnabled) {
  const [entry] = await readCurrentEntries(page, ['state_cache']);
  const provider = entry?.state?.issueProvider?.entities?.[issueId];
  expect(provider?.password === issuePassword).toBe(true);
  expect(provider?.isEnabled).toBe(isEnabled);
}

async function assertArchive(page) {
  await expect
    .poll(() => archivedTaskTitles(page))
    .toEqual(expect.arrayContaining(archiveTitles));
}

async function enterPassphrase(page, value, creating = false) {
  const dialog = page.locator('backup-passphrase-dialog');
  const password = dialog.locator('input[name=passphrase]');
  await password.click();
  await password.fill(value);
  const proceed = dialog.getByRole('button', { name: 'Continue' });
  if (creating) {
    await expect(proceed).toBeDisabled();
    await dialog.locator('input[name=confirm]').fill(value);
  }
  await expect(proceed).toBeEnabled();
  await proceed.click();
  await expect(dialog).toBeHidden();
}

function seedProtectedSession(electron) {
  return electron.evaluate(({ app, safeStorage }) => {
    const fs = process.getBuiltinModule('node:fs');
    const path = process.getBuiltinModule('node:path');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('DPAPI is unavailable');
    const sample = {
      v: 1,
      serverUrl: 'https://migration-smoke.invalid',
      accountId: '68e74776-7518-4d12-be8f-523bda4b3041',
      serverId: '34ffd3d5-b869-4f82-bb6e-47173fffccb4',
      masterKey: 'M'.repeat(43),
      refreshToken: 'Synthetic_migration_refresh_credential_000000',
    };
    const sealed = safeStorage.encryptString(JSON.stringify(sample)).toString('base64');
    fs.writeFileSync(path.join(app.getPath('userData'), 'account-session.enc'), sealed, {
      flag: 'wx',
    });
    return {
      sealed,
      refreshToken: sample.refreshToken,
    };
  });
}

function readProtectedSession(electron) {
  return electron.evaluate(({ app, safeStorage }) => {
    const fs = process.getBuiltinModule('node:fs');
    const path = process.getBuiltinModule('node:path');
    const sealed = fs.readFileSync(
      path.join(app.getPath('userData'), 'account-session.enc'),
      'utf8',
    );
    const opened = safeStorage.decryptString(Buffer.from(sealed, 'base64'));
    return { sealed, refreshToken: JSON.parse(opened).refreshToken };
  });
}

async function runSmoke() {
  if (process.platform !== 'win32') throw new Error('This smoke test requires Windows');
  const electronExecutable = process.env.ULTRA_ELECTRON_EXECUTABLE;
  if (!electronExecutable)
    throw new Error('Set ULTRA_ELECTRON_EXECUTABLE to an unpackaged Electron runtime');
  const tauriExecutable = path.resolve(
    process.argv[2] || 'src-tauri/.target/release/ultra-tasks-tauri.exe',
  );
  const renderer = path.resolve(
    process.env.ULTRA_ELECTRON_RENDERER ?? 'dist/tauri/browser/index.html',
  );
  for (const file of [
    electronExecutable,
    tauriExecutable,
    renderer,
    path.join(repo, 'electron/main.js'),
  ])
    await fs.access(file);
  const { stdout } = await execFileAsync('tasklist.exe', [
    '/FI',
    `IMAGENAME eq ${path.basename(tauriExecutable)}`,
    '/FO',
    'CSV',
    '/NH',
  ]);
  if (
    stdout.toLowerCase().includes(`"${path.basename(tauriExecutable).toLowerCase()}"`)
  ) {
    throw new Error('Close other Ultra Tasks Tauri instances before the migration smoke');
  }
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ultra-tasks-profile-migration-'));
  const electron = {
    executable: path.resolve(electronExecutable),
    launcher: path.join(temp, 'electron-launcher'),
    profile: path.join(temp, 'electron-profile'),
    downloads: path.join(temp, 'downloads'),
    renderer,
  };
  const tauriProfile = path.join(temp, 'tauri-profile');
  const backupImportProfile = path.join(temp, 'tauri-backup-import-profile');
  const seededBackup = path.join(temp, 'source-backup.json');
  let protectedSession;
  let migrationFile;
  let encryptedBackupFile;
  try {
    await fs.mkdir(electron.profile);
    await fs.mkdir(electron.downloads);
    await createElectronLauncher(electron.launcher);
    await seedBackup(seededBackup);
    await withElectron(electron, async (page, main) => {
      await initialize(page, /\bisElectron\b/, true, pathToFileURL(renderer).href);
      await openImportAndExport(page);
      const imported = page.waitForEvent('console', {
        predicate: (message) => message.text().includes('Load(import) all data'),
        timeout: 30_000,
      });
      await page.locator('file-imex input#file').setInputFiles(seededBackup);
      await page.locator('dialog-confirm [e2e="confirmBtn"]').click();
      await imported;
      await closeSettings(page);
      await addTask(page, activeTitle);
      await assertArchive(page);
      await assertIssueCredential(page, true);
      protectedSession = await seedProtectedSession(main);

      await openImportAndExport(page);
      const backupExport = page.locator('file-imex .export-section');
      await backupExport.getByRole('switch', { name: 'Encrypt this export' }).click();
      await backupExport
        .getByRole('button', { name: 'Ultra Tasks backup (.json)' })
        .click();
      await enterPassphrase(page, passphrase, true);
      const backupFiles = async () =>
        (await fs.readdir(electron.downloads)).filter((name) =>
          /^sp-backup_.*\.json$/.test(name),
        );
      await expect.poll(backupFiles, { timeout: 30_000 }).toHaveLength(1);
      encryptedBackupFile = path.join(electron.downloads, (await backupFiles())[0]);
      const backupEnvelope = JSON.parse(await fs.readFile(encryptedBackupFile, 'utf8'));
      expect(backupEnvelope.format).toBe('ultra-tasks-encrypted-backup');
      const sourceBackup = JSON.parse(
        await decrypt(backupEnvelope.ciphertext, passphrase),
      );
      expect(sourceBackup.data.issueProvider.entities[issueId].isEnabled).toBe(true);

      await page
        .getByRole('button', { name: 'Export migration file', exact: true })
        .click();
      await enterPassphrase(page, passphrase, true);
      const exportedFiles = async () =>
        (await fs.readdir(electron.downloads)).filter((name) =>
          /^ultra-tasks-migration_.*\.utprofile$/.test(name),
        );
      await expect.poll(exportedFiles, { timeout: 30_000 }).toHaveLength(1);
      migrationFile = path.join(electron.downloads, (await exportedFiles())[0]);
      const contents = await fs.readFile(migrationFile, 'utf8');
      expect(contents.includes(activeTitle)).toBe(false);
      expect(contents.includes(protectedSession.refreshToken)).toBe(false);
      expect(contents.includes(protectedSession.sealed)).toBe(false);
      expect(contents.includes(issuePassword)).toBe(false);
      expect(contents.includes(passphrase)).toBe(false);
      const envelope = JSON.parse(contents);
      expect(envelope.format).toBe('ultra-tasks-electron-profile');
      const decrypted = await decrypt(envelope.ciphertext, passphrase);
      expect(decrypted.includes(activeTitle)).toBe(true);
      expect(decrypted.includes(protectedSession.refreshToken)).toBe(false);
      expect(decrypted.includes(protectedSession.sealed)).toBe(false);
      const issue = JSON.parse(decrypted).data.issueProvider.entities[issueId];
      expect(issue?.password === issuePassword).toBe(true);
      expect(issue?.isEnabled).toBe(false);
    });

    await withTauri(tauriExecutable, backupImportProfile, async (page) => {
      await initialize(page, /\bisTauri\b/, false);
      const welcome = page.locator('first-run-setup');
      await welcome.getByRole('button', { name: /restore backup/i }).click();
      await welcome.getByRole('button', { name: 'Continue' }).click();
      const picker = page.locator('input#electron-profile-migration-input');
      const preview = page.locator('#electron-profile-migration-preview');

      await picker.setInputFiles(seededBackup);
      await enterPassphrase(page, passphrase);
      await expect(page.locator('profile-migration [role=alert]')).toBeVisible();
      await expect(preview).toBeHidden();
      expect(await archivedTaskTitles(page)).toEqual([]);

      await picker.setInputFiles(encryptedBackupFile);
      await enterPassphrase(page, passphrase);
      await expect(preview.locator('dd')).toHaveText(['2', '3']);
      await preview.getByRole('button', { name: 'Apply migration' }).click();
      await expect(
        page.getByText('Migration complete. This Tauri profile is local only.'),
      ).toBeVisible();
      await closeSettings(page);
      await expect(page.locator('task').filter({ hasText: activeTitle })).toBeVisible();
      await assertArchive(page);
      await assertIssueCredential(page, false);
    });

    await withTauri(tauriExecutable, tauriProfile, async (page) => {
      await initialize(page, /\bisTauri\b/, false);
      const welcome = page.locator('first-run-setup');
      await welcome.getByRole('button', { name: /restore backup/i }).click();
      await welcome.getByRole('button', { name: 'Continue' }).click();
      const picker = page.locator('input#electron-profile-migration-input');
      const preview = page.locator('#electron-profile-migration-preview');
      await picker.setInputFiles(migrationFile);
      await enterPassphrase(page, 'incorrect migration passphrase');
      await expect(page.locator('profile-migration [role=alert]')).toBeVisible();
      await expect(preview).toBeHidden();
      expect(await archivedTaskTitles(page)).toEqual([]);

      await picker.setInputFiles(migrationFile);
      await enterPassphrase(page, passphrase);
      await expect(preview).toBeVisible();
      await expect(preview.getByText('Active tasks', { exact: true })).toBeVisible();
      await expect(preview.getByText('Archived tasks', { exact: true })).toBeVisible();
      await expect(preview.locator('dd')).toHaveText(['2', '3']);
      expect(await archivedTaskTitles(page)).toEqual([]);
      await preview
        .getByRole('button', { name: /apply migration|import profile/i })
        .click();
      await expect(
        page.getByText('Migration complete. This Tauri profile is local only.'),
      ).toBeVisible();
      await closeSettings(page);
      await expect(page.locator('task').filter({ hasText: activeTitle })).toBeVisible();
      await assertArchive(page);
      await assertIssueCredential(page, false);
      await addTask(page, tauriOnlyTitle);
      expect(
        await page.evaluate((credential) => {
          return JSON.stringify([
            Object.entries(localStorage),
            Object.entries(sessionStorage),
          ]).includes(credential);
        }, protectedSession.refreshToken),
      ).toBe(false);
    });
    await expect(
      fs.access(path.join(tauriProfile, 'account-session.enc')),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    await withTauri(tauriExecutable, tauriProfile, async (page) => {
      await initialize(page, /\bisTauri\b/, false);
      // The relaunched app shows its frame before the first page on a busy machine.
      await expect(page.locator('task').filter({ hasText: activeTitle })).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        page.locator('task').filter({ hasText: tauriOnlyTitle }),
      ).toBeVisible();
      await assertArchive(page);
      await assertIssueCredential(page, false);
      await openImportAndExport(page);
      await page
        .locator('input#electron-profile-migration-input')
        .setInputFiles(migrationFile);
      const populated = page.getByText('This Tauri profile already contains data.', {
        exact: false,
      });
      const dialog = page.locator('backup-passphrase-dialog');
      await expect(populated.or(dialog)).toBeVisible();
      if (await dialog.isVisible()) {
        await enterPassphrase(page, passphrase);
        const apply = page
          .locator('#electron-profile-migration-preview')
          .getByRole('button', {
            name: /apply migration|import profile/i,
          });
        await expect(populated.or(apply)).toBeVisible();
        if (await apply.isVisible()) await apply.click();
      }
      await expect(populated).toBeVisible();
      await closeSettings(page);
      await expect(
        page.locator('task').filter({ hasText: tauriOnlyTitle }),
      ).toBeVisible();
      await assertArchive(page);
      await expect(page.locator('magic-side-nav [href="#/account"]')).toHaveCount(1);
      await expect(page.locator('main-header .sync-btn')).toHaveCount(0);
      await page.evaluate(() => {
        window.location.hash = '#/account';
      });
      // Without an account the page only offers to sign in, which restarts the app.
      await expect(page.locator('tauri-profile-switch .sign-in')).toBeVisible();
      await expect(page.locator('account-sync-summary')).toHaveCount(0);
    });

    await withElectron(electron, async (page, main) => {
      await initialize(page, /\bisElectron\b/, false);
      await expect(page.locator('task').filter({ hasText: activeTitle })).toBeVisible();
      await expect(page.locator('task').filter({ hasText: tauriOnlyTitle })).toHaveCount(
        0,
      );
      await assertArchive(page);
      const rolledBack = await readProtectedSession(main);
      expect(rolledBack.sealed === protectedSession.sealed).toBe(true);
      expect(rolledBack.refreshToken === protectedSession.refreshToken).toBe(true);
      await assertIssueCredential(page, true);
    });
    console.log(
      '1 passed (encrypted Electron backup and migration export, offline Tauri import and restart, Electron rollback, portable and DPAPI credential checks)',
    );
  } finally {
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

if (require.main === module) {
  runSmoke().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { addTask, createElectronLauncher, initialize, withElectron, withTauri };
