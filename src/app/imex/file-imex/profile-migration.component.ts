import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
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
  imports: [MatButton, MatIcon, TranslatePipe],
  template: `
    <div
      class="action-list"
      [attr.aria-busy]="busy()"
    >
      <button
        class="action-row action-row--accent"
        type="button"
        aria-labelledby="profile-migration-action"
        aria-describedby="profile-migration-help"
        [disabled]="busy()"
        (click)="isElectron ? exportFile() : chooseFile()"
      >
        <span class="icon-tile"
          ><mat-icon aria-hidden="true">{{
            isElectron ? 'download' : 'upload_file'
          }}</mat-icon></span
        >
        <span class="action-row__text">
          <span
            class="action-row__title"
            id="profile-migration-action"
            >{{
              (isElectron ? migrationText.EXPORT : migrationText.IMPORT) | translate
            }}</span
          >
          <span
            class="action-row__help"
            id="profile-migration-help"
            >{{
              (isElectron ? migrationText.EXPORT_HELP : migrationText.IMPORT_HELP)
                | translate
            }}</span
          >
        </span>
      </button>
    </div>
    @if (!isElectron) {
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
    }
    @if (preview(); as filePreview) {
      <section
        id="electron-profile-migration-preview"
        class="callout"
        aria-labelledby="profile-migration-preview-title"
      >
        <mat-icon aria-hidden="true">move_item</mat-icon>
        <div class="text">
          <h4 id="profile-migration-preview-title">
            {{ migrationText.PREVIEW | translate }}
          </h4>
          <dl>
            <dt>{{ migrationText.ACTIVE_TASKS | translate }}</dt>
            <dd>{{ filePreview.activeTasks }}</dd>
            <dt>{{ migrationText.ARCHIVED_TASKS | translate }}</dt>
            <dd>{{ filePreview.archivedTasks }}</dd>
          </dl>
          <div class="actions">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="busy()"
              (click)="applyMigration(filePreview)"
            >
              {{ migrationText.APPLY | translate }}
            </button>
            <button
              mat-stroked-button
              type="button"
              [disabled]="busy()"
              (click)="preview.set(null)"
            >
              {{ cancelLabel | translate }}
            </button>
          </div>
        </div>
      </section>
    }
    @if (busy()) {
      <p role="status">{{ migrationText.WORKING | translate }}</p>
    }
    @if (status(); as message) {
      <div
        class="callout callout--success"
        role="status"
      >
        <mat-icon aria-hidden="true">check_circle</mat-icon>
        <p>{{ message | translate }}</p>
      </div>
      @if (!isElectron) {
        <p class="quiet">{{ migrationText.ROLLBACK | translate }}</p>
      }
    }
    @if (error(); as message) {
      <div
        class="callout callout--danger"
        role="alert"
      >
        <mat-icon aria-hidden="true">error_outline</mat-icon>
        <p>{{ message | translate }}</p>
      </div>
    }
    <p class="quiet">{{ migrationText.CREDENTIALS | translate }}</p>
  `,
  styles: `
    :host,
    .text {
      display: flex;
      flex-direction: column;
      gap: var(--s2);
    }

    .text {
      flex: 1;
    }

    h4,
    p,
    dl,
    dd {
      margin: 0;
    }

    h4 {
      font: var(--type-body-strong);
    }

    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--s-half) var(--s2);
    }

    dt,
    .quiet {
      color: var(--text-color-muted);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s);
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

  private readonly _fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  private readonly _migration = inject(ElectronProfileMigrationService);
  private readonly _dialog = inject(MatDialog);

  protected chooseFile(): void {
    this._fileInput()?.nativeElement.click();
  }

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
