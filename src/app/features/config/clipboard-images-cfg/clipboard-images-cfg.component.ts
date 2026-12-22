import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  inject,
  Input,
  OnInit,
  output,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import {
  ClipboardImagesConfig,
  ConfigFormSection,
  GlobalConfigFormSectionKey,
} from '../global-config.model';
import { ProjectCfgFormKey } from '../../project/project.model';
import { IS_ELECTRON } from '../../../app.constants';
import { DialogClipboardImagesManagerComponent } from './dialog-clipboard-images-manager/dialog-clipboard-images-manager.component';
import { getDefaultClipboardImagesPath } from '../../../util/get-default-clipboard-images-path';
import { Log } from '../../../core/log';

@Component({
  selector: 'clipboard-images-cfg',
  templateUrl: './clipboard-images-cfg.component.html',
  styleUrls: ['./clipboard-images-cfg.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIcon, TranslatePipe],
})
export class ClipboardImagesCfgComponent implements OnInit {
  private readonly _matDialog = inject(MatDialog);
  private readonly _cd = inject(ChangeDetectorRef);

  private _cfg?: ClipboardImagesConfig;

  @Input()
  get cfg(): ClipboardImagesConfig | undefined {
    return this._cfg;
  }
  set cfg(value: ClipboardImagesConfig | undefined) {
    this._cfg = value;
    this.imagePath = value?.imagePath ?? null;
    this._cd.markForCheck();
  }
  @Input() section?: ConfigFormSection<ClipboardImagesConfig>;

  readonly save = output<{
    sectionKey: GlobalConfigFormSectionKey | ProjectCfgFormKey;
    config: ClipboardImagesConfig;
  }>();

  readonly T = T;
  readonly IS_ELECTRON = IS_ELECTRON;
  imagePath: string | null = null;
  defaultImagePath: string = '';

  async ngOnInit(): Promise<void> {
    this.imagePath = this.cfg?.imagePath ?? null;

    if (IS_ELECTRON) {
      await this.loadDefaultPath();
    }
  }

  private async loadDefaultPath(): Promise<void> {
    try {
      this.defaultImagePath = await getDefaultClipboardImagesPath();
      this._cd.markForCheck();
    } catch (error) {
      Log.err('Error loading default clipboard image path:', error);
    }
  }

  openImageManager(): void {
    this._matDialog.open(DialogClipboardImagesManagerComponent);
  }
}
