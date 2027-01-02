import { expect, test } from '../../fixtures/test.fixture';

/**
 * Tasks without a time sit in the "Any time" row, outside the time grid. The rule
 * that draws very short blocks exactly as tall as their time has no time to go by
 * there, and collapsed every task of 15 minutes or less to a 2px line with 2px text.
 */
const VIEWPORTS = {
  phone: { width: 402, height: 874 },
  desktop: { width: 1440, height: 900 },
};

test.describe('Calendar "Any time" row', () => {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    test(`short tasks are as readable as long ones on a ${name}`, async ({
      page,
      workViewPage,
    }) => {
      await workViewPage.waitForTaskList();
      await workViewPage.addTask('Short one 10m #today', false, 'Short one');
      await workViewPage.addTask('Long one 2h #today', false, 'Long one');
      await page.setViewportSize(viewport);
      await page.goto('/#/schedule');

      for (const view of ['View Week', 'View Day']) {
        await page
          .locator('schedule')
          .getByRole('button', { name: view, exact: true })
          .click();
        const row = page.locator('schedule .floating-events');
        const short = row.locator('schedule-event', { hasText: 'Short one' });
        const long = row.locator('schedule-event', { hasText: 'Long one' });
        await expect(short).toBeVisible();
        await expect(long).toBeVisible();

        const height = async (el: typeof short): Promise<number> =>
          (await el.boundingBox())?.height ?? 0;
        const fontSize = (el: typeof short): Promise<string> =>
          el.locator('.title').evaluate((title) => getComputedStyle(title).fontSize);

        expect(await height(long)).toBeGreaterThanOrEqual(20);
        expect(await height(short)).toBe(await height(long));
        expect(await fontSize(short)).toBe(await fontSize(long));
      }
    });
  }
});
