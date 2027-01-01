import { expect, Page } from '@playwright/test';

/**
 * Navigate without reloading, preserving sync-test barriers installed in the page.
 * The sidebar row exists only once something is connected, so a fresh profile
 * cannot use it; the workspace is opened by its route, which works either way.
 */
export const openIntegrations = async (page: Page): Promise<void> => {
  // A sync-button tooltip can otherwise cover the next page's Connect button.
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    window.location.hash = '#/integrations';
  });
  await expect(page.locator('integrations-page')).toBeVisible();
};

export const openIntegrationSetup = async (page: Page): Promise<void> => {
  await openIntegrations(page);
  await page
    .locator('integrations-page')
    .getByRole('button', { name: 'Connect account', exact: true })
    .click();
};

/**
 * Keep the source's configured destination and explicitly opt into supported writes,
 * unless `isKeepDirections` leaves each field's default direction.
 */
export const finishIntegrationSetup = async (
  page: Page,
  { isKeepDirections = false } = {},
): Promise<void> => {
  const setup = page.locator('integration-setup');
  await setup.getByRole('button', { name: 'Continue', exact: true }).click();
  await setup.locator('input[name="project-mode"]').nth(1).check();
  await setup.getByRole('button', { name: 'Continue', exact: true }).click();
  // The review step renders asynchronously; all() alone can return an empty list.
  await setup.locator('integration-fields select').first().waitFor();
  for (const select of await setup.locator('integration-fields select').all()) {
    if (
      !isKeepDirections &&
      (await select.inputValue()) !== 'off' &&
      (await select.locator('option[value="both"]').count())
    )
      await select.selectOption('both');
  }
  await setup.getByRole('button', { name: 'Save connection', exact: true }).click();
  await expect(setup).toBeHidden();
};

/** Adds items of the just connected source as tasks; `query` finds them there. */
export const addFromSource = async (
  page: Page,
  query: string,
  titles: string[],
): Promise<void> => {
  const source = page.locator('.source-browser');
  await source.locator('input').first().fill(query);
  await source.getByRole('button', { name: 'Search source', exact: true }).click();
  for (const title of titles) {
    await source
      .locator('.integration-task')
      .filter({ hasText: title })
      .locator('input')
      .check();
  }
  await source.getByRole('button', { name: /Add selected items/ }).click();
};

export const leaveIntegrations = async (page: Page): Promise<void> => {
  await page
    .locator('magic-side-nav')
    .getByRole('menuitem', { name: 'Today', exact: false })
    .first()
    .click();
};
