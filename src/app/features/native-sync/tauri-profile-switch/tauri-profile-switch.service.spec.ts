import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { tauriDesktop } from '../../../core/platform/tauri-desktop';
import { SnackService } from '../../../core/snack/snack.service';
import { BackupService } from '../../../op-log/backup/backup.service';
import { OperationWriteFlushService } from '../../../op-log/sync/operation-write-flush.service';
import { T } from '../../../t.const';
import { DEFAULT_GLOBAL_CONFIG } from '../../config/default-global-config.const';
import { AccountDataSummaryService } from '../account-data-summary.service';
import { NativeSessionRestoreService } from '../native-session-restore.service';
import { NativeSyncService } from '../native-sync.service';
import { TauriProfileSwitchService } from './tauri-profile-switch.service';

describe('TauriProfileSwitchService', () => {
  const data = {
    task: { ids: ['a'] },
    globalConfig: { misc: { a: 1 }, sync: { isEnabled: true, secret: 'x' } },
  };
  let backups: jasmine.SpyObj<BackupService>;
  let writes: jasmine.SpyObj<OperationWriteFlushService>;
  let snack: jasmine.SpyObj<SnackService>;
  let dialogs: jasmine.SpyObj<MatDialog>;
  let configured: ReturnType<typeof signal<boolean>>;
  let restoreSettled: ReturnType<typeof signal<boolean>>;
  let hasUserData: boolean;
  let switchProfile: jasmine.Spy;
  let load: jasmine.Spy;
  let clear: jasmine.Spy;
  let service: TauriProfileSwitchService;

  beforeEach(() => {
    backups = jasmine.createSpyObj('BackupService', [
      'loadCompleteBackup',
      'importCompleteBackup',
    ]);
    backups.loadCompleteBackup.and.resolveTo({ data } as never);
    backups.importCompleteBackup.and.resolveTo();
    writes = jasmine.createSpyObj('OperationWriteFlushService', [
      'flushPendingWrites',
      'flushThenRunExclusive',
    ]);
    writes.flushPendingWrites.and.resolveTo();
    writes.flushThenRunExclusive.and.callFake((run) => run());
    snack = jasmine.createSpyObj('SnackService', ['open']);
    dialogs = jasmine.createSpyObj('MatDialog', ['open']);
    configured = signal(false);
    restoreSettled = signal(true);
    hasUserData = false;
    switchProfile = spyOn(tauriDesktop, 'switchProfile').and.resolveTo();
    load = spyOn(tauriDesktop, 'loadAccountHandover').and.resolveTo(JSON.stringify(data));
    clear = spyOn(tauriDesktop, 'clearAccountHandover').and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        { provide: BackupService, useValue: backups },
        { provide: OperationWriteFlushService, useValue: writes },
        { provide: SnackService, useValue: snack },
        { provide: MatDialog, useValue: dialogs },
        { provide: NativeSyncService, useValue: { configured } },
        { provide: NativeSessionRestoreService, useValue: { restoreSettled } },
        {
          provide: AccountDataSummaryService,
          useValue: { local: async () => ({ hasUserData }) },
        },
      ],
    });
    service = TestBed.inject(TauriProfileSwitchService);
  });

  const answer = (value: boolean): void => {
    hasUserData = true;
    dialogs.open.and.returnValue({ afterClosed: () => of(value) } as never);
  };

  it('takes the tasks and archives along without the sync settings', async () => {
    await service.openAccountProfile(true);

    expect(backups.loadCompleteBackup).toHaveBeenCalledWith(true);
    const [profile, handover] = switchProfile.calls.mostRecent().args;
    expect(profile).toBe('account');
    const sent = JSON.parse(handover);
    expect(sent.task).toEqual(data.task);
    expect(sent.globalConfig.misc).toEqual({ a: 1 });
    expect(sent.globalConfig.sync).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_GLOBAL_CONFIG.sync)),
    );
  });

  it('saves pending changes before it opens either profile', async () => {
    writes.flushPendingWrites.and.rejectWith(new Error('disk full'));

    await expectAsync(service.openAccountProfile(false)).toBeRejected();
    await expectAsync(service.openLocalProfile()).toBeRejected();
    expect(switchProfile).not.toHaveBeenCalled();

    writes.flushPendingWrites.and.resolveTo();
    await service.openAccountProfile(false);
    expect(switchProfile).toHaveBeenCalledOnceWith('account', undefined);
  });

  it('imports into an empty account profile, then removes the handover', async () => {
    await service.receiveHandover();

    expect(backups.importCompleteBackup).toHaveBeenCalledTimes(1);
    expect(backups.importCompleteBackup.calls.mostRecent().args[0]).toEqual(
      data as never,
    );
    expect(backups.importCompleteBackup).toHaveBeenCalledBefore(clear);
  });

  it('never replaces the tasks of an account that is already signed in', async () => {
    restoreSettled.set(false);
    const received = service.receiveHandover();
    await Promise.resolve();
    configured.set(true);
    restoreSettled.set(true);
    TestBed.tick();
    await received;

    expect(backups.importCompleteBackup).not.toHaveBeenCalled();
    expect(snack.open).toHaveBeenCalledWith(
      jasmine.objectContaining({ msg: T.TAURI_PROFILE.ALREADY_SIGNED_IN }),
    );
    expect(clear).toHaveBeenCalled();
  });

  it('asks before it replaces tasks of a signed-out account profile', async () => {
    answer(false);
    await service.receiveHandover();
    expect(backups.importCompleteBackup).not.toHaveBeenCalled();

    answer(true);
    await service.receiveHandover();
    expect(backups.importCompleteBackup).toHaveBeenCalledTimes(1);
  });

  it('says so when the import fails, and does not try again on every launch', async () => {
    load.and.resolveTo('{');
    await service.receiveHandover();

    expect(snack.open).toHaveBeenCalledWith(
      jasmine.objectContaining({ msg: T.TAURI_PROFILE.IMPORT_FAILED }),
    );
    expect(clear).toHaveBeenCalled();
  });

  it('does nothing on a launch without a handover', async () => {
    load.and.resolveTo(null);
    await service.receiveHandover();

    expect(backups.importCompleteBackup).not.toHaveBeenCalled();
    expect(snack.open).not.toHaveBeenCalled();
  });
});
