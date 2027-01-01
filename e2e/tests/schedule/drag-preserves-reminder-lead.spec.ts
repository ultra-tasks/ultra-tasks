import { cssSelectors } from '../../constants/selectors';
import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { flushPendingWrites } from '../../utils/waits';

const THIRTY_MINUTES_MS = 30 * 60 * 1000;

interface TaskSchedule {
  id: string;
  dueWithTime?: number;
  remindAt?: number;
}

const readSchedule = (page: Page, title: string): Promise<TaskSchedule> =>
  page.evaluate((taskTitle) => {
    type Root = {
      tasks: {
        entities: Record<
          string,
          { id: string; title: string; dueWithTime?: number; remindAt?: number }
        >;
      };
    };
    const store = (
      window as unknown as {
        __e2eTestHelpers: {
          store: {
            subscribe: (f: (root: Root) => void) => { unsubscribe: () => void };
          };
        };
      }
    ).__e2eTestHelpers.store;
    let root!: Root;
    store.subscribe((value) => (root = value)).unsubscribe();
    const task = Object.values(root.tasks.entities).find((t) =>
      t.title.endsWith(taskTitle),
    )!;
    return { id: task.id, dueWithTime: task.dueWithTime, remindAt: task.remindAt };
  }, title);

const leadOf = (task: TaskSchedule): number => task.dueWithTime! - task.remindAt!;

const centerOf = (box: {
  x: number;
  y: number;
  width: number;
  height: number;
}): { x: number; y: number } => {
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  return { x: box.x + halfWidth, y: box.y + halfHeight };
};

test.describe('Dragging a scheduled task keeps its reminder option', () => {
  test('in the schedule, to another day', async ({ page, workViewPage }) => {
    await workViewPage.waitForTaskList();
    await page.getByRole('menuitem', { name: 'Calendar', exact: true }).click();
    const cols = page.locator('schedule-week .col:not(.end-of-day)[data-day]');
    const source = cols.nth(2);
    await source.click({
      position: {
        x: await source.evaluate((el) => el.clientWidth - 5),
        y: await source.evaluate((el) => el.clientHeight / 2),
      },
    });
    const input = page.getByRole('combobox', { name: 'Schedule task...' });
    await input.fill('Reminder lead task 1h');
    await input.press('Enter');
    const event = page
      .locator('schedule-event.ScheduledTask')
      .filter({ hasText: 'Reminder lead task' });
    await expect(event).toBeVisible();

    // Choose "30 minutes before" in the task's schedule dialog.
    await event.click();
    await page.locator(cssSelectors.SCHEDULE_TASK_ITEM).click();
    const dialog = page.locator('dialog-schedule-task');
    await expect(dialog).toBeVisible();
    await dialog.locator('mat-select[name="type"]').click();
    await page
      .getByRole('option', { name: '30 minutes before it starts', exact: true })
      .click();
    await dialog.locator('[data-test-id="schedule-submit-btn"]').click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('task-detail-panel')).toBeHidden();
    const before = await readSchedule(page, 'Reminder lead task');
    expect(leadOf(before)).toBe(THIRTY_MINUTES_MS);

    await event.scrollIntoViewIfNeeded();
    const eventBox = (await event.boundingBox())!;
    const start = {
      x: centerOf(eventBox).x,
      y: Math.min(eventBox.y + 15, centerOf(eventBox).y),
    };
    const targetX = centerOf((await cols.nth(3).boundingBox())!).x;
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 10, start.y, { steps: 3 });
    await page.mouse.move(targetX, start.y, { steps: 25 });
    await expect(page.locator('schedule-event.custom-drag-preview')).toBeVisible();
    await page.mouse.up();

    await expect
      .poll(async () => (await readSchedule(page, 'Reminder lead task')).dueWithTime)
      .not.toBe(before.dueWithTime);
    const moved = await readSchedule(page, 'Reminder lead task');
    expect(leadOf(moved)).toBe(THIRTY_MINUTES_MS);

    await flushPendingWrites(page);
    await page.reload();
    await expect(page.locator('schedule-week')).toBeVisible();
    expect(await readSchedule(page, 'Reminder lead task')).toEqual(moved);
  });
});
