import { type Locator, type Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { cssSelectors } from '../../constants/selectors';

const { DETAIL_PANEL, TASK_UNFOLD_BTN } = cssSelectors;

/**
 * A task row unfolds in place and shows its description, its files and links
 * and its comments. One box adds all of them.
 *
 * Run: npm run e2e:file e2e/tests/task-detail/unfold-task.spec.ts -- --retries=0
 */

const addToBox = async (task: Locator, text: string): Promise<void> => {
  const box = task.locator('.e2e-comment-input');
  await box.fill(text);
  await box.press('Enter');
  await expect(box).toHaveValue('');
};

/**
 * The editor re-applies its caret 10ms after it takes the focus. Keys typed at
 * machine speed can fall into that, and one then lands behind the later ones.
 */
const waitForEditor = (task: Locator): Promise<void> =>
  expect(task.locator('task-context .cm-editor')).toHaveClass(/cm-focused/);

const shot = (page: Page, name: string): Promise<Buffer> =>
  page.screenshot({ path: `.tmp/e2e-test-results/unfold-${name}.png` });

test.describe('Unfolding a task', () => {
  test('adds a description, a link and comments, and keeps them after a reload', async ({
    page,
    workViewPage,
    taskPage,
  }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask('Design review');
    await workViewPage.addTask('Plain task');
    const task = taskPage.getTaskByText('Design review').first();
    await expect(task.locator(TASK_UNFOLD_BTN)).toHaveCount(0);

    // Nothing to unfold yet: the hover button opens the row with the editor.
    await task.hover();
    await task.locator('.edit-description-btn').click();
    const editor = task.locator('task-context .cm-content');
    await expect(editor).toBeFocused();
    await waitForEditor(task);
    await page.keyboard.type('Bring the mockups');

    await addToBox(task, 'First comment');
    await addToBox(task, 'Second comment');
    await addToBox(task, 'https://example.com/settings-v3');
    await expect(task.locator('.comments-toggle')).toContainText('2 comments');
    await expect(task.locator('.comments-toggle')).toContainText('Second comment');
    await expect(task.locator('task-attachment-list .title')).toHaveText(
      'example.com/settings-v3',
    );
    await expect(page.locator(DETAIL_PANEL)).toHaveCount(0);
    await shot(page, 'open');

    await task.locator('.comments-toggle').click();
    await expect(task.locator('.comment')).toHaveCount(2);

    // Change one, remove the other and take the removal back.
    const second = task.locator('.comment').nth(1);
    await second.hover();
    await second.getByRole('button', { name: 'Edit comment' }).click();
    await expect(second.locator('textarea')).toBeFocused();
    await second.locator('textarea').fill('Second, edited');
    await second.locator('textarea').press('Enter');
    await expect(second).toContainText('Second, edited');
    const first = task.locator('.comment').first();
    await first.hover();
    await first.getByRole('button', { name: 'Delete comment' }).click();
    await expect(task.locator('.comment')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(task.locator('.comment')).toHaveCount(2);

    await task.locator(TASK_UNFOLD_BTN).click();
    await expect(task.locator('task-context')).toHaveCount(0);
    await expect(task.locator('.task-description')).toHaveText('Bring the mockups');
    await expect(task.locator('.context-counts span')).toHaveText(['1', '2']);
    await shot(page, 'folded');

    // Let the writes reach the disk before leaving.
    await page.waitForTimeout(1500);
    await page.reload();
    await workViewPage.waitForTaskList();
    await expect(task.locator('.context-counts span')).toHaveText(['1', '2']);
    await task.locator('.context-counts').click();
    await expect(task.locator('.comments-toggle')).toContainText('Second, edited');
    await expect(editor).toContainText('Bring the mockups');

    // The panel shows the same comments, for views whose tasks do not unfold.
    await task.locator('.first-line').hover();
    await task.locator('.show-additional-info-btn').click();
    await expect(page.locator(DETAIL_PANEL).locator('.comments-toggle')).toContainText(
      '2 comments',
    );
  });

  test('typing in the box does not trigger task shortcuts', async ({
    page,
    workViewPage,
    taskPage,
  }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask('Shortcut task');
    const task = taskPage.getTaskByText('Shortcut task').first();
    await task.hover();
    await task.locator('.edit-description-btn').click();
    const box = task.locator('.e2e-comment-input');
    await box.click();
    await page.keyboard.type('d x s n t');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    await expect(box).toHaveValue('d x s n t\nline two');
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    await expect(page.locator(DETAIL_PANEL)).toHaveCount(0);
    await expect(page.locator('task')).toHaveCount(1);
    await expect(task).not.toHaveClass(/isDone/);
  });

  test('unfolds in the list on a phone', async ({ page, workViewPage, taskPage }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask('Phone task');
    const task = taskPage.getTaskByText('Phone task').first();
    await task.hover();
    await task.locator('.edit-description-btn').click();
    await waitForEditor(task);
    await page.keyboard.type('Note on the phone');
    await addToBox(task, 'A comment that is long enough to be cut on a narrow screen');
    await addToBox(task, 'https://example.com/a');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(task.locator('task-context')).toBeVisible();
    await shot(page, 'phone');
    const box = (await task.locator('task-context').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });
});
