import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { first } from 'rxjs/operators';
import { ShareService } from '../../core/share/share.service';
import { SnackService } from '../../core/snack/snack.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { IS_TAURI, IS_TAURI_LOCAL_PROFILE } from '../../app.constants';
import { T } from '../../t.const';
import { AccountSyncStatusService } from './account-sync-status.service';
import type { AccountSyncStatus } from './account-sync-status.model';
import { NativeSyncService } from './native-sync.service';

/** The page that holds the full account state: sign in, unlock, data choice, security. */
export const ACCOUNT_PAGE_ROUTE = '/native-sync';

/**
 * What the sync surfaces (header, Account window, provider dialog, search commands, banner) do
 * when the user acts on the one shared status. It routes to the engine that is active right now,
 * so a native account and a legacy provider never sync in parallel from a button.
 *
 * It only starts user-initiated work. Background syncing stays with the engines.
 */
@Injectable({ providedIn: 'root' })
export class AccountSyncActionsService {
  private readonly _status = inject(AccountSyncStatusService);
  private readonly _native = inject(NativeSyncService);
  private readonly _legacy = inject(SyncWrapperService);
  private readonly _router = inject(Router);
  private readonly _dialogs = inject(MatDialog);
  private readonly _snack = inject(SnackService);
  private readonly _share = inject(ShareService);

  /**
   * A manual sync on the active engine; with nothing configured it opens the setup dialog. An
   * account that cannot sync until something else happens (unlock, sign in, finish connecting)
   * is asked for that instead, so "Sync now" never silently does nothing.
   */
  async syncNow(): Promise<void> {
    const status = this._status.status();
    switch (status.engine) {
      case 'account': {
        const needsSomethingElse =
          !!status.action && status.action !== 'sync' && status.action !== 'retry';
        return needsSomethingElse ? this.run(status) : this._syncAccount();
      }
      case 'provider':
        await this._legacy.sync(true);
        return;
      default:
        return this.openSetup();
    }
  }

  /**
   * For callers with no screen of their own (a keyboard shortcut, a plugin): syncs the engine that
   * is active right now and never opens a dialog or a page. An account that needs something first
   * (unlock, sign in, a data choice) or a provider that is not ready is left alone; the header and
   * the banner already say so.
   */
  async syncQuietly(isUserTriggered = true): Promise<void> {
    const status = this._status.status();
    if (status.engine === 'account') {
      if (!status.action || status.action === 'sync' || status.action === 'retry') {
        await this._native.syncNow(!isUserTriggered);
      }
    } else if (status.engine === 'provider') {
      if (await firstValueFrom(this._legacy.isEnabledAndReady$.pipe(first()))) {
        await this._legacy.sync(isUserTriggered);
      }
    }
  }

  /**
   * Runs the primary action of a status (what its button says). A status with no action, such as
   * one that is already working, opens the account page where the full state lives.
   */
  async run(status: AccountSyncStatus = this._status.status()): Promise<void> {
    if (status.engine !== 'account') {
      // A legacy provider reconnects in its own dialog; anything else is a manual sync.
      return status.action === 'setup' ? this.openSetup() : this.syncNow();
    }
    switch (status.action) {
      case 'sync':
      case 'retry':
        return this.syncNow();
      case 'choose-data':
        return this._native.resumeDataConnection();
      case 'unlock':
      case 'sign-in':
      case 'open-account':
      default:
        return this.openAccount();
    }
  }

  /**
   * Opens the account page. The Account window is a dialog that survives a router navigation
   * (it handles Back itself), so it is closed first or it would stay on top of the destination.
   */
  async openAccount(): Promise<void> {
    this._dialogs.closeAll();
    await this._router.navigateByUrl(ACCOUNT_PAGE_ROUTE);
  }

  /** Signs this device out of the account. Tasks stay here; the encrypted copy stays there. */
  async signOut(): Promise<void> {
    try {
      await this._native.disconnect();
    } catch (error) {
      this._snack.open({
        type: 'ERROR',
        msg: error instanceof Error ? error.message : T.NATIVE_SYNC.ERROR_SYNC,
      });
    }
  }

  /** The provider dialog: sign in to the account, or switch this device to another provider. */
  async openSetup(): Promise<void> {
    // Tauri has no other providers. Its local profile signs in by opening the account one.
    if (IS_TAURI_LOCAL_PROFILE) {
      await this._router.navigateByUrl('/account');
      return;
    }
    if (IS_TAURI) return this.openAccount();
    const { DialogSyncCfgComponent } =
      await import('../../imex/sync/dialog-sync-cfg/dialog-sync-cfg.component');
    this._dialogs.open(DialogSyncCfgComponent);
  }

  /** Copies the support ID. The ID is not a secret; it identifies the account to support. */
  async copyAccountId(id: string): Promise<boolean> {
    const result = await this._share.copyToClipboard(id);
    if (!result.success) {
      this._snack.open({ type: 'ERROR', msg: T.ACCOUNT_STATUS.COPY_FAILED });
    }
    return result.success;
  }

  /**
   * A user-started sync gets one short answer. Background cycles never reach here, so they never
   * toast; a persistent recovery action that is waiting keeps the snack slot to itself.
   */
  private async _syncAccount(): Promise<void> {
    const before = this._native.verifiedPass();
    await this._native.syncNow();
    if (this._snack.hasPendingPersistentAction()) {
      return;
    }
    const after = this._status.status();
    if (after.id === 'up-to-date' || after.id === 'up-to-date-empty') {
      if (this._native.verifiedPass() > before) {
        this._snack.open({ type: 'SUCCESS', msg: after.labelKey });
      }
    } else if (after.id === 'error') {
      this._snack.open({ type: 'ERROR', msg: after.reason || after.labelKey });
    } else if (
      after.id === 'queued' ||
      after.id === 'unverified' ||
      after.id === 'offline' ||
      after.id === 'quota-blocked' ||
      after.id === 'timed-out'
    ) {
      this._snack.open({ type: 'WARNING', msg: after.labelKey });
    }
  }
}
