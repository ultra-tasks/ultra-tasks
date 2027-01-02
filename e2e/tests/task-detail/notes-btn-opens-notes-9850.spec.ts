import { expect, test } from '../../fixtures/test.fixture';
import { cssSelectors } from '../../constants/selectors';
import { expandTaskNotes } from '../../utils/task-notes';

const { DETAIL_PANEL, DETAIL_PANEL_BTN, TASK_UNFOLD_BTN } = cssSelectors;

/**
 * Issue #9850: on a phone the notes icon on a task row opened the detail panel
 * bottom sheet with every section collapsed, so reaching the note took a second
 * tap on "Notes". The row now unfolds and shows the note in the list.
 *
 * Run: npm run e2e:file e2e/tests/task-detail/notes-btn-opens-notes-9850.spec.ts -- --retries=0
 */

const PHONE = { width: 480, height: 800 };
const NOTE_TEXT = 'Note reachable in one tap 9850';

test.describe('A task note is one tap away (#9850)', () => {
  test('should show the note in the list after one tap on a phone', async ({
    page,
    workViewPage,
    taskPage,
  }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask('Task with a note');

    const task = taskPage.getTaskByText('Task with a note').first();
    await taskPage.openTaskDetail(task);

    const detailPanel = page.locator(DETAIL_PANEL);
    // A fresh task opens with the Description row folded (its editor is created
    // once the row is open); open it, then the note can be typed through the
    // inline editor and blur persists it. The editor is CodeMirror (#9910), so
    // type into it rather than filling a textarea — and Tab still blurs, because
    // the list-indent binding declines outside a list and lets the browser's
    // default focus move through.
    const noteMarkdown = await expandTaskNotes(page);
    const editor = noteMarkdown.locator('.cm-content');
    await editor.click();
    await page.keyboard.type(NOTE_TEXT);
    await editor.press('Tab');
    await expect(noteMarkdown).toContainText(NOTE_TEXT);

    // Close the panel again; on desktop the row button shows the close icon.
    await task.locator(DETAIL_PANEL_BTN).click();
    await expect(detailPanel).not.toBeVisible();

    await page.setViewportSize(PHONE);

    await task.locator(TASK_UNFOLD_BTN).click();
    await expect(task.locator('task-context inline-markdown')).toBeVisible();
    await expect(task.locator('task-context inline-markdown')).toContainText(NOTE_TEXT);
    await expect(detailPanel).toHaveCount(0);
  });
});
