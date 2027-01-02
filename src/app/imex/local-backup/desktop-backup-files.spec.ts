import { tauriDesktop } from '../../core/platform/tauri-desktop';
import { tauriBackupFiles } from './desktop-backup-files';

describe('tauriBackupFiles', () => {
  const file = (name: string, created: number): { name: string; created: number } => ({
    name,
    created,
  });
  const NEWEST = file('2027-01-02_120000.json', 3);
  const OLDER = file('2027-01-02_110000.json', 2);
  const OLDEST = file('2027-01-02_100000.json', 1);
  let removeBackups: jasmine.Spy;
  let saveBackup: jasmine.Spy;
  let listBackups: jasmine.Spy;

  beforeEach(() => {
    spyOn(tauriDesktop, 'backupFolder').and.resolveTo('/data/backups');
    listBackups = spyOn(tauriDesktop, 'listBackups').and.resolveTo([
      NEWEST,
      OLDER,
      OLDEST,
    ]);
    saveBackup = spyOn(tauriDesktop, 'saveBackup').and.resolveTo();
    removeBackups = spyOn(tauriDesktop, 'removeBackups').and.resolveTo();
  });

  it('offers the newest backup, which opens by its name', async () => {
    expect(await tauriBackupFiles.checkBackupAvailable()).toEqual({
      folder: '/data/backups',
      path: NEWEST.name,
      name: NEWEST.name,
      created: 3,
    });
    listBackups.and.resolveTo([]);
    expect(await tauriBackupFiles.checkBackupAvailable()).toBeFalse();
  });

  it('saves under a dated name and removes the files over the limit', async () => {
    await tauriBackupFiles.backupAppData({ data: '{}', maxBackupFiles: 2 });
    expect(saveBackup).toHaveBeenCalledOnceWith(
      jasmine.stringMatching(/^\d{4}-\d{2}-\d{2}_\d{6}\.json$/),
      '{}',
    );
    expect(removeBackups).toHaveBeenCalledOnceWith([OLDEST.name]);
  });

  it('reports a backup that was not saved and keeps the old ones', async () => {
    saveBackup.and.rejectWith('disk full');
    await expectAsync(
      tauriBackupFiles.backupAppData({ data: '{}', maxBackupFiles: 1 }),
    ).toBeRejected();
    expect(removeBackups).not.toHaveBeenCalled();
  });

  it('counts a saved backup as done although the clean-up failed', async () => {
    removeBackups.and.rejectWith('locked');
    await expectAsync(
      tauriBackupFiles.backupAppData({ data: '{}', maxBackupFiles: 1 }),
    ).toBeResolved();
  });

  it('clears every backup', async () => {
    await tauriBackupFiles.clearBackups();
    expect(removeBackups).toHaveBeenCalledOnceWith([
      NEWEST.name,
      OLDER.name,
      OLDEST.name,
    ]);
  });
});
