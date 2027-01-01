const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require('ts-node/register/transpile-only');

const { canShowTrayIcon } = require(path.resolve(__dirname, 'tray-host.ts'));

const GNOME = { XDG_CURRENT_DESKTOP: 'GNOME' };
const answer =
  (output, isError = false) =>
  async () => ({ output, isError });
const mustNotAsk = async () => assert.fail('asked the session bus');

test('only asks on GNOME and Wayland', async () => {
  assert.equal(await canShowTrayIcon('win32', {}, mustNotAsk), true);
  assert.equal(await canShowTrayIcon('darwin', {}, mustNotAsk), true);
  const xfce = { XDG_CURRENT_DESKTOP: 'XFCE', XDG_SESSION_TYPE: 'x11' };
  assert.equal(await canShowTrayIcon('linux', xfce, mustNotAsk), true);
});

test('follows the tray host on Linux', async () => {
  const sway = { XDG_CURRENT_DESKTOP: 'sway', XDG_SESSION_TYPE: 'wayland' };
  for (const env of [GNOME, sway]) {
    assert.equal(await canShowTrayIcon('linux', env, answer('(<true>,)\n')), true);
    assert.equal(await canShowTrayIcon('linux', env, answer('(<false>,)\n')), false);
    const missing = 'Error: GDBus.Error:org.freedesktop.DBus.Error.ServiceUnknown: …';
    assert.equal(await canShowTrayIcon('linux', env, answer(missing, true)), false);
  }
});

test('assumes a tray when the question gets no answer', async () => {
  const denied = 'Error: GDBus.Error:org.freedesktop.DBus.Error.AccessDenied: …';
  assert.equal(await canShowTrayIcon('linux', GNOME, answer(denied, true)), true);
  assert.equal(await canShowTrayIcon('linux', GNOME, answer('', true)), true);
});
