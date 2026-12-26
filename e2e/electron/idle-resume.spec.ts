import { _electron, expect, test, ElectronApplication, Page } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ImportPage } from '../pages/import.page';

interface Backup {
  data: {
    task: {
      ids: string[];
      entities: Record<
        string,
        { timeSpent: number; timeSpentOnDay: Record<string, number> }
      >;
    };
  };
}

const exportBackup = async (
  app: ElectronApplication,
  page: Page,
  directory: string,
): Promise<Backup> => {
  // UltraTasks uses the same Import & export settings dialog on Electron and web.
  const importer = new ImportPage(page);
  await importer.navigateToImportPage();
  const exportButton = importer.exportBackupBtn;
  const file = path.join(directory, `export-${Date.now()}.json`);
  await app.evaluate(({ session }, target) => {
    session.defaultSession.once('will-download', (_event, item) =>
      item.setSavePath(target),
    );
  }, file);
  await exportButton.click();
  await expect
    .poll(() =>
      readFile(file, 'utf8')
        .then(JSON.parse)
        .catch(() => null),
    )
    .not.toBeNull();
  return JSON.parse(await readFile(file, 'utf8')) as Backup;
};

test('resume before the next tracking tick preserves work recorded before sleep', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'sp-electron-resume-'));
  const profile = path.join(directory, 'profile');
  let app: ElectronApplication | undefined;
  const launch = async (): Promise<Page> => {
    app = await _electron.launch({
      executablePath: process.env.ELECTRON_PATH,
      args: [
        path.resolve(__dirname, '../..'),
        `--user-data-dir=${profile}`,
        '--no-sandbox',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--ozone-platform=x11',
      ],
      env: { ...process.env, NODE_ENV: 'PROD', LIBGL_ALWAYS_SOFTWARE: '1' },
    });
    const child = app.process();
    child.stdout?.on('data', (data) => process.stdout.write(data));
    child.stderr?.on('data', (data) => process.stderr.write(data));
    // Playwright's close event waits for the spawned process's stdio to close.
    // On CI, external apps started by the OS can inherit these pipes and hold
    // them after Electron has really exited. Close only our diagnostic read
    // streams, and only after the actual main-process exit event has arrived.
    child.once('exit', (code, signal) => {
      console.log('[native-regression] Electron exited:', code, signal);
      child.stdout?.destroy();
      child.stderr?.destroy();
    });
    // Observe the real main-process hold transitions; do not complete them from
    // the test. On a timeout these distinguish an unhandled hold from a quit
    // that actually ran but never delivered Playwright's close event.
    await app.evaluate(({ ipcMain }) => {
      for (const event of [
        'REGISTER_BEFORE_CLOSE',
        'UNREGISTER_BEFORE_CLOSE',
        'BEFORE_CLOSE_DONE',
      ]) {
        ipcMain.on(event, (_event, payload) => {
          console.log('[native-regression]', event, payload?.id);
        });
      }
    });
    const page = await app.firstWindow();
    page.on('console', (message) => {
      if (
        /OperationWriteFlushService|before.close|quit|idle time|resume|error/i.test(
          message.text(),
        )
      ) {
        console.log('[renderer]', message.type(), message.text());
      }
    });
    page.on('pageerror', (error) => console.log('[renderer pageerror]', error.message));
    page.on('dialog', (dialog) => void dialog.accept());
    // firstWindow can return the initial about:blank BrowserWindow before
    // mainWin.loadURL() navigates it to the packaged renderer.
    await page.waitForURL(/^file:.*\/index\.html(?:#.*)?$/, {
      waitUntil: 'domcontentloaded',
    });
    return page;
  };
  const quit = async (): Promise<void> => {
    const closingApp = app!;
    const child = closingApp.process();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // The Playwright close handler calls Electron app.quit(), then detaches its
      // Node inspector before awaiting the real process exit. Calling quit via
      // evaluate alone leaves Node waiting for the debugger to disconnect.
      await Promise.race([
        closingApp.close(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Graceful quit timed out')),
            30_000,
          );
        }),
      ]);
      expect(child.exitCode).toBe(0);
      expect(child.signalCode).toBeNull();
    } catch (error) {
      // Only read logs from the isolated synthetic profile used by this test.
      // The original close failure still fails the regression.
      const windows = closingApp.windows();
      for (const window of windows) {
        console.log(
          '[native-regression] dialogs:',
          await window
            .locator('mat-dialog-container')
            .allTextContents()
            .catch(() => []),
        );
      }
      console.log(
        '[native-regression] main log:',
        await readFile(path.join(profile, 'logs', 'main.log'), 'utf8')
          .then((value) => value.slice(-12000))
          .catch(() => 'unavailable'),
      );
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    app = undefined;
  };

  try {
    let page = await launch();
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
    // Installed before the reload, so every app timer runs on the controllable
    // clock. Time flows normally until the test pauses it.
    await page.clock.install();
    const dataLoaded = page.waitForEvent('console', {
      predicate: (message) => message.text().includes('[SP_ALL] All Data was loaded'),
      timeout: 30_000,
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dataLoaded;
    await page.locator('task-list').first().waitFor();
    await expect(page.locator('.loading-full-page-wrapper')).not.toBeVisible();
    const input = page.locator('add-task-bar.global .main-input');
    if (!(await input.isVisible())) {
      await page.evaluate(
        () =>
          document.activeElement instanceof HTMLElement && document.activeElement.blur(),
      );
      await page.keyboard.press('Shift+A');
    }
    await input.waitFor({ state: 'visible' });
    await input.fill('Synthetic resume regression');
    await page.locator('.e2e-add-task-submit').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('task')).toHaveCount(1);
    const backup = await exportBackup(app!, page, directory);
    const id = backup.data.task.ids[0];
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    const previousWork = 2 * 60 * 60 * 1000;
    backup.data.task.entities[id].timeSpent = previousWork;
    backup.data.task.entities[id].timeSpentOnDay = { [today]: previousWork };
    const seed = path.join(directory, 'seed.json');
    await writeFile(seed, JSON.stringify(backup));
    await new ImportPage(page).importBackupFile(seed);
    await expect(page.locator('.loading-full-page-wrapper')).not.toBeVisible();
    await page.evaluate(() => (location.hash = '/tag/TODAY/tasks'));
    const task = page.locator(`[data-task-id="${id}"]`);
    await task.hover();
    await task.locator('.start-task-btn').click();
    await expect(task).toHaveClass(/isCurrent/);
    // Let ordinary second ticks establish active tracking before the sleep gap.
    await page.waitForTimeout(1500);

    // Renderer timers don't run during a real sleep. Pause them, so no ordinary
    // tick can credit the gap before the resume IPC arrives, then move the
    // renderer's wall clock past the sleep without firing any timer.
    const sleepMs = 10 * 60 * 1000;
    const pausedAt = (await page.evaluate(() => Date.now())) + 1000;
    await page.clock.pauseAt(pausedAt);
    await page.clock.setSystemTime(pausedAt + sleepMs);

    // Exercise the real main-process power listeners and renderer IPC, not a
    // mocked idle service. Only this app's clocks move; the host never suspends.
    await app!.evaluate(({ powerMonitor }, gapMs) => {
      powerMonitor.emit('suspend');
      const originalNow = Date.now;
      Date.now = () => originalNow() + gapMs;
      try {
        powerMonitor.emit('resume');
      } finally {
        Date.now = originalNow;
      }
    }, sleepMs);
    // Idle entry subtracts the idle time and stops tracking before it opens the
    // dialog, so an attached dialog means the race has played out. Its opening
    // animation needs timers, so resume the clock before interacting with it.
    const idleDialog = page.locator('dialog-idle');
    await idleDialog.waitFor({ state: 'attached' });
    await page.clock.resume();
    await idleDialog.getByRole('button', { name: /Don.t track/i }).click();
    const afterResume = await exportBackup(app!, page, directory);
    const after = afterResume.data.task.entities[id].timeSpent;
    expect(after).toBeGreaterThanOrEqual(previousWork);
    expect(after).toBeLessThan(previousWork + 15_000);

    await quit();
    page = await launch();
    await page.locator('task-list').first().waitFor();
    const restarted = await exportBackup(app!, page, directory);
    expect(restarted.data.task.entities[id].timeSpent).toBe(after);
    await quit();
  } finally {
    if (app) {
      // Failure cleanup only. The tested graceful quit above must have
      // succeeded before reaching the persistence assertion.
      const child = app.process();
      const closed = app.waitForEvent('close', { timeout: 5_000 }).catch(() => {});
      await Promise.race([
        app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
      ]);
      await closed;
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
    // Electron's child processes can still write to the profile after the main
    // process exits; retry like e2e/electron/packaged-app-smoke.cjs does.
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
