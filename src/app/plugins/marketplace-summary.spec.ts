import { strToU8, zipSync } from 'fflate';
import {
  parseMarketplaceSummaryDefinition,
  readMarketplaceSummaryPackage,
  renderMarketplaceSummary,
} from './marketplace-summary';

const MANIFEST_FILE = 'manifest.json';
const SUMMARY_FILE = 'summary.json';

const MANIFEST = {
  id: 'ultra-tasks.focus-snapshot',
  name: 'Focus Snapshot',
  description: 'Summarize the selected tasks.',
  version: '1.0.0',
  manifestVersion: 1,
  hooks: [],
  permissions: ['getSelectedTasks'],
  ultraTasks: {
    formatVersion: 1,
    apiVersion: 1,
    platforms: ['desktop'],
    publicCapability: 'selected-tasks-summary',
  },
} as const;

const SUMMARY = {
  schemaVersion: 1,
  heading: 'Focus Snapshot',
  columns: ['title', 'estimate', 'tracked'],
  includeTotals: true,
} as const;

const toBytes = (value: unknown): Uint8Array => strToU8(JSON.stringify(value));
const zip = (
  files: Record<string, Uint8Array> = {},
  level: 0 | 6 = 0,
): Uint8Array<ArrayBuffer> => {
  const data = zipSync(
    { [MANIFEST_FILE]: toBytes(MANIFEST), [SUMMARY_FILE]: toBytes(SUMMARY), ...files },
    { level },
  );
  return new Uint8Array(data);
};
const archive = (bytes: Uint8Array<ArrayBuffer>): File => new File([bytes], 'plugin.zip');
const readFile = (
  files: Record<string, Uint8Array>,
): ReturnType<typeof readMarketplaceSummaryPackage> =>
  readMarketplaceSummaryPackage(archive(zip(files)));

describe('reviewed Marketplace summary packages', () => {
  it('verifies the reviewed digest and parses both stored and deflated data', async () => {
    const stored = zip();
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', stored)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    const parsed = await readMarketplaceSummaryPackage(archive(stored), digest);
    expect(parsed.manifest).toEqual(MANIFEST);
    expect(parsed.definition).toEqual(SUMMARY);
    expect(await readMarketplaceSummaryPackage(archive(zip({}, 6)))).toEqual(parsed);
    await expectAsync(
      readMarketplaceSummaryPackage(archive(stored), 'a'.repeat(64)),
    ).toBeRejectedWithError('Marketplace ZIP digest mismatch');
  });

  it('rejects archives with auxiliary code or nested files', async () => {
    for (const name of [
      'plugin.js',
      'index.html',
      'nested/summary.json',
      '../summary.json',
    ]) {
      await expectAsync(
        readFile({ [name]: strToU8('untrusted code') }),
      ).toBeRejectedWithError('Invalid Marketplace summary archive');
    }
  });

  it('rejects a claimed expansion over the per-file bound', async () => {
    await expectAsync(
      readMarketplaceSummaryPackage(
        archive(
          zip(
            {
              [SUMMARY_FILE]: toBytes({ ...SUMMARY, heading: 's'.repeat(16 * 1024) }),
            },
            6,
          ),
        ),
      ),
    ).toBeRejectedWithError('Invalid Marketplace summary archive');
  });

  it('stops decompression when the actual size exceeds the declared bound', async () => {
    const code = zip(
      {
        [SUMMARY_FILE]: toBytes({ ...SUMMARY, heading: 's'.repeat(32 * 1024) }),
      },
      6,
    );
    const view = new DataView(code.buffer);
    const central = view.getUint32(code.length - 6, true);
    const summary = central + 46 + 'manifest.json'.length;
    const localSummary = view.getUint32(summary + 42, true);
    // Both headers agree, so checking the directory alone cannot reject it.
    view.setUint32(summary + 24, 120, true);
    view.setUint32(localSummary + 22, 120, true);
    await expectAsync(readMarketplaceSummaryPackage(archive(code))).toBeRejectedWithError(
      'Invalid Marketplace summary archive',
    );
  });

  it('rejects local-directory disagreements, symlinks and invalid checksums', async () => {
    const localName = zip();
    localName[30] = 'x'.charCodeAt(0);
    const symlink = zip();
    const view = new DataView(symlink.buffer);
    const central = view.getUint32(symlink.length - 6, true);
    view.setUint32(central + 38, 0xa0000000, true);
    const checksum = zip();
    checksum[30 + 'manifest.json'.length] = 'x'.charCodeAt(0);
    for (const bytes of [localName, symlink, checksum]) {
      await expectAsync(
        readMarketplaceSummaryPackage(archive(bytes)),
      ).toBeRejectedWithError('Invalid Marketplace summary archive');
    }
  });

  it('rejects duplicate JSON keys, invalid UTF-8 and executable manifest fields', async () => {
    const duplicate = strToU8('{"heading":"one","\\u0068eading":"two"}');
    await expectAsync(readFile({ [SUMMARY_FILE]: duplicate })).toBeRejectedWithError(
      'Duplicate Marketplace JSON key',
    );
    await expectAsync(
      readFile({ [SUMMARY_FILE]: new Uint8Array([0xff]) }),
    ).toBeRejected();
    await expectAsync(
      readFile({
        [MANIFEST_FILE]: toBytes({ ...MANIFEST, permissions: ['nodeExecution'] }),
      }),
    ).toBeRejectedWithError('Invalid Marketplace summary manifest');
    await expectAsync(
      readFile({
        [MANIFEST_FILE]: toBytes({ ...MANIFEST, iFrame: false }),
      }),
    ).toBeRejectedWithError('Invalid Marketplace summary manifest');
  });

  it('requires a closed report schema with a distinct title column', () => {
    for (const definition of [
      { ...SUMMARY, extra: 'https://example.invalid' },
      { ...SUMMARY, columns: ['estimate'] },
      { ...SUMMARY, columns: ['title', 'title'] },
      { ...SUMMARY, columns: ['title', 'notes'] },
      { ...SUMMARY, heading: ' leading space' },
      { ...SUMMARY, includeTotals: 'true' },
    ]) {
      expect(() => parseMarketplaceSummaryDefinition(definition)).toThrowError(
        'Invalid Marketplace summary definition',
      );
    }
  });

  it('renders plain text from only the selected task fields and strips line controls', () => {
    const definition = parseMarketplaceSummaryDefinition({
      ...SUMMARY,
      heading: '<script>sample</script>',
    });
    const task = {
      title: 'First\n<img src=x onerror=alert(1)>',
      timeEstimate: 30 * 60 * 1000,
      timeSpent: 123 * 1000,
      notes: 'private task notes',
    };
    const result = renderMarketplaceSummary(definition, [task], {
      title: 'Title',
      estimate: 'Planned',
      tracked: 'Logged',
      total: 'Sum',
    });
    expect(result).toBe(
      [
        '<script>sample</script>',
        '',
        'Title | Planned | Logged',
        'First <img src=x onerror=alert(1)> | 30m | 2m 3s',
        'Sum (1) | 30m | 2m 3s',
      ].join('\n'),
    );
    expect(result).not.toContain('private task notes');
  });

  it('includes a selected subtask row without double-counting its time in a selected parent', () => {
    const definition = parseMarketplaceSummaryDefinition(SUMMARY);
    const result = renderMarketplaceSummary(definition, [
      { title: 'Parent', timeEstimate: 60000, timeSpent: 30000 },
      {
        title: 'Covered child',
        timeEstimate: 90000,
        timeSpent: 30000,
        coveredBySelectedParent: true,
      },
      { title: 'Individually selected child', timeEstimate: 60000, timeSpent: 10000 },
    ]);

    expect(result.split('\n').slice(-4)).toEqual([
      'Parent | 1m | 30s',
      'Covered child | 1m 30s | 30s',
      'Individually selected child | 1m | 10s',
      'Total (3) | 2m | 40s',
    ]);
  });

  it('quotes title cells that contain the column separator or double quotes', () => {
    const definition = parseMarketplaceSummaryDefinition(SUMMARY);
    const tasks = [
      { title: 'Review "draft" | photos', timeEstimate: 60000, timeSpent: 0 },
    ];
    const result = renderMarketplaceSummary(definition, tasks);

    expect(result.split('\n')).toContain('"Review ""draft"" | photos" | 1m | -');
    const titleOnly = renderMarketplaceSummary(
      { ...definition, columns: ['title'] },
      tasks,
    );
    expect(titleOnly.split('\n')).toContain('Review "draft" | photos');
  });
});
