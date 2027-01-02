import { TagIconPipe } from '../../../tag/tag-icon.pipe';
import { TaskPriorityIndicatorComponent } from '../../task-priority-indicator/task-priority-indicator.component';
import {
  TASK_PRIORITY_LABEL_KEY,
  TASK_PRIORITY_LEVELS,
  getTaskPriority,
} from '../../task-priority.const';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  Input,
  OnDestroy,
  output,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { LocaleDatePipe } from 'src/app/ui/pipes/locale-date.pipe';
import { MatIcon } from '@angular/material/icon';
import {
  MatMenu,
  MatMenuContent,
  MatMenuItem,
  MatMenuTrigger,
} from '@angular/material/menu';
import { MatDivider } from '@angular/material/divider';
import { ESTIMATE_OPTIONS } from '../../add-task-bar/add-task-bar.const';
import {
  Task,
  TaskPriority,
  TaskWithSubTasks,
  TaskDetailTargetPanel,
} from '../../task.model';
import {
  combineLatest,
  firstValueFrom,
  from,
  Observable,
  of,
  ReplaySubject,
  Subject,
} from 'rxjs';
import {
  delay,
  distinctUntilChanged,
  first,
  map,
  switchMap,
  take,
  takeUntil,
} from 'rxjs/operators';
import { Project } from '../../../project/project.model';
import { Section } from '../../../section/section.model';
import { SectionService } from '../../../section/section.service';
import { selectSectionsByContextIdMap } from '../../../section/store/section.selectors';
import { TaskService } from '../../task.service';
import { TaskUndoService } from '../../task-undo.service';
import { MatDialog } from '@angular/material/dialog';
import { IssueService } from '../../../issue/issue.service';
import { SnackService } from '../../../../core/snack/snack.service';
import { ProjectService } from '../../../project/project.service';
import { DEFAULT_PROJECT_ICON } from '../../../project/project.const';
import { WorkContextService } from '../../../work-context/work-context.service';
import { GlobalConfigService } from '../../../config/global-config.service';
import { KeyboardConfig } from '@sp/keyboard-config';
import { DialogScheduleTaskComponent } from '../../../planner/dialog-schedule-task/dialog-schedule-task.component';
import { DialogDeadlineComponent } from '../../dialog-deadline/dialog-deadline.component';
import { DialogTimeEstimateComponent } from '../../dialog-time-estimate/dialog-time-estimate.component';
import { throttle } from '../../../../util/decorators';
import { DialogConfirmComponent } from '../../../../ui/dialog-confirm/dialog-confirm.component';
import {
  getTaskDeleteConfirmData,
  isTaskDeleteConfirmRequired,
} from '../../util/get-task-delete-confirm';
import { isTouchActive } from 'src/app/util/input-intent';
import { T } from 'src/app/t.const';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { selectTaskByIdWithSubTaskData } from '../../store/task.selectors';
import { MatTooltip } from '@angular/material/tooltip';
import { getDbDateStr } from '../../../../util/get-db-date-str';
import { PlannerActions } from '../../../planner/store/planner.actions';
import { combineDateAndTime } from '../../../../util/combine-date-and-time';
import { getNextWeekDayOffset } from '../../../../util/get-next-week-day-offset';
import { DateAdapter } from '@angular/material/core';
import { ICAL_TYPE, PLAINSPACE_TYPE } from '../../../issue/issue.const';
import { IssueIconPipe } from '../../../issue/issue-icon/issue-icon.pipe';
import { showFocusOverlay } from '../../../focus-mode/store/focus-mode.actions';
import { FocusModeService } from '../../../focus-mode/focus-mode.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { TagService } from '../../../tag/tag.service';
import { DialogPromptComponent } from '../../../../ui/dialog-prompt/dialog-prompt.component';
import { TaskSharedActions } from '../../../../root-store/meta/task-shared.actions';
import { selectTodayTaskIds } from '../../../work-context/store/work-context.selectors';
import { DateService } from '../../../../core/date/date.service';
import { MenuTouchFixDirective } from '../menu-touch-fix.directive';
import { TaskLog } from '../../../../core/log';
import { toFixedPosition } from '../../../../util/to-fixed-position';
import { isTouchEventInstance } from '../../../../util/is-touch-event.util';
import { TaskFocusService } from '../../task-focus.service';
import { DEFAULT_GLOBAL_CONFIG } from 'src/app/features/config/default-global-config.const';
import { MenuTreeService } from '../../../menu-tree/menu-tree.service';
import { SelectOptionRowComponent } from '../../../../ui/select-option-row/select-option-row.component';
import { AddSubtaskInputService } from '../../add-subtask-input/add-subtask-input.service';
import { TaskDuplicateService } from '../../task-duplicate.service';
import { TaskMoveToProjectService } from '../../task-move-to-project.service';
import { TaskMultiSelectService } from '../../task-multi-select.service';
import {
  PluginTaskContextMenuEntryView,
  PluginTaskContextMenuRegistryService,
} from '../../../../plugins/plugin-task-context-menu-registry.service';
import { PluginTaskContextMenuTarget } from '@super-productivity/plugin-api';
import { getWontDoChanges } from '../../util/is-wont-do-task';
import { IssueSyncStateService } from '../../../issue/two-way-sync/issue-sync-state.service';
import { PlainspaceHandoffService } from '../../../issue/providers/plainspace/plainspace-handoff.service';
import { PlainspaceMember } from '../../../issue/providers/plainspace/plainspace-api.service';
import { DIALOG_AUTO_FOCUS_TYPING } from '../../../../util/dialog-auto-focus';
import { ProjectTitlePipe } from '../../../../ui/pipes/project-title.pipe';

/** One project in the move menu, with the sections the task can be put in. */
export interface MoveTarget {
  project: Project;
  /** Every section of the project, including the one the task is in. */
  sections: Section[];
  isCurrent: boolean;
  /** The section the task is in, when it is in one of this project's. */
  currentSectionId: string | null;
}

@Component({
  selector: 'task-context-menu-inner',
  imports: [
    TagIconPipe,
    ProjectTitlePipe,
    AsyncPipe,
    MatIcon,
    MatMenu,
    MatMenuContent,
    MatMenuItem,
    MatDivider,
    TranslateModule,
    MatMenuTrigger,
    MatTooltip,
    IssueIconPipe,
    MenuTouchFixDirective,
    SelectOptionRowComponent,
    TaskPriorityIndicatorComponent,
  ],
  templateUrl: './task-context-menu-inner.component.html',
  styleUrl: './task-context-menu-inner.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated,
})
export class TaskContextMenuInnerComponent implements AfterViewInit, OnDestroy {
  private readonly _datePipe = inject(LocaleDatePipe);
  private readonly _taskService = inject(TaskService);
  private readonly _taskUndoService = inject(TaskUndoService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _issueService = inject(IssueService);
  private readonly _elementRef = inject(ElementRef);
  private readonly _snackService = inject(SnackService);
  private readonly _projectService = inject(ProjectService);
  private readonly _sectionService = inject(SectionService);
  private readonly _globalConfigService = inject(GlobalConfigService);
  private readonly _issueSyncState = inject(IssueSyncStateService);
  private readonly _plainspaceHandoff = inject(PlainspaceHandoffService);
  private readonly _store = inject(Store);
  private readonly _dateAdapter = inject(DateAdapter);
  private readonly _tagService = inject(TagService);
  private readonly _translateService = inject(TranslateService);
  private readonly _workContextService = inject(WorkContextService);
  private readonly _taskFocusService = inject(TaskFocusService);
  private readonly _dateService = inject(DateService);
  private readonly _menuTreeService = inject(MenuTreeService);
  private readonly _addSubtaskInputService = inject(AddSubtaskInputService);
  private readonly _taskDuplicateService = inject(TaskDuplicateService);
  private readonly _taskMoveToProjectService = inject(TaskMoveToProjectService);
  private readonly _taskMultiSelectService = inject(TaskMultiSelectService);
  private readonly _focusModeService = inject(FocusModeService);
  private readonly _pluginTaskContextMenuRegistry = inject(
    PluginTaskContextMenuRegistryService,
  );
  private readonly _pluginTaskContextMenuTarget =
    signal<PluginTaskContextMenuTarget>('TASK');

  protected readonly isTouchActive = isTouchActive;
  protected readonly T = T;
  protected readonly PRIORITY_LEVELS = TASK_PRIORITY_LEVELS;
  protected readonly PRIORITY_LABEL_KEY = TASK_PRIORITY_LABEL_KEY;
  readonly ESTIMATE_OPTIONS = ESTIMATE_OPTIONS;
  readonly DEFAULT_PROJECT_ICON = DEFAULT_PROJECT_ICON;

  isAdvancedControls = input<boolean>(false);
  todayList = toSignal(this._store.select(selectTodayTaskIds), { initialValue: [] });
  isOnTodayList = computed(() => this.task && this.todayList().includes(this.task.id));
  readonly isTimeTrackingEnabled = computed(
    () => this._globalConfigService.appFeatures().isTimeTrackingEnabled,
  );
  readonly isFocusModeEnabled = computed(
    () => this._globalConfigService.appFeatures().isFocusModeEnabled,
  );
  readonly pluginTaskContextMenuEntries = computed(() =>
    this._pluginTaskContextMenuRegistry.entriesFor(this._pluginTaskContextMenuTarget()),
  );

  // eslint-disable-next-line @angular-eslint/no-output-native
  close = output();

  contextMenuPosition: { x: string; y: string } = { x: '100px', y: '100px' };

  readonly contextMenuTrigger = viewChild('contextMenuTriggerEl', {
    read: MatMenuTrigger,
  });

  private readonly _contextMenuTriggerElRef = viewChild.required<
    unknown,
    ElementRef<HTMLElement>
  >('contextMenuTriggerEl', { read: ElementRef });

  readonly contextMenu = viewChild('contextMenu', { read: MatMenu });

  task!: TaskWithSubTasks | Task;
  priority: TaskPriority | null = null;

  isCurrent: boolean = false;
  /** A linked Plainspace task still assigned to me: it can be handed off. */
  isPlainspaceHandoff: boolean = false;
  readonly plainspaceMembers = signal<PlainspaceMember[] | null>(null);
  isBacklog: boolean = false;
  isInSubTaskList: boolean = false;
  /** Multi-select needs a rendered `<task>` row outside the detail panel. */
  isInTaskRow: boolean = false;

  private _task$: ReplaySubject<TaskWithSubTasks | Task> = new ReplaySubject(1);
  issueUrl$: Observable<string | null> = this._task$.pipe(
    switchMap((v) => {
      return v.issueType && v.issueId && v.issueProviderId
        ? from(this._issueService.issueLink(v.issueType, v.issueId, v.issueProviderId))
        : of(null);
    }),
    take(1),
  );
  moveToProjectList$: Observable<Project[]> = this._task$.pipe(
    map((t) => t.projectId),
    distinctUntilChanged(),
    switchMap((pid) =>
      this._projectService.getProjectsWithoutIdInTreeOrder$(pid || null),
    ),
  );
  /**
   * Every project in tree order with its sections beneath it: one list for
   * "move to project" and "move to section". The task's own project stays in
   * it as a disabled header so its other sections are reachable.
   */
  moveTargets$: Observable<MoveTarget[]> = this._task$.pipe(
    map((t) => t.projectId),
    distinctUntilChanged(),
    switchMap((currentProjectId) =>
      combineLatest([
        this._projectService.getProjectsWithoutIdInTreeOrder$(null),
        this._store.select(selectSectionsByContextIdMap),
      ]).pipe(
        map(([projects, sectionsByContext]) =>
          projects.map((project) => {
            const isCurrent = project.id === currentProjectId;
            const sections = sectionsByContext.get(project.id) ?? [];
            return {
              project,
              isCurrent,
              sections,
              currentSectionId: isCurrent
                ? (sections.find((x) => x.taskIds.includes(this.task.id))?.id ?? null)
                : null,
            };
          }),
        ),
      ),
    ),
  );
  /** The menu entry shows when there is a project or a section to move to. */
  hasMoveTargets$: Observable<boolean> = this.moveTargets$.pipe(
    map((targets) =>
      targets.some(
        (t) => !t.isCurrent || t.sections.some((x) => x.id !== t.currentSectionId),
      ),
    ),
  );
  toggleTagList = this._tagService.tagsNoMyDayAndNoListInTreeOrder;
  projectFolderMap = computed(() => this._menuTreeService.projectFolderMap());
  tagFolderMap = computed(() => this._menuTreeService.tagFolderMap());

  isShowMoveFromAndToBacklogBtns$: Observable<boolean> =
    this._workContextService.activeWorkContext$.pipe(
      take(1),
      map((ctx) => !!ctx.isEnableBacklog),
    );

  private _destroy$: Subject<boolean> = new Subject<boolean>();
  private _isTaskDeleteTriggered: boolean = false;
  private _isOpenedFromKeyboard = false;
  private _restoreFocusTo?: HTMLElement;
  private _touchMenuTimeout: ReturnType<typeof setTimeout> | undefined;
  private _touchMenuRafId: number | undefined;
  private readonly _closeContextMenu = (): void => {
    this.contextMenuTrigger()?.closeMenu();
  };

  // TODO: Skipped for migration because:
  //  Accessor inputs cannot be migrated as they are too complex.
  @Input('task') set taskSet(v: TaskWithSubTasks | Task) {
    this.task = v;
    this.priority = getTaskPriority(v.priority);
    this._pluginTaskContextMenuTarget.set(v.parentId ? 'SUBTASK' : 'TASK');
    this.isCurrent = this._taskService.currentTaskId() === v.id;
    this.isPlainspaceHandoff =
      v.issueType === PLAINSPACE_TYPE &&
      !!v.issueId &&
      !!v.issueProviderId &&
      !this._issueSyncState.isMissing(v.id);
    this._task$.next(v);
  }

  ngAfterViewInit(): void {
    this.isBacklog = !!this._elementRef.nativeElement.closest('.backlog');
    // Subtask reorder only changes the parent's subTaskIds, so move to
    // top/bottom is only offered where that order is on screen — a subtask
    // rendered flat in a tag or Today list would reorder invisibly.
    this.isInSubTaskList = !!this._elementRef.nativeElement.closest('.sub-tasks');
    const host = this._elementRef.nativeElement as HTMLElement;
    this.isInTaskRow =
      !!host.closest('task, planner-task[data-task-selectable="true"]') &&
      !host.closest('task-detail-panel');

    setTimeout(() => {
      if (!this._isOpenedFromKeyboard) {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }
    });
  }

  ngOnDestroy(): void {
    this._clearActiveContextMenu();
    this._destroy$.next(true);
    this._destroy$.complete();
    if (this._touchMenuTimeout !== undefined) {
      clearTimeout(this._touchMenuTimeout);
    }
    if (this._touchMenuRafId !== undefined) {
      cancelAnimationFrame(this._touchMenuRafId);
    }
  }

  open(
    ev?: MouseEvent | KeyboardEvent | TouchEvent,
    isOpenedFromKeyBoard = false,
    restoreFocusTo?: HTMLElement,
  ): void {
    this._restoreFocusTo = restoreFocusTo;

    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();

      if (!isTouchActive() && (ev instanceof MouseEvent || isTouchEventInstance(ev))) {
        const clientX = 'touches' in ev ? ev.touches[0].clientX : ev.clientX;
        const clientY = 'touches' in ev ? ev.touches[0].clientY : ev.clientY;
        const rawY = clientY - 48;
        const safeAreaTop =
          parseInt(
            getComputedStyle(document.documentElement).getPropertyValue(
              '--safe-area-inset-top',
            ),
            10,
          ) || 0;
        const { x, y } = toFixedPosition(this._contextMenuTriggerElRef().nativeElement, {
          x: clientX + 10,
          y: Math.max(rawY, safeAreaTop),
        });
        this.contextMenuPosition.x = x + 'px';
        this.contextMenuPosition.y = y + 'px';
      } else if (ev instanceof KeyboardEvent) {
        // Q / ContextMenu key / Shift+F10 have no pointer to open at: anchor
        // below the task the shortcut was pressed on, like the bulk menu,
        // instead of the default or a stale pointer position.
        const anchor =
          (this._elementRef.nativeElement as HTMLElement).closest('task, planner-task') ??
          (ev.target instanceof HTMLElement ? ev.target : null);
        if (anchor) {
          const rect = anchor.getBoundingClientRect();
          this.contextMenuPosition.x = rect.left + Math.min(rect.width / 2, 200) + 'px';
          this.contextMenuPosition.y = rect.bottom + 'px';
        }
      }
    }

    this._isOpenedFromKeyboard = isOpenedFromKeyBoard;
    this.contextMenuTrigger()?.openMenu();
    if (isOpenedFromKeyBoard) {
      // Start on the first item with a visible keyboard focus ring
      this.contextMenu()?.focusFirstItem('keyboard');
    }
    this._taskFocusService.isTaskContextMenuOpen.set(true);
    this._taskFocusService.closeActiveTaskContextMenu.set(this._closeContextMenu);

    if (isTouchActive()) {
      this._touchMenuTimeout = setTimeout(() => {
        const boxes = document.querySelectorAll(
          '.cdk-overlay-connected-position-bounding-box',
        );
        const boundingBox = boxes[boxes.length - 1] as HTMLElement | undefined;
        if (!boundingBox) {
          return;
        }
        // Layout only — CDK backdrop handles scrim + click-to-close
        // pointer-events: none so taps pass through to the backdrop sibling
        boundingBox.style.position = 'fixed';
        boundingBox.style.inset = '0';
        boundingBox.style.width = '';
        boundingBox.style.height = '';
        boundingBox.style.display = 'flex';
        boundingBox.style.justifyContent = 'center';
        boundingBox.style.alignItems = 'flex-end';
        boundingBox.style.pointerEvents = 'none';

        const pane = boundingBox.querySelector('.cdk-overlay-pane') as HTMLElement;
        if (pane) {
          pane.style.position = 'static';
          pane.style.width = '100%';
          pane.style.display = 'flex';
          pane.style.justifyContent = 'center';
          pane.style.pointerEvents = 'none';
        }

        const menuPanel = boundingBox.querySelector('.mat-mdc-menu-panel') as HTMLElement;
        if (menuPanel) {
          // Re-enable pointer events on the menu panel itself
          menuPanel.style.pointerEvents = 'auto';
          menuPanel.style.maxWidth = '300px';
          menuPanel.style.width = '100%';
          menuPanel.style.borderRadius =
            'var(--card-border-radius) var(--card-border-radius) 0 0';
          // As tall as the screen leaves room for (it was 80vh, which cut the
          // last rows, Won't do and Delete, off a 740px phone). The vh line first
          // is the fallback for a WebView without dvh. The panel is centered, so
          // taking both insets off keeps it clear of the status and navigation bars.
          menuPanel.style.maxHeight =
            'calc(100vh - var(--safe-area-top) - var(--safe-area-bottom) - var(--s6))';
          menuPanel.style.maxHeight =
            'calc(100dvh - var(--safe-area-top) - var(--safe-area-bottom) - var(--s6))';
          menuPanel.style.animation = 'none';
          menuPanel.style.transform = 'translateY(24px)';
          menuPanel.style.opacity = '0';
          void menuPanel.offsetHeight;
          menuPanel.style.transition =
            'transform var(--transition-duration-enter) var(--ani-enter-timing), opacity var(--transition-duration-s) ease-out';
          this._touchMenuRafId = requestAnimationFrame(() => {
            menuPanel.style.transform = 'translateY(0)';
            menuPanel.style.opacity = '1';
          });
        }
      });
      this._highlightSourceTask();
    }
  }

  focusRelatedTaskOrNext(): void {
    const restoreFocusTo = this._restoreFocusTo;
    this._restoreFocusTo = undefined;

    // Focus the task element after context menu closes
    // Use setTimeout to ensure menu has fully closed and DOM is settled
    setTimeout(() => {
      if (restoreFocusTo?.isConnected) {
        restoreFocusTo.focus({ preventScroll: true });
        return;
      }

      const taskElement = document.getElementById(`t-${this.task.id}`);
      if (taskElement) {
        // Restore focus to the acted-on task (keyboard continuity) WITHOUT
        // scrolling: an action that relocates the task (e.g. Overdue -> Today)
        // would otherwise yank the viewport to the moved task's new position,
        // breaking "schedule several in a row" triage. The user acted at their
        // current scroll position, so keep them anchored there. See issue #8533.
        taskElement.focus({ preventScroll: true });
        // Ensure focusedTaskId is set even if focus event doesn't fire
        this._taskFocusService.focusedTaskId.set(this.task.id);
      }
    }, 0);
  }

  onClose(): void {
    // Don't manually set focusedTaskId to null here - let the task component's
    // focus/blur handlers manage it automatically to avoid race conditions
    this._clearActiveContextMenu();
    this.focusRelatedTaskOrNext();
    this.close.emit();
  }

  private _clearActiveContextMenu(): void {
    if (this._taskFocusService.closeActiveTaskContextMenu() !== this._closeContextMenu) {
      return;
    }

    this._taskFocusService.closeActiveTaskContextMenu.set(null);
    this._taskFocusService.isTaskContextMenuOpen.set(false);
  }

  // Which of the first group's actions apply to this task, one place for the
  // rows and for the divider that closes the group. (Reading the template's own
  // conditions twice is how a divider ends up under an empty group.)
  protected get isMarkDoneShown(): boolean {
    return !this.isTouchActive() && !this.isAdvancedControls();
  }

  /** Not on touch: the header has the Focus button already. */
  protected get isFocusShown(): boolean {
    return (
      this.isFocusModeEnabled() &&
      this.isAdvancedControls() &&
      !this.isTouchActive() &&
      !this.task.isDone &&
      !this.task.subTaskIds.length
    );
  }

  protected get isTrackShown(): boolean {
    return (
      this.isTimeTrackingEnabled() &&
      ((this.isAdvancedControls() && this.isTouchActive()) ||
        !this.isAdvancedControls()) &&
      !this.task.isDone &&
      !this.isCurrent &&
      !this.task.subTaskIds.length
    );
  }

  protected get isPauseShown(): boolean {
    return (
      this.isAdvancedControls() &&
      this.isTouchActive() &&
      !this.task.isDone &&
      this.isCurrent &&
      !this.task.subTaskIds.length
    );
  }

  protected get isSubtaskShown(): boolean {
    return this.isAdvancedControls() && !this.task.parentId && !this.task.isDone;
  }

  protected get isSelectShown(): boolean {
    return this.isTouchActive() && this.isInTaskRow;
  }

  protected get hasQuickActions(): boolean {
    return (
      this.isMarkDoneShown ||
      this.isFocusShown ||
      this.isTrackShown ||
      this.isPauseShown ||
      this.isSubtaskShown ||
      this.isSelectShown
    );
  }

  protected get hasIntegrationActions(): boolean {
    return (
      (!!this.task.issueId && this.task.issueType !== ICAL_TYPE) ||
      this.isPlainspaceHandoff ||
      this.pluginTaskContextMenuEntries().length > 0
    );
  }

  get kb(): KeyboardConfig {
    if (isTouchActive() || !this.isAdvancedControls()) {
      return {} as any;
    }
    return (this._globalConfigService.cfg()?.keyboard as KeyboardConfig) || {};
  }

  quickAccessKeydown(ev: KeyboardEvent): void {
    const t = ev.target as HTMLElement;
    const btns = Array.from(
      t?.closest('.quick-access')?.querySelectorAll('button') || [],
    );

    const currentIndex = btns.indexOf(t as HTMLButtonElement);

    if (ev.key === 'ArrowRight' && currentIndex < btns.length - 1) {
      (btns[currentIndex + 1] as HTMLElement).focus();
    } else if (ev.key === 'ArrowLeft' && currentIndex > 0) {
      (btns[currentIndex - 1] as HTMLElement).focus();
    }
  }

  focusFirstBtn(ev: FocusEvent): void {
    const t = ev.target as HTMLElement;
    t?.parentElement?.querySelector('button')?.focus();
  }

  focusFirstSubmenuItem(menu: MatMenu): void {
    menu.focusFirstItem('program');
  }

  /**
   * For radio-style submenus: focus the checked item so opening the menu and
   * pressing Enter keeps the current choice. Falls back to the first item.
   * `MatMenuItem.focus()` also moves the menu's key manager to that item.
   */
  focusCheckedSubmenuItem(menu: MatMenu): void {
    const checked = menu._allItems.find(
      (item) => item._getHostElement().getAttribute('aria-checked') === 'true',
    );
    if (checked) {
      checked.focus('program');
    } else {
      menu.focusFirstItem('program');
    }
  }

  /** Touch entry point into multi-selection (there is no modifier key). */
  enterSelectionMode(): void {
    // The detail panel is single-task UI (a bottom sheet on touch); close it.
    if (this._taskService.selectedTaskId()) {
      this._taskService.setSelectedId(null);
    }
    this._taskMultiSelectService.enterTouchSelectionMode(this.task.id);
  }

  runPluginTaskContextMenuEntry(entry: PluginTaskContextMenuEntryView): Promise<void> {
    return this._pluginTaskContextMenuRegistry.execute(
      entry.pluginId,
      entry.entryId,
      this.task.id,
    );
  }

  goToFocusMode(): void {
    if (this._focusModeService.tryStartSessionForTask(this.task)) {
      return;
    }
    this._taskService.setCurrentId(this.task.id);
    this._store.dispatch(showFocusOverlay());
  }

  scheduleTask(): void {
    this._matDialog
      .open(DialogScheduleTaskComponent, {
        // we focus inside dialog instead
        autoFocus: false,
        data: { task: this.task },
      })
      .afterClosed()
      // .pipe(takeUntil(this._destroy$))
      .subscribe((isPlanned) => {
        this.focusRelatedTaskOrNext();
      });
  }

  openDeadlineDialog(): void {
    this._matDialog
      .open(DialogDeadlineComponent, {
        autoFocus: false,
        data: { task: this.task },
      })
      .afterClosed()
      .subscribe(() => {
        this.focusRelatedTaskOrNext();
      });
  }

  editDescription(): void {
    this._taskService.setSelectedId(this.task.id, TaskDetailTargetPanel.Notes);
    this._taskFocusService.requestDescriptionFocus(this.task.id);
  }

  removeDeadline(): void {
    this._store.dispatch(
      TaskSharedActions.removeDeadline({
        taskId: this.task.id,
      }),
    );
  }

  updateIssueData(): void {
    this._issueService.refreshIssueTask(this.task, true, true);
  }

  async loadPlainspaceMembers(): Promise<void> {
    this.plainspaceMembers.set(null);
    const members = await this._plainspaceHandoff.getMembers(this.task);
    if (members) {
      this.plainspaceMembers.set(members);
    } else {
      this._closeContextMenu();
    }
  }

  /** Hands the task to `member`, or releases it to the Space when null. */
  handOffPlainspaceTask(member: PlainspaceMember | null): void {
    void this._plainspaceHandoff.handOff(this.task, member);
  }

  async deleteTask(): Promise<void> {
    // NOTE: prevents attempts to delete the same task multiple times
    if (this._isTaskDeleteTriggered) {
      return;
    }

    const isConfirmBeforeDelete =
      this._globalConfigService.cfg()?.tasks?.isConfirmBeforeDelete ?? true;

    const isNoLongerListed = this._issueSyncState.isMissing(this.task.id);
    if (isTaskDeleteConfirmRequired(this.task, isConfirmBeforeDelete, isNoLongerListed)) {
      this._matDialog
        .open(DialogConfirmComponent, {
          data: getTaskDeleteConfirmData(this.task, undefined, isNoLongerListed),
        })
        .afterClosed()
        .subscribe(async (isConfirm) => {
          if (isConfirm) {
            await this._performDelete();
          }
        });
    } else {
      await this._performDelete();
    }
  }

  private async _performDelete(): Promise<void> {
    this._isTaskDeleteTriggered = true;
    const taskWithSubTasks = await this._getTaskWithSubtasks();
    if (!taskWithSubTasks) {
      return;
    }
    const remove = (): void => this._taskService.remove(taskWithSubTasks);
    if (!this._taskUndoService.removeTask(taskWithSubTasks, remove)) remove();
  }

  startTask(): void {
    this._taskService.setCurrentId(this.task.id);
  }

  pauseTask(): void {
    this._taskService.pauseCurrent();
  }

  estimateTime(): void {
    this._matDialog
      .open(DialogTimeEstimateComponent, {
        data: { task: this.task },
      })
      .afterClosed()
      .subscribe(() => this.focusRelatedTaskOrNext());
  }

  setEstimate(ms: number): void {
    if (ms === this.task.timeEstimate) {
      return;
    }
    if (!this._taskUndoService.updateEstimate(this.task.id, this.task.timeEstimate, ms)) {
      this._taskService.update(this.task.id, { timeEstimate: ms });
    }
  }

  setPriority(priority: TaskPriority | null): void {
    if (priority === this.priority) {
      return;
    }
    if (
      !this._taskUndoService.updatePriority(this.task.id, this.task.priority, priority)
    ) {
      this._taskService.update(this.task.id, { priority });
    }
  }

  addSubTask(): void {
    this._addSubtaskInputService.requestOpen(this.task.parentId || this.task.id);
  }

  async duplicate(): Promise<void> {
    const taskWithSubtasks = this.task.subTaskIds.length
      ? await this._getTaskWithSubtasks()
      : { ...this.task, subTasks: [] };
    if (!taskWithSubtasks) {
      return;
    }
    this._taskDuplicateService.duplicate(taskWithSubtasks);
  }

  moveToTop(): void {
    this._taskService.moveToTop(this.task.id, this.task.parentId, this.isBacklog);
  }

  moveToBottom(): void {
    this._taskService.moveToBottom(this.task.id, this.task.parentId, this.isBacklog);
  }

  @throttle(200, { leading: true, trailing: false })
  toggleDoneKeyboard(): void {
    this.toggleTaskDone();
  }

  toggleTaskDone(): void {
    const { id, isDone } = this.task;
    if (this._taskUndoService.updateDone(id, !!isDone, !isDone)) return;
    if (isDone) {
      this._taskService.setUnDone(id);
    } else {
      this._taskService.setDone(id);
    }
  }

  // Finishing as won't do still marks the task done; only the reason differs.
  setWontDo(): void {
    this._taskService.update(this.task.id, getWontDoChanges(Date.now()));
  }

  addToMyDay(): void {
    const today = this._dateService.todayStr();
    const startOfNextDayDiffMs = this._dateService.getStartOfNextDayDiffMs();
    if (this._taskUndoService.addToToday(this.task, today, startOfNextDayDiffMs, true)) {
      return;
    }
    this._store.dispatch(
      TaskSharedActions.planTasksForToday({
        taskIds: [this.task.id],
        today,
        startOfNextDayDiffMs,
        parentTaskMap: { [this.task.id]: this.task.parentId },
        isShowSnack: true,
        plannedTask: this.task,
      }),
    );
  }

  unschedule(): void {
    this._store.dispatch(
      TaskSharedActions.unscheduleTask({
        id: this.task.id,
      }),
    );
  }

  convertToMainTask(): void {
    this._taskService.convertToMainTask(this.task);
  }

  onTagsUpdated(tagIds: string[]): void {
    this._taskService.updateTags(this.task, tagIds);
  }

  toggleTag(tagId: string): void {
    const task = this.task;
    const tagIds = task.tagIds.includes(tagId)
      ? task.tagIds.filter((id) => id !== tagId)
      : [...task.tagIds, tagId];

    this.onTagsUpdated(tagIds);
  }

  openAddNewTag(): void {
    this._matDialog
      .open(DialogPromptComponent, {
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
        data: {
          placeholder: T.F.TAG.TTL.ADD_NEW_TAG,
        },
      })
      .afterClosed()
      .subscribe((val) => {
        if (val) {
          const t = this.task;
          const newTagId = this._tagService.addTag({
            title: val,
          });
          this._taskService.updateTags(t, [...t.tagIds, newTagId]);
        }
      });
  }

  async moveTaskToProject(projectId: string): Promise<void> {
    if (projectId === this.task.projectId) {
      return;
    }
    const taskWithSubTasks = await this._getTaskWithSubtasks();
    if (!taskWithSubTasks) {
      return;
    }
    await this._taskMoveToProjectService.moveToProject(taskWithSubTasks, projectId);
    this.onClose();
  }

  /**
   * Into a section of `projectId`, moving the task there first when it lives
   * in another project. Moving projects already strips it from the old
   * project's sections, so the second step starts from "no section".
   */
  async moveTaskToSection(projectId: string, sectionId: string): Promise<void> {
    if (this.task.parentId) {
      return;
    }
    let sourceSectionId: string | null = null;
    if (projectId === this.task.projectId) {
      const sections = await firstValueFrom(
        this._store.select(selectSectionsByContextIdMap),
      );
      sourceSectionId =
        sections.get(projectId)?.find((s) => s.taskIds.includes(this.task.id))?.id ??
        null;
    } else {
      const taskWithSubTasks = await this._getTaskWithSubtasks();
      if (!taskWithSubTasks) {
        return;
      }
      const isMoved = await this._taskMoveToProjectService.moveToProject(
        taskWithSubTasks,
        projectId,
      );
      if (!isMoved) {
        return;
      }
    }
    this._sectionService.addTaskToSection(sectionId, this.task.id, null, sourceSectionId);
    this.onClose();
  }

  moveToBacklog(): void {
    if (this.task.projectId && !this.task.parentId) {
      // Moving to the backlog is a list-position change only; it must not
      // alter the task's schedule (#8592).
      this._projectService.moveTaskToBacklog(this.task.id, this.task.projectId);
    }
  }

  moveToToday(): void {
    if (this.task.projectId && !this.task.parentId) {
      // Moving to the regular list is a list-position change only; it must not
      // schedule the task for today (#8592).
      this._projectService.moveTaskToTodayList(this.task.id, this.task.projectId);
    }
  }

  trackByProjectId(i: number, project: Project): string {
    return project.id;
  }

  private _highlightSourceTask(): void {
    const taskEl = document.getElementById(`t-${this.task.id}`);
    if (!taskEl) {
      return;
    }
    taskEl.classList.add('context-menu-highlight');
    this.contextMenu()
      ?.closed.pipe(takeUntil(this._destroy$), first())
      .subscribe(() => {
        taskEl.classList.remove('context-menu-highlight');
      });
  }

  private async _getTaskWithSubtasks(): Promise<TaskWithSubTasks | undefined> {
    return await this._store
      .select(selectTaskByIdWithSubTaskData, { id: this.task.id })
      .pipe(
        first(),
        // NOTE without the delay selectTaskByIdWithSubTaskData triggers twice for unknown reasons
        delay(50),
      )
      .toPromise();
  }

  quickAccessBtnClick(item: number): void {
    // logical today, as _schedule combines times on a logical day (#12012)
    const tDate = this._dateService.getLogicalTodayDate();
    tDate.setMinutes(0, 0, 0);
    switch (item) {
      case 1:
        this._schedule(tDate);
        break;
      case 2:
        const tomorrow = tDate;
        tomorrow.setDate(tomorrow.getDate() + 1);
        this._schedule(tomorrow);
        break;
      case 3:
        const nextFirstDayOfWeek = tDate;
        const dayOffset = getNextWeekDayOffset(this._dateAdapter, nextFirstDayOfWeek);
        nextFirstDayOfWeek.setDate(nextFirstDayOfWeek.getDate() + dayOffset);
        this._schedule(nextFirstDayOfWeek);
        break;
    }
  }

  private async _schedule(selectedDate: Date, isRemoveFromToday = false): Promise<void> {
    if (!selectedDate) {
      TaskLog.err('no selected date');
      return;
    }

    const newDayDate = new Date(selectedDate);
    const newDay = getDbDateStr(newDayDate);

    // If task is already scheduled for today with time and we're planning for today,
    // just add to my day (which clears the reminder) instead of rescheduling
    if (
      this.task.dueWithTime &&
      this._dateService.isToday(this.task.dueWithTime) &&
      newDay === this._dateService.todayStr()
    ) {
      this.addToMyDay();
      return;
    }

    if (isRemoveFromToday) {
      this.unschedule();
    } else if (this.task.dueDay === newDay) {
      const formattedDate =
        newDay === this._dateService.todayStr()
          ? this._translateService.instant(T.G.TODAY_TAG_TITLE)
          : (this._datePipe.transform(newDay, 'shortDate') as string);
      this._snackService.open({
        type: 'CUSTOM',
        ico: 'info',
        msg: T.F.PLANNER.S.TASK_ALREADY_PLANNED,
        translateParams: { date: formattedDate },
      });
      return;
    } else if (this.task.dueWithTime) {
      const task = this.task;
      const newDate = combineDateAndTime(
        newDayDate,
        new Date(this.task.dueWithTime),
        this._dateService.getStartOfNextDayDiffMs(),
      );
      this._taskService.scheduleTask(
        task,
        newDate.getTime(),
        this._globalConfigService.cfg()?.reminder.defaultTaskRemindOption ??
          DEFAULT_GLOBAL_CONFIG.reminder.defaultTaskRemindOption!,
        false,
      );
    } else {
      if (newDay === this._dateService.todayStr()) {
        this.addToMyDay();
      } else {
        this._store.dispatch(
          PlannerActions.planTaskForDay({
            task: this.task,
            day: newDay,
            isShowSnack: true,
          }),
        );
      }
    }
  }

  unscheduleTask(): void {
    this._store.dispatch(
      TaskSharedActions.unscheduleTask({
        id: this.task.id,
      }),
    );
  }

  protected readonly ICAL_TYPE = ICAL_TYPE;
}
