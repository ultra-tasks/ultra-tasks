import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';

type LockAnswer = 'verified' | 'canceled' | 'unavailable' | 'error';
type LockWindow = Window & { lockAnswer?: LockAnswer; lockRequests?: number };

/** The desktop app's side of the lock. The real prompts need a person. */
const pretendDesktopApp = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    const win = window as unknown as LockWindow & Record<string, unknown>;
    win.lockAnswer = (sessionStorage.getItem('lockAnswer') as LockAnswer) ?? 'verified';
    win.lockRequests = 0;
    win['__TAURI__'] = {
      core: {
        isTauri: () => true,
        invoke: async (command: string, args?: { isEnabled?: boolean }) => {
          switch (command) {
            case 'app_lock_support':
              return { method: 'touchId', isReady: true };
            case 'app_lock_verify':
              win.lockRequests!++;
              return win.lockAnswer;
            // Kept by the app itself, so it outlives a switch to the account profile.
            case 'app_lock_is_enabled':
              return sessionStorage.getItem('lockEnabled') === 'true';
            case 'app_lock_set_enabled':
              sessionStorage.setItem('lockEnabled', String(args?.isEnabled));
              return null;
            case 'app_lock_is_window_hidden':
              return false;
            case 'list_backups':
              return [];
            default:
              return null;
          }
        },
      },
      event: { listen: async () => () => {} },
    };
  });

/** What the system says from now on, and after the next reload. */
const answerWith = (page: Page, answer: LockAnswer): Promise<void> =>
  page.evaluate((value) => {
    sessionStorage.setItem('lockAnswer', value);
    (window as LockWindow).lockAnswer = value;
  }, answer);

test('app lock hides the tasks on start and opens after the check', async ({
  page,
  workViewPage,
}) => {
  await pretendDesktopApp(page);
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await page.reload();
  await workViewPage.waitForTaskList();
  await workViewPage.addTask('Call the bank');
  const task = page.locator('task task-title').first();
  await expect(task).toBeVisible();

  await page.goto('/#/config?tab=0');
  const toggle = page.getByRole('switch', { name: 'Unlock with Touch ID' });
  await expect(toggle).not.toBeChecked();

  // Dismissing the prompt leaves it off.
  await answerWith(page, 'canceled');
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await answerWith(page, 'verified');
  await toggle.click();
  await expect(toggle).toBeChecked();

  await answerWith(page, 'canceled');
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  // Signing in restarts the Tauri app with empty web storage. The lock stays on.
  await page.evaluate(() => localStorage.removeItem('ultraTasksAppLock'));
  await page.reload();
  const unlock = page.getByRole('button', { name: 'Unlock with Touch ID' });
  await expect(unlock).toBeVisible();
  await expect(page.getByText('Not unlocked.')).toBeVisible();
  // The list is there, but can be neither seen nor reached.
  await expect(task).toBeAttached();
  await expect(task).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open without the check' })).toBeHidden();
  await page.keyboard.press('Shift+A');
  await expect(page.locator('add-task-bar.global')).toHaveCount(0);

  await answerWith(page, 'verified');
  await unlock.click();
  await expect(task).toBeVisible();
  await expect(unlock).toBeHidden();
});

test('app lock never keeps you out of your tasks', async ({ page, workViewPage }) => {
  await pretendDesktopApp(page);
  await page.addInitScript(() => sessionStorage.setItem('lockEnabled', 'true'));
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await page.reload();
  await workViewPage.waitForTaskList();

  // The check breaks: try again, or open without it.
  await answerWith(page, 'error');
  await page.reload();
  await page.getByRole('button', { name: 'Open without the check' }).click();
  await workViewPage.waitForTaskList();

  // Nothing on the device can confirm anyone: it opens and says so.
  await answerWith(page, 'unavailable');
  await page.reload();
  await workViewPage.waitForTaskList();
  const warning = page.getByText('Opened without app lock');
  await expect(warning).toBeVisible();
  // It stays until it is dismissed, also while the first view settles in.
  await page.waitForTimeout(3000);
  await expect(warning).toBeVisible();

  await page.goto('/#/config?tab=0');
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Unlock with Touch ID' })).toBeVisible();
  await expect(warning).toBeVisible();
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await workViewPage.waitForTaskList();
  await page.waitForTimeout(3000);
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(warning).toBeHidden();
});
