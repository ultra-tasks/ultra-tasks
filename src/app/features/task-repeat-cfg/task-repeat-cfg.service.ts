import { inject, Injectable, Injector } from '@angular/core';
import { select, Store } from '@ngrx/store';
import {
  addTaskRepeatCfgToTask,
  deleteTaskRepeatCfgs,
  updateTaskRepeatCfg,
  updateTaskRepeatCfgs,
} from './store/task-repeat-cfg.actions';
import { firstValueFrom, Observable } from 'rxjs';
import {
  TaskRepeatCfg,
  TaskRepeatCfgCopy,
  TaskRepeatCfgState,
} from './task-repeat-cfg.model';
import { nanoid } from 'nanoid';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { MatDialog } from '@angular/material/dialog';
import { T } from '../../t.const';
import { first, take } from 'rxjs/operators';
import { TaskService } from '../tasks/task.service';
import { Task } from '../tasks/task.model';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { SnackService } from '../../core/snack/snack.service';
import {
  removeCheckedChecklistItems,
  setAllChecklistItemsChecked,
} from '../markdown-checklist/checklist-operations';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { addSubTask } from '../tasks/store/task.actions';
import { WorkContextService } from '../work-context/work-context.service';
import { WorkContextType } from '../work-context/work-context.model';
import { isValidSplitTime } from '../../util/is-valid-split-time';
import { getRepeatDueWithTime } from './store/get-repeat-due-with-time.util';
import { remindOptionToMilliseconds } from '../tasks/util/remind-option-to-milliseconds';
import { getNewestPossibleDueDate } from './store/get-newest-possible-due-date.util';
import { getDbDateStr } from '../../util/get-db-date-str';
import { dateStrToUtcDate } from '../../util/date-str-to-utc-date';
import { INBOX_PROJECT } from '../project/project.const';
import { isRepeatDayCompletable } from './is-repeat-day-completable.util';
import { DateService } from '../../core/date/date.service';
import { TODAY_TAG } from '../tag/tag.const';
import {
  selectAllTaskRepeatCfgs,
  selectTaskRepeatCfgFeatureState,
  selectTaskRepeatCfgById,
  selectTaskRepeatCfgByIdAllowUndefined,
  selectAllUnprocessedTaskRepeatCfgs,
  selectTaskRepeatCfgsForExactDay,
} from './store/task-repeat-cfg.selectors';
import {
  getRepeatableSubTaskId,
  getRepeatableTaskId,
  getRepeatInstanceDay,
} from './get-repeatable-task-id.util';
import { getDeadlineAutoPlanFields } from '../tasks/util/get-deadline-auto-plan-fields';
import { getRepeatDeadlineDay } from './store/get-repeat-deadline-day.util';
import { getTaskPriority } from '../tasks/task-priority.const';
import { addTaskToSection } from '../section/store/section.actions';
import { selectSectionFeatureState } from '../section/store/section.selectors';

@Injectable({
  providedIn: 'root',
})
export class TaskRepeatCfgService {
  private _store$ = inject<Store<TaskRepeatCfgState>>(Store);
  private _matDialog = inject(MatDialog);
  private _taskService = inject(TaskService);
  private _workContextService = inject(WorkContextService);
  private _dateService = inject(DateService);
  private readonly _previousNotes = new WeakMap<
    Partial<TaskRepeatCfg>,
    { id: string; notes: string | undefined }
  >();
  private readonly _earlyInFlight = new Set<string>();

  taskRepeatCfgs$: Observable<TaskRepeatCfg[]> = this._store$.pipe(
    select(selectAllTaskRepeatCfgs),
  );

  getRepeatableTasksForExactDay$(dayDate: number): Observable<TaskRepeatCfg[]> {
    // ===> taskRepeatCfgs where calculated due date matches the specified day
    return this._store$.select(selectTaskRepeatCfgsForExactDay, { dayDate });
  }

  getAllUnprocessedRepeatableTasks$(dayDate: number): Observable<TaskRepeatCfg[]> {
    // ===> taskRepeatCfgs scheduled for today and not yet created already
    return this._store$
      .select(selectAllUnprocessedTaskRepeatCfgs, { dayDate })
      .pipe(first());
  }

  getTaskRepeatCfgById$(id: string): Observable<TaskRepeatCfg> {
    return this._store$.select(selectTaskRepeatCfgById, { id });
  }

  getTaskRepeatCfgByIdAllowUndefined$(id: string): Observable<TaskRepeatCfg | undefined> {
    return this._store$.select(selectTaskRepeatCfgByIdAllowUndefined, { id });
  }

  addTaskRepeatCfgToTask(
    taskId: string,
    projectId: string | null,
    taskRepeatCfg: Omit<TaskRepeatCfgCopy, 'id'>,
  ): string {
    // Note: First occurrence calculation and lastTaskCreationDay update
    // is handled by the updateTaskAfterMakingItRepeatable$ effect (#5594)
    const repeatCfgId = nanoid();
    this._store$.dispatch(
      addTaskRepeatCfgToTask({
        taskRepeatCfg: {
          ...taskRepeatCfg,
          projectId,
          id: repeatCfgId,
        },
        taskId,
        startTime: taskRepeatCfg.startTime,
        remindAt: taskRepeatCfg.remindAt,
      }),
    );
    return repeatCfgId;
  }

  deleteTaskRepeatCfg(id: string): void {
    this._store$.dispatch(
      TaskSharedActions.deleteTaskRepeatCfg({
        taskRepeatCfgId: id,
      }),
    );
  }

  deleteTaskRepeatCfgsNoTaskCleanup(ids: string[]): void {
    this._store$.dispatch(deleteTaskRepeatCfgs({ ids }));
  }

  updateTaskRepeatCfg(
    id: string,
    changes: Partial<TaskRepeatCfg>,
    isUpdateAllTaskInstances: boolean = false,
  ): void {
    if (isUpdateAllTaskInstances && 'notes' in changes) {
      const previous = this._store$.selectSignal(selectTaskRepeatCfgFeatureState)()
        .entities[id];
      if (previous) this._previousNotes.set(changes, { id, notes: previous.notes });
    }
    this._store$.dispatch(
      updateTaskRepeatCfg({
        taskRepeatCfg: { id, changes },
        isAskToUpdateAllTaskInstances: isUpdateAllTaskInstances,
      }),
    );
  }

  /** Confirmed notes update: preserve edits, progress, and the completed history. */
  updateNotesOfOpenCopies(cfgId: string, changes: Partial<TaskRepeatCfg>): void {
    const previous = this._previousNotes.get(changes);
    this._previousNotes.delete(changes);
    const current = this._store$.selectSignal(selectTaskRepeatCfgFeatureState)().entities[
      cfgId
    ];
    if (!previous || previous.id !== cfgId || !current || current.notes !== changes.notes)
      return;
    getNotesUpdatesForOpenCopies(
      previous,
      Object.values(this._store$.selectSignal(selectTaskEntities)()),
      changes.notes,
    ).forEach((action) => this._store$.dispatch(action));
  }

  updateTaskRepeatCfgs(ids: string[], changes: Partial<TaskRepeatCfg>): void {
    this._store$.dispatch(updateTaskRepeatCfgs({ ids, changes }));
  }

  /**
   * Skips the occurrence on `dateStr` (#11699). Written as a field update of
   * `deletedInstanceDates`, not the `deleteTaskRepeatCfgInstance` action: conflict
   * resolution cannot read that op's change, so a rule edit or cursor update
   * made on another device at the same time replaced the whole series and
   * dropped either the skip or the edit. Two devices skipping different dates
   * at the same time still write the same field: the later list wins.
   */
  async deleteTaskRepeatCfgInstance(repeatCfgId: string, dateStr: string): Promise<void> {
    // The series as it is now, not a copy the caller holds: the skip is written
    // as the whole date list, so a stale copy would drop dates skipped since.
    const taskRepeatCfg = await firstValueFrom(
      this.getTaskRepeatCfgByIdAllowUndefined$(repeatCfgId),
    );
    if (!taskRepeatCfg || taskRepeatCfg.deletedInstanceDates?.includes(dateStr)) {
      return;
    }
    this._store$.dispatch(this._getSkipDateAction(taskRepeatCfg, dateStr));
  }

  /**
   * Turns the occurrence on `dateStr` into a normal task (#11694): skips the
   * day in the series and adds the task the series would have created, without
   * a link to it. Unlike `createRepeatableTask` it leaves the creation cursor
   * (`lastTaskCreationDay`) alone, so the occurrences before `dateStr` are
   * still created.
   *
   * Copied from the series: what a new instance gets from the template (title,
   * notes, estimate, priority, project, tags), its time and reminder, and its
   * inherited subtasks. Deliberately not copied: the section of the previous
   * instance (the task is placed like any new task) and the back-dated
   * `created`, which the series needs for its duplicate check and day label.
   */
  async detachTaskRepeatCfgInstance(repeatCfgId: string, dateStr: string): Promise<void> {
    // The series as it is now, not a copy the caller holds: the skip is written
    // as the whole date list, so a stale copy would drop dates skipped since.
    const taskRepeatCfg = await firstValueFrom(
      this.getTaskRepeatCfgByIdAllowUndefined$(repeatCfgId),
    );
    if (!taskRepeatCfg) {
      return;
    }
    const task = this._getTaskFromRepeatCfg(taskRepeatCfg, dateStr, false);
    [
      // Skip first: an interrupted detach then loses the occurrence instead of
      // leaving the task next to the occurrence the series still creates.
      // A field update (see deleteTaskRepeatCfgInstance): a dropped skip would
      // put a series instance next to the new task.
      this._getSkipDateAction(taskRepeatCfg, dateStr),
      this._getAddTaskAction(taskRepeatCfg, task),
      ...this._getScheduleActions(taskRepeatCfg, task, dateStrToUtcDate(dateStr)),
      // Random subtask ids: the deterministic ones dedupe a second creation
      // run of a series instance, which a detached task never has.
      ...this._getSubTaskActions(taskRepeatCfg, task, () => undefined),
    ].forEach((action) => this._store$.dispatch(action));
  }

  /** The series' `deletedInstanceDates` with `dateStr` added, as a field update. */
  private _getSkipDateAction(
    taskRepeatCfg: TaskRepeatCfg,
    dateStr: string,
  ): ReturnType<typeof updateTaskRepeatCfg> {
    const skippedDates = taskRepeatCfg.deletedInstanceDates ?? [];
    return updateTaskRepeatCfg({
      taskRepeatCfg: {
        id: taskRepeatCfg.id,
        changes: { deletedInstanceDates: [...new Set([...skippedDates, dateStr])] },
      },
    });
  }

  async createRepeatableTask(
    taskRepeatCfg: TaskRepeatCfg,
    targetDayDate: number,
  ): Promise<void> {
    const actionsForRepeatCfg = await this._getActionsForTaskRepeatCfg(
      taskRepeatCfg,
      targetDayDate,
    );
    actionsForRepeatCfg.forEach((act) => {
      this._store$.dispatch(act);
    });
  }

  /**
   * Adds the copy of a past occurrence that was never created (#12243), e.g.
   * yesterday's daily copy when the app is first opened today, so a
   * notification Done can complete it. The copy is added open and built the
   * way the series builds it (deterministic ids, reminder, subtasks);
   * only the creation cursor is left alone. Another device that creates it
   * too then sends the same task ops, and the caller's Done stays a separate
   * field change that wins in both orders (an already-done or reduced copy
   * lost the Done to the other device's create). Accepted: device-dependent
   * fields (Today flag, active context, deadline auto-plan) can differ, and
   * then a create after the Done wins; that needs the devices on different days.
   *
   * Adds nothing if the series is gone or paused, the day was skipped, or a
   * copy for that day already exists (live or archived).
   *
   * @returns whether the copy was added
   */
  async addCopyOfPastOccurrence(repeatCfgId: string, dayStr: string): Promise<boolean> {
    const taskRepeatCfg = await firstValueFrom(
      this.getTaskRepeatCfgByIdAllowUndefined$(repeatCfgId),
    );
    if (
      !taskRepeatCfg ||
      taskRepeatCfg.isPaused ||
      taskRepeatCfg.deletedInstanceDates?.includes(dayStr)
    ) {
      return false;
    }
    const [liveInstances, archivedInstances] = await Promise.all([
      firstValueFrom(this._taskService.getTasksWithSubTasksByRepeatCfgId$(repeatCfgId)),
      this._taskService.getArchiveTasksForRepeatCfgId(repeatCfgId),
    ]);
    if (
      [...liveInstances, ...archivedInstances].some(
        (t) => getRepeatInstanceDay(t, repeatCfgId) === dayStr,
      )
    ) {
      return false;
    }

    const created = dateStrToUtcDate(dayStr);
    // Noon, like the series' own copies: `created` labels the repeat day.
    created.setHours(12, 0, 0, 0);
    const task: Task = {
      ...this._getTaskFromRepeatCfg(taskRepeatCfg, dayStr, true),
      created: created.getTime(),
    };
    // Built before the first dispatch, so the copy's ops go out back to back.
    const actions = [
      this._getAddTaskAction(taskRepeatCfg, task),
      // A past reminder is neither scheduled natively nor shown before the
      // caller's Done (mobile-notification.effects, reminder worker interval).
      ...this._getScheduleActions(taskRepeatCfg, task, created),
      ...this._getSubTaskActions(taskRepeatCfg, task, (i) =>
        getRepeatableSubTaskId(task.id, i),
      ),
    ];
    actions.forEach((action) => this._store$.dispatch(action));
    return true;
  }

  deleteTaskRepeatCfgWithDialog(id: string): void {
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: T.F.TASK_REPEAT.D_CONFIRM_REMOVE.MSG,
          okTxt: T.F.TASK_REPEAT.D_CONFIRM_REMOVE.OK,
          isDestructive: true,
        },
      })
      .afterClosed()
      .subscribe(async (isConfirm: boolean) => {
        if (isConfirm) {
          await this.deleteTaskRepeatCfg(id);
        }
      });
  }

  private async _getEarlyCompletionContext(
    repeatCfgId: string,
    dateStr: string,
  ): Promise<{
    cfg: TaskRepeatCfg;
    live: Task[];
    archive: Task[];
    today: string;
  } | null> {
    const getCfg = (): Promise<TaskRepeatCfg | undefined> =>
      firstValueFrom(this.getTaskRepeatCfgByIdAllowUndefined$(repeatCfgId));
    const firstCfg = await getCfg();
    if (!firstCfg) return null;
    const archive = await this._taskService.getArchiveTasksForRepeatCfgId(repeatCfgId);
    // Read live state and the config after the asynchronous archive read, not before.
    const [live, cfg] = await Promise.all([
      firstValueFrom(this._taskService.getTasksWithSubTasksByRepeatCfgId$(repeatCfgId)),
      getCfg(),
    ]);
    const today = this._dateService.todayStr();
    if (
      !cfg ||
      !!cfg.repeatFromCompletionDate !== !!firstCfg.repeatFromCompletionDate ||
      !isRepeatDayCompletable(
        cfg,
        dateStr,
        today,
        [...live, ...archive].some((task) => !task.isDone),
      )
    )
      return null;
    return { cfg, live, archive, today };
  }

  async canCompleteTaskRepeatCfgInstance(
    repeatCfgId: string,
    dateStr: string,
  ): Promise<boolean> {
    return !!(await this._getEarlyCompletionContext(repeatCfgId, dateStr));
  }

  /** Finish a projected occurrence before its day, preserving the scheduled identity. */
  async completeTaskRepeatCfgInstance(
    repeatCfgId: string,
    dateStr: string,
  ): Promise<boolean> {
    if (this._earlyInFlight.has(repeatCfgId)) return false;
    this._earlyInFlight.add(repeatCfgId);
    try {
      const context = await this._getEarlyCompletionContext(repeatCfgId, dateStr);
      if (!context) return false;
      const { cfg, live, archive, today } = context;
      const isAfterCompletion = !!cfg.repeatFromCompletionDate;
      const day = isAfterCompletion ? today : dateStr;
      const created = dateStrToUtcDate(day);
      created.setHours(12, 0, 0, 0);
      const mark = updateTaskRepeatCfg({
        taskRepeatCfg: {
          id: repeatCfgId,
          changes: isAfterCompletion
            ? { lastTaskCreation: created.getTime(), lastTaskCreationDay: day }
            : {
                deletedInstanceDates: [
                  ...new Set([...(cfg.deletedInstanceDates ?? []), day]),
                ],
              },
        },
      });
      const matchesDay = (task: Task): boolean =>
        !task.parentId && getRepeatInstanceDay(task, repeatCfgId) === day;
      const active = live.find(matchesDay);
      const archived = archive.find(matchesDay);
      if (archived && !archived.isDone) return false; // Never rewrite archive history.
      if (active || archived) {
        this._store$.dispatch(mark);
        if (active && !active.isDone) this._taskService.setDone(active.id);
        return true;
      }
      const template = this._getTaskFromRepeatCfg(cfg, day, true);
      const isAddToBottom = cfg.order > 0;
      const projectId = cfg.projectId || INBOX_PROJECT.id;
      const dueWithTime =
        isValidSplitTime(cfg.startTime) && cfg.remindAt
          ? getRepeatDueWithTime(
              cfg.startTime as string,
              created,
              this._dateService.getStartOfNextDayDiffMs(),
            )
          : undefined;
      const task: Task = {
        ...template,
        projectId,
        created: created.getTime(),
        ...(dueWithTime !== undefined ? { dueWithTime, dueDay: undefined } : {}),
      };
      // Construct all rows before dispatch; deterministic IDs deduplicate concurrent
      // creation. The skip/cursor must be persisted before the new occurrence.
      const subActions = (
        cfg.shouldInheritSubtasks ? (cfg.subTaskTemplates ?? []) : []
      ).map((sub, index) =>
        addSubTask({
          parentId: task.id,
          task: this._taskService.createNewTaskWithDefaults({
            title: sub.title,
            id: getRepeatableSubTaskId(task.id, index),
            additional: {
              notes: sub.notes ?? '',
              timeEstimate: sub.timeEstimate ?? 0,
              parentId: task.id,
              projectId,
              isDone: false,
            },
          }),
        }),
      );
      this._store$.dispatch(mark);
      this._store$.dispatch(
        TaskSharedActions.addTask({
          task,
          workContextType: WorkContextType.PROJECT,
          workContextId: projectId,
          isAddToBacklog: false,
          isAddToBottom,
          ...getDeadlineAutoPlanFields(
            this._dateService,
            task.deadlineDay,
            task.deadlineWithTime,
          ),
        }),
      );
      subActions.forEach((action) => this._store$.dispatch(action));
      this._taskService.setDone(task.id);
      return true;
    } finally {
      this._earlyInFlight.delete(repeatCfgId);
    }
  }

  // NOTE: this is public for testing purposes only
  async _getActionsForTaskRepeatCfg(
    taskRepeatCfg: TaskRepeatCfg,
    targetDayDate: number,
  ): // NOTE: updateTaskRepeatCfg missing as there is no way to declare it as action type
  Promise<
    (
      | ReturnType<typeof TaskSharedActions.addTask>
      | ReturnType<typeof updateTaskRepeatCfg>
      | ReturnType<typeof TaskSharedActions.scheduleTaskWithTime>
      | ReturnType<typeof addSubTask>
      | ReturnType<typeof addTaskToSection>
    )[]
  > {
    // A paused series creates nothing. The day-change selectors already skip
    // it, but completing a copy of a paused wait-for-completion config calls
    // this directly (updateStartDateOnComplete$).
    if (taskRepeatCfg.isPaused) {
      return [];
    }

    // NOTE: there might be multiple configs in case something went wrong
    // we want to move all of them to the archive
    const existingTaskInstances: Task[] = await this._taskService
      .getTasksWithSubTasksByRepeatCfgId$(taskRepeatCfg.id as string)
      .pipe(take(1))
      .toPromise();

    if (!taskRepeatCfg.id) {
      throw new Error('No taskRepeatCfg.id');
    }

    const targetCreated = getNewestPossibleDueDate(
      taskRepeatCfg,
      new Date(targetDayDate),
    );

    // No occurrence is due yet (e.g., completing a waitForCompletion task on the same day
    // it was created). This is expected behavior, not an error.
    if (targetCreated === null) {
      return [];
    } else if (!targetCreated) {
      throw new Error('Unable to getNewestPossibleDueDate()');
    }

    // IMPORTANT: compute the actual target day first and base all other checks on it.
    // Using Date.now() caused duplicates when generating overdue instances because "today"
    // differs from the repeat day we are about to create.
    const targetDateStr = getDbDateStr(targetCreated);

    // Check if a task already exists for this day, by its deterministic ID or,
    // for legacy IDs, its creation date. We use `created` (immutable, set to noon
    // on the repeat-schedule day) instead of `dueDay` because dueDay is mutable —
    // planTasksForToday changes it when users reschedule overdue tasks to today,
    // causing false-positive duplicate matches (#6192).
    const repeatCfgId = taskRepeatCfg.id;
    const isForTargetDay = (taskI: Task): boolean =>
      getRepeatInstanceDay(taskI, repeatCfgId) === targetDateStr;
    const skippedDates = taskRepeatCfg.deletedInstanceDates ?? [];
    const taskAlreadyExists =
      existingTaskInstances.some(isForTargetDay) ||
      (skippedDates.length > 0 &&
        !skippedDates.includes(targetDateStr) &&
        (await this._taskService.getArchiveTasksForRepeatCfgId(repeatCfgId)).some(
          isForTargetDay,
        ));

    if (taskAlreadyExists) {
      // Task already exists for this date. Still advance lastTaskCreationDay so
      // the transparent planner projection is suppressed. Without this update the
      // projection lingers when a concurrent addAllDueToday() call or a date-change
      // effect created the task first — the race leaves lastTaskCreationDay behind
      // the actual creation date. (#7923)
      return [
        updateTaskRepeatCfg({
          taskRepeatCfg: {
            id: taskRepeatCfg.id as string,
            changes: {
              lastTaskCreation: targetCreated.getTime(),
              lastTaskCreationDay: targetDateStr,
            },
          },
        }),
      ];
    }
    // Check if this date is in the deleted instances list
    // NOTE: needs to run after deriving targetDateStr so deletions for overdue instances work.
    if (taskRepeatCfg.deletedInstanceDates?.includes(targetDateStr)) {
      return [];
    }

    // If waitForCompletion is enabled, only create the next task after the previous one is completed
    if (taskRepeatCfg.waitForCompletion) {
      // Check both live and archived instances for uncompleted tasks
      const archivedInstances = await this._taskService.getArchiveTasksForRepeatCfgId(
        taskRepeatCfg.id,
      );
      const allInstances = [...existingTaskInstances, ...archivedInstances];
      const hasUncompletedInstances = allInstances.some((task) => !task.isDone);
      if (hasUncompletedInstances) {
        // Don't create the next task yet; wait for completion of the current instance
        // IMPORTANT: Do NOT update lastTaskCreationDay here - we haven't processed this occurrence
        return [];
      }
    }
    // If skipOverdue is enabled, silently skip instances that are in the past (before today).
    // We still dispatch updateTaskRepeatCfg to advance lastTaskCreationDay so that the same
    // overdue date is not re-evaluated on every subsequent app open (which would stall progress
    // permanently for non-daily or every-N-day schedules where today may not be a scheduled day).
    if (
      taskRepeatCfg.skipOverdue &&
      targetDateStr < getDbDateStr(new Date(targetDayDate))
    ) {
      return [
        updateTaskRepeatCfg({
          taskRepeatCfg: {
            id: taskRepeatCfg.id,
            changes: {
              lastTaskCreation: targetCreated.getTime(),
              lastTaskCreationDay: targetDateStr,
            },
          },
        }),
      ];
    }

    const task = this._getTaskFromRepeatCfg(taskRepeatCfg, targetDateStr, true);
    const taskWithTargetDates: Task = {
      ...task,
      // NOTE if moving this to top isCreateNew check above would not work as intended
      // we use created also for the repeat day label for past tasks
      created: targetCreated.getTime(),
    };

    const createNewActions: (
      | ReturnType<typeof TaskSharedActions.addTask>
      | ReturnType<typeof updateTaskRepeatCfg>
      | ReturnType<typeof TaskSharedActions.scheduleTaskWithTime>
      | ReturnType<typeof addSubTask>
      | ReturnType<typeof addTaskToSection>
    )[] = [
      this._getAddTaskAction(taskRepeatCfg, taskWithTargetDates),
      // A separate action, not part of addTask: older clients apply addTask
      // without placing the task in a section, but all of them handle this.
      ...(await this._getAddToSectionsOfPreviousInstance(
        taskRepeatCfg,
        taskWithTargetDates.id,
        existingTaskInstances,
      )),
      updateTaskRepeatCfg({
        taskRepeatCfg: {
          id: taskRepeatCfg.id,
          changes: {
            lastTaskCreation: targetCreated.getTime(),
            lastTaskCreationDay: getDbDateStr(targetCreated),
          },
        },
      }),
    ];

    createNewActions.push(
      ...this._getScheduleActions(taskRepeatCfg, taskWithTargetDates, targetCreated),
      // Deterministic ids, so a second creation run for the same day is a
      // no-op instead of a second set of subtasks (#9728).
      ...this._getSubTaskActions(taskRepeatCfg, taskWithTargetDates, (i) =>
        getRepeatableSubTaskId(taskWithTargetDates.id, i),
      ),
    );

    return createNewActions;
  }

  /**
   * A new repeat instance goes into each project section that holds the
   * previous instance, right before it (#10812). TODAY sections are left out:
   * the previous instance is no longer due today, so it has already left
   * TODAY (`repairTodayTagConsistency$`) when the new one is created.
   */
  private async _getAddToSectionsOfPreviousInstance(
    taskRepeatCfg: TaskRepeatCfg,
    taskId: string,
    existingTaskInstances: Task[],
  ): Promise<ReturnType<typeof addTaskToSection>[]> {
    const projectId = taskRepeatCfg.projectId;
    if (!projectId) return [];
    let previous: Task | undefined;
    for (const candidate of existingTaskInstances) {
      if (candidate.id === taskId || candidate.parentId) continue;
      if (!previous || candidate.created > previous.created) previous = candidate;
    }
    if (!previous) return [];
    const previousId = previous.id;

    const sectionState = await this._store$
      .select(selectSectionFeatureState)
      .pipe(take(1))
      .toPromise();
    const actions: ReturnType<typeof addTaskToSection>[] = [];
    for (const id of (sectionState?.ids ?? []) as string[]) {
      const section = sectionState?.entities[id];
      const index = section?.taskIds.indexOf(previousId) ?? -1;
      if (
        !section ||
        index === -1 ||
        section.contextType !== WorkContextType.PROJECT ||
        section.contextId !== projectId
      ) {
        continue;
      }
      actions.push(
        addTaskToSection({
          sectionId: section.id,
          taskId,
          afterTaskId: index > 0 ? section.taskIds[index - 1] : null,
          sourceSectionId: null,
        }),
      );
    }
    return actions;
  }

  private _getAddTaskAction(
    taskRepeatCfg: TaskRepeatCfg,
    task: Task,
  ): ReturnType<typeof TaskSharedActions.addTask> {
    return TaskSharedActions.addTask({
      task,
      // Use the repeat config's projectId when available to ensure the task
      // is associated with the correct project regardless of which project is
      // currently active on this device. Falls back to active context for
      // tag-based repeat configs without a project.
      workContextType: taskRepeatCfg.projectId
        ? WorkContextType.PROJECT
        : (this._workContextService.activeWorkContextType as WorkContextType),
      workContextId: taskRepeatCfg.projectId
        ? taskRepeatCfg.projectId
        : (this._workContextService.activeWorkContextId as string),
      isAddToBacklog: false,
      isAddToBottom: taskRepeatCfg.order > 0,
      ...getDeadlineAutoPlanFields(
        this._dateService,
        task.deadlineDay,
        task.deadlineWithTime,
      ),
    });
  }

  private _getScheduleActions(
    taskRepeatCfg: TaskRepeatCfg,
    task: Task,
    occurrenceDay: Date,
  ): ReturnType<typeof TaskSharedActions.scheduleTaskWithTime>[] {
    if (!isValidSplitTime(taskRepeatCfg.startTime) || !taskRepeatCfg.remindAt) {
      return [];
    }
    // NOTE: schedule tasks against the computed repeat day to avoid mismatched due dates.
    const dateTime = getRepeatDueWithTime(
      taskRepeatCfg.startTime as string,
      occurrenceDay,
      this._dateService.getStartOfNextDayDiffMs(),
    );
    return [
      TaskSharedActions.scheduleTaskWithTime({
        task,
        dueWithTime: dateTime,
        remindAt: remindOptionToMilliseconds(dateTime, taskRepeatCfg.remindAt),
        isMoveToBacklog: false,
        // Only keep in today list if scheduled for today (#5594)
        isSkipAutoRemoveFromToday: this._dateService.isToday(dateTime),
      }),
    ];
  }

  private _getSubTaskActions(
    taskRepeatCfg: TaskRepeatCfg,
    parent: Task,
    getId: (index: number) => string | undefined,
  ): ReturnType<typeof addSubTask>[] {
    if (!taskRepeatCfg.shouldInheritSubtasks || !taskRepeatCfg.subTaskTemplates) {
      return [];
    }
    return taskRepeatCfg.subTaskTemplates.map((subTask, i) =>
      addSubTask({
        task: this._taskService.createNewTaskWithDefaults({
          title: subTask.title,
          id: getId(i),
          additional: {
            notes: subTask.notes ?? '',
            timeEstimate: subTask.timeEstimate ?? 0,
            parentId: parent.id,
            projectId: taskRepeatCfg.projectId || undefined,
            isDone: false, // Always start fresh
          },
        }),
        parentId: parent.id,
      }),
    );
  }

  private _getTaskFromRepeatCfg(
    taskRepeatCfg: TaskRepeatCfg,
    dueDay: string,
    isLinkedToSeries: boolean,
  ): Task {
    return this._taskService.createNewTaskWithDefaults({
      title: taskRepeatCfg.title,
      // The series recognises its instances by `repeatCfgId` and the
      // deterministic id; a detached task (#11694) gets neither, so rule
      // edits, wait-for-completion and the duplicate cleanup leave it alone.
      id: isLinkedToSeries ? getRepeatableTaskId(taskRepeatCfg.id, dueDay) : undefined,
      additional: {
        ...(isLinkedToSeries ? { repeatCfgId: taskRepeatCfg.id } : {}),
        timeEstimate: taskRepeatCfg.defaultEstimate || 0,
        priority: getTaskPriority(taskRepeatCfg.priority),
        projectId: taskRepeatCfg.projectId || undefined,
        notes: taskRepeatCfg.notes || '',
        dueDay,
        deadlineDay: getRepeatDeadlineDay(taskRepeatCfg, dueDay),
        tagIds: taskRepeatCfg.tagIds.filter((tagId) => tagId !== TODAY_TAG.id),
      },
    });
  }
}

type Notes = string | null | undefined;

// What the checklist button adds, before anything is typed.
const EMPTY_CHECKLIST_ITEM_RE = /^\s*- \[[ xX]?\]\s*$/;

/** Notes as a series keeps them: a new copy starts with nothing ticked. */
export const toSeriesNotes = (notes: Notes): string =>
  setAllChecklistItemsChecked(notes ?? '', false)
    .split('\n')
    .filter((line) => !EMPTY_CHECKLIST_ITEM_RE.test(line))
    .join('\n')
    .trim();

/**
 * Brings the open copies of a series along when its notes change. A copy whose
 * notes were edited or ticked keeps them, and so do completed copies.
 */
export const getNotesUpdatesForOpenCopies = (
  cfg: Pick<TaskRepeatCfg, 'id' | 'notes'>,
  tasks: readonly (Task | undefined)[],
  newNotes: Notes,
): ReturnType<typeof TaskSharedActions.updateTask>[] => {
  const before = (cfg.notes ?? '').trim();
  const notes = newNotes ?? '';
  return tasks
    .filter(
      (task): task is Task =>
        !!task &&
        task.repeatCfgId === cfg.id &&
        !task.parentId &&
        !task.isDone &&
        (task.notes ?? '').trim() === before &&
        (task.notes ?? '') !== notes,
    )
    .map((task) =>
      TaskSharedActions.updateTask({ task: { id: task.id, changes: { notes } } }),
    );
};

/** Explicit user edits only; checklist progress and replay must never update a series. */
@Injectable({ providedIn: 'root' })
export class RepeatSeriesNotesOfferService {
  private readonly _injector = inject(Injector);

  offerNotesChange(task: Task, newNotes: string): void {
    if (!task.repeatCfgId || task.parentId || task.isDone) return;
    const store = this._injector.get(Store);
    const getCfg = (): ReturnType<
      typeof selectTaskRepeatCfgFeatureState
    >['entities'][string] =>
      store.selectSignal(selectTaskRepeatCfgFeatureState)().entities[task.repeatCfgId!];
    const cfg = getCfg();
    if (!cfg) return;
    const original = toSeriesNotes(cfg.notes);
    const next = toSeriesNotes(newNotes);
    if (
      toSeriesNotes(task.notes) !== original ||
      next === original ||
      next === toSeriesNotes(removeCheckedChecklistItems(task.notes ?? ''))
    )
      return;

    const cfgId = cfg.id;
    this._injector.get(SnackService).open({
      msg: T.F.TASK_REPEAT.SNACK_NOTES_THIS_OCCURRENCE,
      actionStr: T.F.TASK_REPEAT.USE_NOTES_FROM_NOW_ON,
      config: { duration: 10000 },
      actionFn: () => {
        const currentCfg = getCfg();
        const currentTask = store.selectSignal(selectTaskEntities)()[task.id];
        // Don't write through a stale offer after sync, detachment, or deletion.
        if (
          !currentCfg ||
          currentCfg.id !== cfgId ||
          toSeriesNotes(currentCfg.notes) !== original ||
          !currentTask ||
          currentTask.repeatCfgId !== cfgId
        )
          return;
        const notes = toSeriesNotes(currentTask.notes);
        if (notes === original) return;
        store.dispatch(
          updateTaskRepeatCfg({ taskRepeatCfg: { id: cfgId, changes: { notes } } }),
        );
      },
    });
  }
}
