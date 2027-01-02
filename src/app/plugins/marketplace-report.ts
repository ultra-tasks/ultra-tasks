import { getTimeWithoutSubtasks } from '../features/worklog/util/get-time-without-subtasks';
import { escapeCsvField } from '../features/worklog/worklog-export/worklog-export.util';
import { msToClockString } from '../ui/duration/ms-to-clock-string.pipe';
import { msToString } from '../ui/duration/ms-to-string.pipe';
import { getDbDateStr } from '../util/get-db-date-str';
import { getWeekStartDate } from '../util/get-week-start-date';
import { dateStrToUtcDate } from '../util/date-str-to-utc-date';

const TEXT_LIMIT = 120;
const MAX_SECTIONS = 6;
/** How far back "since the last working day" looks before it settles for yesterday. */
const MAX_LOOK_BACK_DAYS = 14;

export const REPORT_PERIODS = [
  'today',
  'yesterday',
  'lastWorkday',
  'thisWeek',
  'lastWeek',
  'thisMonth',
  'lastMonth',
  'all',
] as const;
const FORMATS = ['markdown', 'csv'] as const;
const TASK_FILTERS = ['all', 'worked', 'done', 'planned', 'open'] as const;
const ROWS = ['task', 'day', 'project'] as const;
const LAYOUTS = ['table', 'list'] as const;
const COLUMNS = [
  'date',
  'title',
  'project',
  'tags',
  'due',
  'done',
  'estimate',
  'tracked',
] as const;
const PROJECT_COLUMNS: readonly ReportColumn[] = ['project', 'estimate', 'tracked'];

export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export type ReportFormat = (typeof FORMATS)[number];
export type ReportColumn = (typeof COLUMNS)[number];

export interface MarketplaceReportSection {
  readonly title: string;
  /** `worked` and `done` follow the period; `planned` (due by today) and `open` do not. */
  readonly tasks: (typeof TASK_FILTERS)[number];
  readonly rows: (typeof ROWS)[number];
  readonly columns: readonly ReportColumn[];
  readonly layout: (typeof LAYOUTS)[number];
  readonly totals: boolean;
}

export interface MarketplaceReportDefinition {
  readonly schemaVersion: 2;
  readonly heading: string;
  /** What the report opens with; the user can pick another period or format. */
  readonly period: ReportPeriod;
  readonly format: ReportFormat;
  readonly sections: readonly MarketplaceReportSection[];
}

/** The only task data a report can use. Days are logical `YYYY-MM-DD` strings. */
export interface MarketplaceReportTask {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  readonly tags: readonly string[];
  readonly parentId?: string;
  readonly subTaskIds: string[];
  readonly isDone: boolean;
  readonly doneDay?: string;
  readonly dueDay?: string;
  readonly timeEstimate: number;
  readonly timeSpentOnDay: Readonly<Record<string, number>>;
}

export type MarketplaceReportLabels = Readonly<
  Record<ReportColumn | 'total' | 'empty' | 'noProject', string>
>;

export interface MarketplaceReportOptions {
  readonly period: ReportPeriod;
  readonly format: ReportFormat;
  /** Logical today, `YYYY-MM-DD`. */
  readonly today: string;
  readonly firstDayOfWeek: number;
  readonly labels: MarketplaceReportLabels;
}

interface DayRange {
  readonly start: string;
  readonly end: string;
}

interface Row {
  date: string;
  title: string;
  project: string;
  tags: string;
  due: string;
  done: string;
  estimate: number;
  tracked: number;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const hasExactKeys = (data: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(data).length === keys.length && keys.every((key) => key in data);
const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  options.includes(value as T);
const isText = (value: unknown): value is string =>
  typeof value === 'string' &&
  !!value &&
  value === value.trim() &&
  value.length <= TEXT_LIMIT;

const parseSection = (value: unknown): MarketplaceReportSection | null => {
  const data = asRecord(value);
  if (
    !data ||
    !hasExactKeys(data, ['title', 'tasks', 'rows', 'columns', 'layout', 'totals'])
  ) {
    return null;
  }
  const { title, tasks, rows, columns, layout, totals } = data;
  if (
    !isText(title) ||
    !isOneOf(tasks, TASK_FILTERS) ||
    !isOneOf(rows, ROWS) ||
    !isOneOf(layout, LAYOUTS) ||
    typeof totals !== 'boolean' ||
    !Array.isArray(columns) ||
    !columns.every((column): column is ReportColumn => isOneOf(column, COLUMNS)) ||
    new Set(columns).size !== columns.length ||
    // Each row has to say what it is about.
    !columns.includes(rows === 'project' ? 'project' : 'title') ||
    (rows === 'project' &&
      !columns.every((column) => PROJECT_COLUMNS.includes(column))) ||
    (rows !== 'day' && columns.includes('date')) ||
    // Only tracked time belongs to a day.
    (rows === 'day' && tasks !== 'worked')
  ) {
    return null;
  }
  return Object.freeze({
    title,
    tasks,
    rows,
    columns: Object.freeze([...columns]),
    layout,
    totals,
  });
};

/** Keep in step with `validateSummary` in tools/marketplace-release.js. */
export const parseMarketplaceReportDefinition = (
  value: unknown,
): MarketplaceReportDefinition => {
  const data = asRecord(value);
  const rawSections = data?.['sections'];
  const sections = Array.isArray(rawSections) ? rawSections.map(parseSection) : [];
  if (
    !data ||
    !hasExactKeys(data, ['schemaVersion', 'heading', 'period', 'format', 'sections']) ||
    data['schemaVersion'] !== 2 ||
    !isText(data['heading']) ||
    !isOneOf(data['period'], REPORT_PERIODS) ||
    !isOneOf(data['format'], FORMATS) ||
    !sections.length ||
    sections.length > MAX_SECTIONS ||
    !sections.every((section): section is MarketplaceReportSection => !!section) ||
    (data['format'] === 'csv' && sections.length > 1)
  ) {
    throw new Error('Invalid Marketplace report definition');
  }
  return Object.freeze({
    schemaVersion: 2,
    heading: data['heading'],
    period: data['period'],
    format: data['format'],
    sections: Object.freeze(sections),
  });
};

/** A CSV file holds one table, so a report with several sections is Markdown only. */
export const canExportReportAsCsv = (definition: MarketplaceReportDefinition): boolean =>
  definition.sections.length === 1;

const shiftDay = (day: string, days: number): string => {
  const date = dateStrToUtcDate(day);
  date.setDate(date.getDate() + days);
  return getDbDateStr(date);
};

const getLastWorkday = (
  tasks: readonly MarketplaceReportTask[],
  today: string,
): string => {
  const earliest = shiftDay(today, -MAX_LOOK_BACK_DAYS);
  let last = '';
  for (const task of tasks) {
    const days = Object.keys(task.timeSpentOnDay).filter(
      (day) => task.timeSpentOnDay[day] > 0,
    );
    if (task.doneDay) days.push(task.doneDay);
    for (const day of days) {
      if (day < today && day >= earliest && day > last) last = day;
    }
  }
  return last || shiftDay(today, -1);
};

/** Both days are included. `null` means no limit. */
export const getReportRange = (
  period: ReportPeriod,
  today: string,
  firstDayOfWeek: number,
  tasks: readonly MarketplaceReportTask[],
): DayRange | null => {
  const now = dateStrToUtcDate(today);
  switch (period) {
    case 'all':
      return null;
    case 'today':
      return { start: today, end: today };
    case 'yesterday':
      return { start: shiftDay(today, -1), end: shiftDay(today, -1) };
    case 'lastWorkday':
      return { start: getLastWorkday(tasks, today), end: today };
    case 'thisWeek':
    case 'lastWeek': {
      const thisStart = getDbDateStr(getWeekStartDate(now, firstDayOfWeek));
      const start = period === 'thisWeek' ? thisStart : shiftDay(thisStart, -7);
      return { start, end: shiftDay(start, 6) };
    }
    case 'thisMonth':
    case 'lastMonth': {
      const offset = period === 'thisMonth' ? 0 : -1;
      const year = now.getFullYear();
      const month = now.getMonth() + offset;
      return {
        start: getDbDateStr(new Date(year, month, 1)),
        end: getDbDateStr(new Date(year, month + 1, 0)),
      };
    }
  }
};

const isInRange = (day: string | undefined, range: DayRange | null): boolean =>
  !!day && (!range || (day >= range.start && day <= range.end));

const byText = (a: string, b: string): number => a.localeCompare(b);

const createRows = (
  section: MarketplaceReportSection,
  tasks: readonly MarketplaceReportTask[],
  range: DayRange | null,
  today: string,
): Row[] => {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const rows: Row[] = [];
  for (const task of tasks) {
    // A parent's time includes its subtasks. Each listed task shows only its own
    // share, so rows always add up to the total.
    const ownTime = getTimeWithoutSubtasks(task, (id) => byId.get(id));
    const days = Object.keys(ownTime).filter(
      (day) => ownTime[day] > 0 && isInRange(day, range),
    );
    const isDoneInRange = task.isDone && (!range || isInRange(task.doneDay, range));
    const isIncluded =
      section.tasks === 'worked'
        ? days.length > 0
        : section.tasks === 'done'
          ? isDoneInRange
          : section.tasks === 'planned'
            ? !task.isDone && !!task.dueDay && task.dueDay <= today
            : section.tasks === 'open'
              ? !task.isDone
              : !range || days.length > 0 || isDoneInRange;
    if (!isIncluded) continue;

    const parent = task.parentId ? byId.get(task.parentId) : undefined;
    const row: Row = {
      date: '',
      title: parent ? parent.title + ': ' + task.title : task.title,
      project: task.project,
      tags: task.tags.join(', '),
      due: task.dueDay ?? '',
      done: task.isDone ? (task.doneDay ?? '') : '',
      // A parent's estimate is the sum of its subtasks.
      estimate: task.subTaskIds.some((id) => byId.has(id)) ? 0 : task.timeEstimate,
      tracked: days.reduce((sum, day) => sum + ownTime[day], 0),
    };
    if (section.rows === 'day') {
      rows.push(...days.map((date) => ({ ...row, date, tracked: ownTime[date] })));
    } else {
      rows.push(row);
    }
  }

  if (section.rows === 'project') {
    const projects = new Map<string, Row>();
    for (const row of rows) {
      const project = projects.get(row.project);
      if (project) {
        project.estimate += row.estimate;
        project.tracked += row.tracked;
      } else {
        projects.set(row.project, { ...row });
      }
    }
    return [...projects.values()].sort(
      (a, b) => b.tracked - a.tracked || byText(a.project, b.project),
    );
  }
  if (section.rows === 'day') {
    return rows.sort(
      (a, b) =>
        byText(a.date, b.date) ||
        byText(a.project, b.project) ||
        byText(a.title, b.title),
    );
  }
  switch (section.tasks) {
    case 'worked':
      return rows.sort((a, b) => b.tracked - a.tracked || byText(a.title, b.title));
    case 'done':
      return rows.sort((a, b) => byText(a.done, b.done) || byText(a.title, b.title));
    case 'planned':
    case 'open':
      // Tasks without a date go last.
      return rows.sort(
        (a, b) => byText(a.due || '9', b.due || '9') || byText(a.title, b.title),
      );
    default:
      return rows;
  }
};

const singleLine = (value: string): string =>
  value.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();
const escapeCell = (value: string): string =>
  value.replaceAll('\\', '\\\\').replaceAll('|', '\\|');

const isTimeColumn = (column: ReportColumn): column is 'estimate' | 'tracked' =>
  column === 'estimate' || column === 'tracked';

const sumRows = (rows: readonly Row[], column: 'estimate' | 'tracked'): number =>
  rows.reduce((sum, row) => sum + row[column], 0);

const renderCsv = (
  section: MarketplaceReportSection,
  rows: readonly Row[],
  labels: MarketplaceReportLabels,
): string =>
  [
    section.columns.map((column) => escapeCsvField(labels[column])),
    ...rows.map((row) =>
      section.columns.map((column) =>
        escapeCsvField(
          isTimeColumn(column)
            ? msToClockString(row[column], false, true)
            : singleLine(row[column]),
        ),
      ),
    ),
  ]
    // The separator History's export uses.
    .map((cells) => cells.join(';'))
    .join('\n');

/** One section, formatted for display. `rows` of a list hold a single cell. */
export interface MarketplaceReportTable {
  readonly title: string | null;
  readonly layout: MarketplaceReportSection['layout'];
  readonly columns: readonly {
    readonly label: string;
    readonly isTime: boolean;
    readonly isDate: boolean;
  }[];
  readonly rows: readonly (readonly string[])[];
  readonly totals: readonly string[] | null;
}

export interface MarketplaceReportResult {
  readonly heading: string;
  readonly days: string | null;
  readonly tables: readonly MarketplaceReportTable[];
  /** The report in the chosen format, to copy or save. */
  readonly text: string;
}

const createTable = (
  section: MarketplaceReportSection,
  title: string | null,
  rows: readonly Row[],
  labels: MarketplaceReportLabels,
): MarketplaceReportTable => {
  const cell = (row: Row, column: ReportColumn): string => {
    if (isTimeColumn(column)) return msToString(row[column]);
    const text = singleLine(row[column]);
    return !text && column === 'project' && section.rows === 'project'
      ? labels.noProject
      : text;
  };
  const columns = section.columns.map((column) => ({
    label: labels[column],
    isTime: isTimeColumn(column),
    isDate: column === 'date' || column === 'due' || column === 'done',
  }));
  const hasTotals = section.totals && rows.length > 0 && columns.some((c) => c.isTime);
  const total = (column: 'estimate' | 'tracked'): string =>
    msToString(sumRows(rows, column));

  if (section.layout === 'list') {
    const main: ReportColumn = section.rows === 'project' ? 'project' : 'title';
    const details = section.columns.filter((column) => column !== main);
    return {
      title,
      layout: 'list',
      columns,
      rows: rows.map((row) => {
        const extra = details
          .map((column) => cell(row, column))
          .filter((text) => text && text !== '-');
        return [cell(row, main) + (extra.length ? ' (' + extra.join(', ') + ')' : '')];
      }),
      totals: hasTotals
        ? [
            labels.total +
              ': ' +
              section.columns.filter(isTimeColumn).map(total).join(', '),
          ]
        : null,
    };
  }
  return {
    title,
    layout: 'table',
    columns,
    rows: rows.map((row) => section.columns.map((column) => cell(row, column))),
    totals: hasTotals
      ? section.columns.map((column, index) =>
          isTimeColumn(column) ? total(column) : index === 0 ? labels.total : '',
        )
      : null,
  };
};

const toMarkdown = (
  { layout, columns, rows, totals }: MarketplaceReportTable,
  empty: string,
): string[] => {
  if (!rows.length) return [empty];
  if (layout === 'list') {
    return [...rows.map(([text]) => '- ' + text), ...(totals ? ['', totals[0]] : [])];
  }
  const toLine = (cells: readonly string[]): string =>
    '| ' + cells.map(escapeCell).join(' | ') + ' |';
  return [
    toLine(columns.map(({ label }) => label)),
    toLine(columns.map(({ isTime }) => (isTime ? '---:' : '---'))),
    ...rows.map(toLine),
    ...(totals ? [toLine(totals)] : []),
  ];
};

/** Returns plain strings only; the host shows them through text binding. */
export const renderMarketplaceReport = (
  definition: MarketplaceReportDefinition,
  tasks: readonly MarketplaceReportTask[],
  { period, format, today, firstDayOfWeek, labels }: MarketplaceReportOptions,
): MarketplaceReportResult => {
  const range = getReportRange(period, today, firstDayOfWeek, tasks);
  const sections = definition.sections.map((section) => ({
    section,
    rows: createRows(section, tasks, range, today),
  }));
  const { heading } = definition;
  const days =
    range && (range.start === range.end ? range.start : range.start + ' – ' + range.end);
  const tables = sections.map(({ section, rows }) =>
    createTable(section, sections.length > 1 ? section.title : null, rows, labels),
  );
  const text =
    format === 'csv' && canExportReportAsCsv(definition)
      ? renderCsv(sections[0].section, sections[0].rows, labels)
      : [
          '# ' + heading,
          ...(days ? ['', days] : []),
          ...tables.flatMap((table) => [
            ...(table.title ? ['', '## ' + table.title] : []),
            '',
            ...toMarkdown(table, labels.empty),
          ]),
        ].join('\n');
  return { heading, days, tables, text };
};
