import { expect, test, type Route } from '@playwright/test';
import {
  completeCopy,
  createNextCopy,
  FIRST_WEEK,
  nextCopy,
  repeatWeekly,
  setClock,
} from '../../utils/weekly-copy-helpers';
import { waitForStatePersistence } from '../../utils/waits';
import {
  addLocalTask,
  closeDevices,
  connectFirstDevice,
  engineCall,
  engineView,
  newDevice,
  signIn,
  taskTitles,
} from './native-account-helpers';

const ACCOUNT_API = '**/api/v2/accounts/**';
const abort = (route: Route): Promise<void> => route.abort('internetdisconnected');

/**
 * The phone restarts and completes this week's copy before it signs in again, so
 * the account first sees that copy already done. By then the desktop has uploaded
 * its own blank copy of the same day.
 */
test.describe('@ultra personal sync and a weekly task', () => {
  test.describe.configure({ timeout: 240000 });

  test('keeps a completion made before sign-in beside a blank copy from another device', async ({
    browser,
  }) => {
    const account = 'personalweekly';
    const title = 'Weekly review';
    const phone = await newDevice(browser, 'Completing phone');
    const desktop = await newDevice(browser, 'Desktop with a blank copy');
    try {
      for (const { page } of [phone, desktop]) {
        await setClock(page, FIRST_WEEK, '09:00');
        await page.reload();
      }
      await addLocalTask(phone, title);
      await repeatWeekly(phone, title);
      await waitForStatePersistence(phone.page);
      await connectFirstDevice(phone, account);
      await signIn(desktop.page, account);
      await expect
        .poll(() => engineView(desktop.page), { timeout: 60000 })
        .toMatchObject({ linked: true, error: '' });
      await expect.poll(() => taskTitles(desktop.page)).toContain(title);

      for (const { page } of [phone, desktop]) {
        await page.route(ACCOUNT_API, abort);
        await page.goto('/#/tag/TODAY/tasks');
      }
      await phone.page.reload();
      await phone.workView.waitForTaskList();
      expect(await engineView(phone.page)).toMatchObject({ unlocked: false });
      const id = await createNextCopy(phone.page, title, '09:00');
      await completeCopy(phone.page, title, id);
      await waitForStatePersistence(phone.page);
      expect(await createNextCopy(desktop.page, title, '15:00')).toBe(id);
      await waitForStatePersistence(desktop.page);

      await desktop.page.unroute(ACCOUNT_API, abort);
      await engineCall(desktop.page, 'syncNow');
      await phone.page.unroute(ACCOUNT_API, abort);
      await signIn(phone.page, account);
      await expect
        .poll(() => engineView(phone.page), { timeout: 60000 })
        .toMatchObject({ linked: true, error: '' });
      for (const { page } of [phone, desktop, phone, desktop])
        await engineCall(page, 'syncNow');

      for (const { page, clientName } of [phone, desktop]) {
        await expect
          .poll(() => nextCopy(page, title), { message: clientName, timeout: 30000 })
          .toEqual({ id, isDone: true });
        expect(await engineView(page)).toMatchObject({ error: '', pendingChanges: 0 });
      }
    } finally {
      await closeDevices(phone, desktop);
    }
  });
});
