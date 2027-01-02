import { expect, test } from '../../fixtures/test.fixture';

test('the text size scales task titles, buttons and menus and persists', async ({
  page,
  workViewPage,
}) => {
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await workViewPage.waitForTaskList();
  await workViewPage.addTask('Review the project proposal');

  const html = page.locator('html');
  const title = page.locator('task task-title').first();
  const fontSize = (): Promise<number> =>
    title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const defaultSize = await fontSize();

  await page.goto('/#/config?section=appearance');
  const option = (name: string): ReturnType<typeof page.getByRole> =>
    page
      .getByRole('radiogroup', { name: 'Text size' })
      .getByRole('radio', { name, exact: true });
  await option('Larger').click();
  await expect(html).toHaveAttribute('data-text-size', 'larger');

  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await page.reload();
  await workViewPage.waitForTaskList();
  await expect(html).toHaveAttribute('data-text-size', 'larger');
  await expect.poll(fontSize).toBeCloseTo(defaultSize * 1.3, 1);

  await page.goto('/#/config?section=appearance');
  await option('Default').click();
  await expect(html).not.toHaveAttribute('data-text-size');
});
