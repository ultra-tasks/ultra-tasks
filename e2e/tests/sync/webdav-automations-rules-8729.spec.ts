import type { BrowserContext, FrameLocator } from '@playwright/test';
import { test, expect } from '../../fixtures/webdav.fixture';
import { ProjectPage } from '../../pages/project.page';
import { SyncPage } from '../../pages/sync.page';
import { WorkViewPage } from '../../pages/work-view.page';
import { pendingOpCount } from '../../utils/file-sync-churn';
import {
  closeContextsSafely,
  createSyncFolder,
  generateSyncFolderName,
  setupSyncClient,
  waitForSyncComplete,
  WEBDAV_CONFIG_TEMPLATE,
} from '../../utils/sync-helpers';

type WebDavClient = Awaited<ReturnType<typeof setupSyncClient>> & { sync: SyncPage };

/**
 * #8729: all automation rules sync as one entry, and the plugin read them only
 * once at startup. Switching a rule on or off on a running device then saved that
 * old list over the rules another device had added since.
 */

const FIRST = 'First rule';
const SECOND = 'Second rule';
const TIMED_TASK = 'Timed task';
const TEN_MINUTES = 600000;

const rulesFrame = (c: WebDavClient): FrameLocator =>
  c.page.frameLocator('plugin-index iframe');

const sync = async (c: WebDavClient): Promise<void> => {
  await c.sync.triggerSync();
  await waitForSyncComplete(c.page, c.sync);
  await expect.poll(() => pendingOpCount(c.page)).toBe(0);
  // The sync button's tooltip would cover the rules page's buttons.
  await c.page.mouse.move(0, 0);
};

const openRules = async (c: WebDavClient): Promise<void> => {
  // A hash change only: the plugin keeps running, as on a device left open.
  await c.page.goto('/#/plugins/automations/index');
  await c.page.mouse.move(0, 0);
  await expect(rulesFrame(c).getByRole('button', { name: '+ New Rule' })).toBeVisible();
};

const enableAutomations = async (c: WebDavClient): Promise<void> => {
  // UltraTasks ships Automations as a built-in feature, not a Marketplace plugin.
  await c.page.locator('a[href="#/config"]').click();
  const settings = c.page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'Tasks & planning', exact: true }).click();
  const row = settings.locator('[data-plugin-id="automations"]');
  const toggle = row.getByRole('switch');
  await expect(toggle).toBeVisible();
  if (!(await toggle.isChecked())) {
    await toggle.click();
  }
  await expect(toggle).toBeChecked();
  await expect(
    row.getByRole('button', { name: 'Manage rules', exact: true }),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Close', exact: true }).click();
  await openRules(c);
};

const ruleRow = (c: WebDavClient, name: string): ReturnType<FrameLocator['locator']> =>
  rulesFrame(c).getByRole('row', { name });

const syncChange = async (c: WebDavClient): Promise<void> => {
  await expect.poll(() => pendingOpCount(c.page)).toBeGreaterThan(0);
  await sync(c);
};

const addRule = async (c: WebDavClient, name: string): Promise<void> => {
  const frame = rulesFrame(c);
  await frame.getByRole('button', { name: '+ New Rule' }).click();
  await frame.getByLabel('Rule Name').fill(name);
  await frame.getByRole('button', { name: 'Save Rule' }).click();
  await expect(ruleRow(c, name)).toBeVisible();
  await syncChange(c);
};

const disableRule = async (c: WebDavClient, name: string): Promise<void> => {
  await ruleRow(c, name).getByRole('checkbox').click();
  await expect(ruleRow(c, name)).toContainText('Disabled');
  await syncChange(c);
};

const addTimedTaskRule = async (
  c: WebDavClient,
  name: string,
  time: string,
  taskTitle: string,
): Promise<void> => {
  const frame = rulesFrame(c);
  await frame.getByRole('button', { name: '+ New Rule' }).click();
  await frame.getByLabel('Rule Name').fill(name);
  await frame.getByLabel('Trigger').selectOption('timeBased');
  await frame.getByLabel('Time (24h format)').fill(time);
  await frame.getByRole('button', { name: '+ Add' }).last().click();
  const actionDialog = frame.locator('dialog[open]').last();
  await actionDialog.locator('select').selectOption('createTask');
  await actionDialog.locator('input').fill(taskTitle);
  await actionDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await frame.getByRole('button', { name: 'Save Rule' }).click();
  await expect(ruleRow(c, name)).toBeVisible();
  await syncChange(c);
};

/** For each task with this title: its project, and the projects that list it. */
const placesOfTasks = (
  c: WebDavClient,
  title: string,
): Promise<{ projectId: string; listedIn: string[] }[]> =>
  rulesFrame(c)
    .locator('body')
    .evaluate(async (_, taskTitle) => {
      const api = (
        window as unknown as {
          PluginAPI: {
            getTasks: () => Promise<{ id: string; title: string; projectId: string }[]>;
            getAllProjects: () => Promise<{ id: string; taskIds: string[] }[]>;
          };
        }
      ).PluginAPI;
      const [tasks, projects] = await Promise.all([api.getTasks(), api.getAllProjects()]);
      return tasks
        .filter((task) => task.title === taskTitle)
        .map(({ id, projectId }) => ({
          projectId,
          listedIn: projects.filter((p) => p.taskIds.includes(id)).map((p) => p.id),
        }));
    }, title);

/** What the app has stored, not the list the plugin holds in memory. */
const storedRules = (c: WebDavClient): Promise<Record<string, boolean>> =>
  rulesFrame(c)
    .locator('body')
    .evaluate(async () => {
      const api = (
        window as unknown as {
          PluginAPI: { loadSyncedData: () => Promise<string | null> };
        }
      ).PluginAPI;
      const rules = JSON.parse((await api.loadSyncedData()) ?? '[]') as {
        name: string;
        isEnabled: boolean;
      }[];
      return Object.fromEntries(rules.map((r) => [r.name, r.isEnabled]));
    });

/**
 * Shifts only `Date`. Playwright's clock also replaces the timers, which breaks
 * those the running app has already started.
 */
const moveClockTo = (c: WebDavClient, time: number): Promise<void> =>
  c.page.evaluate((target) => {
    const RealDate = Date;
    const offset = target - RealDate.now();
    window.Date = new Proxy(RealDate, {
      construct: (_, args: [number]) =>
        args.length ? new RealDate(...args) : new RealDate(RealDate.now() + offset),
      get: (obj, key) =>
        key === 'now' ? () => RealDate.now() + offset : Reflect.get(obj, key),
    });
  }, time);

test.describe('@webdav Automation rules edited on two devices #8729', () => {
  let contexts: BrowserContext[];
  let a: WebDavClient;
  let b: WebDavClient;

  test.beforeEach(async ({ browser, baseURL, request, webdavServerUp }) => {
    void webdavServerUp;
    test.setTimeout(180000);
    contexts = [];
    const folder = generateSyncFolderName('e2e-automation-rules');
    await createSyncFolder(request, folder);
    const config = { ...WEBDAV_CONFIG_TEMPLATE, syncFolderPath: `/${folder}` };
    const createClient = async (): Promise<WebDavClient> => {
      const client = await setupSyncClient(browser, baseURL);
      contexts.push(client.context);
      const syncPage = new SyncPage(client.page);
      await new WorkViewPage(client.page).waitForTaskList();
      await syncPage.setupWebdavSync(config);
      const result = { ...client, sync: syncPage };
      await sync(result);
      return result;
    };
    a = await createClient();
    await enableAutomations(a);
    await addRule(a, FIRST);

    b = await createClient();
    await enableAutomations(b);
    await expect(ruleRow(b, FIRST)).toBeVisible();
  });

  test.afterEach(async () => {
    await closeContextsSafely(...contexts);
  });

  const expectBothChangesKept = async (): Promise<void> => {
    const expected = { [FIRST]: false, [SECOND]: true };
    expect(await storedRules(b)).toEqual(expected);
    await sync(a);
    expect(await storedRules(a)).toEqual(expected);
  };

  test('a running device keeps a rule added on another device', async () => {
    await addRule(a, SECOND);
    await sync(b);

    await disableRule(b, FIRST);

    await expectBothChangesKept();
  });

  // Opening a plugin page right away loads the plugin before a startup sync over a
  // real network is done, so the plugin starts with the rules from before it.
  test('a device reloaded on the rules page keeps a rule from its startup sync', async () => {
    await addRule(a, SECOND);
    const files = /127\.0\.0\.1:2345\//;
    let releaseSync: () => void = () => undefined;
    const rulesShown = new Promise<void>((resolve) => (releaseSync = resolve));
    await b.page.context().route(files, async (route) => {
      await rulesShown;
      await route.fallback();
    });
    // The app stops waiting for the startup sync after 8 s. A slow test machine
    // needs longer to show the rules, so stretch that wait to stay inside it.
    await b.page.addInitScript(() => {
      const original = window.setInterval.bind(window);
      window.setInterval = ((fn: () => void, ms?: number) =>
        original(fn, ms === 8000 ? 60000 : ms)) as typeof window.setInterval;
    });
    try {
      await b.page.reload();
      await expect(ruleRow(b, FIRST)).toBeVisible({ timeout: 30000 });
    } finally {
      releaseSync();
    }
    await expect
      .poll(async () => Object.keys(await storedRules(b)), { timeout: 60000 })
      .toContain(SECOND);
    // Else the next sync could be mistaken for the end of this one.
    await expect(b.sync.syncSpinner).toBeHidden({ timeout: 30000 });
    await expect(ruleRow(b, SECOND)).toBeVisible();

    await disableRule(b, FIRST);

    await expectBothChangesKept();
  });

  test('the open rules list updates without closing a rule being edited', async () => {
    await ruleRow(b, FIRST).getByRole('button', { name: 'Edit' }).click();
    const nameInput = rulesFrame(b).getByLabel('Rule Name');
    await nameInput.fill('Renamed rule');

    await addRule(a, SECOND);
    await sync(b);

    await expect(rulesFrame(b).getByText(SECOND)).toBeVisible();
    await expect(nameInput).toHaveValue('Renamed rule');
    await rulesFrame(b).getByRole('button', { name: 'Save Rule' }).click();
    await expect(ruleRow(b, 'Renamed rule')).toBeVisible();
    expect(await storedRules(b)).toEqual({ ['Renamed rule']: true, [SECOND]: true });
  });

  /** `runsLater` creates its task last, so its copy wins the conflict. */
  const expectOneTimedTask = async (
    typedTitle = TIMED_TASK,
    runsLater: 'a' | 'b' = 'a',
  ): Promise<void> => {
    const at = new Date(Date.now() + TEN_MINUTES);
    const time = [at.getHours(), at.getMinutes()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    await addTimedTaskRule(a, 'Timed rule', time, typedTitle);
    await sync(b);

    at.setSeconds(0, 0);
    for (const c of [a, b]) {
      // More than the 10 s between two checks of the timed rules.
      const delay = c === (runsLater === 'a' ? a : b) ? 20000 : 0;
      await moveClockTo(c, at.getTime() + delay);
    }
    // Both devices create their task before either has seen the other's.
    for (const c of [a, b]) {
      await expect
        .poll(() => placesOfTasks(c, TIMED_TASK), { timeout: 30000 })
        .toHaveLength(1);
    }

    await syncChange(a);
    await sync(b);
    await sync(a);

    const tasks = await placesOfTasks(a, TIMED_TASK);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].listedIn).toEqual([tasks[0].projectId]);
    expect(await placesOfTasks(b, TIMED_TASK)).toEqual(tasks);
  };

  test('a timed rule running on two devices creates one task', async () => {
    await expectOneTimedTask();
  });

  test('a timed rule creates one task when the devices show different projects', async () => {
    await new ProjectPage(b.page).createProject('Other project');
    await b.page.getByRole('menuitem', { name: 'Other project' }).click();
    await expect(b.page).toHaveURL(/#\/project\//);
    await syncChange(b);
    await sync(a);
    await openRules(b);

    await expectOneTimedTask();
  });

  // Each device also applies the short syntax to its own copy of the task.
  for (const runsLater of ['a', 'b'] as const) {
    test(`a timed rule with short syntax creates one task when ${runsLater} runs later`, async () => {
      await new ProjectPage(a.page).createProject('Errands');
      await syncChange(a);
      await sync(b);
      await openRules(a);

      await expectOneTimedTask(`${TIMED_TASK} @today +Errands`, runsLater);
    });
  }
});
