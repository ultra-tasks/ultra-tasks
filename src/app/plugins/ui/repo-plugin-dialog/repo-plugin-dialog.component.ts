import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { useDialogSize } from '../../../ui/dialog-size.util';
import { PluginInstance, PluginManifest } from '../../plugin-api.model';
import {
  RepoPluginError,
  RepoPluginPreview,
  RepoPluginService,
} from '../../repo-plugin.service';
import { PluginSecurityService } from '../../plugin-security';

export type RepoPluginDialogData =
  | { kind: 'link'; openZipPicker: () => void }
  | {
      kind: 'update';
      current: PluginManifest;
      enabled: boolean;
      candidate: RepoPluginPreview;
    };

const ERROR_KEYS: Record<RepoPluginError['reason'], string> = {
  invalidUrl: T.PLUGINS.REPO.ERRORS.INVALID_URL,
  unavailable: T.PLUGINS.REPO.ERRORS.UNAVAILABLE,
  missingRelease: T.PLUGINS.REPO.ERRORS.MISSING_RELEASE,
  missingArchive: T.PLUGINS.REPO.ERRORS.MISSING_ARCHIVE,
  tooLarge: T.PLUGINS.REPO.ERRORS.TOO_LARGE,
  verification: T.PLUGINS.REPO.ERRORS.VERIFICATION,
  download: T.PLUGINS.REPO.ERRORS.DOWNLOAD,
  invalidPackage: T.PLUGINS.REPO.ERRORS.INVALID_PACKAGE,
  incompatible: T.PLUGINS.REPO.ERRORS.INCOMPATIBLE,
  nativeAccess: T.PLUGINS.REPO.ERRORS.NATIVE_ACCESS,
  alreadyInstalled: T.PLUGINS.REPO.ERRORS.ALREADY_INSTALLED,
  changedRelease: T.PLUGINS.REPO.ERRORS.CHANGED_RELEASE,
  changedSource: T.PLUGINS.REPO.ERRORS.CHANGED_SOURCE,
  stale: T.PLUGINS.REPO.ERRORS.STALE,
  activation: T.PLUGINS.REPO.ERRORS.ACTIVATION,
};

export const repoPluginErrorKey = (error: unknown): string =>
  error instanceof RepoPluginError
    ? ERROR_KEYS[error.reason]
    : T.PLUGINS.REPO.ERRORS.GENERIC;

@Component({
  selector: 'repo-plugin-dialog',
  templateUrl: './repo-plugin-dialog.component.html',
  styleUrl: './repo-plugin-dialog.component.scss',
  imports: [
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RepoPluginDialogComponent {
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _injector = inject(Injector);
  private readonly _dialogRef = inject(
    MatDialogRef<RepoPluginDialogComponent, PluginInstance>,
  );
  private readonly _plugins = inject(RepoPluginService);
  private readonly _pluginSecurity = inject(PluginSecurityService);
  private readonly _data: RepoPluginDialogData = inject(MAT_DIALOG_DATA);
  private readonly _size = useDialogSize('m');
  private readonly _title = viewChild<ElementRef<HTMLHeadingElement>>('dialogTitle');
  private readonly _urlInput = viewChild<ElementRef<HTMLInputElement>>('repoUrl');

  readonly T = T;
  readonly labels = T.PLUGINS.REPO;
  readonly formId = this._dialogRef.id + '-repo-url';
  readonly current = this._data.kind === 'update' ? this._data.current : undefined;
  readonly installHelp =
    this._data.kind === 'link'
      ? this.labels.INSTALL_HELP
      : this._data.enabled
        ? this.labels.UPDATE_HELP_ENABLED
        : this.labels.UPDATE_HELP_DISABLED;
  readonly url = signal('');
  readonly preview = signal(this._data.kind === 'update' ? this._data.candidate : null);
  readonly isFinding = signal(false);
  readonly isApplying = signal(false);
  readonly error = signal<string | null>(null);
  readonly needsFreshPreview = signal(false);

  readonly access = computed(() => {
    const manifest = this.preview()?.manifest;
    if (!manifest) return { checked: [], other: [], newHosts: [] };

    const previous = new Set(this.current?.permissions);
    const checked = this._pluginSecurity
      .getDeclaredApiAccess(manifest)
      .filter((entry) => !this.current || entry.permission !== 'http');
    const checkedPermissions = new Set(checked.map((entry) => entry.permission));
    const other = (manifest.permissions ?? []).filter(
      (permission) =>
        !checkedPermissions.has(permission) &&
        (!this.current || permission !== 'http' || !manifest.allowedHosts?.length),
    );
    const currentHosts = new Set(
      previous.has('http')
        ? this.current?.allowedHosts?.map((host) => host.toLowerCase())
        : undefined,
    );
    const newHosts =
      this.current && manifest.permissions?.includes('http')
        ? (manifest.allowedHosts ?? []).filter(
            (host) => !currentHosts.has(host.toLowerCase()),
          )
        : [];
    return {
      checked: checked.filter((entry) => !previous.has(entry.permission)),
      other: other.filter((permission) => !previous.has(permission)),
      newHosts,
    };
  });

  async findRelease(event: Event): Promise<void> {
    event.preventDefault();
    if (this.isFinding() || this.preview() || this.current) return;

    const controller = new AbortController();
    const detach = this._destroyRef.onDestroy(() => controller.abort());
    this.error.set(null);
    this.isFinding.set(true);
    try {
      const preview = await this._plugins.preview(this.url(), controller.signal);
      if (!controller.signal.aborted) {
        this.preview.set(preview);
        afterNextRender(() => this._title()?.nativeElement.focus(), {
          injector: this._injector,
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) this.error.set(repoPluginErrorKey(error));
    } finally {
      if (!this._destroyRef.destroyed) {
        detach();
        this.isFinding.set(false);
      }
    }
  }

  editUrl(): void {
    this.preview.set(null);
    this.error.set(null);
    this.needsFreshPreview.set(false);
    afterNextRender(() => this._urlInput()?.nativeElement.focus(), {
      injector: this._injector,
    });
  }

  cancel(): void {
    if (!this.isApplying()) this._dialogRef.close();
  }

  openZipPicker(): void {
    if (this._data.kind !== 'link' || this.isApplying()) return;
    this._dialogRef.close();
    // The file picker must open within this click, before the dialog's close animation.
    this._data.openZipPicker();
  }

  async approve(): Promise<void> {
    const preview = this.preview();
    if (!preview || this.isApplying() || this.needsFreshPreview()) return;

    this.error.set(null);
    this.isApplying.set(true);
    this._dialogRef.disableClose = true;
    try {
      const plugin = this.current
        ? await this._plugins.applyUpdate(preview)
        : await this._plugins.install(preview);
      if (!this._destroyRef.destroyed) this._dialogRef.close(plugin);
    } catch (error) {
      if (!this._destroyRef.destroyed) {
        this.error.set(repoPluginErrorKey(error));
        this.needsFreshPreview.set(
          error instanceof RepoPluginError && error.reason === 'stale',
        );
      }
    } finally {
      if (!this._destroyRef.destroyed) {
        this._dialogRef.disableClose = false;
        this.isApplying.set(false);
      }
    }
  }
}
