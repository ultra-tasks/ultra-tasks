import {
  Component,
  ElementRef,
  EnvironmentInjector,
  NO_ERRORS_SCHEMA,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ApplicationRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { EMPTY, firstValueFrom, of } from 'rxjs';
import { filter } from 'rxjs/operators';
import { TranslateModule, TranslatePipe } from '@ngx-translate/core';
import { PluginBridgeService } from '../../plugins/plugin-bridge.service';

import { MainHeaderComponent } from './main-header.component';
import { isOnline$ } from '../../util/is-online';
import { ProjectService } from '../../features/project/project.service';
import { LayoutService } from '../layout/layout.service';
import { TaskService } from '../../features/tasks/task.service';
import { WorkContextService } from '../../features/work-context/work-context.service';
import { SimpleCounterService } from '../../features/simple-counter/simple-counter.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { SnackService } from '../../core/snack/snack.service';
import { Router } from '@angular/router';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { TrackingPresenceService } from '../../features/tracking-presence/tracking-presence.service';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { MetricService } from '../../features/metric/metric.service';
import { DateService } from '../../core/date/date.service';
import { DEFAULT_GLOBAL_CONFIG } from '../../features/config/default-global-config.const';
import { SyncStatus } from '../../op-log/sync-exports';
import { T } from '../../t.const';
import {
  SimpleCounter,
  SimpleCounterType,
} from '../../features/simple-counter/simple-counter.model';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { BannerService } from '../../core/banner/banner.service';
import { NavigateToTaskService } from '../navigate-to-task/navigate-to-task.service';
import { FocusModeService } from '../../features/focus-mode/focus-mode.service';
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
import { NativeSyncService } from '../../features/native-sync/native-sync.service';
import { AccountSyncActionsService } from '../../features/native-sync/account-sync-actions.service';
import type {
  AccountDataChoice,
  AccountPhase,
} from '../../features/native-sync/account-sync.types';

// Regression test for #7477: in a project view a long title pushed the
// right-side header actions (simple-counter / habit buttons) off screen.
//
// The fix is a CSS-only flex change on `.action-nav-right` in
// main-header.component.scss, so we don't instantiate the real (heavy)
// MainHeaderComponent. Instead we mount a tiny host that pulls in the *real*
// compiled stylesheet via `styleUrls` and reproduces the exact failing flex
// structure: a constrained `.wrapper` row containing a shrinkable title and
// the `.action-nav-right` nav whose `.counters-action-group` children are
// `flex-shrink: 0`. We then assert observable layout rather than CSS strings.
//
// The rule under test used to be `.action-nav-right { flex: 0 0 auto }`. Since
// #9480 the nav has to be shrinkable so that it can scroll as a last resort, so
// the same guarantee is expressed as a shrink *priority* instead: the title
// carries `flex-shrink: 999` and absorbs essentially all of the squeeze before
// the nav gives up a pixel. That declaration lives in page-title.component.ts
// (which owns the title's own flex behaviour, as it owns its `min-width`), and
// this synthetic host mirrors it — it loads only main-header's stylesheet, so
// it cannot inherit it. Drop the priority and both shrink at factor 1, the
// nav's non-shrinking buttons overflow, and the last button escapes the row.
//
// The second assertion covers the #9480 floor itself, which does live in
// main-header.component.scss: even when the row genuinely cannot fit, the nav
// is a scroll container, so no button is ever unreachable.
@Component({
  standalone: true,
  styleUrls: ['./main-header.component.scss'],
  template: `
    <div
      class="wrapper"
      style="width: 320px; box-sizing: border-box"
    >
      <div
        class="page-title"
        style="
          flex: 1 999 auto;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        "
      >
        {{ title }}
      </div>

      <nav class="action-nav-right">
        <div class="header-action-group secondary-action-group counters-action-group">
          <button type="button"></button>
          <button type="button"></button>
          <button type="button"></button>
          <button type="button"></button>
        </div>
      </nav>
    </div>
  `,
})
class HeaderLayoutHostComponent {
  title = 'A very long active work context title '.repeat(8);
}

// A row narrower than the actions in it -- the state #9480 was reported for.
// `.main-content` is `overflow: hidden`, so before the row scrolled, an action
// past the trailing edge was simply unreachable. Measured against the real CSS
// this is not a corner: play + add-task + focus + sync plus the title's floor
// stop fitting somewhere under a ~1050px window with the right panel open, and
// at 600-730px with just the default side nav.
@Component({
  standalone: true,
  styleUrls: ['./main-header.component.scss'],
  template: `
    <div
      class="wrapper"
      style="width: 260px; box-sizing: border-box"
    >
      <div
        class="page-title"
        style="flex: 1 999 auto; min-width: 160px; overflow: hidden"
      >
        A project name
      </div>

      <nav class="action-nav-right">
        <div class="action-nav-scroll">
          <button
            type="button"
            style="width: 40px; height: 40px"
          ></button>
          <button
            type="button"
            style="width: 40px; height: 40px"
          ></button>
          <button
            type="button"
            style="width: 40px; height: 40px"
          ></button>
        </div>
      </nav>
    </div>
  `,
})
class OverflowingRowHostComponent {}

// Window controls have a dedicated strip above the workspace. The app header
// needs no reserve, with either state of the right panel.
@Component({
  standalone: true,
  styleUrls: ['./main-header.component.scss'],
  template: `<div class="wrapper"></div>`,
})
class WindowControlsHostComponent {}

// The title keeps enough of its name to stay readable however tight the row
// gets. That is a plain `min-width` on the text now, not a width some solver
// reserves: the row scrolls when it runs out of room, so the floor costs scroll
// rather than a lost button.
//
// The token is pinned on the host rather than inherited from `:host`, because
// its real value lives behind `@include mq(xs)` — a viewport media query, which
// in Karma would make this assert against whatever size the runner's browser
// happens to be. What is under test here is that the floor BINDS and the row
// yields instead; that the desktop value is non-zero is asserted in
// `e2e/tests/navigation/main-header-title.spec.ts`, which controls its viewport.
//
// Mirrors page-title's own text rules inline: this host loads only
// main-header's stylesheet, so it cannot inherit them.
@Component({
  standalone: true,
  styleUrls: ['./main-header.component.scss'],
  template: `
    <div
      class="wrapper"
      style="width: 300px; box-sizing: border-box; --header-title-text-min: 60px"
    >
      <!-- The floor is on the title BOX, not on the span: a flex item with
           overflow hidden may shrink below its content's minimum, so a floor on
           the span alone leaves the text at full width inside a box collapsed to
           its padding, which then clips it. page-title carries the same rule. -->
      <div
        class="page-title"
        style="
          display: flex;
          align-items: center;
          flex: 1 999 auto;
          overflow: hidden;
          font-size: 18px;
          min-width: var(--header-title-text-min, 0px);
        "
      >
        <span
          class="page-title-text"
          style="
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            min-width: 0;
          "
          >Quarterly Planning And Review</span
        >
      </div>

      <nav class="action-nav-right">
        <div class="action-nav-scroll">
          @for (n of buttons; track n) {
            <button
              type="button"
              style="width: 40px; height: 40px"
            ></button>
          }
        </div>
      </nav>
    </div>
  `,
})
class TitleFloorHostComponent {
  readonly buttons = [1, 2, 3, 4, 5, 6];
}

const WINDOW_CONTROL_BODY_CLASSES = ['isElectron', 'isNoMac', 'isObsidianStyleHeader'];

describe('MainHeaderComponent layout', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TranslateModule.forRoot(),
        HeaderLayoutHostComponent,
        OverflowingRowHostComponent,
        WindowControlsHostComponent,
        TitleFloorHostComponent,
      ],
      providers: [
        { provide: Store, useValue: { select: () => EMPTY, dispatch: () => undefined } },
        {
          provide: TrackingPresenceService,
          useValue: { isRemoteSessionShown: signal(false) },
        },
        {
          provide: TaskService,
          useValue: {
            currentTaskId: signal(null),
            currentTask$: EMPTY,
            currentTaskProgress$: EMPTY,
          },
        },
        { provide: NavigateToTaskService, useValue: { navigate: () => undefined } },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => EMPTY }) } },
        { provide: MetricService, useValue: { getFocusSummaryForDay: () => null } },
        { provide: DateService, useValue: { todayStr: () => '2026-06-09' } },
        {
          provide: GlobalConfigService,
          useValue: { cfg: signal({ keyboard: {} }), pomodoroConfig: signal({}) },
        },
        {
          provide: FocusModeService,
          useValue: {
            isSessionRunning: signal(false),
            isSessionPaused: signal(false),
            isBreakActive: signal(false),
            isLongBreak: signal(false),
            progress: signal(0),
            timeRemaining: signal(0),
            sessionDuration: signal(0),
            mode: signal(null),
            currentCycle: signal(1),
            focusModeConfig: signal({}),
          },
        },
        { provide: SimpleCounterService, useValue: { enabledSimpleCounters$: EMPTY } },
        {
          provide: GlobalTrackingIntervalService,
          useValue: { tick$: EMPTY, todayDateStr$: of('2026-06-09') },
        },
        { provide: BannerService, useValue: { open: () => undefined } },
      ],
    }).compileComponents();
  });

  it('keeps the title readable by scrolling the actions instead (#9480)', () => {
    const fixture = TestBed.createComponent(TitleFloorHostComponent);
    document.body.appendChild(fixture.nativeElement);
    try {
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const text = host.querySelector('.page-title-text') as HTMLElement;
      const scroller = host.querySelector('.action-nav-scroll') as HTMLElement;
      const floor = parseFloat(
        getComputedStyle(host.querySelector('.wrapper') as HTMLElement).getPropertyValue(
          '--header-title-text-min',
        ),
      );

      // Precondition: the name is longer than the floor and the row is under
      // real pressure, so neither assertion below is trivially true.
      expect(floor).toBeGreaterThan(0);
      expect(text.scrollWidth).toBeGreaterThan(floor);
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);

      // The title stops yielding at the floor...
      expect(text.clientWidth).toBeGreaterThanOrEqual(floor - 1);

      // ...and what it refuses to give up comes out of the row, which scrolls
      // rather than dropping a button off an unscrollable edge.
      scroller.scrollLeft = scroller.scrollWidth;
      expect(scroller.scrollLeft).toBeGreaterThan(0);
    } finally {
      document.body.removeChild(fixture.nativeElement);
    }
  });

  it('keeps window controls outside the app header with either panel state', () => {
    // Setup inside the `try`: these body classes gate real CSS, so leaking them
    // on a throw would silently apply a 140px reserve to every later fixture.
    const panel = document.createElement('right-panel');
    try {
      document.body.appendChild(panel);
      document.body.classList.add(...WINDOW_CONTROL_BODY_CLASSES);
      const fixture = TestBed.createComponent(WindowControlsHostComponent);
      panel.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      // Window controls now have a dedicated strip above both panels.
      expect(parseFloat(getComputedStyle(host).paddingRight)).toBe(0);

      panel.classList.add('isOpen');
      expect(parseFloat(getComputedStyle(host).paddingRight)).toBe(0);
    } finally {
      document.body.classList.remove(...WINDOW_CONTROL_BODY_CLASSES);
      panel.remove();
    }
  });

  it('keeps every action reachable when the row does not fit (#9480)', () => {
    const fixture = TestBed.createComponent(OverflowingRowHostComponent);
    document.body.appendChild(fixture.nativeElement);
    try {
      fixture.detectChanges();

      const wrapper = fixture.nativeElement.querySelector('.wrapper') as HTMLElement;
      const nav = fixture.nativeElement.querySelector('.action-nav-right') as HTMLElement;
      const scroller = fixture.nativeElement.querySelector(
        '.action-nav-scroll',
      ) as HTMLElement;

      // Precondition: the row genuinely cannot fit, so this is the reported
      // case and not a trivially passing setup.
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);

      // The nav stays inside the clip edge instead of spilling past it, and the
      // actions really are scrollable rather than merely clipped.
      expect(nav.getBoundingClientRect().right).toBeLessThanOrEqual(
        wrapper.getBoundingClientRect().right + 0.5,
      );
      // The row rests at the inline start, so nothing is stranded left of
      // origin where `scrollLeft` clamps and cannot bring it back.
      expect(scroller.scrollLeft).toBe(0);
      scroller.scrollLeft = scroller.scrollWidth;
      expect(scroller.scrollLeft).toBeGreaterThan(0);
    } finally {
      document.body.removeChild(fixture.nativeElement);
    }
  });

  it('keeps the action buttons on screen when the title is long (#7477)', () => {
    const fixture = TestBed.createComponent(HeaderLayoutHostComponent);
    // Layout must be computed in the live DOM for width measurements.
    document.body.appendChild(fixture.nativeElement);
    try {
      fixture.detectChanges();

      const wrapper = fixture.nativeElement.querySelector('.wrapper') as HTMLElement;
      const title = fixture.nativeElement.querySelector('.page-title') as HTMLElement;
      const buttons = Array.from(
        fixture.nativeElement.querySelectorAll('.counters-action-group button'),
      ) as HTMLElement[];
      const lastButton = buttons[buttons.length - 1];

      // Sanity: the real stylesheet was applied, so the buttons have width.
      expect(buttons.length).toBe(4);
      expect(lastButton.getBoundingClientRect().width).toBeGreaterThan(0);

      // The title takes the squeeze and ellipsizes...
      expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);

      // ...so the trailing action button stays fully inside the header row.
      const wrapperRect = wrapper.getBoundingClientRect();
      const lastButtonRect = lastButton.getBoundingClientRect();
      expect(lastButtonRect.right).toBeLessThanOrEqual(wrapperRect.right + 0.5);

      // The clip lives on `.action-nav-scroll`, never on the nav itself, so the
      // nav keeps the ink its badges and elevation paint outside their boxes.
      const nav = fixture.nativeElement.querySelector('.action-nav-right') as HTMLElement;
      expect(getComputedStyle(nav).overflowX).toBe('visible');
    } finally {
      document.body.removeChild(fixture.nativeElement);
    }
  });
});

describe('MainHeaderComponent action placement', () => {
  let component: MainHeaderComponent;
  let fixture: ComponentFixture<MainHeaderComponent> | undefined;
  let isXs = signal(false);
  let isXxxs = signal(false);
  let appFeatures = signal(DEFAULT_GLOBAL_CONFIG.appFeatures);
  let enabledSimpleCounters: SimpleCounter[] = [];
  let isAllDataLoaded = true;
  let pluginHeaderButtons = signal<unknown[]>([]);
  let pluginSidePanelButtons = signal<unknown[]>([]);
  let currentTaskId = signal<string | null>(null);
  let isShowNotes = signal(false);
  let syncWrapperState = {
    isEnabledAndReady: false,
    syncCfg: { isEnabled: false, syncProvider: null as string | null },
    syncState: 'IN_SYNC',
    isSyncInProgress: false,
    hasNoPendingOps: true,
    isConfirmedInSync: false,
  };
  // The Ultra Tasks account engine, read by the real AccountSyncStatusService.
  let native = {
    configured: signal(false),
    unlocked: signal(false),
    phase: signal<AccountPhase>('signed-out'),
    error: signal(''),
    busy: signal(false),
    syncStage: signal<ReturnType<NativeSyncService['syncStage']>>(null),
    offline: signal(false),
    emptyAccount: signal(false),
    lastSyncedAt: signal<number | null>(null),
    lockReason: signal<'storage-unavailable' | null>(null),
    pendingChanges: signal(0),
    verifiedPass: signal(1),
    quotaBlocked: signal(false),
    timedOut: signal(false),
    dataChoice: signal<AccountDataChoice | null>(null),
    accountIdentity: signal<{ email: string; id: string } | null>(null),
  };
  let accountActions: jasmine.SpyObj<AccountSyncActionsService>;

  const configureTestBed = (): void => {
    const cfg = {
      ...DEFAULT_GLOBAL_CONFIG,
      appFeatures: appFeatures(),
    };

    TestBed.configureTestingModule({
      imports: [MainHeaderComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: ElementRef,
          useValue: {
            nativeElement: {
              querySelector: () => null,
            },
          },
        },
        { provide: ProjectService, useValue: { getByIdOnce$: () => of(null) } },
        {
          provide: LayoutService,
          useValue: {
            isXs,
            isXxxs,
            isShowMobileBottomNav: isXs,
            isShowIssuePanel: signal(false),
            isShowNotes,
            isShowPluginPanel: signal(false),
            activePluginId: signal(null),
          },
        },
        {
          provide: PluginBridgeService,
          useValue: {
            headerButtons: pluginHeaderButtons,
            workContextHeaderButtons: signal([]),
            sidePanelButtons: pluginSidePanelButtons,
          },
        },
        {
          provide: TaskService,
          useValue: {
            currentTaskParentOrCurrent$: of(null),
            currentTask$: of(null),
            currentTaskId,
          },
        },
        {
          provide: WorkContextService,
          useValue: {
            activeWorkContextId$: of(null),
            undoneTasks$: of([]),
          },
        },
        {
          provide: SimpleCounterService,
          useValue: { enabledSimpleCounters$: of(enabledSimpleCounters) },
        },
        {
          provide: SyncWrapperService,
          useValue: {
            sync: jasmine.createSpy('sync'),
            isEnabledAndReady$: of(syncWrapperState.isEnabledAndReady),
            syncCfg$: of(syncWrapperState.syncCfg),
            syncState$: of(syncWrapperState.syncState),
            isSyncInProgress$: of(syncWrapperState.isSyncInProgress),
            hasNoPendingOps$: of(syncWrapperState.hasNoPendingOps),
            superSyncIsConfirmedInSync$: of(syncWrapperState.isConfirmedInSync),
          },
        },
        {
          provide: SnackService,
          useValue: {
            open: jasmine.createSpy('open'),
            hasPendingPersistentAction: jasmine.createSpy('hasPendingPersistentAction'),
          },
        },
        { provide: Router, useValue: { events: EMPTY } },
        { provide: NativeSyncService, useValue: native },
        { provide: AccountSyncActionsService, useValue: accountActions },
        {
          provide: DateTimeFormatService,
          useValue: { formatTime: () => '14:30', formatDate: () => '17/11/2026' },
        },
        {
          provide: GlobalConfigService,
          useValue: {
            cfg$: of(cfg),
            cfg: signal(cfg),
            appFeatures,
            misc: signal({ isVerticalActionBar: false }),
          },
        },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        {
          provide: Store,
          useValue: { dispatch: jasmine.createSpy('dispatch'), select: () => EMPTY },
        },
        {
          provide: TrackingPresenceService,
          useValue: { isRemoteSessionShown: signal(false) },
        },
        {
          provide: DataInitStateService,
          useValue: { isAllDataLoadedInitially$: isAllDataLoaded ? of(true) : EMPTY },
        },
        { provide: MetricService, useValue: { getFocusSummaryForDay: () => null } },
        { provide: DateService, useValue: { todayStr: () => '2026-06-09' } },
        {
          provide: FocusModeService,
          useValue: {
            isSessionRunning: signal(false),
            isSessionPaused: signal(false),
            isBreakActive: signal(false),
          },
        },
        // `createComponent()` builds the component outside a component
        // injector, where no host element exists. The specs that use it only
        // read placement rules, so an unattached element is enough.
        { provide: ElementRef, useValue: new ElementRef(document.createElement('div')) },
      ],
    }).overrideComponent(MainHeaderComponent, {
      set: {
        // NgTemplateOutlet is real, not stubbed: the sync button is mounted
        // through it, and a stubbed outlet would leave the sync slot empty.
        imports: [TranslatePipe, NgTemplateOutlet],
        schemas: [NO_ERRORS_SCHEMA],
      },
    });
  };

  const createComponent = (): MainHeaderComponent => {
    configureTestBed();
    return runInInjectionContext(TestBed.inject(EnvironmentInjector), () => {
      return new MainHeaderComponent();
    });
  };

  beforeEach(() => {
    isXs = signal(false);
    isXxxs = signal(false);
    appFeatures = signal(DEFAULT_GLOBAL_CONFIG.appFeatures);
    enabledSimpleCounters = [];
    isAllDataLoaded = true;
    pluginHeaderButtons = signal<unknown[]>([]);
    pluginSidePanelButtons = signal<unknown[]>([]);
    currentTaskId = signal<string | null>(null);
    isShowNotes = signal(false);
    syncWrapperState = {
      isEnabledAndReady: false,
      syncCfg: { isEnabled: false, syncProvider: null },
      syncState: 'IN_SYNC',
      isSyncInProgress: false,
      hasNoPendingOps: true,
      isConfirmedInSync: false,
    };
    native = {
      configured: signal(false),
      unlocked: signal(false),
      phase: signal<AccountPhase>('signed-out'),
      error: signal(''),
      busy: signal(false),
      syncStage: signal<ReturnType<NativeSyncService['syncStage']>>(null),
      offline: signal(false),
      emptyAccount: signal(false),
      lastSyncedAt: signal<number | null>(null),
      lockReason: signal<'storage-unavailable' | null>(null),
      pendingChanges: signal(0),
      verifiedPass: signal(1),
      quotaBlocked: signal(false),
      timedOut: signal(false),
      dataChoice: signal<AccountDataChoice | null>(null),
      accountIdentity: signal<{ email: string; id: string } | null>(null),
    };
    accountActions = jasmine.createSpyObj('AccountSyncActionsService', [
      'run',
      'syncNow',
      'openAccount',
    ]);
    accountActions.run.and.resolveTo();
  });

  afterEach(() => {
    component?.ngOnDestroy();
    fixture?.destroy();
  });

  it('keeps the focus mode entry visible on narrow mobile screens (#8157)', () => {
    isXs = signal(true);
    isXxxs = signal(true);
    appFeatures = signal({
      ...DEFAULT_GLOBAL_CONFIG.appFeatures,
      isFocusModeEnabled: true,
    });

    component = createComponent();

    // The add button lives in the bottom nav's FAB on mobile, not the header.
    expect(component.hasBottomNav()).toBe(true);
    expect(component.isFocusModeEnabled()).toBe(true);
  });

  it('hides the focus button when the app feature is disabled', () => {
    appFeatures = signal({
      ...DEFAULT_GLOBAL_CONFIG.appFeatures,
      isFocusModeEnabled: false,
    });

    component = createComponent();

    expect(component.isFocusModeEnabled()).toBe(false);
  });

  // These mount the real component into the live DOM at a fixed width and let
  // the browser lay it out. Nothing here fakes a width any more: the fit adds
  // the row up from how many buttons each action contributes, and those counts
  // come from the same stubbed services production reads, so the only input the
  // test controls is how much room the header gets. Earlier versions injected a
  // width per slot because the fit measured them — and every one of the bugs
  // #9480 went through was that injected number disagreeing with the CSS.
  let box: HTMLElement | undefined;

  const mountAtWidth = async (width: number): Promise<HTMLElement> => {
    configureTestBed();
    fixture = TestBed.createComponent(MainHeaderComponent);
    const host = fixture.nativeElement as HTMLElement;
    box = document.createElement('div');
    box.style.width = `${width}px`;
    document.body.appendChild(box);
    box.appendChild(host);
    await settle();
    return host;
  };

  /**
   * Let the fit settle. It is a `computed()`, so there is nothing to wait out —
   * only the width that feeds it, which arrives from a ResizeObserver. The
   * reflow this replaced needed twelve turns of a 20ms timer: one per demotable
   * action, plus the 120ms a widening spent waiting before it dared re-offer
   * anything.
   */
  const settle = async (): Promise<void> => {
    // Two frames, not a sleep: ResizeObserver callbacks are delivered after
    // layout and before paint, so a frame having passed is a guarantee rather
    // than a guess — and a slow CI box cannot turn a timing assumption into a
    // failure.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    TestBed.inject(ApplicationRef).tick();
    await fixture!.whenStable();
  };

  afterEach(() => {
    box?.remove();
    box = undefined;
  });

  it('leaves the bottom nav its own actions, below 600px', async () => {
    // One action, one home. The phone drawer lists the plugin side-panel
    // buttons and the three desktop panel toggles, so the header must not
    // render them as well -- rendering both put the same plugin button in two
    // places on a phone at once. The other end of the rule (a header slot
    // hidden without the menu listing it) is pinned by
    // `magic-nav-config.service.panels.spec`.
    const btn = { label: 'x', icon: 'x', onClick: () => {} };
    isXs = signal(true);
    pluginSidePanelButtons = signal<unknown[]>([btn]);

    const host = await mountAtWidth(404);

    expect(host.querySelector('plugin-side-panel-btns')).toBeFalsy();
    expect(host.querySelector('desktop-panel-buttons')).toBeFalsy();
  });

  it('keeps every action in the row above 600px', async () => {
    // The complement of the rule above: with the bottom nav gone, the header is
    // where all three live again.
    const btn = { label: 'x', icon: 'x', onClick: () => {} };
    pluginSidePanelButtons = signal<unknown[]>([btn]);

    const host = await mountAtWidth(1400);

    expect(host.querySelector('plugin-side-panel-btns')).toBeTruthy();
    expect(host.querySelector('desktop-panel-buttons')).toBeTruthy();
    // Quick capture is not a header action: the inline add rows, the shortcut
    // and the bottom nav's FAB are its entry points.
    expect(host.querySelector('.tour-addBtn')).toBeFalsy();
  });

  it('scrolls the actions and never the nav, at any width (#9480)', async () => {
    // The row is a scroll container unconditionally -- there is no width at
    // which an action can run off an edge nothing can scroll back, which is what
    // the reporter asked for: "scrollable or otherwise accessible".
    //
    // The clip lives on the inner box, never on the nav, so the nav keeps the
    // ink its badges and elevation paint outside their boxes. 1400px is the case
    // that regressed once: the scroller used to be `display: contents` -- not a
    // box at all -- until a floor engaged.
    const host = await mountAtWidth(1400);
    const nav = host.querySelector('nav.action-nav-right') as HTMLElement;
    const scroller = host.querySelector('.action-nav-scroll') as HTMLElement;

    expect(getComputedStyle(scroller).overflowX).toBe('auto');
    expect(getComputedStyle(nav).overflowX).toBe('visible');
  });

  it('costs the row nothing for the ink its clip buys back', async () => {
    // The scroller pads its block axis so badges, the active-panel underline
    // and the play button's elevation still paint once the box clips, and
    // cancels that padding with an equal negative margin so the row's own
    // height is untouched. The inline END is deliberately unpadded: cancelling
    // padding there needs a negative end margin, which would let this box paint
    // outside the header's own edge.
    const host = await mountAtWidth(1400);
    const scroller = host.querySelector('.action-nav-scroll') as HTMLElement;
    const cs = getComputedStyle(scroller);

    expect(parseFloat(cs.paddingBlockStart) + parseFloat(cs.marginBlockStart)).toBe(0);
    expect(parseFloat(cs.paddingBlockEnd) + parseFloat(cs.marginBlockEnd)).toBe(0);
    expect(parseFloat(cs.paddingInlineStart) + parseFloat(cs.marginInlineStart)).toBe(0);
    expect(parseFloat(cs.paddingInlineEnd)).toBe(0);
    expect(parseFloat(cs.marginInlineEnd)).toBe(0);
  });

  // The reveal rules: the row keeps whatever scroll it was left with, so the
  // two moments that MAKE an off-screen control the relevant one scroll it
  // back on screen — a tracking change reveals the play button at the start,
  // a panel open reveals the toggle that closes it at the end. The real
  // stubbed-out buttons render no width here, so the overflow the reveal
  // reacts to is faked onto the scroller and the scroll itself is spied.
  const fakeOverflowAndSpy = (host: HTMLElement): jasmine.Spy => {
    const scroller = host.querySelector('.action-nav-scroll') as HTMLElement;
    Object.defineProperty(scroller, 'scrollWidth', { value: 500, configurable: true });
    Object.defineProperty(scroller, 'clientWidth', { value: 200, configurable: true });
    return spyOn(scroller, 'scrollTo');
  };

  it('returns the row to its start when tracking starts', async () => {
    // A running timer's pause control behind the start edge is the worst
    // hidden action the row can have: the start fade may land on the group
    // gap and say nothing at all.
    const host = await mountAtWidth(1400);
    const scrollTo = fakeOverflowAndSpy(host);

    currentTaskId.set('task-1');
    await settle();

    expect(scrollTo).toHaveBeenCalledWith(jasmine.objectContaining({ left: 0 }));
  });

  it('keeps the toggle that closes a panel on screen when it opens', async () => {
    // Opening a panel shrinks the row, which pushes the very button just
    // clicked — last in DOM order — behind the trailing edge.
    const host = await mountAtWidth(1400);
    const scrollTo = fakeOverflowAndSpy(host);

    isShowNotes.set(true);
    await settle();

    expect(scrollTo).toHaveBeenCalledWith(jasmine.objectContaining({ left: 300 }));
  });

  it('returns the row to rest when the panel closes', async () => {
    const host = await mountAtWidth(1400);
    const scrollTo = fakeOverflowAndSpy(host);

    isShowNotes.set(true);
    await settle();
    scrollTo.calls.reset();

    isShowNotes.set(false);
    await settle();

    expect(scrollTo).toHaveBeenCalledWith(jasmine.objectContaining({ left: 0 }));
  });

  it('leaves the row alone when the bottom nav owns the panel toggles', async () => {
    // Below 600px the panel opens as a bottom sheet and its toggles live in
    // the bottom nav — there is nothing at the row's end to reveal.
    isXs = signal(true);
    const host = await mountAtWidth(404);
    const scrollTo = fakeOverflowAndSpy(host);

    isShowNotes.set(true);
    await settle();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not move the row for the boot state', async () => {
    // A panel restored open (or a task already tracking) at boot is not a
    // user action; the row must come up at rest, not mid-reveal.
    currentTaskId = signal<string | null>('task-1');
    isShowNotes = signal(true);
    const host = await mountAtWidth(1400);
    const scrollTo = fakeOverflowAndSpy(host);

    // A boot-time reveal would fire during mount, before the spy exists, and
    // against real geometry it scrolls nothing — what it leaves behind is a
    // live 400ms pin. Resize the SCROLLER itself (its box is content-sized,
    // so resizing the host box around it does not move it) to make the
    // ResizeObserver re-apply that pin against the faked overflow, where the
    // spy catches it; without this the test passes even with the first-run
    // guard removed.
    const scroller = host.querySelector('.action-nav-scroll') as HTMLElement;
    scroller.style.width = '150px';
    await settle();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  // --- Collapsed counters below 600px -------------------------------------
  // Counters are the one group the app does not bound -- a user may define any
  // number -- so on a phone they are the only action that can push the row into
  // a long scroll on its own. Above the breakpoint they stay inline, because the
  // readout on the button face is what a counter is for.

  const counter = (id: string, over: Partial<SimpleCounter> = {}): SimpleCounter => ({
    id,
    title: id,
    isEnabled: true,
    icon: null,
    type: SimpleCounterType.ClickCounter,
    countOnDay: {},
    isOn: false,
    ...over,
  });

  it('collapses the counters behind one trigger below 600px', async () => {
    isXs = signal(true);
    enabledSimpleCounters = [counter('a'), counter('b')];

    const host = await mountAtWidth(404);

    // Not inline...
    expect(
      host.querySelectorAll('.counters-action-group simple-counter-button').length,
    ).toBe(0);
    // ...but all of them still mounted, inside the tray. They own their
    // countdown-completion subscription, so a counter that existed only while
    // the tray was open would stop firing reminders.
    expect(
      host.querySelectorAll('#mobile-simple-counter-menu simple-counter-button').length,
    ).toBe(2);
    // Outside the scroller, or `overflow-x: auto` would clip the tray to the
    // row's own height and the trigger would scroll away from a running counter.
    const wrapper = host.querySelector('.mobile-dropdown-wrapper');
    expect(wrapper).toBeTruthy();
    expect(host.querySelector('.action-nav-scroll')!.contains(wrapper)).toBe(false);
  });

  it('keeps the counters inline above 600px', async () => {
    enabledSimpleCounters = [counter('a'), counter('b')];

    const host = await mountAtWidth(1400);

    expect(
      host.querySelectorAll('.counters-action-group simple-counter-button').length,
    ).toBe(2);
    expect(host.querySelector('.mobile-dropdown-wrapper')).toBeFalsy();
  });

  it('offers no trigger when every counter hides its button', async () => {
    // A trigger opening an empty tray is worse than no trigger: `length` alone
    // would have offered one.
    isXs = signal(true);
    enabledSimpleCounters = [counter('a', { isHideButton: true })];

    const host = await mountAtWidth(404);

    expect(host.querySelector('.mobile-dropdown-wrapper')).toBeFalsy();
  });

  it('does not leave the tray open behind a trigger that is gone', async () => {
    // Widening removes the trigger, so the open flag must not outlive it --
    // otherwise the tray springs open by itself the next time the window
    // narrows, with nothing on screen to close it.
    isXs = signal(true);
    enabledSimpleCounters = [counter('a')];

    await mountAtWidth(404);
    fixture!.componentInstance.isShowSimpleCounterBtnsDropdown.set(true);
    expect(fixture!.componentInstance.isShowSimpleCounterBtnsDropdown()).toBe(true);

    isXs.set(false);
    await settle();
    expect(fixture!.componentInstance.hasCounterDropdown()).toBe(false);

    isXs.set(true);
    await settle();
    expect(fixture!.componentInstance.isShowSimpleCounterBtnsDropdown()).toBe(false);
  });

  it('accents the trigger while a collapsed counter is running', async () => {
    // The trigger is the only thing on screen that can say a counter is still
    // going once they are behind it.
    isXs = signal(true);
    enabledSimpleCounters = [counter('a', { isOn: true })];

    await mountAtWidth(404);

    expect(fixture!.componentInstance.isAnyCounterRunning()).toBe(true);
  });

  describe('sync button state', () => {
    // isOnline$ starts from navigator.onLine, which is false in a sandbox
    // without a network interface. Real time, not fakeAsync: the debounce timer
    // runs in the zone of whichever spec subscribed to the shared stream first.
    beforeEach(async () => {
      // Subscribe first: the first subscriber adds the event listeners.
      const isBackOnline = firstValueFrom(isOnline$.pipe(filter(Boolean)));
      window.dispatchEvent(new Event('online'));
      await isBackOnline;
    });

    const readySync = (patch: Partial<typeof syncWrapperState> = {}): void => {
      syncWrapperState = {
        ...syncWrapperState,
        isEnabledAndReady: true,
        syncCfg: { isEnabled: true, syncProvider: SyncProviderId.WebDAV },
        ...patch,
      };
    };

    it('reports a local upload until the remote was checked', () => {
      readySync({ hasNoPendingOps: true, isConfirmedInSync: false });

      component = createComponent();

      expect(component.syncConfirmation()).toBe('local');
    });

    it('reports a remote-confirmed upload', () => {
      readySync({ hasNoPendingOps: true, isConfirmedInSync: true });

      component = createComponent();

      expect(component.syncConfirmation()).toBe('remote');
    });

    it('reports no upload state while local changes wait for upload', () => {
      readySync({ hasNoPendingOps: false });

      component = createComponent();

      expect(component.syncConfirmation()).toBeNull();
    });

    it('reports no upload state while sync is not ready', () => {
      component = createComponent();

      expect(component.syncConfirmation()).toBeNull();
    });

    it('names a recent remote check in the tooltip', () => {
      readySync({ hasNoPendingOps: true, isConfirmedInSync: true });

      component = createComponent();

      expect(component.syncTooltip()).toBe(T.MH.SYNC_STATE.IN_SYNC_CONFIRMED);
    });

    it('keeps the provider error wording, which an E2E pins as the button name', async () => {
      readySync({ syncState: 'ERROR' });

      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')!.getAttribute('aria-label')).toBe(
        T.MH.SYNC_STATE.ERROR,
      );
    });

    it('names a provider that needs reconnecting by what to do, no longer "Set up sync"', () => {
      syncWrapperState = {
        ...syncWrapperState,
        isEnabledAndReady: false,
        syncCfg: { isEnabled: true, syncProvider: SyncProviderId.WebDAV },
      };

      component = createComponent();

      expect(component.syncTooltip()).toBe(T.ACCOUNT_STATUS.PROVIDER_ATTENTION);
    });

    it('keeps the plain in-sync tooltip until the remote was checked', () => {
      readySync({ hasNoPendingOps: true, isConfirmedInSync: false });

      component = createComponent();

      expect(component.syncTooltip()).toBe(T.MH.SYNC_STATE.IN_SYNC);
    });

    it('shows the in-sync state as one icon, with nothing drawn over it (#10427)', async () => {
      readySync({ hasNoPendingOps: true });

      const host = await mountAtWidth(1200);
      const icons = host.querySelectorAll<HTMLElement & { svgIcon?: string }>(
        'button.sync-btn mat-icon',
      );

      expect(icons.length).toBe(1);
      // MatIcon is stubbed out here (NO_ERRORS_SCHEMA), so the binding lands
      // as a plain property on the element.
      expect(icons[0].svgIcon).toBe('sync_done');
      expect(icons[0].textContent?.trim()).toBe('');
    });

    it('hides the sync icon on a phone until sync is set up', async () => {
      isXs = signal(true);

      const host = await mountAtWidth(404);

      expect(host.querySelector('button.sync-btn')).toBeFalsy();
    });

    it('shows the sync icon on a phone once sync is set up, so errors stay visible', async () => {
      readySync({ syncState: 'ERROR' });
      isXs = signal(true);

      const host = await mountAtWidth(404);

      expect(host.querySelector('button.sync-btn')).toBeTruthy();
    });

    it('hides the sync icon on a desktop until sync is set up', async () => {
      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')).toBeFalsy();
    });

    // A token that needs re-authorising is "chosen but not ready": the icon is
    // the way to fix it, so it must not depend on readiness.
    const chosenButNotReady = (): void => {
      syncWrapperState = {
        ...syncWrapperState,
        isEnabledAndReady: false,
        syncCfg: { isEnabled: true, syncProvider: SyncProviderId.Dropbox },
      };
    };

    it('keeps the sync icon on a desktop when a provider is chosen but not ready', async () => {
      chosenButNotReady();

      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')).toBeTruthy();
    });

    it('keeps the sync icon on a phone when a provider is chosen but not ready', async () => {
      chosenButNotReady();
      isXs = signal(true);

      const host = await mountAtWidth(404);

      expect(host.querySelector('button.sync-btn')).toBeTruthy();
    });

    it('hides the sync icon when sync is switched off, even if a provider is remembered', async () => {
      syncWrapperState = {
        ...syncWrapperState,
        syncCfg: { isEnabled: false, syncProvider: SyncProviderId.WebDAV },
      };

      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')).toBeFalsy();
    });

    it('shows the sync icon on a desktop once sync is set up', async () => {
      readySync();

      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')).toBeTruthy();
    });

    it('hides the sync icon when the app feature is switched off, even with sync set up', async () => {
      readySync();
      appFeatures = signal({
        ...DEFAULT_GLOBAL_CONFIG.appFeatures,
        isSyncIconEnabled: false,
      });

      const host = await mountAtWidth(1200);

      expect(host.querySelector('button.sync-btn')).toBeFalsy();
    });

    it('shows the plain sync ring while local changes wait for upload', () => {
      readySync({ hasNoPendingOps: false });

      component = createComponent();

      expect(component.syncIcon()).toBe('sync_ring');
      expect(component.isSyncIconSpinning()).toBe(false);
    });

    it('spins the sync glyph while syncing, even with nothing left to upload', () => {
      readySync({ isSyncInProgress: true, hasNoPendingOps: true });

      component = createComponent();

      expect(component.syncIcon()).toBe('sync_ring');
      expect(component.isSyncIconSpinning()).toBe(true);
    });

    it('lets an error win over syncing, and never spins the error glyph', () => {
      readySync({ syncState: 'ERROR', isSyncInProgress: true });

      component = createComponent();

      expect(component.syncIcon()).toBe('sync_error');
      expect(component.isSyncIconSpinning()).toBe(false);
    });

    it('shows the crossed-out sync ring while sync is not ready', () => {
      component = createComponent();

      expect(component.syncIcon()).toBe('sync_off');
    });

    describe('with an Ultra Tasks account', () => {
      const connect = (phase: AccountPhase = 'synced'): void => {
        native.configured.set(true);
        native.unlocked.set(phase !== 'locked' && phase !== 'reauth');
        native.phase.set(phase);
        if (phase === 'synced') native.lastSyncedAt.set(Date.now());
      };
      const withPreference = (isSyncIconEnabled: boolean): void => {
        appFeatures = signal({
          ...DEFAULT_GLOBAL_CONFIG.appFeatures,
          isSyncIconEnabled,
        });
      };
      const button = (host: HTMLElement): HTMLButtonElement | null =>
        host.querySelector<HTMLButtonElement>('button.sync-btn');
      const liveRegion = (host: HTMLElement): HTMLElement | null =>
        host.querySelector<HTMLElement>('button.sync-btn + [role="status"]');

      it('shows the button for a connected account with no legacy provider, on every width', async () => {
        connect();

        expect(button(await mountAtWidth(1200))).toBeTruthy();
        box?.remove();
        fixture?.destroy();

        TestBed.resetTestingModule();
        connect();
        isXs = signal(true);
        expect(button(await mountAtWidth(404))).toBeTruthy();
      });

      it('keeps the button for an account that is locked, offline or signed out by the server', async () => {
        for (const phase of ['locked', 'reauth'] as const) {
          TestBed.resetTestingModule();
          native.configured.set(true);
          native.unlocked.set(false);
          native.phase.set(phase);
          const host = await mountAtWidth(1200);
          expect(button(host)).withContext(phase).toBeTruthy();
          box?.remove();
          fixture?.destroy();
        }
      });

      it('names the state and the last sync, so the icon is never the only cue', async () => {
        connect();
        native.lastSyncedAt.set(Date.now());

        const host = await mountAtWidth(1200);

        const label = button(host)!.getAttribute('aria-label')!;
        expect(label).toContain(T.ACCOUNT_STATUS.UP_TO_DATE);
        expect(label).toContain(T.ACCOUNT_STATUS.LAST_SYNCED);
      });

      it('names a locked account by what to do, not by an icon', async () => {
        connect('locked');

        const host = await mountAtWidth(1200);

        expect(button(host)!.getAttribute('aria-label')).toBe(T.ACCOUNT_STATUS.LOCKED);
        expect(button(host)!.querySelector('mat-icon')!.textContent!.trim()).toBe('lock');
        expect(button(host)!.classList).toContain('is-attention');
      });

      it('marks a failed sync', async () => {
        connect();
        native.error.set('NATIVE_SYNC.ERROR_SYNC');

        const host = await mountAtWidth(1200);

        expect(button(host)!.classList).toContain('is-error');
        expect(
          button(host)!.querySelector<HTMLElement & { svgIcon?: string }>('mat-icon')!
            .svgIcon,
        ).toBe('sync_error');
      });

      it('marks offline without calling it a problem that needs the user', async () => {
        connect();
        native.offline.set(true);

        const host = await mountAtWidth(1200);

        expect(button(host)!.classList).toContain('is-offline');
        expect(button(host)!.classList).not.toContain('is-attention');
        expect(button(host)!.getAttribute('aria-label')).toContain(
          T.ACCOUNT_STATUS.OFFLINE,
        );
      });

      it('spins the ring while syncing, and says so', async () => {
        connect('syncing');

        const host = await mountAtWidth(1200);

        expect(button(host)!.classList).toContain('is-in-progress');
        expect(host.querySelector('button.sync-btn mat-icon.spin')).toBeTruthy();
      });

      it('exposes the up-to-date state to the E2E sync helpers as a remote confirmation', () => {
        connect();
        component = createComponent();
        expect(component.syncConfirmation()).toBe('remote');

        native.pendingChanges.set(1);
        expect(component.syncConfirmation()).toBeNull();
        expect(component.isSyncIconSpinning()).toBeFalse();

        native.phase.set('syncing');
        expect(component.syncConfirmation()).toBeNull();
      });

      describe('the "Sync button" preference', () => {
        it('hides a calm, healthy account', async () => {
          connect();
          withPreference(false);

          expect(button(await mountAtWidth(1200))).toBeFalsy();
        });

        it('still hides an account that is only offline: it resolves by itself', async () => {
          withPreference(false);
          connect();
          native.offline.set(true);

          expect(button(await mountAtWidth(1200))).toBeFalsy();
        });

        for (const phase of ['locked', 'reauth', 'choose-data'] as const) {
          it(`never hides an account that is "${phase}", whatever it says`, async () => {
            withPreference(false);
            connect(phase);

            expect(button(await mountAtWidth(1200)))
              .withContext(phase)
              .toBeTruthy();
          });
        }

        it('never hides a failed sync', async () => {
          withPreference(false);
          connect();
          native.error.set('NATIVE_SYNC.ERROR_SYNC');

          expect(button(await mountAtWidth(1200))).toBeTruthy();
        });

        it('never hides a legacy provider that needs reconnecting', async () => {
          withPreference(false);
          chosenButNotReady();

          expect(button(await mountAtWidth(1200))).toBeTruthy();
        });

        it('still hides a healthy legacy provider', async () => {
          withPreference(false);
          readySync();

          expect(button(await mountAtWidth(1200))).toBeFalsy();
        });

        it('shows nothing, preference or not, while nothing is configured', async () => {
          withPreference(true);

          expect(button(await mountAtWidth(1200))).toBeFalsy();
        });
      });

      describe('clicking', () => {
        it('syncs the account, once, and never the legacy provider', () => {
          connect();
          component = createComponent();
          const legacy = TestBed.inject(
            SyncWrapperService,
          ) as jasmine.SpyObj<SyncWrapperService>;

          component.onSyncButtonClick();

          expect(accountActions.run).toHaveBeenCalledOnceWith(component.accountStatus());
          expect(component.accountStatus().action).toBe('sync');
          expect(legacy.sync).not.toHaveBeenCalled();
        });

        it('hands every other account state to its own action: unlock, sign in, finish connecting', () => {
          component = createComponent();
          for (const [phase, action] of [
            ['locked', 'unlock'],
            ['reauth', 'sign-in'],
            ['choose-data', 'choose-data'],
          ] as const) {
            accountActions.run.calls.reset();
            connect(phase);

            component.onSyncButtonClick();

            expect(accountActions.run).toHaveBeenCalledTimes(1);
            expect(accountActions.run.calls.mostRecent().args[0]?.action).toBe(action);
          }
        });

        it('keeps the legacy provider exactly as it was: sync when ready', () => {
          readySync();
          component = createComponent();
          const legacy = TestBed.inject(
            SyncWrapperService,
          ) as jasmine.SpyObj<SyncWrapperService>;
          legacy.sync.and.resolveTo(SyncStatus.InSync);

          component.onSyncButtonClick();

          expect(legacy.sync).toHaveBeenCalledOnceWith(true);
          expect(accountActions.run).not.toHaveBeenCalled();
        });

        it('keeps the legacy provider exactly as it was: the setup dialog when not ready', () => {
          chosenButNotReady();
          component = createComponent();
          const legacy = TestBed.inject(
            SyncWrapperService,
          ) as jasmine.SpyObj<SyncWrapperService>;
          const setup = spyOn(component, 'setupSync').and.resolveTo();

          component.onSyncButtonClick();

          expect(setup).toHaveBeenCalledTimes(1);
          expect(legacy.sync).not.toHaveBeenCalled();
          expect(accountActions.run).not.toHaveBeenCalled();
        });
      });

      describe('the polite live region', () => {
        it('is there, visually hidden, and says nothing at first render', async () => {
          connect();

          const region = liveRegion(await mountAtWidth(1200))!;

          expect(region.getAttribute('aria-live')).toBe('polite');
          expect(region.classList).toContain('cdk-visually-hidden');
          expect(region.textContent!.trim()).toBe('');
        });

        it('announces a state that needs the user, then the recovery from it', async () => {
          connect();
          const host = await mountAtWidth(1200);

          native.phase.set('locked');
          native.unlocked.set(false);
          await settle();
          expect(liveRegion(host)!.textContent!.trim()).toBe(T.ACCOUNT_STATUS.LOCKED);

          native.unlocked.set(true);
          native.phase.set('synced');
          await settle();
          expect(liveRegion(host)!.textContent!.trim()).toBe(T.ACCOUNT_STATUS.UP_TO_DATE);
        });

        it('stays silent through the routine sync that runs every minute', async () => {
          connect();
          const host = await mountAtWidth(1200);

          native.phase.set('syncing');
          await settle();
          native.phase.set('synced');
          await settle();

          expect(liveRegion(host)!.textContent!.trim()).toBe('');
        });
      });
    });
  });

  it('keeps a persistent recovery action instead of showing routine sync success', async () => {
    component = createComponent();
    const syncWrapperService = TestBed.inject(
      SyncWrapperService,
    ) as jasmine.SpyObj<SyncWrapperService>;
    const snackService = TestBed.inject(SnackService) as jasmine.SpyObj<SnackService>;
    syncWrapperService.sync.and.resolveTo(SyncStatus.UpdateRemote);
    snackService.hasPendingPersistentAction.and.returnValue(true);

    component.sync();
    await Promise.resolve();

    expect(snackService.open).not.toHaveBeenCalled();
  });
});
