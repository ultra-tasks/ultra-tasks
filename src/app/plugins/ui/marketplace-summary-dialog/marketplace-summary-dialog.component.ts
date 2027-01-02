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
import { SlicePipe } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { DateAdapter } from '@angular/material/core';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatOption, MatSelect } from '@angular/material/select';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DateService } from '../../../core/date/date.service';
import { Log } from '../../../core/log';
import { T } from '../../../t.const';
import { useDialogSize } from '../../../ui/dialog-size.util';
import { download } from '../../../util/download';
import { MarketplaceCatalogService } from '../../marketplace-catalog.service';
import { MarketplaceInstallationsService } from '../../marketplace-installations.service';
import {
  canExportReportAsCsv,
  MarketplaceReportLabels,
  MarketplaceReportResult,
  MarketplaceReportTask,
  REPORT_PERIODS,
  ReportFormat,
  ReportPeriod,
} from '../../marketplace-report';
import {
  MarketplaceReportDataService,
  MarketplaceReportScope,
} from '../../marketplace-report-data.service';

export interface MarketplaceSummaryDialogData {
  readonly scope: MarketplaceReportScope;
  /** The report to open with; the first enabled one by default. */
  readonly reportId?: string;
}

const L = T.PLUGINS.REPORTS;
/** Enough to read on screen; copying and saving always take every row. */
const MAX_PREVIEW_ROWS = 200;
const PERIOD_KEYS: Readonly<Record<ReportPeriod, string>> = {
  today: L.TODAY,
  yesterday: L.YESTERDAY,
  lastWorkday: L.LAST_WORKDAY,
  thisWeek: L.THIS_WEEK,
  lastWeek: L.LAST_WEEK,
  thisMonth: L.THIS_MONTH,
  lastMonth: L.LAST_MONTH,
  all: L.ALL_TIME,
};

@Component({
  selector: 'marketplace-summary-dialog',
  imports: [
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
    MatFormField,
    MatIcon,
    MatLabel,
    MatOption,
    MatSelect,
    SlicePipe,
    TranslatePipe,
  ],
  templateUrl: './marketplace-summary-dialog.component.html',
  styleUrl: './marketplace-summary-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarketplaceSummaryDialogComponent implements OnInit {
  private readonly _data = inject<MarketplaceSummaryDialogData>(MAT_DIALOG_DATA);
  private readonly _reports = inject(MarketplaceInstallationsService);
  private readonly _reportData = inject(MarketplaceReportDataService);
  private readonly _catalog = inject(MarketplaceCatalogService);
  private readonly _dateService = inject(DateService);
  private readonly _dateAdapter = inject<DateAdapter<unknown>>(DateAdapter);
  private readonly _translate = inject(TranslateService);
  private readonly _size = useDialogSize('l');
  private readonly _tasks = signal<readonly MarketplaceReportTask[] | null>(null);
  private readonly _selectedId = signal(this._data.reportId);
  private readonly _chosenPeriod = signal<ReportPeriod | null>(null);
  private readonly _chosenFormat = signal<ReportFormat | null>(null);

  readonly T = T;
  readonly L = L;
  readonly PERIODS = REPORT_PERIODS;
  readonly PERIOD_KEYS = PERIOD_KEYS;
  readonly MAX_PREVIEW_ROWS = MAX_PREVIEW_ROWS;
  readonly reports = this._reports.runnable;
  readonly loadFailed = signal(false);
  readonly status = signal<string | null>(null);
  readonly report = computed(
    () =>
      this.reports().find(({ entry }) => entry.id === this._selectedId()) ??
      this.reports().at(0) ??
      null,
  );
  readonly canExportCsv = computed(() => {
    const report = this.report();
    return !!report && canExportReportAsCsv(report.definition);
  });
  readonly period = computed<ReportPeriod>(
    () =>
      this._chosenPeriod() ??
      // Picking tasks already says which ones to report on.
      ('taskIds' in this._data.scope
        ? 'all'
        : (this.report()?.definition.period ?? 'all')),
  );
  readonly format = computed<ReportFormat>(
    () => this._chosenFormat() ?? this.report()?.definition.format ?? 'markdown',
  );
  readonly result = computed<MarketplaceReportResult | null>(() => {
    const report = this.report();
    const tasks = this._tasks();
    if (!report || !tasks) return null;
    return this._reports.render(report.entry.id, tasks, {
      period: this.period(),
      format: this.format(),
      today: this._dateService.todayStr(),
      firstDayOfWeek: this._dateAdapter.getFirstDayOfWeek(),
      labels: this._labels,
    });
  });

  private readonly _labels = this._createLabels();

  async ngOnInit(): Promise<void> {
    void this._catalog.refresh();
    try {
      this._tasks.set(await this._reportData.getTasks(this._data.scope));
    } catch (error) {
      Log.err('Could not load tasks for a report', error);
      this.loadFailed.set(true);
    }
  }

  selectReport(id: string): void {
    this.status.set(null);
    this._chosenPeriod.set(null);
    this._chosenFormat.set(null);
    this._selectedId.set(id);
  }

  setPeriod(period: ReportPeriod): void {
    this.status.set(null);
    this._chosenPeriod.set(period);
  }

  setFormat(format: ReportFormat): void {
    this.status.set(null);
    this._chosenFormat.set(format);
  }

  async copy(): Promise<void> {
    const text = this.result()?.text;
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      this._showStatus(text, L.COPIED);
    } catch {
      this._showStatus(text, L.COPY_FAILED);
    }
  }

  async save(): Promise<void> {
    const text = this.result()?.text;
    const report = this.report();
    if (text === undefined || !report) return;
    const extension = this.format() === 'csv' ? '.csv' : '.md';
    const name = report.entry.id.slice(report.entry.id.indexOf('.') + 1);
    try {
      const { wasCanceled } = await download(
        name + '-' + this._dateService.todayStr() + extension,
        text,
      );
      if (!wasCanceled) this._showStatus(text, L.SAVED);
    } catch (error) {
      Log.err('Could not save a report', error);
      this._showStatus(text, L.SAVE_FAILED);
    }
  }

  private _showStatus(text: string, key: string): void {
    // The user may have switched to another report in the meantime.
    if (this.result()?.text === text) this.status.set(key);
  }

  private _createLabels(): MarketplaceReportLabels {
    const t = (key: string): string => this._translate.instant(key);
    return {
      date: t(L.COLUMN_DATE),
      title: t(L.COLUMN_TASK),
      project: t(L.COLUMN_PROJECT),
      tags: t(L.COLUMN_TAGS),
      due: t(L.COLUMN_DUE),
      done: t(L.COLUMN_DONE),
      estimate: t(L.COLUMN_ESTIMATE),
      tracked: t(L.COLUMN_TRACKED),
      total: t(L.TOTAL),
      empty: t(L.EMPTY),
      noProject: t(L.NO_PROJECT),
    };
  }
}
