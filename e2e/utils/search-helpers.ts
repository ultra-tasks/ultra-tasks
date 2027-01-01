import { expect, type Locator, type Page } from '@playwright/test';

/** Opens the search dialog with its shortcut and waits until typing goes into it. */
export const openSearch = async (page: Page): Promise<Locator> => {
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true });
  // One still closing from an earlier pick has to be gone first.
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Control+F');
  const input = page.locator('search-page .search-field input');
  await expect(input).toBeFocused();
  return input;
};

export const searchFor = async (page: Page, term: string): Promise<Locator> => {
  const input = await openSearch(page);
  await input.fill(term);
  return input;
};

export const searchResult = (page: Page, text: string): Locator =>
  page.locator('search-page .search-result').filter({ hasText: text });
