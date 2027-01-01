import { expect, test } from '../../fixtures/test.fixture';
import {
  openRecurDialog,
  saveRecurDialog,
  setRecurQuickSetting,
} from '../../utils/recurring-task-helpers';

test('finds the recurring series between finished copies without duplicating a live copy', async ({
  page,
  workViewPage,
  taskPage,
  testPrefix,
}) => {
  await page.clock.setSystemTime(new Date('2026-06-15T09:00:00'));
  await page.reload();
  await workViewPage.waitForTaskList();
  const title = `${testPrefix}-recurring-search`;
  await workViewPage.addTask(title);
  const task = taskPage.getTaskByText(title).first();
  await taskPage.openTaskDetail(task);
  await openRecurDialog(page);
  await setRecurQuickSetting(page, /Every day/);
  await saveRecurDialog(page);
  await page.keyboard.press('Escape');

  const search = async (): Promise<void> => {
    await page.keyboard.press('Control+F');
    await expect(page.getByRole('dialog', { name: 'Search', exact: true })).toBeVisible();
    await page.locator('search-page .search-field input').fill(title);
  };
  const result = page.locator('search-page .search-result').filter({ hasText: title });
  await search();
  await expect(result).toHaveCount(1);
  await expect(result.locator('.repeat-rule')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('search-page')).toHaveCount(0);

  await taskPage.markTaskAsDone(task);
  await search();
  await expect(result).toHaveCount(1);
  await expect(result.locator('.repeat-rule')).toContainText(/Every day/i);
  await expect(result.locator('.repeat-next')).toContainText(
    /16\/06|6\/16|16-Jun|2026-06-16/,
  );
  await expect(result.locator('[data-peek-id]')).toHaveCount(0);
  await result.getByRole('button').click();
  await expect(page.locator('dialog-edit-task-repeat-cfg')).toBeVisible();
  await expect(
    page
      .locator('dialog-edit-task-repeat-cfg')
      .getByRole('button', { name: /Complete .* early/ }),
  ).toBeVisible();
  await expect(page.locator('search-page')).toHaveCount(0);
});
