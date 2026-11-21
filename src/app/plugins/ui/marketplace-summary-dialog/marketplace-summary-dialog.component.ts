import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { useDialogSize } from '../../../ui/dialog-size.util';
import { MarketplaceCatalogService } from '../../marketplace-catalog.service';
import {
  MarketplaceInstallation,
  MarketplaceInstallationsService,
} from '../../marketplace-installations.service';
import { MarketplaceSummaryTask } from '../../marketplace-summary';

@Component({
  selector: 'marketplace-summary-dialog',
  imports: [
    MatButton,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
    TranslatePipe,
  ],
  templateUrl: './marketplace-summary-dialog.component.html',
  styleUrl: './marketplace-summary-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarketplaceSummaryDialogComponent implements OnInit {
  private readonly _tasks: readonly MarketplaceSummaryTask[] = inject(MAT_DIALOG_DATA);
  private readonly _reports = inject(MarketplaceInstallationsService);
  private readonly _catalog = inject(MarketplaceCatalogService);
  private readonly _translate = inject(TranslateService);
  private readonly _size = useDialogSize('m');
  private readonly _result = signal<{ id: string; digest: string; text: string } | null>(
    null,
  );
  readonly T = T;
  readonly L = T.PLUGINS.SUBMISSIONS;
  readonly reports = this._reports.runnable;
  readonly message = signal<string | null>(null);
  readonly copyStatus = signal<string | null>(null);
  readonly result = computed(() => {
    const result = this._result();
    return result &&
      this.reports().some(
        ({ entry }) => entry.id === result.id && entry.sha256 === result.digest,
      )
      ? result
      : null;
  });

  ngOnInit(): void {
    void this._catalog.refresh();
  }

  run(report: MarketplaceInstallation): void {
    this.message.set(null);
    this.copyStatus.set(null);
    this._result.set(null);
    try {
      const text = this._reports.render(report.entry.id, this._tasks, {
        title: this._translate.instant(this.L.SUMMARY_TASK),
        estimate: this._translate.instant(this.L.SUMMARY_ESTIMATE),
        tracked: this._translate.instant(this.L.SUMMARY_TRACKED),
        total: this._translate.instant(this.L.SUMMARY_TOTAL),
      });
      this._result.set({ id: report.entry.id, digest: report.entry.sha256, text });
    } catch {
      this.message.set(this.L.REPORT_UNAVAILABLE);
    }
  }

  async copy(): Promise<void> {
    const result = this.result();
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      if (this.result() === result) this.copyStatus.set(this.L.SUMMARY_COPIED);
    } catch {
      if (this.result() === result) this.copyStatus.set(this.L.SUMMARY_COPY_FAILED);
    }
  }
}
