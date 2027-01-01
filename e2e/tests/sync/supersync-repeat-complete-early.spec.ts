import { test, expect } from '../../fixtures/supersync.fixture';
import type { Store } from '@ngrx/store';
import type { RootState } from '../../../src/app/root-store/root-state';
import { TaskPage } from '../../pages/task.page';
import {
  createTestUser,
  getSuperSyncConfig,
  createSimulatedClient,
  closeClient,
  waitForTask,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';
import {
  openRecurDialog,
  saveRecurDialog,
  setRecurQuickSetting,
} from '../../utils/recurring-task-helpers';
import { blockBackgroundSync } from '../../utils/time-preserving-resolution-helpers';

const snapshot = (
  client: SimulatedE2EClient,
  title: string,
): Promise<{
  id: string | null;
  count: number;
  done: boolean;
}> =>
  client.page.evaluate((name) => {
    let state!: RootState;
    (
      window as unknown as { __e2eTestHelpers: { store: Store<RootState> } }
    ).__e2eTestHelpers.store
      .subscribe((value) => (state = value))
      .unsubscribe();
    const cfg = Object.values(state.taskRepeatCfg.entities).find(
      (entry) => entry?.title?.endsWith(name), // addTask() prefixes titles
    );
    if (!cfg) return { id: null, count: 0, done: false };
    const id = `rpt_${cfg.id}_2026-06-16`;
    const tasks = Object.values(state.tasks.entities).filter(
      (task) =>
        task?.repeatCfgId === cfg.id &&
        !task.parentId &&
        (task.id === id || task.dueDay === '2026-06-16'),
    );
    return { id, count: tasks.length, done: tasks.length === 1 && !!tasks[0]?.isDone };
  }, title);

test.describe('@supersync early completed recurring copy', () => {
  test('two devices completing the same future copy converge and do not create it again on its day', async ({
    browser,
    baseURL,
    testRunId,
  }) => {
    let a: SimulatedE2EClient | undefined;
    let b: SimulatedE2EClient | undefined;
    const title = `Early-${testRunId}`;
    const control = `Control-${testRunId}`;
    try {
      const config = getSuperSyncConfig(await createTestUser(testRunId));
      a = await createSimulatedClient(browser, baseURL!, 'A', testRunId);
      b = await createSimulatedClient(browser, baseURL!, 'B', testRunId);
      for (const client of [a, b]) {
        await client.page.clock.setSystemTime(new Date('2026-06-15T09:00:00'));
        await client.page.reload();
        await client.workView.waitForTaskList();
        await client.sync.setupSuperSync(config);
      }
      for (const name of [title, control]) {
        await a.workView.addTask(name);
        await waitForTask(a.page, name);
        await new TaskPage(a.page).openTaskDetail(
          a.page.locator('task').filter({ hasText: name }).first(),
        );
        await openRecurDialog(a.page);
        await setRecurQuickSetting(a.page, /Every day/);
        await saveRecurDialog(a.page);
        await a.page.keyboard.press('Escape');
      }
      await a.sync.syncAndWait();
      await b.sync.syncAndWait();
      for (const client of [a, b]) {
        await client.page.evaluate(blockBackgroundSync);
        await client.page
          .locator('magic-side-nav')
          .getByText('Inbox', { exact: true })
          .click();
        const row = client.page.locator('repeat-cfg-preview').filter({ hasText: title });
        await row.getByRole('button').click();
        const dialog = client.page.locator('dialog-edit-task-repeat-cfg');
        await dialog.getByRole('button', { name: /Complete .* early/ }).click();
        await expect(dialog).toHaveCount(0);
        await expect
          .poll(() => snapshot(client, title))
          .toMatchObject({ count: 1, done: true });
      }
      await a.sync.syncAndWait();
      await b.sync.syncAndWait();
      await a.sync.syncAndWait();
      expect(await snapshot(a, title)).toEqual(await snapshot(b, title));

      for (const client of [a, b]) {
        await client.page.clock.setSystemTime(new Date('2026-06-16T09:00:00'));
        await client.page.evaluate(() => window.dispatchEvent(new Event('focus')));
        // The control series proves the real day-change path has run.
        await expect
          .poll(() => snapshot(client, control), { timeout: 60000 })
          .toMatchObject({ count: 1, done: false });
        await expect
          .poll(() => snapshot(client, title))
          .toMatchObject({ count: 1, done: true });
      }
      await a.sync.syncAndWait();
      await b.sync.syncAndWait();
      await a.sync.syncAndWait();
      expect(await snapshot(a, title)).toEqual(await snapshot(b, title));
    } finally {
      if (a) await closeClient(a);
      if (b) await closeClient(b);
    }
  });
});
