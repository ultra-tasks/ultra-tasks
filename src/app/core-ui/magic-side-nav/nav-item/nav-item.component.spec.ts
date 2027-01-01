import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenu, MatMenuItem } from '@angular/material/menu';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { NavItemComponent } from './nav-item.component';
import { GlobalThemeService } from '../../../core/theme/global-theme.service';
import { MagicNavConfigService } from '../magic-nav-config.service';
import {
  selectTaskSchedulingSnapshot,
  selectAllTasks,
} from '../../../features/tasks/store/task.selectors';
import { selectArchivedProjectIds } from '../../../features/project/store/project.selectors';
import { DEFAULT_TASK, Task } from '../../../features/tasks/task.model';
import { ContextMenuComponent } from '../../../ui/context-menu/context-menu.component';

@Component({
  template: `
    <nav-item
      [container]="'group'"
      [label]="'Projects'"
      [shortcut]="shortcut()"
      [expanded]="expanded()"
      [ariaControls]="'projects-children'"
      [menuTriggerFor]="withMenu() ? menu : null"
    ></nav-item>
    <mat-menu #menu="matMenu">
      <button mat-menu-item>Item</button>
    </mat-menu>
  `,
  imports: [NavItemComponent, MatMenu, MatMenuItem],
})
class HostComponent {
  readonly expanded = signal(false);
  readonly withMenu = signal(false);
  readonly shortcut = signal<string | null>(null);
}

describe('NavItemComponent group header', () => {
  let fixture: ComponentFixture<HostComponent>;

  const headerBtn = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('nav-item button.nav-link');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, NoopAnimationsModule, TranslateModule.forRoot()],
      providers: [
        provideMockStore({
          selectors: [{ selector: selectTaskSchedulingSnapshot, value: [] }],
        }),
        { provide: GlobalThemeService, useValue: { registerSvgIcon: () => undefined } },
        { provide: MagicNavConfigService, useValue: {} },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
  });

  it('exposes its expanded state when it has no menu', () => {
    fixture.detectChanges();
    expect(headerBtn().getAttribute('aria-expanded')).toBe('false');
    expect(headerBtn().getAttribute('aria-controls')).toBe('projects-children');
    expect(headerBtn().hasAttribute('aria-haspopup')).toBeFalse();

    fixture.componentInstance.expanded.set(true);
    fixture.detectChanges();
    expect(headerBtn().getAttribute('aria-expanded')).toBe('true');
  });

  it('reports a section that starts expanded as expanded', () => {
    fixture.componentInstance.expanded.set(true);
    fixture.detectChanges();

    expect(headerBtn().getAttribute('aria-expanded')).toBe('true');
  });

  it('describes the shortcut separately from the accessible row name', () => {
    fixture.componentInstance.shortcut.set('Ctrl+F');
    fixture.detectChanges();
    expect(headerBtn().getAttribute('aria-label')).toBe('Projects');
    expect(headerBtn().getAttribute('aria-description')).toBe('Ctrl+F');
    expect(headerBtn().querySelector('kbd')?.textContent).toContain('Ctrl+F');
  });

  it('leaves aria-expanded to the menu trigger when it has a menu', () => {
    fixture.componentInstance.withMenu.set(true);
    fixture.detectChanges();

    expect(headerBtn().getAttribute('aria-haspopup')).toBe('menu');
    expect(headerBtn().getAttribute('aria-expanded')).toBe('false');

    headerBtn().click();
    fixture.detectChanges();

    expect(headerBtn().getAttribute('aria-expanded')).toBe('true');
  });
});

@Component({
  template: `
    <nav-item
      [container]="'route'"
      [navRoute]="'/planner'"
      [label]="'Planner'"
      [icon]="'edit_calendar'"
      [featureConfigKey]="'isPlannerEnabled'"
    ></nav-item>
  `,
  imports: [NavItemComponent],
})
class FeatureRowHostComponent {}

describe('NavItemComponent row menu', () => {
  let fixture: ComponentFixture<FeatureRowHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FeatureRowHostComponent, NoopAnimationsModule, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideMockStore({
          selectors: [{ selector: selectTaskSchedulingSnapshot, value: [] }],
        }),
        { provide: GlobalThemeService, useValue: { registerSvgIcon: () => undefined } },
        { provide: MagicNavConfigService, useValue: {} },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeatureRowHostComponent);
    fixture.detectChanges();
  });

  // On touch the "more" button is hidden, so the row itself must open the menu.
  it('opts its row menu into touch long-press', () => {
    const contextMenu = fixture.debugElement
      .query(By.directive(ContextMenuComponent))
      .injector.get(ContextMenuComponent);

    expect(contextMenu.isTouchLongPress()).toBeTrue();
  });

  // The button stays in the DOM (and the tab order) for keyboard and
  // screen-reader users; only touch styling takes it out of sight.
  it('keeps the more-actions button in the DOM', () => {
    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('.additional-btn');
    expect(btn).not.toBeNull();
    expect(btn.getAttribute('aria-label')).toBeTruthy();
  });
});

import {
  selectDueTaskCounts,
  selectOpenTaskIds,
} from '../../../features/tasks/store/task.selectors';
import { WorkContextType } from '../../../features/work-context/work-context.model';
import { TODAY_TAG } from '../../../features/tag/tag.const';

describe('NavItemComponent Today count', () => {
  let fixture: ComponentFixture<NavItemComponent>;
  let store: MockStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NavItemComponent, NoopAnimationsModule, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideMockStore({
          selectors: [
            { selector: selectOpenTaskIds, value: new Set(['one']) },
            { selector: selectDueTaskCounts, value: { today: 8, overdue: 7, total: 15 } },
          ],
        }),
        { provide: GlobalThemeService, useValue: { registerSvgIcon: () => undefined } },
        { provide: MagicNavConfigService, useValue: {} },
      ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      G: { TODAY_TASK_COUNT: '{{today}} today · {{overdue}} overdue' },
    });
    translate.use('en');
    store = TestBed.inject(MockStore);
    fixture = TestBed.createComponent(NavItemComponent);
    fixture.componentRef.setInput('type', WorkContextType.TAG);
    fixture.componentRef.setInput('workContext', { ...TODAY_TAG, taskIds: ['one'] });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('shows the shared badge total and the Today/overdue tooltip on both the row and count', () => {
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(15);
    expect(fixture.nativeElement.querySelector('.task-count').textContent.trim()).toBe(
      '15',
    );
    expect(fixture.nativeElement.querySelector('.nav-link').getAttribute('title')).toBe(
      '8 today · 7 overdue',
    );
    expect(fixture.nativeElement.querySelector('.task-count').getAttribute('title')).toBe(
      '8 today · 7 overdue',
    );
  });

  it('includes overdue tasks even when the stored Today ordering is empty', () => {
    fixture.componentRef.setInput('workContext', { ...TODAY_TAG, taskIds: [] });
    store.overrideSelector(selectDueTaskCounts, { today: 0, overdue: 7, total: 7 });
    store.refreshState();
    fixture.detectChanges();
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(7);
    expect(fixture.nativeElement.querySelector('.task-count').getAttribute('title')).toBe(
      '0 today · 7 overdue',
    );
  });

  it('updates the total and breakdown together when tasks change', () => {
    store.overrideSelector(selectDueTaskCounts, { today: 7, overdue: 6, total: 13 });
    store.refreshState();
    fixture.detectChanges();
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(13);
    expect(fixture.nativeElement.querySelector('.nav-link').getAttribute('title')).toBe(
      '7 today · 6 overdue',
    );
  });

  it('preserves project counts and leaves them without the Today tooltip', async () => {
    fixture.componentRef.setInput('type', WorkContextType.PROJECT);
    fixture.componentRef.setInput('workContext', {
      ...TODAY_TAG,
      id: 'project',
      taskIds: ['one', 'done'],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(1);
    expect(
      fixture.nativeElement.querySelector('.nav-link').getAttribute('title'),
    ).toBeNull();
  });
});

import { AccountSyncStatusService } from '../../../features/native-sync/account-sync-status.service';

describe('NavItemComponent account attention', () => {
  const needsAttention = signal(false);
  let fixture: ComponentFixture<NavItemComponent>;

  const row = (): HTMLAnchorElement => fixture.nativeElement.querySelector('a.nav-link');
  const render = async (showLabels: boolean, flagged = true): Promise<void> => {
    fixture.componentRef.setInput('container', 'route');
    fixture.componentRef.setInput('navRoute', '/account');
    fixture.componentRef.setInput('label', 'Account');
    fixture.componentRef.setInput('icon', 'account_circle');
    fixture.componentRef.setInput('showLabels', showLabels);
    fixture.componentRef.setInput('showAccountAttention', flagged);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    needsAttention.set(false);
    await TestBed.configureTestingModule({
      imports: [NavItemComponent, NoopAnimationsModule, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideMockStore({
          selectors: [{ selector: selectOpenTaskIds, value: new Set<string>() }],
        }),
        { provide: GlobalThemeService, useValue: { registerSvgIcon: () => undefined } },
        { provide: MagicNavConfigService, useValue: {} },
        {
          provide: AccountSyncStatusService,
          useValue: { needsAttention, status: () => ({ severity: 'warning' }) },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NavItemComponent);
  });

  it('is calm while sync is fine: no mark, nothing read out', async () => {
    await render(true);

    expect(row().querySelector('.badge')).toBeNull();
    expect(row().textContent).not.toContain('NEEDS_ATTENTION');
  });

  it('marks a row that leads to the account with a "!" and a hidden "Needs attention"', async () => {
    needsAttention.set(true);
    await render(true);

    expect(row().querySelector('.badge')?.textContent?.trim()).toBe('!');
    expect(row().querySelector('.cdk-visually-hidden')?.textContent).toContain(
      'ACCOUNT_STATUS.NEEDS_ATTENTION',
    );
  });

  it('describes a collapsed rail row with the same text, since its label replaces the content', async () => {
    needsAttention.set(true);
    await render(false);

    const describedBy = row().getAttribute('aria-describedby')!;
    expect(row().getAttribute('aria-label')).toBe('Account');
    expect(fixture.nativeElement.querySelector('#' + describedBy)?.textContent).toContain(
      'ACCOUNT_STATUS.NEEDS_ATTENTION',
    );
  });

  it('does not describe an expanded row twice', async () => {
    needsAttention.set(true);
    await render(true);

    expect(row().hasAttribute('aria-describedby')).toBeFalse();
  });

  it('puts nothing on a row that is not flagged, whatever the status', async () => {
    needsAttention.set(true);
    await render(true, false);

    expect(row().querySelector('account-attention-badge')).toBeNull();
    expect(row().hasAttribute('aria-describedby')).toBeFalse();
  });
});

describe('NavItemComponent open-task count', () => {
  let fixture: ComponentFixture<NavItemComponent>;
  let store: MockStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavItemComponent, TranslateModule.forRoot()],
      providers: [
        provideMockStore({
          selectors: [
            {
              selector: selectAllTasks,
              value: [
                {
                  ...DEFAULT_TASK,
                  id: 'active-open',
                  projectId: 'active',
                  isDone: false,
                  subTaskIds: [],
                },
                {
                  ...DEFAULT_TASK,
                  id: 'active-done',
                  projectId: 'active',
                  isDone: true,
                  subTaskIds: [],
                },
                {
                  ...DEFAULT_TASK,
                  id: 'archived-open',
                  projectId: 'archived',
                  isDone: false,
                  subTaskIds: [],
                },
                {
                  ...DEFAULT_TASK,
                  id: 'archived-done',
                  projectId: 'archived',
                  isDone: true,
                  subTaskIds: [],
                },
              ] as Task[],
            },
            { selector: selectArchivedProjectIds, value: new Set(['archived']) },
          ],
        }),
        { provide: GlobalThemeService, useValue: {} },
        { provide: MagicNavConfigService, useValue: {} },
      ],
    }).overrideComponent(NavItemComponent, { set: { template: '', imports: [] } });
    fixture = TestBed.createComponent(NavItemComponent);
    store = TestBed.inject(MockStore);
    fixture.componentRef.setInput('workContext', {
      id: 'tag',
      title: 'Tag',
      advancedCfg: {},
      theme: {},
      taskIds: [
        'active-open',
        'active-done',
        'archived-open',
        'archived-done',
        'missing',
      ],
    });
    fixture.detectChanges();
  });

  it('counts only existing undone tasks in active projects', () => {
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(1);
  });

  it('updates after archiving and unarchiving a project', () => {
    const archivedIds = store.overrideSelector(
      selectArchivedProjectIds,
      new Set<string>(),
    );
    store.refreshState();
    fixture.detectChanges();
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(2);

    archivedIds.setResult(new Set(['active', 'archived']));
    store.refreshState();
    fixture.detectChanges();
    expect(fixture.componentInstance.nrOfOpenTasks()).toBe(0);
  });
});
