import { inject, Injectable } from '@angular/core';
import { filter, firstValueFrom } from 'rxjs';
import { IS_ELECTRON, IS_TAURI, IS_TAURI_ACCOUNT_SYNC } from '../../app.constants';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { DEFAULT_GLOBAL_CONFIG } from '../../features/config/default-global-config.const';
import { BackupService } from '../../op-log/backup/backup.service';
import { AppDataComplete, CROSS_MODEL_VERSION } from '../../op-log/model/model-config';
import { OperationWriteFlushService } from '../../op-log/sync/operation-write-flush.service';
import {
  decryptBackupFile,
  encryptBackupFile,
  ENCRYPTED_BACKUP_FORMAT,
} from './encrypted-backup.util';

export { ProfileMigrationDestinationNotEmptyError } from '../../op-log/backup/backup.service';

const FORMAT = 'ultra-tasks-electron-profile';
const VERSION = 1;

export interface ProfileMigrationPreview {
  readonly activeTasks: number;
  readonly archivedTasks: number;
}

const prepareOfflineData = (data: AppDataComplete): AppDataComplete => {
  return {
    ...data,
    // Do not carry provider settings, authentication material or the assistant
    // capture private key from this slice into a new installation.
    globalConfig: { ...data.globalConfig, sync: DEFAULT_GLOBAL_CONFIG.sync },
    issueProvider: {
      ...data.issueProvider,
      entities: Object.fromEntries(
        Object.entries(data.issueProvider.entities).map(([id, provider]) => [
          id,
          provider && {
            ...provider,
            isEnabled: false,
            isAutoPoll: false,
            isAutoAddToBacklog: false,
          },
        ]),
      ),
    },
    pluginMetadata: data.pluginMetadata?.map((plugin) => ({
      ...plugin,
      isEnabled: false,
    })),
  };
};

const isMigrationPayload = (
  value: unknown,
  format: typeof FORMAT | typeof ENCRYPTED_BACKUP_FORMAT,
): value is { data: AppDataComplete } => {
  return (
    !!value &&
    typeof value === 'object' &&
    'crossModelVersion' in value &&
    value.crossModelVersion === CROSS_MODEL_VERSION &&
    'data' in value &&
    !!value.data &&
    typeof value.data === 'object' &&
    (format === FORMAT
      ? 'format' in value &&
        value.format === FORMAT &&
        'version' in value &&
        value.version === VERSION
      : 'timestamp' in value && typeof value.timestamp === 'number')
  );
};

@Injectable({ providedIn: 'root' })
export class ElectronProfileMigrationService {
  private readonly _backups = inject(BackupService);
  private readonly _dataInit = inject(DataInitStateService);
  private readonly _writes = inject(OperationWriteFlushService);
  private readonly _prepared = new WeakMap<ProfileMigrationPreview, AppDataComplete>();

  async exportFile(passphrase: string): Promise<string> {
    if (!IS_ELECTRON || passphrase.length < 12) {
      throw new Error('Profile export requires Electron and a migration passphrase');
    }
    await firstValueFrom(this._dataInit.isAllDataLoadedInitially$.pipe(filter(Boolean)));
    const backup = await this._writes.flushThenRunExclusive(() =>
      this._backups.loadCompleteBackup(true),
    );
    const payload = {
      format: FORMAT,
      version: VERSION,
      crossModelVersion: backup.crossModelVersion,
      data: prepareOfflineData(backup.data),
    };
    return encryptBackupFile(JSON.stringify(payload), passphrase, FORMAT);
  }

  async previewFile(
    contents: string,
    passphrase: string,
  ): Promise<ProfileMigrationPreview> {
    if (!IS_TAURI || IS_TAURI_ACCOUNT_SYNC) {
      throw new Error('Profile import requires the local Tauri build');
    }
    const envelope: unknown = JSON.parse(contents);
    const format =
      envelope &&
      typeof envelope === 'object' &&
      'format' in envelope &&
      envelope.format === ENCRYPTED_BACKUP_FORMAT
        ? ENCRYPTED_BACKUP_FORMAT
        : FORMAT;
    const payload: unknown = JSON.parse(
      await decryptBackupFile(envelope, passphrase, format),
    );
    const { validateFull } = await import('../../op-log/validation/validation-fn');
    if (!isMigrationPayload(payload, format) || !validateFull(payload.data).isValid) {
      throw new Error('Invalid migration data');
    }
    const data = prepareOfflineData(payload.data);
    const preview = {
      activeTasks: data.task.ids.length,
      archivedTasks: data.archiveYoung.task.ids.length + data.archiveOld.task.ids.length,
    };
    this._prepared.set(preview, data);
    return preview;
  }

  async importPreview(preview: ProfileMigrationPreview): Promise<void> {
    const data = this._prepared.get(preview);
    if (!data) {
      throw new Error('Open and verify a migration file before importing it');
    }
    await firstValueFrom(this._dataInit.isAllDataLoadedInitially$.pipe(filter(Boolean)));
    await this._backups.importProfileMigration(data);
    this._prepared.delete(preview);
  }
}
