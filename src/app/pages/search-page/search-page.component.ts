import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { T } from '../../t.const';
import { isTouchActive } from '../../util/input-intent';
import { ReactiveFormsModule, UntypedFormControl } from '@angular/forms';
import { BehaviorSubject, combineLatest, from, Observable, of } from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';
import { TaskService } from '../../features/tasks/task.service';
import { DEFAULT_TAG, TODAY_TAG } from '../../features/tag/tag.const';
import { NoteService } from '../../features/note/note.service';
import { Note } from '../../features/note/note.model';
import { Router } from '@angular/router';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { Project } from '../../features/project/project.model';
import { Tag } from '../../features/tag/tag.model';
import { ProjectService } from '../../features/project/project.service';
import { TagService } from '../../features/tag/tag.service';
import { DEFAULT_TASK, Task } from '../../features/tasks/task.model';
import { Store } from '@ngrx/store';
import { INBOX_PROJECT } from '../../features/project/project.const';
import { selectTodayStr } from '../../root-store/app-state/app-state.selectors';
import { selectActiveTaskRepeatCfgs } from '../../features/task-repeat-cfg/store/task-repeat-cfg.selectors';
import { selectRepeatCfgIdsWithUndoneInstance } from '../../features/tasks/store/task.selectors';
import { getRepeatCfgRows } from '../../features/task-repeat-cfg/get-repeat-cfg-rows.util';
import { DialogEditTaskRepeatCfgComponent } from '../../features/task-repeat-cfg/dialog-edit-task-repeat-cfg/dialog-edit-task-repeat-cfg.component';
import { getTaskRepeatInfoText } from '../../features/tasks/task-detail-panel/get-task-repeat-info-text.util';
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
import { isImeKeyEvent } from '../../util/is-ime-key-event';
import { dateStrToUtcDate } from '../../util/date-str-to-utc-date';
import { fastArrayCompare } from '../../util/fast-array-compare';
import { resolveDisplayTagIds } from '../../features/tasks/util/resolve-display-tag-ids.util';
import { SearchItem } from './search-page.model';
import {
  buildSearchCommands,
  filterSearchCommands,
  SearchCommand,
} from './search-commands';
import { NavigateToTaskService } from '../../core-ui/navigate-to-task/navigate-to-task.service';
import { AsyncPipe } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { MatIconButton } from '@angular/material/button';
import { MatInput } from '@angular/material/input';
import { IssueIconPipe } from '../../features/issue/issue-icon/issue-icon.pipe';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TagComponent } from '../../features/tag/tag/tag.component';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatDialog } from '@angular/material/dialog';
import { DialogViewArchivedTaskComponent } from '../../features/tasks/dialog-view-archived-task/dialog-view-archived-task.component';
import { Log } from '../../core/log';
import { MenuTreeService } from '../../features/menu-tree/menu-tree.service';
import { MatCheckbox } from '@angular/material/checkbox';
import { RecentlyDeletedService } from '../../features/tasks/recently-deleted/recently-deleted.service';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { FocusModeService } from '../../features/focus-mode/focus-mode.service';
import { TaskUndoService } from '../../features/tasks/task-undo.service';
import { AccountSyncActionsService } from '../../features/native-sync/account-sync-actions.service';
import { AccountSyncStatusService } from '../../features/native-sync/account-sync-status.service';
import {
  displayShortcut,
  taskHistoryLabel,
} from '../../core-ui/shortcut/shortcut-display.util';
import {
  getRestoreTaskPayload,
  RecentlyDeletedEntry,
} from '../../features/tasks/recently-deleted/recently-deleted.util';

/** One heading and the commands under it ("Go to" or "Actions"). */
export interface SearchCommandGroup {
  id: 'go-to' | 'actions';
  titleKey: string;
  commands: SearchCommand[];
}

const MAX_RESULTS = 50;
// Deleted matches are listed last but always get a few of the result slots,
// so the delete message's promise ("Search still finds it") holds for
// common words too.
const MIN_DELETED_RESULTS = 5;

@Component({
  selector: 'search-page',
  templateUrl: './search-page.component.html',
  styleUrls: ['./search-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    MatIcon,
    ReactiveFormsModule,
    MatIconButton,
    MatInput,
    IssueIconPipe,
    TranslatePipe,
    TagComponent,
    MatFormField,
    MatLabel,
    MatCheckbox,
  ],
})
export class SearchPageComponent implements OnInit {
  private _taskService = inject(TaskService);
  private _projectService = inject(ProjectService);
  private _tagService = inject(TagService);
  private _navigateToTaskService = inject(NavigateToTaskService);
  private _matDialog = inject(MatDialog);
  private _noteService = inject(NoteService);
  private _router = inject(Router);
  private _layoutService = inject(LayoutService);
  private _menuTreeService = inject(MenuTreeService);
  private _recentlyDeletedService = inject(RecentlyDeletedService);
  private _translateService = inject(TranslateService);
  private _globalConfig = inject(GlobalConfigService);
  private _focusMode = inject(FocusModeService);
  private _taskUndo = inject(TaskUndoService);
  private _syncStatus = inject(AccountSyncStatusService);
  private _syncActions = inject(AccountSyncActionsService);
  private readonly _store = inject(Store);
  private readonly _dateFormat = inject(DateTimeFormatService);

  /** Shown in a dialog over another page rather than as a page of its own. */
  readonly isPopup = input(false);
  /** The user picked a result (the popup closes itself then). */
  readonly itemChosen = output<void>();
  readonly appFeatures = this._globalConfig.appFeatures;
  readonly keyboard = computed(() => this._globalConfig.cfg()?.keyboard);
  /** The engine a manual sync reaches; its own computed, so a sync cycle does not rebuild the list. */
  private readonly _syncEngine = computed(() => this._syncStatus.status().engine);
  private readonly _syncActionLabelKey = computed(
    () => this._syncStatus.status().actionLabelKey,
  );
  /** Places and actions Search offers next to tasks; only those the user can reach. */
  readonly commands = computed(() =>
    buildSearchCommands(
      this.appFeatures(),
      {
        undoLabelKey: this._taskUndo.canUndo()
          ? taskHistoryLabel(this._taskUndo.undoField(), false)
          : undefined,
        redoLabelKey: this._taskUndo.canRedo()
          ? taskHistoryLabel(this._taskUndo.redoField(), true)
          : undefined,
      },
      { engine: this._syncEngine(), actionLabelKey: this._syncActionLabelKey() },
    ),
  );
  private _commands$ = toObservable(this.commands);

  readonly inputEl = viewChild.required<ElementRef>('inputEl');
  readonly resultBtns = viewChildren<ElementRef<HTMLButtonElement>>('resultBtn');

  T: typeof T = T;
  searchForm: UntypedFormControl = new UntypedFormControl('');
  includeCompletedForm: UntypedFormControl = new UntypedFormControl(false);
  filteredResults$: Observable<SearchItem[]> = new Observable();
  /** The commands matching what is typed, grouped for display, in display order. */
  commandGroups$: Observable<SearchCommandGroup[]> = new Observable();
  // The (trimmed) term the results on screen were computed for. They trail what is
  // typed by the debounce, so Enter must not open a row that belongs to an older term.
  private _resultsTerm = '';

  /**
   * Whether done or archived tasks match the term but are left out by the
   * default search. Turns "nothing found" into a pointer to the include
   * option, so a search for a finished task is not a dead end (2026-11 user
   * survey).
   */
  hasHiddenCompleted$: Observable<boolean> = new Observable();

  private _reloadDeleted$ = new BehaviorSubject<void>(undefined);

  private _cachedArchiveItems: SearchItem[] | null = null;
  private _archiveCacheInputs?: {
    archiveTasks: Task[];
    projects: Project[];
    tags: Tag[];
    projectFolderMap: Map<string, string>;
    tagFolderMap: Map<string, string>;
  };

  // Ids of the deleted rows currently on offer; a row clicked after its task
  // came back (e.g. via sync) is stale.
  private _shownDeletedIds = new Set<string>();

  private _projectFolderMap$ = toObservable(this._menuTreeService.projectFolderMap);
  private _tagFolderMap$ = toObservable(this._menuTreeService.tagFolderMap);

  private _liveItems$: Observable<SearchItem[]> = combineLatest([
    this._taskService.allTasks$,
    this._taskService.getArchivedTasks(),
    this._noteService.notes$,
    this._projectService.list$,
    this._tagService.tags$,
    this._projectFolderMap$,
    this._tagFolderMap$,
  ]).pipe(
    map(
      ([
        allTasks,
        archiveTasks,
        notes,
        projects,
        tags,
        projectFolderMap,
        tagFolderMap,
      ]) => {
        if (
          !this._cachedArchiveItems ||
          this._archiveCacheInputs?.archiveTasks !== archiveTasks ||
          this._archiveCacheInputs?.projects !== projects ||
          this._archiveCacheInputs?.tags !== tags ||
          this._archiveCacheInputs?.projectFolderMap !== projectFolderMap ||
          this._archiveCacheInputs?.tagFolderMap !== tagFolderMap
        ) {
          this._archiveCacheInputs = {
            archiveTasks,
            projects,
            tags,
            projectFolderMap,
            tagFolderMap,
          };
          this._cachedArchiveItems = this._mapTasksToSearchItems(
            true,
            archiveTasks,
            projects,
            tags,
            projectFolderMap,
            tagFolderMap,
          );
        }
        return [
          // Projects and tags themselves are results too, so a user with many
          // of them can jump straight to one (#10223). Listed first so a name
          // match is not buried under task matches for the same term.
          ...this._mapProjectsToSearchItems(projects),
          ...this._mapTagsToSearchItems(tags),
          ...this._mapTasksToSearchItems(
            false,
            allTasks,
            projects,
            tags,
            projectFolderMap,
            tagFolderMap,
          ),
          ...this._mapNotesToSearchItems(notes, projects, projectFolderMap),
          ...this._cachedArchiveItems,
        ];
      },
    ),
  );

  // Own stream, so the trash's IndexedDB read neither delays the live results
  // nor makes them map twice.
  private _deletedItems$: Observable<SearchItem[]> = combineLatest([
    this._reloadDeleted$.pipe(
      switchMap(() => from(this._recentlyDeletedService.getEntries())),
    ),
    this._taskService.allTasks$,
    this._projectService.list$,
    this._tagService.tags$,
    this._projectFolderMap$,
    this._tagFolderMap$,
  ]).pipe(
    map((args) => this._mapDeletedEntriesToSearchItems(...args)),
    startWith([] as SearchItem[]),
  );

  // A series with an active undone copy is represented by that actual task.
  // Archive entries can still block completion-based schedules in this fork.
  private _repeatRows$ = combineLatest([
    this._store.select(selectActiveTaskRepeatCfgs),
    this._store
      .select(selectRepeatCfgIdsWithUndoneInstance)
      .pipe(distinctUntilChanged(fastArrayCompare)),
    this._store.select(selectTodayStr),
  ]).pipe(
    switchMap(([cfgs, openIds, today]) => {
      const open = new Set(openIds);
      const shown = cfgs.filter((cfg) => !open.has(cfg.id));
      const blockers$ = shown.some(
        (cfg) => cfg.waitForCompletion || cfg.repeatFromCompletionDate,
      )
        ? from(this._taskService.getArchivedTasks()).pipe(
            map((tasks) =>
              tasks
                .filter((task) => !task.isDone && task.repeatCfgId)
                .map((task) => task.repeatCfgId!),
            ),
            catchError(() => of(null)),
            startWith(null),
          )
        : of([] as string[]);
      return blockers$.pipe(
        map((blockers) =>
          getRepeatCfgRows(shown, blockers ?? [], today, blockers !== null),
        ),
      );
    }),
  );

  private _repeatItems$ = combineLatest([
    this._repeatRows$,
    this._projectService.list$,
    this._tagService.tags$,
    this._projectFolderMap$,
    this._tagFolderMap$,
  ]).pipe(
    map(([rows, projects, tags, projectFolders, tagFolders]) => {
      const items = this._mapTasksToSearchItems(
        false,
        rows.map(({ repeatCfg: cfg }) => ({
          ...DEFAULT_TASK,
          id: cfg.id,
          title: cfg.title || '',
          notes: cfg.notes || '',
          projectId: cfg.projectId || (cfg.tagIds.length ? '' : INBOX_PROJECT.id),
          tagIds: cfg.tagIds,
          created: cfg.lastTaskCreation ?? 0,
        })),
        projects,
        tags,
        projectFolders,
        tagFolders,
      );
      return items.map((item, i) => {
        const { repeatCfg, nextDay } = rows[i];
        let repeatRule = this._translateService.instant(T.F.TASK.ADDITIONAL_INFO.REPEAT);
        let nextDayLabel: string | null = null;
        try {
          const [key, params] = getTaskRepeatInfoText(
            repeatCfg,
            this._dateFormat.currentLocale(),
            this._dateFormat,
            this._translateService,
          );
          repeatRule = this._translateService.instant(key, params);
          nextDayLabel = nextDay
            ? this._dateFormat.formatDate(dateStrToUtcDate(nextDay))
            : null;
        } catch (error) {
          // A malformed imported series must not prevent searching for other tasks.
          Log.warn('Could not format recurring search result', error);
        }
        return { ...item, repeatCfg, repeatRule, nextDay, nextDayLabel };
      });
    }),
    startWith([] as SearchItem[]),
  );

  private _searchableItems$: Observable<SearchItem[]> = combineLatest([
    this._liveItems$,
    this._repeatItems$,
    this._deletedItems$,
  ]).pipe(map(([live, repeats, deleted]) => [...live, ...repeats, ...deleted]));

  /**
   * Recently deleted tasks are searchable, because searching for its title is
   * how people look for a task that went missing. A deleted subtask comes back
   * top-level, so it is listed without its old parent.
   */
  private _mapDeletedEntriesToSearchItems(
    entries: RecentlyDeletedEntry[],
    allTasks: Task[],
    projects: Project[],
    tags: Tag[],
    projectFolderMap: Map<string, string>,
    tagFolderMap: Map<string, string>,
  ): SearchItem[] {
    const liveIds = new Set(allTasks.map((t) => t.id));
    const liveEntries = entries.filter((entry) => !liveIds.has(entry.id));
    this._shownDeletedIds = new Set(liveEntries.map((entry) => entry.id));
    const projectIds = new Set(projects.map((p) => p.id));
    // Shown where restoring puts it (list$ holds only unarchived projects).
    const items = this._mapTasksToSearchItems(
      false,
      liveEntries.map(
        (entry) => getRestoreTaskPayload(entry, (id) => projectIds.has(id)).task,
      ),
      projects,
      tags,
      projectFolderMap,
      tagFolderMap,
    );
    return items.map((item, i) => {
      const deletedEntry = liveEntries[i];
      // A match on a subtask title finds its deleted parent.
      const subTaskText = deletedEntry.subTasks.map((t) => t.title).join('\0');
      return {
        ...item,
        searchText: `${item.searchText}\0${subTaskText.toLowerCase()}`,
        isDone: false,
        deletedEntry,
      };
    });
  }

  private _mapTasksToSearchItems(
    isArchiveTask: boolean,
    tasks: Task[],
    projects: Project[],
    tags: Tag[],
    projectFolderMap: Map<string, string>,
    tagFolderMap: Map<string, string>,
  ): SearchItem[] {
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const tagMap = new Map(tags.map((t) => [t.id, t]));

    return tasks.map((task) => {
      const parent = task.parentId ? taskMap.get(task.parentId) : undefined;
      const tagId = resolveDisplayTagIds(task, parent)[0];
      const taskNotes = task.notes || '';
      const attachmentUrls = (task.attachments || [])
        .filter((attachment) => attachment.type === 'LINK')
        .map((attachment) => attachment.path || '')
        .join('\0');

      return {
        id: task.id,
        title: task.title,
        taskNotes,
        searchText: `${task.title}\0${taskNotes}\0${attachmentUrls}`.toLowerCase(),
        projectId: task.projectId || null,
        parentId: task.parentId || null,
        parentTitle: parent?.title ?? null,
        tagId,
        timeSpentOnDay: task.timeSpentOnDay,
        created: task.created,
        issueType: task.issueType || null,
        ctx: this._getContextIcon(
          task,
          projectMap,
          tagMap,
          tagId,
          projectFolderMap,
          tagFolderMap,
        ),
        isArchiveTask,
        isDone: !!task.isDone,
      };
    });
  }

  private _mapNotesToSearchItems(
    notes: Note[],
    projects: Project[],
    projectFolderMap: Map<string, string>,
  ): SearchItem[] {
    const projectMap = new Map(projects.map((p) => [p.id, p]));

    return notes.map((note) => {
      const title = note.content ? note.content.split('\n')[0] : 'Note';
      const ctx = note.projectId
        ? projectMap.get(note.projectId) || {
            ...DEFAULT_TAG,
            icon: 'description',
            color: 'black',
          }
        : TODAY_TAG;

      let ctxTitle = ctx.title;
      if (note.projectId) {
        const folderPath = projectFolderMap.get(note.projectId);
        if (folderPath) {
          ctxTitle = `${folderPath.replace(/ › /g, ' > ')} > ${ctx.title}`;
        }
      }

      return {
        id: note.id,
        title,
        taskNotes: note.content || '',
        searchText: (note.content || '').toLowerCase(),
        projectId: note.projectId || null,
        parentId: null,
        parentTitle: null,
        tagId: note.projectId ? '' : TODAY_TAG.id,
        timeSpentOnDay: {},
        created: note.created,
        issueType: null,
        ctx: {
          ...ctx,
          title: ctxTitle,
          icon: (ctx as Tag).icon || (note.projectId && 'list_alt') || 'description',
        } as Tag | Project,
        isArchiveTask: false,
        isDone: false,
        isNote: true,
      };
    });
  }

  private _mapProjectsToSearchItems(projects: Project[]): SearchItem[] {
    return projects.map((project) => ({
      id: project.id,
      title: project.title,
      taskNotes: '',
      searchText: project.title.toLowerCase(),
      projectId: project.id,
      parentId: null,
      parentTitle: null,
      tagId: '',
      timeSpentOnDay: {},
      created: 0,
      issueType: null,
      ctx: { ...project, icon: project.icon || 'list_alt' },
      isArchiveTask: false,
      isDone: false,
      isProject: true,
    }));
  }

  private _mapTagsToSearchItems(tags: Tag[]): SearchItem[] {
    return tags.map((tag) => ({
      id: tag.id,
      title: tag.title,
      taskNotes: '',
      searchText: tag.title.toLowerCase(),
      projectId: null,
      parentId: null,
      parentTitle: null,
      tagId: tag.id,
      timeSpentOnDay: {},
      created: 0,
      issueType: null,
      ctx: tag,
      isArchiveTask: false,
      isDone: false,
      isTag: true,
    }));
  }

  private _getContextIcon(
    task: Task,
    projectMap: Map<string, Project>,
    tagMap: Map<string, Tag>,
    tagId: string,
    projectFolderMap: Map<string, string>,
    tagFolderMap: Map<string, string>,
  ): Tag | Project {
    let context: Tag | Project | undefined = task.projectId
      ? projectMap.get(task.projectId)
      : tagMap.get(tagId);

    if (!context) {
      Log.err(`Could not find context for task: ${task.id}`);
      context = {
        ...DEFAULT_TAG,
        title: this._translateService.instant(T.F.SEARCH_BAR.UNAVAILABLE_CONTEXT),
        icon: task.projectId ? 'folder_off' : 'label_off',
      };
    }

    let title = context.title;
    if (task.projectId) {
      const folderPath = projectFolderMap.get(task.projectId);
      if (folderPath) {
        title = `${folderPath.replace(/ › /g, ' > ')} > ${context.title}`;
      }
    } else if (tagId && tagId !== TODAY_TAG.id) {
      const folderPath = tagFolderMap.get(tagId);
      if (folderPath) {
        title = `${folderPath.replace(/ › /g, ' > ')} > ${context.title}`;
      }
    }

    return {
      ...context,
      title,
      icon: (context as Tag).icon || (task.projectId && 'list_alt') || null,
    };
  }

  ngOnInit(): void {
    // No debounce: the list is a handful of fixed entries, and it must be there
    // the moment the popup opens.
    this.commandGroups$ = combineLatest([
      this.searchForm.valueChanges.pipe(startWith('')),
      this._commands$,
    ]).pipe(map(([term]) => this._groupedCommands(typeof term === 'string' ? term : '')));

    const searchInput$ = combineLatest([
      this._searchableItems$,
      this.searchForm.valueChanges.pipe(startWith('')),
      this.includeCompletedForm.valueChanges.pipe(startWith(false)),
    ]).pipe(
      debounceTime(150),
      filter(([, searchTerm]) => typeof searchTerm === 'string'),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.filteredResults$ = searchInput$.pipe(
      map(([searchableItems, searchTerm, includeCompleted]) => {
        this._resultsTerm = searchTerm.trim();
        return this._filter(searchableItems, searchTerm, !!includeCompleted);
      }),
    );
    this.hasHiddenCompleted$ = searchInput$.pipe(
      map(
        ([searchableItems, searchTerm, includeCompleted]) =>
          !includeCompleted && this._hasHiddenCompleted(searchableItems, searchTerm),
      ),
    );

    // Focus the input after view init. Not on touch: the keyboard would open at
    // once and cover the list; tapping the field is what starts typing there.
    setTimeout(() => {
      if (!isTouchActive()) {
        this.inputEl().nativeElement.focus();
      }
    }, 100);
  }

  private _filter(
    searchableItems: SearchItem[],
    searchTerm: string,
    includeCompleted: boolean,
  ): SearchItem[] {
    if (!searchTerm.trim()) {
      return [];
    }

    const lowerSearchTerm = searchTerm.toLowerCase();
    // Deleted items are mapped as not done and not archived, so they show
    // without "include completed".
    const result = searchableItems.filter(
      (task) =>
        (includeCompleted || (!task.isDone && !task.isArchiveTask)) &&
        task.searchText.includes(lowerSearchTerm),
    );

    const deleted = result.filter((item) => item.deletedEntry);
    const rest = result.filter((item) => !item.deletedEntry);
    const head = rest.slice(
      0,
      MAX_RESULTS - Math.min(deleted.length, MIN_DELETED_RESULTS),
    );
    return [...head, ...deleted.slice(0, MAX_RESULTS - head.length)];
  }

  /** In the popup the target's context may be the page behind it: always route. */
  private _navOpts(): { isFromSearch: true; isForceRouteChange?: true } {
    return this.isPopup()
      ? { isFromSearch: true, isForceRouteChange: true }
      : { isFromSearch: true };
  }

  // No count on purpose: the result cap can show fewer than actually match.
  private _hasHiddenCompleted(
    searchableItems: SearchItem[],
    searchTerm: string,
  ): boolean {
    if (!searchTerm.trim()) {
      return false;
    }
    const lowerSearchTerm = searchTerm.toLowerCase();
    return searchableItems.some(
      (item) =>
        (item.isDone || item.isArchiveTask) && item.searchText.includes(lowerSearchTerm),
    );
  }

  navigateToItem(item: SearchItem): void {
    if (!item) return;
    // A deleted task has nowhere to go to. Restoring is its own explicit button
    // (restoreDeletedItem), never a side effect of activating the row.
    if (item.deletedEntry) return;
    this.itemChosen.emit();
    if (item.repeatCfg) {
      this._matDialog.open(DialogEditTaskRepeatCfgComponent, {
        restoreFocus: !this.isPopup(),
        data: { repeatCfg: item.repeatCfg, targetDate: item.nextDay ?? undefined },
      });
      return;
    }
    if (item.isProject) {
      this._router.navigate([`/project/${item.id}/tasks`]);
      return;
    }
    if (item.isTag) {
      this._router.navigate([`/tag/${item.id}/tasks`]);
      return;
    }
    if (item.isNote) {
      const path = item.projectId
        ? `/project/${item.projectId}/tasks`
        : `/tag/TODAY/tasks`;
      this._router.navigate([path], { queryParams: { focusItem: item.id } }).then(() => {
        if (!this._layoutService.isShowNotes()) {
          this._layoutService.toggleNotes();
        }
      });
    } else {
      this._navigateToTaskService
        .navigate(item.id, item.isArchiveTask, this._navOpts())
        .then(() => {});
    }
  }

  async restoreDeletedItem(item: SearchItem, event?: MouseEvent): Promise<void> {
    event?.stopPropagation();
    const navOpts = this._navOpts();
    if (!item.deletedEntry || !this._shownDeletedIds.has(item.id)) {
      // Live again meanwhile (e.g. restored by sync): just go there.
      this.itemChosen.emit();
      await this._navigateToTaskService.navigate(item.id, false, navOpts);
      return;
    }
    await this._recentlyDeletedService.restore(item.deletedEntry);
    this._reloadDeleted$.next();
    this.itemChosen.emit();
    await this._navigateToTaskService.navigate(item.id, false, navOpts);
  }

  /** ArrowDown/ArrowUp move between the search field and the results. */
  onKeydown(ev: KeyboardEvent): void {
    const searchInput = this.inputEl().nativeElement as HTMLElement;
    if (ev.key === 'Enter' && !isImeKeyEvent(ev)) {
      const target = ev.target as HTMLElement;
      const isField = target === searchInput;
      // From the field these act on the first match for what is typed *now*:
      // a command is known at once, a task result only once the results have
      // caught up with the text (else Enter would open a row of an older term).
      const term = String(this.searchForm.value ?? '').trim();
      const resultsAreCurrent = this._resultsTerm === term;
      if (ev.shiftKey) {
        // Shift+Enter previews the focused task (from the field: the first task
        // match) instead of opening it. Space cannot be the key: on a result
        // button it already means "open", and in the field it types a space.
        const row = isField
          ? term && resultsAreCurrent
            ? this.resultBtns()
                .map((btn) => btn.nativeElement)
                .find((btn) => btn.hasAttribute('data-peek-id'))
            : undefined
          : target.closest<HTMLElement>('[data-peek-id]');
        const taskId = row?.getAttribute('data-peek-id');
        if (taskId) {
          ev.preventDefault();
          this.peekTask(taskId);
        }
        return;
      }
      if (isField) {
        // Enter in the field opens the highlighted (first) match, like a command
        // palette; with nothing typed there is nothing highlighted to open.
        if (!term) {
          return;
        }
        const command = this._firstCommand(term);
        if (command) {
          ev.preventDefault();
          this.runCommand(command);
          return;
        }
        const first = resultsAreCurrent ? this.resultBtns()[0]?.nativeElement : undefined;
        if (first) {
          ev.preventDefault();
          first.click();
        }
        return;
      }
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') {
      return;
    }
    // A row hidden on this device (the shortcut cheat sheet on touch) has no focus.
    const targets = [
      searchInput,
      ...this.resultBtns()
        .map((btn) => btn.nativeElement)
        .filter((btn) => btn.offsetParent !== null),
    ];
    const index = targets.indexOf(ev.target as HTMLElement);
    if (index === -1 || targets.length < 2) {
      return;
    }
    const next = ev.key === 'ArrowDown' ? index + 1 : index - 1;
    if (next >= 0 && next < targets.length) {
      ev.preventDefault();
      targets[next].focus();
    }
  }

  clearSearch(): void {
    this.searchForm.setValue('');
    this.inputEl().nativeElement.focus();
  }

  /**
   * The commands matching a term, in display order. With something typed, places
   * come first (Enter opens the first match). With nothing typed, the actions
   * come first: "Add new task" is the one people came for, and it used to sit
   * below the popup's fold.
   */
  private _groupedCommands(term: string): SearchCommandGroup[] {
    const matching = filterSearchCommands(this.commands(), term, (labelKey) =>
      this._translateService.instant(labelKey),
    );
    const destinations: SearchCommandGroup = {
      id: 'go-to',
      titleKey: T.F.SEARCH_BAR.GO_TO,
      commands: matching.filter((c) => c.kind === 'destination'),
    };
    const actions: SearchCommandGroup = {
      id: 'actions',
      titleKey: T.F.SEARCH_BAR.ACTIONS,
      commands: matching.filter((c) => c.kind === 'action'),
    };
    return (term.trim() ? [destinations, actions] : [actions, destinations]).filter(
      (group) => group.commands.length > 0,
    );
  }

  /** The first command shown for a term: the one Enter opens. */
  private _firstCommand(term: string): SearchCommand | undefined {
    return this._groupedCommands(term)[0]?.commands[0];
  }

  /** The user's shortcut for a command, when it has one. */
  shortcutFor(command: SearchCommand): string | null {
    return (
      (command.shortcut &&
        displayShortcut(command.shortcut, this.keyboard()?.[command.shortcut])) ||
      null
    );
  }

  /** Only a live task can be previewed; projects, tags, notes, archived and deleted items cannot. */
  isPeekable(item: SearchItem): boolean {
    return (
      !item.isProject &&
      !item.isTag &&
      !item.isNote &&
      !item.isArchiveTask &&
      !item.repeatCfg &&
      !item.deletedEntry
    );
  }

  hasPeekable(items: readonly SearchItem[] | null): boolean {
    return !!items?.some((item) => this.isPeekable(item));
  }

  /**
   * Opens a task's details in the side panel and leaves the page behind the
   * popup where it is. Closing the panel (or Escape) is the way back.
   */
  peekTask(taskId: string): void {
    this._taskService.setSelectedId(taskId);
    this.itemChosen.emit();
  }

  /** Runs a command: a destination opens its page, an action does its thing. */
  runCommand(command: SearchCommand): void {
    if (command.kind === 'destination' && command.id !== 'settings') {
      this.itemChosen.emit();
      void this._router.navigateByUrl(command.route as string);
      return;
    }
    // Actions, and Settings (a window of its own), run once the popup is gone,
    // so they open over the page the user came from, not over Search.
    this._afterPopupCloses(() => {
      switch (command.id) {
        case 'settings':
          void this._router.navigateByUrl(command.route as string);
          break;
        case 'add-task':
          this._layoutService.showAddTaskBar();
          break;
        case 'focus':
          if (this.appFeatures().isFocusModeEnabled) this._focusMode.openOverlay();
          break;
        case 'sync':
          // Sync now on the active engine; with nothing configured it opens the sign-in
          // dialog, as it always did.
          void this._syncActions.syncNow();
          break;
        case 'account':
          void this._syncActions.openAccount();
          break;
        case 'sync-settings':
          void this._syncActions.openSetup();
          break;
        case 'undo':
          this._taskUndo.undo();
          break;
        case 'redo':
          this._taskUndo.redo();
          break;
        case 'shortcuts':
          void import('../../core-ui/shortcut/dialog-keyboard-shortcuts/dialog-keyboard-shortcuts.component').then(
            ({ DialogKeyboardShortcutsComponent }) => {
              this._matDialog.open(DialogKeyboardShortcutsComponent, {
                restoreFocus: true,
              });
            },
          );
          break;
      }
    });
  }

  private _afterPopupCloses(run: () => void): void {
    const dialog = this.isPopup() ? this._matDialog.getDialogById('search-popup') : null;
    if (dialog) {
      dialog.afterClosed().pipe(take(1)).subscribe(run);
      this.itemChosen.emit();
    } else {
      run();
    }
  }

  async viewArchivedTaskDetails(item: SearchItem, event: MouseEvent): Promise<void> {
    event.stopPropagation();
    let task: Task;
    try {
      task = await this._taskService.getByIdFromEverywhere(item.id, true);
    } catch (e) {
      Log.warn('Could not load archived task', e);
      return;
    }
    this._matDialog.open(DialogViewArchivedTaskComponent, {
      restoreFocus: true,
      data: { task },
    });
  }

  trackByFn(i: number, item: SearchItem): string {
    return item.repeatCfg ? `repeat:${item.id}` : item.id;
  }
}
