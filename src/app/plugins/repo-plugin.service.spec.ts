import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IS_ELECTRON_TOKEN } from '../app.constants';
import { PluginManifest } from './plugin-api.model';
import { PluginState } from './plugin-state.model';
import { PluginService } from './plugin.service';
import {
  RepoPluginRelease,
  RepoPluginReleaseError,
  RepoPluginReleaseService,
} from './repo-plugin-release.service';
import { RepoPluginService } from './repo-plugin.service';

const repoUrl = 'https://github.com/studio-tools/focus-snapshot';
const manifest: PluginManifest & { ultraTasks: unknown } = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  version: '0.2.0',
  manifestVersion: 1,
  minSupVersion: '19.0.0',
  hooks: [],
  permissions: [],
  ultraTasks: { formatVersion: 1, apiVersion: 1, platforms: ['desktop'] },
};
const release: RepoPluginRelease = {
  repositoryId: 11,
  ownerId: 12,
  owner: 'studio-tools',
  repository: 'focus-snapshot',
  repositoryUrl: repoUrl,
  releaseId: 21,
  assetId: 22,
  tag: 'v0.2.0',
  notes: 'Focus summaries',
  sha256: 'a'.repeat(64),
  size: 123,
};
const newerRelease: RepoPluginRelease = {
  ...release,
  tag: 'v0.3.0',
  releaseId: 31,
  assetId: 32,
  sha256: 'b'.repeat(64),
};
const current: PluginState = {
  manifest,
  status: 'not-loaded',
  path: 'uploaded://studio-tools.focus-snapshot',
  type: 'uploaded',
  isEnabled: false,
  linkedRelease: release,
};

describe('RepoPluginService', () => {
  let service: RepoPluginService;
  let states: ReturnType<typeof signal<Map<string, PluginState>>>;
  let releases: jasmine.SpyObj<RepoPluginReleaseService>;
  let installer: jasmine.SpyObj<PluginService>;
  let prepare: jasmine.Spy;
  const prepared = { manifest, sha256: release.sha256 };

  beforeEach(() => {
    states = signal(new Map<string, PluginState>());
    releases = jasmine.createSpyObj('RepoPluginReleaseService', ['resolve', 'download']);
    releases.resolve.and.resolveTo(release);
    releases.download.and.resolveTo(new File(['archive'], 'plugin.zip'));
    prepare = jasmine.createSpy('previewLinkedPluginZip').and.resolveTo(prepared);
    installer = jasmine.createSpyObj('PluginService', ['installLinkedPlugin'], {
      pluginStates: states,
      previewLinkedPluginZip: prepare,
    });
    installer.installLinkedPlugin.and.resolveTo({
      manifest,
      isEnabled: false,
      loaded: false,
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: IS_ELECTRON_TOKEN, useValue: true },
        { provide: RepoPluginReleaseService, useValue: releases },
        { provide: PluginService, useValue: installer },
      ],
    });
    service = TestBed.inject(RepoPluginService);
  });

  it('previews without installing, then passes the approved archive to the installer once', async () => {
    const preview = await service.preview(repoUrl);
    expect(preview).toEqual({ release, manifest });
    expect(installer.installLinkedPlugin).not.toHaveBeenCalled();
    await expectAsync(service.install({ ...preview })).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'stale' }),
    );
    await service.install(preview);
    expect(installer.installLinkedPlugin).toHaveBeenCalledOnceWith(
      prepared,
      release,
      undefined,
    );
    await expectAsync(service.install(preview)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'stale' }),
    );
  });

  it('keeps a preexisting ZIP installation when its ID would collide', async () => {
    states.set(new Map([[manifest.id, { ...current, linkedRelease: undefined }]]));
    await expectAsync(service.preview(repoUrl)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'alreadyInstalled' }),
    );
    expect(installer.installLinkedPlugin).not.toHaveBeenCalled();
  });

  it('rejects incompatible runtime metadata, native execution, and mismatched versions', async () => {
    const cases: [Partial<typeof manifest>, string][] = [
      [
        { ultraTasks: { formatVersion: 1, apiVersion: 2, platforms: ['desktop'] } },
        'incompatible',
      ],
      [{ permissions: ['nodeExecution'] }, 'nativeAccess'],
      [{ version: '0.9.0' }, 'invalidPackage'],
      [{ id: 'another-owner.focus-snapshot' }, 'invalidPackage'],
    ];
    for (const [changes, reason] of cases) {
      prepare.and.resolveTo({ manifest: { ...manifest, ...changes } });
      await expectAsync(service.preview(repoUrl)).toBeRejectedWith(
        jasmine.objectContaining({ reason }),
      );
    }
    expect(installer.installLinkedPlugin).not.toHaveBeenCalled();
  });

  it('reports inaccessible repositories or missing releases from GitHub', async () => {
    releases.resolve.and.rejectWith(new RepoPluginReleaseError('unavailable'));
    await expectAsync(service.preview(repoUrl)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'unavailable' }),
    );
    expect(releases.download).not.toHaveBeenCalled();
  });

  it('declines source transfers before downloading a newer build', async () => {
    states.set(new Map([[manifest.id, current]]));
    releases.resolve.and.resolveTo({ ...newerRelease, ownerId: 19 });
    await expectAsync(service.checkUpdate(manifest.id)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'changedSource' }),
    );
    expect(releases.download).not.toHaveBeenCalled();
  });

  it('skips downloads for the current release and refuses replaced current-version assets', async () => {
    states.set(new Map([[manifest.id, current]]));
    expect(await service.checkUpdate(manifest.id)).toBeNull();
    releases.resolve.and.resolveTo({ ...release, sha256: newerRelease.sha256 });
    await expectAsync(service.checkUpdate(manifest.id)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'changedRelease' }),
    );
    expect(releases.download).not.toHaveBeenCalled();
  });

  it('prepares an update without applying it and requires approval tied to the installed digest', async () => {
    states.set(new Map([[manifest.id, current]]));
    releases.resolve.and.resolveTo(newerRelease);
    const newPackage = {
      manifest: { ...manifest, version: '0.3.0' },
      sha256: newerRelease.sha256,
    };
    prepare.and.resolveTo(newPackage);
    const preview = (await service.checkUpdate(manifest.id))!;
    expect(installer.installLinkedPlugin).not.toHaveBeenCalled();
    await expectAsync(service.install(preview)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'stale' }),
    );
    await service.applyUpdate(preview);
    expect(installer.installLinkedPlugin).toHaveBeenCalledOnceWith(
      newPackage,
      newerRelease,
      release.sha256,
    );
  });

  it('refuses a pending approval after the installed build changes', async () => {
    states.set(new Map([[manifest.id, current]]));
    releases.resolve.and.resolveTo(newerRelease);
    prepare.and.resolveTo({ manifest: { ...manifest, version: '0.3.0' } });
    const preview = (await service.checkUpdate(manifest.id))!;
    states.set(new Map([[manifest.id, { ...current, linkedRelease: newerRelease }]]));
    await expectAsync(service.applyUpdate(preview)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'stale' }),
    );
    expect(installer.installLinkedPlugin).not.toHaveBeenCalled();
  });

  it('lets the user retry the same approved build after a failed update', async () => {
    states.set(new Map([[manifest.id, current]]));
    releases.resolve.and.resolveTo(newerRelease);
    prepare.and.resolveTo({ manifest: { ...manifest, version: '0.3.0' } });
    const preview = (await service.checkUpdate(manifest.id))!;

    installer.installLinkedPlugin.and.rejectWith(new Error('Candidate startup failed'));
    await expectAsync(service.applyUpdate(preview)).toBeRejectedWith(
      jasmine.objectContaining({ reason: 'activation' }),
    );
    installer.installLinkedPlugin.and.resolveTo({
      manifest,
      loaded: true,
      isEnabled: true,
    });
    await service.applyUpdate(preview);
    expect(installer.installLinkedPlugin).toHaveBeenCalledTimes(2);
  });
});
