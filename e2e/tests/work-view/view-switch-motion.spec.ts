import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';

type SampleWindow = Window & { __rowHeights: number[][] };

/**
 * Switches the route and records the row heights of every painted frame for a
 * while. No rows in a frame is an empty view.
 */
const recordRowHeightsDuringSwitch = async (
  page: Page,
  hash: string,
): Promise<number[][]> => {
  await page.evaluate((newHash) => {
    const win = window as unknown as SampleWindow;
    win.__rowHeights = [];
    const sample = (): void => {
      win.__rowHeights.push(
        Array.from(
          document.querySelectorAll<HTMLElement>('work-view task'),
          (el) => el.offsetHeight,
        ),
      );
      if (win.__rowHeights.length < 60) requestAnimationFrame(sample);
    };
    location.hash = newHash;
    requestAnimationFrame(sample);
  }, hash);
  await page.waitForFunction(
    () => (window as unknown as SampleWindow).__rowHeights.length >= 60,
  );
  return page.evaluate(() => (window as unknown as SampleWindow).__rowHeights);
};

test.describe('Motion when switching views', () => {
  test('goes from one project to the next without an empty frame when motion is off', async ({
    page,
    workViewPage,
    projectPage,
    testPrefix,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const urls: string[] = [];
    for (const name of ['A', 'B']) {
      await projectPage.createProject(`${testPrefix}-${name}`);
      await projectPage.navigateToProjectByName(`${testPrefix}-${name}`);
      await workViewPage.addTask(`Task in ${name}`);
      urls.push(new URL(page.url()).hash);
    }
    await expect(page.locator('add-task-bar.global')).toHaveCount(0);

    const frames = await recordRowHeightsDuringSwitch(page, urls[0]);

    await expect(page.locator('work-view task')).toContainText('Task in A');
    expect(frames.filter((rows) => rows.length === 0)).toEqual([]);
  });

  test('keeps the rows still once the new view is shown', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.addTask('First');
    await workViewPage.addTask('Second');
    await expect(page.locator('add-task-bar.global')).toHaveCount(0);
    // Load the lazy page once, so the recording has no gap in it.
    await page.evaluate(() => (location.hash = '#/project/INBOX_PROJECT/tasks'));
    await expect(page).toHaveURL(/INBOX_PROJECT/);
    await page.evaluate(() => (location.hash = '#/tag/TODAY/tasks'));
    await expect(page).toHaveURL(/TODAY/);
    await expect(page.locator('work-view task')).toHaveCount(2);

    const frames = await recordRowHeightsDuringSwitch(
      page,
      '#/project/INBOX_PROJECT/tasks',
    );

    // The rows of the inbox are lower (no project chip). Once they are, no frame may
    // go back: the list used to replay its start state when the page had settled.
    const final = JSON.stringify(frames[frames.length - 1]);
    const settledAt = frames.findIndex((rows) => JSON.stringify(rows) === final);
    expect(settledAt).toBeLessThan(frames.length - 1);
    expect(
      frames.slice(settledAt).filter((rows) => JSON.stringify(rows) !== final),
    ).toEqual([]);
  });
});
