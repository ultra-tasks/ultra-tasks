import { expect, test } from '../../fixtures/test.fixture';

test('the spacing level resizes task and navigation rows and persists', async ({
  page,
  workViewPage,
}) => {
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await workViewPage.waitForTaskList();
  await workViewPage.addTask('Review the project proposal');

  const html = page.locator('html');
  const heightOf = async (selector: string): Promise<number> =>
    (await page.locator(selector).first().boundingBox())!.height;
  const choose = async (level: string): Promise<void> => {
    await page.goto('/#/config?section=appearance');
    await page
      .getByRole('radiogroup', { name: 'Spacing' })
      .getByRole('radio', { name: level })
      .click();
    await page.goto('/#/project/INBOX_PROJECT/tasks');
    await workViewPage.waitForTaskList();
  };

  await expect(html).not.toHaveAttribute('data-density');
  // A new row animates in and overshoots, so wait until it settles.
  const defaultTask = 48;
  await expect.poll(() => heightOf('task')).toBe(defaultTask);
  const defaultNav = await heightOf('nav-item .nav-link');

  await choose('Comfy');
  await expect(html).toHaveAttribute('data-density', 'comfy');
  await expect.poll(() => heightOf('task')).toBeGreaterThan(defaultTask);
  // The rows animate to their new height.
  await expect.poll(() => heightOf('nav-item .nav-link')).toBeGreaterThan(defaultNav);

  await choose('Crowded');
  await expect.poll(() => heightOf('task')).toBeLessThan(defaultTask);
  // The rows animate to their new height.
  await expect.poll(() => heightOf('nav-item .nav-link')).toBeLessThan(defaultNav);

  await page.reload();
  await workViewPage.waitForTaskList();
  await expect(html).toHaveAttribute('data-density', 'crowded');

  await choose('Default');
  await expect(html).not.toHaveAttribute('data-density');
  await expect.poll(() => heightOf('task')).toBe(defaultTask);
});
