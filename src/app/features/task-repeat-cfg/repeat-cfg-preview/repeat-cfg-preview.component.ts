import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostBinding,
  inject,
  input,
} from '@angular/core';
import { TaskRepeatCfg } from '../task-repeat-cfg.model';
import { MatDialog } from '@angular/material/dialog';
import { DialogEditTaskRepeatCfgComponent } from '../dialog-edit-task-repeat-cfg/dialog-edit-task-repeat-cfg.component';
import { getTaskRepeatInfoText } from '../../tasks/task-detail-panel/get-task-repeat-info-text.util';
import { T } from '../../../t.const';
import { TranslateService } from '@ngx-translate/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TagListComponent } from '../../tag/tag-list/tag-list.component';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { formatMonthDayWithYearIfNeeded } from '../../../util/format-month-day.util';
import { dateStrToUtcDate } from '../../../util/date-str-to-utc-date';
import { GlobalTrackingIntervalService } from '../../../core/global-tracking-interval/global-tracking-interval.service';
import { LocalDateStrPipe } from '../../../ui/pipes/local-date-str.pipe';

@Component({
  selector: 'repeat-cfg-preview',
  templateUrl: './repeat-cfg-preview.component.html',
  styleUrl: './repeat-cfg-preview.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatTooltip, TagListComponent, LocalDateStrPipe],
})
export class RepeatCfgPreviewComponent {
  private _matDialog = inject(MatDialog);
  private _translateService = inject(TranslateService);
  private _dateTimeFormatService = inject(DateTimeFormatService);
  private _globalTrackingIntervalService = inject(GlobalTrackingIntervalService);

  repeatCfg = input.required<TaskRepeatCfg>();
  nextDay = input<string | null>(null);
  todayDateStr = this._globalTrackingIntervalService.todayDateStr;

  @HostBinding('class.isPaused') get isPaused(): boolean {
    return this.repeatCfg().isPaused;
  }

  T = T;

  tooltip = computed(() => {
    const nextDay = this.nextDay();
    return nextDay
      ? `${this._translateService.instant(T.SCHEDULE.NEXT)} ${this._monthDay(nextDay)}`
      : '';
  });

  repeatInfoText = computed(() => {
    const [key, params] = getTaskRepeatInfoText(
      this.repeatCfg(),
      this._dateTimeFormatService.currentLocale(),
      this._dateTimeFormatService,
      this._translateService,
    );
    return this._translateService.instant(key, params);
  });

  editTaskRepeatCfg(): void {
    this._matDialog.open(DialogEditTaskRepeatCfgComponent, {
      // Back to the row, so that keyboard users can go on from there.
      restoreFocus: true,
      data: { repeatCfg: this.repeatCfg(), targetDate: this.nextDay() ?? undefined },
    });
  }

  private _monthDay(day: string): string {
    return formatMonthDayWithYearIfNeeded(
      dateStrToUtcDate(day),
      this._dateTimeFormatService.currentLocale(),
      dateStrToUtcDate(this.todayDateStr()),
    );
  }
}
