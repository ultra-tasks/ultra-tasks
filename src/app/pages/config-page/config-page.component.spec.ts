import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ConfigPageComponent } from './config-page.component';
import { SyncConfigService } from '../../imex/sync/sync-config.service';
import { SnackService } from '../../core/snack/snack.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { GlobalConfigService } from '../../features/config/global-config.service';
import {
  NEW_INSTALL_APP_FEATURES,
  NEW_INSTALL_IDLE_CONFIG,
} from '../../features/config/new-install-config.const';
import {
  AppFeaturesConfig,
  IdleConfig,
  ConfigFormSection,
} from '../../features/config/global-config.model';
import { ActivatedRoute, Router } from '@angular/router';
import { PluginBridgeService } from '../../plugins/plugin-bridge.service';
import { BuiltInPluginService } from '../../plugins/built-in-plugin.service';
import { EMPTY, of } from 'rxjs';
import { signal } from '@angular/core';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { ShareService } from '../../core/share/share.service';
import { MatDialog, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { TranslateService } from '@ngx-translate/core';
import { LocalBackupService } from '../../imex/local-backup/local-backup.service';
import { StoragePersistenceService } from '../../imex/storage-persistence/storage-persistence.service';
import { IS_ANDROID_WEB_VIEW_TOKEN } from '../../util/is-android-web-view';
import { T } from '../../t.const';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ConfigSectionComponent } from '../../features/config/config-section/config-section.component';
import { CollapsibleComponent } from '../../ui/collapsible/collapsible.component';
import { WorkContextService } from '../../features/work-context/work-context.service';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { FocusModeLocalSettingsService } from '../../features/config/focus-mode-local-settings.service';

describe('ConfigPageComponent', () => {
  let component: ConfigPageComponent;
  let fixture: ComponentFixture<ConfigPageComponent>;
  let mockSyncWrapperService: jasmine.SpyObj<SyncWrapperService>;
  let mockMatDialog: jasmine.SpyObj<MatDialog>;
  let mockProviderManager: jasmine.SpyObj<SyncProviderManager>;
  let mockLocalBackupService: jasmine.SpyObj<LocalBackupService>;

  const setup = async (
    isAndroidWebView: boolean = false,
    lastBackupTime: number | null = null,
    isRenderSections: boolean = false,
    queryParams: Record<string, string> = {},
    layout: { isXs?: boolean; dialogRef?: unknown } = {},
  ): Promise<void> => {
    const mockSyncConfigService = jasmine.createSpyObj(
      'SyncConfigService',
      ['updateSettingsFromForm'],
      { syncSettingsForm$: of({}) },
    );
    mockSyncConfigService.updateSettingsFromForm.and.returnValue(Promise.resolve());

    mockSyncWrapperService = jasmine.createSpyObj('SyncWrapperService', ['sync']);
    mockMatDialog = jasmine.createSpyObj('MatDialog', ['open', 'getDialogById']);
    mockProviderManager = jasmine.createSpyObj(
      'SyncProviderManager',
      ['getProviderById'],
      {
        currentProviderPrivateCfg$: of(null),
      },
    );
    mockProviderManager.getProviderById.and.returnValue(Promise.resolve(undefined));
    mockLocalBackupService = jasmine.createSpyObj('LocalBackupService', [
      'restoreLatestMobileBackupFromSettings',
      'getLastBackupTime',
    ]);
    mockLocalBackupService.restoreLatestMobileBackupFromSettings.and.resolveTo();
    mockLocalBackupService.getLastBackupTime.and.returnValue(lastBackupTime);

    const mockTranslateService = jasmine.createSpyObj('TranslateService', ['instant']);
    // Mirror real ngx-translate: return the key (with params ignored) so the
    // "Last backup" line is a deterministic, non-empty string.
    mockTranslateService.instant.and.callFake((key: string) => key);
    mockTranslateService.onLangChange = EMPTY;

    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule],
      providers: [
        { provide: LayoutService, useValue: { isXs: signal(layout.isXs ?? false) } },
        ...(layout.dialogRef
          ? [{ provide: MatDialogRef, useValue: layout.dialogRef }]
          : []),
        {
          provide: DateTimeFormatService,
          useValue: {
            formatDate: () => '18/11/2026',
            formatTime: () => '14:30',
            taskDateDisplay: () => ({
              dateStyle: 'numeric',
              showWeekdays: false,
              locale: 'en-GB',
              textLocale: 'en',
            }),
          },
        },
        { provide: WorkContextService, useValue: { onWorkContextChange$: EMPTY } },
        { provide: SyncConfigService, useValue: mockSyncConfigService },
        { provide: IS_ANDROID_WEB_VIEW_TOKEN, useValue: isAndroidWebView },
        {
          provide: SnackService,
          useValue: jasmine.createSpyObj('SnackService', ['open']),
        },
        { provide: SyncProviderManager, useValue: mockProviderManager },
        {
          provide: GlobalConfigService,
          useValue: jasmine.createSpyObj('GlobalConfigService', ['updateSection'], {
            cfg$: of({}),
            sync$: of({}),
            cfg: signal({
              appFeatures: NEW_INSTALL_APP_FEATURES,
              idle: NEW_INSTALL_IDLE_CONFIG,
            }),
            appFeatures: signal(NEW_INSTALL_APP_FEATURES),
          }),
        },
        { provide: ActivatedRoute, useValue: { queryParams: of(queryParams) } },
        { provide: PluginBridgeService, useValue: { shortcuts: signal([]) } },
        { provide: BuiltInPluginService, useValue: { states: signal(new Map()) } },
        { provide: SyncWrapperService, useValue: mockSyncWrapperService },
        { provide: ShareService, useValue: {} },
        { provide: MatDialog, useValue: mockMatDialog },
        { provide: LocalBackupService, useValue: mockLocalBackupService },
        {
          provide: StoragePersistenceService,
          useValue: { isBrowserStorageAtRisk: () => Promise.resolve(false) },
        },
        {
          provide: TranslateService,
          useValue: mockTranslateService,
        },
      ],
    })
      .overrideComponent(ConfigPageComponent, {
        set: isRenderSections
          ? {
              imports: [ConfigSectionComponent],
              template: `
                @for (section of sectionsOf(0); track section.key) {
                  <config-section
                    [isExpanded]="isSectionExpanded(section)"
                    (isExpandedChange)="onSectionExpandedChange(section, $event)"
                    [section]="section"
                  ></config-section>
                }
              `,
            }
          : { imports: [], template: '' },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ConfigPageComponent);
    component = fixture.componentInstance;
  };

  beforeEach(async () => {
    await setup();
  });

  describe('saving App Features', () => {
    it('writes only the switches that changed', () => {
      const configService = TestBed.inject(
        GlobalConfigService,
      ) as jasmine.SpyObj<GlobalConfigService>;
      component.saveGlobalCfg({
        sectionKey: 'appFeatures',
        config: { ...NEW_INSTALL_APP_FEATURES, isBoardsEnabled: true },
      });
      expect(configService.updateSection).toHaveBeenCalledOnceWith('appFeatures', {
        isBoardsEnabled: true,
      } as Partial<AppFeaturesConfig>);
    });

    it('writes nothing when nothing changed', () => {
      const configService = TestBed.inject(
        GlobalConfigService,
      ) as jasmine.SpyObj<GlobalConfigService>;
      component.saveGlobalCfg({
        sectionKey: 'appFeatures',
        config: { ...NEW_INSTALL_APP_FEATURES },
      });
      expect(configService.updateSection).not.toHaveBeenCalled();
    });

    it('writes only the changed idle fields, not the new-install values', () => {
      const configService = TestBed.inject(
        GlobalConfigService,
      ) as jasmine.SpyObj<GlobalConfigService>;
      component.saveGlobalCfg({
        sectionKey: 'idle',
        config: { ...NEW_INSTALL_IDLE_CONFIG, minIdleTime: 600000 },
      });
      expect(configService.updateSection).toHaveBeenCalledOnceWith('idle', {
        minIdleTime: 600000,
      } as Partial<IdleConfig>);
    });
  });

  describe('focus session end notifications (#7550)', () => {
    let localSettings: FocusModeLocalSettingsService;
    let snackService: jasmine.SpyObj<SnackService>;
    let requestPermissionSpy: jasmine.Spy;

    // a macrotask turn runs every queued microtask of the permission flow
    const flushPromises = (): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve));

    const enableNotifications = (): void =>
      component.saveGlobalCfg({
        sectionKey: 'focusModeLocal',
        config: { isLoopBreakEndAlarm: false, isNotifyOnSessionEnd: true },
      });

    beforeEach(() => {
      localStorage.removeItem('sp_focus_mode_local_settings');
      localSettings = TestBed.inject(FocusModeLocalSettingsService);
      localSettings.update({ isNotifyOnSessionEnd: false });
      snackService = TestBed.inject(SnackService) as jasmine.SpyObj<SnackService>;
      spyOnProperty(Notification, 'permission', 'get').and.returnValue('default');
      requestPermissionSpy = spyOn(Notification, 'requestPermission');
    });

    afterEach(() => {
      localStorage.removeItem('sp_focus_mode_local_settings');
    });

    it('asks for permission when turned on and keeps it on when granted', async () => {
      requestPermissionSpy.and.resolveTo('granted');
      enableNotifications();
      await flushPromises();

      expect(requestPermissionSpy).toHaveBeenCalledTimes(1);
      expect(localSettings.settings().isNotifyOnSessionEnd).toBe(true);
      expect(snackService.open).not.toHaveBeenCalled();
    });

    it('turns the setting back off and informs the user when denied', async () => {
      requestPermissionSpy.and.resolveTo('denied');
      enableNotifications();
      await flushPromises();

      expect(localSettings.settings().isNotifyOnSessionEnd).toBe(false);
      expect(snackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          type: 'ERROR',
          msg: T.GCF.FOCUS_MODE_LOCAL.S_NOTIFICATION_PERMISSION_DENIED,
        }),
      );
    });

    it('does not ask again when saving with the setting already on', () => {
      localSettings.update({ isNotifyOnSessionEnd: true });
      enableNotifications();

      expect(requestPermissionSpy).not.toHaveBeenCalled();
    });
  });

  it('should expose an empty syncStatus by default', () => {
    expect(component.syncStatus().providerId).toBeNull();
    expect(component.syncStatus().needsAuth).toBe(false);
  });

  it('lists Integrations, Marketplace and Account as separate destinations', () => {
    expect(component.windowLinks.map((link) => link.path)).toEqual([
      '/integrations',
      '/plugins',
      '/account',
    ]);
  });

  it('marks only the Account row as the one that carries the sync attention badge', () => {
    expect(
      component.windowLinks
        .filter((link) => link.hasAccountAttention)
        .map((link) => link.path),
    ).toEqual(['/account']);
  });

  it('shows Integrations and Marketplace on desktop Settings', () => {
    // Desktop (the default in this suite): Account has its own sidebar row.
    expect(component.visibleWindowLinks().map((link) => link.path)).toEqual([
      '/integrations',
      '/plugins',
    ]);
  });

  it('openWindow() closes Settings and opens the other window', () => {
    const close = jasmine.createSpy('close');
    mockMatDialog.getDialogById.and.returnValue({ close } as never);
    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(
      true,
    );

    component.openWindow('/account');

    expect(mockMatDialog.getDialogById).toHaveBeenCalledWith('settings-window');
    expect(close).toHaveBeenCalledTimes(1);
    expect(navigateByUrl).toHaveBeenCalledWith('/account');
  });

  describe('named section targets', () => {
    // The first-run Restore and Import open Settings by name, never by tab index.
    it('opens the Data tab for section=data', async () => {
      TestBed.resetTestingModule();
      await setup(false, null, false, { section: 'data' });
      component.ngOnInit();
      expect(component.selectedTabIndex).toBe(5);
    });

    it('opens Appearance for section=appearance, as before', async () => {
      TestBed.resetTestingModule();
      await setup(false, null, false, { section: 'appearance' });
      component.ngOnInit();
      expect(component.selectedTabIndex).toBe(6);
    });

    it('follows a section to the category that holds it', async () => {
      for (const [section, index] of [
        ['reminder', 8],
        ['takeABreak', 8],
        ['appFeatures', 11],
        ['interface', 6],
        ['clipboardImages', 5],
      ] as const) {
        TestBed.resetTestingModule();
        await setup(false, null, false, { section });
        component.ngOnInit();
        expect(component.selectedTabIndex).withContext(section).toBe(index);
      }
    });

    it('leaves Settings for a search result that is another window', () => {
      const openWindow = spyOn(component, 'openWindow');
      component.onSearchChange(T.F.INTEGRATIONS.TITLE);
      const hit = component.searchResults.find((r) => r.route === '/integrations');
      component.goToSearchResult(hit!);
      expect(openWindow).toHaveBeenCalledOnceWith('/integrations');
    });

    it('stays on the first tab without a target', () => {
      component.ngOnInit();
      expect(component.selectedTabIndex).toBe(0);
    });
  });

  it('openSyncCfgDialog() should open DialogSyncCfgComponent', async () => {
    await component.openSyncCfgDialog();
    expect(mockMatDialog.open).toHaveBeenCalled();
  });

  it('should expose Android automatic backup restore action', async () => {
    TestBed.resetTestingModule();
    await setup(true);

    const automaticBackupsSection = component.dataSections.find(
      (section) => section.key === 'localBackup',
    );
    const action = automaticBackupsSection?.actions?.find(
      (item) => item.label === T.GCF.AUTO_BACKUPS.RESTORE_LATEST,
    );

    expect(action?.label).toBe(T.GCF.AUTO_BACKUPS.RESTORE_LATEST);

    await action?.onClick();

    expect(
      mockLocalBackupService.restoreLatestMobileBackupFromSettings,
    ).toHaveBeenCalled();
  });

  const findLastBackupLine = (): unknown => {
    const section = component.dataSections.find((s) => s.key === 'localBackup');
    const items = (section?.items ?? []) as Array<{
      type?: string;
      templateOptions?: { text?: string };
    }>;
    return items.find(
      (i) =>
        i.type === 'tpl' &&
        i.templateOptions?.text === T.GCF.AUTO_BACKUPS.LAST_BACKUP_INFO,
    );
  };

  it('shows the "Last backup" line when a backup timestamp exists (#7901)', async () => {
    TestBed.resetTestingModule();
    await setup(true, 1_718_000_000_000);

    expect(mockLocalBackupService.getLastBackupTime).toHaveBeenCalled();
    expect(findLastBackupLine()).toBeTruthy();
  });

  it('omits the "Last backup" line when no backup has run yet', async () => {
    TestBed.resetTestingModule();
    await setup(true, null);

    expect(findLastBackupLine()).toBeUndefined();
  });

  describe('search result navigation', () => {
    const SECTION = {
      title: '',
      key: 'localization',
    } as ConfigFormSection<unknown>;
    const TARGET = {
      labelKey: T.GCF.LANG.LABEL,
      tabLabelKey: T.PS.TABS.GENERAL,
      tabIndex: 0,
      sectionKey: 'localization',
      scrollSelector: '.section-localization',
    };

    const getCollapsible = (): CollapsibleComponent =>
      fixture.debugElement.query(By.directive(CollapsibleComponent)).componentInstance;

    const collapseByHand = (): void => {
      fixture.nativeElement.querySelector('.collapsible-header').click();
      fixture.detectChanges();
    };

    beforeEach(async () => {
      TestBed.resetTestingModule();
      await setup(false, null, true);
      spyOn(component, 'sectionsOf').and.returnValue([SECTION]);
      fixture.detectChanges();
    });

    it('expands the section of the selected result', () => {
      component.goToSearchResult(TARGET);

      expect(getCollapsible().isExpanded).toBe(true);
    });

    it('reopens a section collapsed by hand when its result is selected again (#9643)', () => {
      component.goToSearchResult(TARGET);
      collapseByHand();
      expect(getCollapsible().isExpanded).toBe(false);

      component.goToSearchResult(TARGET);

      expect(getCollapsible().isExpanded).toBe(true);
    });

    it('points the importer search results at the real Import/Export section', () => {
      // The section's own hit comes from the live tab configs, so this fails
      // if the tabs are reordered or the section key changes under the
      // hand-written importer targets.
      (component.sectionsOf as jasmine.Spy).and.callThrough();
      component.onSearchChange(T.GCF.IMEX.TITLE);
      const sectionHit = component.searchResults.find(
        (r) => r.labelKey === T.GCF.IMEX.TITLE,
      );
      expect(sectionHit).toBeDefined();

      for (const key of [
        T.FILE_IMEX.IMPORT_FROM_TODOIST,
        T.FILE_IMEX.IMPORT_FROM_TICKTICK,
      ]) {
        component.onSearchChange(key);
        const hit = component.searchResults.find((r) => r.labelKey === key);
        expect(hit?.tabIndex).toBe(sectionHit!.tabIndex);
        expect(hit?.sectionKey).toBe(sectionHit!.sectionKey);
        expect(hit?.scrollSelector).toBe(sectionHit!.scrollSelector);
      }
    });
  });

  describe('tab query parameter', () => {
    const openWithTab = (tab: string): void => {
      TestBed.inject(ActivatedRoute).queryParams = of({ tab });
      component.ngOnInit();
    };

    it('opens the import, export & recovery category', () => {
      openWithTab('5');

      expect(component.selectedTabIndex).toBe(5);
    });

    it('ignores an index past the last tab', () => {
      openWithTab('10');

      expect(component.selectedTabIndex).toBe(0);
    });

    it('opens and briefly highlights a linked section, e.g. Import/Export', fakeAsync(() => {
      // this suite renders an empty template; stand in for the real section
      const sectionEl = document.createElement('section');
      sectionEl.className = 'section-IMEX_YEAH';
      fixture.nativeElement.appendChild(sectionEl);
      const scrollSpy = spyOn(sectionEl, 'scrollIntoView');
      TestBed.inject(ActivatedRoute).queryParams = of({ tab: '5', section: 'IMEX_YEAH' });
      component.ngOnInit();

      expect(component.expandedSection).toBe('IMEX_YEAH');
      expect(component.highlightedSection()).toBe('IMEX_YEAH');

      tick(200);
      expect(scrollSpy).toHaveBeenCalled();

      tick(3800);
      expect(component.highlightedSection()).toBeNull();
      // still open: only the highlight fades
      expect(component.expandedSection).toBe('IMEX_YEAH');
    }));
  });

  describe('App Features open by default', () => {
    const APP_FEATURES = { title: '', key: 'appFeatures' } as ConfigFormSection<unknown>;
    const OTHER = { title: '', key: 'localization' } as ConfigFormSection<unknown>;

    it('starts expanded while other sections start collapsed', () => {
      expect(component.isSectionExpanded(APP_FEATURES)).toBe(true);
      expect(component.isSectionExpanded(OTHER)).toBe(false);
    });

    it('stays collapsed once collapsed by hand', () => {
      component.onSectionExpandedChange(APP_FEATURES, false);

      expect(component.isSectionExpanded(APP_FEATURES)).toBe(false);
    });

    it('keeps a search-expanded section open when App Features is collapsed', () => {
      component.expandedSection = 'localization';

      component.onSectionExpandedChange(APP_FEATURES, false);

      expect(component.isSectionExpanded(OTHER)).toBe(true);
    });

    it('keeps plugin management out of the settings groups', () => {
      expect(component.categories().map((category) => category.index)).toEqual([
        0, 6, 11, 1, 2, 8, 7, 5,
      ]);
      expect(
        component.sectionsOf(11).find((section) => section.key === 'appFeatures')
          ?.actions,
      ).toBeUndefined();
    });

    it('reopens via its search result after being collapsed', () => {
      component.onSectionExpandedChange(APP_FEATURES, false);
      component.expandedSection = 'appFeatures';

      expect(component.isSectionExpanded(APP_FEATURES)).toBe(true);
    });
  });

  describe('categories on a phone', () => {
    beforeEach(async () => {
      TestBed.resetTestingModule();
      await setup(false, null, false, {}, { isXs: true });
    });

    it('lists About last, where the window footer is gone', () => {
      const indices = component.categories().map((category) => category.index);
      expect(indices[indices.length - 1]).toBe(10);
    });

    it('keeps the keyboard category for a mouse-driven narrow window', () => {
      // The test browser is mouse-driven; a touch-only phone is covered by
      // getSettingsCategories (settings-categories.util.spec.ts).
      expect(component.categories().map((category) => category.index)).toContain(7);
    });
  });

  // Back in the phone's drill-down: a category is a history entry, so the system Back
  // and the header arrow return to the list, and every other way out still closes the
  // window (the guard opens it with closeOnNavigation: false, so this page does it).
  describe('Back in the drill-down', () => {
    const BENEATH = { navigationId: 2 };
    let dialogRef: { getState: jasmine.Spy; close: jasmine.Spy };
    let historyState: unknown;
    let pushState: jasmine.Spy;
    let historyBack: jasmine.Spy;

    const popstate = (): void => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: historyState }));
    };

    beforeEach(async () => {
      TestBed.resetTestingModule();
      dialogRef = {
        getState: jasmine.createSpy('getState').and.returnValue(MatDialogState.OPEN),
        close: jasmine.createSpy('close'),
      };
      historyState = BENEATH;
      spyOnProperty(window.history, 'state', 'get').and.callFake(() => historyState);
      pushState = spyOn(window.history, 'pushState').and.callFake((state: unknown) => {
        historyState = state;
      });
      historyBack = spyOn(window.history, 'back').and.callFake(() => {
        historyState = BENEATH;
        popstate();
      });
      await setup(false, null, false, {}, { isXs: true, dialogRef });
      component.ngOnInit();
    });

    it('pushes a history entry when a category opens', () => {
      component.selectCategory(1);

      expect(component.mobileCategoryVisible).toBe(true);
      expect(pushState).toHaveBeenCalledTimes(1);
      expect(pushState.calls.mostRecent().args[0]).toEqual({
        navigationId: 2,
        settingsCategory: true,
      });
    });

    it('opens another category on the same entry', () => {
      component.selectCategory(1);
      component.selectCategory(2);

      expect(pushState).toHaveBeenCalledTimes(1);
    });

    it('goes back to the list, and keeps the window open, on the system Back', () => {
      component.selectCategory(1);

      historyState = BENEATH;
      popstate();

      expect(component.mobileCategoryVisible).toBe(false);
      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('closes the window on the Back after that', () => {
      component.selectCategory(1);
      historyState = BENEATH;
      popstate();

      historyState = { navigationId: 1 };
      popstate();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('goes back to the list through the history from the header arrow', () => {
      component.selectCategory(1);

      component.backToList();

      expect(historyBack).toHaveBeenCalledTimes(1);
      expect(component.mobileCategoryVisible).toBe(false);
      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('closes the window when the route changes under an open category', () => {
      component.selectCategory(1);

      // Loading the URL again (a typed hash, a test harness) replaces the entry
      // with a fresh state: it is not a Back and must not leave Settings open.
      historyState = null;
      popstate();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('closes the window on a Back from the list, as before', () => {
      popstate();

      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('does not close a window that is already closing', () => {
      dialogRef.getState.and.returnValue(MatDialogState.CLOSING);

      popstate();

      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('drops its history entry when the window is closed with a category open', () => {
      component.selectCategory(1);

      fixture.destroy();

      expect(historyBack).toHaveBeenCalledTimes(1);
    });

    it('leaves the history alone when the window is closed from the list', () => {
      fixture.destroy();

      expect(historyBack).not.toHaveBeenCalled();
    });

    it('leaves the history alone when the entry was replaced by another navigation', () => {
      component.selectCategory(1);
      historyState = null;
      popstate();

      fixture.destroy();

      expect(historyBack).not.toHaveBeenCalled();
    });
  });

  describe('Back in the two-pane window', () => {
    it('pushes no history entry for a category', async () => {
      TestBed.resetTestingModule();
      const pushState = spyOn(window.history, 'pushState');
      await setup(false, null, false, {}, { isXs: false });
      component.ngOnInit();

      component.selectCategory(1);

      expect(pushState).not.toHaveBeenCalled();
    });
  });
});
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
