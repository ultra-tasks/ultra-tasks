const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { chromium, expect } = require('@playwright/test');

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

async function closeMainWindow(child) {
  const exited = once(child, 'exit');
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
  const env = {
    ...process.env,
    WEBVIEW2_USER_DATA_FOLDER: profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  };
  const child = spawn(executable, { env, stdio: 'inherit' });
  let browser;
  try {
    await once(child, 'spawn');
    browser = await connectToWebView(child, port);
    const [context] = browser.contexts();
    const page = context
      .pages()
      .find((candidate) => !candidate.url().startsWith('devtools:'));
    if (!page) throw new Error('Tauri did not create its main WebView2 page');
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await run(page);
    expect(errors).toEqual([]);
    await closeMainWindow(child);
  } finally {
    try {
      await browser?.close();
    } finally {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
    }
  }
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
    await withApp(executable, profile, async (page) => {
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
      expect(await page.evaluate(() => typeof window.crypto.subtle?.digest)).toBe(
        'function',
      );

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
        };
      });
      expect(bridge.externalLink).toContain('Unsupported external link');
      expect(bridge.exportPath).toContain('file name is invalid');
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
    });

    await withApp(executable, profile, async (page) => {
      await expect(page.locator('task').filter({ hasText: title })).toBeVisible({
        timeout: 30_000,
      });
    });
    console.log(
      '1 passed (WebView2 launch, native permissions, task creation, clean quit, and restart persistence)',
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
