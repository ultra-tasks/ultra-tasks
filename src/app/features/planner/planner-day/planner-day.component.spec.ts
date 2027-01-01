import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { MatDialog } from '@angular/material/dialog';
import { PlannerDayComponent } from './planner-day.component';
import { PlannerDay, ScheduleItem } from '../planner.model';
import { PlannerActions } from '../store/planner.actions';
import { TaskService } from '../../tasks/task.service';
import { DateService } from '../../../core/date/date.service';
import { LayoutService } from '../../../core-ui/layout/layout.service';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CdkDragDrop, CdkDragStart, DragRef } from '@angular/cdk/drag-drop';
import { of } from 'rxjs';
import { TaskCopy, TaskWithSubTasks } from '../../tasks/task.model';
import { TaskExternalDragService } from '../../tasks/task-external-drag.service';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';

describe('PlannerDayComponent', () => {
  const createComponent = (
    currentLocale: string,
    isoTextLocale: string | null,
  ): PlannerDayComponent => {
    TestBed.configureTestingModule({
      imports: [PlannerDayComponent],
      providers: [
        provideMockStore(),
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: TaskService, useValue: {} },
        { provide: DateService, useValue: {} },
        { provide: LayoutService, useValue: { isXs: signal(false) } },
        {
          provide: DateTimeFormatService,
          useValue: {
            currentLocale: signal(currentLocale),
            isoTextLocale: signal(isoTextLocale),
          },
        },
      ],
    });
    TestBed.overrideComponent(PlannerDayComponent, { set: { template: '' } });
    const component = TestBed.createComponent(PlannerDayComponent).componentInstance;
    component.day = { dayDate: '2026-05-11' } as PlannerDay;
    return component;
  };

  const getDayLabel = (component: PlannerDayComponent): string =>
    (
      component as unknown as {
        dayLabel: () => string;
      }
    ).dayLabel();

  const createRenderedComponent = (): ComponentFixture<PlannerDayComponent> => {
    TestBed.configureTestingModule({
      imports: [PlannerDayComponent, TranslateModule.forRoot()],
      providers: [
        provideMockStore(),
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: TaskService, useValue: {} },
        { provide: DateService, useValue: {} },
        { provide: LayoutService, useValue: { isXs: signal(false) } },
        {
          provide: DateTimeFormatService,
          useValue: {
            currentLocale: signal('en'),
            isoTextLocale: signal('en'),
          },
        },
      ],
    });
    const translateService = TestBed.inject(TranslateService);
    translateService.setTranslation('en', {
      F: {
        PLANNER: {
          DAY_LOAD: 'Planned: {{planned}} / Available: {{available}}',
          NO_TASKS: 'No tasks',
        },
      },
      G: { ADD: 'Add' },
    });
    translateService.use('en');

    const fixture = TestBed.createComponent(PlannerDayComponent);
    fixture.componentInstance.day = {
      dayDate: '2026-05-11',
      timeEstimate: 0,
      timeLimit: 0,
      itemsTotal: 0,
      tasks: [],
      deadlineTasks: [],
      noStartTimeRepeatProjections: [],
      allDayEvents: [],
      scheduledIItems: [],
      availableHours: 7 * 60 * 60 * 1000,
      progressPercentage: 0,
    };
    fixture.detectChanges();
    return fixture;
  };

  beforeAll(() => registerLocaleData(localeDe, 'de-DE'));

  it('uses the UI language for the weekday label with ISO formatting enabled', () => {
    const component = createComponent('sv', 'de');

    expect(getDayLabel(component)).toBe('Mo');
  });

  it('preserves Angular weekday formatting for non-ISO locales', () => {
    const component = createComponent('de-DE', null);

    expect(getDayLabel(component)).toBe('Mo.');
  });

  it('labels planned and available time and displays an explicit zero', () => {
    const fixture = createRenderedComponent();
    const dayLoad = fixture.nativeElement.querySelector('.day-load');

    expect(dayLoad?.textContent.trim()).toBe('Planned: 0m / Available: 7h');
  });
});

describe('PlannerDayComponent side nav drag (#11210)', () => {
  const task = { id: 't1' } as TaskCopy;
  const taskWithSubTasks = { id: 't1', subTasks: [] } as unknown as TaskWithSubTasks;
  const dragRef = {} as DragRef;
  let component: PlannerDayComponent;
  let store: MockStore;
  let externalDragService: TaskExternalDragService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PlannerDayComponent],
      providers: [
        provideMockStore(),
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        {
          provide: TaskService,
          useValue: { getByIdWithSubTaskData$: () => of(taskWithSubTasks) },
        },
        { provide: DateService, useValue: {} },
        { provide: LayoutService, useValue: { isXs: signal(false) } },
        {
          provide: DateTimeFormatService,
          useValue: { currentLocale: signal('en-US'), isoTextLocale: signal(null) },
        },
      ],
    });
    TestBed.overrideComponent(PlannerDayComponent, { set: { template: '' } });
    component = TestBed.createComponent(PlannerDayComponent).componentInstance;
    component.day = { dayDate: '2026-05-11', isToday: true } as PlannerDay;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    externalDragService = TestBed.inject(TaskExternalDragService);
  });

  const sameListDrop = (): CdkDragDrop<string, string, TaskCopy> => {
    const container = { data: '2026-05-11' };
    return {
      container,
      previousContainer: container,
      item: { data: task },
      currentIndex: 0,
      previousIndex: 0,
    } as unknown as CdkDragDrop<string, string, TaskCopy>;
  };

  it('registers the dragged task with its subtasks so the side nav can handle it', () => {
    component.onDragStarted(task, {
      source: { _dragRef: dragRef },
    } as unknown as CdkDragStart);

    expect(externalDragService.activeTask()).toBe(taskWithSubTasks);
    expect(externalDragService.activeDragRef()).toBe(dragRef);

    component.onDragEnded();
    expect(externalDragService.activeTask()).toBeNull();
  });

  it('skips the in-list reorder when the side nav already handled the drop', () => {
    externalDragService.setCancelNextDrop(true);

    component.drop('TODO', [task], sameListDrop());

    expect(store.dispatch).not.toHaveBeenCalled();
    expect(externalDragService.isCancelNextDrop()).toBe(false);
  });

  it('reorders within today when no external drop happened', () => {
    component.drop('TODO', [task], sameListDrop());

    expect(store.dispatch).toHaveBeenCalledWith(
      TaskSharedActions.moveTaskInTodayTagList({ toTaskId: 't1', fromTaskId: 't1' }),
    );
  });
});

describe('PlannerDayComponent drop of a task with a time', () => {
  const ADD_BTN_TOP = 200;
  const task = {
    id: 't1',
    dueWithTime: new Date(2026, 4, 10, 15).getTime(),
  } as TaskCopy;
  let component: PlannerDayComponent;
  let store: MockStore;
  let scheduling: jasmine.SpyObj<TaskService>;

  beforeEach(() => {
    scheduling = jasmine.createSpyObj('TaskService', ['scheduleTask']);
    TestBed.configureTestingModule({
      imports: [PlannerDayComponent],
      providers: [
        provideMockStore(),
        { provide: MatDialog, useValue: {} },
        { provide: TaskService, useValue: scheduling },
        {
          provide: DateService,
          useValue: { getStartOfNextDayDiffMs: () => 0, todayStr: () => '2026-05-10' },
        },
        { provide: LayoutService, useValue: { isXs: signal(false) } },
        { provide: DateTimeFormatService, useValue: {} },
      ],
    });
    TestBed.overrideComponent(PlannerDayComponent, { set: { template: '' } });
    component = TestBed.createComponent(PlannerDayComponent).componentInstance;
    component.day = {
      dayDate: '2026-05-11',
      scheduledIItems: [] as ScheduleItem[],
    } as PlannerDay;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
  });

  const dropAt = (y: number): void => {
    const nativeElement = document.createElement('div');
    const addBtn = nativeElement.appendChild(document.createElement('add-task-inline'));
    spyOn(addBtn, 'getBoundingClientRect').and.returnValue({
      top: ADD_BTN_TOP,
    } as DOMRect);
    component.drop('TODO', [], {
      container: { data: '2026-05-11', element: { nativeElement } },
      previousContainer: { data: '2026-05-10' },
      item: { data: task },
      currentIndex: 0,
      previousIndex: 0,
      dropPoint: { x: 50, y },
    } as unknown as CdkDragDrop<string, string, TaskCopy>);
  };

  const expectTimeTaken = (): void => {
    expect(scheduling.scheduleTask).not.toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      PlannerActions.transferTask({
        task,
        prevDay: '2026-05-10',
        newDay: '2026-05-11',
        targetIndex: 0,
        today: '2026-05-10',
        targetTaskId: undefined,
      }),
    );
  };

  it('keeps the time in the free space below the tasks', () => {
    dropAt(ADD_BTN_TOP + 1);

    expect(store.dispatch).not.toHaveBeenCalled();
    expect(scheduling.scheduleTask).toHaveBeenCalledOnceWith(
      task,
      new Date(2026, 4, 11, 15).getTime(),
      jasmine.anything(),
      false,
    );
  });

  it('takes the time away among the untimed tasks', () => {
    dropAt(ADD_BTN_TOP - 1);

    expectTimeTaken();
  });

  it('takes the time away in the untimed list of a day that has a timed one', () => {
    component.day.scheduledIItems = [{ id: 'other' } as ScheduleItem];
    dropAt(ADD_BTN_TOP + 1);

    expectTimeTaken();
  });
});
