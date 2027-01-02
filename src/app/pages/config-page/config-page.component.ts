import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
import { AppLockService } from '../../core/app-lock/app-lock.service';
import { AppLockSettingsComponent } from '../../features/config/app-lock-settings/app-lock-settings.component';
import { GlassSettingsComponent } from '../../features/config/glass-settings/glass-settings.component';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { ActivatedRoute, Router } from '@angular/router';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { getChangedConfigFields } from '../../features/config/get-changed-config-fields.util';
import { NEW_INSTALL_CONFIG_SECTION_KEYS } from '../../features/config/new-install-config.const';
import { TaskWidgetSettingsService } from '../../features/config/task-widget-settings.service';
import { FocusModeLocalSettingsService } from '../../features/config/focus-mode-local-settings.service';
import {
  FocusModeLocalConfig,
  TaskWidgetConfig,
} from '../../features/config/global-config.model';
import {
  getSectionId,
  GLOBAL_APPEARANCE_FORM_CONFIG,
  GLOBAL_DATA_FORM_CONFIG,
  GLOBAL_DESKTOP_FORM_CONFIG,
  GLOBAL_FEATURES_FORM_CONFIG,
  GLOBAL_GENERAL_FORM_CONFIG,
  GLOBAL_KEYBOARD_FORM_CONFIG,
  GLOBAL_NOTIFICATIONS_FORM_CONFIG,
  GLOBAL_TASKS_FORM_CONFIG,
  GLOBAL_TIME_FORM_CONFIG,
} from '../../features/config/global-config-form-config.const';
import {
  ConfigFormConfig,
  GenericConfigFormSection,
  GlobalConfigFormSectionKey,
  GlobalConfigSectionKey,
  GlobalConfigState,
  GlobalSectionConfig,
} from '../../features/config/global-config.model';
import { from, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ProjectCfgFormKey } from '../../features/project/project.model';
import { T } from '../../t.const';
import { versions } from '../../../environments/versions';
import {
  HISTORY_STATE,
  IS_DESKTOP,
  IS_ACCOUNT_AVAILABLE,
  IS_TAURI,
  IS_TAURI_LOCAL_PROFILE,
} from '../../app.constants';
import { IS_ANDROID_WEB_VIEW_TOKEN } from '../../util/is-android-web-view';
import { IS_TOUCH_PRIMARY } from '../../util/is-mouse-primary';
import { getAutomaticBackUpFormCfg } from '../../features/config/form-cfgs/automatic-backups-form.const';
import { getAppVersionStr } from '../../util/get-app-version-str';
import { UpdateCheckService } from '../../core/update-check/update-check.service';
import { isUpdateCheckPossible } from '../../core/update-check/is-update-check-possible.util';
import { ConfigSectionComponent } from '../../features/config/config-section/config-section.component';
import { ConfigSoundFormComponent } from '../../features/config/config-sound-form/config-sound-form.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncConfigService } from '../../imex/sync/sync-config.service';
import { AccountSyncSummaryComponent } from '../../features/native-sync/account-sync-summary/account-sync-summary.component';
import { TauriProfileSwitchComponent } from '../../features/native-sync/tauri-profile-switch/tauri-profile-switch.component';
import { ACCOUNT_PAGE_ROUTE } from '../../features/native-sync/account-sync-actions.service';
import { AccountAttentionBadgeComponent } from '../../features/native-sync/account-attention-badge/account-attention-badge.component';
import { PluginBridgeService } from '../../plugins/plugin-bridge.service';
import { BuiltInPluginService } from '../../plugins/built-in-plugin.service';
import {
  BUILT_IN_FEATURES,
  BuiltInFeatureId,
} from '../../plugins/built-in-features.const';
import { BuiltInFeaturesComponent } from '../../features/config/built-in-features/built-in-features.component';
import { createPluginShortcutFormItems } from '../../features/config/form-cfgs/plugin-keyboard-shortcuts';
import { PluginShortcutCfg } from '../../plugins/plugin-api.model';
import { ThemeSelectorComponent } from '../../core/theme/theme-selector/theme-selector.component';
import { Log } from '../../core/log';
import { DialogLogsComponent } from '../../ui/dialog-logs/dialog-logs.component';
import { SnackService } from '../../core/snack/snack.service';
import { requestBrowserNotificationPermission } from '../../core/notify/browser-notification-permission';
import { ShareService } from '../../core/share/share.service';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogClose,
  MatDialogRef,
  MatDialogState,
} from '@angular/material/dialog';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { LocalBackupService } from '../../imex/local-backup/local-backup.service';
import { desktopBackupFiles } from '../../imex/local-backup/desktop-backup-files';
import { tauriDesktop } from '../../core/platform/tauri-desktop';
import { DialogBackupsListComponent } from '../../imex/local-backup/dialog-backups-list/dialog-backups-list.component';
import { StoragePersistenceService } from '../../imex/storage-persistence/storage-persistence.service';
import { FormsModule } from '@angular/forms';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatAutocomplete, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatOption } from '@angular/material/core';
import { Store } from '@ngrx/store';
import { INBOX_PROJECT } from '../../features/project/project.const';
import { selectUnarchivedProjects } from '../../features/project/store/project.selectors';
import { ASSISTANT_ACCESS_PROJECTS } from '../../ui/formly-assistant-access-settings/assistant-access-projects.token';
import {
  searchSettings,
  SETTINGS_ASSISTANT_ACCESS_TARGET,
  SettingsSearchTab,
  SettingsSearchTarget,
} from '../../features/config/settings-search.util';
import { ASSISTANT_ACCESS_SETTING_ID } from '../../features/config/settings-form.util';
import {
  ABOUT_CATEGORY_INDEX,
  APPEARANCE_CATEGORY_INDEX,
  DATA_CATEGORY_INDEX,
  DESKTOP_CATEGORY_INDEX,
  FEATURES_CATEGORY_INDEX,
  GENERAL_CATEGORY_INDEX,
  getSettingsCategories,
  KEYBOARD_CATEGORY_INDEX,
  NOTIFICATIONS_CATEGORY_INDEX,
  SettingsCategory,
  TASKS_CATEGORY_INDEX,
  TIME_CATEGORY_INDEX,
} from './settings-categories.util';

/**
 * Starts expanded so the feature toggles are visible on opening Settings —
 * the point of leading the default tab with them. Collapsing it sticks until
 * the page is left.
 */
const OPEN_BY_DEFAULT_SECTION_KEY = 'appFeatures';

/**
 * A short window on a touch screen (a phone in landscape, or any phone with the
 * keyboard up). Mirrors `mq-short-touch` in styles/mixins/_media-queries.scss.
 */
const SHORT_TOUCH_MEDIA_QUERY = '(max-height: 500px) and (pointer: coarse)';

/** The Account window shows the sync summary as a tab of its own, outside the category list. */
const ACCOUNT_TAB_INDEX = 9;

const CHANGELOG_URL = 'https://github.com/ac9492/ultra-tasks/releases/latest';
const PRIVACY_POLICY_URL =
  'https://github.com/ac9492/ultra-tasks/blob/main/docs/privacy.md';
const FEEDBACK_URL =
  'https://github.com/ac9492/ultra-tasks/issues/new?template=question.yml';

/** Two beats of the 2s `onboarding-pulse`, then it fades. */
const LINKED_SECTION_HIGHLIGHT_MS = 4000;

@Component({
  selector: 'config-page',
  templateUrl: './config-page.component.html',
  styleUrls: ['./config-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: ASSISTANT_ACCESS_PROJECTS,
      useFactory: () => ({
        inboxId: INBOX_PROJECT.id,
        projects: inject(Store).selectSignal(selectUnarchivedProjects),
      }),
    },
  ],
  imports: [
    ThemeSelectorComponent,
    GlassSettingsComponent,
    AppLockSettingsComponent,
    ConfigSectionComponent,
    ConfigSoundFormComponent,
    TranslatePipe,
    MatIcon,
    MatTooltip,
    MatIconButton,
    MatDialogClose,
    FormsModule,
    MatFormField,
    MatInput,
    MatPrefix,
    MatSuffix,
    MatAutocomplete,
    MatAutocompleteTrigger,
    MatOption,
    NgTemplateOutlet,
    AccountSyncSummaryComponent,
    TauriProfileSwitchComponent,
    AccountAttentionBadgeComponent,
    BuiltInFeaturesComponent,
  ],
})
export class ConfigPageComponent implements OnInit {
  private readonly _cd = inject(ChangeDetectorRef);
  private readonly _injector = inject(Injector);
  private readonly _elRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _content = viewChild<ElementRef<HTMLElement>>('settingsContent');
  private readonly _layout = viewChild<ElementRef<HTMLElement>>('settingsLayout');
  private readonly _route = inject(ActivatedRoute);
  private readonly _providerManager = inject(SyncProviderManager);
  private readonly _pluginBridgeService = inject(PluginBridgeService);
  private readonly _builtInPlugins = inject(BuiltInPluginService);
  private readonly _snackService = inject(SnackService);
  private readonly _shareService = inject(ShareService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _localBackupService = inject(LocalBackupService);
  private readonly _translateService = inject(TranslateService);
  private readonly _isAndroidWebView = inject(IS_ANDROID_WEB_VIEW_TOKEN);
  private readonly _updateCheckService = inject(UpdateCheckService);
  private readonly _appLock = inject(AppLockService);

  readonly configService = inject(GlobalConfigService);
  readonly builtInIds = Object.keys(BUILT_IN_FEATURES) as BuiltInFeatureId[];
  readonly category = {
    general: GENERAL_CATEGORY_INDEX,
    appearance: APPEARANCE_CATEGORY_INDEX,
    features: FEATURES_CATEGORY_INDEX,
    notifications: NOTIFICATIONS_CATEGORY_INDEX,
    account: ACCOUNT_TAB_INDEX,
    about: ABOUT_CATEGORY_INDEX,
  } as const;
  readonly syncSettingsService = inject(SyncConfigService);
  readonly taskWidgetSettingsService = inject(TaskWidgetSettingsService);
  readonly focusModeLocalSettingsService = inject(FocusModeLocalSettingsService);

  T: typeof T = T;

  selectedTabIndex = 0;
  expandedSection: string | null = null;
  expandedField = '';
  colorEditorExpanded = false;
  soundExpanded = false;
  /** A section opened by link (`?section=`) glows briefly so it is found. */
  readonly highlightedSection = signal<string | null>(null);
  private _isDefaultSectionCollapsed = false;

  searchQuery = '';
  /** Flat, cross-tab search hits in tab order. Empty while not searching. */
  searchResults: SettingsSearchTarget[] = [];

  /** Replaced as a whole when the plugin shortcuts change. */
  keyboardSections: ConfigFormConfig = GLOBAL_KEYBOARD_FORM_CONFIG;
  /** Replaced as a whole when the desktop's backup path arrives. */
  dataSections: ConfigFormConfig;
  private readonly _timeSections: ConfigFormConfig;
  globalCfg?: GlobalConfigState;

  // `providerId === null` ⇒ empty state (sync disabled or no provider chosen).
  // switchMap drops stale signal writes if a new sync-config emission arrives
  // before the previous provider probe resolves — the underlying probe promise
  // still runs to completion in the background; only the result is ignored.
  // try/catch keeps the stream alive when isReady() rejects (otherwise the
  // observable error would kill the subscription and freeze the status).
  syncStatus = toSignal(
    this.syncSettingsService.syncSettingsForm$.pipe(
      switchMap((sync) => {
        const providerId = sync.isEnabled
          ? (sync.syncProvider as SyncProviderId | null)
          : null;
        const isEncrypted = !!sync.isEncryptionEnabled;
        if (!providerId) {
          return of({ providerId: null, needsAuth: false, isEncrypted });
        }
        return from(
          (async () => {
            const provider = await this._providerManager.getProviderById(providerId);
            const requiresAuth = !!provider?.getAuthHelper;
            try {
              const isAuthed = !!(await provider?.isReady());
              return { providerId, needsAuth: requiresAuth && !isAuthed, isEncrypted };
            } catch {
              // Don't claim a non-OAuth provider needs auth — only surface
              // the auth pill if the provider could plausibly require it.
              return { providerId, needsAuth: requiresAuth, isEncrypted };
            }
          })(),
        );
      }),
    ),
    { initialValue: { providerId: null, needsAuth: false, isEncrypted: false } },
  );

  /** Browser version only: the browser has not agreed to keep the app's data. */
  readonly isBrowserStorageAtRisk = toSignal(
    from(inject(StoragePersistenceService).isBrowserStorageAtRisk()),
    { initialValue: false },
  );

  appVersion: string = getAppVersionStr();
  versions?: typeof versions = versions;
  isUpdateCheckPossible: boolean = isUpdateCheckPossible();

  private readonly _destroyRef = inject(DestroyRef);
  private readonly _dialogData = inject<Record<string, string> | null>(MAT_DIALOG_DATA, {
    optional: true,
  });
  readonly isTauri = IS_TAURI;
  readonly isTauriLocalProfile = IS_TAURI_LOCAL_PROFILE;
  readonly isAccount = this._dialogData?.['account'] === 'true';
  readonly isPhone = inject(LayoutService).isXs;
  /** A short window on a touch screen: a phone in landscape, or with the keyboard up. */
  readonly isShortTouch = toSignal(
    inject(BreakpointObserver)
      .observe(SHORT_TOUCH_MEDIA_QUERY)
      .pipe(map((result) => result.matches)),
    { initialValue: window.matchMedia(SHORT_TOUCH_MEDIA_QUERY).matches },
  );
  /**
   * Settings is a full-screen drill-down (the category list, then one category at
   * a time) exactly where the shell is a phone or the window is short on a touch
   * screen; everywhere else it is the two-pane window. The styles ask the same
   * question with `mq-drill-down`.
   */
  readonly isDrillDown = computed(() => this.isPhone() || this.isShortTouch());
  /** The primary input is a finger: key-capture fields cannot be filled from a soft keyboard. */
  readonly isTouchPrimary = IS_TOUCH_PRIMARY;
  /** What the window lists, derived from the device: see getSettingsCategories(). */
  readonly categories = computed<SettingsCategory[]>(() =>
    getSettingsCategories({
      hasKeyboardSections: this.keyboardSections.length > 0,
      hasDesktopSections: GLOBAL_DESKTOP_FORM_CONFIG.length > 0,
      isDrillDown: this.isDrillDown(),
      isTouchPrimary: this.isTouchPrimary,
    }),
  );
  readonly changelogUrl = CHANGELOG_URL;
  readonly privacyPolicyUrl = PRIVACY_POLICY_URL;
  readonly feedbackUrl = FEEDBACK_URL;
  private readonly _router = inject(Router);
  private readonly _location = inject(Location);
  // Set when Settings is a dialog: the guard leaves closing on Back to this page,
  // see _onLocationChange().
  private readonly _dialogRef = inject<MatDialogRef<ConfigPageComponent>>(MatDialogRef, {
    optional: true,
  });
  private readonly _title = viewChild<ElementRef<HTMLElement>>('settingsTitle');
  /** This page pushed a history entry for the open category (drill-down only). */
  private _hasCategoryHistoryState = false;
  /** The `history.state` of the entry that category entry sits on: Back returns to exactly it. */
  private _stateBeneathCategory: unknown = null;
  /**
   * Integrations has an entry here even before a connection adds it to the sidebar.
   * Account is a Settings row on phones, where the sidebar has no Account row.
   */
  readonly windowLinks = [
    {
      path: '/integrations',
      label: T.F.INTEGRATIONS.TITLE,
      searchHint: T.PS.REGROUP.FIND_INTEGRATIONS,
      icon: 'hub',
      isPhoneOnly: false,
      hasAccountAttention: false,
    },
    {
      path: '/plugins',
      label: T.PLUGINS.MARKETPLACE,
      searchHint: T.PS.REGROUP.FIND_MARKETPLACE,
      icon: 'storefront',
      isPhoneOnly: false,
      hasAccountAttention: false,
    },
    {
      path: '/account',
      label: T.PS.REFINEMENT.ACCOUNT,
      searchHint: T.PS.REGROUP.FIND_ACCOUNT,
      icon: 'account_circle',
      isPhoneOnly: true,
      // A small "!" while sync needs the user, so the way to Account is marked on a phone too.
      hasAccountAttention: true,
    },
  ];
  readonly visibleWindowLinks = computed(() =>
    this.windowLinks.filter(
      (link) =>
        (!link.isPhoneOnly || this.isPhone()) &&
        (IS_ACCOUNT_AVAILABLE || link.path !== '/account'),
    ),
  );
  private readonly _dateFormat = inject(DateTimeFormatService);
  get dateExamples(): { regional: string; task: string } {
    const sample = new Date(2026, 10, 18, 14, 30);
    return {
      regional:
        this._dateFormat.formatDate(sample) +
        ' · ' +
        this._dateFormat.formatTime(sample.getTime()),
      task: formatTaskDateLabel(sample, '2026-11-05', this._dateFormat.taskDateDisplay()),
    };
  }

  /** The form sections of a category; the template adds what is not a form. */
  sectionsOf(categoryIndex: number): ConfigFormConfig {
    switch (categoryIndex) {
      case GENERAL_CATEGORY_INDEX:
        return GLOBAL_GENERAL_FORM_CONFIG;
      case APPEARANCE_CATEGORY_INDEX:
        return GLOBAL_APPEARANCE_FORM_CONFIG;
      case FEATURES_CATEGORY_INDEX:
        return GLOBAL_FEATURES_FORM_CONFIG;
      case TASKS_CATEGORY_INDEX:
        return GLOBAL_TASKS_FORM_CONFIG;
      case TIME_CATEGORY_INDEX:
        return this._timeSections;
      case NOTIFICATIONS_CATEGORY_INDEX:
        return GLOBAL_NOTIFICATIONS_FORM_CONFIG;
      case KEYBOARD_CATEGORY_INDEX:
        return this.keyboardSections;
      case DESKTOP_CATEGORY_INDEX:
        return GLOBAL_DESKTOP_FORM_CONFIG;
      case DATA_CATEGORY_INDEX:
        return this.dataSections;
      default:
        return [];
    }
  }
  readonly getSectionId = getSectionId;

  mobileCategoryVisible = false;

  /** The drill-down shows one category, with its own header, instead of the list. */
  get isCategoryOpen(): boolean {
    return this.isDrillDown() && this.mobileCategoryVisible && !this.isAccount;
  }
  /** In the short drill-down the search sits in the window header, on the list only. */
  get isSearchInHeader(): boolean {
    return this.isShortTouch() && !this.isAccount && !this.isCategoryOpen;
  }
  get categoryTitle(): string {
    return this._selectedCategory()?.label ?? '';
  }
  /** The title of the window: the open category inside the drill-down. */
  get headerTitle(): string {
    if (this.isAccount) {
      return T.PS.REFINEMENT.ACCOUNT;
    }
    return (
      (this.isCategoryOpen && this._selectedCategory()?.label) || T.PS.GLOBAL_SETTINGS
    );
  }

  constructor() {
    // The timers' lengths have their own dialogs: link to them, next to the
    // other focus settings, instead of only from inside a running focus screen.
    this._timeSections = GLOBAL_TIME_FORM_CONFIG.map((section) =>
      section.key === 'focusMode'
        ? {
            ...section,
            actions: [
              {
                label: T.PS.REGROUP.POMODORO,
                icon: 'timer',
                isRow: true,
                onClick: () => this._openPomodoroSettings(),
              },
              {
                label: T.PS.REGROUP.FLOWTIME,
                icon: 'timelapse',
                isRow: true,
                onClick: () => this._openFlowtimeSettings(),
              },
            ],
          }
        : section,
    );
    // "Browse backups" lives on the Import/Export section so every platform
    // (incl. web, which has no automatic backups) can reach the recovery ring.
    this.dataSections = GLOBAL_DATA_FORM_CONFIG.map((section) =>
      section.customSection === 'FILE_IMPORT_EXPORT'
        ? {
            ...section,
            actions: [
              ...(section.actions ?? []),
              {
                label: T.GCF.AUTO_BACKUPS.BROWSE,
                icon: 'history',
                onClick: () => {
                  this._matDialog.open(DialogBackupsListComponent, {
                    restoreFocus: true,
                  });
                },
              },
            ],
          }
        : section,
    );

    // NOTE: needs special handling cause of the async stuff
    if (this._isAndroidWebView) {
      this.dataSections = [
        ...this.dataSections,
        getAutomaticBackUpFormCfg(
          undefined,
          [
            {
              label: T.GCF.AUTO_BACKUPS.D_LIST.CLEAR_ALL,
              icon: 'delete_sweep',
              onClick: () => this.clearBackups(),
            },
            {
              label: T.GCF.AUTO_BACKUPS.RESTORE_LATEST,
              icon: 'settings_backup_restore',
              onClick: () =>
                this._localBackupService.restoreLatestMobileBackupFromSettings(),
            },
          ],
          this._lastBackupInfo(),
        ),
      ];
    } else if (IS_DESKTOP) {
      void desktopBackupFiles()
        .getBackupPath()
        .then((backupPath) => {
          this.dataSections = [
            ...this.dataSections,
            getAutomaticBackUpFormCfg(backupPath, [
              ...(IS_TAURI
                ? [
                    {
                      label: T.GLOBAL_SNACK.FILE_DOWNLOADED_BTN,
                      icon: 'folder_open',
                      onClick: () => void tauriDesktop.openBackupFolder(),
                    },
                  ]
                : []),
              {
                label: T.GCF.AUTO_BACKUPS.D_LIST.CLEAR_ALL,
                icon: 'delete_sweep',
                onClick: () => this.clearBackups(),
              },
            ]),
          ];
          this._cd.detectChanges();
        });
    }

    // Use effect to react to plugin shortcuts changes for live updates
    effect(() => {
      const shortcuts = this._pluginBridgeService.shortcuts();
      // eslint-disable-next-line local-rules/no-user-content-in-logs -- grandfathered log baseline (2026-09), not yet triaged
      Log.log('Plugin shortcuts changed:', { shortcuts });
      this._updateKeyboardFormWithPluginShortcuts(shortcuts);
    });

    // The window grows or shrinks across the drill-down breakpoint with a category
    // open that the other layout does not list (About): fall back to the first.
    effect(() => {
      const categories = this.categories();
      if (
        this.selectedTabIndex !== ACCOUNT_TAB_INDEX &&
        !categories.some((category) => category.index === this.selectedTabIndex)
      ) {
        this.selectedTabIndex = categories[0].index;
        this._cd.markForCheck();
      }
    });
  }

  /**
   * Pre-formatted "Last backup: <date>" line for the mobile auto-backups section
   * (#7901), or undefined when no local backup has run yet. Reflects the time as
   * of opening Settings — good enough for a "you're protected" indicator without
   * wiring a live subscription. Uses toLocaleString() to match the Electron
   * restore prompt's date formatting.
   */
  private _lastBackupInfo(): string | undefined {
    const ts = this._localBackupService.getLastBackupTime();
    if (ts === null) {
      return undefined;
    }
    return this._translateService.instant(T.GCF.AUTO_BACKUPS.LAST_BACKUP_INFO, {
      date: new Date(ts).toLocaleString(),
    });
  }

  ngOnInit(): void {
    this.configService.cfg$
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((cfg) => {
        this.globalCfg = cfg;
      });

    // Check for tab query parameter and set selected tab
    (this._dialogData ? of(this._dialogData) : this._route.queryParams)
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((params) => {
        if (IS_DESKTOP && params['section'] === ASSISTANT_ACCESS_SETTING_ID) {
          this.goToSearchResult(SETTINGS_ASSISTANT_ACCESS_TARGET);
          return;
        }
        if (params['tab'] !== undefined) {
          const tabIndex = parseInt(params['tab'], 10);
          // Links to the former Productivity tab
          const index = tabIndex === 3 ? TIME_CATEGORY_INDEX : tabIndex;
          if (index === ACCOUNT_TAB_INDEX || this._isCategoryListed(index)) {
            this.selectedTabIndex = index;
            this._cd.detectChanges();
          }
        }
        if (params['section'] !== undefined) {
          this.expandedSection = params['section'];
          const index = this._categoryOfSection(params['section']);
          // A phone has no keyboard category (and the Android app no shortcuts at all).
          if (index !== undefined && this._isCategoryListed(index)) {
            this.selectedTabIndex = index;
          }
          this._cd.detectChanges();
          this._revealLinkedSection(params['section']);
        }
        this.mobileCategoryVisible =
          params['tab'] !== undefined || params['section'] !== undefined;
      });

    // Settings does not close itself on a location change (see the guard): in the
    // drill-down Back first returns from a category to the list.
    const locationSub = this._location.subscribe(() => this._onLocationChange());
    this._destroyRef.onDestroy(() => {
      locationSub.unsubscribe();
      if (
        this._hasCategoryHistoryState &&
        window.history.state?.[HISTORY_STATE.SETTINGS_CATEGORY]
      ) {
        // Closed with a category open (the header's close button): drop the entry
        // this page pushed, or the next Back would have nothing to close.
        this._hasCategoryHistoryState = false;
        window.history.back();
      }
    });
  }

  private _updateKeyboardFormWithPluginShortcuts(shortcuts: PluginShortcutCfg[]): void {
    const [keyboardSection] = this.keyboardSections;

    // The Android app has no keyboard section (isHideForAndroidApp): nothing to update.
    if (!keyboardSection) {
      return;
    }

    // Remove existing plugin shortcuts and header from the form
    const filteredItems = (keyboardSection.items || []).filter((item) => {
      // Remove plugin shortcut items
      if (item.key?.toString().startsWith('plugin_')) {
        return false;
      }
      // Remove plugin shortcuts header
      if (
        item.type === 'tpl' &&
        item.templateOptions?.text ===
          (T.GCF.KEYBOARD.PLUGIN_SHORTCUTS || 'Plugin Shortcuts')
      ) {
        return false;
      }
      return true;
    });

    // Add current plugin shortcuts to the form
    let newItems = [...filteredItems];
    if (shortcuts.length > 0) {
      const pluginShortcutItems = createPluginShortcutFormItems(shortcuts);
      newItems = [...filteredItems, ...pluginShortcutItems];
      Log.log(`Updated keyboard form with ${shortcuts.length} plugin shortcuts`);
    } else {
      Log.log('No plugin shortcuts to add to keyboard form');
    }

    // New objects, so Angular detects the change
    this.keyboardSections = [{ ...keyboardSection, items: newItems }];

    // Trigger change detection
    this._cd.detectChanges();
  }

  async openSyncCfgDialog(): Promise<void> {
    if (IS_TAURI && !IS_TAURI_LOCAL_PROFILE) {
      // An account is the only way to sync there.
      this._matDialog.closeAll();
      await this._router.navigateByUrl(ACCOUNT_PAGE_ROUTE);
      return;
    }
    const { DialogSyncCfgComponent } =
      await import('../../imex/sync/dialog-sync-cfg/dialog-sync-cfg.component');
    this._matDialog.open(DialogSyncCfgComponent);
  }

  saveGlobalCfg($event: {
    sectionKey: GlobalConfigFormSectionKey | ProjectCfgFormKey;
    config: Record<string, unknown>;
  }): void {
    const config = $event.config;
    const formSectionKey = $event.sectionKey;

    if (!formSectionKey || !config) {
      throw new Error('Not enough data');
    }

    // taskWidget is per-instance (not synced) — handled by a dedicated service
    if (formSectionKey === 'taskWidget') {
      this.taskWidgetSettingsService.update(config as Partial<TaskWidgetConfig>);
      return;
    }

    // focusModeLocal is per-instance (not synced) — handled by a dedicated service
    if (formSectionKey === 'focusModeLocal') {
      const localCfg = config as Partial<FocusModeLocalConfig>;
      const wasNotifyOn =
        this.focusModeLocalSettingsService.settings().isNotifyOnSessionEnd;
      this.focusModeLocalSettingsService.update(localCfg);
      // Prompt only on the opt-in click: browsers ignore prompts without a gesture
      if (localCfg.isNotifyOnSessionEnd && !wasNotifyOn) {
        void this._ensureFocusNotificationPermission();
      }
      return;
    }

    // From here on we know it's a real GlobalConfigState section.
    const sectionKey = formSectionKey as GlobalConfigSectionKey;

    if ((NEW_INSTALL_CONFIG_SECTION_KEYS as readonly string[]).includes(sectionKey)) {
      // Sync only the fields that changed, never this device's untouched defaults.
      const changed = getChangedConfigFields<Record<string, unknown>>(
        (this.configService.cfg()?.[sectionKey] as Record<string, unknown>) ?? {},
        config,
      );
      if (Object.keys(changed).length > 0) {
        this.configService.updateSection(sectionKey, changed);
      }
      return;
    }

    this.configService.updateSection(sectionKey, config);
  }

  /**
   * Recomputes the result list. Done on input rather than in a `computed()`
   * because the per-tab configs are plain fields reassigned after construction
   * (plugin shortcuts, the Electron backup path).
   */
  onSearchChange(query: unknown): void {
    // Picking an option makes the autocomplete write the result object back
    // into the model — ignore it, `goToSearchResult` clears the field anyway.
    this.searchQuery = typeof query === 'string' ? query : '';
    this.searchResults = searchSettings(
      this.categories().map(
        ({ index, label }): SettingsSearchTab => ({
          tabIndex: index,
          labelKey: label,
          sections: this.sectionsOf(index),
        }),
      ),
      this.searchQuery,
      (key) => this._translateService.instant(key),
      [
        ...this._builtInSearchTargets(),
        ...this._appLockSearchTargets(),
        ...this._windowSearchTargets(),
      ],
    );
  }

  /** The rows that leave Settings, so "sync" or "plugins" is not a dead end. */
  private _windowSearchTargets(): SettingsSearchTarget[] {
    return this.windowLinks
      .filter((link) => IS_ACCOUNT_AVAILABLE || link.path !== '/account')
      .map((link) => ({
        labelKey: link.label,
        descriptionKey: link.searchHint,
        tabLabelKey: link.searchHint,
        tabIndex: GENERAL_CATEGORY_INDEX,
        scrollSelector: '',
        route: link.path,
      }));
  }

  private _appLockSearchTargets(): SettingsSearchTarget[] {
    return this._appLock.support()
      ? [
          {
            labelKey: T.APP_LOCK.TITLE,
            descriptionKey: T.APP_LOCK.SEARCH_HINT,
            tabLabelKey: T.PS.TABS.GENERAL,
            tabIndex: GENERAL_CATEGORY_INDEX,
            scrollSelector: 'app-lock-settings',
          },
        ]
      : [];
  }

  private _builtInSearchTargets(): SettingsSearchTarget[] {
    const states = this._builtInPlugins.states();
    return this.builtInIds
      .filter(
        (id) =>
          states.has(id) &&
          (this._builtInPlugins.supports(id) || states.get(id)?.isEnabled),
      )
      .map((id) => ({
        labelKey: BUILT_IN_FEATURES[id].label,
        descriptionKey: BUILT_IN_FEATURES[id].description,
        tabLabelKey: T.PS.REGROUP.FEATURES,
        tabIndex: FEATURES_CATEGORY_INDEX,
        scrollSelector: `[data-plugin-id="${id}"]`,
      }));
  }

  selectCategory(index: number): void {
    this.selectedTabIndex = index;
    this._showCategory();
    this._content()?.nativeElement.scrollTo({ top: 0 });
    this._layout()?.nativeElement.scrollTo({ top: 0 });
  }

  /**
   * The header's back arrow in the drill-down. It goes through the history entry
   * pushed with the category, so it and the system Back are one path.
   */
  backToList(): void {
    if (this._hasCategoryHistoryState) {
      window.history.back();
      return;
    }
    this.mobileCategoryVisible = false;
    this._focusTitle();
  }

  /** Opens the selected category; in the drill-down it is a step Back undoes. */
  private _showCategory(): void {
    this.mobileCategoryVisible = true;
    if (this.isDrillDown() && !this.isAccount && !this._hasCategoryHistoryState) {
      this._stateBeneathCategory = window.history.state ?? null;
      window.history.pushState(
        { ...window.history.state, [HISTORY_STATE.SETTINGS_CATEGORY]: true },
        '',
      );
      this._hasCategoryHistoryState = true;
    }
    this._focusTitle();
  }

  /**
   * A location change: Back, Forward, or a hash that is typed or loaded. The window
   * does not close itself on them (the guard opens it with `closeOnNavigation:
   * false`). Back from a category of the drill-down goes to the list, and that is
   * the only one it keeps the window open for: anything else leaves Settings as it
   * always did, a route that changes under an open category included.
   */
  private _onLocationChange(): void {
    if (this._isCategoryEntryPopped()) {
      this._hasCategoryHistoryState = false;
      this.mobileCategoryVisible = false;
      this._cd.markForCheck();
      this._focusTitle();
      return;
    }
    // The entry pushed with the category is no longer ours to pop.
    this._hasCategoryHistoryState = false;
    if (this._dialogRef?.getState() === MatDialogState.OPEN) {
      this._dialogRef.close();
    }
  }

  /**
   * Back from the category's own history entry lands on exactly the state it was
   * pushed on top of. Loading the same URL again (a hash that is typed, a link, a
   * test harness) replaces the entry with a fresh state: not a Back.
   */
  private _isCategoryEntryPopped(): boolean {
    const state = window.history.state;
    return (
      this._hasCategoryHistoryState &&
      !state?.[HISTORY_STATE.SETTINGS_CATEGORY] &&
      JSON.stringify(state ?? null) === JSON.stringify(this._stateBeneathCategory)
    );
  }

  /** Links name a section, so they keep working when it moves to another category. */
  private _categoryOfSection(sectionId: string): number | undefined {
    switch (sectionId) {
      case 'appearance':
        return APPEARANCE_CATEGORY_INDEX;
      case 'sound':
        return NOTIFICATIONS_CATEGORY_INDEX;
      // Backups, import and export: the first-run Restore and Import land here.
      case 'data':
        return DATA_CATEGORY_INDEX;
    }
    return this.categories().find((category) =>
      this.sectionsOf(category.index).some(
        (section) => getSectionId(section) === sectionId,
      ),
    )?.index;
  }

  private async _openPomodoroSettings(): Promise<void> {
    const { DialogPomodoroSettingsComponent } =
      await import('../../features/focus-mode/dialog-pomodoro-settings/dialog-pomodoro-settings.component');
    this._matDialog.open(DialogPomodoroSettingsComponent, { restoreFocus: true });
  }

  private async _openFlowtimeSettings(): Promise<void> {
    const { DialogFlowtimeSettingsComponent } =
      await import('../../features/focus-mode/dialog-flowtime-settings/dialog-flowtime-settings.component');
    this._matDialog.open(DialogFlowtimeSettingsComponent, { restoreFocus: true });
  }

  private _isCategoryListed(index: number): boolean {
    return this.categories().some((category) => category.index === index);
  }

  private _selectedCategory(): SettingsCategory | undefined {
    return this.categories().find((category) => category.index === this.selectedTabIndex);
  }

  /**
   * In the drill-down the header changes under the user's finger or a screen
   * reader: continue at the new title, as the category list and its buttons are gone.
   */
  private _focusTitle(): void {
    if (!this.isDrillDown()) {
      return;
    }
    afterNextRender(() => this._title()?.nativeElement.focus({ preventScroll: true }), {
      injector: this._injector,
    });
  }

  openWindow(path: string): void {
    this._matDialog.getDialogById('settings-window')?.close();
    void this._router.navigateByUrl(path);
  }

  clearBackups(): void {
    this._matDialog.open(DialogBackupsListComponent, { data: { confirmClear: true } });
  }

  /** Jumps to a hit: right tab, section expanded, scrolled into view. */
  goToSearchResult(target: SettingsSearchTarget): void {
    this.onSearchChange('');
    if (target.route) {
      this.openWindow(target.route);
      return;
    }
    this.expandedField = '';
    this._cd.detectChanges();
    this.selectedTabIndex = target.tabIndex;
    this.expandedSection = target.sectionKey ?? null;
    this._showCategory();
    this.expandedField = target.fieldKey ?? '';
    this.colorEditorExpanded = target.scrollSelector === '.theme-select';
    this.soundExpanded = target.scrollSelector === '.sound-section';
    this._cd.detectChanges();
    afterNextRender(
      () => {
        const section = this._elRef.nativeElement.querySelector<HTMLElement>(
          target.scrollSelector,
        );
        const field = target.fieldKey
          ? section?.querySelector<HTMLElement>(
              '[data-setting-key="' + CSS.escape(target.fieldKey) + '"]',
            )
          : null;
        const destination = field ?? section;
        destination?.scrollIntoView({ behavior: getScrollBehavior(), block: 'center' });
        const focusTarget =
          destination?.querySelector<HTMLElement>(
            ':is(input, select, textarea, button, [role="combobox"], [role="switch"]):not(:disabled)',
          ) ?? destination;
        focusTarget?.focus({ preventScroll: true });
      },
      { injector: this._injector },
    );
  }

  private _revealLinkedSection(sectionKey: string): void {
    // The tab's content renders after this, so look for the section a tick later.
    setTimeout(() =>
      this._elRef.nativeElement
        .querySelector<HTMLElement>(`.section-${sectionKey}`)
        ?.scrollIntoView({ behavior: getScrollBehavior(), block: 'center' }),
    );
    this.highlightedSection.set(sectionKey);
    // shortcut: an untracked timer, harmless after destroy (it only resets a signal)
    setTimeout(() => this.highlightedSection.set(null), LINKED_SECTION_HIGHLIGHT_MS);
  }

  /** Shared `[isExpanded]` check for the `config-section` repeated across every tab. */
  isSectionExpanded(section: GenericConfigFormSection): boolean {
    return (
      getSectionId(section) === this.expandedSection ||
      section.customSection === this.expandedSection ||
      (section.key === OPEN_BY_DEFAULT_SECTION_KEY && !this._isDefaultSectionCollapsed)
    );
  }

  /**
   * Forgets the expanded section once it is collapsed by hand, so selecting its
   * search result again changes `[isExpanded]` and reopens it (#9643).
   */
  onSectionExpandedChange(section: GenericConfigFormSection, isExpanded: boolean): void {
    if (section.key === OPEN_BY_DEFAULT_SECTION_KEY) {
      this._isDefaultSectionCollapsed = !isExpanded;
      // Only drop `expandedSection` if it points here — another section's
      // search-driven expansion must survive collapsing this one.
      if (!isExpanded && this.expandedSection === section.key) {
        this.expandedSection = null;
      }
      return;
    }
    if (!isExpanded && this.isSectionExpanded(section)) {
      this.expandedSection = null;
    }
  }

  getGlobalCfgSection(
    sectionKey: GlobalConfigFormSectionKey | ProjectCfgFormKey,
  ): GlobalSectionConfig {
    if (sectionKey === 'taskWidget') {
      return this.taskWidgetSettingsService.settings() as GlobalSectionConfig;
    }
    if (sectionKey === 'focusModeLocal') {
      return this.focusModeLocalSettingsService.settings() as GlobalSectionConfig;
    }
    return (this.globalCfg as unknown as Record<string, GlobalSectionConfig>)[sectionKey];
  }

  showLogs(): void {
    this._matDialog.open(DialogLogsComponent, {
      data: { logs: Log.exportLogHistory() },
    });
  }

  private async _ensureFocusNotificationPermission(): Promise<void> {
    if (await requestBrowserNotificationPermission()) {
      return;
    }
    // Revert so the checkbox reflects that nothing will be shown
    this.focusModeLocalSettingsService.update({ isNotifyOnSessionEnd: false });
    this._snackService.open({
      type: 'ERROR',
      msg: T.GCF.FOCUS_MODE_LOCAL.S_NOTIFICATION_PERMISSION_DENIED,
    });
  }

  checkForUpdates(): void {
    this._updateCheckService.checkForUpdate({ isUserTriggered: true });
  }

  async copyVersionToClipboard(text: string): Promise<void> {
    const result = await this._shareService.copyToClipboard(text);
    if (!result.success) {
      this._snackService.open({
        type: 'ERROR',
        msg: T.PS.FAILED_TO_COPY_TO_CLIPBOARD,
      });
    }
  }
}
import { formatTaskDateLabel } from '../../core/date-time-format/task-date-display';
import { getScrollBehavior } from '../../util/prefers-reduced-motion';
