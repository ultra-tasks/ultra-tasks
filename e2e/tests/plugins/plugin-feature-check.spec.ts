import { test, expect } from '../../fixtures/test.fixture';

test.describe('Plugin Management Feature Check', () => {
  test('renders plugin management install controls', async ({ page, workViewPage }) => {
    // Wait for Angular app to be fully loaded
    await workViewPage.waitForTaskList();

    await page.goto('/#/plugins');

    const pluginMgmt = page.locator('plugin-management');
    await expect(pluginMgmt).toBeVisible({ timeout: 10000 });
    await expect(
      pluginMgmt.getByRole('heading', { name: /No plugins.*installed/i }),
    ).toBeVisible();
    await expect(
      pluginMgmt.getByRole('button', { name: 'Install from a ZIP file' }),
    ).toBeVisible();
    await expect(
      pluginMgmt.getByRole('button', { name: /Remove all uploaded plugins/i }),
    ).toHaveCount(0);
    await expect(pluginMgmt.locator('.installed-plugin')).toHaveCount(0);
  });

  test('shows the desktop Marketplace notice and ZIP import in web Discover', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();

    await page.goto('/#/plugins');

    const pluginManagement = page.locator('plugin-management');
    await expect(pluginManagement).toBeVisible({ timeout: 10000 });
    const views = pluginManagement.getByRole('radiogroup', { name: 'Plugin views' });
    await views.getByRole('radio', { name: 'Discover', exact: true }).click();
    await expect(
      pluginManagement.getByText(
        'The reviewed Marketplace is available in the desktop app.',
        {
          exact: true,
        },
      ),
    ).toBeVisible();
    await expect(views.getByRole('radio', { name: 'My submissions' })).toHaveCount(0);
    await expect(
      pluginManagement.getByRole('button', { name: 'Submit a release' }),
    ).toHaveCount(0);
    await expect(pluginManagement.locator('marketplace-catalog')).toHaveCount(0);
    await expect(pluginManagement.locator('.community-plugin-item')).toHaveCount(0);
    await expect(
      pluginManagement.getByRole('link', { name: /Get your plugin to show up here/i }),
    ).toHaveCount(0);

    await pluginManagement.getByText('Install from a ZIP file', { exact: true }).click();
    await expect(
      pluginManagement.getByRole('button', { name: 'Choose Plugin File' }),
    ).toBeVisible();
  });

  test('keeps installed search and ZIP controls usable on a narrow viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/plugins');
    const browser = page.locator('plugin-management');
    const views = browser.getByRole('radiogroup', { name: 'Plugin views' });
    const search = browser.getByRole('searchbox');
    await expect(search).toBeVisible();
    await search.fill('github');
    expect(await browser.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    await views.getByRole('radio', { name: 'Discover', exact: true }).click();
    await expect(
      browser.getByText('The reviewed Marketplace is available in the desktop app.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(search).toHaveCount(0);
    expect(await browser.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    await views.getByRole('radio', { name: 'Installed (0)', exact: true }).click();
    await expect(search).toHaveValue('github');
    await expect(
      browser.getByRole('button', { name: 'Install from a ZIP file' }),
    ).toBeVisible();
  });
});
