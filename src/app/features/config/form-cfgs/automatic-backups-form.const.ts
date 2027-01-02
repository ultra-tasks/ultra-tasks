import {
  ConfigFormSection,
  ConfigSectionAction,
  LocalBackupConfig,
} from '../global-config.model';
import { T } from '../../../t.const';
import { IS_ELECTRON } from '../../../app.constants';
import {
  DEFAULT_MAX_BACKUP_FILES,
  MIN_BACKUP_FILES,
} from '../../../../../electron/shared-with-frontend/backup-file-cleanup.util';

export const getAutomaticBackUpFormCfg = (
  backupPath?: string,
  actions?: ConfigSectionAction[],
  // Pre-formatted, already-translated "Last backup: <date>" line. Passed in
  // (rather than a raw timestamp) because the 'tpl' field streams its text
  // verbatim and has no interpolation; non-key strings pass through translate
  // unchanged, matching how the Electron backupPath link is rendered (#7901).
  lastBackupInfo?: string,
): ConfigFormSection<LocalBackupConfig> => ({
  title: T.GCF.AUTO_BACKUPS.TITLE,
  key: 'localBackup',
  help: T.GCF.AUTO_BACKUPS.HELP,
  actions,
  items: [
    ...(lastBackupInfo
      ? [
          {
            type: 'tpl',
            className: `tpl`,
            templateOptions: {
              tag: 'p',
              text: lastBackupInfo,
            },
          },
        ]
      : []),
    ...(backupPath
      ? [
          {
            type: 'tpl',
            className: `tpl`,
            templateOptions: {
              tag: 'p',
              text: T.GCF.AUTO_BACKUPS.LOCATION_INFO,
            },
          },
          {
            type: 'tpl',
            className: `tpl`,
            templateOptions: {
              tag: 'p',
              // The Tauri app opens no file links. It has a button for the folder.
              text: IS_ELECTRON
                ? `<a href="file://${backupPath}" target="_blank">${backupPath}</a>`
                : backupPath,
            },
          },
        ]
      : []),
    {
      key: 'isEnabled',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.AUTO_BACKUPS.LABEL_IS_ENABLED,
      },
    },
    ...(backupPath
      ? [
          {
            key: 'maxBackupFiles' as const,
            type: 'input',
            hideExpression: (m: LocalBackupConfig) => !m.isEnabled,
            templateOptions: {
              type: 'number',
              label: T.GCF.AUTO_BACKUPS.MAX_BACKUP_FILES,
              description: T.GCF.AUTO_BACKUPS.MAX_BACKUP_FILES_DESCRIPTION,
              min: MIN_BACKUP_FILES,
              max: DEFAULT_MAX_BACKUP_FILES,
              required: true,
            },
          },
        ]
      : []),
  ],
});
