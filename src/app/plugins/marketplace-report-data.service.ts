import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DateService } from '../core/date/date.service';
import { TaskArchiveService } from '../features/archive/task-archive.service';
import { selectAllProjects } from '../features/project/store/project.selectors';
import { selectAllTags } from '../features/tag/store/tag.reducer';
import { TODAY_TAG } from '../features/tag/tag.const';
import { selectTaskFeatureState } from '../features/tasks/store/task.selectors';
import { Task } from '../features/tasks/task.model';
import { resolveDisplayTagIds } from '../features/tasks/util/resolve-display-tag-ids.util';
import { WorkContextType } from '../features/work-context/work-context.model';
import { getCompleteStateForWorkContext } from '../features/worklog/util/get-complete-state-for-work-context.util';
import { getDbDateStrWithOffset } from '../util/get-db-date-str';
import { getProjectDisplayTitle } from '../util/get-project-display-title.util';
import { MarketplaceReportTask } from './marketplace-report';

/** What the user runs a report on. */
export type MarketplaceReportScope =
  | { readonly taskIds: readonly string[] }
  | { readonly contextId: string; readonly contextType: WorkContextType };

/** Today holds every task in History too, so it stands for all tasks here. */
export const ALL_TASKS_REPORT_SCOPE: MarketplaceReportScope = {
  contextId: TODAY_TAG.id,
  contextType: WorkContextType.TAG,
};

/** Reads the tasks of a scope and passes on only the fields a report may use. */
@Injectable({ providedIn: 'root' })
export class MarketplaceReportDataService {
  private readonly _store = inject(Store);
  private readonly _archive = inject(TaskArchiveService);
  private readonly _dateService = inject(DateService);
  private readonly _translate = inject(TranslateService);

  async getTasks(scope: MarketplaceReportScope): Promise<MarketplaceReportTask[]> {
    const [taskState, projects, tags] = await Promise.all([
      firstValueFrom(this._store.select(selectTaskFeatureState)),
      firstValueFrom(this._store.select(selectAllProjects)),
      firstValueFrom(this._store.select(selectAllTags)),
    ]);
    let tasks: (Task | undefined)[];
    if ('taskIds' in scope) {
      tasks = scope.taskIds.map((id) => taskState.entities[id]);
    } else {
      const { completeStateForWorkContext: state } = getCompleteStateForWorkContext(
        { id: scope.contextId, type: scope.contextType },
        taskState,
        await this._archive.load(),
      );
      // A task can be in both lists for a moment while it is being archived.
      tasks = [...new Set(state.ids as string[])].map((id) => state.entities[id]);
    }

    const present = tasks.filter((task): task is Task => !!task);
    const byId = new Map(present.map((task) => [task.id, task]));
    const projectTitles = new Map(
      projects.map((project) => [
        project.id,
        getProjectDisplayTitle(project, this._translate),
      ]),
    );
    const tagTitles = new Map(tags.map(({ id, title }) => [id, title]));
    const offset = this._dateService.getStartOfNextDayDiffMs();
    const toDay = (timestamp: number): string =>
      getDbDateStrWithOffset(timestamp, offset);

    return present.map((task) => {
      const parent = task.parentId
        ? (byId.get(task.parentId) ?? taskState.entities[task.parentId])
        : undefined;
      return {
        id: task.id,
        title: task.title,
        project: projectTitles.get((parent ?? task).projectId) ?? '',
        tags: resolveDisplayTagIds(task, parent)
          .filter((id) => id !== TODAY_TAG.id)
          .map((id) => tagTitles.get(id) ?? '')
          .filter(Boolean),
        ...(task.parentId ? { parentId: task.parentId } : {}),
        subTaskIds: task.subTaskIds ?? [],
        isDone: task.isDone,
        ...(task.doneOn ? { doneDay: toDay(task.doneOn) } : {}),
        ...(task.dueWithTime
          ? { dueDay: toDay(task.dueWithTime) }
          : task.dueDay
            ? { dueDay: task.dueDay }
            : {}),
        timeEstimate: task.timeEstimate ?? 0,
        timeSpentOnDay: task.timeSpentOnDay ?? {},
      };
    });
  }
}
