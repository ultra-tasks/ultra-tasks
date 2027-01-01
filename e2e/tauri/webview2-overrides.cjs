const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const POLICY_ROOT = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2';

const reg = (...args) => execFileAsync('reg.exe', args, { windowsHide: true });

let elevated;
function isElevated() {
  elevated ??= execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    ],
    { windowsHide: true, timeout: 30_000 },
  ).then(({ stdout }) => stdout.trim() === 'True');
  return elevated;
}

/**
 * Opens a WebView2 debugging port for one launch of the packaged app.
 *
 * WebView2 150 and later ignore the WEBVIEW2_* variables when the host runs as an
 * administrator, as it does on GitHub's Windows runners. Only machine policies
 * apply there, so an elevated run also sets them for this executable and removes
 * them in `restore`. https://github.com/MicrosoftEdge/WebView2Feedback/issues/5640
 *
 * Account mode picks its own profile and refuses WEBVIEW2_USER_DATA_FOLDER, so
 * callers leave `userDataFolder` out there.
 */
async function overrideWebView2(executable, { port, userDataFolder }) {
  const browserArguments = `--remote-debugging-port=${port}`;
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: browserArguments };
  delete env.WEBVIEW2_USER_DATA_FOLDER;
  if (userDataFolder) env.WEBVIEW2_USER_DATA_FOLDER = userDataFolder;
  if (!(await isElevated())) return { env, restore: async () => {} };

  const name = path.basename(executable);
  const written = [];
  const restore = async () => {
    for (const key of written.splice(0)) await reg('delete', key, '/v', name, '/f');
  };
  const policies = { AdditionalBrowserArguments: browserArguments };
  if (userDataFolder) policies.UserDataFolder = userDataFolder;
  try {
    for (const [policy, value] of Object.entries(policies)) {
      const key = `${POLICY_ROOT}\\${policy}`;
      await reg('add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f');
      written.push(key);
    }
  } catch (error) {
    await restore();
    throw error;
  }
  return { env, restore };
}

module.exports = { overrideWebView2 };
