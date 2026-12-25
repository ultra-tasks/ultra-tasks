import type { Store } from '@ngrx/store';
import type { RootState } from '../../../src/app/root-store/root-state';
import { expect, test } from '../../fixtures/test.fixture';
import {
  openRecurDialog,
  saveRecurDialog,
  setRecurQuickSetting,
} from '../../utils/recurring-task-helpers';

test('completes the next scheduled copy from the recurring panel without a duplicate', async ({
  page,
  workViewPage,
  taskPage,
  testPrefix,
}) => {
  await page.clock.setSystemTime(new Date('2026-06-15T09:00:00'));
  await page.reload();
  await workViewPage.waitForTaskList();
  const title = `${testPrefix}-early`;
  await workViewPage.addTask(title);
  const task = taskPage.getTaskByText(title).first();
  await taskPage.openTaskDetail(task);
  await openRecurDialog(page);
  await setRecurQuickSetting(page, /Every day/);
  await saveRecurDialog(page);
  await page.keyboard.press('Escape');
  await taskPage.markTaskAsDone(task);

  await page.locator('magic-side-nav').getByText('Inbox', { exact: true }).click();
  const series = page.locator('repeat-cfg-preview').filter({ hasText: title });
  await expect(series.locator('.date')).toContainText(/16|Tuesday/);
  await series.getByRole('button').click();
  const dialog = page.locator('dialog-edit-task-repeat-cfg');
  await dialog.getByRole('button', { name: /Complete .* early/ }).click();
  await expect(dialog).toHaveCount(0);
  const snapshot = (): Promise<{ completed: boolean[]; excluded: string[] }> =>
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
        (entry) => entry?.repeatCfgId === cfg?.id && entry?.title === name,
      );
      return {
        completed: copies.map((entry) => !!entry?.isDone),
        excluded: cfg?.deletedInstanceDates ?? [],
      };
    }, title);
  await expect
    .poll(snapshot)
    .toMatchObject({ completed: [true, true], excluded: ['2026-06-16'] });
  await expect(series.locator('.date')).toContainText(/17|Wednesday/);
});
