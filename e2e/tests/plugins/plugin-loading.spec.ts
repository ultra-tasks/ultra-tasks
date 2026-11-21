import { test, expect } from '../../fixtures/test.fixture';
import { cssSelectors } from '../../constants/selectors';
import {
  API_TEST_PLUGIN_NAME,
  setApiTestPluginEnabled,
} from '../../helpers/plugin-test.helpers';

const PLUGIN_NAV_ENTRIES = `${cssSelectors.SIDENAV} nav-item button`;
const PLUGIN_IFRAME = 'plugin-index iframe';

test.describe('Plugin Loading', () => {
  test('mounts the enabled plugin from its sidebar entry', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    await setApiTestPluginEnabled(page, true);

    const pluginNavItem = page.locator(PLUGIN_NAV_ENTRIES, {
      hasText: API_TEST_PLUGIN_NAME,
    });
    await expect(pluginNavItem).toBeVisible();
    await pluginNavItem.click();

    await expect(page).toHaveURL(/\/plugins\/api-test-plugin\/index/);
    await expect(page.locator(PLUGIN_IFRAME)).toBeVisible();
    await expect(
      page
        .frameLocator(PLUGIN_IFRAME)
        .getByRole('heading', { name: API_TEST_PLUGIN_NAME }),
    ).toBeVisible();
  });

  test('restores the sidebar entry when the plugin is re-enabled', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    const pluginNavItem = page.locator(PLUGIN_NAV_ENTRIES, {
      hasText: API_TEST_PLUGIN_NAME,
    });

    await setApiTestPluginEnabled(page, true);
    await expect(pluginNavItem).toBeVisible();
    await setApiTestPluginEnabled(page, false);
    await expect(pluginNavItem).toHaveCount(0);
    await setApiTestPluginEnabled(page, true);
    await expect(pluginNavItem).toBeVisible();
  });
});
