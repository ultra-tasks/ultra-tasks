// Temporary check of close to tray in the real Electron app.
const { _electron } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isMac = process.platform === 'darwin';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tray-check-'));
const out = path.resolve('tray-check-out');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
};
const shot = (name) => {
  if (isMac) execSync(`screencapture -x "${path.join(out, name)}.png"`);
};
const launch = async () => {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.resolve('.'), `--user-data-dir=${profile}`, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'PROD' },
  });
  const proc = app.process();
  const page = await app.firstWindow();
  await page.waitForURL(/index\.html/);
  await wait(12000);
  const state = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) =>
        /index\.html/.test(x.webContents.getURL()),
      );
      return {
        visible: w.isVisible(),
        minimized: w.isMinimized(),
        full: w.isFullScreen(),
      };
    });
  const act = async (method, arg, ms = 3000) => {
    app
      .evaluate(
        ({ BrowserWindow }, [m, a]) => {
          const w = BrowserWindow.getAllWindows().find((x) =>
            /index\.html/.test(x.webContents.getURL()),
          );
          setTimeout(() => (a === undefined || a === null ? w[m]() : w[m](a)), 50);
        },
        [method, arg],
      )
      .catch(() => {});
    await wait(ms);
  };
  // What the tray, the Dock and a second launch do.
  const reopen = async () => {
    await app.evaluate(({ app: a }) => void a.emit('activate'));
    await wait(2500);
  };
  const quit = async () => {
    app.evaluate(({ app: a }) => void setTimeout(() => a.quit(), 50)).catch(() => {});
    for (let i = 0; i < 20 && proc.exitCode === null; i++) await wait(500);
  };
  return { app, proc, page, state, act, reopen, quit };
};
const dismissSetup = async (page) => {
  const skip = page.getByText('Skip setup');
  if (await skip.count()) await skip.click();
  await wait(1500);
};

(async () => {
  let a = await launch();
  await dismissSetup(a.page);
  const input = a.page.locator('add-task-bar.global .main-input').first();
  if (!(await input.isVisible())) await a.page.keyboard.press('Shift+A');
  await input.fill('Tray check task');
  await input.press('Enter');
  await wait(1500);
  check('starts visible', (await a.state()).visible);
  await a.act('close');
  let s = a.proc.exitCode === null && (await a.state());
  check('close hides and keeps running', s && !s.visible, JSON.stringify(s));
  await a.reopen();
  s = await a.state();
  check('reopens after close', s.visible && !s.minimized, JSON.stringify(s));
  await a.act('minimize');
  s = await a.state();
  check('minimize hides', !s.visible, JSON.stringify(s));
  shot('electron-minimized');
  await a.reopen();
  s = await a.state();
  check('reopens after minimize', s.visible && !s.minimized, JSON.stringify(s));
  await a.act('maximize');
  await a.act('close');
  s = await a.state();
  check('close hides a maximized window', !s.visible, JSON.stringify(s));
  await a.reopen();
  check('reopens maximized', (await a.state()).visible);
  await a.act('setFullScreen', true, 5000);
  shot('electron-full-screen');
  s = await a.state();
  check('is full screen', s.full, JSON.stringify(s));
  await a.act('close', null, 5000);
  shot('electron-full-screen-closed');
  s = await a.state();
  check('close hides a full-screen window', !s.visible, JSON.stringify(s));
  await a.reopen();
  await wait(3000);
  shot('electron-full-screen-reopened');
  s = await a.state();
  check('reopens after full screen', s.visible, JSON.stringify(s));
  await a.act('setFullScreen', false, 5000);
  await a.act('close');
  check('hidden before quit', !(await a.state()).visible);
  // The finish-day question may bring up a dialog; answer it as a person would.
  a.quit();
  await wait(4000);
  if (a.proc.exitCode === null) {
    s = await a.state().catch(() => null);
    console.log(
      'quit asked first:',
      JSON.stringify(s),
      await a.page
        .locator('mat-dialog-container, [role=dialog], [role=alertdialog]')
        .allInnerTexts()
        .catch(() => []),
    );
    shot('electron-quit-question');
    const b = a.page.getByRole('button', { name: /quit|exit/i }).last();
    if (await b.count().catch(() => 0)) await b.click().catch(() => {});
  }
  for (let i = 0; i < 20 && a.proc.exitCode === null; i++) await wait(500);
  check('quit works while hidden', a.proc.exitCode !== null, `exit ${a.proc.exitCode}`);
  if (a.proc.exitCode === null) a.proc.kill('SIGKILL');
  await wait(1500);

  a = await launch();
  await dismissSetup(a.page);
  check('the task survived', (await a.page.getByText('Tray check task').count()) > 0);
  await a.page.evaluate(() => (location.hash = '#/config'));
  await wait(3000);
  for (const m of await a.page.getByText('More options').all())
    await m.click().catch(() => {});
  const row = a.page.getByRole('switch', {
    name: 'Keep running in the tray or menu bar when the window is closed',
  });
  check(
    'the setting is listed once and on',
    (await row.count()) === 1 && (await row.isChecked()),
  );
  await row.click();
  await wait(1500);
  await a.act('close', null, 4000);
  if (a.proc.exitCode === null) {
    console.log(
      'close asked first:',
      await a.page
        .locator('mat-dialog-container, [role=dialog], [role=alertdialog]')
        .allInnerTexts()
        .catch(() => []),
    );
    const b = a.page.getByRole('button', { name: /quit|exit/i }).last();
    if (await b.count().catch(() => 0)) await b.click().catch(() => {});
  }
  for (let i = 0; i < 20 && a.proc.exitCode === null; i++) await wait(500);
  check(
    'close quits with the setting off',
    a.proc.exitCode !== null,
    `exit ${a.proc.exitCode}`,
  );
  if (a.proc.exitCode === null) a.proc.kill('SIGKILL');
  console.log(failed ? `${failed} checks failed` : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
