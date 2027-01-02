import { BehaviorSubject } from 'rxjs';
import { getSuperSyncSeq } from './widget-data.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';

describe('getSuperSyncSeq', () => {
  const managerFor = (
    activeId: SyncProviderId | null,
    getLastServerSeq: () => Promise<number>,
    isFromOtherTarget = false,
  ): SyncProviderManager =>
    ({
      activeProviderId$: new BehaviorSubject(activeId),
      getProviderById: async (id: SyncProviderId) => ({ id, getLastServerSeq }),
      isLocalDataFromOtherTarget: async () => isFromOtherTarget,
    }) as unknown as SyncProviderManager;

  it('returns how far this device has applied SuperSync changes', async () => {
    const manager = managerFor(SyncProviderId.SuperSync, async () => 42);
    expect(await getSuperSyncSeq(manager)).toBe(42);
  });

  it('returns null without SuperSync, whose numbers mean nothing elsewhere', async () => {
    expect(await getSuperSyncSeq(managerFor(null, async () => 42))).toBeNull();
    expect(
      await getSuperSyncSeq(managerFor(SyncProviderId.WebDAV, async () => 42)),
    ).toBeNull();
  });

  it('returns null while the tasks here are still those of another account', async () => {
    const manager = managerFor(SyncProviderId.SuperSync, async () => 42, true);
    expect(await getSuperSyncSeq(manager)).toBeNull();
  });

  it('returns null when the read fails, so the snapshot is still pushed', async () => {
    const manager = managerFor(SyncProviderId.SuperSync, async () => {
      throw new Error('no storage');
    });
    expect(await getSuperSyncSeq(manager)).toBeNull();
  });
});
