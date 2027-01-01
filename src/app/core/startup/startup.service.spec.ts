import { TestBed, fakeAsync, tick, flush } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { StartupService } from './startup.service';
import { ImexViewService } from '../../imex/imex-meta/imex-view.service';
import { TranslateService } from '@ngx-translate/core';
import { LocalBackupService } from '../../imex/local-backup/local-backup.service';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { SnackService } from '../snack/snack.service';
import { SnackParams } from '../snack/snack.model';
import { PluginService } from '../../plugins/plugin.service';
import { PluginConnectionRuntimeService } from '../../plugins/issue-provider/plugin-connection-runtime.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { BannerService } from '../banner/banner.service';
import { UiHelperService } from '../../features/ui-helper/ui-helper.service';
import { ChromeExtensionInterfaceService } from '../chrome-extension-interface/chrome-extension-interface.service';
import { ProjectService } from '../../features/project/project.service';
import { TrackingReminderService } from '../../features/tracking-reminder/tracking-reminder.service';
import { LegacyPfDbService } from '../persistence/legacy-pf-db.service';
import { OperationLogStoreService } from '../../op-log/persistence/operation-log-store.service';
import { LegacySupDbService } from '../persistence/legacy-sup-db.service';
import { DataInitStateService } from '../data-init/data-init-state.service';
import { PaletteThemeService } from '../theme/palette-theme.service';
import { of, Subject } from 'rxjs';
import { signal, WritableSignal } from '@angular/core';
import { Router } from '@angular/router';
import { LS } from '../persistence/storage-keys.const';
import { T } from '../../t.const';
import { IPC } from '../../../../electron/shared-with-frontend/ipc-events.const';
import { provideMockStore } from '@ngrx/store/testing';
import { selectSyncConfig } from '../../features/config/store/global-config.reducer';
import { selectEnabledIssueProviders } from '../../features/issue/store/issue-provider.selectors';
import { RatePromptService } from '../../features/dialog-please-rate/rate-prompt.service';
import { JiraElectronBridgeService } from '../../features/issue/providers/jira/jira-electron-bridge.service';
import { OperationWriteFlushService } from '../../op-log/sync/operation-write-flush.service';
import { tauriDesktop } from '../platform/tauri-desktop';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { OnboardingHintService } from '../../features/onboarding/onboarding-hint.service';

describe('StartupService', () => {
  let service: StartupService;
  let pluginService: jasmine.SpyObj<PluginService>;
  let ratePromptService: jasmine.SpyObj<RatePromptService>;
  let jiraElectronBridge: jasmine.SpyObj<JiraElectronBridgeService>;

  beforeEach(() => {
    // Mock localStorage
    const localStorageMock: { [key: string]: string } = {};
    spyOn(localStorage, 'getItem').and.callFake(
      (key: string) => localStorageMock[key] || null,
    );
    spyOn(localStorage, 'setItem').and.callFake(
      (key: string, value: string) => (localStorageMock[key] = value),
    );

    // Create spies for all dependencies
    const imexViewServiceSpy = jasmine.createSpyObj('ImexViewService', ['init']);
    const translateServiceSpy = jasmine.createSpyObj('TranslateService', ['instant']);

    const localBackupServiceSpy = jasmine.createSpyObj('LocalBackupService', [
      'askForFileStoreBackupIfAvailable',
      'init',
      'restoreBackupStr',
    ]);
    localBackupServiceSpy.restoreBackupStr.and.resolveTo(true);
    localBackupServiceSpy.askForFileStoreBackupIfAvailable.and.returnValue(
      Promise.resolve(),
    );

    const globalConfig = {
      misc: {
        isConfirmBeforeExit: false,
        defaultProjectId: null,
        isShowProductivityTipLonger: false,
      },
    };
    const globalConfigServiceSpy = jasmine.createSpyObj('GlobalConfigService', [''], {
      cfg$: of(globalConfig),
      cfg: signal({
        misc: {
          isConfirmBeforeExit: false,
          defaultProjectId: null,
          isShowProductivityTipLonger: false,
        },
      }),
      misc: signal({
        isShowProductivityTipLonger: false,
      }),
      sync: signal(undefined),
    });

    const snackServiceSpy = jasmine.createSpyObj('SnackService', ['open']);
    const ratePromptServiceSpy = jasmine.createSpyObj('RatePromptService', ['init']);

    const pluginServiceSpy = jasmine.createSpyObj('PluginService', ['initializePlugins']);
    pluginServiceSpy.initializePlugins.and.returnValue(Promise.resolve());
    const jiraElectronBridgeSpy = jasmine.createSpyObj('JiraElectronBridgeService', [
      'initialize',
    ]);

    const syncWrapperServiceSpy = jasmine.createSpyObj('SyncWrapperService', [
      'isSyncInProgressSync',
    ]);
    syncWrapperServiceSpy.isSyncInProgressSync.and.returnValue(false);
    syncWrapperServiceSpy.afterCurrentSyncDoneOrSyncDisabled$ = of(undefined);

    const bannerServiceSpy = jasmine.createSpyObj('BannerService', [
      'open',
      'dismissAll',
    ]);

    const uiHelperServiceSpy = jasmine.createSpyObj('UiHelperService', ['initElectron']);

    const chromeExtensionInterfaceServiceSpy = jasmine.createSpyObj(
      'ChromeExtensionInterfaceService',
      ['init'],
    );

    const projectServiceSpy = jasmine.createSpyObj('ProjectService', [''], {
      list: signal([{ id: 'project-1' }, { id: 'project-2' }, { id: 'project-3' }]),
    });

    const trackingReminderServiceSpy = jasmine.createSpyObj('TrackingReminderService', [
      'init',
    ]);

    const legacyPfDbServiceSpy = jasmine.createSpyObj('LegacyPfDbService', [
      'hasUsableEntityData',
    ]);
    // Default: no legacy data (fresh install)
    legacyPfDbServiceSpy.hasUsableEntityData.and.returnValue(Promise.resolve(false));

    const legacySupDbServiceSpy = jasmine.createSpyObj('LegacySupDbService', [
      'loadUnmigratedData',
    ]);
    // Default: no v12-or-older data on this device
    legacySupDbServiceSpy.loadUnmigratedData.and.resolveTo(null);

    const dataInitStateServiceSpy = {
      isAllDataLoadedInitially$: of(true),
    };

    const paletteThemeServiceSpy = jasmine.createSpyObj('PaletteThemeService', ['apply']);
    paletteThemeServiceSpy.apply.and.returnValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        StartupService,
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: ImexViewService, useValue: imexViewServiceSpy },
        { provide: TranslateService, useValue: translateServiceSpy },
        { provide: LocalBackupService, useValue: localBackupServiceSpy },
        { provide: GlobalConfigService, useValue: globalConfigServiceSpy },
        { provide: SnackService, useValue: snackServiceSpy },
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: RatePromptService, useValue: ratePromptServiceSpy },
        { provide: PluginService, useValue: pluginServiceSpy },
        {
          provide: PluginConnectionRuntimeService,
          useValue: { start: jasmine.createSpy('start') },
        },
        { provide: JiraElectronBridgeService, useValue: jiraElectronBridgeSpy },
        { provide: SyncWrapperService, useValue: syncWrapperServiceSpy },
        { provide: BannerService, useValue: bannerServiceSpy },
        { provide: UiHelperService, useValue: uiHelperServiceSpy },
        {
          provide: ChromeExtensionInterfaceService,
          useValue: chromeExtensionInterfaceServiceSpy,
        },
        { provide: ProjectService, useValue: projectServiceSpy },
        { provide: TrackingReminderService, useValue: trackingReminderServiceSpy },
        { provide: LegacyPfDbService, useValue: legacyPfDbServiceSpy },
        { provide: LegacySupDbService, useValue: legacySupDbServiceSpy },
        { provide: DataInitStateService, useValue: dataInitStateServiceSpy },
        { provide: PaletteThemeService, useValue: paletteThemeServiceSpy },
        provideMockStore({
          selectors: [
            { selector: selectSyncConfig, value: { syncProvider: null } },
            { selector: selectEnabledIssueProviders, value: [] },
          ],
        }),
      ],
    });

    service = TestBed.inject(StartupService);
    pluginService = TestBed.inject(PluginService) as jasmine.SpyObj<PluginService>;
    ratePromptService = TestBed.inject(
      RatePromptService,
    ) as jasmine.SpyObj<RatePromptService>;
    jiraElectronBridge = TestBed.inject(
      JiraElectronBridgeService,
    ) as jasmine.SpyObj<JiraElectronBridgeService>;
  });

  describe('Tauri desktop lifecycle', () => {
    let requestClose: (requestId: number) => void;
    let expireClose: (requestId: number) => void;
    let requestAddTask: () => void;
    let finishClose: jasmine.Spy;
    let flushWrites: jasmine.Spy;
    let closeDialog: jasmine.Spy;
    let dialogResult: Subject<boolean | undefined>;

    beforeEach(() => {
      spyOn(tauriDesktop, 'listenForAddTask').and.callFake(async (callback) => {
        requestAddTask = callback;
        return jasmine.createSpy('stopListeningForAddTask');
      });
      spyOn(tauriDesktop, 'listenForClose').and.callFake(async (callback) => {
        requestClose = callback;
        return jasmine.createSpy('stopListeningForClose');
      });
      spyOn(tauriDesktop, 'listenForCloseExpiry').and.callFake(async (callback) => {
        expireClose = callback;
        return jasmine.createSpy('stopListeningForCloseExpiry');
      });
      spyOn(tauriDesktop, 'ready').and.resolveTo(undefined);
      spyOn(tauriDesktop, 'showOrFocus').and.resolveTo();
      finishClose = spyOn(tauriDesktop, 'completeClose').and.resolveTo(undefined);
      flushWrites = spyOn(
        TestBed.inject(OperationWriteFlushService),
        'flushPendingWrites',
      );
      dialogResult = new Subject();
      closeDialog = jasmine.createSpy('close').and.callFake((confirmed?: boolean) => {
        dialogResult.next(confirmed);
        dialogResult.complete();
      });
      (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({
        afterClosed: () => dialogResult,
        close: closeDialog,
      });
    });

    it('accepts tray add-task commands after registering the native listeners', fakeAsync(() => {
      const showAddTaskBar = jasmine.createSpy('showAddTaskBar').and.resolveTo();
      void service['_initTauriDesktop'](showAddTaskBar);
      flush();

      expect(tauriDesktop.ready).toHaveBeenCalledTimes(1);
      requestAddTask();
      flush();

      expect(showAddTaskBar).toHaveBeenCalledOnceWith();
    }));

    it('waits for local writes before accepting a native quit', fakeAsync(() => {
      let finishWrites!: () => void;
      flushWrites.and.returnValue(
        new Promise<void>((resolve) => {
          finishWrites = resolve;
        }),
      );
      void service['_initTauriDesktop']();
      flush();

      requestClose(15);
      flush();
      expect(finishClose).not.toHaveBeenCalled();

      finishWrites();
      flush();
      expect(finishClose).toHaveBeenCalledOnceWith(15, true);
    }));

    it('cancels native quit when local writes fail to drain', fakeAsync(() => {
      flushWrites.and.rejectWith(new Error('Timed out'));
      void service['_initTauriDesktop']();
      flush();

      requestClose(16);
      flush();

      expect(finishClose).toHaveBeenCalledOnceWith(16, false);
      expect(TestBed.inject(SnackService).open).toHaveBeenCalledWith({
        msg: T.APP.EXIT_SAVE_FAILED,
        type: 'ERROR',
      });
    }));

    it('stays open when the person cancels quit during a sync', fakeAsync(() => {
      const sync = TestBed.inject(
        SyncWrapperService,
      ) as jasmine.SpyObj<SyncWrapperService>;
      sync.isSyncInProgressSync.and.returnValue(true);
      void service['_initTauriDesktop']();
      flush();
      requestClose(17);
      flush();

      closeDialog(false);
      flush();

      expect(flushWrites).not.toHaveBeenCalled();
      expect(finishClose).toHaveBeenCalledOnceWith(17, false);
    }));

    it('waits for explicit approval in the app before processing a confirmed quit', fakeAsync(() => {
      const cfg = TestBed.inject(GlobalConfigService).cfg as WritableSignal<
        ReturnType<GlobalConfigService['cfg']>
      >;
      const config = cfg()!;
      cfg.set({ ...config, misc: { ...config.misc, isConfirmBeforeExit: true } });
      flushWrites.and.resolveTo();
      void service['_initTauriDesktop']();
      flush();
      requestClose(18);
      flush();

      expect(tauriDesktop.showOrFocus).toHaveBeenCalledOnceWith();
      expect(TestBed.inject(MatDialog).open).toHaveBeenCalledOnceWith(
        DialogConfirmComponent,
        jasmine.objectContaining({ data: { message: T.APP.CONFIRM_EXIT } }),
      );
      expect(flushWrites).not.toHaveBeenCalled();
      expect(finishClose).not.toHaveBeenCalled();

      closeDialog(true);
      flush();

      expect(flushWrites).toHaveBeenCalledOnceWith();
      expect(finishClose).toHaveBeenCalledOnceWith(18, true);
    }));

    it('stays open if the app dialog is dismissed', fakeAsync(() => {
      const sync = TestBed.inject(
        SyncWrapperService,
      ) as jasmine.SpyObj<SyncWrapperService>;
      sync.isSyncInProgressSync.and.returnValue(true);
      void service['_initTauriDesktop']();
      flush();
      requestClose(19);
      flush();

      closeDialog();
      flush();

      expect(flushWrites).not.toHaveBeenCalled();
      expect(finishClose).toHaveBeenCalledOnceWith(19, false);
    }));

    it('dismisses only the app dialog whose native request expired', fakeAsync(() => {
      const sync = TestBed.inject(
        SyncWrapperService,
      ) as jasmine.SpyObj<SyncWrapperService>;
      sync.isSyncInProgressSync.and.returnValue(true);
      void service['_initTauriDesktop']();
      flush();
      requestClose(20);
      flush();

      expireClose(19);
      flush();
      expect(closeDialog).not.toHaveBeenCalled();

      expireClose(20);
      flush();
      expect(closeDialog).toHaveBeenCalledOnceWith(false);
      expect(flushWrites).not.toHaveBeenCalled();
      expect(finishClose).toHaveBeenCalledOnceWith(20, false);
    }));
  });

  describe('init', () => {
    // Note: Full init() testing requires complex BroadcastChannel mocking
    // These tests cover the testable parts

    it('claims the Jira Electron capability before deferred plugin initialization', () => {
      expect(jiraElectronBridge.initialize).toHaveBeenCalledOnceWith();
      expect(pluginService.initializePlugins).not.toHaveBeenCalled();
    });

    it('should check for stray backups during initialization', fakeAsync(() => {
      // Mock BroadcastChannel to prevent multi-instance blocking
      const mockChannel = {
        postMessage: jasmine.createSpy(),
        addEventListener: jasmine.createSpy(),
        removeEventListener: jasmine.createSpy(),
        close: jasmine.createSpy(),
      };
      const originalBroadcastChannel = (window as any).BroadcastChannel;
      (window as any).BroadcastChannel = jasmine
        .createSpy('BroadcastChannel')
        .and.returnValue(mockChannel);

      service.init();
      tick(200); // Wait for single instance check

      flush();

      // Deferred init hands the rating prompt off to RatePromptService.
      expect(ratePromptService.init).toHaveBeenCalled();

      // Restore
      (window as any).BroadcastChannel = originalBroadcastChannel;
    }));

    it('should transfer current settings to Electron when requested', () => {
      const originalEaDescriptor = Object.getOwnPropertyDescriptor(window, 'ea');
      const electronApi = {
        sendAppSettingsToElectron: jasmine.createSpy('sendAppSettingsToElectron'),
      } as unknown as typeof window.ea;

      Object.defineProperty(window, 'ea', {
        value: electronApi,
        configurable: true,
        writable: true,
      });

      try {
        (
          service as unknown as {
            _sendCurrentSettingsToElectronAfterDataLoad: () => void;
          }
        )._sendCurrentSettingsToElectronAfterDataLoad();

        expect(electronApi.sendAppSettingsToElectron).toHaveBeenCalledWith(
          jasmine.objectContaining({
            misc: jasmine.objectContaining({
              isConfirmBeforeExit: false,
              isShowProductivityTipLonger: false,
            }),
          }),
        );
      } finally {
        if (originalEaDescriptor) {
          Object.defineProperty(window, 'ea', originalEaDescriptor);
        } else {
          delete (window as Partial<Window>).ea;
        }
      }
    });
  });

  // A system-wide shortcut another app holds is a settings problem, not an app error.
  describe('global shortcut conflict notice', () => {
    let snackService: jasmine.SpyObj<SnackService>;
    let router: jasmine.SpyObj<Router>;
    let onConflict: (...args: unknown[]) => void;
    let ea: { on: jasmine.Spy };
    let originalEaDescriptor: PropertyDescriptor | undefined;

    beforeEach(() => {
      snackService = TestBed.inject(SnackService) as jasmine.SpyObj<SnackService>;
      router = jasmine.createSpyObj('Router', ['navigate']);
      Object.assign(service as object, { _injector: { get: () => router } });

      originalEaDescriptor = Object.getOwnPropertyDescriptor(window, 'ea');
      ea = { on: jasmine.createSpy('on') };
      Object.defineProperty(window, 'ea', {
        value: ea,
        configurable: true,
        writable: true,
      });

      (
        service as unknown as { _listenForGlobalShortcutConflicts: () => void }
      )._listenForGlobalShortcutConflicts();
      onConflict = ea.on.calls.mostRecent().args[1];
    });

    afterEach(() => {
      if (originalEaDescriptor) {
        Object.defineProperty(window, 'ea', originalEaDescriptor);
      } else {
        delete (window as Partial<Window>).ea;
      }
    });

    it('should listen on a channel of its own, not the generic error channel', () => {
      expect(ea.on).toHaveBeenCalledOnceWith(
        IPC.GLOBAL_SHORTCUT_CONFLICT,
        jasmine.any(Function),
      );
      expect(IPC.GLOBAL_SHORTCUT_CONFLICT).not.toBe(IPC.ERROR);
    });

    it('should show a calm translatable warning that names the shortcut', () => {
      onConflict({ shortcut: 'Ctrl+Shift+X', action: 'globalShowHide' });

      expect(snackService.open).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({
          type: 'WARNING',
          msg: T.GLOBAL_SNACK.GLOBAL_SHORTCUT_CONFLICT,
          translateParams: { shortcut: 'Ctrl+Shift+X' },
          actionStr: T.GLOBAL_SNACK.GLOBAL_SHORTCUT_CONFLICT_BTN,
        }),
      );
      const params = snackService.open.calls.mostRecent().args[0] as SnackParams;
      expect(params.isSkipTranslate).toBeUndefined();
    });

    it('should name the shortcut the user configured, not the macOS-mapped one', () => {
      (TestBed.inject(GlobalConfigService).cfg as unknown as WritableSignal<unknown>).set(
        {
          keyboard: { globalShowHide: 'Ctrl+Y' },
        },
      );

      // macOS registers the QWERTY position of the configured key.
      onConflict({ shortcut: 'Ctrl+Z', action: 'globalShowHide' });

      expect(snackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({ translateParams: { shortcut: 'Ctrl+Y' } }),
      );
    });

    it('should offer to open the keyboard shortcut settings', () => {
      onConflict({ shortcut: 'Ctrl+Shift+X', action: 'globalShowHide' });

      const params = snackService.open.calls.mostRecent().args[0] as SnackParams;
      params.actionFn?.();

      expect(router.navigate).toHaveBeenCalledOnceWith(['/config'], {
        queryParams: { section: 'keyboard' },
      });
    });

    it('should ignore a payload without a shortcut', () => {
      onConflict(undefined);
      onConflict({});
      onConflict({ shortcut: '' });
      onConflict({ shortcut: 42, action: 'globalShowHide' });

      expect(snackService.open).not.toHaveBeenCalled();
    });
  });

  // Regression guard for #4137/#7345: v11.1.0–v12.0.1 shipped with local
  // backups never initialised, so a later data loss had nothing to restore.
  describe('local backup initialisation', () => {
    let localBackupService: jasmine.SpyObj<LocalBackupService>;
    let opLogStore: jasmine.SpyObj<OperationLogStoreService>;

    beforeEach(() => {
      localBackupService = TestBed.inject(
        LocalBackupService,
      ) as jasmine.SpyObj<LocalBackupService>;
      opLogStore = jasmine.createSpyObj('OperationLogStoreService', [
        'loadStateCache',
        'getLastSeq',
        'isRawRebuildIncomplete',
        'loadRawRebuildRecovery',
      ]);
      opLogStore.isRawRebuildIncomplete.and.resolveTo(false);
      opLogStore.loadRawRebuildRecovery.and.resolveTo(null);
      Object.assign(service as object, {
        _opLogStore: opLogStore,
        _platformService: { isNative: true },
      });
    });

    it('should initialise local backups on startup for existing data', fakeAsync(() => {
      opLogStore.getLastSeq.and.resolveTo(1);

      service.init();
      flush();

      expect(localBackupService.init).toHaveBeenCalledTimes(1);
      expect(localBackupService.askForFileStoreBackupIfAvailable).not.toHaveBeenCalled();
    }));

    it('should offer a backup restore and then initialise backups on a blank store', fakeAsync(() => {
      opLogStore.loadStateCache.and.resolveTo(null);
      opLogStore.getLastSeq.and.resolveTo(0);

      service.init();
      flush();

      expect(localBackupService.askForFileStoreBackupIfAvailable).toHaveBeenCalled();
      expect(localBackupService.init).toHaveBeenCalledTimes(1);
    }));
  });

  // #7345: v12-or-older data that v17+ no longer migrates on its own.
  describe('pre-v13 data on a blank start', () => {
    const PRE_V13_DATA = {
      task: { ids: ['t1'], entities: { t1: { id: 't1', title: 'Old task' } } },
      project: { ids: ['p1'], entities: { p1: { id: 'p1' } } },
      taskArchive: { ids: ['a1'], entities: { a1: { id: 'a1' } } },
    };
    let localBackupService: jasmine.SpyObj<LocalBackupService>;
    let legacySupDb: jasmine.SpyObj<LegacySupDbService>;
    let opLogStore: jasmine.SpyObj<OperationLogStoreService>;
    let confirmSpy: jasmine.Spy;
    let translateService: jasmine.SpyObj<TranslateService>;

    const initBackups = (): Promise<void> =>
      (service as unknown as { _initBackups: () => Promise<void> })._initBackups();

    beforeEach(() => {
      localBackupService = TestBed.inject(
        LocalBackupService,
      ) as jasmine.SpyObj<LocalBackupService>;
      legacySupDb = TestBed.inject(
        LegacySupDbService,
      ) as jasmine.SpyObj<LegacySupDbService>;
      legacySupDb.loadUnmigratedData.and.resolveTo(PRE_V13_DATA);
      translateService = TestBed.inject(
        TranslateService,
      ) as jasmine.SpyObj<TranslateService>;
      opLogStore = jasmine.createSpyObj('OperationLogStoreService', [
        'loadStateCache',
        'getLastSeq',
      ]);
      opLogStore.loadStateCache.and.resolveTo(null);
      opLogStore.getLastSeq.and.resolveTo(0);
      Object.assign(service as object, {
        _opLogStore: opLogStore,
        _platformService: { isNative: true },
      });
      // window.confirm is a global spy installed by the test setup.
      confirmSpy = window.confirm as jasmine.Spy;
      // Keep download() from creating object URLs in the test browser.
      spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
      spyOn(URL, 'revokeObjectURL');
    });

    it('should import the data through the backup restore once confirmed', async () => {
      confirmSpy.and.returnValue(true);

      await initBackups();

      expect(confirmSpy).toHaveBeenCalledTimes(1);
      // Active plus archived tasks, so an archive-only profile isn't "0 tasks".
      expect(translateService.instant).toHaveBeenCalledWith(
        T.MIGRATE.C_IMPORT_PRE_V13_DATA,
        { tasks: 2, projects: 1 },
      );
      expect(localBackupService.restoreBackupStr).toHaveBeenCalledOnceWith(
        JSON.stringify(PRE_V13_DATA),
      );
      expect(localBackupService.askForFileStoreBackupIfAvailable).not.toHaveBeenCalled();
      expect(localBackupService.init).toHaveBeenCalledTimes(1);
    });

    it('should leave the data alone and fall back to the backup prompt when declined', async () => {
      confirmSpy.and.returnValue(false);

      await initBackups();

      expect(localBackupService.restoreBackupStr).not.toHaveBeenCalled();
      expect(localBackupService.askForFileStoreBackupIfAvailable).toHaveBeenCalled();
    });

    it('should fall back to the backup prompt when the import fails', async () => {
      confirmSpy.and.returnValue(true);
      localBackupService.restoreBackupStr.and.resolveTo(false);

      await initBackups();

      expect(localBackupService.askForFileStoreBackupIfAvailable).toHaveBeenCalled();
    });

    it('should offer it on the web too, without starting local backups', async () => {
      Object.assign(service as object, { _platformService: { isNative: false } });
      confirmSpy.and.returnValue(true);

      await initBackups();

      expect(localBackupService.restoreBackupStr).toHaveBeenCalled();
      expect(localBackupService.askForFileStoreBackupIfAvailable).not.toHaveBeenCalled();
      expect(localBackupService.init).not.toHaveBeenCalled();
    });

    it('should not look for it when the store holds data', async () => {
      opLogStore.loadStateCache.and.resolveTo({} as never);

      await initBackups();

      expect(legacySupDb.loadUnmigratedData).not.toHaveBeenCalled();
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('should not read the state snapshot when the op-log holds operations', async () => {
      opLogStore.getLastSeq.and.resolveTo(5);

      await initBackups();

      expect(opLogStore.loadStateCache).not.toHaveBeenCalled();
      expect(legacySupDb.loadUnmigratedData).not.toHaveBeenCalled();
      expect(localBackupService.askForFileStoreBackupIfAvailable).not.toHaveBeenCalled();
    });

    it('should not look for it while v13–v16 pf data awaits migration', async () => {
      const legacyPfDb = TestBed.inject(
        LegacyPfDbService,
      ) as jasmine.SpyObj<LegacyPfDbService>;
      legacyPfDb.hasUsableEntityData.and.resolveTo(true);

      await initBackups();

      expect(legacySupDb.loadUnmigratedData).not.toHaveBeenCalled();
    });

    it('should stay silent when no such data exists', async () => {
      legacySupDb.loadUnmigratedData.and.resolveTo(null);

      await initBackups();

      expect(confirmSpy).not.toHaveBeenCalled();
      expect(localBackupService.askForFileStoreBackupIfAvailable).toHaveBeenCalled();
    });
  });

  describe('raw rebuild recovery', () => {
    const callRecoveryCheck = async (): Promise<void> => {
      await (
        service as unknown as {
          _offerInterruptedRebuildRecoveryIfNeeded: () => Promise<void>;
        }
      )._offerInterruptedRebuildRecoveryIfNeeded();
    };

    it('should re-offer Undo after reload when a completed recovery token exists', async () => {
      const opLogStore = jasmine.createSpyObj('OperationLogStoreService', [
        'isRawRebuildIncomplete',
        'loadRawRebuildRecovery',
      ]);
      opLogStore.isRawRebuildIncomplete.and.resolveTo(false);
      opLogStore.loadRawRebuildRecovery.and.resolveTo({
        backupId: 'backup-4242',
        backupSavedAt: 4242,
        completedAt: 5000,
      });
      const syncService = jasmine.createSpyObj('OperationLogSyncService', [
        'offerInterruptedRebuildRecovery',
      ]);
      syncService.offerInterruptedRebuildRecovery.and.resolveTo();
      Object.assign(service as object, {
        _opLogStore: opLogStore,
        _injector: { get: () => syncService },
      });

      await callRecoveryCheck();

      expect(syncService.offerInterruptedRebuildRecovery).toHaveBeenCalled();
    });

    it('should not instantiate sync recovery when no marker exists', async () => {
      const opLogStore = jasmine.createSpyObj('OperationLogStoreService', [
        'isRawRebuildIncomplete',
        'loadRawRebuildRecovery',
      ]);
      opLogStore.isRawRebuildIncomplete.and.resolveTo(false);
      opLogStore.loadRawRebuildRecovery.and.resolveTo(null);
      const get = jasmine.createSpy('get');
      Object.assign(service as object, {
        _opLogStore: opLogStore,
        _injector: { get },
      });

      await callRecoveryCheck();

      expect(get).not.toHaveBeenCalled();
    });
  });

  describe('_isTourLikelyToBeShown (private)', () => {
    it('should return false if IS_SKIP_TOUR is set', () => {
      (localStorage.getItem as jasmine.Spy).and.callFake((key: string) => {
        if (key === LS.IS_SKIP_TOUR) return 'true';
        return null;
      });

      const result = (service as any)._isTourLikelyToBeShown();

      expect(result).toBe(false);
    });

    // Spy on the prototype getter rather than defining an own property on
    // `navigator`: an own property survives the test and shadows the prototype
    // getter for every later spec that spies on it.
    it('should return false for NIGHTWATCH user agent', () => {
      spyOnProperty(Navigator.prototype, 'userAgent', 'get').and.returnValue(
        'NIGHTWATCH',
      );

      const result = (service as any)._isTourLikelyToBeShown();

      expect(result).toBe(false);
    });

    it('should return false for PLAYWRIGHT user agent', () => {
      spyOnProperty(Navigator.prototype, 'userAgent', 'get').and.returnValue(
        'Something PLAYWRIGHT Something',
      );

      const result = (service as any)._isTourLikelyToBeShown();

      expect(result).toBe(false);
    });

    it('should return false when more than 2 projects exist', () => {
      // projectService.list returns signal with 3 projects in setup
      const result = (service as any)._isTourLikelyToBeShown();

      expect(result).toBe(false);
    });
  });

  describe('_initPlugins (private)', () => {
    it('should initialize plugins after sync completes', async () => {
      await (service as any)._initPlugins();

      expect(pluginService.initializePlugins).toHaveBeenCalled();
    });

    it('should handle plugin initialization errors gracefully', async () => {
      pluginService.initializePlugins.and.returnValue(
        Promise.reject(new Error('Plugin init failed')),
      );

      // Should not throw
      await expectAsync((service as any)._initPlugins()).toBeResolved();
    });
  });

  describe('_requestPersistence (private)', () => {
    // Same reason as the user-agent stub above: defining `storage` on
    // `navigator` itself leaks the mock into every later spec in the run.
    const stubStorage = (storage: unknown): void => {
      spyOnProperty(Navigator.prototype, 'storage', 'get').and.returnValue(
        storage as StorageManager,
      );
    };

    it('should request persistent storage', fakeAsync(() => {
      const mockStorage = {
        persisted: jasmine.createSpy().and.returnValue(Promise.resolve(false)),
        persist: jasmine.createSpy().and.returnValue(Promise.resolve(true)),
        estimate: jasmine.createSpy(),
      };
      stubStorage(mockStorage);

      (service as any)._requestPersistence();
      tick();

      expect(mockStorage.persisted).toHaveBeenCalled();
      expect(mockStorage.persist).toHaveBeenCalled();

      flush();
    }));

    it('should not request persistence if already persisted', fakeAsync(() => {
      const mockStorage = {
        persisted: jasmine.createSpy().and.returnValue(Promise.resolve(true)),
        persist: jasmine.createSpy(),
        estimate: jasmine.createSpy(),
      };
      stubStorage(mockStorage);

      (service as any)._requestPersistence();
      tick();

      expect(mockStorage.persisted).toHaveBeenCalled();
      expect(mockStorage.persist).not.toHaveBeenCalled();

      flush();
    }));

    it('should offer to open the sync settings when persistence is denied', async () => {
      spyOn(OnboardingHintService, 'isOnboardingInProgress').and.returnValue(false);
      stubStorage({
        persisted: () => Promise.resolve(false),
        persist: () => Promise.resolve(false),
      });
      const snackService = TestBed.inject(SnackService) as jasmine.SpyObj<SnackService>;
      const matDialog = TestBed.inject(MatDialog) as jasmine.SpyObj<MatDialog>;

      (service as any)._requestPersistence();
      await new Promise((resolve) => setTimeout(resolve));

      const params = snackService.open.calls.mostRecent().args[0] as SnackParams;
      expect(params.msg).toBe(T.GLOBAL_SNACK.PERSISTENCE_DISALLOWED);
      expect(params.actionStr).toBe(T.GLOBAL_SNACK.PERSISTENCE_DISALLOWED_SET_UP_SYNC);
      await params.actionFn!();
      expect(matDialog.open).toHaveBeenCalled();
    });
  });

  describe('_initOfflineBanner (private)', () => {
    // Note: This requires mocking isOnline$ which is complex
    // Basic test to ensure the method can be called
    it('should set up offline banner subscription', () => {
      expect(() => (service as any)._initOfflineBanner()).not.toThrow();
    });
  });
});
