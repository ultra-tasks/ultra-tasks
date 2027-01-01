import { expect, test } from '../../fixtures/test.fixture';
import { ImportPage } from '../../pages/import.page';

test.describe('TickTick malformed file import', () => {
  test.setTimeout(90000);
  test('TickTick rejects a truncated quoted field before offering an import', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    await new ImportPage(page).navigateToImportPage();
    const importer = page.locator('file-imex');
    await importer.getByRole('combobox').click();
    await page.getByRole('option', { name: 'TickTick', exact: true }).click();
    const csv =
      'List Name,Title,Content,Status\nWork,Valid task,Notes,0\nWork,"Truncated task\nWork,Another task,Notes,0';
    await importer.locator('input[type="file"]').setInputFiles({
      name: 'truncated.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await expect(importer.getByRole('alert')).toBeVisible();
    await expect(
      importer.getByRole('button', { name: 'Import tasks', exact: true }),
    ).toHaveCount(0);
    const taskCount = await page.evaluate(() => {
      const helpers = (
        window as unknown as {
          __e2eTestHelpers: {
            store: {
              subscribe: (next: (state: { tasks: { ids: string[] } }) => void) => {
                unsubscribe: () => void;
              };
            };
          };
        }
      ).__e2eTestHelpers;
      let count = -1;
      helpers.store
        .subscribe((state) => {
          count = state.tasks.ids.length;
        })
        .unsubscribe();
      return count;
    });
    expect(taskCount).toBe(0);
  });
});
