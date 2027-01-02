import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { TranslateModule } from '@ngx-translate/core';
import { DateService } from '../core/date/date.service';
import { TaskArchiveService } from '../features/archive/task-archive.service';
import { DEFAULT_PROJECT } from '../features/project/project.const';
import { selectAllProjects } from '../features/project/store/project.selectors';
import { selectAllTags } from '../features/tag/store/tag.reducer';
import { DEFAULT_TAG, TODAY_TAG } from '../features/tag/tag.const';
import { selectTaskFeatureState } from '../features/tasks/store/task.selectors';
import { DEFAULT_TASK, Task } from '../features/tasks/task.model';
import { WorkContextType } from '../features/work-context/work-context.model';
import {
  ALL_TASKS_REPORT_SCOPE,
  MarketplaceReportDataService,
} from './marketplace-report-data.service';

const H = 3_600_000;
const makeTask = (changes: Partial<Task>): Task => ({
  ...DEFAULT_TASK,
  id: 'task',
  title: 'Task',
  projectId: 'p1',
  ...changes,
});
const toState = (tasks: Task[]): { ids: string[]; entities: Record<string, Task> } => ({
  ids: tasks.map(({ id }) => id),
  entities: Object.fromEntries(tasks.map((item) => [item.id, item])),
});

describe('MarketplaceReportDataService', () => {
  let service: MarketplaceReportDataService;
  let loadArchive: jasmine.Spy;

  beforeEach(() => {
    loadArchive = jasmine
      .createSpy('load')
      .and.resolveTo(
        toState([makeTask({ id: 'old', title: 'Archived', projectId: 'p2' })]),
      );
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        MarketplaceReportDataService,
        provideMockStore({
          selectors: [
            {
              selector: selectTaskFeatureState,
              value: toState([
                makeTask({
                  id: 'parent',
                  tagIds: ['t1', TODAY_TAG.id],
                  subTaskIds: ['child'],
                  notes: 'private notes',
                }),
                makeTask({
                  id: 'child',
                  parentId: 'parent',
                  isDone: true,
                  // 02:00, which still belongs to the day before.
                  doneOn: new Date(2027, 0, 6, 2).getTime(),
                  dueWithTime: new Date(2027, 0, 6, 9).getTime(),
                }),
              ]),
            },
            {
              selector: selectAllProjects,
              value: [
                { ...DEFAULT_PROJECT, id: 'p1', title: 'Studio' },
                { ...DEFAULT_PROJECT, id: 'p2', title: 'Old work' },
              ],
            },
            {
              selector: selectAllTags,
              value: [TODAY_TAG, { ...DEFAULT_TAG, id: 't1', title: 'web' }],
            },
          ],
        }),
        { provide: TaskArchiveService, useValue: { load: loadArchive } },
        {
          provide: DateService,
          useValue: { getStartOfNextDayDiffMs: () => 4 * H },
        },
      ],
    });
    service = TestBed.inject(MarketplaceReportDataService);
  });

  it('passes on only report fields of the selected tasks, in logical days', async () => {
    const tasks = await service.getTasks({ taskIds: ['child', 'deleted'] });
    expect(tasks).toEqual([
      {
        id: 'child',
        title: 'Task',
        project: 'Studio',
        tags: ['web'],
        parentId: 'parent',
        subTaskIds: [],
        isDone: true,
        doneDay: '2027-01-05',
        dueDay: '2027-01-06',
        timeEstimate: 0,
        timeSpentOnDay: {},
      },
    ]);
    expect(loadArchive).not.toHaveBeenCalled();
  });

  it('includes archived tasks for a project and for all tasks', async () => {
    const ids = async (
      scope: Parameters<MarketplaceReportDataService['getTasks']>[0],
    ): Promise<string[]> => (await service.getTasks(scope)).map(({ id }) => id);

    expect(await ids({ contextId: 'p2', contextType: WorkContextType.PROJECT })).toEqual([
      'old',
    ]);
    expect(await ids(ALL_TASKS_REPORT_SCOPE)).toEqual(['parent', 'child', 'old']);
    expect(JSON.stringify(await service.getTasks(ALL_TASKS_REPORT_SCOPE))).not.toContain(
      'private notes',
    );
  });
});
