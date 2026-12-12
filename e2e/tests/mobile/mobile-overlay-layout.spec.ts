import {
  DEFAULT_PROJECT,
  INBOX_PROJECT,
} from '../../../src/app/features/project/project.const';
import { expect, test } from '../../fixtures/test.fixture';
import { waitForMenuSettled } from '../../utils/waits';

const SAFE_TOP = 58;
const SAFE_BOTTOM = 34;
const PROJECT_COUNT = 24;

test.use({
  contextOptions: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  },
});

test.beforeEach(async ({ page }) => {
  // The browser covers the layout with insets supplied by the native shell.
  await page.evaluate(
    ({ top, bottom }) => {
      document.body.classList.add('isNativeMobile');
      document.documentElement.style.setProperty('--safe-area-inset-top', `${top}px`);
      document.documentElement.style.setProperty(
        '--safe-area-inset-bottom',
        `${bottom}px`,
      );
    },
    { top: SAFE_TOP, bottom: SAFE_BOTTOM },
  );
});

test('the add-task project picker scrolls through a long list within the safe area', async ({
  page,
  workViewPage,
}) => {
  await page
    .locator('mobile-bottom-nav')
    .getByRole('button', { name: 'Inbox', exact: true })
    .tap();
  await expect(page).toHaveURL(/\/project\/INBOX_PROJECT\/tasks/);
  await workViewPage.waitForTaskList();
  const projects = Array.from({ length: PROJECT_COUNT }, (_, index) => ({
    ...DEFAULT_PROJECT,
    id: `project-${index + 1}`,
    title: `Project ${index + 1}`,
  }));
  await page.evaluate(
    ({ projectList, inboxId }) => {
      const { store } = (
        window as unknown as {
          __e2eTestHelpers: { store: { dispatch: (action: unknown) => void } };
        }
      ).__e2eTestHelpers;
      store.dispatch({ type: '[Project] Add Projects', projects: projectList });
      // The composer follows these tasks, so the picker has to open upward.
      const operations = Array.from({ length: 8 }, (_, index) => ({
        type: 'create',
        tempId: `existing-${index}`,
        data: { title: `Existing task ${index + 1}` },
      }));
      store.dispatch({
        type: '[Task Shared] batchUpdateForProject',
        projectId: inboxId,
        operations,
        createdTaskIds: Object.fromEntries(
          operations.map(({ tempId }) => [tempId, tempId]),
        ),
        createdTaskTimestamp: Date.now(),
        meta: {
          isPersistent: true,
          entityType: 'PROJECT',
          entityId: inboxId,
          opType: 'BATCH',
        },
      });
    },
    { projectList: projects, inboxId: INBOX_PROJECT.id },
  );
  await expect(page.locator('task').filter({ hasText: 'Existing task' })).toHaveCount(8);

  await page.locator('.task-list-add-action').first().tap();
  const projectButton = page
    .locator('add-task-bar-actions')
    .getByRole('button', { name: 'Inbox', exact: true });
  await projectButton.scrollIntoViewIfNeeded();
  const triggerTop = await projectButton.evaluate((el) => el.getBoundingClientRect().top);
  await projectButton.tap();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await waitForMenuSettled(page);

  const items = menu.getByRole('menuitem');
  await expect(items).toHaveCount(PROJECT_COUNT + 1);
  await expect(items.first()).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => menu.evaluate((element) => element.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(SAFE_TOP);
  await expect
    .poll(() => menu.evaluate((element) => element.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(triggerTop + 1);
  await items.last().scrollIntoViewIfNeeded();
  await expect
    .poll(() => menu.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await expect(items.last()).toBeInViewport({ ratio: 1 });

  const lastProject = `Project ${PROJECT_COUNT}`;
  await menu.getByRole('menuitem', { name: lastProject, exact: true }).tap();
  await expect(menu).toBeHidden();
  await expect(
    page.locator('add-task-bar-actions').getByRole('button', {
      name: lastProject,
      exact: true,
    }),
  ).toBeVisible();
});

test('fullscreen Settings stays between the native system bars', async ({ page }) => {
  // Use the workspace's existing document so the simulated native insets stay set.
  await page.evaluate(() => {
    location.hash = '/config';
  });
  const dialog = page.locator('.settings-window.cdk-overlay-pane');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect
    .poll(() =>
      dialog.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return {
          top: Math.round(top),
          bottomInset: Math.round(window.innerHeight - bottom),
        };
      }),
    )
    .toEqual({ top: SAFE_TOP, bottomInset: SAFE_BOTTOM });
  await dialog.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(dialog).toBeHidden();
});
