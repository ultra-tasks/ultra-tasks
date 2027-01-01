import { expect, test } from '../../fixtures/test.fixture';
import {
  callPluginApi,
  setApiTestPluginEnabled,
} from '../../helpers/plugin-test.helpers';
import { getStoreCounterByTitle } from '../../utils/audit-concurrency-helpers';
import { flushPendingWrites } from '../../utils/waits';

/**
 * A counter that a plugin created was only in memory: the create was no
 * persistent action, so a restart forgot the counter and all later counts.
 */
test('a counter created by a plugin is still there after a restart', async ({
  page,
  workViewPage,
}) => {
  test.setTimeout(120000);
  await workViewPage.waitForTaskList();
  await setApiTestPluginEnabled(page, true);

  await callPluginApi(page, 'incrementCounter', 'daily-commits');
  await callPluginApi(page, 'incrementCounter', 'daily-commits', 2);
  await flushPendingWrites(page);

  await page.goto('/#/tag/TODAY/tasks');
  await page.reload();
  await workViewPage.waitForTaskList();

  const counter = await getStoreCounterByTitle({ page }, 'daily-commits');
  expect(Object.values(counter?.countOnDay ?? {})).toEqual([3]);
});
