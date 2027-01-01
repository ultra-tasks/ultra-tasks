import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { BehaviorSubject, of, NEVER, Observable, Subject } from 'rxjs';
import { Store } from '@ngrx/store';
import { MatDialog } from '@angular/material/dialog';
import { Task } from '../../../features/tasks/task.model';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TaskService } from '../../../features/tasks/task.service';
import { MagicNavConfigService } from '../../magic-side-nav/magic-nav-config.service';
import { TrackingPresenceService } from '../../../features/tracking-presence/tracking-presence.service';
import { RemoteSessionView } from '../../../features/tracking-presence/tracking-presence.model';
import { DialogRemoteTrackingComponent } from '../../../features/tracking-presence/dialog-remote-tracking/dialog-remote-tracking.component';
import { PlayButtonComponent } from './play-button.component';
import { T } from '../../../t.const';

const remoteView = (showStop: boolean): RemoteSessionView =>
  ({
    session: { payload: { deviceLabel: 'Pixel 8' } },
    showStop,
  }) as unknown as RemoteSessionView;

describe('PlayButtonComponent', () => {
  let taskService: jasmine.SpyObj<TaskService>;
  let navConfigService: jasmine.SpyObj<MagicNavConfigService>;
  let component: PlayButtonComponent;
  let lastCurrentTask$: BehaviorSubject<Task | null>;
  let fixture: ComponentFixture<PlayButtonComponent>;
  let remoteSessionView: ReturnType<typeof signal<RemoteSessionView | null>>;
  let matDialog: jasmine.SpyObj<MatDialog>;

  const createComponent = (
    currentTask$: Observable<Task | null>,
    currentTaskProgress$: Observable<number>,
  ): void => {
    taskService = jasmine.createSpyObj<TaskService>('TaskService', ['toggleStartTask'], {
      currentTask$,
      currentTaskProgress$,
    });
    navConfigService = jasmine.createSpyObj<MagicNavConfigService>(
      'MagicNavConfigService',
      ['disableFeature'],
    );

    lastCurrentTask$ = new BehaviorSubject<Task | null>(null);
    remoteSessionView = signal<RemoteSessionView | null>(null);
    matDialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);

    TestBed.configureTestingModule({
      imports: [PlayButtonComponent, TranslateModule.forRoot(), NoopAnimationsModule],
      providers: [
        { provide: Store, useValue: { select: () => lastCurrentTask$ } },
        { provide: TaskService, useValue: taskService },
        { provide: MagicNavConfigService, useValue: navConfigService },
        { provide: TrackingPresenceService, useValue: { remoteSessionView } },
        { provide: MatDialog, useValue: matDialog },
      ],
    });
    fixture = TestBed.createComponent(PlayButtonComponent);
    fixture.detectChanges();
    component = fixture.componentInstance;
  };

  beforeEach(() => {
    createComponent(of(null), NEVER);
  });

  it('toggles tracking on a normal click', () => {
    component.onPlayPointerDown();
    component.onPlayClick();
    expect(taskService.toggleStartTask).toHaveBeenCalledTimes(1);
  });

  it('ignores the click that ends a long press', () => {
    component.onPlayPointerDown();
    component.onLongPress();
    component.onPlayClick();
    expect(taskService.toggleStartTask).not.toHaveBeenCalled();
  });

  it('does not swallow the next tap when the long press ended without a click', () => {
    // e.g. the menu backdrop took the release, then the menu was closed
    component.onPlayPointerDown();
    component.onLongPress();

    component.onPlayPointerDown();
    component.onPlayClick();
    expect(taskService.toggleStartTask).toHaveBeenCalledTimes(1);
  });

  it('disables time tracking like the side nav disables its features', () => {
    component.disableTimeTracking();
    expect(navConfigService.disableFeature).toHaveBeenCalledOnceWith(
      'isTimeTrackingEnabled',
      jasmine.any(String),
    );
  });
  // A static "Start/stop tracking time" said neither what pressing would do nor,
  // with a task running, which task: the name follows the state.
  it('draws only the latest progress when several ticks arrive before a frame', () => {
    // A hidden window runs no animation frames; ticks must not queue up until it is shown.
    TestBed.resetTestingModule();
    const frames: FrameRequestCallback[] = [];
    spyOn(window, 'requestAnimationFrame').and.callFake((cb) => frames.push(cb));
    const progress$ = new Subject<number>();
    createComponent(of({ timeEstimate: 60000 } as Task), progress$);
    const setStyle = spyOn(component['_renderer'], 'setStyle').and.callThrough();

    progress$.next(0.1);
    progress$.next(0.2);
    progress$.next(0.3);
    frames.splice(0).forEach((cb) => cb(performance.now()));

    expect(setStyle).toHaveBeenCalledOnceWith(
      jasmine.any(SVGCircleElement),
      'stroke-dashoffset',
      10 * 2 * Math.PI * -0.3,
    );
  });

  describe('accessible name', () => {
    const label = (): string | null =>
      fixture.nativeElement.querySelector('button.play-btn').getAttribute('aria-label');

    it('says it starts tracking while idle', () => {
      expect(component.tooltipKey()).toBe(T.F.TASK.CMP.TRACK_TIME);
      expect(label()).toBe(T.F.TASK.CMP.TRACK_TIME);
    });

    it('says why it is off when there is nothing to track', () => {
      fixture.componentRef.setInput('hasTrackableTasks', false);
      fixture.detectChanges();

      expect(component.tooltipKey()).toBe(T.MH.NO_TASKS_TO_TRACK);
      expect(label()).toBe(T.MH.NO_TASKS_TO_TRACK);
    });

    it('names the task a press would resume while idle, when it can still be tracked', () => {
      lastCurrentTask$.next({
        id: 't9',
        title: 'Review PRs',
        isDone: false,
        subTaskIds: [],
      } as unknown as Task);
      fixture.detectChanges();

      expect(component.tooltipKey()).toBe(T.MH.RESUME_TRACKING_TASK);
      expect(component.tooltipParams()).toEqual({ device: null, title: 'Review PRs' });
    });

    it('does not name a last task that would not be picked up', () => {
      lastCurrentTask$.next({
        id: 't9',
        title: 'Done thing',
        isDone: true,
        subTaskIds: [],
      } as unknown as Task);
      fixture.detectChanges();
      expect(component.tooltipKey()).toBe(T.F.TASK.CMP.TRACK_TIME);

      lastCurrentTask$.next({
        id: 't9',
        title: 'Parent',
        isDone: false,
        subTaskIds: ['s1'],
      } as unknown as Task);
      fixture.detectChanges();
      expect(component.tooltipKey()).toBe(T.F.TASK.CMP.TRACK_TIME);
    });

    it('names the task it would pause while one is tracked', () => {
      fixture.componentRef.setInput('currentTaskId', 't1');
      fixture.componentRef.setInput('currentTaskTitle', 'Write the report');
      fixture.detectChanges();

      expect(component.tooltipKey()).toBe(T.MH.PAUSE_TRACKING_TASK);
      expect(component.tooltipParams()).toEqual({
        device: null,
        title: 'Write the report',
      });
    });

    it('falls back to a plain "pause" when the title is not known yet', () => {
      fixture.componentRef.setInput('currentTaskId', 't1');
      fixture.detectChanges();

      expect(component.tooltipKey()).toBe(T.F.TASK.CMP.TRACK_TIME_STOP);
    });

    it('opts in to the touch size the shared button layer gives mini FABs', () => {
      expect(fixture.nativeElement.querySelector('button.play-btn').classList).toContain(
        'mat-mini-fab-touch',
      );
    });
  });

  describe('remote tracking indicator', () => {
    const wrapper = (): HTMLElement =>
      fixture.nativeElement.querySelector('.play-btn-wrapper');
    const badge = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('.remote-badge');

    it('marks the button when another device is actively tracking', () => {
      remoteSessionView.set(remoteView(true));
      fixture.detectChanges();

      expect(wrapper().classList).toContain('isRemote');
      expect(badge()).not.toBeNull();
      expect(component.remoteDeviceLabel()).toBe('Pixel 8');
    });

    it('stays plain when the remote session is stale or not tracking', () => {
      remoteSessionView.set(remoteView(false));
      fixture.detectChanges();

      expect(wrapper().classList).not.toContain('isRemote');
      expect(badge()).toBeNull();
    });

    it('stays plain when no other device tracks', () => {
      expect(wrapper().classList).not.toContain('isRemote');
      expect(badge()).toBeNull();
    });

    it('names the tracking device in the tooltip and aria-label', () => {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('en', {
        F: { TRACKING_PRESENCE: { PLAY_BTN: { TOOLTIP: 'Tracking on {{device}}' } } },
      });
      translate.use('en');
      remoteSessionView.set(remoteView(true));
      fixture.detectChanges();

      const btn: HTMLElement = fixture.nativeElement.querySelector('.play-btn');
      expect(btn.getAttribute('aria-label')).toBe('Tracking on Pixel 8');
    });

    it('opens the remote tracking dialog instead of starting on click', () => {
      remoteSessionView.set(remoteView(true));
      component.onPlayPointerDown();
      component.onPlayClick();

      expect(matDialog.open).toHaveBeenCalledOnceWith(DialogRemoteTrackingComponent);
      expect(taskService.toggleStartTask).not.toHaveBeenCalled();
    });

    it('toggles directly when the remote session is stale', () => {
      remoteSessionView.set(remoteView(false));
      component.onPlayPointerDown();
      component.onPlayClick();

      expect(matDialog.open).not.toHaveBeenCalled();
      expect(taskService.toggleStartTask).toHaveBeenCalledTimes(1);
    });

    it('stays plain while the button is disabled, as no takeover is possible', () => {
      fixture.componentRef.setInput('hasTrackableTasks', false);
      remoteSessionView.set(remoteView(true));
      fixture.detectChanges();

      expect(wrapper().classList).not.toContain('isRemote');
      expect(badge()).toBeNull();
    });
  });
});
