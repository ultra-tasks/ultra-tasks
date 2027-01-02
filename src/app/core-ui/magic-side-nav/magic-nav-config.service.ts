import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { SearchDialogService } from '../../pages/search-page/search-dialog/search-dialog.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import { MatDialog } from '@angular/material/dialog';

import { WorkContextType } from '../../features/work-context/work-context.model';
import { WorkContextService } from '../../features/work-context/work-context.service';
import { TagService } from '../../features/tag/tag.service';
import { ShepherdService } from '../../features/shepherd/shepherd.service';
import { TourId } from '../../features/shepherd/shepherd-steps.const';
import { QuickTourService } from '../../features/onboarding/quick-tour.service';
import { T } from '../../t.const';
import { LS } from '../../core/persistence/storage-keys.const';
import { DialogPromptComponent } from '../../ui/dialog-prompt/dialog-prompt.component';
import {
  DialogCreateTagComponent,
  CreateTagData,
} from '../../ui/dialog-create-tag/dialog-create-tag.component';
import {
  selectAllProjectsExceptInbox,
  selectArchivedProjects,
  selectUnarchivedProjects,
  selectUnarchivedVisibleProjects,
} from '../../features/project/store/project.selectors';
import { toggleHideFromMenu } from '../../features/project/store/project.actions';
import { selectTotal as selectIssueProviderCount } from '../../features/issue/store/issue-provider.selectors';
import { NavConfig, NavItem } from './magic-side-nav.model';
import { NAV_SECTION_ICON } from './nav-section-icons.const';
import { PluginBridgeService } from '../../plugins/plugin-bridge.service';
import { PluginService } from '../../plugins/plugin.service';
import { lsGetBoolean, lsSetItem } from '../../util/ls-util';
import { MenuTreeService } from '../../features/menu-tree/menu-tree.service';
import { Router } from '@angular/router';
import {
  MenuTreeKind,
  MenuTreeViewNode,
} from '../../features/menu-tree/store/menu-tree.model';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { AppFeaturesConfig } from '../../features/config/global-config.model';
import { SnackService } from '../../core/snack/snack.service';
import { IS_DONATION_UI_RESTRICTED, IS_ACCOUNT_AVAILABLE } from '../../app.constants';
import { resolveTagIcon } from '../../features/tag/resolve-tag-icon.util';
import { LayoutService } from '../layout/layout.service';
import { togglePluginPanel } from '../layout/store/layout.actions';
import { DIALOG_AUTO_FOCUS_TYPING } from '../../util/dialog-auto-focus';

@Injectable({
  providedIn: 'root',
})
export class MagicNavConfigService {
  private readonly _workContextService = inject(WorkContextService);
  private readonly _tagService = inject(TagService);
  private readonly _shepherdService = inject(ShepherdService);
  private readonly _quickTourService = inject(QuickTourService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _searchDialog = inject(SearchDialogService);
  private readonly _store = inject(Store);
  private readonly _pluginBridge = inject(PluginBridgeService);
  private readonly _pluginService = inject(PluginService);
  private readonly _menuTreeService = inject(MenuTreeService);
  private readonly _configService = inject(GlobalConfigService);
  private readonly _snackService = inject(SnackService);
  private readonly _router = inject(Router);
  private readonly _layoutService = inject(LayoutService);

  // Simple state signals
  private readonly _isProjectsExpanded = signal(
    lsGetBoolean(LS.IS_PROJECT_LIST_EXPANDED, true),
  );
  private readonly _isTagsExpanded = signal(lsGetBoolean(LS.IS_TAG_LIST_EXPANDED, true));

  // Data signals
  private readonly _mainWorkContext = toSignal(
    this._workContextService.mainWorkContext$,
    { initialValue: null },
  );
  private readonly _inboxContext = toSignal(this._workContextService.inboxWorkContext$, {
    initialValue: null,
  });
  private readonly _activeContextType = toSignal(
    this._workContextService.activeWorkContextTypeAndId$.pipe(
      map(({ activeType }) => activeType),
    ),
    { initialValue: null },
  );
  // Its own computed, so switching between two projects (or two tags) leaves the nav
  // config, which reads only the label, untouched.
  private readonly _notesLabel = computed(() =>
    this._activeContextType() === WorkContextType.PROJECT ? T.BN.SHOW_NOTES : T.MH.NOTES,
  );
  private readonly _visibleProjects = toSignal(
    this._store.select(selectUnarchivedVisibleProjects),
    { initialValue: [] },
  );

  private readonly _allProjectsExceptInbox = toSignal(
    this._store.select(selectAllProjectsExceptInbox),
    { initialValue: [] },
  );
  private readonly _allUnarchivedProjects = toSignal(
    this._store.select(selectUnarchivedProjects),
    { initialValue: [] },
  );
  private readonly _archivedProjects = toSignal(
    this._store.select(selectArchivedProjects),
    { initialValue: [] },
  );
  private readonly _tags = toSignal(this._tagService.tagsNoMyDayAndNoList$, {
    initialValue: [],
  });
  private readonly _projectNavTree = computed<MenuTreeViewNode[]>(() =>
    this._menuTreeService.buildProjectViewTree(this._visibleProjects()),
  );
  private readonly _tagNavTree = computed<MenuTreeViewNode[]>(() =>
    this._menuTreeService.buildTagViewTree(this._tags()),
  );
  /**
   * Integrations is a primary destination only once something is connected. A
   * fresh install has none, so its sidebar stays calm; connecting happens from
   * Settings → Integrations (and the /integrations route still works).
   */
  private readonly _hasIntegrations = toSignal(
    this._store.select(selectIssueProviderCount).pipe(map((count) => count > 0)),
    { initialValue: false },
  );
  private readonly _pluginMenuEntries = this._pluginBridge.menuEntries;
  private readonly isSchedulerEnabled = computed(
    () => this._configService.appFeatures().isSchedulerEnabled,
  );
  private readonly isPlannerEnabled = computed(
    () => this._configService.appFeatures().isPlannerEnabled,
  );
  private readonly isBoardsEnabled = computed(
    () => this._configService.appFeatures().isBoardsEnabled,
  );
  private readonly isDonatePageEnabled = computed(
    () => this._configService.appFeatures().isDonatePageEnabled,
  );
  private readonly isHabitsEnabled = computed(
    () => this._configService.appFeatures().isHabitsEnabled,
  );
  private readonly isSearchEnabled = computed(
    () => this._configService.appFeatures().isSearchEnabled,
  );
  readonly isHideNavTaskCount = computed(
    () => this._configService.misc()?.isHideNavTaskCount ?? false,
  );
  readonly areInitialTreesReady = computed(() => {
    const visibleProjects = this._visibleProjects();
    const tags = this._tags();

    const areProjectsReady =
      visibleProjects.length === 0 || this._menuTreeService.hasProjectTree();
    const areTagsReady = tags.length === 0 || this._menuTreeService.hasTagTree();

    return areProjectsReady && areTagsReady;
  });

  constructor() {
    // TODO these should probably live in the _menuTreeService
    effect(() => {
      const projects = this._visibleProjects();
      if (projects.length && !this._menuTreeService.hasProjectTree()) {
        this._menuTreeService.initializeProjectTree(projects);
      }
    });

    // TODO these should probably live in the _menuTreeService
    effect(() => {
      const tags = this._tags();
      if (tags.length && !this._menuTreeService.hasTagTree()) {
        this._menuTreeService.initializeTagTree(tags);
      }
    });
  }

  // Main navigation configuration
  readonly navConfig = computed<NavConfig>(() => ({
    items: [
      // Work Context Items
      ...this._buildWorkContextItems(),

      // Separator

      // Main Routes
      ...this._buildMainRoutesItems(),

      // Plugin entries
      ...this._buildPluginItems(),

      // Right-panel toggles (phone only)
      ...this._buildPanelItems(),

      // Separator
      { type: 'separator', id: 'sep-2' },

      // Projects Section
      {
        type: 'tree',
        id: 'projects',
        label: T.MH.PROJECTS,
        icon: 'expand_more',
        treeKind: MenuTreeKind.PROJECT,
        tree:
          this._projectNavTree().length > 0
            ? this._projectNavTree()
            : this._visibleProjects().map((project) => ({
                k: MenuTreeKind.PROJECT,
                project,
              })),
        action: () => this._toggleProjectsExpanded(),
        additionalButtons: [
          {
            // No action: nav-list-tree renders this one as the visibility
            // menu trigger.
            id: 'project-visibility',
            icon: 'visibility',
            tooltip: T.F.PROJECT_FOLDER.TOOLTIP_VISIBILITY,
          },
          {
            id: 'add-project-folder',
            icon: 'create_new_folder',
            tooltip: T.F.PROJECT_FOLDER.TOOLTIP_CREATE,
            action: () => this._openCreateProjectFolder(),
          },
          {
            id: 'add-project',
            icon: 'add',
            tooltip: T.MH.CREATE_PROJECT,
            action: () => this._openCreateProject(),
          },
        ],
      },

      // Tags Section
      {
        type: 'tree',
        id: 'tags',
        label: T.MH.TAGS,
        icon: 'expand_more',
        treeKind: MenuTreeKind.TAG,
        tree:
          this._tagNavTree().length > 0
            ? this._tagNavTree()
            : this._tags().map((tag) => ({
                k: MenuTreeKind.TAG,
                tag,
              })),
        action: () => this._toggleTagsExpanded(),
        additionalButtons: [
          {
            id: 'add-tag-folder',
            icon: 'create_new_folder',
            tooltip: T.F.TAG_FOLDER.TOOLTIP_CREATE,
            action: () => this._openCreateTagFolder(),
          },
          {
            id: 'add-tag',
            icon: 'add',
            tooltip: T.MH.CREATE_TAG,
            action: () => this._createNewTag(),
          },
        ],
      },

      // Separator
      { type: 'separator', id: 'sep-3', mtAuto: true },

      // App Section
      ...(this.isSearchEnabled()
        ? [
            {
              // A popup over the current page, not a destination: the page
              // behind it stays where it is.
              type: 'action',
              id: 'search',
              label: T.MH.SEARCH,
              icon: NAV_SECTION_ICON.SEARCH,
              action: () => void this._searchDialog.open(),
              featureConfigKey: 'isSearchEnabled',
            } as NavItem,
          ]
        : []),

      // Help Menu (rendered as mat-menu). Support us lives inside it.
      {
        type: 'menu',
        id: 'help',
        label: T.MH.HELP,
        icon: 'help_outline',
        children: [
          {
            type: 'href',
            id: 'help-online',
            label: T.MH.HM.GET_HELP_ONLINE,
            icon: 'help_outline',
            href: 'https://github.com/ac9492/ultra-tasks/blob/main/docs/wiki/1.01-First-Steps.md',
          },
          {
            type: 'href',
            id: 'help-report',
            label: T.MH.HM.REPORT_A_PROBLEM,
            icon: 'bug_report',
            href: 'https://github.com/ac9492/ultra-tasks/issues/new?template=bug_report.yml',
          },
          {
            type: 'href',
            id: 'help-feedback',
            label: T.MH.HM.SEND_FEEDBACK,
            icon: 'feedback',
            href: 'https://github.com/ac9492/ultra-tasks/issues',
          },
          // Support us has no sidebar row of its own on any screen size. It is the
          // one way to the project's contributing page from here: the page says who
          // maintains the app and links CONTRIBUTING.md, so a second "Contribute"
          // row with the same link is gone.
          // Donation links are disabled on native iOS and every macOS desktop
          // build to keep App Store review behavior deterministic (Guideline 3.1.1).
          ...(this.isDonatePageEnabled() && !IS_DONATION_UI_RESTRICTED
            ? [
                {
                  type: 'action' as const,
                  id: 'help-donate',
                  label: T.MH.DONATE,
                  icon: 'favorite',
                  action: () => void this._router.navigateByUrl('/donate'),
                },
              ]
            : []),
          {
            type: 'action',
            id: 'help-quick-tour',
            label: T.MH.HM.QUICK_TOUR,
            icon: 'explore',
            action: () => this._startQuickTour(),
          },
          {
            type: 'action',
            id: 'tour-create-task',
            label: T.MH.HM.CREATE_TASK,
            icon: 'add_task',
            action: () => this._startTour(TourId.CreateTask),
          },
          {
            type: 'action',
            id: 'tour-keyboard',
            label: T.MH.HM.KEYBOARD,
            icon: 'keyboard',
            action: () => this._startTour(TourId.KeyboardNav),
            // A phone has no keyboard to navigate with.
            desktopOnly: true,
          },
        ],
        // The phone drawer keeps Help and Settings in a footer that stays on screen.
        pinBottom: true,
      },

      {
        type: 'route',
        id: 'settings',
        label: T.MH.SETTINGS,
        icon: NAV_SECTION_ICON.SETTINGS,
        route: '/config',
        tourClass: 'tour-settingsMenuBtn',
        pinBottom: true,
        // Account is a Settings row on a phone, so the drawer's Settings row is where the
        // way to it is marked there (desktop has the Account row itself).
        accountAttention: 'phone',
      },
      ...(IS_ACCOUNT_AVAILABLE
        ? [
            {
              type: 'route' as const,
              id: 'account',
              label: T.PS.REFINEMENT.ACCOUNT,
              icon: 'account_circle',
              route: '/account',
              // Settings lists Account as a category on a phone.
              desktopOnly: true as const,
              accountAttention: 'any' as const,
            },
          ]
        : []),
    ],
    fullModeByDefault: true,
    showLabels: true,
    resizable: true,
    minWidth: 190,
    maxWidth: 400,
    defaultWidth: 260,
    collapseThreshold: 150,
    expandThreshold: 180,
  }));

  // Simple action handler
  onNavItemClick(item: NavItem): void {
    switch (item.type) {
      case 'href':
        window.open(item.href, '_blank');
        break;
      case 'action':
      case 'plugin':
        item.action?.();
        break;
      default:
        // Routes and groups handled elsewhere
        break;
    }
  }

  // Private helpers
  private _buildWorkContextItems(): NavItem[] {
    const items: NavItem[] = [];
    const mainContext = this._mainWorkContext();
    const inboxContext = this._inboxContext();

    if (mainContext) {
      items.push({
        type: 'workContext',
        id: `main-${mainContext.id}`,
        label: mainContext.title,
        icon: resolveTagIcon(mainContext) || 'today',
        route: `/tag/${mainContext.id}/tasks`,
        workContext: mainContext,
        workContextType: WorkContextType.TAG,
        defaultIcon: 'today',
        desktopOnly: true,
      });
    }

    if (inboxContext) {
      items.push({
        type: 'workContext',
        id: `inbox-${inboxContext.id}`,
        label: inboxContext.title,
        icon: inboxContext.icon || 'inbox',
        route: `/project/${inboxContext.id}/tasks`,
        workContext: inboxContext,
        workContextType: WorkContextType.PROJECT,
        defaultIcon: 'inbox',
        desktopOnly: true,
      });
    }

    return items;
  }

  private _buildMainRoutesItems(): NavItem[] {
    const items: NavItem[] = [];

    if (this.isPlannerEnabled()) {
      items.push({
        type: 'route',
        id: 'planner',
        label: T.MH.PLANNER,
        icon: NAV_SECTION_ICON.PLANNER,
        route: '/planner',
        featureConfigKey: 'isPlannerEnabled',
        tourClass: 'tour-planner',
        desktopOnly: true,
      });
    }

    if (this.isSchedulerEnabled()) {
      items.push({
        type: 'route',
        id: 'schedule',
        label: T.MH.SCHEDULE,
        icon: NAV_SECTION_ICON.SCHEDULE,
        route: '/schedule',
        featureConfigKey: 'isSchedulerEnabled',
      });
    }

    if (this._hasIntegrations()) {
      items.push({
        type: 'route',
        id: 'integrations',
        label: T.F.INTEGRATIONS.TITLE,
        icon: 'hub',
        route: '/integrations',
      });
    }

    if (this.isBoardsEnabled()) {
      items.push({
        type: 'route',
        id: 'boards',
        label: T.MH.BOARDS,
        icon: NAV_SECTION_ICON.BOARDS,
        route: '/boards',
        featureConfigKey: 'isBoardsEnabled',
      });
    }

    if (this.isHabitsEnabled()) {
      items.push({
        type: 'route',
        id: 'habits',
        label: T.MH.HABITS,
        icon: NAV_SECTION_ICON.HABITS,
        route: '/habits',
        featureConfigKey: 'isHabitsEnabled',
      });
    }

    return items;
  }

  private _buildPluginItems(): NavItem[] {
    const pluginEntries = this._pluginMenuEntries().filter(
      ({ pluginId }) => pluginId !== 'brain-dump' && pluginId !== 'yesterday-tasks',
    );
    const pluginStates = this._pluginService.getAllPluginStates();
    const pluginIcons = this._pluginService.getPluginIconsSignal()();

    return pluginEntries.map((entry) => {
      const svgIcon = this._resolvePluginSvgIcon(
        entry,
        pluginIcons,
        pluginStates.get(entry.pluginId)?.type === 'uploaded',
      );

      return {
        type: 'plugin' as const,
        id: `plugin-${entry.pluginId}-${entry.label}`,
        label: entry.label,
        icon: entry.icon || 'extension',
        ...(svgIcon && { svgIcon }),
        pluginId: entry.pluginId,
        action: entry.onClick,
      };
    });
  }

  // Prefer a custom SVG icon if available, otherwise check if entry.icon is an SVG path.
  private _resolvePluginSvgIcon(
    entry: { pluginId: string; icon?: string },
    pluginIcons: ReadonlyMap<string, unknown>,
    isUploadedPlugin: boolean,
  ): string | undefined {
    if (pluginIcons.has(entry.pluginId)) {
      return `plugin-${entry.pluginId}-icon`;
    }
    if (/\.svg$/i.test(entry.icon || '') && !isUploadedPlugin) {
      return `assets/bundled-plugins/${entry.pluginId}/${entry.icon}`;
    }
    return undefined;
  }

  /**
   * The right-panel toggles: plugin side panels and the
   * project notes. From 600px up they are header buttons; below that nothing
   * renders those, so the phone drawer lists them (opened from Browse).
   */
  private _buildPanelItems(): NavItem[] {
    const features = this._configService.appFeatures();
    const pluginStates = this._pluginService.getAllPluginStates();
    const pluginIcons = this._pluginService.getPluginIconsSignal()();
    const items: NavItem[] = [];

    for (const button of this._pluginBridge.sidePanelButtons()) {
      if (button.pluginId === 'yesterday-tasks') continue;
      const svgIcon = this._resolvePluginSvgIcon(
        button,
        pluginIcons,
        pluginStates.get(button.pluginId)?.type === 'uploaded',
      );
      items.push({
        type: 'action',
        id: `panel-plugin-${button.pluginId}`,
        label: button.label || button.pluginId,
        icon: button.icon || 'extension',
        ...(svgIcon && { svgIcon }),
        mobileOnly: true,
        action: () => {
          this._store.dispatch(togglePluginPanel(button.pluginId));
          button.onClick?.();
        },
      });
    }

    if (features.isProjectNotesEnabled) {
      items.push({
        type: 'action',
        id: 'panel-notes',
        // "Project notes" only reads right on a project: Today and tags hold notes too.
        label: this._notesLabel(),
        icon: 'description',
        mobileOnly: true,
        action: () => this._layoutService.toggleNotes(),
      });
    }

    return items.length
      ? [{ type: 'separator', id: 'sep-panels', mobileOnly: true }, ...items]
      : [];
  }

  // Public computed signals for expansion state (for component to check)
  readonly isProjectsExpanded = computed(() => this._isProjectsExpanded());
  readonly isTagsExpanded = computed(() => this._isTagsExpanded());

  // Public access to projects for visibility menu
  readonly allProjectsExceptInbox = computed(() => this._allProjectsExceptInbox());
  readonly allUnarchivedProjects = computed(() => this._allUnarchivedProjects());
  readonly archivedProjectsCount = computed(() => this._archivedProjects().length);

  // Check if there are any projects or tags (for empty state)
  readonly hasAnyProjects = computed(() => this._visibleProjects().length > 0);
  readonly hasAnyTags = computed(() => this._tags().length > 0);

  // Simple toggle functions
  private _toggleProjectsExpanded(): void {
    const newState = !this._isProjectsExpanded();
    this._isProjectsExpanded.set(newState);
    lsSetItem(LS.IS_PROJECT_LIST_EXPANDED, newState);
  }

  private _toggleTagsExpanded(): void {
    const newState = !this._isTagsExpanded();
    this._isTagsExpanded.set(newState);
    lsSetItem(LS.IS_TAG_LIST_EXPANDED, newState);
  }

  // Simple action handlers
  private async _openCreateProject(): Promise<void> {
    const { DialogCreateProjectComponent } =
      await import('../../features/project/dialogs/create-project/dialog-create-project.component');
    this._matDialog
      .open(DialogCreateProjectComponent, {
        restoreFocus: true,
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
      })
      .afterClosed()
      .subscribe((newProjectId: string | undefined) => {
        if (newProjectId) {
          this._router.navigate([`project/${newProjectId}/tasks`]);
        }
      });
  }

  private _openCreateProjectFolder(): void {
    this._matDialog
      .open(DialogPromptComponent, {
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
        restoreFocus: true,
        data: {
          message: T.F.PROJECT_FOLDER.DIALOG.CREATE_TITLE,
          placeholder: T.F.PROJECT_FOLDER.DIALOG.NAME_PLACEHOLDER,
        },
      })
      .afterClosed()
      .subscribe((title) => {
        if (!title) {
          return;
        }
        const trimmed = title.trim();
        if (!trimmed) {
          return;
        }
        this._menuTreeService.createProjectFolder(trimmed);
      });
  }

  private _openCreateTagFolder(): void {
    this._matDialog
      .open(DialogPromptComponent, {
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
        restoreFocus: true,
        data: {
          message: T.F.TAG_FOLDER.DIALOG.CREATE_TITLE,
          placeholder: T.F.TAG_FOLDER.DIALOG.NAME_PLACEHOLDER,
        },
      })
      .afterClosed()
      .subscribe((title) => {
        if (!title) {
          return;
        }
        const trimmed = title.trim();
        if (!trimmed) {
          return;
        }
        this._menuTreeService.createTagFolder(trimmed);
      });
  }

  private _createNewTag(): void {
    this._matDialog
      .open(DialogCreateTagComponent, {
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
        restoreFocus: true,
      })
      .afterClosed()
      .subscribe((result: CreateTagData) => {
        if (result && result.title) {
          this._tagService.addTag({
            title: result.title,
            icon: result.icon,
            color: result.color,
          });
        }
      });
  }

  private _startQuickTour(): void {
    // Here, not in QuickTourService: ShepherdService already injects it.
    if (this._shepherdService.isActive) {
      this._shepherdService.cancel();
    }
    this._quickTourService.start();
  }

  private _startTour(tourId: TourId): void {
    void this._shepherdService.show(tourId);
  }

  toggleProjectVisibility(projectId: string): void {
    this._store.dispatch(toggleHideFromMenu({ id: projectId }));
  }

  // Public methods for empty states
  createNewProject(): void {
    this._openCreateProject();
  }

  createNewTag(): void {
    this._createNewTag();
  }

  disableFeature(configKey: keyof AppFeaturesConfig, featureName: string): void {
    this._configService.updateSection(
      'appFeatures',
      { [configKey]: false } as Partial<AppFeaturesConfig>,
      true,
    );
    this._snackService.open({
      msg: T.MH.FEATURE_DISABLED_SNACK,
      translateParams: { featureName },
      actionStr: T.MH.OPEN_APP_FEATURES,
      actionFn: () => this._router.navigate(['/config']),
    });
  }
}
