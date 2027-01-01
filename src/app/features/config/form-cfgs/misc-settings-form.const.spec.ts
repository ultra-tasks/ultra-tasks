import { MISC_SETTINGS_FORM_CFG } from './misc-settings-form.const';

describe('MISC_SETTINGS_FORM_CFG', () => {
  it('lists each setting once and leaves the tray setting out of the web app', () => {
    const keys = (MISC_SETTINGS_FORM_CFG.items ?? [])
      .map((item) => item.key)
      .filter((key) => key !== undefined);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain('isMinimizeToTray');
  });
});
