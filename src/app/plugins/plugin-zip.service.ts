import { inject, Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { PluginLog } from '../core/log';
import { T } from '../t.const';
import { sanitizeSvgIconContent } from '../util/sanitize-svg-icon.util';
import { PluginManifest } from './plugin-api.model';
import {
  MAX_PLUGIN_CODE_SIZE,
  MAX_PLUGIN_INDEX_HTML_SIZE,
  MAX_PLUGIN_MANIFEST_SIZE,
  MAX_PLUGIN_TRANSLATIONS_TOTAL_SIZE,
  MAX_PLUGIN_ZIP_SIZE,
} from './plugin.const';
import {
  logSkippedPluginTranslations,
  readPluginTranslationsFromZip,
} from './util/read-plugin-translations-from-zip.util';
import { validatePluginManifest } from './util/validate-manifest.util';

const MAX_LINKED_ZIP_ENTRIES = 512;
const MAX_LINKED_ZIP_EXPANDED_BYTES = 20 * 1024 * 1024;

export interface DecodedPluginZip {
  manifest: PluginManifest;
  manifestText: string;
  code: string;
  indexHtml?: string;
  icon?: string;
  translations?: Record<string, string>;
  configSchema?: string;
}

export interface PreparedPluginZip {
  readonly manifest: Readonly<PluginManifest>;
  readonly sha256: string;
}

@Injectable({ providedIn: 'root' })
export class PluginZipService {
  private readonly _translate = inject(TranslateService);
  private readonly _previews = new WeakMap<PreparedPluginZip, DecodedPluginZip>();

  async prepareLinked(file: File): Promise<PreparedPluginZip> {
    const buffer = await this._read(file);
    const sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)),
    )
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    const assets = this._decode(await this._extract(buffer, true));
    const prepared = Object.freeze({
      manifest: Object.freeze(structuredClone(assets.manifest)),
      sha256,
    });
    this._previews.set(prepared, assets);
    return prepared;
  }

  getLinkedAssets(prepared: PreparedPluginZip): DecodedPluginZip {
    const assets = this._previews.get(prepared);
    if (!assets)
      throw new Error('The plugin release must be previewed before installation');
    return assets;
  }

  async readManual(file: File): Promise<DecodedPluginZip> {
    return this._decode(await this._extract(await this._read(file), false));
  }

  private async _read(file: File): Promise<ArrayBuffer> {
    if (file.size > MAX_PLUGIN_ZIP_SIZE) {
      throw new Error(
        this._translate.instant(T.PLUGINS.FILE_TOO_LARGE, {
          maxSize: (MAX_PLUGIN_ZIP_SIZE / 1024 / 1024).toFixed(1),
          fileSize: (file.size / 1024 / 1024).toFixed(1),
        }),
      );
    }
    return file.arrayBuffer();
  }

  private async _extract(
    buffer: ArrayBuffer,
    linked: boolean,
  ): Promise<Record<string, Uint8Array>> {
    const { unzip } = await import('fflate');
    const data = new Uint8Array(buffer);
    const wrapError = (err: Error): Error =>
      new Error(
        this._translate.instant(T.PLUGINS.FAILED_TO_EXTRACT_ZIP, { error: err.message }),
      );
    if (linked) {
      // Inspect the complete directory before allowing any inflation.
      await new Promise<void>((resolve, reject) => {
        const names = new Set<string>();
        let total = 0;
        let valid = true;
        unzip(
          data,
          {
            filter: (entry) => {
              total += Math.max(entry.originalSize, entry.size);
              if (
                names.has(entry.name) ||
                names.size >= MAX_LINKED_ZIP_ENTRIES ||
                total > MAX_LINKED_ZIP_EXPANDED_BYTES ||
                entry.name === '__proto__'
              ) {
                valid = false;
              }
              if (valid) names.add(entry.name);
              return false;
            },
          },
          (error) => {
            if (error) reject(wrapError(error));
            else if (!valid)
              reject(
                new Error(
                  'The plugin archive exceeds its limits or has duplicate entries',
                ),
              );
            else resolve();
          },
        );
      });
    }
    return new Promise((resolve, reject) => {
      unzip(data, (error, files) => {
        if (error) reject(wrapError(error));
        else resolve(files);
      });
    });
  }

  private _decode(files: Record<string, Uint8Array>): DecodedPluginZip {
    const manifestBytes = files['manifest.json'];
    if (!manifestBytes)
      throw new Error(this._translate.instant(T.PLUGINS.MANIFEST_NOT_FOUND));
    const manifestText = this._decodeWithinLimit(
      manifestBytes,
      MAX_PLUGIN_MANIFEST_SIZE,
      T.PLUGINS.MANIFEST_TOO_LARGE,
    );
    const manifest: PluginManifest = JSON.parse(manifestText);
    const validation = validatePluginManifest(manifest);
    if (!validation.isValid) {
      throw new Error(
        this._translate.instant(T.PLUGINS.VALIDATION_FAILED, {
          errors: validation.errors.join(', '),
        }),
      );
    }
    for (const warning of validation.warnings)
      PluginLog.warn(`Plugin ${manifest.id}: ${warning}`);

    const indexHtml =
      manifest.iFrame === true && files['index.html'] !== undefined
        ? this._decodeWithinLimit(
            files['index.html'],
            MAX_PLUGIN_INDEX_HTML_SIZE,
            T.PLUGINS.INDEX_HTML_TOO_LARGE,
          )
        : undefined;
    const codeBytes = files['plugin.js'];
    if (codeBytes === undefined && indexHtml === undefined) {
      throw new Error(this._translate.instant(T.PLUGINS.PLUGIN_JS_NOT_FOUND));
    }
    if (codeBytes === undefined && !indexHtml?.trim()) {
      throw new Error(this._translate.instant(T.PLUGINS.INDEX_HTML_NOT_LOADED));
    }
    const code =
      codeBytes === undefined
        ? ''
        : this._decodeWithinLimit(
            codeBytes,
            MAX_PLUGIN_CODE_SIZE,
            T.PLUGINS.CODE_TOO_LARGE,
            1024 * 1024,
          );
    const iconBytes = manifest.icon ? files[manifest.icon] : undefined;
    const icon = iconBytes
      ? sanitizeSvgIconContent(
          this._decodeWithinLimit(
            iconBytes,
            MAX_PLUGIN_MANIFEST_SIZE,
            T.PLUGINS.ICON_TOO_LARGE,
          ),
        ) || undefined
      : undefined;
    const schema = manifest.jsonSchemaCfg ? files[manifest.jsonSchemaCfg] : undefined;
    const configSchema =
      schema && schema.length <= MAX_PLUGIN_MANIFEST_SIZE
        ? new TextDecoder().decode(schema)
        : undefined;

    return {
      manifest,
      manifestText,
      code,
      indexHtml,
      icon,
      configSchema,
      translations: this._translations(manifest, files),
    };
  }

  private _translations(
    manifest: PluginManifest,
    files: Record<string, Uint8Array>,
  ): Record<string, string> | undefined {
    if (!manifest.i18n?.languages?.length) return undefined;
    const result = readPluginTranslationsFromZip(
      files,
      manifest.i18n.languages,
      MAX_PLUGIN_TRANSLATIONS_TOTAL_SIZE,
    );
    if (result.isOverLimit) {
      throw new Error(
        this._translate.instant(T.PLUGINS.TRANSLATIONS_TOO_LARGE, {
          maxSize: (MAX_PLUGIN_TRANSLATIONS_TOTAL_SIZE / 1024 / 1024).toFixed(1),
        }),
      );
    }
    logSkippedPluginTranslations(manifest.id, result.skipped);
    return Object.keys(result.translations).length ? result.translations : undefined;
  }

  private _decodeWithinLimit(
    bytes: Uint8Array,
    limit: number,
    errorKey: string,
    unit = 1024,
  ): string {
    if (bytes.length > limit) {
      throw new Error(
        this._translate.instant(errorKey, { maxSize: (limit / unit).toFixed(1) }),
      );
    }
    return new TextDecoder().decode(bytes);
  }
}
