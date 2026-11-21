import { expect, test } from '../../fixtures/test.fixture';
import { openDocModeSetting } from '../../helpers/plugin-test.helpers';

// Smoke test for the BUNDLED_PLUGIN_PATHS entry added in commit 199e816479.
// A typo or accidental removal of 'assets/bundled-plugins/doc-mode'
// would silently regress this; the test fails loudly instead.
test.describe('Doc Mode bundled plugin', () => {
  test('starts off and stays off when its Today opt-in is canceled', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    const toggle = await openDocModeSetting(page);
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();

    await page
      .getByRole('dialog', { name: 'Settings', exact: true })
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    await page
      .locator('project-view-menu')
      .getByRole('button', { name: 'View', exact: true })
      .click();
    await page.getByRole('menuitemradio', { name: 'Doc Mode' }).click();
    const optIn = page.locator('dialog-confirm');
    await expect(
      optIn.getByRole('button', { name: 'Turn on', exact: true }),
    ).toBeVisible();
    await optIn.getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(await openDocModeSetting(page)).not.toBeChecked();
  });
});
