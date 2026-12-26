import { test, expect } from '../../fixtures/supersync.fixture';
import {
  createTestUser,
  getSuperSyncConfig,
  createSimulatedClient,
  closeClient,
  waitForTask,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';
import { openRecurDialog, saveRecurDialog } from '../../utils/recurring-task-helpers';
import { fillMarkdownEditor } from '../../utils/markdown-editor';
import { expandTaskNotes } from '../../utils/task-notes';
import type { Store } from '@ngrx/store';
import type { RootState } from '../../../src/app/root-store/root-state';
import type { Page } from '@playwright/test';
import { blockBackgroundSync } from '../../utils/time-preserving-resolution-helpers';
import { TaskPage } from '../../pages/task.page';

/**
 * "Update all instances" gives new default notes to the open copies that still
 * have the old ones, each as an update of its own. Device B edits the notes of
 * such a copy before it has seen the new default: the series and the copy are
 * separate entities, so the default always arrives, and the copy's notes are one
 * last-write-wins value on every device.
 */

const START = '2026-06-15T09:00:00';
const EARLIER = '2026-06-15T10:00:00';
const LATER = '2026-06-15T18:00:00';

const openCopy = async (client: SimulatedE2EClient, title: string): Promise<void> => {
  await new TaskPage(client.page).openTaskDetail(
    client.page.locator(`task:has-text("${title}")`).first(),
  );
};

const getRepeatNotes = (
  page: Page,
  title: string,
): Promise<{ series: string; copies: string[] }> =>
  page.evaluate((name) => {
    let state!: RootState;
    (
      window as unknown as { __e2eTestHelpers: { store: Store<RootState> } }
    ).__e2eTestHelpers.store
      .subscribe((value) => (state = value))
      .unsubscribe();
    const cfg = Object.values(state.taskRepeatCfg.entities).find(
      (entry) => entry?.title === name,
    );
    const copies = Object.values(state.tasks.entities).filter(
      (task) => task?.repeatCfgId === cfg?.id && task?.title === name,
    );
    return { series: cfg?.notes ?? '', copies: copies.map((task) => task?.notes ?? '') };
  }, title);

const setRecurDefaultNotes = async (
  page: Page,
  value: string,
  answer: 'Update all instances' | 'Only future tasks',
): Promise<void> => {
  const dialog = await openRecurDialog(page);
  const field = dialog.getByLabel('Default notes');
  if (!(await field.isVisible()))
    await dialog.locator('.collapsible-header', { hasText: 'Options' }).click();
  await field.fill(value);
  await dialog.getByRole('button', { name: /Save/i }).click();
  const confirm = page.locator('dialog-confirm');
  await confirm.getByRole('button', { name: answer }).click();
  await expect(confirm).toHaveCount(0);
  const schedule = page.locator('mat-dialog-container:has(dialog-schedule-task)');
  if (await schedule.isVisible())
    await schedule.locator('[data-test-id="schedule-cancel-btn"]').click();
};

test.describe('@supersync New default notes of a series against an edited copy', () => {
  // Both timestamp winners, each resolved by the winner and by the other device.
  for (const { later, resolver } of [
    { later: 'B', resolver: 'A' },
    { later: 'B', resolver: 'B' },
    { later: 'A', resolver: 'A' },
    { later: 'A', resolver: 'B' },
  ] as const) {
    test(`${later} writes later, ${resolver} resolves`, async ({
      browser,
      baseURL,
      testRunId,
    }) => {
      const clients: SimulatedE2EClient[] = [];
      try {
        const syncConfig = getSuperSyncConfig(await createTestUser(testRunId));
        const enteredTitle = `SeriesNotes-${later}${resolver}-${testRunId}`;
        // Simulated A prefixes the entered title in the real WorkView helper.
        const title = `A-${testRunId}-${enteredTitle}`;
        for (const name of ['A', 'B']) {
          const client = await createSimulatedClient(browser, baseURL!, name, testRunId);
          clients.push(client);
          await client.page.clock.setSystemTime(new Date(START));
          await client.page.reload();
          await client.workView.waitForTaskList();
          await client.sync.setupSuperSync(syncConfig);
        }
        const [a, b] = clients;

        await a.workView.addTask(enteredTitle);
        await waitForTask(a.page, title);
        await openCopy(a, title);
        await openRecurDialog(a.page);
        await saveRecurDialog(a.page);
        await setRecurDefaultNotes(a.page, 'Default A', 'Update all instances');
        await expect
          .poll(() => getRepeatNotes(a.page, title))
          .toEqual({ series: 'Default A', copies: ['Default A'] });
        await a.sync.syncAndWait();
        await b.sync.syncAndWait();
        await expect
          .poll(() => getRepeatNotes(b.page, title))
          .toEqual({ series: 'Default A', copies: ['Default A'] });
        for (const client of clients) {
          await client.page.evaluate(blockBackgroundSync);
        }

        await a.page.clock.setSystemTime(new Date(later === 'A' ? LATER : EARLIER));
        await setRecurDefaultNotes(a.page, 'Default B', 'Update all instances');
        await expect
          .poll(() => getRepeatNotes(a.page, title))
          .toEqual({ series: 'Default B', copies: ['Default B'] });

        await b.page.clock.setSystemTime(new Date(later === 'B' ? LATER : EARLIER));
        await openCopy(b, title);
        const editor = await expandTaskNotes(b.page);
        await fillMarkdownEditor(editor, 'Mine');
        await b.page.locator('task-detail-panel .cm-content').first().blur();
        await expect
          .poll(() => getRepeatNotes(b.page, title))
          .toEqual({ series: 'Default A', copies: ['Mine'] });

        // The second one to sync finds the other's edit and resolves.
        const order = resolver === 'A' ? [b, a] : [a, b];
        for (const client of [...order, ...order]) {
          await client.sync.syncAndWait();
        }
        for (const client of clients) {
          await expect
            .poll(() => getRepeatNotes(client.page, title), {
              message: `client ${client.clientName}`,
            })
            .toEqual({
              series: 'Default B',
              copies: [later === 'B' ? 'Mine' : 'Default B'],
            });
        }
      } finally {
        for (const client of clients) {
          await closeClient(client);
        }
      }
    });
  }
});
