import { expect, test } from '../../fixtures/test.fixture';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

// Dialogs and sheets are rendered next to <app-root>, where the switch for Angular
// animations used to sit, so their contents kept moving.
test('nothing moves inside the task sheet when motion is off', async ({
  page,
  workViewPage,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await workViewPage.addTask('Sheet task');
  await expect(page.locator('add-task-bar.global')).toHaveCount(0);
  // Typing the task left the app in keyboard/mouse mode, where a tap on the title
  // edits it. A first touch elsewhere puts it back in touch mode.
  await page.touchscreen.tap(200, 600);
  await expect(page.locator('task task-title')).toHaveCSS('pointer-events', 'none');
  await page.locator('task .title-and-tags-wrapper').tap({ position: { x: 150, y: 10 } });
  const sheet = page.locator('bottom-panel-container');
  await expect(sheet).toBeVisible();

  await page.evaluate(() => {
    const win = window as unknown as { __animated: string[] };
    win.__animated = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args): Animation {
      win.__animated.push(this.tagName);
      return animate.apply(this, args);
    };
  });
  await sheet.getByText('Subtasks').click();
  await sheet.locator('.add-btn-wrapper button').first().click();
  await expect(sheet.locator('add-subtask-input')).toBeVisible();

  expect(
    await page.evaluate(() => (window as unknown as { __animated: string[] }).__animated),
  ).toEqual([]);
});
