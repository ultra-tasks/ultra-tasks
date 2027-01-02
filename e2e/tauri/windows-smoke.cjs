const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { chromium, expect } = require('@playwright/test');
const { overrideWebView2 } = require('./webview2-overrides.cjs');

const execFileAsync = promisify(execFile);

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

async function connectToWebView(child, port) {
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
  throw new Error('Timed out waiting for the Tauri WebView2 debugging endpoint');
}

async function requestWindowClose(child) {
  // Send the same request as the title bar's close button while the test still
  // owns the native process and WebView connection.
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
      $process = Get-Process -Id ${child.pid} -ErrorAction Stop
      if (!$process.CloseMainWindow()) { throw 'Could not request window close' }
    `,
    ],
    { windowsHide: true, timeout: 10_000 },
  );
}

async function closeMainWindow(child, handleClose) {
  const exited = once(child, 'exit');
  await requestWindowClose(child);
  await handleClose?.();
  const timer = new AbortController();
  try {
    const [code] = await Promise.race([
      exited,
      delay(20_000, null, { signal: timer.signal }).then(() => {
        throw new Error('Tauri did not exit after the window close request');
      }),
    ]);
    expect(code).toBe(0);
  } finally {
    timer.abort();
  }
}

async function withApp(executable, profile, run) {
  const port = await reservePort();
  const webView2 = await overrideWebView2(executable, { port, userDataFolder: profile });
  let child;
  let browser;
  try {
    child = spawn(executable, { env: webView2.env, stdio: 'inherit' });
    await once(child, 'spawn');
    browser = await connectToWebView(child, port);
    const [context] = browser.contexts();
    const page = context
      .pages()
      .find((candidate) => !candidate.url().startsWith('devtools:'));
    if (!page) throw new Error('Tauri did not create its main WebView2 page');
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await run(page, child);
    expect(errors).toEqual([]);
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

// Not MainWindowHandle: once the app window hides, that finds the event loop's
// helper window, which Windows also counts as visible.
const isWindowShown = async () => {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
      $user32 = Add-Type -PassThru -Name User32 -Namespace Smoke -MemberDefinition '
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr FindWindow(IntPtr className, string title);
        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr window);'
      $window = $user32::FindWindow([IntPtr]::Zero, 'Ultra Tasks Tauri')
      if ($window -eq [IntPtr]::Zero) { throw 'The app window is gone' }
      $user32::IsWindowVisible($window)
    `,
    ],
    { windowsHide: true, timeout: 20_000 },
  );
  return stdout.trim() === 'True';
};

async function checkCloseToTray(page, child) {
  expect(await isWindowShown()).toBe(true);
  await requestWindowClose(child);
  await expect.poll(() => isWindowShown(), { timeout: 30_000 }).toBe(false);
  expect(child.exitCode).toBe(null);
  await page.evaluate(() => window.__TAURI__.core.invoke('show_or_focus'));
  await expect.poll(() => isWindowShown(), { timeout: 30_000 }).toBe(true);
}

async function setSetting(page, label, isOn) {
  await page.locator('magic-side-nav .tour-settingsMenuBtn').first().click();
  await page.getByRole('combobox', { name: 'Search settings' }).fill(label);
  await page.getByRole('option', { name: label }).click();
  const toggle = page.getByRole('switch', { name: label });
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: isOn });
  const header = page.locator('.settings-window-header');
  await header.getByRole('button', { name: 'Close' }).click();
  // Opening settings again during the closing animation would search the old window.
  await expect(header).toBeHidden();
}

function exitConfirmation(page) {
  return page.getByRole('alertdialog').filter({ hasText: 'Quit Ultra Tasks?' });
}

async function runSmoke() {
  if (process.platform !== 'win32') throw new Error('This smoke test requires Windows');
  const executable = path.resolve(
    process.argv[2] || 'src-tauri/.target/release/ultra-tasks-tauri.exe',
  );
  await fs.access(executable);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'ultra-tasks-tauri-smoke-'));
  const title = `Tauri desktop smoke ${Date.now()}`;
  try {
    await withApp(executable, profile, async (page, child) => {
      await page.waitForURL((url) => url.hostname === 'tauri.localhost', {
        timeout: 20_000,
      });
      await page.waitForLoadState('domcontentloaded');
      expect(await page.evaluate(() => window.__TAURI__?.core.isTauri())).toBe(true);
      await page.evaluate(() => {
        localStorage.setItem('SUP_ONBOARDING_PRESET_DONE', 'true');
        localStorage.setItem('SUP_ONBOARDING_HINTS_DONE', 'true');
        localStorage.setItem('SUP_IS_SHOW_TOUR', 'true');
        localStorage.setItem('SUP_EXAMPLE_TASKS_CREATED', 'true');
      });
      const hydrated = page.waitForEvent('console', {
        predicate: (message) => message.text().includes('[SP_ALL] All Data was loaded'),
        timeout: 30_000,
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await hydrated;
      await expect(page.locator('body')).toHaveClass(/\bisTauri\b/);
      expect(
        await page.evaluate(async () => {
          const fixture = 'Ultra Tasks Tauri';
          const digest = await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(fixture),
          );
          const gzipped = new Blob([fixture])
            .stream()
            .pipeThrough(new CompressionStream('gzip'));
          const decompressed = await new Response(
            gzipped.pipeThrough(new DecompressionStream('gzip')),
          ).text();
          return {
            secure: window.isSecureContext,
            locks: await navigator.locks.request(
              'test-browser-runtime',
              (lock) => lock.name,
            ),
            digestBytes: digest.byteLength,
            decompressed,
          };
        }),
      ).toEqual({
        secure: true,
        locks: 'test-browser-runtime',
        digestBytes: 32,
        decompressed: 'Ultra Tasks Tauri',
      });

      const confirmation = page.waitForEvent('dialog', { timeout: 5_000 });
      const answer = page.evaluate(
        () => window.confirm('Cancel this test confirmation') === false,
      );
      const dialog = await confirmation;
      expect(dialog.type()).toBe('confirm');
      await dialog.dismiss();
      expect(await answer).toBe(true);

      const bridge = await page.evaluate(async () => {
        const { invoke } = window.__TAURI__.core;
        const errorFrom = (command, args) => invoke(command, args).catch(String);
        return {
          externalLink: await errorFrom('open_external', { url: 'file:///example' }),
          exportPath: await errorFrom('save_text_file', {
            filename: '../example',
            data: '',
          }),
          nativeEvent: await errorFrom('plugin:event|emit', {
            event: 'desktop:add-task',
          }),
          backupPath: await errorFrom('load_backup', { name: '../example.json' }),
        };
      });
      expect(bridge.externalLink).toContain('Unsupported external link');
      expect(bridge.exportPath).toContain('file name is invalid');
      expect(bridge.backupPath).toContain('backup folder is unavailable');
      expect(bridge.nativeEvent).toMatch(/not allowed|denied/i);

      const input = page.locator('add-task-bar.global .main-input').first();
      if (!(await input.isVisible())) {
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Shift+A');
      }
      await input.fill(title, { timeout: 10_000 });
      const saved = page.waitForEvent('console', {
        predicate: (message) =>
          message.text().includes('OperationCaptureService: Processed action'),
        timeout: 20_000,
      });
      await input.press('Enter');
      await expect(page.locator('task').filter({ hasText: title })).toBeVisible({
        timeout: 20_000,
      });
      await saved;
      if (await input.isVisible()) await input.press('Escape');
      await checkCloseToTray(page, child);
      await setSetting(
        page,
        'Keep running in the tray or menu bar when the window is closed',
        false,
      );

      // The app backs up half a minute after the last change.
      const backups = path.join(profile, 'backups');
      await expect
        .poll(
          async () => {
            const [name] = await fs.readdir(backups).catch(() => []);
            return name ? fs.readFile(path.join(backups, name), 'utf8') : '';
          },
          { timeout: 60_000 },
        )
        .toContain(title);
      await setSetting(page, 'Confirm before exiting the app', true);
      await closeMainWindow(child, async () => {
        const dialog = exitConfirmation(page);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog).toBeHidden();
        await expect(page.locator('task').filter({ hasText: title })).toBeVisible();
        await requestWindowClose(child);
        await dialog.locator('[e2e="confirmBtn"]').click();
      });
    });

    await withApp(executable, profile, async (page, child) => {
      await expect(page.locator('task').filter({ hasText: title })).toBeVisible({
        timeout: 30_000,
      });
      await closeMainWindow(child, async () => {
        await exitConfirmation(page).locator('[e2e="confirmBtn"]').click();
      });
    });
    console.log(
      '1 passed (WebView2 APIs, native permissions, task creation, automatic backup, close to tray, cancel and confirm quit, and restart persistence)',
    );
  } finally {
    await fs.rm(profile, {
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
