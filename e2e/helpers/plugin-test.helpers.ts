import { expect, type Locator, type Page } from '@playwright/test';

export const API_TEST_PLUGIN_NAME = 'API Test Plugin';

/** The fixture is bundled in development, outside the Marketplace. */
export const setApiTestPluginEnabled = async (
  page: Page,
  enabled: boolean,
): Promise<void> => {
  await expect
    .poll(
      () =>
        page.evaluate(async (value) => {
          const testWindow = window as Window & {
            __e2eTestHelpers?: {
              setApiTestPluginEnabled: (enabled: boolean) => Promise<boolean>;
            };
          };
          return (
            (await testWindow.__e2eTestHelpers?.setApiTestPluginEnabled(value)) ?? false
          );
        }, enabled),
      { timeout: 15000, message: 'API Test Plugin fixture did not initialize' },
    )
    .toBe(true);
};

export const openDocModeSetting = async (page: Page): Promise<Locator> => {
  await page.locator('a[href="#/config"]').click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'Tasks & planning', exact: true }).click();
  return settings.locator('[data-plugin-id="doc-mode"]').getByRole('switch');
};
