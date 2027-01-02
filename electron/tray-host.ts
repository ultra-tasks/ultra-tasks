import { execFile } from 'child_process';
import { isGnomeDesktopEnv, isWaylandEnv } from './common.const';

const WATCHER = 'org.kde.StatusNotifierWatcher';
const HOST_QUERY = [
  'call',
  '--session',
  '--timeout=1',
  `--dest=${WATCHER}`,
  '--object-path=/StatusNotifierWatcher',
  '--method=org.freedesktop.DBus.Properties.Get',
  WATCHER,
  'IsStatusNotifierHostRegistered',
];

type Query = (args: string[]) => Promise<{ isError: boolean; output: string }>;

const queryWithGdbus: Query = (args) =>
  new Promise((resolve) => {
    execFile('gdbus', args, { timeout: 2000 }, (error, stdout, stderr) =>
      resolve({ isError: !!error, output: error ? stderr : stdout }),
    );
  });

/**
 * Whether the desktop can show our tray icon. Electron creates a `Tray` either
 * way, but GNOME shows none without an extension, and a window hidden there
 * leaves the app running with no sign of it and no Quit.
 *
 * Asked on each use, because the extension can start after the app at login. Only
 * a definite "no" counts: without an answer (gdbus missing, blocked by a sandbox)
 * the icon is assumed to show. Other X11 desktops can also show icons the older
 * XEmbed way, which this can't see, so they aren't asked.
 */
export const canShowTrayIcon = async (
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  query: Query = queryWithGdbus,
): Promise<boolean> => {
  if (!isGnomeDesktopEnv(platform, env) && !isWaylandEnv(platform, env)) {
    return true;
  }
  const { isError, output } = await query(HOST_QUERY);
  return isError
    ? !/ServiceUnknown|NameHasNoOwner/.test(output)
    : !output.includes('<false>');
};
