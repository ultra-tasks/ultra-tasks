import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { getBackupTimestamp } from '../../../../electron/shared-with-frontend/get-backup-timestamp';
import { IS_ELECTRON } from '../../app.constants';
import { T } from '../../t.const';
import { download } from '../../util/download';
import { BackupPassphraseDialogComponent } from './backup-passphrase-dialog.component';
import {
  ElectronProfileMigrationService,
  ProfileMigrationDestinationNotEmptyError,
  type ProfileMigrationPreview,
} from './electron-profile-migration.service';

@Component({
  selector: 'profile-migration',
  imports: [MatButton, TranslatePipe],
  template: `
    <p>
      {{
        (isElectron ? migrationText.EXPORT_HELP : migrationText.IMPORT_HELP) | translate
      }}
    </p>
    <p>{{ migrationText.CREDENTIALS | translate }}</p>
    <div [attr.aria-busy]="busy()">
      @if (isElectron) {
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy()"
          (click)="exportFile()"
        >
          {{ migrationText.EXPORT | translate }}
        </button>
      } @else {
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy()"
          (click)="fileInput.click()"
        >
          {{ migrationText.IMPORT | translate }}
        </button>
        <input
          #fileInput
          hidden
          id="electron-profile-migration-input"
          type="file"
          accept=".utprofile,.json"
          [attr.aria-label]="migrationText.IMPORT | translate"
          [disabled]="busy()"
          (change)="previewFile(fileInput)"
        />
        @if (preview(); as filePreview) {
          <section
            id="electron-profile-migration-preview"
            aria-labelledby="profile-migration-preview-title"
          >
            <h4 id="profile-migration-preview-title">
              {{ migrationText.PREVIEW | translate }}
            </h4>
            <dl>
              <dt>{{ migrationText.ACTIVE_TASKS | translate }}</dt>
              <dd>{{ filePreview.activeTasks }}</dd>
              <dt>{{ migrationText.ARCHIVED_TASKS | translate }}</dt>
              <dd>{{ filePreview.archivedTasks }}</dd>
            </dl>
            <button
              mat-flat-button
              type="button"
              [disabled]="busy()"
              (click)="applyMigration(filePreview)"
            >
              {{ migrationText.APPLY | translate }}
            </button>
            <button
              mat-button
              type="button"
              [disabled]="busy()"
              (click)="preview.set(null)"
            >
              {{ cancelLabel | translate }}
            </button>
          </section>
        }
      }
    </div>
    @if (busy()) {
      <p role="status">{{ migrationText.WORKING | translate }}</p>
    }
    @if (status(); as message) {
      <p
        class="callout callout--success"
        role="status"
      >
        {{ message | translate }}
      </p>
      @if (!isElectron) {
        <p>{{ migrationText.ROLLBACK | translate }}</p>
      }
    }
    @if (error(); as message) {
      <p
        class="callout callout--danger"
        role="alert"
      >
        {{ message | translate }}
      </p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileMigrationComponent {
  protected readonly migrationText = T.FILE_IMEX.PROFILE_MIGRATION;
  protected readonly cancelLabel = T.G.CANCEL;
  protected readonly isElectron = IS_ELECTRON;
  protected readonly busy = signal(false);
  protected readonly preview = signal<ProfileMigrationPreview | null>(null);
  protected readonly status = signal('');
  protected readonly error = signal('');

  private readonly _migration = inject(ElectronProfileMigrationService);
  private readonly _dialog = inject(MatDialog);

  protected async exportFile(): Promise<void> {
    await this._run(this.migrationText.SAVE_FAILED, async () => {
      const passphrase = await this._passphrase(true);
      if (!passphrase) return;

      const data = await this._migration.exportFile(passphrase);
      const filename = `ultra-tasks-migration_${getBackupTimestamp()}.utprofile`;
      const result = await download(filename, data);
      if (!result.wasCanceled && (!result.isSnap || result.path)) {
        this.status.set(this.migrationText.EXPORT_STARTED);
      }
    });
  }

  protected async previewFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;

    this.preview.set(null);
    await this._run(this.migrationText.OPEN_FAILED, async () => {
      const passphrase = await this._passphrase(false);
      if (!passphrase) return;

      this.preview.set(await this._migration.previewFile(await file.text(), passphrase));
    });
  }

  protected async applyMigration(preview: ProfileMigrationPreview): Promise<void> {
    if (this.busy()) return;
    this.preview.set(null);
    await this._run(this.migrationText.IMPORT_FAILED, async () => {
      await this._migration.importPreview(preview);
      this.status.set(this.migrationText.IMPORT_SUCCESS);
    });
  }

  private _passphrase(creating: boolean): Promise<string | undefined> {
    return firstValueFrom(
      this._dialog
        .open<
          BackupPassphraseDialogComponent,
          boolean,
          string
        >(BackupPassphraseDialogComponent, { data: creating })
        .afterClosed(),
    );
  }

  private async _run(genericError: string, action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(
        error instanceof ProfileMigrationDestinationNotEmptyError
          ? this.migrationText.DESTINATION_NOT_EMPTY
          : genericError,
      );
    } finally {
      this.busy.set(false);
    }
  }
}
