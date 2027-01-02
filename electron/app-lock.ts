import { ChildProcess, execFile } from 'child_process';
import { ipcMain, systemPreferences } from 'electron';
import { join } from 'path';
import { IPC } from './shared-with-frontend/ipc-events.const';
import { AppLockResult, AppLockSupport } from './shared-with-frontend/app-lock.model';
import { getWin } from './main-window';

const PROBE_TIMEOUT = 20_000;
const MAX_REASON_LENGTH = 200;

// Windows Hello has no Electron API, so the PowerShell that ships with Windows asks
// for it. The script is fixed; window and message arrive as environment variables.
const WINDOWS_HELLO_TYPES = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$verifier = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$availability = [Windows.Security.Credentials.UI.UserConsentVerifierAvailability, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$verification = [Windows.Security.Credentials.UI.UserConsentVerificationResult, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
} | Select-Object -First 1
function Wait-Result($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.Wait()
  $task.Result.ToString()
}
`;

export const WINDOWS_HELLO_PROBE = `${WINDOWS_HELLO_TYPES}
Write-Output ('result:' + (Wait-Result $verifier::CheckAvailabilityAsync() $availability))
`;

// The plain RequestVerificationAsync belongs to no window and opens behind the app.
export const WINDOWS_HELLO_VERIFY = `${WINDOWS_HELLO_TYPES}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("39E050C3-4E74-441A-8DC0-B81104DF949C"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
public interface IUserConsentVerifierInterop {
  [return: MarshalAs(UnmanagedType.IInspectable)]
  object RequestVerificationForWindowAsync(IntPtr window, [MarshalAs(UnmanagedType.HString)] string message, [In] ref Guid operation);
}

public static class UltraTasksHello {
  public static object Request(object factory, long window, string message) {
    Guid operation = new Guid("FD596FFD-2318-558F-9DBE-D21DF43764A5");
    return ((IUserConsentVerifierInterop)factory).RequestVerificationForWindowAsync(new IntPtr(window), message, ref operation);
  }
}
'@
$factory = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeMarshal]::GetActivationFactory($verifier)
$operation = [UltraTasksHello]::Request($factory, [long]$env:ULTRA_TASKS_LOCK_WINDOW, $env:ULTRA_TASKS_LOCK_REASON)
Write-Output ('result:' + (Wait-Result $operation $verification))
`;

// Reads whether Touch ID or the Mac's password can confirm the person, without asking.
export const MAC_OWNER_CHECK = `ObjC.import('LocalAuthentication');
$.LAContext.alloc.init.canEvaluatePolicyError(2, null) ? 'yes' : 'no'`;

const NO_WINDOWS_HELLO = ['DeviceNotPresent', 'NotConfiguredForUser', 'DisabledByPolicy'];

export const parseWindowsHelloOutput = (stdout: string): string | null =>
  /^result:(\w+)\s*$/m.exec(stdout)?.[1] ?? null;

export const toWindowsHelloResult = (output: string | null): AppLockResult => {
  if (output === null) return 'error';
  if (output === 'Verified') return 'verified';
  return NO_WINDOWS_HELLO.includes(output) ? 'unavailable' : 'canceled';
};

const run = (
  file: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; timeout?: number },
  onStart?: (child: ChildProcess) => void,
): Promise<string | null> =>
  new Promise((resolve) => {
    const child = execFile(file, args, { ...options, windowsHide: true }, (err, stdout) =>
      resolve(err ? null : stdout),
    );
    onStart?.(child);
  });

export const runPowerShell = async (
  script: string,
  options: { env?: NodeJS.ProcessEnv; timeout?: number } = {},
  onStart?: (child: ChildProcess) => void,
): Promise<string | null> => {
  const stdout = await run(
    join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ),
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64'),
    ],
    options,
    onStart,
  );
  return stdout === null ? null : parseWindowsHelloOutput(stdout);
};

const getSupport = async (): Promise<AppLockSupport | null> => {
  if (process.platform === 'darwin') {
    return { method: 'touchId', isReady: systemPreferences.canPromptTouchID() };
  }
  if (process.platform === 'win32') {
    const availability = await runPowerShell(WINDOWS_HELLO_PROBE, {
      timeout: PROBE_TIMEOUT,
    });
    return {
      method: 'windowsHello',
      isReady: availability === 'Available' || availability === 'DeviceBusy',
    };
  }
  return null;
};

const verifyOnMac = async (reason: string): Promise<AppLockResult> => {
  try {
    await systemPreferences.promptTouchID(reason);
    return 'verified';
  } catch {
    // Electron only passes on a translated message, so ask macOS what it meant.
    const answer = await run(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', MAC_OWNER_CHECK],
      { timeout: PROBE_TIMEOUT },
    );
    return answer?.trim() === 'no' ? 'unavailable' : 'canceled';
  }
};

let windowsPrompt: ChildProcess | null = null;

const verifyOnWindows = async (reason: string): Promise<AppLockResult> => {
  // Without a person in front of it this answers at once; it must never hang the lock.
  const availability = await runPowerShell(WINDOWS_HELLO_PROBE, {
    timeout: PROBE_TIMEOUT,
  });
  if (availability === null) return 'error';
  if (NO_WINDOWS_HELLO.includes(availability)) return 'unavailable';

  // A prompt that got lost makes way for the new one.
  windowsPrompt?.kill();
  const handle = getWin().getNativeWindowHandle();
  let own: ChildProcess | null = null;
  const output = await runPowerShell(
    WINDOWS_HELLO_VERIFY,
    {
      env: {
        ...process.env,
        ULTRA_TASKS_LOCK_WINDOW: String(handle.readBigInt64LE()),
        ULTRA_TASKS_LOCK_REASON: reason,
      },
    },
    (child) => (windowsPrompt = own = child),
  );
  if (windowsPrompt !== own) return 'canceled';
  windowsPrompt = null;
  return toWindowsHelloResult(output);
};

const verify = async (rawReason: unknown): Promise<AppLockResult> => {
  const reason = typeof rawReason === 'string' && rawReason.slice(0, MAX_REASON_LENGTH);
  if (!reason) return 'error';
  if (process.platform === 'darwin') return verifyOnMac(reason);
  if (process.platform === 'win32') return verifyOnWindows(reason);
  return 'unavailable';
};

export const initAppLock = (): void => {
  ipcMain.handle(IPC.APP_LOCK_GET_SUPPORT, () => getSupport());
  ipcMain.handle(IPC.APP_LOCK_VERIFY, (_ev, reason: unknown) => verify(reason));
  // The page can't tell: its visibility never changes without background throttling.
  ipcMain.handle(IPC.APP_LOCK_IS_WINDOW_HIDDEN, () => {
    const win = getWin();
    return !win.isVisible() || win.isMinimized();
  });
};
