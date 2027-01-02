import { execFileSync } from 'child_process';
import * as path from 'path';
import { expect, test } from '../../fixtures/test.fixture';

const ROOT = path.resolve(__dirname, '../../..');
const EXAMPLES = path.join(ROOT, 'packages/plugin-dev/marketplace-examples');
const TIME = '2027-01-02T05:00:00.000Z';

/** Publishes the official Timesheet through the same code the release workflow runs. */
const publishTimesheet = (): { catalog: unknown; zip: Buffer } => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { catalogMutation } = require(
    path.join(ROOT, 'tools/marketplace-catalog-publication.js'),
  );
  const { inspectSummaryArchive, sha256, validateManifest, validateSummary } = require(
    path.join(ROOT, 'tools/marketplace-release.js'),
  );
  /* eslint-enable @typescript-eslint/no-require-imports */
  const zip = execFileSync('python3', [
    '-B',
    '-c',
    'import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); ' +
      'import pack; sys.stdout.buffer.write(pack.build(source_dir=Path(sys.argv[2])))',
    path.join(EXAMPLES, 'focus-snapshot'),
    path.join(EXAMPLES, 'timesheet'),
  ]);
  const { manifest, summary } = inspectSummaryArchive(zip);
  validateSummary(summary);
  const submission = {
    pluginId: manifest.id,
    version: manifest.version,
    tag: 'v' + manifest.version,
    owner: 'ultra-tasks',
    repository: 'timesheet',
    repositoryId: 1,
    ownerId: 2,
    sourceCommit: 'a'.repeat(40),
    sha256: sha256(zip),
  };
  const { catalog } = catalogMutation(
    { schemaVersion: 2, revision: 0, entries: [], revoked: [] },
    { revoked: [], sources: {} },
    submission,
    {
      type: 'publish',
      issueNumber: 1,
      reviewedAt: TIME,
      publishedAt: TIME,
      manifest: validateManifest(manifest, submission),
    },
  );
  return { catalog, zip };
};

test('installs an official report in the browser and runs it on tracked tasks', async ({
  page,
  workViewPage,
}) => {
  const { catalog, zip } = publishTimesheet();
  await page.route('https://raw.githubusercontent.com/**', (route) => {
    // eslint-disable-next-line @typescript-eslint/naming-convention
    const headers = { 'access-control-allow-origin': '*' };
    const url = route.request().url();
    return url.endsWith('/marketplace/catalog-v2.json')
      ? route.fulfill({ headers, body: JSON.stringify(catalog) })
      : route.fulfill({ headers, body: zip });
  });
  await workViewPage.waitForTaskList();
  // Short syntax: 30 minutes tracked today of a 1 hour estimate.
  await workViewPage.addTask('Write homepage copy 30m/1h');

  await page.goto('/#/plugins');
  const marketplace = page.locator('plugin-management');
  await marketplace.getByRole('radio', { name: 'Discover' }).click();
  await marketplace.getByRole('button', { name: /View listing — Timesheet/ }).click();
  await marketplace.getByRole('button', { name: 'Install', exact: true }).click();

  // Installing turns it on, so it can run right away.
  await marketplace.getByRole('button', { name: 'Run report' }).click();
  const dialog = page.locator('marketplace-summary-dialog');
  const row = dialog.getByRole('row').filter({ hasText: 'Write homepage copy' });
  await expect(row).toContainText('30m');

  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save file' }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/^timesheet-[\d-]{10}\.md$/);
});
