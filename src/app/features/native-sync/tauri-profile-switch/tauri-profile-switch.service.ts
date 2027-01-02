import { inject, Injectable, Injector } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';
import { Log } from '../../../core/log';
import { tauriDesktop } from '../../../core/platform/tauri-desktop';
import { SnackService } from '../../../core/snack/snack.service';
import { BackupService } from '../../../op-log/backup/backup.service';
import type { AppDataComplete } from '../../../op-log/model/model-config';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { T } from '../../../t.const';
import {
  DialogConfirmComponent,
  type DialogConfirmData,
} from '../../../ui/dialog-confirm/dialog-confirm.component';
import { DEFAULT_GLOBAL_CONFIG } from '../../config/default-global-config.const';
import { AccountDataSummaryService } from '../account-data-summary.service';
import { NativeSessionRestoreService } from '../native-session-restore.service';
import { NativeSyncService } from '../native-sync.service';

/**
 * Tauri keeps tasks without an account and the account's tasks in two profiles. This moves
 * between them, and can take a copy of the local tasks along to the account profile. The local
 * profile is never changed, so there is always a way back to it.
 */
@Injectable({ providedIn: 'root' })
export class TauriProfileSwitchService {
  private readonly _backups = inject(BackupService);
  private readonly _writes = inject(OperationWriteFlushService);
  private readonly _dataSummary = inject(AccountDataSummaryService);
  private readonly _native = inject(NativeSyncService);
  private readonly _sessionRestore = inject(NativeSessionRestoreService);
  private readonly _dialogs = inject(MatDialog);
  private readonly _snack = inject(SnackService);
  private readonly _injector = inject(Injector);

  async openAccountProfile(isBringTasks: boolean): Promise<void> {
    const handover = isBringTasks ? await this._exportTasks() : undefined;
    await this._writes.flushPendingWrites();
    await tauriDesktop.switchProfile('account', handover);
  }

  async openLocalProfile(): Promise<void> {
    await this._writes.flushPendingWrites();
    await tauriDesktop.switchProfile('local');
  }

  /** In the account profile: takes in what the local profile handed over, if anything. */
  async receiveHandover(): Promise<void> {
    try {
      const handover = await tauriDesktop.loadAccountHandover();
      if (!handover) return;
      await firstValueFrom(
        toObservable(this._sessionRestore.restoreSettled, {
          injector: this._injector,
        }).pipe(filter(Boolean)),
      );
      await this._import(handover);
    } catch {
      // No details: they could hold task content.
      Log.err('Tauri: Could not take in the tasks of the local profile');
      this._snack.open({ type: 'ERROR', msg: T.TAURI_PROFILE.IMPORT_FAILED });
    }
    await tauriDesktop
      .clearAccountHandover()
      .catch(() => Log.err('Tauri: Could not remove the handed over tasks'));
  }

  private async _exportTasks(): Promise<string> {
    const { data } = await this._writes.flushThenRunExclusive(() =>
      this._backups.loadCompleteBackup(true),
    );
    return JSON.stringify({
      ...data,
      globalConfig: { ...data.globalConfig, sync: DEFAULT_GLOBAL_CONFIG.sync },
    });
  }

  private async _import(handover: string): Promise<void> {
    if (this._native.configured()) {
      // Replacing the tasks here would replace them in the account as well.
      this._snack.open({ type: 'WARNING', msg: T.TAURI_PROFILE.ALREADY_SIGNED_IN });
      return;
    }
    const data = JSON.parse(handover) as AppDataComplete;
    const existing = await this._dataSummary.local();
    if (existing.hasUserData && !(await this._confirmReplace())) return;
    // Validates the data and saves a recovery copy of what it replaces.
    await this._backups.importCompleteBackup(data, true, true, true);
    this._snack.open({ type: 'SUCCESS', msg: T.TAURI_PROFILE.IMPORTED });
  }

  private async _confirmReplace(): Promise<boolean> {
    const dialog = this._dialogs.open<DialogConfirmComponent, DialogConfirmData, boolean>(
      DialogConfirmComponent,
      {
        data: {
          title: T.TAURI_PROFILE.REPLACE_TITLE,
          message: T.TAURI_PROFILE.REPLACE_MSG,
          okTxt: T.TAURI_PROFILE.REPLACE_OK,
          cancelTxt: T.TAURI_PROFILE.REPLACE_CANCEL,
        },
      },
    );
    return (await firstValueFrom(dialog.afterClosed(), { defaultValue: false })) === true;
  }
}
