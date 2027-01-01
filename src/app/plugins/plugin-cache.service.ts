import { Injectable } from '@angular/core';
import { PluginLog } from '../core/log';
import { LinkedPluginRelease } from './plugin-state.model';

const MANUAL_CACHE_DB = 'SUPPluginCache';
// Older clients enumerate the manual cache and use synced metadata to enable its code.
const LINKED_CACHE_DB = 'SUPLinkedPluginCache';
const PLUGIN_STORE = 'plugins';

interface CachedPluginFiles {
  id: string;
  manifest: string;
  code: string;
  indexHtml?: string;
  icon?: string;
  translations?: Record<string, string>; // language code -> JSON string
  configSchema?: string;
  uploadDate: number;
}

export interface CachedLinkedPlugin extends CachedPluginFiles {
  linkedRelease: LinkedPluginRelease;
  linkedEnabled: boolean;
}

export interface CachedPlugin extends CachedPluginFiles {
  linkedRelease?: LinkedPluginRelease;
  linkedEnabled?: boolean;
  previousLinkedVersion?: CachedLinkedPlugin;
}

/** Never let an approval cross a repository transfer or a different repository. */
export const sameLinkedPluginSource = (
  a: LinkedPluginRelease,
  b: LinkedPluginRelease,
): boolean => a.repositoryId === b.repositoryId && a.ownerId === b.ownerId;

/**
 * Simplified plugin cache service following KISS principles.
 * Just store and retrieve plugins - no compression, no complex cleanup.
 */
@Injectable({
  providedIn: 'root',
})
export class PluginCacheService {
  private readonly _databases = new Map<string, Promise<IDBDatabase>>();
  private readonly _openConnections = new Map<string, IDBDatabase>();

  private _getDB(name: string): Promise<IDBDatabase> {
    const existing = this._databases.get(name);
    if (existing) return existing;

    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onsuccess = () => {
        const db = request.result;
        db.addEventListener('close', () => this._forgetConnection(name, db));
        db.addEventListener('versionchange', () => {
          db.close();
          this._forgetConnection(name, db);
        });
        this._openConnections.set(name, db);
        resolve(db);
      };
      request.onerror = () => reject(new Error('Failed to open IndexedDB'));
      request.onupgradeneeded = () => {
        request.result.createObjectStore(PLUGIN_STORE, { keyPath: 'id' });
      };
    }).catch((error: unknown) => {
      this._databases.delete(name);
      throw error;
    });
    this._databases.set(name, opening);
    return opening;
  }

  private async _request<T>(
    database: string,
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const transaction = await this._createTransaction(database, mode);
    return new Promise((resolve, reject) => {
      const request = run(transaction.objectStore(PLUGIN_STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  private async _createTransaction(
    database: string,
    mode: IDBTransactionMode,
  ): Promise<IDBTransaction> {
    const db = await this._getDB(database);
    try {
      return db.transaction(PLUGIN_STORE, mode);
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') {
        throw error;
      }
      // A forced close can reject transactions before its close event arrives.
      this._forgetConnection(database, db);
      const reopened = await this._getDB(database);
      return reopened.transaction(PLUGIN_STORE, mode);
    }
  }

  private _forgetConnection(database: string, db: IDBDatabase): void {
    if (this._openConnections.get(database) === db) {
      this._openConnections.delete(database);
      this._databases.delete(database);
    }
  }

  /**
   * Store a plugin in the cache - simple and direct
   */
  async storePlugin(
    pluginId: string,
    manifest: string,
    code: string,
    indexHtml?: string,
    icon?: string,
    translations?: Record<string, string>,
    configSchema?: string,
  ): Promise<void> {
    // Log plugin data sizes for debugging
    const translationsSize = translations
      ? Object.values(translations).reduce((sum, content) => {
          const sizeKB = new Blob([content]).size / 1024;
          return sum + sizeKB;
        }, 0)
      : 0;

    const sizes = {
      manifest: new Blob([manifest]).size / 1024,
      code: new Blob([code]).size / 1024,
      indexHtml: indexHtml ? new Blob([indexHtml]).size / 1024 : 0,
      icon: icon ? new Blob([icon]).size / 1024 : 0,
      translations: translationsSize,
    };
    const totalSizeKB = Object.values(sizes).reduce((sum, size) => sum + size, 0);

    PluginLog.log(`[PluginCache] Storing plugin "${pluginId}":`);
    PluginLog.log(`[PluginCache] - Manifest: ${sizes.manifest.toFixed(2)}KB`);
    PluginLog.log(`[PluginCache] - Code: ${sizes.code.toFixed(2)}KB`);
    if (indexHtml)
      PluginLog.log(`[PluginCache] - IndexHtml: ${sizes.indexHtml.toFixed(2)}KB`);
    if (icon) PluginLog.log(`[PluginCache] - Icon: ${sizes.icon.toFixed(2)}KB`);
    if (translations)
      PluginLog.log(`[PluginCache] - Translations: ${sizes.translations.toFixed(2)}KB`);
    PluginLog.log(
      `[PluginCache] - Total size: ${totalSizeKB.toFixed(2)}KB (${(totalSizeKB / 1024).toFixed(2)}MB)`,
    );

    if (totalSizeKB > 1024) {
      // Warn if plugin is larger than 1MB
      PluginLog.err(
        `[PluginCache] Large plugin detected: "${pluginId}" is ${(totalSizeKB / 1024).toFixed(2)}MB`,
      );
    }

    const plugin: CachedPlugin = {
      id: pluginId,
      manifest,
      code,
      indexHtml,
      icon,
      translations,
      configSchema,
      uploadDate: Date.now(),
    };

    await this._request(MANUAL_CACHE_DB, 'readwrite', (store) => store.put(plugin));
    PluginLog.log(`[PluginCache] Successfully stored plugin "${pluginId}"`);
  }

  async storeLinkedPlugin(
    plugin: CachedLinkedPlugin,
    expectedSha256?: string,
  ): Promise<void> {
    if (await this._getPluginFrom(MANUAL_CACHE_DB, plugin.id)) {
      throw new Error('This plugin is already installed from a ZIP');
    }
    await this._modifyLinkedPlugin(plugin.id, (current) => {
      if (expectedSha256 === undefined && !current) return plugin;
      if (
        !current?.linkedRelease ||
        expectedSha256 !== current.linkedRelease.sha256 ||
        !sameLinkedPluginSource(current.linkedRelease, plugin.linkedRelease)
      ) {
        throw new Error('The installed plugin source or release has changed');
      }
      const previous = { ...current };
      delete previous.previousLinkedVersion;
      return {
        ...plugin,
        previousLinkedVersion: {
          ...previous,
          linkedRelease: current.linkedRelease,
          linkedEnabled: current.linkedEnabled === true,
        },
      };
    });
  }

  async setLinkedPluginEnabled(
    id: string,
    sha256: string,
    enabled: boolean,
  ): Promise<void> {
    await this._modifyLinkedPlugin(id, (current) => {
      if (!current?.linkedRelease || current.linkedRelease.sha256 !== sha256) {
        throw new Error('The installed plugin release has changed');
      }
      return { ...current, linkedEnabled: enabled };
    });
  }

  private async _modifyLinkedPlugin(
    id: string,
    update: (current: CachedPlugin | undefined) => CachedPlugin,
  ): Promise<void> {
    const transaction = await this._createTransaction(LINKED_CACHE_DB, 'readwrite');
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore(PLUGIN_STORE);
      const get = store.get(id);
      let error: unknown;
      get.onsuccess = () => {
        try {
          store.put(update(get.result));
        } catch (updateError) {
          error = updateError;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(error ?? transaction.error);
    });
  }

  /**
   * Get a plugin from the cache
   */
  async getPlugin(pluginId: string): Promise<CachedPlugin | null> {
    PluginLog.log(`[PluginCache] Loading plugin "${pluginId}"`);
    // A manual replacement installed after a downgrade takes precedence.
    return (
      (await this._getPluginFrom(MANUAL_CACHE_DB, pluginId)) ??
      (await this._getPluginFrom(LINKED_CACHE_DB, pluginId)) ??
      null
    );
  }

  private _getPluginFrom(
    database: string,
    pluginId: string,
  ): Promise<CachedPlugin | undefined> {
    return this._request(database, 'readonly', (store) => store.get(pluginId));
  }

  /**
   * Remove a plugin from the cache
   */
  async removePlugin(pluginId: string): Promise<void> {
    await this._request(LINKED_CACHE_DB, 'readwrite', (store) => store.delete(pluginId));
    await this._request(MANUAL_CACHE_DB, 'readwrite', (store) => store.delete(pluginId));
  }

  /**
   * Get all cached plugins
   */
  async getAllPlugins(): Promise<CachedPlugin[]> {
    PluginLog.log('[PluginCache] Loading all plugins from cache');
    const [manual, linked] = await Promise.all([
      this._request<CachedPlugin[]>(MANUAL_CACHE_DB, 'readonly', (store) =>
        store.getAll(),
      ),
      this._request<CachedPlugin[]>(LINKED_CACHE_DB, 'readonly', (store) =>
        store.getAll(),
      ),
    ]);
    const manualIds = new Set(manual.map((plugin) => plugin.id));
    return [...manual, ...linked.filter((plugin) => !manualIds.has(plugin.id))];
  }

  /**
   * Clear all plugins
   */
  async clearCache(): Promise<void> {
    await this._request(LINKED_CACHE_DB, 'readwrite', (store) => store.clear());
    await this._request(MANUAL_CACHE_DB, 'readwrite', (store) => store.clear());
  }
}
