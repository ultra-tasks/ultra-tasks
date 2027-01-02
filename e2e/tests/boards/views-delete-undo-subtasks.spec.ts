import { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { TaskPage } from '../../pages/task.page';
import { WorkViewPage } from '../../pages/work-view.page';
import { flushPendingWrites } from '../../utils/waits';
import {
  expectRecentlyDeletedStoredCount,
  openRecentlyDeleted,
  RECENTLY_DELETED,
} from '../../utils/recently-deleted-helpers';

const openKanban = async (page: Page): Promise<void> => {
  await page.goto('/#/boards');
  await page
    .getByRole('tab')
    .filter({ hasText: /kanban/i })
    .click();
  const panel = page.getByRole('tabpanel', { name: 'Kanban', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveClass(/mat-tab-body-animating/);
  const createTag = panel.getByRole('button', { name: 'Create Tag', exact: true });
  const todo = panel.locator('[data-board-selection-scope="TODO"]');
  // A click can miss the button when the tab only starts sliding after the check above.
  await expect(async () => {
    if (await createTag.isVisible()) await createTag.click({ timeout: 2000 });
    await expect(todo).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
};

/**
 * The upstream Views UI nests only matching subtasks in a filtered task row.
 * UltraTasks uses separate Kanban cards: exercise its actual keyboard-delete
 * entry point with a parent and mixed-completion subtasks across columns.
 */
const setupFamily = async (
  page: Page,
  { workViewPage, taskPage }: { workViewPage: WorkViewPage; taskPage: TaskPage },
  testPrefix: string,
): Promise<{ expectFamily: () => Promise<void>; deleteMain: () => Promise<void> }> => {
  const main = `${testPrefix}-Main`;
  const doneSub = `${testPrefix}-Sub finished`;
  const openSub = `${testPrefix}-Sub open`;

  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await workViewPage.waitForTaskList();
  await workViewPage.addTask(main);
  const inboxMain = page.locator('task').filter({ hasText: main }).first();
  await workViewPage.addSubTask(inboxMain, doneSub);
  await workViewPage.addSubTask(inboxMain, openSub);
  const mainId = await inboxMain.getAttribute('data-task-id');
  const doneSubRow = inboxMain.locator('.sub-tasks task').filter({ hasText: doneSub });
  const openSubRow = inboxMain.locator('.sub-tasks task').filter({ hasText: openSub });
  const doneSubId = await doneSubRow.getAttribute('data-task-id');
  const openSubId = await openSubRow.getAttribute('data-task-id');
  expect(mainId && doneSubId && openSubId).toBeTruthy();
  await taskPage.markTaskAsDone(doneSubRow);

  await openKanban(page);
  const board = page.getByRole('tabpanel', { name: 'Kanban', exact: true });
  const cards = board.locator('planner-task');
  const todo = board.locator('[data-board-selection-scope="TODO"] planner-task');
  const done = board.locator('[data-board-selection-scope="DONE"] planner-task');
  const mainCard = todo.and(board.locator(`planner-task[data-task-id="${mainId}"]`));
  const expectFamily = async (): Promise<void> => {
    await expect(mainCard).toHaveCount(1);
    await expect(
      done.and(board.locator(`planner-task[data-task-id="${doneSubId}"]`)),
    ).toHaveCount(1);
    await expect(
      todo.and(board.locator(`planner-task[data-task-id="${openSubId}"]`)),
    ).toHaveCount(1);
  };
  await expectFamily();
  return {
    expectFamily,
    deleteMain: async () => {
      await mainCard.focus();
      await page.keyboard.press('Backspace');
      await page.locator('dialog-confirm button[e2e="confirmBtn"]').click();
      await expect(cards.filter({ hasText: testPrefix })).toHaveCount(0);
    },
  };
};

test.describe('Deleting a Kanban parent whose subtasks cross columns', () => {
  test('Undo brings all subtasks back, also after a reload', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    const family = await setupFamily(page, { workViewPage, taskPage }, testPrefix);
    await family.deleteMain();
    await page.locator('snack-custom button.action').click();
    await family.expectFamily();
    await flushPendingWrites(page);
    await page.reload();
    await openKanban(page);
    await family.expectFamily();
  });

  test('Recently deleted keeps all subtasks', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    const family = await setupFamily(page, { workViewPage, taskPage }, testPrefix);
    await family.deleteMain();
    await expectRecentlyDeletedStoredCount(page, 1);
    await openRecentlyDeleted(page);
    await expect(page.locator(RECENTLY_DELETED.ENTRY)).toContainText('+2 subtasks');
  });
});
