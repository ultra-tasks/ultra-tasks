import { msToString } from '../ui/duration/ms-to-string.pipe';
import {
  asMarketplaceRecord,
  MARKETPLACE_PUBLIC_CAPABILITY,
} from './marketplace-submissions.model';
import { MAX_PLUGIN_ZIP_SIZE } from './plugin.const';

const FILE_LIMIT = 16 * 1024;
const HEADING_LIMIT = 120;
const FILE_NAMES = ['manifest.json', 'summary.json'] as const;
const OWNER_PREFIX = /^[a-z0-9-]+\.[a-z0-9][a-z0-9._-]{0,100}$/;
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const SHA256 = /^[a-f0-9]{64}$/;
const COLUMNS = ['title', 'estimate', 'tracked'] as const;

type SummaryColumn = (typeof COLUMNS)[number];
type PackageFile = (typeof FILE_NAMES)[number];

export interface MarketplaceSummaryDefinition {
  readonly schemaVersion: 1;
  readonly heading: string;
  readonly columns: readonly SummaryColumn[];
  readonly includeTotals: boolean;
}

export interface MarketplaceSummaryManifest {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly manifestVersion: 1;
  readonly hooks: readonly [];
  readonly permissions: readonly [] | readonly ['getSelectedTasks'];
  readonly ultraTasks: {
    readonly formatVersion: 1;
    readonly apiVersion: 1;
    readonly platforms: readonly ['desktop'];
    readonly publicCapability: typeof MARKETPLACE_PUBLIC_CAPABILITY;
  };
  readonly minSupVersion?: string;
  readonly type?: 'standard';
}

export interface MarketplaceSummaryPackage {
  readonly manifest: MarketplaceSummaryManifest;
  readonly definition: MarketplaceSummaryDefinition;
}

export interface MarketplaceSummaryTask {
  readonly title: string;
  readonly timeEstimate: number;
  readonly timeSpent: number;
  /** Another selected row already includes this task's time. */
  readonly coveredBySelectedParent?: boolean;
}

export interface MarketplaceSummaryLabels {
  readonly title: string;
  readonly estimate: string;
  readonly tracked: string;
  readonly total: string;
}

const DEFAULT_LABELS: MarketplaceSummaryLabels = {
  title: 'Task',
  estimate: 'Estimate',
  tracked: 'Tracked',
  total: 'Total',
};

const hasOnlyKeys = (data: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(data).every((key) => keys.includes(key));

export const parseMarketplaceSummaryDefinition = (
  value: unknown,
): MarketplaceSummaryDefinition => {
  const definition = asMarketplaceRecord(value);
  const heading = definition?.['heading'];
  const columns = definition?.['columns'];
  const includeTotals = definition?.['includeTotals'];
  if (
    !definition ||
    !hasOnlyKeys(definition, ['schemaVersion', 'heading', 'columns', 'includeTotals']) ||
    definition['schemaVersion'] !== 1 ||
    typeof heading !== 'string' ||
    heading !== heading.trim() ||
    !heading ||
    heading.length > HEADING_LIMIT ||
    !Array.isArray(columns) ||
    columns.length > COLUMNS.length ||
    !columns.includes('title') ||
    !columns.every((column) => COLUMNS.includes(column)) ||
    new Set(columns).size !== columns.length ||
    typeof includeTotals !== 'boolean'
  ) {
    throw new Error('Invalid Marketplace summary definition');
  }
  return Object.freeze({
    schemaVersion: 1,
    heading,
    columns: Object.freeze([...columns] as SummaryColumn[]),
    includeTotals,
  });
};

const parseManifest = (value: unknown): MarketplaceSummaryManifest => {
  const manifest = asMarketplaceRecord(value);
  const id = manifest?.['id'];
  const name = manifest?.['name'];
  const description = manifest?.['description'];
  const version = manifest?.['version'];
  const permissions = manifest?.['permissions'];
  const hooks = manifest?.['hooks'];
  const metadata = asMarketplaceRecord(manifest?.['ultraTasks']);
  const platforms = metadata?.['platforms'];
  const minSupVersion = manifest?.['minSupVersion'];
  const type = manifest?.['type'];
  if (
    !manifest ||
    !hasOnlyKeys(manifest, [
      'id',
      'name',
      'description',
      'version',
      'manifestVersion',
      'hooks',
      'permissions',
      'ultraTasks',
      'minSupVersion',
      'type',
    ]) ||
    typeof id !== 'string' ||
    !OWNER_PREFIX.test(id) ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 80 ||
    typeof description !== 'string' ||
    !description.trim() ||
    description.trim().length > 500 ||
    typeof version !== 'string' ||
    !VERSION.test(version) ||
    manifest['manifestVersion'] !== 1 ||
    !Array.isArray(hooks) ||
    hooks.length !== 0 ||
    !Array.isArray(permissions) ||
    permissions.length > 1 ||
    permissions.some((permission) => permission !== 'getSelectedTasks') ||
    !metadata ||
    !hasOnlyKeys(metadata, [
      'formatVersion',
      'apiVersion',
      'platforms',
      'publicCapability',
    ]) ||
    metadata['formatVersion'] !== 1 ||
    metadata['apiVersion'] !== 1 ||
    metadata['publicCapability'] !== MARKETPLACE_PUBLIC_CAPABILITY ||
    !Array.isArray(platforms) ||
    platforms.length !== 1 ||
    platforms[0] !== 'desktop' ||
    (minSupVersion !== undefined && typeof minSupVersion !== 'string') ||
    (type !== undefined && type !== 'standard')
  ) {
    throw new Error('Invalid Marketplace summary manifest');
  }
  return Object.freeze({
    id,
    name: name.trim(),
    description: description.trim(),
    version,
    manifestVersion: 1,
    hooks: Object.freeze([] as const),
    permissions: permissions.length
      ? Object.freeze(['getSelectedTasks'] as const)
      : Object.freeze([] as const),
    ultraTasks: Object.freeze({
      formatVersion: 1,
      apiVersion: 1,
      platforms: Object.freeze(['desktop'] as const),
      publicCapability: MARKETPLACE_PUBLIC_CAPABILITY,
    }),
    ...(typeof minSupVersion === 'string' ? { minSupVersion } : {}),
    ...(type === 'standard' ? { type } : {}),
  });
};

/** JSON.parse validates the grammar. Check keys afterwards to match release review. */
const readJson = (bytes: Uint8Array): unknown => {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const data: unknown = JSON.parse(text);
  const objects: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    if (token[0] === '{') {
      objects.push(new Set());
    } else if (token[0] === '}') {
      objects.pop();
    } else if (/^\s*:/.test(text.slice(token.index + token[0].length))) {
      const object = objects[objects.length - 1];
      const name = JSON.parse(token[0]) as string;
      if (object.has(name)) throw new Error('Duplicate Marketplace JSON key');
      object.add(name);
    }
  }
  return data;
};

interface ArchiveEntry {
  name: PackageFile;
  offset: number;
  dataStart: number;
  dataEnd: number;
  method: number;
  originalSize: number;
  crc: number;
}

const invalidArchive = (): Error => new Error('Invalid Marketplace summary archive');

/**
 * Check the complete two-file directory and local headers before reading file data.
 * The public format supports regular stored and deflated entries with known sizes.
 */
const readArchiveDirectory = (bytes: Uint8Array): readonly ArchiveEntry[] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number): number => view.getUint16(offset, true);
  const u32 = (offset: number): number => view.getUint32(offset, true);
  const end = bytes.byteLength - 22;
  if (
    end < 0 ||
    u32(end) !== 0x06054b50 ||
    u16(end + 4) ||
    u16(end + 6) ||
    u16(end + 8) !== FILE_NAMES.length ||
    u16(end + 10) !== FILE_NAMES.length ||
    u16(end + 20)
  ) {
    throw invalidArchive();
  }
  const central = u32(end + 16);
  if (central + u32(end + 12) !== end) throw invalidArchive();

  const entries: ArchiveEntry[] = [];
  const names = new Set<PackageFile>();
  let cursor = central;
  for (let index = 0; index < FILE_NAMES.length; index++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) throw invalidArchive();
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const crc = u32(cursor + 16);
    const compressedSize = u32(cursor + 20);
    const originalSize = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const offset = u32(cursor + 42);
    const centralName = cursor + 46;
    const next = centralName + nameLength;
    if (
      flags & ~0x0806 ||
      (method !== 0 && method !== 8) ||
      (method === 0 && compressedSize !== originalSize) ||
      !compressedSize ||
      !originalSize ||
      originalSize > FILE_LIMIT ||
      u16(cursor + 30) ||
      u16(cursor + 32) ||
      u16(cursor + 34) ||
      u32(cursor + 38) >>> 28 === 0xa ||
      next > end ||
      offset + 30 + nameLength > central
    ) {
      throw invalidArchive();
    }
    const matchesName = (name: PackageFile, start: number): boolean =>
      name.length === nameLength &&
      [...name].every(
        (letter, position) => bytes[start + position] === letter.charCodeAt(0),
      );
    const name = FILE_NAMES.find((candidate) => matchesName(candidate, centralName));
    if (!name || names.has(name)) throw invalidArchive();
    names.add(name);
    if (
      u32(offset) !== 0x04034b50 ||
      u16(offset + 6) !== flags ||
      u16(offset + 8) !== method ||
      u32(offset + 14) !== crc ||
      u32(offset + 18) !== compressedSize ||
      u32(offset + 22) !== originalSize ||
      u16(offset + 26) !== nameLength ||
      u16(offset + 28) ||
      !matchesName(name, offset + 30)
    ) {
      throw invalidArchive();
    }
    const dataStart = offset + 30 + nameLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > central) throw invalidArchive();
    entries.push({ name, offset, dataStart, dataEnd, method, originalSize, crc });
    cursor = next;
  }
  if (cursor !== end) throw invalidArchive();
  const [first, second] = entries.sort((a, b) => a.offset - b.offset);
  if (
    first.offset !== 0 ||
    first.dataEnd !== second.offset ||
    second.dataEnd !== central
  ) {
    throw invalidArchive();
  }
  return entries;
};

const crc32 = (bytes: Uint8Array): number => {
  let checksum = -1;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
    }
  }
  return (checksum ^ -1) >>> 0;
};

const inflateFile = async (
  compressed: Uint8Array<ArrayBuffer>,
  originalSize: number,
): Promise<Uint8Array> => {
  // Small input chunks limit how much output can be produced before each size check.
  let inputOffset = 0;
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull: (controller) => {
      if (inputOffset === compressed.length) {
        controller.close();
      } else {
        const chunk = compressed.subarray(inputOffset, inputOffset + 256);
        inputOffset += chunk.length;
        controller.enqueue(chunk);
      }
    },
  });
  const reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const output = new Uint8Array(originalSize);
  let outputOffset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (outputOffset + value.length > originalSize) throw invalidArchive();
      output.set(value, outputOffset);
      outputOffset += value.length;
    }
    if (outputOffset !== originalSize) throw invalidArchive();
    return output;
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
};

/** Parse only inert report data. The published ZIP never reaches the legacy plugin loader. */
export const readMarketplaceSummaryPackage = async (
  file: File,
  expectedSha256?: string,
): Promise<MarketplaceSummaryPackage> => {
  if (
    file.size > MAX_PLUGIN_ZIP_SIZE ||
    (expectedSha256 !== undefined && !SHA256.test(expectedSha256))
  ) {
    throw invalidArchive();
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (expectedSha256 !== undefined) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    if (actual !== expectedSha256) throw new Error('Marketplace ZIP digest mismatch');
  }
  const files = new Map<PackageFile, unknown>();
  for (const entry of readArchiveDirectory(bytes)) {
    const compressed = bytes.subarray(entry.dataStart, entry.dataEnd);
    const data =
      entry.method === 0 ? compressed : await inflateFile(compressed, entry.originalSize);
    if (crc32(data) !== entry.crc) throw invalidArchive();
    files.set(entry.name, readJson(data));
  }
  return Object.freeze({
    manifest: parseManifest(files.get('manifest.json')),
    definition: parseMarketplaceSummaryDefinition(files.get('summary.json')),
  });
};

const singleLine = (value: string): string =>
  value.replace(/[\p{Cc}\u2028\u2029]/gu, ' ');
const formatTitleCell = (title: string): string => {
  const line = singleLine(title);
  return line.includes('|') || line.includes('"')
    ? '"' + line.replaceAll('"', '""') + '"'
    : line;
};
const formatTime = (milliseconds: number): string => msToString(milliseconds, true);
const safeTime = (milliseconds: number): number =>
  Number.isFinite(milliseconds) && milliseconds > 0 ? milliseconds : 0;

/** Returns plain text. The host renders it through text binding and chooses when to copy. */
export const renderMarketplaceSummary = (
  definition: MarketplaceSummaryDefinition,
  selectedTasks: readonly MarketplaceSummaryTask[],
  labels: MarketplaceSummaryLabels = DEFAULT_LABELS,
): string => {
  const columns = definition.columns;
  const heading = singleLine(definition.heading);
  const headers = columns.map((column) => labels[column]).join(' | ');
  let estimate = 0;
  let tracked = 0;
  const lines = selectedTasks.map((task) => {
    const taskEstimate = safeTime(task.timeEstimate);
    const taskTracked = safeTime(task.timeSpent);
    if (!task.coveredBySelectedParent) {
      estimate += taskEstimate;
      tracked += taskTracked;
    }
    const row: Record<SummaryColumn, string> = {
      title: columns.length > 1 ? formatTitleCell(task.title) : singleLine(task.title),
      estimate: formatTime(taskEstimate),
      tracked: formatTime(taskTracked),
    };
    return columns.map((column) => row[column]).join(' | ');
  });
  if (definition.includeTotals) {
    const totals: Record<SummaryColumn, string> = {
      title: labels.total + ' (' + selectedTasks.length + ')',
      estimate: formatTime(safeTime(estimate)),
      tracked: formatTime(safeTime(tracked)),
    };
    lines.push(columns.map((column) => totals[column]).join(' | '));
  }
  return [heading, '', headers, ...lines].join('\n');
};
