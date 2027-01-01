import { test, expect } from '../../fixtures/supersync.fixture';
import {
  createTestUser,
  getSuperSyncConfig,
  createSimulatedClient,
  closeClient,
  waitForTask,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';
import { blockBackgroundSync } from '../../utils/time-preserving-resolution-helpers';
import {
  completeCopy,
  createNextCopy,
  FIRST_WEEK,
  nextCopy,
  repeatWeekly,
  setClock,
} from '../../utils/weekly-copy-helpers';

/**
 * Every device creates the copy of a repeat day itself, under the same id. A
 * device that opened later and had not synced made a blank copy, and that newer
 * create undid the done everywhere.
 */
test.describe('@supersync weekly task completed on one device', () => {
  for (const isDoneSyncedFirst of [true, false]) {
    test(`stays done when another device creates its copy later (${
      isDoneSyncedFirst ? 'done' : 'blank copy'
    } syncs first)`, async ({ browser, baseURL, testRunId }) => {
      let phone: SimulatedE2EClient | undefined;
      let desktop: SimulatedE2EClient | undefined;
      const title = `Weekly-${testRunId}`;
      try {
        const config = getSuperSyncConfig(await createTestUser(testRunId));
        phone = await createSimulatedClient(browser, baseURL!, 'Phone', testRunId);
        desktop = await createSimulatedClient(browser, baseURL!, 'Desktop', testRunId);
        for (const client of [phone, desktop]) {
          await setClock(client.page, FIRST_WEEK, '09:00');
          await client.page.reload();
          await client.workView.waitForTaskList();
          await client.sync.setupSuperSync(config);
        }
        await phone.workView.addTask(title);
        await waitForTask(phone.page, title);
        await repeatWeekly(phone, title);
        await phone.sync.syncAndWait();
        await desktop.sync.syncAndWait();
        await waitForTask(desktop.page, title);
        for (const { page } of [phone, desktop]) await page.evaluate(blockBackgroundSync);

        const id = await createNextCopy(phone.page, title, '09:00');
        await completeCopy(phone.page, title, id);
        if (isDoneSyncedFirst) await phone.sync.syncAndWait();

        // The desktop wakes up hours later and has not synced yet.
        expect(await createNextCopy(desktop.page, title, '15:00')).toBe(id);
        await desktop.sync.syncAndWait();
        await phone.sync.syncAndWait();
        await desktop.sync.syncAndWait();
        await phone.sync.syncAndWait();

        for (const { page, clientName } of [phone, desktop]) {
          expect(await nextCopy(page, title), clientName).toEqual({ id, isDone: true });
          await page.reload();
          await page.waitForFunction(() => '__e2eTestHelpers' in window);
          await expect
            .poll(() => nextCopy(page, title), { message: `${clientName} restarted` })
            .toEqual({ id, isDone: true });
        }
      } finally {
        if (phone) await closeClient(phone);
        if (desktop) await closeClient(desktop);
      }
    });
  }
});
