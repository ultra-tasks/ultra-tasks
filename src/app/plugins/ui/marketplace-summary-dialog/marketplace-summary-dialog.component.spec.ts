import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatNativeDateModule } from '@angular/material/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { MarketplaceCatalogService } from '../../marketplace-catalog.service';
import { MarketplaceInstallationsService } from '../../marketplace-installations.service';
import { MarketplaceReportDataService } from '../../marketplace-report-data.service';
import {
  MarketplaceSummaryDialogComponent,
  MarketplaceSummaryDialogData,
} from './marketplace-summary-dialog.component';

const report = (id: string, period: string, format: string): unknown => ({
  entry: { id, name: id, sha256: id },
  definition: { heading: id, period, format, sections: [{}] },
  enabled: true,
});

describe('MarketplaceSummaryDialogComponent', () => {
  let fixture: ComponentFixture<MarketplaceSummaryDialogComponent>;
  let render: jasmine.Spy;
  let getTasks: jasmine.Spy;
  let runnable: WritableSignal<unknown[]>;

  const create = async (data: MarketplaceSummaryDialogData): Promise<void> => {
    render = jasmine
      .createSpy('render')
      .and.callFake((id: string, _tasks: unknown, options: { period: string }) => ({
        heading: id + ' ' + options.period,
        days: null,
        text: '',
        tables: [
          {
            title: null,
            layout: 'table',
            columns: [{ label: 'Task', isTime: false, isDate: false }],
            rows: Array.from({ length: 250 }, (_, index) => ['Row ' + index]),
            totals: null,
          },
        ],
      }));
    getTasks = jasmine.createSpy('getTasks').and.resolveTo([]);
    runnable = signal([
      report('a.week', 'thisWeek', 'markdown'),
      report('a.export', 'lastMonth', 'csv'),
    ]);
    TestBed.configureTestingModule({
      imports: [
        MarketplaceSummaryDialogComponent,
        MatNativeDateModule,
        NoopAnimationsModule,
        TranslateModule.forRoot(),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: { updateSize: () => {}, addPanelClass: () => {} },
        },
        { provide: MarketplaceInstallationsService, useValue: { runnable, render } },
        { provide: MarketplaceReportDataService, useValue: { getTasks } },
        {
          provide: MarketplaceCatalogService,
          useValue: { refresh: () => Promise.resolve([]) },
        },
      ],
    });
    fixture = TestBed.createComponent(MarketplaceSummaryDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const output = (): string | undefined =>
    fixture.nativeElement.querySelector('h3')?.textContent;

  it('opens the requested report with its own period and format', async () => {
    const scope = { taskIds: ['x'] };
    await create({ scope: { contextId: 'p', contextType: 'PROJECT' as never } });
    expect(output()).toBe('a.week thisWeek');
    fixture.componentInstance.setPeriod('today');
    fixture.componentInstance.selectReport('a.export');
    fixture.detectChanges();
    expect(output()).toBe('a.export lastMonth');
    expect(fixture.componentInstance.format()).toBe('csv');
    expect(getTasks).not.toHaveBeenCalledWith(scope);
  });

  it('covers all time for hand-picked tasks', async () => {
    await create({ scope: { taskIds: ['x'] }, reportId: 'a.export' });
    expect(getTasks).toHaveBeenCalledOnceWith({ taskIds: ['x'] });
    expect(output()).toBe('a.export all');
    // The preview stays light however many tasks there are.
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(200);
    expect(fixture.nativeElement.textContent).toContain('PLUGINS.REPORTS.PREVIEW_LIMIT');
  });

  it('closes the output when the last report is revoked while open', async () => {
    await create({ scope: { taskIds: ['x'] } });
    runnable.set([]);
    fixture.detectChanges();
    expect(output()).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('PLUGINS.REPORTS.NONE_ENABLED');
  });
});
