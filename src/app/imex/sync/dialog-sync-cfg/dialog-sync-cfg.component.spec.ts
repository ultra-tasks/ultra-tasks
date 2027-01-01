import {
  ComponentFixture,
  fakeAsync,
  flushMicrotasks,
  TestBed,
  tick,
} from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import { FormlyModule } from '@ngx-formly/core';
import { EMPTY, of, Subject } from 'rxjs';
import { DialogSyncCfgComponent } from './dialog-sync-cfg.component';
import { SyncConfigService } from '../sync-config.service';
import { SyncWrapperService } from '../sync-wrapper.service';
import { SyncProviderManager } from '../../../op-log/sync-providers/provider-manager.service';
import { GlobalConfigService } from '../../../features/config/global-config.service';
import { SyncProviderId } from '../../../op-log/sync-providers/provider.const';
import { SyncConfig } from '../../../features/config/global-config.model';
import { SnackService } from '../../../core/snack/snack.service';
import { T } from '../../../t.const';
import { SyncLocalStateService } from '../../../op-log/sync/sync-local-state.service';
import { CertTrustService } from '../../../features/issue/cert-trust.service';
import { NativeSyncService } from '../../../features/native-sync/native-sync.service';
import { ULTRA_SYNC_SETUP } from '../sync-setup-options';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Component, input, output, signal } from '@angular/core';
import { AccountSyncSummaryComponent } from '../../../features/native-sync/account-sync-summary/account-sync-summary.component';
import { BackupService } from '../../../op-log/backup/backup.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import type { LocalFileSyncPrivateCfg } from '@sp/sync-providers/local-file';

describe('DialogSyncCfgComponent', () => {
  let component: DialogSyncCfgComponent;
  let fixture: ComponentFixture<DialogSyncCfgComponent>;
  let mockDialogRef: jasmine.SpyObj<MatDialogRef<DialogSyncCfgComponent>>;
  let mockSyncConfigService: jasmine.SpyObj<SyncConfigService>;
  let mockSyncWrapperService: jasmine.SpyObj<SyncWrapperService>;
  let mockProviderManager: jasmine.SpyObj<SyncProviderManager>;
  let mockGlobalConfigService: jasmine.SpyObj<GlobalConfigService>;
  let mockSnackService: jasmine.SpyObj<SnackService>;
  let mockMatDialog: jasmine.SpyObj<MatDialog>;
  let mockSyncLocalStateService: jasmine.SpyObj<SyncLocalStateService>;
  let mockCertTrustService: jasmine.SpyObj<CertTrustService>;

  const baseSyncConfig: SyncConfig = {
    isEnabled: false,
    syncProvider: null,
    syncInterval: 300000,
    encryptKey: '',
    isEncryptionEnabled: false,
    localFileSync: {} as any,
    webDav: {} as any,
    nextcloud: {} as any,
    superSync: {} as any,
  } as SyncConfig;

  beforeEach(async () => {
    mockDialogRef = jasmine.createSpyObj('MatDialogRef', [
      'close',
      'backdropClick',
      'keydownEvents',
    ]);
    // the discard guard listens to both
    mockDialogRef.backdropClick.and.returnValue(EMPTY);
    mockDialogRef.keydownEvents.and.returnValue(EMPTY);
    mockSyncConfigService = jasmine.createSpyObj('SyncConfigService', [
      'updateSettingsFromForm',
    ]);
    (mockSyncConfigService as any).syncSettingsForm$ = of(baseSyncConfig);
    mockSyncConfigService.updateSettingsFromForm.and.resolveTo();

    mockSyncWrapperService = jasmine.createSpyObj('SyncWrapperService', [
      'configuredAuthForSyncProviderIfNecessary',
      'sync',
      'markPromptEncryptionAfterSetupSync',
      'forceUpload',
      'runWithSyncBlocked',
    ]);
    mockSyncWrapperService.sync.and.resolveTo();
    mockSyncWrapperService.runWithSyncBlocked.and.callFake(async (run) => run());
    mockSyncLocalStateService = jasmine.createSpyObj('SyncLocalStateService', [
      'confirmOverwriteOfUndecryptableRemoteOps',
    ]);
    mockSyncLocalStateService.confirmOverwriteOfUndecryptableRemoteOps.and.returnValue(
      true,
    );

    mockProviderManager = jasmine.createSpyObj('SyncProviderManager', [
      'getProviderById',
      'getAllProviders',
      'notifyProviderTargetChanged',
      'markSwitchFromNative',
    ]);
    mockProviderManager.getAllProviders.and.resolveTo([]);

    mockGlobalConfigService = jasmine.createSpyObj('GlobalConfigService', [], {
      sync$: of(baseSyncConfig),
    });

    mockSnackService = jasmine.createSpyObj('SnackService', ['open']);
    mockCertTrustService = jasmine.createSpyObj('CertTrustService', ['setPendingConfig']);
    mockCertTrustService.setPendingConfig.and.resolveTo();
    mockMatDialog = jasmine.createSpyObj('MatDialog', ['open', 'closeAll']);
    // Default: the file-based setup encryption dialog is dismissed/skipped.
    mockMatDialog.open.and.returnValue({
      afterClosed: () => of(undefined),
    } as any);

    TestBed.configureTestingModule({
      imports: [
        DialogSyncCfgComponent,
        TranslateModule.forRoot(),
        FormlyModule.forRoot(),
      ],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: SyncConfigService, useValue: mockSyncConfigService },
        { provide: SyncWrapperService, useValue: mockSyncWrapperService },
        { provide: SyncProviderManager, useValue: mockProviderManager },
        { provide: GlobalConfigService, useValue: mockGlobalConfigService },
        { provide: SnackService, useValue: mockSnackService },
        { provide: MatDialog, useValue: mockMatDialog },
        { provide: SyncLocalStateService, useValue: mockSyncLocalStateService },
        { provide: CertTrustService, useValue: mockCertTrustService },
        { provide: NativeSyncService, useValue: { configured: () => false } },
        {
          provide: BackupService,
          useValue: {
            captureImportBackup: jasmine
              .createSpy('captureImportBackup')
              .and.resolveTo({}),
          },
        },
        {
          provide: OperationWriteFlushService,
          useValue: { flushPendingWrites: async () => undefined },
        },
      ],
    });
    // Replace the Formly-based template with a minimal placeholder so we can
    // test the save() business logic without registering every Formly field type.
    TestBed.overrideComponent(DialogSyncCfgComponent, {
      set: { template: '' },
    });
    await TestBed.compileComponents();

    fixture = TestBed.createComponent(DialogSyncCfgComponent);
    component = fixture.componentInstance;
  });

  describe('Ultra Tasks account setup', () => {
    it('waits for initial sync settings before accepting a provider choice', () => {
      const settings = new Subject<SyncConfig>();
      (
        mockSyncConfigService as unknown as { syncSettingsForm$: typeof settings }
      ).syncSettingsForm$ = settings;
      const pending = TestBed.createComponent(DialogSyncCfgComponent).componentInstance;

      expect(pending.isInitialSettingsLoading()).toBeTrue();
      pending.selectSetupProvider(SyncProviderId.WebDAV);
      expect(pending.setupProvider()).toBe(ULTRA_SYNC_SETUP);

      settings.next({ ...baseSyncConfig, syncProvider: SyncProviderId.SuperSync });
      expect(pending.isInitialSettingsUnavailable()).toBeFalse();
      expect(pending.savedProvider()).toBe(SyncProviderId.SuperSync);
      pending.selectSetupProvider(SyncProviderId.WebDAV);
      expect(pending.setupProvider()).toBe(SyncProviderId.WebDAV);
    });

    it('allows retrying an initial sync settings load that fails', async () => {
      const settings = new Subject<SyncConfig>();
      const service = mockSyncConfigService as unknown as {
        syncSettingsForm$: typeof mockGlobalConfigService.sync$;
      };
      service.syncSettingsForm$ = settings;
      const pending = TestBed.createComponent(DialogSyncCfgComponent).componentInstance;
      settings.error(new Error('settings load failed'));

      expect(pending.isInitialSettingsLoading()).toBeFalse();
      expect(pending.isInitialSettingsLoadFailed()).toBeTrue();
      await pending.save();
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      pending.selectSetupProvider(SyncProviderId.WebDAV);
      expect(pending.setupProvider()).toBe(ULTRA_SYNC_SETUP);

      service.syncSettingsForm$ = of(baseSyncConfig);
      pending.retryInitialSettings();
      expect(pending.isInitialSettingsUnavailable()).toBeFalse();
      pending.selectSetupProvider(SyncProviderId.WebDAV);
      expect(pending.setupProvider()).toBe(SyncProviderId.WebDAV);
    });

    it('retains dormant configured providers while excluding providers with no stored configuration', fakeAsync(() => {
      mockProviderManager.getAllProviders.and.resolveTo([
        {
          id: SyncProviderId.Dropbox,
          privateCfg: { load: async () => ({ encryptKey: 'saved-key-fixture' }) },
        },
        { id: SyncProviderId.Nextcloud, privateCfg: { load: async () => null } },
      ] as unknown as Awaited<ReturnType<SyncProviderManager['getAllProviders']>>);
      (
        mockSyncConfigService as unknown as {
          syncSettingsForm$: typeof mockGlobalConfigService.sync$;
        }
      ).syncSettingsForm$ = of({
        ...baseSyncConfig,
        syncProvider: SyncProviderId.OneDrive,
      });
      const saved = TestBed.createComponent(DialogSyncCfgComponent).componentInstance;
      flushMicrotasks();
      expect(
        saved.setupOptions().some((option) => option.value === SyncProviderId.Dropbox),
      ).toBeTrue();
      expect(
        saved.setupOptions().some((option) => option.value === SyncProviderId.Nextcloud),
      ).toBeFalse();
      expect(saved.setupProvider()).toBe(ULTRA_SYNC_SETUP);
    }));
    it('closes the underlying Account window when continuing to the Ultra Tasks account', () => {
      component.openUltraSync();
      expect(mockMatDialog.closeAll).toHaveBeenCalled();
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
    });
    it('defaults new setup to the Ultra Tasks account without persisting a legacy target', () => {
      expect(component.setupProvider()).toBe(ULTRA_SYNC_SETUP);
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      expect(
        component.fields().some((field) => field.key === 'syncProvider'),
      ).toBeFalse();
    });

    it('loads the selected basic provider without saving until confirmed', fakeAsync(() => {
      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      expect(component.setupProvider()).toBe(SyncProviderId.WebDAV);
      expect(component.form.get('syncProvider')?.value).toBe(SyncProviderId.WebDAV);
      expect(component._tmpUpdatedCfg.syncProvider).toBe(SyncProviderId.WebDAV);
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
    }));

    it('waits for the selected provider settings before showing its form', fakeAsync(() => {
      let finishLoad!: (value: null) => void;
      const load = new Promise<null>((resolve) => (finishLoad = resolve));
      mockProviderManager.getProviderById.and.resolveTo({
        privateCfg: { load: () => load },
      } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>);
      const previousModel = component._tmpUpdatedCfg;

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      expect(component.isProviderConfigLoading()).toBeTrue();

      finishLoad(null);
      flushMicrotasks();
      expect(component.isProviderConfigLoading()).toBeFalse();
      expect(component._tmpUpdatedCfg).not.toBe(previousModel);
      expect(component._tmpUpdatedCfg.syncProvider).toBe(SyncProviderId.WebDAV);
    }));

    it('ignores a pending provider load after switching to the Ultra Tasks account', fakeAsync(() => {
      let finishLoad!: (value: { encryptKey: string }) => void;
      const load = new Promise<{ encryptKey: string }>(
        (resolve) => (finishLoad = resolve),
      );
      mockProviderManager.getProviderById.and.resolveTo({
        privateCfg: { load: () => load },
      } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>);

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      component.selectSetupProvider(ULTRA_SYNC_SETUP);
      finishLoad({ encryptKey: 'stale-provider-key' });
      flushMicrotasks();

      expect(component.setupProvider()).toBe(ULTRA_SYNC_SETUP);
      expect(component.isProviderConfigLoading()).toBeFalse();
      expect(component.isProviderConfigLoadFailed()).toBeFalse();
      expect(component._tmpUpdatedCfg.encryptKey).not.toBe('stale-provider-key');
    }));

    it('allows retrying a failed provider settings load', fakeAsync(() => {
      const load = jasmine.createSpy('load').and.rejectWith(new Error('load failed'));
      mockProviderManager.getProviderById.and.resolveTo({
        privateCfg: { load },
      } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>);

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      expect(component.isProviderConfigLoading()).toBeFalse();
      expect(component.isProviderConfigLoadFailed()).toBeTrue();
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();

      load.and.resolveTo(null);
      component.retryProviderConfig();
      flushMicrotasks();
      expect(component.isProviderConfigLoadFailed()).toBeFalse();
      expect(component._tmpUpdatedCfg.syncProvider).toBe(SyncProviderId.WebDAV);
    }));

    it('ignores a failure from an older provider load', fakeAsync(() => {
      let rejectOldLoad!: (reason: Error) => void;
      const oldLoad = new Promise<null>((_resolve, reject) => (rejectOldLoad = reject));
      const oldProvider = {
        privateCfg: { load: () => oldLoad },
      } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      const newProvider = {
        privateCfg: { load: async () => null },
      } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      mockProviderManager.getProviderById.and.callFake(async (providerId) =>
        providerId === SyncProviderId.WebDAV ? oldProvider : newProvider,
      );

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      component.selectSetupProvider(SyncProviderId.OneDrive);
      flushMicrotasks();
      rejectOldLoad(new Error('stale load failed'));
      flushMicrotasks();

      expect(component.setupProvider()).toBe(SyncProviderId.OneDrive);
      expect(component._tmpUpdatedCfg.syncProvider).toBe(SyncProviderId.OneDrive);
      expect(component.isProviderConfigLoading()).toBeFalse();
      expect(component.isProviderConfigLoadFailed()).toBeFalse();
    }));

    it('preserves unsaved common settings when a provider is selected', fakeAsync(() => {
      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();
      component.form.addControl('syncInterval', new FormControl(60000));
      component.form.addControl('isManualSyncOnly', new FormControl(true));
      component.form.addControl('isCompressionEnabled', new FormControl(false));
      component.form.addControl('isUseSplitSyncFiles', new FormControl(true));
      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();

      expect(component._tmpUpdatedCfg.syncInterval).toBe(60000);
      expect(component._tmpUpdatedCfg.isManualSyncOnly).toBeTrue();
      expect(component._tmpUpdatedCfg.isCompressionEnabled).toBeFalse();
      expect(component._tmpUpdatedCfg.isUseSplitSyncFiles).toBeTrue();
    }));

    it('keeps unsaved provider drafts and encryption keys separate', fakeAsync(() => {
      let superEncryptionKey = 'super-key';
      mockProviderManager.getProviderById.and.callFake(async (providerId) => {
        const privateCfg =
          providerId === SyncProviderId.SuperSync
            ? { accessToken: 'saved-token', encryptKey: superEncryptionKey }
            : { userName: 'saved-user', encryptKey: 'webdav-key' };
        return {
          privateCfg: { load: async () => privateCfg },
        } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      });

      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();
      const tokenControl = new FormControl('draft-token');
      tokenControl.markAsDirty();
      component.form.addControl(
        'superSync',
        new FormGroup({ accessToken: tokenControl }),
      );
      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      expect(component._tmpUpdatedCfg.encryptKey).toBe('webdav-key');

      superEncryptionKey = 'rotated-super-key';
      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();
      expect(component._tmpUpdatedCfg.superSync?.accessToken).toBe('draft-token');
      expect(component._tmpUpdatedCfg.encryptKey).toBe('rotated-super-key');
    }));

    it('uses fresh credentials for untouched provider fields', fakeAsync(() => {
      let token = 'saved-token';
      mockProviderManager.getProviderById.and.callFake(async (providerId) => {
        return {
          privateCfg: {
            load: async () =>
              providerId === SyncProviderId.SuperSync ? { accessToken: token } : null,
          },
        } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      });

      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();
      component.form.addControl(
        'superSync',
        new FormGroup({ accessToken: new FormControl(token) }),
      );
      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      token = 'rotated-token';
      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();

      expect(component._tmpUpdatedCfg.superSync?.accessToken).toBe('rotated-token');
    }));

    it('uses newly saved credentials instead of a first-setup default', fakeAsync(() => {
      let savedConfig: { accessToken: string; encryptKey: string } | null = null;
      mockProviderManager.getProviderById.and.callFake(async (providerId) => {
        return {
          privateCfg: {
            load: async () =>
              providerId === SyncProviderId.SuperSync ? savedConfig : null,
          },
        } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      });

      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();
      component.form.addControl(
        'superSync',
        new FormGroup({ accessToken: new FormControl('initial-value') }),
      );
      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      savedConfig = { accessToken: 'fresh-token', encryptKey: 'fresh-key' };
      component.selectSetupProvider(SyncProviderId.SuperSync);
      flushMicrotasks();

      expect(component._tmpUpdatedCfg.superSync?.accessToken).toBe('fresh-token');
      expect(component._tmpUpdatedCfg.encryptKey).toBe('fresh-key');
    }));

    it('retains an Android folder picked before switching providers', fakeAsync(() => {
      mockProviderManager.getProviderById.and.callFake(async (providerId) => {
        return {
          privateCfg: {
            load: async () =>
              providerId === SyncProviderId.LocalFile
                ? { safFolderUri: 'content://saved-folder' }
                : null,
          },
        } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      });
      component.selectSetupProvider(SyncProviderId.LocalFile);
      flushMicrotasks();
      const folder = new FormControl('content://saved-folder');
      component.form.addControl('localFileSync', new FormGroup({ safFolderUri: folder }));
      // Formly's Android picker sets the control value programmatically and
      // marks the containing form dirty, not the individual control.
      folder.setValue('content://new-folder');
      component.form.markAsDirty();

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      component.selectSetupProvider(SyncProviderId.LocalFile);
      flushMicrotasks();

      expect(
        (component._tmpUpdatedCfg.localFileSync as LocalFileSyncPrivateCfg | undefined)
          ?.safFolderUri,
      ).toBe('content://new-folder');
    }));

    it('retains a detected Nextcloud user ID when switching away and back', fakeAsync(() => {
      mockProviderManager.getProviderById.and.callFake(async (providerId) => {
        return {
          privateCfg: {
            load: async () =>
              providerId === SyncProviderId.Nextcloud
                ? { userName: 'alice@example.com', loginName: '' }
                : null,
          },
        } as unknown as Awaited<ReturnType<SyncProviderManager['getProviderById']>>;
      });
      component.selectSetupProvider(SyncProviderId.Nextcloud);
      flushMicrotasks();
      component.form.addControl(
        'nextcloud',
        new FormGroup({
          userName: new FormControl('alice@example.com'),
          loginName: new FormControl(''),
        }),
      );
      (
        component as unknown as {
          _applyDetectedUserIdResult: (result: {
            success: boolean;
            userId: string;
          }) => void;
        }
      )._applyDetectedUserIdResult({ success: true, userId: 'alice' });

      component.selectSetupProvider(SyncProviderId.WebDAV);
      flushMicrotasks();
      component.selectSetupProvider(SyncProviderId.Nextcloud);
      flushMicrotasks();

      expect(component._tmpUpdatedCfg.nextcloud?.userName).toBe('alice');
      expect(component._tmpUpdatedCfg.nextcloud?.loginName).toBe('alice@example.com');
    }));

    it('keeps a saved enabled deprecated connection selected', () => {
      (
        mockSyncConfigService as unknown as {
          syncSettingsForm$: typeof mockGlobalConfigService.sync$;
        }
      ).syncSettingsForm$ = of({
        ...baseSyncConfig,
        isEnabled: true,
        syncProvider: SyncProviderId.Dropbox,
      });
      const saved = TestBed.createComponent(DialogSyncCfgComponent).componentInstance;
      expect(saved.setupProvider()).toBe(SyncProviderId.Dropbox);
      expect(saved.legacyProvider()).toBeTrue();
      expect(
        saved.setupOptions().some((option) => option.value === SyncProviderId.Dropbox),
      ).toBeTrue();
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
    });
  });

  describe('save() — LocalFile pending folder commit (#9075)', () => {
    let commitSpy: jasmine.Spy;
    let originalEa: unknown;

    const setupSaveWithProvider = (providerId: SyncProviderId): void => {
      const providerStub = {
        id: providerId,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
        privateCfg: { load: jasmine.createSpy('load').and.resolveTo(null) },
      };
      mockProviderManager.getProviderById.and.resolveTo(providerStub as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: true,
      });
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: providerId,
        isEnabled: true,
      };
    };

    beforeEach(() => {
      commitSpy = jasmine
        .createSpy('commitPickedDirectory')
        .and.resolveTo({ path: '/new-folder', isChanged: true });
      originalEa = (window as { ea?: unknown }).ea;
      (window as { ea?: unknown }).ea = {
        commitPickedDirectory: commitSpy,
        discardPickedDirectory: jasmine
          .createSpy('discardPickedDirectory')
          .and.resolveTo(),
      };
    });

    afterEach(() => {
      // window.ea is global — a leaked stub would flip other specs into
      // "Electron mode".
      (window as { ea?: unknown }).ea = originalEa;
    });

    it('commits the pending folder and asserts the target change on a real move', async () => {
      setupSaveWithProvider(SyncProviderId.LocalFile);

      await component.save();

      expect(commitSpy).toHaveBeenCalledTimes(1);
      expect(mockProviderManager.notifyProviderTargetChanged).toHaveBeenCalledTimes(1);
      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('does NOT wipe per-target state when re-picking the same folder or without a pick', async () => {
      setupSaveWithProvider(SyncProviderId.LocalFile);
      commitSpy.and.resolveTo({ path: '/same-folder', isChanged: false });
      await component.save();
      expect(mockProviderManager.notifyProviderTargetChanged).not.toHaveBeenCalled();

      // Routine save without a pick this session → main returns null.
      mockDialogRef.close.calls.reset();
      commitSpy.and.resolveTo(null);
      await component.save();
      expect(mockProviderManager.notifyProviderTargetChanged).not.toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('keeps the dialog open and saves nothing when the commit fails, then retries cleanly', async () => {
      // Folder deleted between pick and Save: the old target must stay live
      // and the user must get the chance to re-pick or cancel.
      setupSaveWithProvider(SyncProviderId.LocalFile);
      commitSpy.and.rejectWith(new Error('ENOENT'));

      await component.save();

      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({ type: 'ERROR' }),
      );
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      expect(mockDialogRef.close).not.toHaveBeenCalled();

      // A second Save after the user re-picked must go through normally.
      commitSpy.and.resolveTo({ path: '/recovered', isChanged: true });
      await component.save();
      expect(mockProviderManager.notifyProviderTargetChanged).toHaveBeenCalledTimes(1);
      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalledTimes(1);
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('treats a safe Error VALUE from main as the failure path (IPC contract)', async () => {
      setupSaveWithProvider(SyncProviderId.LocalFile);
      commitSpy.and.resolveTo(new Error('COMMIT_PICKED_DIRECTORY failed: Error'));

      await component.save();

      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({ type: 'ERROR' }),
      );
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('does not commit when saving a different provider after a LocalFile pick', async () => {
      setupSaveWithProvider(SyncProviderId.WebDAV);

      await component.save();

      expect(commitSpy).not.toHaveBeenCalled();
      expect(mockProviderManager.notifyProviderTargetChanged).not.toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('is a no-op on platforms without a main-side pending slot (Android/web)', async () => {
      (window as { ea?: unknown }).ea = undefined;
      setupSaveWithProvider(SyncProviderId.LocalFile);

      await component.save();

      expect(mockProviderManager.notifyProviderTargetChanged).not.toHaveBeenCalled();
      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('discards the pending pick when the dialog is destroyed without a save', async () => {
      const discardSpy = (
        window as unknown as { ea: { discardPickedDirectory: jasmine.Spy } }
      ).ea.discardPickedDirectory;

      fixture.destroy();

      expect(discardSpy).toHaveBeenCalledTimes(1);
      expect(commitSpy).not.toHaveBeenCalled();
    });
  });

  describe('save() — in-flight guard', () => {
    it('blocks another save, provider changes, and closing until the save settles', async () => {
      let finishAuth!: (value: { wasConfigured: boolean }) => void;
      const auth = new Promise<{ wasConfigured: boolean }>((resolve) => {
        finishAuth = resolve;
      });
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.returnValue(
        auth,
      );
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.WebDAV,
      } as Awaited<ReturnType<SyncProviderManager['getProviderById']>>);
      component.setupProvider.set(SyncProviderId.WebDAV);
      component._tmpUpdatedCfg = {
        ...component._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      const pending = component.save();
      await Promise.resolve();
      expect(component.isSaving()).toBeTrue();
      expect(mockDialogRef.disableClose).toBeTrue();

      await component.save();
      component.selectSetupProvider(ULTRA_SYNC_SETUP);
      component.close();
      component.openUltraSync();
      expect(component.setupProvider()).toBe(SyncProviderId.WebDAV);
      expect(mockDialogRef.close).not.toHaveBeenCalled();
      expect(mockMatDialog.closeAll).not.toHaveBeenCalled();
      expect(
        mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary,
      ).toHaveBeenCalledTimes(1);

      finishAuth({ wasConfigured: false });
      await pending;
      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalledTimes(1);
      expect(component.isSaving()).toBeFalse();
      expect(mockDialogRef.disableClose).not.toBeTrue();
    });

    it('unlocks the dialog and reports an error if a save step rejects', async () => {
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.rejectWith(
        new Error('authentication failed'),
      );
      component._tmpUpdatedCfg = {
        ...component._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      await component.save();

      expect(component.isSaving()).toBeFalse();
      expect(mockDialogRef.disableClose).not.toBeTrue();
      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      expect(mockSnackService.open).toHaveBeenCalledWith({
        type: 'ERROR',
        msg: T.SYNC_SETUP.SAVE_FAILED,
      });
      component.close();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });

    it('restores a pre-existing disableClose setting after a save step rejects', async () => {
      mockDialogRef.disableClose = true;
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.rejectWith(
        new Error('authentication failed'),
      );
      component._tmpUpdatedCfg = {
        ...component._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      await component.save();

      expect(component.isSaving()).toBeFalse();
      expect(mockDialogRef.disableClose).toBeTrue();
    });
  });

  describe('save() — auth cancelled (reproduces issue #7131)', () => {
    it('should NOT close dialog when Dropbox auth is cancelled and provider is not ready', async () => {
      const providerNeedingAuth = {
        id: SyncProviderId.Dropbox,
        getAuthHelper: () => Promise.resolve({} as any),
        isReady: jasmine.createSpy('isReady').and.resolveTo(false),
      };
      mockProviderManager.getProviderById.and.resolveTo(providerNeedingAuth as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.Dropbox,
        isEnabled: true,
      };

      await component.save();

      expect(mockDialogRef.close).not.toHaveBeenCalled();
      expect(component.isSaving()).toBeFalse();
      expect(mockDialogRef.disableClose).not.toBeTrue();
    });

    it('should NOT save config when Dropbox auth is cancelled and provider is not ready', async () => {
      const providerNeedingAuth = {
        id: SyncProviderId.Dropbox,
        getAuthHelper: () => Promise.resolve({} as any),
        isReady: jasmine.createSpy('isReady').and.resolveTo(false),
      };
      mockProviderManager.getProviderById.and.resolveTo(providerNeedingAuth as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.Dropbox,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
    });

    it('should NOT trigger sync when auth is cancelled', async () => {
      const providerNeedingAuth = {
        id: SyncProviderId.Dropbox,
        getAuthHelper: () => Promise.resolve({} as any),
        isReady: jasmine.createSpy('isReady').and.resolveTo(false),
      };
      mockProviderManager.getProviderById.and.resolveTo(providerNeedingAuth as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.Dropbox,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncWrapperService.sync).not.toHaveBeenCalled();
    });
  });

  describe('save() — auth succeeds', () => {
    it('should close dialog and save config when Dropbox auth succeeds', async () => {
      const configuredProvider = {
        id: SyncProviderId.Dropbox,
        getAuthHelper: () => Promise.resolve({} as any),
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      };
      mockProviderManager.getProviderById.and.resolveTo(configuredProvider as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: true,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.Dropbox,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });
  });

  describe('save() — SuperSync fresh-setup encryption prompt flag', () => {
    // navigator.onLine is false in the sandbox; pin it explicitly so the
    // online-gated sync branch runs deterministically regardless of environment.
    const setOnline = (isOnline: boolean): void => {
      spyOnProperty(navigator, 'onLine', 'get').and.returnValue(isOnline);
    };
    const forceOnline = (): void => setOnline(true);

    const superSyncProvider = {
      id: SyncProviderId.SuperSync,
      isReady: jasmine.createSpy('isReady').and.resolveTo(true),
    };

    it('flags the setup sync when SuperSync is enabled from a disabled state (fresh setup)', async () => {
      forceOnline();
      mockProviderManager.getProviderById.and.resolveTo(superSyncProvider as any);

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        isEnabled: true,
        _isInitialSetup: true,
      };

      await component.save();

      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).toHaveBeenCalledTimes(1);
    });

    it('arms the flag even when offline (setup sync runs once back online)', async () => {
      // Regression guard: the flag must be armed OUTSIDE the isOnline() gate, else
      // an offline SuperSync setup silently syncs unencrypted with no prompt later.
      setOnline(false);
      mockProviderManager.getProviderById.and.resolveTo(superSyncProvider as any);

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        isEnabled: true,
        _isInitialSetup: true,
      };

      await component.save();

      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).toHaveBeenCalledTimes(1);
      // Offline → no sync kicked off this session.
      expect(mockSyncWrapperService.sync).not.toHaveBeenCalled();
    });

    it('does NOT flag when re-saving an already-established SuperSync config', async () => {
      forceOnline();
      mockProviderManager.getProviderById.and.resolveTo(superSyncProvider as any);
      (component as any)._initialProviderId = SyncProviderId.SuperSync;

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        isEnabled: true,
        _isInitialSetup: false,
      };

      await component.save();

      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).not.toHaveBeenCalled();
    });

    it('flags setup sync when switching to an unconfigured SuperSync provider', async () => {
      forceOnline();
      mockProviderManager.getProviderById.and.resolveTo(superSyncProvider as any);
      (component as any)._initialProviderId = SyncProviderId.WebDAV;
      (component as any)._selectedProviderWasConfigured = false;
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        isEnabled: true,
        _isInitialSetup: false,
      };

      await component.save();

      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).toHaveBeenCalledTimes(1);
    });

    it('does NOT flag setup when returning to an already-configured SuperSync provider', async () => {
      forceOnline();
      mockProviderManager.getProviderById.and.resolveTo(superSyncProvider as any);
      (component as any)._initialProviderId = SyncProviderId.WebDAV;
      (component as any)._selectedProviderWasConfigured = true;
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        isEnabled: true,
        _isInitialSetup: false,
      };

      await component.save();

      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).not.toHaveBeenCalled();
    });
  });

  describe('save() — file-based pre-upload encryption (collect password)', () => {
    const setOnline = (isOnline: boolean): void => {
      spyOnProperty(navigator, 'onLine', 'get').and.returnValue(isOnline);
    };

    const mockDialogResult = (result: unknown): void => {
      mockMatDialog.open.and.returnValue({ afterClosed: () => of(result) } as any);
    };

    beforeEach(() => {
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.WebDAV,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      } as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      } as any);
    });

    const setFreshWebdavCfg = (overrides: Partial<SyncConfig> = {}): void => {
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
        isEncryptionEnabled: false,
        _isInitialSetup: true,
        ...overrides,
      };
    };

    const savedConfig = (): SyncConfig =>
      mockSyncConfigService.updateSettingsFromForm.calls.mostRecent()
        .args[0] as SyncConfig;

    it('persists the entered key + isEncryptionEnabled in the SAME config save (first sync encrypts)', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'hunter2-secret' });
      setFreshWebdavCfg();

      await component.save();

      expect(mockMatDialog.open).toHaveBeenCalledTimes(1);
      const cfg = savedConfig();
      expect(cfg.encryptKey).toBe('hunter2-secret');
      expect(cfg.isEncryptionEnabled).toBeTrue();
      // Normal setup sync still runs — encrypted via config, no separate upload.
      expect(mockSyncWrapperService.sync).toHaveBeenCalledOnceWith(true);
    });

    it('saves without encryption when the user skips the prompt', async () => {
      setOnline(true);
      mockDialogResult({ success: false });
      setFreshWebdavCfg();

      await component.save();

      expect(mockMatDialog.open).toHaveBeenCalledTimes(1);
      const cfg = savedConfig();
      expect(cfg.encryptKey).toBe('');
      expect(cfg.isEncryptionEnabled).toBeFalse();
      expect(mockSyncWrapperService.sync).toHaveBeenCalledOnceWith(true);
    });

    it('does NOT prompt when re-saving an already-configured provider (not a fresh setup)', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'unused' });
      (component as any)._initialProviderId = SyncProviderId.WebDAV;
      setFreshWebdavCfg({ _isInitialSetup: false } as any);

      await component.save();

      expect(mockMatDialog.open).not.toHaveBeenCalled();
      expect(savedConfig().isEncryptionEnabled).toBeFalse();
    });

    it('offers encryption setup when switching to an unconfigured WebDAV provider', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'provider-switch-password' });
      (component as any)._initialProviderId = SyncProviderId.SuperSync;
      (component as any)._selectedProviderWasConfigured = false;
      setFreshWebdavCfg({ _isInitialSetup: false } as any);

      await component.save();

      expect(mockMatDialog.open).toHaveBeenCalledTimes(1);
      expect(savedConfig().encryptKey).toBe('provider-switch-password');
      expect(savedConfig().isEncryptionEnabled).toBeTrue();
    });

    it('does NOT offer a new key when returning to a configured WebDAV provider', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'incompatible-new-password' });
      (component as any)._initialProviderId = SyncProviderId.SuperSync;
      (component as any)._selectedProviderWasConfigured = true;
      setFreshWebdavCfg({ _isInitialSetup: false } as any);

      await component.save();

      expect(mockMatDialog.open).not.toHaveBeenCalled();
      expect(savedConfig().encryptKey).toBe('');
      expect(savedConfig().isEncryptionEnabled).toBeFalse();
    });

    it('does NOT prompt when encryption is already enabled', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'unused' });
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.WebDAV,
        privateCfg: {
          load: jasmine.createSpy('load').and.resolveTo({
            encryptKey: 'stored-webdav-key',
            isEncryptionEnabled: true,
          }),
        },
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      } as any);
      setFreshWebdavCfg({ isEncryptionEnabled: true });

      await component.save();

      expect(mockMatDialog.open).not.toHaveBeenCalled();
      expect(savedConfig().encryptKey).toBe('stored-webdav-key');
      expect(savedConfig().isEncryptionEnabled).toBeTrue();
    });

    it('does NOT prompt for a non-file-based provider (SuperSync)', async () => {
      setOnline(true);
      mockDialogResult({ success: true, password: 'unused' });
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.SuperSync,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      } as any);
      setFreshWebdavCfg({ syncProvider: SyncProviderId.SuperSync });

      await component.save();

      expect(mockMatDialog.open).not.toHaveBeenCalled();
      // SuperSync keeps its separate post-setup prompt path.
      expect(
        mockSyncWrapperService.markPromptEncryptionAfterSetupSync,
      ).toHaveBeenCalledTimes(1);
    });

    it('offers the prompt even offline (key is config, applied on the next sync)', async () => {
      setOnline(false);
      mockDialogResult({ success: true, password: 'offline-pw' });
      setFreshWebdavCfg();

      await component.save();

      expect(mockMatDialog.open).toHaveBeenCalledTimes(1);
      const cfg = savedConfig();
      expect(cfg.encryptKey).toBe('offline-pw');
      expect(cfg.isEncryptionEnabled).toBeTrue();
      // Offline → no immediate sync, but encryption is already persisted.
      expect(mockSyncWrapperService.sync).not.toHaveBeenCalled();
    });
  });

  describe('save() — provider without auth requirement', () => {
    it('disconnects an unlocked Ultra Tasks account session before it is locked', async () => {
      let unlocked = true;
      const disconnect = jasmine.createSpy('disconnect').and.callFake(async () => {
        expect(unlocked).toBeTrue();
      });
      Object.assign(component.native, {
        configured: () => true,
        unlocked: () => unlocked,
        error: () => '',
        syncNow: jasmine.createSpy('syncNow').and.resolveTo(),
        lock: jasmine.createSpy('lock').and.callFake(async () => {
          unlocked = false;
        }),
        disconnect,
      });
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.WebDAV,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      } as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });
      component._tmpUpdatedCfg = {
        ...component._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      await component.save();

      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
    });

    it('does not enable the next provider when online disconnection fails', async () => {
      const backups = TestBed.inject(BackupService);
      Object.assign(component.native, {
        configured: () => true,
        unlocked: () => true,
        error: () => '',
        syncNow: jasmine.createSpy('syncNow').and.resolveTo(),
        disconnect: jasmine.createSpy('disconnect').and.callFake(async () => {
          expect(backups.captureImportBackup).toHaveBeenCalledWith('LOCAL_IMPORT');
          throw new Error('Could not revoke the session');
        }),
      });
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.WebDAV,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      } as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });
      component._tmpUpdatedCfg = {
        ...component._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();
      expect(mockDialogRef.close).not.toHaveBeenCalled();
      expect(mockSnackService.open).toHaveBeenCalledWith({
        type: 'ERROR',
        msg: T.SYNC_SETUP.SWITCH_FAILED,
      });
    });

    it('should close dialog and save config for WebDAV (no getAuthHelper)', async () => {
      const webdavProvider = {
        id: SyncProviderId.WebDAV,
        // no getAuthHelper
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      };
      mockProviderManager.getProviderById.and.resolveTo(webdavProvider as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.WebDAV,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });
  });

  describe('provider changes', () => {
    it('clears the previous provider encryption when the new provider has none', fakeAsync(() => {
      const syncProviderControl = new FormControl<SyncProviderId | null>(null);
      component.form = new FormGroup({
        syncProvider: syncProviderControl,
      }) as unknown as typeof component.form;
      mockProviderManager.getProviderById.and.resolveTo({
        privateCfg: {
          load: jasmine.createSpy('load').and.resolveTo(null),
        },
      } as any);
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.SuperSync,
        encryptKey: 'super-sync-secret',
        isEncryptionEnabled: true,
      };

      component.ngAfterViewInit();
      tick();
      syncProviderControl.setValue(SyncProviderId.WebDAV);
      flushMicrotasks();

      expect((component as any)._tmpUpdatedCfg.encryptKey).toBe('');
      expect((component as any)._tmpUpdatedCfg.isEncryptionEnabled).toBeFalse();
    }));

    it('records the provider active when the dialog opens', () => {
      fixture.destroy();
      (mockSyncConfigService as any).syncSettingsForm$ = of({
        ...baseSyncConfig,
        isEnabled: true,
        syncProvider: SyncProviderId.WebDAV,
      });

      fixture = TestBed.createComponent(DialogSyncCfgComponent);
      component = fixture.componentInstance;

      expect((component as any)._tmpUpdatedCfg._activeProviderId).toBe(
        SyncProviderId.WebDAV,
      );
    });

    it('waits for the selected provider config before saving', fakeAsync(() => {
      let resolvePrivateCfg: (value: null) => void = () => undefined;
      const privateCfgPromise = new Promise<null>((resolve) => {
        resolvePrivateCfg = resolve;
      });
      const syncProviderControl = new FormControl<SyncProviderId | null>(null);
      component.form = new FormGroup({
        syncProvider: syncProviderControl,
        encryptKey: new FormControl('stale-super-sync-key'),
        isEncryptionEnabled: new FormControl(true),
      }) as unknown as typeof component.form;
      mockProviderManager.getProviderById.and.resolveTo({
        privateCfg: {
          load: jasmine.createSpy('load').and.returnValue(privateCfgPromise),
        },
      } as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        encryptKey: 'stale-super-sync-key',
        isEncryptionEnabled: true,
      };
      // The setup-encryption dialog is lazy-loaded with a native import(),
      // which fakeAsync cannot flush; skipping it is not what this test covers.
      spyOn(component as any, '_collectFileBasedSetupEncryptionKey').and.resolveTo(null);

      component.ngAfterViewInit();
      tick();
      syncProviderControl.setValue(SyncProviderId.WebDAV);
      void component.save();
      flushMicrotasks();

      expect(mockSyncConfigService.updateSettingsFromForm).not.toHaveBeenCalled();

      resolvePrivateCfg(null);
      flushMicrotasks();

      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(
        (
          mockSyncConfigService.updateSettingsFromForm.calls.mostRecent()
            .args[0] as SyncConfig
        ).encryptKey,
      ).toBe('');
      expect(
        (
          mockSyncConfigService.updateSettingsFromForm.calls.mostRecent()
            .args[0] as SyncConfig
        ).isEncryptionEnabled,
      ).toBeFalse();
    }));

    it('ignores an older provider load that resolves after the current one', fakeAsync(() => {
      let resolveWebDav: (value: { encryptKey: string }) => void = () => undefined;
      let resolveSuperSync: (value: {
        encryptKey: string;
        isEncryptionEnabled: boolean;
      }) => void = () => undefined;
      const webDavCfg = new Promise<{ encryptKey: string }>((resolve) => {
        resolveWebDav = resolve;
      });
      const superSyncCfg = new Promise<{
        encryptKey: string;
        isEncryptionEnabled: boolean;
      }>((resolve) => {
        resolveSuperSync = resolve;
      });
      const syncProviderControl = new FormControl<SyncProviderId | null>(null);
      component.form = new FormGroup({
        syncProvider: syncProviderControl,
      }) as unknown as typeof component.form;
      mockProviderManager.getProviderById.and.callFake(
        async (providerId) =>
          ({
            privateCfg: {
              load: jasmine
                .createSpy('load')
                .and.returnValue(
                  providerId === SyncProviderId.WebDAV ? webDavCfg : superSyncCfg,
                ),
            },
          }) as any,
      );

      component.ngAfterViewInit();
      tick();
      syncProviderControl.setValue(SyncProviderId.WebDAV);
      syncProviderControl.setValue(SyncProviderId.SuperSync);
      flushMicrotasks();

      resolveSuperSync({
        encryptKey: 'current-super-sync-key',
        isEncryptionEnabled: true,
      });
      flushMicrotasks();
      resolveWebDav({ encryptKey: 'stale-webdav-key' });
      flushMicrotasks();

      expect((component as any)._tmpUpdatedCfg.syncProvider).toBe(
        SyncProviderId.SuperSync,
      );
      expect((component as any)._tmpUpdatedCfg.encryptKey).toBe('current-super-sync-key');
      expect((component as any)._tmpUpdatedCfg.isEncryptionEnabled).toBeTrue();
    }));
  });

  describe('Nextcloud connection test', () => {
    it('uses loginName for auth while preserving file username in the DAV URL', async () => {
      const testWebDavConnection = jasmine
        .createSpy('_testWebDavConnection')
        .and.resolveTo();
      (component as any)._testWebDavConnection = testWebDavConnection;

      await (component as any)._testNextcloudConnection({
        serverUrl: 'https://cloud.example.com',
        loginName: 'alice@example.com',
        userName: 'alice',
        password: 'app-password',
        syncFolderPath: 'super-productivity',
      });

      expect(testWebDavConnection).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({
          baseUrl: 'https://cloud.example.com/remote.php/dav/files/alice/',
          userName: 'alice@example.com',
          password: 'app-password',
          syncFolderPath: 'super-productivity',
        }),
        // The Nextcloud-specific 404 hint message — surfaced only when the
        // base-root probe 404s (auth ok, wrong DAV user id). See issue #7617.
        T.F.SYNC.FORM.NEXTCLOUD.S_TEST_FAIL_USER_NOT_FOUND,
      );
    });

    it('shows the Nextcloud user-not-found hint on a 404, generic failure otherwise', async () => {
      const webDavCfg = {
        baseUrl: 'https://cloud.example.com/remote.php/dav/files/alice/',
        userName: 'alice',
        password: 'app-password',
        syncFolderPath: 'super-productivity',
      } as any;

      // 404: auth succeeded but the DAV path /files/<userName>/ is wrong.
      mockSnackService.open.calls.reset();
      await (component as any)._reportWebdavTestResult(
        { success: false, errorCode: 404, fullUrl: webDavCfg.baseUrl, error: 'x' },
        T.F.SYNC.FORM.NEXTCLOUD.S_TEST_FAIL_USER_NOT_FOUND,
      );
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          msg: T.F.SYNC.FORM.NEXTCLOUD.S_TEST_FAIL_USER_NOT_FOUND,
        }),
      );

      // non-404 falls back to the generic message even with a hint provided.
      mockSnackService.open.calls.reset();
      await (component as any)._reportWebdavTestResult(
        { success: false, errorCode: 401, fullUrl: webDavCfg.baseUrl, error: 'auth' },
        T.F.SYNC.FORM.NEXTCLOUD.S_TEST_FAIL_USER_NOT_FOUND,
      );
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({ msg: T.F.SYNC.FORM.WEB_DAV.S_TEST_FAIL }),
      );
    });
  });

  describe('certificate trust for the config under test (#11097)', () => {
    it('trusts the unsaved WebDAV config before testing it, until the dialog closes', async () => {
      // Never resolves, so no request goes out in this test.
      mockCertTrustService.setPendingConfig.and.returnValue(new Promise(() => {}));
      const cfg = {
        baseUrl: 'https://nas.lan/dav',
        userName: 'u',
        password: 'p',
        syncFolderPath: '/sp',
      };

      void (component as any)._testWebDavConnection(cfg);
      expect(mockCertTrustService.setPendingConfig).toHaveBeenCalledWith(component, cfg);

      fixture.destroy();
      expect(mockCertTrustService.setPendingConfig).toHaveBeenCalledWith(component, null);
    });
  });

  describe('Nextcloud detect user ID (#7617)', () => {
    it('asks for the login/password before calling the server', async () => {
      await (component as any)._detectNextcloudUserId({
        serverUrl: '',
        loginName: '',
        userName: '',
        password: '',
      });
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          msg: T.F.SYNC.FORM.NEXTCLOUD.S_DETECT_USER_ID_NEED_LOGIN,
        }),
      );
    });

    const buildNextcloudForm = (userName: string, loginName: string): void => {
      component.form = new FormGroup({
        nextcloud: new FormGroup({
          userName: new FormControl(userName),
          loginName: new FormControl(loginName),
        }),
      }) as any;
    };
    const valueOf = (key: string): unknown =>
      (component.form.get(`nextcloud.${key}`) as FormControl | null)?.value;

    it('fills the Username field with the detected user ID and confirms', () => {
      buildNextcloudForm('janedoe', 'jane@example.com');

      (component as any)._applyDetectedUserIdResult({ success: true, userId: 'janedoe' });

      expect(valueOf('userName')).toBe('janedoe');
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          type: 'SUCCESS',
          msg: T.F.SYNC.FORM.NEXTCLOUD.S_DETECT_USER_ID_SUCCESS,
          translateParams: { userId: 'janedoe' },
        }),
      );
    });

    it('preserves the typed login: moves it to Login name when Login name was empty', () => {
      // User put their email in "Username" (which authenticated) and left
      // "Login name" empty — keep the email as login so auth still works.
      buildNextcloudForm('jane@example.com', '');

      (component as any)._applyDetectedUserIdResult({ success: true, userId: 'janedoe' });

      expect(valueOf('userName')).toBe('janedoe');
      expect(valueOf('loginName')).toBe('jane@example.com');
    });

    it('does not overwrite an existing Login name', () => {
      buildNextcloudForm('', 'jane@example.com');

      (component as any)._applyDetectedUserIdResult({ success: true, userId: 'janedoe' });

      expect(valueOf('userName')).toBe('janedoe');
      expect(valueOf('loginName')).toBe('jane@example.com');
    });

    it('leaves Login name empty when Username already equals the detected ID', () => {
      buildNextcloudForm('janedoe', '');

      (component as any)._applyDetectedUserIdResult({ success: true, userId: 'janedoe' });

      expect(valueOf('userName')).toBe('janedoe');
      expect(valueOf('loginName')).toBe('');
    });

    it('surfaces the failure message (e.g. a 401) without touching the form', () => {
      component.form = new FormGroup({
        nextcloud: new FormGroup({ userName: new FormControl('keep-me') }),
      }) as any;

      (component as any)._applyDetectedUserIdResult({
        success: false,
        error: 'Authentication failed (HTTP 401).',
      });

      expect(
        (component.form.get('nextcloud.userName') as FormControl | null)?.value,
      ).toBe('keep-me');
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          type: 'ERROR',
          msg: T.F.SYNC.FORM.NEXTCLOUD.S_DETECT_USER_ID_FAIL,
          translateParams: { error: 'Authentication failed (HTTP 401).' },
        }),
      );
    });
  });

  describe('Sign in with Nextcloud (Login Flow v2)', () => {
    const RESULT = {
      serverUrl: 'https://cloud.example.com',
      loginName: 'jane@example.com',
      appPassword: 'device-app-pw',
      userId: 'janedoe',
      davFilesUrl: 'https://cloud.example.com/remote.php/dav/files/janedoe/',
    };

    it('asks for the server address before opening anything', async () => {
      await (component as any)._signInWithNextcloud('nextcloud', '  ');
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({ msg: T.F.SYNC.FORM.NEXTCLOUD.S_SIGN_IN_NEED_SERVER }),
      );
      expect(mockCertTrustService.setPendingConfig).not.toHaveBeenCalled();
    });

    it('fills the Nextcloud fields with the device app password and user id', () => {
      component.form = new FormGroup({
        nextcloud: new FormGroup({
          serverUrl: new FormControl('https://cloud.example.com/'),
          userName: new FormControl(''),
          loginName: new FormControl(''),
          password: new FormControl(''),
        }),
      }) as any;

      (component as any)._applyNextcloudSignIn('nextcloud', RESULT);

      const v = (k: string): unknown => component.form.get(`nextcloud.${k}`)?.value;
      expect(v('serverUrl')).toBe('https://cloud.example.com');
      expect(v('loginName')).toBe('jane@example.com');
      expect(v('userName')).toBe('janedoe');
      expect(v('password')).toBe('device-app-pw');
      expect(mockSnackService.open).toHaveBeenCalledWith(
        jasmine.objectContaining({
          type: 'SUCCESS',
          msg: T.F.SYNC.FORM.NEXTCLOUD.S_SIGN_IN_SUCCESS,
          translateParams: { loginName: 'jane@example.com' },
        }),
      );
    });

    it('fills the WebDAV files URL from the canonical user id and authenticates as the login', () => {
      component.form = new FormGroup({
        webDav: new FormGroup({
          baseUrl: new FormControl('https://cloud.example.com'),
          userName: new FormControl(''),
          password: new FormControl(''),
        }),
      }) as any;

      (component as any)._applyNextcloudSignIn('webDav', RESULT);

      const v = (k: string): unknown => component.form.get(`webDav.${k}`)?.value;
      expect(v('baseUrl')).toBe(RESULT.davFilesUrl);
      expect(v('userName')).toBe('jane@example.com');
      expect(v('password')).toBe('device-app-pw');
    });
  });

  describe('save() — already configured provider', () => {
    it('should close dialog when Dropbox is already configured (wasConfigured=false, isReady=true)', async () => {
      const alreadyConfigured = {
        id: SyncProviderId.Dropbox,
        getAuthHelper: () => Promise.resolve({} as any),
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
      };
      mockProviderManager.getProviderById.and.resolveTo(alreadyConfigured as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        wasConfigured: false,
      });

      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.Dropbox,
        isEnabled: true,
      };

      await component.save();

      expect(mockSyncConfigService.updateSettingsFromForm).toHaveBeenCalled();
      expect(mockDialogRef.close).toHaveBeenCalled();
    });
  });

  describe('save() — OneDrive pre-auth cfg write (Task 2 target isolation)', () => {
    const storedCfg = {
      clientId: 'cid',
      tenantId: 'common',
      syncFolderPath: 'Super Productivity',
      accessToken: 'at',
      refreshToken: 'rt',
      tokenExpiresAt: 1,
      accountId: 'acc',
    };
    let setComplete: jasmine.Spy;

    const arrangeOneDrive = (
      formOneDriveCfg: Record<string, unknown>,
      existingCfg: typeof storedCfg | null = storedCfg,
    ): void => {
      setComplete = jasmine.createSpy('setComplete').and.resolveTo(undefined);
      mockProviderManager.getProviderById.and.resolveTo({
        id: SyncProviderId.OneDrive,
        isReady: jasmine.createSpy('isReady').and.resolveTo(true),
        privateCfg: {
          load: jasmine
            .createSpy('load')
            .and.resolveTo(existingCfg && { ...existingCfg }),
          setComplete,
        },
      } as any);
      mockSyncWrapperService.configuredAuthForSyncProviderIfNecessary.and.resolveTo({
        isSuccess: true,
      } as any);
      (component as any)._tmpUpdatedCfg = {
        ...(component as any)._tmpUpdatedCfg,
        syncProvider: SyncProviderId.OneDrive,
        isEnabled: true,
        oneDrive: formOneDriveCfg,
      };
    };

    it('signals a target change when the sync folder moves', async () => {
      // This write bypasses setProviderConfig(), so by the time the save's later
      // setProviderConfig runs, load() already returns the NEW folder and its
      // diff is a no-op. Without the explicit signal the previous folder's seq
      // cursor/revs/clocks stay keyed under 'OneDrive' and get reused against the
      // new folder — the cross-target data loss Task 2 exists to prevent.
      arrangeOneDrive({ ...storedCfg, syncFolderPath: 'Elsewhere' });

      await component.save();

      expect(setComplete).toHaveBeenCalled();
      expect(mockProviderManager.notifyProviderTargetChanged).toHaveBeenCalledTimes(1);
    });

    it('does NOT signal a target change when nothing moved', async () => {
      // This runs on EVERY OneDrive save. Signalling unconditionally would wipe
      // the seq cursor and dead-end the next sync in a spurious conflict dialog.
      arrangeOneDrive({ ...storedCfg });

      await component.save();

      expect(setComplete).toHaveBeenCalledWith(
        jasmine.objectContaining({ accountId: 'acc' }),
      );
      expect(mockProviderManager.notifyProviderTargetChanged).not.toHaveBeenCalled();
    });

    it('uses the common tenant when a new setup leaves Tenant ID empty', async () => {
      arrangeOneDrive({ clientId: 'cid', tenantId: '' }, null);

      await component.save();

      expect(setComplete).toHaveBeenCalledWith(
        jasmine.objectContaining({ clientId: 'cid', tenantId: 'common' }),
      );
    });

    it('keeps the tokens when an emptied Tenant ID still means common', async () => {
      arrangeOneDrive({ ...storedCfg, tenantId: '' });

      await component.save();

      expect(setComplete).toHaveBeenCalledWith(
        jasmine.objectContaining({ tenantId: 'common', refreshToken: 'rt' }),
      );
    });

    it('drops the account with the tokens when the app registration changes', async () => {
      arrangeOneDrive({ ...storedCfg, clientId: 'other' });

      await component.save();

      expect(setComplete).toHaveBeenCalledWith(
        jasmine.objectContaining({ refreshToken: '', accountId: undefined }),
      );
    });
  });

  // #9256: Force Overwrite's clean slate deletes remote ops this device could
  // not decrypt, and a device holding a kept prefix counts as synced.
  describe('forceOverwrite() undecryptable remote ops guard', () => {
    it('does not force upload when the user declines the warning', () => {
      mockSyncLocalStateService.confirmOverwriteOfUndecryptableRemoteOps.and.returnValue(
        false,
      );

      component.forceOverwrite();

      expect(mockSyncWrapperService.forceUpload).not.toHaveBeenCalled();
    });

    it('force uploads when nothing is at stake or the user confirms', () => {
      component.forceOverwrite();

      expect(
        mockSyncLocalStateService.confirmOverwriteOfUndecryptableRemoteOps,
      ).toHaveBeenCalled();
      expect(mockSyncWrapperService.forceUpload).toHaveBeenCalled();
    });
  });
});

/**
 * The real template, with the account summary stubbed: what the dialog leads with, and what it
 * calls the account, for a device with and without a connected Ultra Tasks account.
 */
@Component({ selector: 'account-sync-summary', template: '', standalone: true })
class StubAccountSummaryComponent {
  readonly compact = input(false);
  readonly showOtherOptions = input(true);
}

/** The provider forms need every Formly field type; this template test is not about them. */
@Component({ selector: 'formly-form', template: '', standalone: true })
class StubFormlyFormComponent {
  readonly fields = input<unknown>();
  readonly form = input<unknown>();
  readonly model = input<unknown>();
  readonly modelChange = output<unknown>();
}

describe('DialogSyncCfgComponent template', () => {
  let fixture: ComponentFixture<DialogSyncCfgComponent>;
  const configured = signal(false);

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (): string => (el().textContent ?? '').replace(/\s+/g, ' ').trim();
  const summary = (): StubAccountSummaryComponent | undefined =>
    fixture.debugElement.query(By.directive(StubAccountSummaryComponent))
      ?.componentInstance;

  beforeEach(async () => {
    configured.set(false);
    const dialogRef = jasmine.createSpyObj('MatDialogRef', [
      'close',
      'backdropClick',
      'keydownEvents',
    ]);
    dialogRef.backdropClick.and.returnValue(EMPTY);
    dialogRef.keydownEvents.and.returnValue(EMPTY);
    const syncConfig = {
      isEnabled: false,
      syncProvider: null,
      syncInterval: 300000,
      encryptKey: '',
      isEncryptionEnabled: false,
      localFileSync: {},
      webDav: {},
      nextcloud: {},
      superSync: {},
    } as unknown as SyncConfig;
    const providerManager = jasmine.createSpyObj('SyncProviderManager', [
      'getProviderById',
      'getAllProviders',
      'notifyProviderTargetChanged',
      'markSwitchFromNative',
    ]);
    providerManager.getAllProviders.and.resolveTo([]);

    await TestBed.configureTestingModule({
      imports: [
        DialogSyncCfgComponent,
        TranslateModule.forRoot(),
        FormlyModule.forRoot(),
      ],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: SyncConfigService,
          useValue: {
            syncSettingsForm$: of(syncConfig),
            updateSettingsFromForm: () => {},
          },
        },
        {
          provide: SyncWrapperService,
          useValue: jasmine.createSpyObj('SyncWrapperService', ['sync']),
        },
        { provide: SyncProviderManager, useValue: providerManager },
        { provide: GlobalConfigService, useValue: { sync$: of(syncConfig) } },
        {
          provide: SnackService,
          useValue: jasmine.createSpyObj('SnackService', ['open']),
        },
        {
          provide: MatDialog,
          useValue: jasmine.createSpyObj('MatDialog', ['open', 'closeAll']),
        },
        {
          provide: SyncLocalStateService,
          useValue: jasmine.createSpyObj('SyncLocalStateService', [
            'confirmOverwriteOfUndecryptableRemoteOps',
          ]),
        },
        {
          provide: CertTrustService,
          useValue: { setPendingConfig: () => Promise.resolve() },
        },
        { provide: NativeSyncService, useValue: { configured } },
        { provide: BackupService, useValue: {} },
        {
          provide: OperationWriteFlushService,
          useValue: { flushPendingWrites: async () => undefined },
        },
      ],
    })
      .overrideComponent(DialogSyncCfgComponent, {
        remove: { imports: [AccountSyncSummaryComponent, FormlyModule] },
        add: { imports: [StubAccountSummaryComponent, StubFormlyFormComponent] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(DialogSyncCfgComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  describe('without a connected account', () => {
    it('names the account option by its translated label, not a literal', () => {
      expect(text()).toContain(T.SYNC_SETUP.ULTRA_OPTION);
    });

    it('describes the account and continues to it', () => {
      expect(text()).toContain(T.SYNC_SETUP.ULTRA_DESCRIPTION);
      expect(text()).toContain(T.SYNC_SETUP.PRIVATE_BETA);
      expect(text()).toContain(T.SYNC_SETUP.CONTINUE_ULTRA);
      expect(summary()).toBeUndefined();
    });
  });

  describe('with a connected account', () => {
    beforeEach(async () => {
      configured.set(true);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    });

    it('leads with the account summary, as itself and without a second filled button', () => {
      const first = el().querySelector('mat-dialog-content')!.firstElementChild!;
      expect(first.tagName.toLowerCase()).toBe('account-sync-summary');
      expect(summary()!.compact()).toBeTrue();
      // The dialog itself is the way to other options, so the summary hides its own entry.
      expect(summary()!.showOtherOptions()).toBeFalse();
    });

    it('puts the provider chooser under Other sync options, visible without another click', () => {
      expect(el().querySelector('h3')!.textContent).toContain(
        T.ACCOUNT_STATUS.OTHER_OPTIONS,
      );
      expect(el().querySelector('mat-select')).not.toBeNull();
    });

    it('explains switching only once another provider is picked', async () => {
      expect(text()).not.toContain(T.SYNC_SETUP.SWITCH_HELP);

      fixture.componentInstance.selectSetupProvider(SyncProviderId.WebDAV);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(text()).toContain(T.SYNC_SETUP.SWITCH_HELP);
    });

    it('has nothing to continue to, and does not describe the account twice', () => {
      expect(text()).not.toContain(T.SYNC_SETUP.CONTINUE_ULTRA);
      expect(text()).not.toContain(T.SYNC_SETUP.ULTRA_DESCRIPTION);
    });
  });
});
