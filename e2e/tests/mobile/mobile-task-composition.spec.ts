import { expect, test } from '../../fixtures/test.fixture';

test.use({
  contextOptions: {
    viewport: { width: 390, height: 480 },
    isMobile: true,
    hasTouch: true,
  },
});

test('keeps the subtask draft clear and outlines the active task composer', async ({
  page,
  workViewPage,
  taskPage,
}) => {
  await workViewPage.waitForTaskList();
  await workViewPage.addTask('Parent for mobile subtasks');
  const parent = taskPage.getTaskByText('Parent for mobile subtasks');
  await workViewPage.addSubTask(parent, 'Existing child');

  const addTaskRow = page.locator('work-view add-task-inline.pin-above-nav');
  const addSubtaskButton = parent.getByRole('button', {
    name: 'Add subtask',
    exact: true,
  });
  await expect(addTaskRow).toHaveCSS('position', 'sticky');
  await addSubtaskButton.tap();

  const draft = parent.locator('input.e2e-add-subtask-input');
  await expect(draft).toBeFocused();
  await expect(addTaskRow).toHaveCSS('position', 'static');
  await expect(page.locator('add-task-bar')).toHaveCount(0);
  await draft.fill('New child');
  await draft.press('Enter');
  await expect(parent.locator('.sub-tasks task-title')).toContainText([
    'Existing child',
    'New child',
  ]);
  await draft.press('Escape');
  await expect(addTaskRow).toHaveCSS('position', 'sticky');

  await addTaskRow.getByRole('button', { name: 'Add task', exact: true }).tap();
  await expect(addTaskRow.locator('textarea.main-input')).toBeFocused();
  const composer = addTaskRow.locator('.add-task-container');
  await expect(composer).toHaveCSS('outline-style', 'solid');
  await expect(composer).toHaveCSS('outline-width', '2px');
});
