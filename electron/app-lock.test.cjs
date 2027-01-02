const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

require('ts-node/register/transpile-only');

const IS_WINDOWS = process.platform === 'win32';
const handlers = new Map();
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') {
    return {
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      systemPreferences: {},
    };
  }
  if (request === './main-window') {
    return {
      getWin: () => ({
        isVisible: () => win.isVisible,
        isMinimized: () => win.isMinimized,
      }),
    };
  }
  return originalLoad.call(this, request, ...rest);
};
const win = { isVisible: true, isMinimized: false };
const lock = require(path.resolve(__dirname, 'app-lock.ts'));
Module._load = originalLoad;
lock.initAppLock();

test('reads the one answer line of the Windows Hello script', () => {
  assert.equal(lock.parseWindowsHelloOutput('result:Verified\r\n'), 'Verified');
  assert.equal(lock.parseWindowsHelloOutput('noise\r\nresult:Canceled\r\n'), 'Canceled');
  assert.equal(lock.parseWindowsHelloOutput('Verified'), null);
  assert.equal(lock.parseWindowsHelloOutput(''), null);
});

test('only a confirmed person counts as verified', () => {
  assert.equal(lock.toWindowsHelloResult('Verified'), 'verified');
  for (const answer of ['Canceled', 'RetriesExhausted', 'DeviceBusy', 'Anything']) {
    assert.equal(lock.toWindowsHelloResult(answer), 'canceled');
  }
  for (const answer of ['DeviceNotPresent', 'NotConfiguredForUser', 'DisabledByPolicy']) {
    assert.equal(lock.toWindowsHelloResult(answer), 'unavailable');
  }
  assert.equal(lock.toWindowsHelloResult(null), 'error');
});

test('a minimized window and one in the tray are hidden', () => {
  const isHidden = handlers.get('APP_LOCK_IS_WINDOW_HIDDEN');
  assert.equal(isHidden(), false);
  win.isMinimized = true;
  assert.equal(isHidden(), true);
  win.isMinimized = false;
  win.isVisible = false;
  assert.equal(isHidden(), true);
});

test('a request without a reason is refused', async () => {
  const verify = handlers.get('APP_LOCK_VERIFY');
  assert.equal(await verify({}, ''), 'error');
  assert.equal(await verify({}, { evil: true }), 'error');
});

// The scripts use Windows' own types, so only Windows can tell whether they run.
test('Windows Hello reports its availability', { skip: !IS_WINDOWS }, async () => {
  const answer = await lock.runPowerShell(lock.WINDOWS_HELLO_PROBE);
  assert.ok(answer, 'the script gave no answer');
  console.log(`Windows Hello availability: ${answer}`);
});

test('Windows Hello answers a request for a window', { skip: !IS_WINDOWS }, async (t) => {
  const availability = await lock.runPowerShell(lock.WINDOWS_HELLO_PROBE);
  if (availability === 'Available') {
    // A real prompt would wait for a person.
    t.skip('Windows Hello is set up here');
    return;
  }
  const answer = await lock.runPowerShell(lock.WINDOWS_HELLO_VERIFY, {
    env: {
      ...process.env,
      ULTRA_TASKS_LOCK_WINDOW: '0',
      ULTRA_TASKS_LOCK_REASON: 'Unlock "Ultra Tasks"',
    },
    timeout: 60_000,
  });
  console.log(`Windows Hello answer: ${answer}`);
  assert.ok(answer, 'the script gave no answer');
});

test(
  'macOS says whether it can confirm the owner, without a prompt',
  { skip: process.platform !== 'darwin' },
  () => {
    const answer = require('node:child_process')
      .execFileSync('/usr/bin/osascript', [
        '-l',
        'JavaScript',
        '-e',
        lock.MAC_OWNER_CHECK,
      ])
      .toString()
      .trim();
    console.log(`macOS can confirm the owner: ${answer}`);
    assert.match(answer, /^(yes|no)$/);
  },
);
