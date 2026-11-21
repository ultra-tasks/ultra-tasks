import { test, expect } from '../../fixtures/test.fixture';
import type { Page } from '@playwright/test';
import * as path from 'path';

// Plugin-related selectors
const FILE_INPUT = 'input[type="file"][accept=".zip"]';
const PLUGIN_CARD = 'plugin-management .installed-plugin';

// Test plugin details (cards are matched by name: the id sits in the collapsed details)
const TEST_PLUGIN_NAME = 'Test Upload Plugin';

// Uploading asks for confirmation (risk warning) before the plugin is installed.
const confirmInstall = async (page: Page): Promise<void> => {
  const confirmDialog = page.locator('dialog-confirm');
  await confirmDialog.locator('button[e2e="confirmBtn"]').click();
  await expect(confirmDialog).toBeHidden();
};

test.describe.serial('Plugin Upload', () => {
  test.beforeEach(async ({ workViewPage }) => {
    await workViewPage.waitForTaskList();
  });

  test('upload and manage plugin lifecycle', async ({ page }) => {
    // Give the plugin pipeline more breathing room on slower machines/CI
    test.setTimeout(process.env.CI ? 90000 : 60000);
    await page.goto('/#/plugins');
    const marketplace = page.getByRole('dialog', { name: 'Marketplace', exact: true });
    await expect(
      marketplace.getByRole('button', { name: 'Install from a ZIP file' }),
    ).toBeVisible();

    // Upload plugin ZIP file
    const testPluginPath = path.resolve(__dirname, '../../../src/assets/test-plugin.zip');

    await page.locator(FILE_INPUT).setInputFiles(testPluginPath);
    await confirmInstall(page);

    // Wait for uploaded plugin to appear in list
    await page.waitForFunction(
      (pluginId) => {
        const cards = Array.from(
          document.querySelectorAll('plugin-management .installed-plugin'),
        );
        return cards.some((card) => card.textContent?.includes(pluginId));
      },
      TEST_PLUGIN_NAME,
      { timeout: 15000 },
    );

    // Verify uploaded plugin appears in list (there are multiple cards, so check first)
    await expect(page.locator(PLUGIN_CARD).first()).toBeVisible();

    const pluginExists = await page.evaluate((pluginName: string) => {
      const cards = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      return cards.some((card) => card.textContent?.includes(pluginName));
    }, TEST_PLUGIN_NAME);

    expect(pluginExists).toBeTruthy();

    // Verify uploaded plugin is disabled by default
    const initialStatus = await page.evaluate((pluginId: string) => {
      const cards = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
      if (targetCard) {
        const toggleButton = targetCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        return toggleButton?.getAttribute('aria-checked') === 'true';
      }
      return null;
    }, TEST_PLUGIN_NAME);

    expect(initialStatus).toBe(false);

    // Enable uploaded plugin
    const enableResult = await page.evaluate((pluginName: string) => {
      const items = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const pluginCard = items.find((item) => item.textContent?.includes(pluginName));
      if (pluginCard) {
        const toggle = pluginCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        if (toggle) {
          toggle.click();
          return true;
        }
      }
      return false;
    }, TEST_PLUGIN_NAME);

    expect(enableResult).toBeTruthy();

    // Wait for toggle state to change to enabled
    await page.waitForFunction(
      (pluginId) => {
        const cards = Array.from(
          document.querySelectorAll('plugin-management .installed-plugin'),
        );
        const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
        if (targetCard) {
          const toggleButton = targetCard.querySelector(
            'mat-slide-toggle button[role="switch"]',
          ) as HTMLButtonElement;
          return toggleButton?.getAttribute('aria-checked') === 'true';
        }
        return false;
      },
      TEST_PLUGIN_NAME,
      { timeout: 10000 },
    );

    // Verify plugin is now enabled
    const enabledStatus = await page.evaluate((pluginId: string) => {
      const cards = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
      if (targetCard) {
        const toggleButton = targetCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        return toggleButton?.getAttribute('aria-checked') === 'true';
      }
      return null;
    }, TEST_PLUGIN_NAME);

    expect(enabledStatus).toBe(true);

    // Disable uploaded plugin
    const disableResult = await page.evaluate((pluginId: string) => {
      const items = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const pluginCard = items.find((item) => item.textContent?.includes(pluginId));
      if (pluginCard) {
        const toggle = pluginCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        if (toggle) {
          toggle.click();
          return true;
        }
      }
      return false;
    }, TEST_PLUGIN_NAME);

    expect(disableResult).toBeTruthy();

    // Wait for toggle state to change to disabled
    await page.waitForFunction(
      (pluginId) => {
        const cards = Array.from(
          document.querySelectorAll('plugin-management .installed-plugin'),
        );
        const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
        if (targetCard) {
          const toggleButton = targetCard.querySelector(
            'mat-slide-toggle button[role="switch"]',
          ) as HTMLButtonElement;
          return toggleButton?.getAttribute('aria-checked') === 'false';
        }
        return false;
      },
      TEST_PLUGIN_NAME,
      { timeout: 10000 },
    );

    // Verify plugin is now disabled
    const disabledStatus = await page.evaluate((pluginId: string) => {
      const cards = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
      if (targetCard) {
        const toggleButton = targetCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        return toggleButton?.getAttribute('aria-checked') === 'true';
      }
      return null;
    }, TEST_PLUGIN_NAME);

    expect(disabledStatus).toBe(false);

    // Re-enable uploaded plugin
    const reEnableResult = await page.evaluate((pluginId: string) => {
      const items = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const pluginCard = items.find((item) => item.textContent?.includes(pluginId));
      if (pluginCard) {
        const toggle = pluginCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        if (toggle) {
          toggle.click();
          return true;
        }
      }
      return false;
    }, TEST_PLUGIN_NAME);

    expect(reEnableResult).toBeTruthy();

    // Wait for toggle state to change to enabled again
    await page.waitForFunction(
      (pluginId) => {
        const cards = Array.from(
          document.querySelectorAll('plugin-management .installed-plugin'),
        );
        const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
        if (targetCard) {
          const toggleButton = targetCard.querySelector(
            'mat-slide-toggle button[role="switch"]',
          ) as HTMLButtonElement;
          return toggleButton?.getAttribute('aria-checked') === 'true';
        }
        return false;
      },
      TEST_PLUGIN_NAME,
      { timeout: 10000 },
    );

    // Verify plugin is enabled again
    const reEnabledStatus = await page.evaluate((pluginId: string) => {
      const cards = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const targetCard = cards.find((card) => card.textContent?.includes(pluginId));
      if (targetCard) {
        const toggleButton = targetCard.querySelector(
          'mat-slide-toggle button[role="switch"]',
        ) as HTMLButtonElement;
        return toggleButton?.getAttribute('aria-checked') === 'true';
      }
      return null;
    }, TEST_PLUGIN_NAME);

    expect(reEnabledStatus).toBe(true);

    // Remove uploaded plugin
    await page.evaluate((pluginId: string) => {
      const items = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const pluginCard = items.find((item) => item.textContent?.includes(pluginId));
      if (pluginCard) {
        const removeBtn = pluginCard.querySelector('button[color="warn"]') as HTMLElement;
        if (removeBtn) {
          removeBtn.click();
          return true;
        }
      }
      return false;
    }, TEST_PLUGIN_NAME);

    // Confirm in the app's confirmation dialog
    const confirmDialog = page.locator('dialog-confirm');
    await confirmDialog.waitFor({ state: 'visible', timeout: 5000 });
    await confirmDialog.locator('button[e2e="confirmBtn"]').click();
    await confirmDialog.waitFor({ state: 'hidden', timeout: 5000 });

    // Wait for plugin to be removed from the list
    await page.waitForFunction(
      (pluginId) => {
        const items = Array.from(
          document.querySelectorAll('plugin-management .installed-plugin'),
        );
        return !items.some((item) => item.textContent?.includes(pluginId));
      },
      TEST_PLUGIN_NAME,
      { timeout: 15000 },
    );

    // Verify plugin is removed
    const removalResult = await page.evaluate((pluginId: string) => {
      const items = Array.from(
        document.querySelectorAll('plugin-management .installed-plugin'),
      );
      const foundPlugin = items.some((item) => item.textContent?.includes(pluginId));
      return {
        removed: !foundPlugin,
        totalCards: items.length,
        cardTexts: items.map((item) => item.textContent?.trim().substring(0, 50)),
      };
    }, TEST_PLUGIN_NAME);

    // console.log('Removal verification:', removalResult);
    expect(removalResult.removed).toBeTruthy();
  });

  test('remove all uploaded plugins asks before removing them', async ({ page }) => {
    test.setTimeout(process.env.CI ? 90000 : 60000);
    await page.goto('/#/plugins');
    await expect(
      page.getByRole('dialog', { name: 'Marketplace', exact: true }),
    ).toBeVisible();

    await page
      .locator(FILE_INPUT)
      .setInputFiles(path.resolve(__dirname, '../../../src/assets/test-plugin.zip'));
    await confirmInstall(page);
    const uploadedCard = page.locator('plugin-management .installed-plugin', {
      hasText: TEST_PLUGIN_NAME,
    });
    await expect(uploadedCard).toBeVisible({ timeout: 15000 });

    const clearCacheBtn = page.locator('plugin-management button', {
      hasText: 'Remove all uploaded plugins',
    });
    const confirmDialog = page.locator('dialog-confirm');

    await page.locator('.install-card summary').click();

    // Cancel keeps the uploaded plugin
    await clearCacheBtn.click();
    await expect(confirmDialog).toContainText('Remove uploaded plugins (1)?');
    await confirmDialog.locator('button', { hasText: 'Cancel' }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(uploadedCard).toBeVisible();

    // Confirm removes it
    await clearCacheBtn.click();
    await confirmDialog.locator('button[e2e="confirmBtn"]').click();
    await expect(confirmDialog).toBeHidden();
    await expect(uploadedCard).toHaveCount(0, { timeout: 15000 });
  });
});
