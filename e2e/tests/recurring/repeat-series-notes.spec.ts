import type { Store } from '@ngrx/store';
import type { RootState } from '../../../src/app/root-store/root-state';
import { expect, test } from '../../fixtures/test.fixture';
import { openRecurDialog, saveRecurDialog } from '../../utils/recurring-task-helpers';
import { fillMarkdownEditor } from '../../utils/markdown-editor';
import { expandTaskNotes } from '../../utils/task-notes';

test('keeps occurrence notes separate and promotes them only on explicit opt in', async ({
  page,
  workViewPage,
  taskPage,
  testPrefix,
}) => {
  await workViewPage.waitForTaskList();
  const title = `${testPrefix}-series-notes`;
  await workViewPage.addTask(title);
  const task = taskPage.getTaskByText(title).first();
  const id = await task.getAttribute('data-task-id');
  await taskPage.openTaskDetail(task);
  await openRecurDialog(page);
  await saveRecurDialog(page);

  const notes = (): Promise<{ series: string; copy: string }> =>
    page.evaluate((taskId) => {
      let state!: RootState;
      const store = (
        window as unknown as { __e2eTestHelpers: { store: Store<RootState> } }
      ).__e2eTestHelpers.store;
      store.subscribe((value) => (state = value)).unsubscribe();
      const copy = state.tasks.entities[taskId!];
      const series = copy?.repeatCfgId
        ? state.taskRepeatCfg.entities[copy.repeatCfgId]
        : undefined;
      return { series: series?.notes ?? '', copy: copy?.notes ?? '' };
    }, id);

  const editDefault = async (value: string): Promise<void> => {
    const dialog = await openRecurDialog(page);
    const field = dialog.getByLabel('Default notes');
    if (!(await field.isVisible())) {
      await dialog.locator('.collapsible-header', { hasText: 'Options' }).click();
    }
    await field.fill(value);
    await dialog.getByRole('button', { name: /Save/i }).click();
    const confirm = page.locator('dialog-confirm');
    await confirm.getByRole('button', { name: 'Update all instances' }).click();
    await expect(confirm).toHaveCount(0);
    const schedule = page.locator('mat-dialog-container:has(dialog-schedule-task)');
    if (await schedule.isVisible()) {
      await schedule.locator('[data-test-id="schedule-cancel-btn"]').click();
    }
  };

  await editDefault('Default A');
  await expect.poll(notes).toEqual({ series: 'Default A', copy: 'Default A' });
  const markdown = await expandTaskNotes(page);
  await fillMarkdownEditor(markdown, 'My notes');
  await markdown.locator('.cm-content').blur();
  const snack = page.locator('snack-custom');
  await expect(snack.getByRole('button', { name: 'Use from now on' })).toBeVisible();
  await expect.poll(notes).toEqual({ series: 'Default A', copy: 'My notes' });
  await snack.getByRole('button', { name: 'Use from now on' }).click();
  await expect.poll(notes).toEqual({ series: 'My notes', copy: 'My notes' });

  await fillMarkdownEditor(await expandTaskNotes(page), 'Minutes of this meeting');
  await page.locator('task-detail-panel .cm-content').first().blur();
  await expect
    .poll(notes)
    .toEqual({ series: 'My notes', copy: 'Minutes of this meeting' });
  await editDefault('Default B');
  await expect
    .poll(notes)
    .toEqual({ series: 'Default B', copy: 'Minutes of this meeting' });
});
