import dailyStandup from '../../../packages/plugin-dev/marketplace-examples/daily-standup/summary.json';
import taskExport from '../../../packages/plugin-dev/marketplace-examples/task-export/summary.json';
import timesheet from '../../../packages/plugin-dev/marketplace-examples/timesheet/summary.json';
import weeklyReview from '../../../packages/plugin-dev/marketplace-examples/weekly-review/summary.json';
import {
  getReportRange,
  MarketplaceReportLabels,
  MarketplaceReportOptions,
  MarketplaceReportTask,
  parseMarketplaceReportDefinition,
  renderMarketplaceReport,
} from './marketplace-report';

const H = 3_600_000;
// A Wednesday.
const TODAY = '2027-01-06';
const YESTERDAY = '2027-01-05';
const LAST_WEEK = '2026-12-30';
const LABELS: MarketplaceReportLabels = {
  date: 'Date',
  title: 'Task',
  project: 'Project',
  tags: 'Tags',
  due: 'Due',
  done: 'Done',
  estimate: 'Estimate',
  tracked: 'Tracked',
  total: 'Total',
  empty: 'Nothing to show.',
  noProject: 'No project',
};
const task = (changes: Partial<MarketplaceReportTask>): MarketplaceReportTask => ({
  id: 'id',
  title: 'Task',
  project: '',
  tags: [],
  subTaskIds: [],
  isDone: false,
  timeEstimate: 0,
  timeSpentOnDay: {},
  ...changes,
});
const TASKS: readonly MarketplaceReportTask[] = [
  task({
    id: 'parent',
    title: 'Website',
    project: 'Studio',
    subTaskIds: ['child'],
    timeEstimate: H,
    // One hour of its own today; the rest comes from the subtask.
    timeSpentOnDay: { [TODAY]: 3 * H, [LAST_WEEK]: H },
  }),
  task({
    id: 'child',
    title: 'Header',
    project: 'Studio',
    parentId: 'parent',
    isDone: true,
    doneDay: YESTERDAY,
    timeEstimate: 2 * H,
    timeSpentOnDay: { [TODAY]: 2 * H },
  }),
  task({
    id: 'call',
    title: 'Call | client',
    tags: ['phone', 'urgent'],
    dueDay: YESTERDAY,
    timeSpentOnDay: { [YESTERDAY]: H / 2 },
  }),
  task({ id: 'later', title: 'Later', dueDay: '2027-02-01' }),
];
const options = (
  changes: Partial<MarketplaceReportOptions> = {},
): MarketplaceReportOptions => ({
  period: 'thisWeek',
  format: 'markdown',
  today: TODAY,
  firstDayOfWeek: 1,
  labels: LABELS,
  ...changes,
});

describe('Marketplace reports', () => {
  it('adds up time by project and day without counting subtasks twice', () => {
    const { text } = renderMarketplaceReport(
      parseMarketplaceReportDefinition(timesheet),
      TASKS,
      options(),
    );
    expect(text).toBe(
      [
        '# Timesheet',
        '',
        '2027-01-04 – 2027-01-10',
        '',
        '## By project',
        '',
        '| Project | Tracked |',
        '| --- | ---: |',
        '| Studio | 3h |',
        '| No project | 30m |',
        '| Total | 3h 30m |',
        '',
        '## By day',
        '',
        '| Date | Project | Task | Tracked |',
        '| --- | --- | --- | ---: |',
        '| 2027-01-05 |  | Call \\| client | 30m |',
        '| 2027-01-06 | Studio | Website | 1h |',
        '| 2027-01-06 | Studio | Website: Header | 2h |',
        '| Total |  |  | 3h 30m |',
      ].join('\n'),
    );
  });

  it('lists what was done, worked on and planned in a standup', () => {
    const definition = parseMarketplaceReportDefinition(dailyStandup);
    const { text } = renderMarketplaceReport(
      definition,
      TASKS,
      options({ period: definition.period }),
    );
    expect(text).toBe(
      [
        '# Daily standup',
        '',
        '2027-01-05 – 2027-01-06',
        '',
        '## Done',
        '',
        '- Website: Header (Studio)',
        '',
        '## Worked on',
        '',
        '- Website: Header (2h)',
        '- Website (1h)',
        '- Call | client (30m)',
        '',
        '## Planned for today',
        '',
        '- Call | client',
      ].join('\n'),
    );
  });

  it('says so when a section has nothing to show', () => {
    const { text } = renderMarketplaceReport(
      parseMarketplaceReportDefinition(weeklyReview),
      [],
      options({ period: 'lastWeek' }),
    );
    expect(text.split(LABELS.empty).length - 1).toBe(3);
  });

  it('exports CSV a spreadsheet cannot run as a formula', () => {
    const { text } = renderMarketplaceReport(
      parseMarketplaceReportDefinition(taskExport),
      [
        ...TASKS,
        task({ id: 'evil', title: '=HYPERLINK("https://example.com";"x")\nnext' }),
      ],
      options({ period: 'all', format: 'csv' }),
    );
    expect(text.split('\n')).toEqual([
      'Task;Project;Tags;Due;Done;Estimate;Tracked',
      'Website;Studio;;;;0:00;2:00',
      'Website: Header;Studio;;;2027-01-05;2:00;2:00',
      'Call | client;;phone, urgent;2027-01-05;;0:00;0:30',
      'Later;;;2027-02-01;;0:00;0:00',
      `"'=HYPERLINK(""https://example.com"";""x"") next";;;;;0:00;0:00`,
    ]);
  });

  it('keeps the full time of a parent when its subtasks are not part of the report', () => {
    const { text } = renderMarketplaceReport(
      parseMarketplaceReportDefinition(taskExport),
      [TASKS[0]],
      options({ period: 'today', format: 'csv' }),
    );
    expect(text.split('\n')[1]).toBe('Website;Studio;;;;1:00;3:00');
  });

  it('works out periods from the logical day and the first day of the week', () => {
    const range = (period: Parameters<typeof getReportRange>[0], day = 1): unknown =>
      getReportRange(period, TODAY, day, TASKS);
    expect(range('thisWeek', 0)).toEqual({ start: '2027-01-03', end: '2027-01-09' });
    expect(range('lastWeek')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(range('thisMonth')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
    expect(range('lastMonth')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(range('yesterday')).toEqual({ start: YESTERDAY, end: YESTERDAY });
    expect(range('all')).toBeNull();
    expect(getReportRange('lastWorkday', TODAY, 1, [TASKS[0]])).toEqual({
      start: LAST_WEEK,
      end: TODAY,
    });
    expect(getReportRange('lastWorkday', TODAY, 1, [])).toEqual({
      start: YESTERDAY,
      end: TODAY,
    });
  });

  it('rejects a definition outside the closed format', () => {
    const [section] = taskExport.sections;
    for (const invalid of [
      { ...taskExport, extra: 'https://example.invalid' },
      { ...taskExport, schemaVersion: 1 },
      { ...taskExport, period: 'nextWeek' },
      { ...taskExport, heading: ' padded' },
      { ...taskExport, sections: [] },
      { ...taskExport, sections: [section, section] },
      { ...taskExport, sections: [{ ...section, columns: ['title', 'notes'] }] },
      { ...taskExport, sections: [{ ...section, columns: ['tracked'] }] },
      { ...taskExport, sections: [{ ...section, columns: ['title', 'date'] }] },
      { ...taskExport, sections: [{ ...section, rows: 'project' }] },
      { ...taskExport, sections: [{ ...section, rows: 'day' }] },
    ]) {
      expect(() => parseMarketplaceReportDefinition(invalid)).toThrowError(
        'Invalid Marketplace report definition',
      );
    }
  });
});
