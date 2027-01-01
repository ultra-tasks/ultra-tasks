import { expect, type Locator, type Page } from '@playwright/test';

export const API_TEST_PLUGIN_NAME = 'API Test Plugin';

/** Switches a bundled plugin by id, without going through the Marketplace. */
export const setBundledPluginEnabled = async (
  page: Page,
  pluginId: string,
  enabled: boolean,
): Promise<void> => {
  await expect
    .poll(
      () =>
        page.evaluate(
          async ([id, value]) => {
            const testWindow = window as Window & {
              __e2eTestHelpers?: {
                setBundledPluginEnabled: (
                  id: string,
                  enabled: boolean,
                ) => Promise<boolean>;
              };
            };
            return (
              (await testWindow.__e2eTestHelpers?.setBundledPluginEnabled(id, value)) ??
              false
            );
          },
          [pluginId, enabled] as const,
        ),
      { timeout: 15000, message: `Plugin ${pluginId} did not initialize` },
    )
    .toBe(true);
};

/** The fixture is bundled in development, outside the Marketplace. */
export const setApiTestPluginEnabled = (page: Page, enabled: boolean): Promise<void> =>
  setBundledPluginEnabled(page, 'api-test-plugin', enabled);

export const openDocModeSetting = async (page: Page): Promise<Locator> => {
  await page.locator('a[href="#/config"]').click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'Tasks & planning', exact: true }).click();
  return settings.locator('[data-plugin-id="doc-mode"]').getByRole('switch');
};

/**
 * Calls one PluginAPI method inside the iframe of the bundled API Test Plugin,
 * which has to be enabled. Leaves the page on the plugin's view.
 */
export const callPluginApi = async (
  page: Page,
  method: string,
  ...args: unknown[]
): Promise<unknown> => {
  await page.goto('/#/plugins/api-test-plugin/index');
  const body = page.frameLocator('plugin-index iframe').locator('body');
  await body.waitFor({ state: 'visible', timeout: 15000 });
  return body.evaluate(
    (_el, call) =>
      (
        window as unknown as {
          PluginAPI: Record<string, (...a: unknown[]) => Promise<unknown>>;
        }
      ).PluginAPI[call.method](...call.args),
    { method, args },
  );
};
