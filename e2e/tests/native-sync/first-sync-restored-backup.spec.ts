import { expect, test } from '@playwright/test';
import { ImportPage } from '../../pages/import.page';
import {
  accountPage,
  closeDevices,
  connectFirstDevice,
  firstAccount,
  newDevice,
  signIn,
  taskTitles,
} from './native-account-helpers';

/**
 * A device whose whole history is a restored backup signs in. Connecting retires that one
 * restore operation, which leaves the operation log empty. Sync then mistook the empty log for
 * changes of another tab and stopped with "Sync failed" until the next edit.
 *
 * Run (harness on 4244, serving this build):
 *   E2E_BASE_URL=http://127.0.0.1:4244 E2E_ULTRA_URL=http://127.0.0.1:4244 E2E_WORKERS=1 \
 *   npm run quiet -- e2e:file e2e/tests/native-sync/first-sync-restored-backup.spec.ts \
 *     --project=chromium --retries=0
 */
test.describe('@ultra first sync after restoring a backup', () => {
  test.describe.configure({ timeout: 240000 });

  test('keeps syncing without an edit, also after a reload, and reaches a second device', async ({
    browser,
  }) => {
    // Every test needs an account of its own; 5 and up belong to first-sync-discovery-failure.
    const account = firstAccount(12);
    const restored = await newDevice(browser, 'Restored');
    const second = await newDevice(browser, 'Second');
    try {
      const importPage = new ImportPage(restored.page);
      await importPage.navigateToImportPage();
      await importPage.importBackupFile(
        ImportPage.getFixturePath('test-backup-with-archives.json'),
      );
      await expect(restored.page).toHaveURL(/tag\/TODAY\/tasks/);
      const titles = await taskTitles(restored.page);
      expect(titles.length).toBeGreaterThan(0);

      await connectFirstDevice(restored, account);
      const expectSyncs = async (): Promise<void> => {
        await restored.page.goto('/#/native-sync');
        const page = accountPage(restored.page);
        // Two copies exist for a moment while the route animates.
        await expect(page).toHaveCount(1);
        await page.getByRole('button', { name: 'Sync now', exact: true }).click();
        await expect(page).toContainText('Up to date', { timeout: 30000 });
        await expect(page).not.toContainText('Sync failed');
      };
      await expectSyncs();
      await restored.page.reload();
      // A reloaded web page has to unlock the account again.
      await signIn(restored.page, account);
      await expectSyncs();

      await signIn(second.page, account);
      await expect
        .poll(() => taskTitles(second.page), { timeout: 90000 })
        .toEqual(expect.arrayContaining(titles));
    } finally {
      await closeDevices(restored, second);
    }
  });
});
