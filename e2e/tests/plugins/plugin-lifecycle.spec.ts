import { test, expect } from '../../fixtures/test.fixture';
import { cssSelectors } from '../../constants/selectors';
import {
  API_TEST_PLUGIN_NAME,
  setApiTestPluginEnabled,
} from '../../helpers/plugin-test.helpers';

test('removes the sidebar entry when a plugin is disabled', async ({
  page,
  workViewPage,
}) => {
  await workViewPage.waitForTaskList();
  await setApiTestPluginEnabled(page, true);
  const pluginNavItem = page.locator(`${cssSelectors.SIDENAV} nav-item button`, {
    hasText: API_TEST_PLUGIN_NAME,
  });
  await expect(pluginNavItem).toBeVisible();

  await setApiTestPluginEnabled(page, false);
  await page.reload();
  await workViewPage.waitForTaskList();
  await expect(pluginNavItem).toHaveCount(0);
});
