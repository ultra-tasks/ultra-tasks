import { expect, type Page } from '@playwright/test';
import { TaskPage } from '../pages/task.page';
import type { SimulatedE2EClient } from './supersync-helpers';
import {
  openRecurDialog,
  saveRecurDialog,
  setRecurQuickSetting,
} from './recurring-task-helpers';

interface State {
  taskRepeatCfg: { entities: Record<string, { id: string; title: string | null }> };
  tasks: { entities: Record<string, { id: string; isDone: boolean }> };
}

interface TestHelpers {
  store: { subscribe: (next: (state: State) => void) => { unsubscribe: () => void } };
}

/** A Monday, and the Monday on which the series makes its next copy. */
export const FIRST_WEEK = '2026-06-15';
export const NEXT_WEEK = '2026-06-22';

export const setClock = async (page: Page, day: string, time: string): Promise<void> =>
  page.clock.setSystemTime(new Date(`${day}T${time}:00`));

/** Turns an existing task into a weekly series through the schedule dialog. */
export const repeatWeekly = async (
  client: SimulatedE2EClient,
  title: string,
): Promise<void> => {
  const { page } = client;
  await new TaskPage(page).openTaskDetail(
    page.locator('task').filter({ hasText: title }).first(),
  );
  await openRecurDialog(page);
  await setRecurQuickSetting(page, /Every week on/);
  await saveRecurDialog(page);
  await page.keyboard.press('Escape');
};

/** The NEXT_WEEK copy of the series as this device holds it. Titles can have a prefix. */
export const nextCopy = (
  page: Page,
  title: string,
): Promise<{ id: string; isDone: boolean } | null> =>
  page.evaluate(
    ({ name, day }) => {
      let state!: State;
      (window as unknown as { __e2eTestHelpers: TestHelpers }).__e2eTestHelpers.store
        .subscribe((value) => (state = value))
        .unsubscribe();
      const cfg = Object.values(state.taskRepeatCfg.entities).find((entry) =>
        entry.title?.endsWith(name),
      );
      const task = cfg && state.tasks.entities[`rpt_${cfg.id}_${day}`];
      return task ? { id: task.id, isDone: task.isDone } : null;
    },
    { name: title, day: NEXT_WEEK },
  );

/** Reaches the next Monday, so that this device creates its own copy. */
export const createNextCopy = async (
  page: Page,
  title: string,
  time: string,
): Promise<string> => {
  await setClock(page, NEXT_WEEK, time);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect
    .poll(() => nextCopy(page, title), { timeout: 60000 })
    .toMatchObject({ isDone: false });
  return (await nextCopy(page, title))!.id;
};

/** Completes the copy from its row, as a user does. */
export const completeCopy = async (
  page: Page,
  title: string,
  id: string,
): Promise<void> => {
  const row = page.locator(`task[data-task-id="${id}"]`).first();
  await row.locator('.first-line').first().focus();
  await row.press('d');
  await expect.poll(() => nextCopy(page, title)).toMatchObject({ isDone: true });
};
