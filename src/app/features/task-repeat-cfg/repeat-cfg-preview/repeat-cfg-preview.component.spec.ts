import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';
import { TranslateService } from '@ngx-translate/core';
import { DateService } from '../../../core/date/date.service';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { DEFAULT_TASK_REPEAT_CFG, TaskRepeatCfg } from '../task-repeat-cfg.model';
import { RepeatCfgPreviewComponent } from './repeat-cfg-preview.component';
import { TagListComponent } from '../../tag/tag-list/tag-list.component';

@Component({ selector: 'tag-list', template: '' })
class TagListStubComponent {
  readonly task = input<unknown>();
}

describe('RepeatCfgPreviewComponent', () => {
  let openDialog: jasmine.Spy;
  const createFixture = (
    changes: Partial<TaskRepeatCfg> = {},
    nextDay: string | null = null,
  ): ComponentFixture<RepeatCfgPreviewComponent> => {
    const fixture = TestBed.createComponent(RepeatCfgPreviewComponent);
    fixture.componentRef.setInput('repeatCfg', {
      ...DEFAULT_TASK_REPEAT_CFG,
      id: 'cfg',
      title: 'Daily',
      repeatCycle: 'DAILY',
      repeatEvery: 1,
      startDate: '2026-06-01',
      ...changes,
    });
    fixture.componentRef.setInput('nextDay', nextDay);
    fixture.detectChanges();
    return fixture;
  };
  const row = (fixture: ComponentFixture<RepeatCfgPreviewComponent>): HTMLElement =>
    fixture.nativeElement.querySelector('div');
  const dateText = (
    fixture: ComponentFixture<RepeatCfgPreviewComponent>,
  ): string | undefined =>
    fixture.nativeElement.querySelector('.date')?.textContent.replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    openDialog = jasmine.createSpy('open');
    TestBed.configureTestingModule({
      imports: [RepeatCfgPreviewComponent],
      providers: [
        { provide: MatDialog, useValue: { open: openDialog } },
        {
          provide: TranslateService,
          useValue: { instant: (key: string): string => key },
        },
        { provide: DateService, useValue: { todayStr: () => '2026-06-09' } },
        {
          provide: DateTimeFormatService,
          useValue: {
            currentLocale: () => 'en-US',
            textLocale: () => 'en-US',
            taskDateDisplay: () => ({
              dateStyle: 'numeric',
              showWeekdays: false,
              locale: 'en-US',
              textLocale: 'en-US',
            }),
          },
        },
        {
          provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
          useValue: { detectHoverCapability: (): boolean => false },
        },
      ],
    }).overrideComponent(RepeatCfgPreviewComponent, {
      remove: { imports: [TagListComponent] },
      add: { imports: [TagListStubComponent] },
    });
  });
  it('does not block panning when a swipe starts on the row (#11100)', () => {
    expect(row(createFixture()).style.touchAction).not.toBe('none');
  });
  it('shows the next date and tooltip', () => {
    const fixture = createFixture({}, '2026-06-10');
    expect(dateText(fixture)).toBe('today 6/10');
    expect(fixture.componentInstance.tooltip()).toBe('SCHEDULE.NEXT 6/10');
  });
  it('omits an unknown date and distinguishes paused series', () => {
    const fixture = createFixture();
    expect(dateText(fixture)).toBeUndefined();
    expect(fixture.componentInstance.tooltip()).toBe('');
    expect(dateText(createFixture({ isPaused: true }))).toBe('pause');
  });
  it('passes the next projected day to the series dialog', () => {
    createFixture({}, '2026-06-10').componentInstance.editTaskRepeatCfg();
    expect(openDialog.calls.mostRecent().args[1].data.targetDate).toBe('2026-06-10');
  });
  it('opens the dialog from the keyboard', () => {
    const el = row(createFixture());
    expect(el.tabIndex).toBe(0);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(openDialog).toHaveBeenCalledTimes(2);
  });
});
