/**
 * Plugin state model for lazy loading implementation
 */

import { PluginInstance, PluginManifest } from './plugin-api.model';

export type PluginLoadStatus = 'not-loaded' | 'loading' | 'loaded' | 'error';

/** GitHub identity and exact approved release, stored with this device's plugin cache. */
export interface LinkedPluginRelease {
  repositoryId: number;
  ownerId: number;
  owner: string;
  repository: string;
  releaseId: number;
  assetId: number;
  tag: string;
  sha256: string;
}

export interface PluginState {
  manifest: PluginManifest;
  status: PluginLoadStatus;
  instance?: PluginInstance;
  error?: string;
  path: string;
  type: 'built-in' | 'uploaded';
  isEnabled: boolean;
  linkedRelease?: LinkedPluginRelease;

  // Cached assets for lazy loading
  code?: string;
  indexHtml?: string;
  icon?: string;
}

/** Ids of uploaded (ZIP-installed) plugins; bundled plugins are excluded. */
export const getUploadedPluginIds = (
  states: ReadonlyMap<string, PluginState>,
): string[] =>
  [...states].filter(([, state]) => state.type === 'uploaded').map(([id]) => id);

export interface PluginLoadResult {
  success: boolean;
  instance?: PluginInstance;
  error?: string;
}
