import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { ImportPage } from '../../pages/import.page';
import { addCalendarProvider, stubCalendar } from '../../utils/caldav-events-stub';

// A Monday.
const NOW = '2026-06-15T15:00:00';
const CSV = [
  'TYPE,CONTENT,DATE',
  'task,Overdue,2026-06-12',
  'task,Today,2026-06-15',
  'task,Wednesday,2026-06-17',
].join('\n');

const importFromTodoist = async (page: Page): Promise<void> => {
  await new ImportPage(page).navigateToImportPage();
  const importer = page.locator('file-imex');
  await importer.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Todoist', exact: true }).click();
  await importer.locator('input[type="file"]').setInputFiles({
    name: 'Todoist stub.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV, 'utf8'),
  });
  await importer.getByRole('button', { name: 'Import tasks', exact: true }).click();
  await expect(importer.getByRole('heading', { name: 'Imported projects' })).toBeVisible({
    timeout: 30_000,
  });
};

test('importing tasks adds calendar events only from today on', async ({
  page,
  workViewPage,
  testPrefix,
}) => {
  test.setTimeout(120_000);
  await page.goto('about:blank');
  await page.clock.setSystemTime(new Date(NOW));
  await page.goto('/');
  const { events } = await stubCalendar(page);
  await workViewPage.waitForTaskList();
  await addCalendarProvider(page, { isAutoTimeBlockAllDay: true });

  await importFromTodoist(page);

  // Its event is written after those of the import, so once it is there, no
  // other one is still to come.
  await page.goto('/#/tag/TODAY/tasks');
  await workViewPage.waitForTaskList();
  await workViewPage.addTask('Added last');
  const eventDays = (): string[] =>
    [...events.values()]
      .map((ics) => {
        const title = /^SUMMARY:(.*)$/m.exec(ics)?.[1].trim();
        const day = /^DTSTART.*:(\d{8})/m.exec(ics)?.[1];
        return `${day} ${title}`;
      })
      .sort();
  const lastEvent = `20260615 ${testPrefix}-Added last`;
  await expect.poll(eventDays, { timeout: 15_000 }).toContain(lastEvent);
  expect(eventDays()).toEqual([lastEvent, '20260615 Today', '20260617 Wednesday'].sort());
});
