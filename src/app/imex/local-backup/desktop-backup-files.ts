import type { ElectronAPI } from '../../../../electron/electronAPI';
import { selectBackupFilesToDelete } from '../../../../electron/shared-with-frontend/backup-file-cleanup.util';
import { getBackupTimestamp } from '../../../../electron/shared-with-frontend/get-backup-timestamp';
import { IS_TAURI } from '../../app.constants';
import { Log } from '../../core/log';
import { tauriDesktop } from '../../core/platform/tauri-desktop';
import type { LocalBackupMeta } from './local-backup.model';

/** What both desktop apps offer for their automatic backup files. */
export type DesktopBackupFiles = Pick<
  ElectronAPI,
  | 'getBackupPath'
  | 'checkBackupAvailable'
  | 'listBackups'
  | 'loadBackupData'
  | 'clearBackups'
  | 'backupAppData'
>;

/** Electron applies these rules in its main process; the Tauri host only handles the files. */
export const tauriBackupFiles: DesktopBackupFiles = {
  getBackupPath: () => tauriDesktop.backupFolder(),

  checkBackupAvailable: async () => (await tauriBackupFiles.listBackups())[0] ?? false,

  listBackups: async (): Promise<LocalBackupMeta[]> => {
    const [folder, files] = await Promise.all([
      tauriDesktop.backupFolder(),
      tauriDesktop.listBackups(),
    ]);
    // The host opens a backup by its name only.
    return files.map(({ name, created }) => ({ folder, path: name, name, created }));
  },

  loadBackupData: (name) => tauriDesktop.loadBackup(name),

  clearBackups: async () =>
    tauriDesktop.removeBackups(
      (await tauriDesktop.listBackups()).map(({ name }) => name),
    ),

  backupAppData: async ({ data, maxBackupFiles }) => {
    await tauriDesktop.saveBackup(`${getBackupTimestamp()}.json`, data);
    try {
      const files = (await tauriDesktop.listBackups()).map(({ name, created }) => ({
        fileName: name,
        mtime: created,
      }));
      const old = selectBackupFilesToDelete(files, maxBackupFiles);
      if (old.length) await tauriDesktop.removeBackups(old.map((file) => file.fileName));
    } catch {
      // The backup itself is saved. The next one tries the clean-up again.
      Log.err('Tauri: Could not remove old backups');
    }
  },
};

export const desktopBackupFiles = (): DesktopBackupFiles =>
  IS_TAURI ? tauriBackupFiles : window.ea;
