import { inject, Injectable } from '@angular/core';
import { IS_ELECTRON_TOKEN } from '../app.constants';
import { PluginInstance, PluginManifest } from './plugin-api.model';
import {
  RepoPluginRelease,
  RepoPluginReleaseError,
  RepoPluginReleaseFailure,
  RepoPluginReleaseService,
} from './repo-plugin-release.service';
import { PluginService } from './plugin.service';
import { compareVersions } from './util/community-plugin.util';

const PLUGIN_VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const PLUGIN_ID = /^[a-z0-9-]+\.[a-z0-9][a-z0-9._-]{0,100}$/;

export type RepoPluginFailure =
  | RepoPluginReleaseFailure
  | 'invalidPackage'
  | 'incompatible'
  | 'nativeAccess'
  | 'alreadyInstalled'
  | 'changedRelease'
  | 'changedSource'
  | 'stale'
  | 'activation';

export class RepoPluginError extends Error {
  override readonly name = 'RepoPluginError';

  constructor(
    readonly reason: RepoPluginFailure,
    options?: ErrorOptions,
  ) {
    super(reason, options);
  }
}

export interface RepoPluginPreview {
  readonly release: Readonly<RepoPluginRelease>;
  readonly manifest: Readonly<PluginManifest>;
}

interface PendingInstall {
  prepared: Awaited<ReturnType<PluginService['previewLinkedPluginZip']>>;
  release: RepoPluginRelease;
  expectedSha256?: string;
}

const releaseVersion = (release: RepoPluginRelease): string =>
  release.tag.replace(/^v/, '');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const assertPackageCompatibility = (
  manifest: PluginManifest & { ultraTasks?: unknown },
  release: RepoPluginRelease,
): void => {
  if (
    typeof manifest.id !== 'string' ||
    !PLUGIN_ID.test(manifest.id) ||
    !manifest.id.startsWith(`${release.owner.toLowerCase()}.`) ||
    typeof manifest.name !== 'string' ||
    !manifest.name.trim() ||
    typeof manifest.version !== 'string' ||
    !PLUGIN_VERSION.test(manifest.version) ||
    manifest.version !== releaseVersion(release) ||
    !Array.isArray(manifest.permissions) ||
    !manifest.permissions.every((permission) => typeof permission === 'string') ||
    !Array.isArray(manifest.hooks) ||
    !manifest.hooks.every((hook) => typeof hook === 'string')
  ) {
    throw new RepoPluginError('invalidPackage');
  }
  if (
    manifest.manifestVersion !== 1 ||
    !isRecord(manifest.ultraTasks) ||
    manifest.ultraTasks['formatVersion'] !== 1 ||
    manifest.ultraTasks['apiVersion'] !== 1 ||
    !Array.isArray(manifest.ultraTasks['platforms']) ||
    !manifest.ultraTasks['platforms'].every((platform) => typeof platform === 'string') ||
    !manifest.ultraTasks['platforms'].includes('desktop')
  ) {
    throw new RepoPluginError('incompatible');
  }
  if (manifest.permissions.includes('nodeExecution')) {
    throw new RepoPluginError('nativeAccess');
  }
};

/** Device-local approval of one exact release. Listing or checking never starts code. */
@Injectable({ providedIn: 'root' })
export class RepoPluginService {
  private readonly _desktop = inject(IS_ELECTRON_TOKEN);
  private readonly _releases = inject(RepoPluginReleaseService);
  private readonly _plugins = inject(PluginService);
  private readonly _pending = new WeakMap<RepoPluginPreview, PendingInstall>();

  async preview(url: string, signal?: AbortSignal): Promise<RepoPluginPreview> {
    this._assertDesktop();
    const release = await this._resolve(url, signal);
    const { preview, prepared } = await this._prepare(release, signal);
    if (this._plugins.pluginStates().has(preview.manifest.id)) {
      throw new RepoPluginError('alreadyInstalled');
    }
    this._pending.set(preview, { release, prepared });
    return preview;
  }

  async checkUpdate(
    pluginId: string,
    signal?: AbortSignal,
  ): Promise<RepoPluginPreview | null> {
    this._assertDesktop();
    const current = this._plugins.pluginStates().get(pluginId);
    const linked = current?.linkedRelease;
    if (!current || !linked) throw new RepoPluginError('stale');

    const release = await this._resolve(
      `https://github.com/${linked.owner}/${linked.repository}`,
      signal,
    );
    if (
      release.repositoryId !== linked.repositoryId ||
      release.ownerId !== linked.ownerId
    ) {
      throw new RepoPluginError('changedSource');
    }
    const version = releaseVersion(release);
    if (!PLUGIN_VERSION.test(version)) throw new RepoPluginError('invalidPackage');
    const comparison = compareVersions(version, current.manifest.version);
    if (comparison === null) throw new RepoPluginError('stale');
    if (comparison === 0) {
      if (
        release.sha256 !== linked.sha256 ||
        release.releaseId !== linked.releaseId ||
        release.assetId !== linked.assetId
      ) {
        throw new RepoPluginError('changedRelease');
      }
      return null;
    }
    if (comparison < 0) return null;

    const { preview, prepared } = await this._prepare(release, signal);
    if (preview.manifest.id !== pluginId) throw new RepoPluginError('changedSource');
    this._pending.set(preview, { release, prepared, expectedSha256: linked.sha256 });
    return preview;
  }

  install(preview: RepoPluginPreview): Promise<PluginInstance> {
    return this._apply(preview, false);
  }

  applyUpdate(preview: RepoPluginPreview): Promise<PluginInstance> {
    return this._apply(preview, true);
  }

  private async _apply(
    preview: RepoPluginPreview,
    isUpdate: boolean,
  ): Promise<PluginInstance> {
    this._assertDesktop();
    const pending = this._pending.get(preview);
    if (!pending || isUpdate !== (pending.expectedSha256 !== undefined)) {
      throw new RepoPluginError('stale');
    }
    const current = this._plugins.pluginStates().get(pending.prepared.manifest.id);
    if (isUpdate && current?.linkedRelease?.sha256 !== pending.expectedSha256) {
      throw new RepoPluginError('stale');
    }
    if (!isUpdate && current) throw new RepoPluginError('alreadyInstalled');
    this._pending.delete(preview);
    try {
      return await this._plugins.installLinkedPlugin(
        pending.prepared,
        pending.release,
        pending.expectedSha256,
      );
    } catch (cause) {
      this._pending.set(preview, pending);
      throw new RepoPluginError(isUpdate ? 'activation' : 'invalidPackage', { cause });
    }
  }

  private async _resolve(url: string, signal?: AbortSignal): Promise<RepoPluginRelease> {
    try {
      return await this._releases.resolve(url, signal);
    } catch (cause) {
      if (cause instanceof RepoPluginReleaseError) {
        throw new RepoPluginError(cause.reason, { cause });
      }
      throw cause;
    }
  }

  private async _prepare(
    release: RepoPluginRelease,
    signal?: AbortSignal,
  ): Promise<{ preview: RepoPluginPreview; prepared: PendingInstall['prepared'] }> {
    let file: File;
    try {
      file = await this._releases.download(release, signal);
    } catch (cause) {
      if (cause instanceof RepoPluginReleaseError) {
        throw new RepoPluginError(cause.reason, { cause });
      }
      throw cause;
    }

    let prepared: PendingInstall['prepared'];
    try {
      prepared = await this._plugins.previewLinkedPluginZip(file);
    } catch (cause) {
      throw new RepoPluginError('invalidPackage', { cause });
    }
    signal?.throwIfAborted();
    assertPackageCompatibility(prepared.manifest, release);
    return {
      prepared,
      preview: Object.freeze({
        release: Object.freeze({ ...release }),
        manifest: prepared.manifest,
      }),
    };
  }

  private _assertDesktop(): void {
    if (!this._desktop) throw new RepoPluginError('incompatible');
  }
}
