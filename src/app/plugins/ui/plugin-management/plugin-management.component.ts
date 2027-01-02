import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { PluginService } from '../../plugin.service';
import { PluginInstance } from '../../plugin-api.model';
import { PluginMetaPersistenceService } from '../../plugin-meta-persistence.service';
import { PluginConfigService } from '../../plugin-config.service';
import { MAX_PLUGIN_ZIP_SIZE } from '../../plugin.const';
import { MatSlideToggle, MatSlideToggleChange } from '@angular/material/slide-toggle';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatChip, MatChipSet } from '@angular/material/chips';
import { MatTooltip } from '@angular/material/tooltip';
import { MatError } from '@angular/material/form-field';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { PluginIconComponent } from '../plugin-icon/plugin-icon.component';
import { IS_ELECTRON, IS_ELECTRON_TOKEN } from '../../../app.constants';
import { PluginLog } from '../../../core/log';
import { SnackService } from '../../../core/snack/snack.service';
import { PluginBridgeService } from '../../plugin-bridge.service';
import { DEFAULT_LANGUAGE, LanguageCode } from '../../../core/locale.constants';
import { GlobalConfigService } from '../../../features/config/global-config.service';
import { escapeHtml } from '../../../util/escape-html';
import { getUploadedPluginIds } from '../../plugin-state.model';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { firstValueFrom } from 'rxjs';
import { Store } from '@ngrx/store';
import { Router } from '@angular/router';
import { selectAll as selectAllIssueProviders } from '../../../features/issue/store/issue-provider.selectors';
import COMMUNITY_PLUGINS_DATA from '../../../../assets/community-plugins.json';
import { PluginApiAccess, PluginSecurityService } from '../../plugin-security';
import { Capacitor } from '@capacitor/core';
import {
  CommunityPlugin,
  CommunityPluginDownloadError,
  CommunityPluginDownloadFailure,
  CommunityPluginRelease,
  CommunityPluginStatus,
  compareVersions,
  downloadVerifiedCommunityPlugin,
  getCommunityPluginStatus,
} from '../../util/community-plugin.util';
import { RepoPluginPreview, RepoPluginService } from '../../repo-plugin.service';
import { MarketplaceCatalogService } from '../../marketplace-catalog.service';
import {
  isOfficialEntry,
  MarketplaceCatalogEntry,
} from '../../marketplace-catalog.model';
import { ALL_TASKS_REPORT_SCOPE } from '../../marketplace-report-data.service';
import { MarketplaceSummaryDialogComponent } from '../marketplace-summary-dialog/marketplace-summary-dialog.component';
import {
  MarketplaceInstallation,
  MarketplaceInstallationError,
  MarketplaceInstallationsService,
} from '../../marketplace-installations.service';
import { MarketplaceCatalogComponent } from '../marketplace-catalog/marketplace-catalog.component';
import { MarketplaceSubmissionsComponent } from '../marketplace-submissions/marketplace-submissions.component';
import {
  repoPluginErrorKey,
  RepoPluginDialogComponent,
  RepoPluginDialogData,
} from '../repo-plugin-dialog/repo-plugin-dialog.component';

const COMMUNITY_DOWNLOAD_ERROR_KEYS: Record<CommunityPluginDownloadFailure, string> = {
  download: T.PLUGINS.COMMUNITY_DOWNLOAD_FAILED,
  tooLarge: T.PLUGINS.COMMUNITY_DOWNLOAD_TOO_LARGE,
  hashMismatch: T.PLUGINS.COMMUNITY_HASH_MISMATCH,
  manifestMismatch: T.PLUGINS.COMMUNITY_MANIFEST_MISMATCH,
};

const REPO_RELEASE_DIALOG_ID = 'personal-repo-release';
type PluginBrowserView = 'installed' | 'discover' | 'submissions';

type RepoUpdateCheck = { id: string; installedVersion: string } & (
  | { state: 'checking' | 'current' }
  | { state: 'ready'; candidate: RepoPluginPreview }
  | { state: 'error'; message: string }
);

interface PluginManifestAuthor {
  author?: unknown;
}

/**
 * The app's Chinese codes stand for scripts, not regions: `zh` is Simplified
 * and `zh-tw` is Traditional. Read literally, `zh-tw` would be "Chinese (Taiwan)".
 */
const LANGUAGE_CODE_TO_BCP47: Readonly<Record<string, string>> = {
  [LanguageCode.zh]: 'zh-Hans',
  [LanguageCode.zh_tw]: 'zh-Hant',
};

const createLanguageDisplayNames = (locale: string): Intl.DisplayNames | null => {
  try {
    return new Intl.DisplayNames([locale], {
      type: 'language',
      languageDisplay: 'standard',
    });
  } catch {
    return null;
  }
};

/** Never throws: an unknown or malformed code is shown as is. */
const getLanguageName = (
  displayNames: Intl.DisplayNames | null,
  code: string,
): string => {
  try {
    return displayNames?.of(LANGUAGE_CODE_TO_BCP47[code] ?? code) ?? code;
  } catch {
    return code;
  }
};

@Component({
  selector: 'plugin-management',
  templateUrl: './plugin-management.component.html',
  styleUrls: ['./plugin-management.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatSlideToggle,
    MatIcon,
    MatProgressSpinner,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatIconButton,
    MatChip,
    MatChipSet,
    MatError,
    MatTooltip,
    TranslatePipe,
    PluginIconComponent,
    MatFormField,
    MatPrefix,
    MatSuffix,
    MatInput,
    MatSelect,
    MatOption,
    MarketplaceSubmissionsComponent,
    MarketplaceCatalogComponent,
  ],
})
export class PluginManagementComponent implements OnInit {
  private readonly _pluginService = inject(PluginService);
  private readonly _pluginMetaPersistenceService = inject(PluginMetaPersistenceService);
  private readonly _pluginConfigService = inject(PluginConfigService);
  private readonly _repoPlugins = inject(RepoPluginService);
  private readonly _marketplaceCatalog = inject(MarketplaceCatalogService);
  private readonly _reviewed = inject(MarketplaceInstallationsService);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _translateService = inject(TranslateService);
  private readonly _globalConfigService = inject(GlobalConfigService);
  private readonly _dialog = inject(MatDialog);
  private readonly _store = inject(Store);
  private readonly _router = inject(Router);
  private readonly _pluginBridge = inject(PluginBridgeService);
  private readonly _pluginSecurity = inject(PluginSecurityService);
  private readonly _snackService = inject(SnackService);
  private readonly _allIssueProviders = this._store.selectSignal(selectAllIssueProviders);

  /** Current UI language; follows `TranslateService.use()` so a switch re-renders. */
  private readonly _uiLang = toSignal(
    this._translateService.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this._translateService.getCurrentLang() },
  );

  /** One formatter per UI language, shared by every plugin card. */
  private readonly _languageDisplayNames = computed(() =>
    createLanguageDisplayNames(this._uiLang() || DEFAULT_LANGUAGE),
  );

  readonly communityPlugins = signal<CommunityPlugin[]>(
    [...(COMMUNITY_PLUGINS_DATA as CommunityPlugin[])].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    ),
  );

  /** Versions of uploaded plugins, by id; listed entries are matched against these. */
  private readonly _uploadedPluginVersions = computed(() => {
    const versions = new Map<string, string>();
    for (const [id, state] of this._pluginService.pluginStates()) {
      if (state.type === 'uploaded') {
        versions.set(id, state.manifest.version);
      }
    }
    return versions;
  });

  readonly communityPluginRows = computed(() => {
    const versions = this._uploadedPluginVersions();
    const states = this.pluginStates();
    return this.communityPlugins().map((plugin) => {
      if (plugin.id && states.get(plugin.id)?.linkedRelease) {
        return { plugin, status: 'repoLinked' as const };
      }
      const status: CommunityPluginStatus = plugin.id
        ? getCommunityPluginStatus(plugin, versions.get(plugin.id))
        : 'notInstalled';
      return { plugin, status };
    });
  });

  private readonly _initialState = getInitialPluginBrowserState(
    inject(MAT_DIALOG_DATA, { optional: true }),
  );
  readonly isOfficial = isOfficialEntry;
  readonly view = signal<PluginBrowserView>(this._initialState.view);
  readonly supportsRepoLink = inject(IS_ELECTRON_TOKEN);
  readonly startSubmission = signal(false);
  readonly catalogLoading = signal(false);
  readonly catalogFailed = signal(false);
  readonly reviewedBusy = signal(false);
  readonly reviewedRevocations = this._reviewed.revoked;
  private readonly _selectedListing = signal<{ id: string; sha256: string } | null>(null);
  readonly selectedMarketplaceListing = computed(() => {
    const selected = this._selectedListing();
    return selected
      ? (this._marketplaceCatalog
          .entries()
          .find(
            (entry) => entry.id === selected.id && entry.sha256 === selected.sha256,
          ) ?? null)
      : null;
  });
  readonly reviewedInstallations = this._reviewed.installations;
  readonly selectedMarketplaceAction = computed(() => {
    const listing = this.selectedMarketplaceListing();
    if (!listing) return null;
    const current = this.reviewedInstallations().find(
      ({ entry }) => entry.id === listing.id,
    );
    if (!current) return 'install' as const;
    if (current.entry.sha256 === listing.sha256) return 'installed' as const;
    return compareVersions(listing.version, current.entry.version) === 1
      ? ('update' as const)
      : null;
  });
  readonly isRepoInstallView = computed(
    () => this.supportsRepoLink && this.view() === 'installed',
  );
  readonly searchQuery = signal('');
  readonly typeFilter = signal<'all' | 'integration' | 'plugin'>(this._initialState.type);
  private readonly _searchTerms = computed(() =>
    this.searchQuery().trim().toLocaleLowerCase().split(/\s+/),
  );
  private readonly _communityIntegrationIds = computed(
    () =>
      new Set(
        this.communityPlugins()
          .filter((entry) => entry.category === 'integration')
          .map((entry) => entry.id),
      ),
  );
  readonly pageIndex = signal(0);
  readonly pageSize = 24;
  private readonly _results = viewChild<ElementRef<HTMLElement>>('results');
  private readonly _catalogView = viewChild(MarketplaceCatalogComponent);
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _injector = inject(Injector);
  private _discoverScroll = { resultsTop: 0, hostTop: 0 };
  private readonly _fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  readonly filteredMarketplaceListings = computed(() =>
    this._marketplaceCatalog
      .entries()
      .filter((entry) =>
        this._matchesTerms(entry.name, entry.description, entry.owner, entry.id),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.resultCount() / this.pageSize)),
  );
  readonly currentPage = computed(() => Math.min(this.pageIndex(), this.pageCount() - 1));
  readonly visibleMarketplaceListings = computed(() => {
    const start = this.currentPage() * this.pageSize;
    return this.filteredMarketplaceListings().slice(start, start + this.pageSize);
  });

  ngOnInit(): void {
    if (this.view() === 'discover' || this.reviewedInstallations().length) {
      void this.refreshMarketplaceCatalog();
    }
  }

  setView(view: PluginBrowserView): void {
    if (view === 'submissions' && !this.supportsRepoLink) return;
    this._selectedListing.set(null);
    this._discoverScroll = { resultsTop: 0, hostTop: 0 };
    this.startSubmission.set(false);
    this.view.set(view);
    this.goToPage(0);
    if (
      view === 'discover' ||
      (view === 'installed' && this.reviewedInstallations().length)
    ) {
      void this.refreshMarketplaceCatalog();
    }
  }

  openMarketplaceSubmission(): void {
    if (!this.supportsRepoLink) return;
    this.setView('submissions');
    this.startSubmission.set(true);
  }

  openMarketplaceListing(id: string): void {
    const entry = this._marketplaceCatalog.entries().find((item) => item.id === id);
    if (entry) this.openApprovedMarketplaceListing(entry);
  }

  openApprovedMarketplaceListing(listing: { id: string; sha256: string }): void {
    if (this.view() !== 'discover') this.setView('discover');
    if (!this.selectedMarketplaceListing()) {
      this._discoverScroll = {
        resultsTop: this._results()?.nativeElement.scrollTop ?? 0,
        hostTop: this._host.nativeElement.scrollTop,
      };
    }
    this._selectedListing.set(listing);
    this._scrollResults();
    afterNextRender(() => this._catalogView()?.focusDetail(), {
      injector: this._injector,
    });
  }

  closeMarketplaceListing(): void {
    const id = this._selectedListing()?.id;
    this._selectedListing.set(null);
    afterNextRender(
      () => {
        this._scrollResults(
          this._discoverScroll.resultsTop,
          this._discoverScroll.hostTop,
        );
        this._catalogView()?.restoreBrowseFocus(id);
      },
      { injector: this._injector },
    );
  }

  async acceptReviewedRelease(entry: MarketplaceCatalogEntry): Promise<void> {
    if (this.reviewedBusy()) return;
    const current = this.reviewedInstallations().find(
      (record) => record.entry.id === entry.id,
    );
    if (current?.entry.sha256 === entry.sha256) return;
    const labels = T.PLUGINS.SUBMISSIONS;
    const controller = new AbortController();
    const detach = this._destroyRef.onDestroy(() => controller.abort());
    this.reviewedBusy.set(true);
    this.uploadError.set(null);
    try {
      if (current) {
        const confirmed = await firstValueFrom(
          this._dialog
            .open(DialogConfirmComponent, {
              restoreFocus: true,
              data: {
                title:
                  entry.name + ' · v' + current.entry.version + ' → v' + entry.version,
                message: labels.REVIEWED_UPDATE_HELP,
                okTxt: labels.APPROVE_REVIEWED_UPDATE,
              },
            })
            .afterClosed(),
        );
        if (confirmed !== true || controller.signal.aborted) return;
        await this._reviewed.update(entry, current.entry.sha256, controller.signal);
      } else {
        await this._reviewed.install(entry, controller.signal);
      }
      this._snackService.open({
        type: 'SUCCESS',
        msg: current ? labels.REVIEWED_UPDATED : labels.REVIEWED_INSTALLED,
      });
      this.setView('installed');
    } catch (error) {
      if (!controller.signal.aborted)
        this._showReviewedError(error, labels.REVIEWED_INSTALL_FAILED);
    } finally {
      if (!this._destroyRef.destroyed) {
        detach();
        this.reviewedBusy.set(false);
      }
    }
  }

  runReviewedReport({ entry }: MarketplaceInstallation): void {
    this._dialog.open(MarketplaceSummaryDialogComponent, {
      data: { scope: ALL_TASKS_REPORT_SCOPE, reportId: entry.id },
    });
  }

  setReviewedEnabled(
    installation: MarketplaceInstallation,
    change: MatSlideToggleChange,
  ): void {
    try {
      this.uploadError.set(null);
      this._reviewed.setEnabled(installation.entry.id, change.checked);
    } catch (error) {
      change.source.checked = installation.enabled;
      this._showReviewedError(error, T.PLUGINS.SUBMISSIONS.REVIEWED_CHANGE_FAILED);
    }
  }

  async removeReviewedReport(installation: MarketplaceInstallation): Promise<void> {
    if (
      !(await this._confirmInDialog(
        T.PLUGINS.CONFIRM_REMOVE,
        { name: escapeHtml(installation.entry.name) },
        T.PLUGINS.REMOVE,
      ))
    )
      return;
    try {
      this.uploadError.set(null);
      this._reviewed.remove(installation.entry.id);
    } catch (error) {
      this._showReviewedError(error, T.PLUGINS.SUBMISSIONS.REVIEWED_CHANGE_FAILED);
    }
  }

  private _showReviewedError(error: unknown, fallbackKey: string): void {
    this.uploadError.set(
      this._translateService.instant(
        error instanceof MarketplaceInstallationError && error.reason === 'revoked'
          ? T.PLUGINS.SUBMISSIONS.REVIEWED_REVOKED
          : fallbackKey,
      ),
    );
  }

  async refreshMarketplaceCatalog(): Promise<void> {
    if (this.catalogLoading()) return;
    this.catalogLoading.set(true);
    try {
      this.catalogFailed.set((await this._marketplaceCatalog.refresh()) === null);
    } finally {
      this.catalogLoading.set(false);
    }
  }

  setSearch(query: string): void {
    this.searchQuery.set(query);
    this.goToPage(0);
  }

  setTypeFilter(type: 'all' | 'integration' | 'plugin'): void {
    this.typeFilter.set(type);
    this.goToPage(0);
  }

  goToPage(page: number): void {
    this.pageIndex.set(page);
    this._scrollResults();
  }

  private _scrollResults(resultsTop = 0, hostTop = 0): void {
    this._results()?.nativeElement.scrollTo({ top: resultsTop });
    this._host.nativeElement.scrollTo({ top: hostTop });
  }

  private _matchesSearch(category: string, ...values: string[]): boolean {
    return (
      (this.typeFilter() === 'all' || this.typeFilter() === category) &&
      this._matchesTerms(...values)
    );
  }

  private _matchesTerms(...values: string[]): boolean {
    const text = values.join(' ').toLocaleLowerCase();
    return this._searchTerms().every((term) => text.includes(term));
  }

  /** Listed entries with a newer release than the installed plugin, by plugin id. */
  readonly communityUpdates = computed(() => {
    const updates = new Map<
      string,
      { plugin: CommunityPlugin; release: CommunityPluginRelease }
    >();
    for (const { plugin, status } of this.communityPluginRows()) {
      if (status === 'updateAvailable' && plugin.id && plugin.release) {
        updates.set(plugin.id, { plugin, release: plugin.release });
      }
    }
    return updates;
  });

  T: typeof T = T;
  readonly repoLabels = T.PLUGINS.REPO;
  readonly pluginStates = this._pluginService.pluginStates;
  readonly hasRepoPlugins = computed(() =>
    [...this.pluginStates().values()].some((state) => state.linkedRelease),
  );
  private readonly _repoUpdate = signal<RepoUpdateCheck | null>(null);
  readonly repoUpdate = this._repoUpdate.asReadonly();
  readonly IS_ELECTRON = IS_ELECTRON;
  /**
   * The web app cannot download from release hosts that send no CORS headers
   * (GitHub, Codeberg), so it links to the ZIP for a manual install instead.
   * Electron adds the header itself; Capacitor fetches natively. The legacy
   * Android WebView (no Capacitor bridge) has no CORS bypass, so it links too.
   */
  readonly isInAppInstall = IS_ELECTRON || Capacitor.isNativePlatform();

  // Plugin size limits for display
  readonly maxPluginSizeMB = (MAX_PLUGIN_ZIP_SIZE / 1024 / 1024).toFixed(1);

  readonly installedPlugins = computed(() => {
    const plugins: PluginInstance[] = [];

    for (const state of this._pluginService.pluginStates().values()) {
      if (state.type !== 'uploaded') {
        continue;
      }
      if (state.instance) {
        plugins.push(state.instance);
      } else {
        plugins.push({
          manifest: state.manifest,
          loaded: state.status === 'loaded',
          isEnabled: state.isEnabled,
          error: state.error,
        });
      }
    }
    return plugins;
  });

  readonly filteredInstalledPlugins = computed(() => {
    this._uiLang();
    return this.installedPlugins().filter((plugin) =>
      this._matchesSearch(
        this.isIssueProviderPlugin(plugin) ||
          this._communityIntegrationIds().has(plugin.manifest.id)
          ? 'integration'
          : 'plugin',
        plugin.manifest.name,
        this.getPluginDescription(plugin),
        this.getPluginAuthor(plugin) ?? '',
        plugin.manifest.id,
      ),
    );
  });
  readonly installedCount = computed(() => this.installedPlugins().length);
  readonly installedTotal = computed(
    () => this.installedCount() + this.reviewedInstallations().length,
  );
  readonly showEmptyInstalled = computed(
    () => this.view() === 'installed' && this.installedTotal() === 0,
  );
  readonly filteredReviewedReports = computed(() =>
    this.reviewedInstallations().filter(({ entry }) =>
      this._matchesSearch('plugin', entry.name, entry.description, entry.owner, entry.id),
    ),
  );
  readonly visibleReviewedReports = computed(() => {
    const start = this.currentPage() * this.pageSize;
    return this.filteredReviewedReports()
      .slice(start, start + this.pageSize)
      .map((installation) => ({
        installation,
        update: this._marketplaceCatalog
          .entries()
          .find(
            (entry) =>
              entry.id === installation.entry.id &&
              compareVersions(entry.version, installation.entry.version) === 1,
          ),
      }));
  });
  readonly visibleInstalledPlugins = computed(() => {
    const start = this.currentPage() * this.pageSize;
    const reviewed = this.filteredReviewedReports().length;
    return this.filteredInstalledPlugins().slice(
      Math.max(0, start - reviewed),
      Math.max(0, start + this.pageSize - reviewed),
    );
  });
  readonly resultCount = computed(() =>
    this.view() === 'discover'
      ? this.filteredMarketplaceListings().length
      : this.filteredInstalledPlugins().length + this.filteredReviewedReports().length,
  );

  // Upload state
  readonly isUploading = signal<boolean>(false);
  readonly uploadError = signal<string | null>(null);

  async linkRepository(): Promise<void> {
    if (!this.isRepoInstallView() || this.isUploading()) return;
    const plugin = await this._openRepoDialog({
      kind: 'link',
      openZipPicker: () => this._fileInput()?.nativeElement.click(),
    });
    if (plugin && !this._destroyRef.destroyed) {
      this._showInstalledPlugin(plugin);
      this._snackService.open({
        type: 'SUCCESS',
        msg: this.repoLabels.INSTALLED,
        translateParams: { name: plugin.manifest.name },
      });
    }
  }

  async checkRepoUpdate(plugin: PluginInstance): Promise<void> {
    const { id, version: installedVersion } = plugin.manifest;
    if (
      !this.isRepoInstallView() ||
      !this.pluginStates().get(id)?.linkedRelease ||
      this._repoUpdate()?.state === 'checking' ||
      this.isUploading()
    ) {
      return;
    }
    const controller = new AbortController();
    const detach = this._destroyRef.onDestroy(() => controller.abort());
    this._repoUpdate.set({ id, installedVersion, state: 'checking' });
    try {
      const candidate = await this._repoPlugins.checkUpdate(id, controller.signal);
      if (!controller.signal.aborted) {
        this._repoUpdate.set(
          candidate
            ? { id, installedVersion, state: 'ready', candidate }
            : { id, installedVersion, state: 'current' },
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        this._repoUpdate.set({
          id,
          installedVersion,
          state: 'error',
          message: repoPluginErrorKey(error),
        });
      }
    } finally {
      if (!this._destroyRef.destroyed) detach();
    }
  }

  async reviewRepoUpdate(plugin: PluginInstance): Promise<void> {
    const check = this._repoUpdate();
    if (
      !this.isRepoInstallView() ||
      this.isUploading() ||
      check?.state !== 'ready' ||
      check.id !== plugin.manifest.id ||
      check.installedVersion !== plugin.manifest.version
    ) {
      return;
    }
    const updated = await this._openRepoDialog({
      kind: 'update',
      current: plugin.manifest,
      enabled: plugin.isEnabled,
      candidate: check.candidate,
    });
    if (updated && !this._destroyRef.destroyed) {
      this._repoUpdate.set(null);
      this._showInstalledPlugin(updated);
      this._snackService.open({
        type: 'SUCCESS',
        msg: this.repoLabels.UPDATED,
        translateParams: {
          name: updated.manifest.name,
          version: updated.manifest.version,
        },
      });
    }
  }

  private async _openRepoDialog(
    data: RepoPluginDialogData,
  ): Promise<PluginInstance | undefined> {
    if (this._dialog.getDialogById(REPO_RELEASE_DIALOG_ID)) return undefined;
    const dialog = this._dialog.open<
      RepoPluginDialogComponent,
      RepoPluginDialogData,
      PluginInstance
    >(RepoPluginDialogComponent, {
      id: REPO_RELEASE_DIALOG_ID,
      restoreFocus: true,
      data,
    });
    const component = dialog.componentInstance;
    const plugin = await firstValueFrom(dialog.afterClosed());
    if (data.kind === 'update' && component?.needsFreshPreview())
      this._repoUpdate.set(null);
    return plugin;
  }

  onPluginToggle(plugin: PluginInstance, event: MatSlideToggleChange): void {
    if (event.checked) {
      this.enablePlugin(plugin, event);
    } else {
      this.disablePlugin(plugin, event);
    }
  }

  private async enablePlugin(
    plugin: PluginInstance,
    event: MatSlideToggleChange,
  ): Promise<void> {
    PluginLog.log('Enabling plugin:', plugin.manifest.id);

    try {
      if (this.pluginStates().get(plugin.manifest.id)?.linkedRelease) {
        if (
          !(await this._confirmInDialog(
            this.repoLabels.TRUST,
            {},
            this.repoLabels.ENABLE,
          ))
        ) {
          event.source.checked = false;
          return;
        }
        const instance = await this._pluginService.enableAndActivatePlugin(
          plugin.manifest.id,
        );
        if (!instance?.loaded) event.source.checked = false;
        return;
      }
      // Check if plugin requires Node.js execution consent
      const hasConsent = await this._pluginService.checkNodeExecutionPermission(
        plugin.manifest,
      );
      if (!hasConsent) {
        PluginLog.log(
          'User denied Node.js execution permission for plugin:',
          plugin.manifest.id,
        );
        // The toggle switched itself on on click; turn it back off since nothing was enabled
        event.source.checked = false;
        return;
      }

      // Set plugin as enabled in persistence ONLY after consent is granted
      await this._pluginMetaPersistenceService.setPluginEnabled(plugin.manifest.id, true);

      // Activate the plugin (lazy load if needed)
      // Pass true to indicate this is a manual activation from UI
      const instance = await this._pluginService.activatePlugin(plugin.manifest.id, true);
      if (instance) {
        PluginLog.log('Plugin activated successfully:', plugin.manifest.id);
      }

      // Refresh UI with updated plugin states
    } catch (error) {
      event.source.checked = false;
      PluginLog.err('Failed to enable plugin:', error);
    }
  }

  private async disablePlugin(
    plugin: PluginInstance,
    event: MatSlideToggleChange,
  ): Promise<void> {
    PluginLog.log('Disabling plugin:', plugin.manifest.id);

    // Check if this plugin has attached issue providers
    const attachedProviders = this._allIssueProviders().filter(
      (ip) =>
        'pluginId' in ip && (ip as { pluginId: string }).pluginId === plugin.manifest.id,
    );
    if (attachedProviders.length > 0) {
      if (
        !(await this._confirmInDialog(T.PLUGINS.CONFIRM_DISABLE_WITH_ISSUE_PROVIDERS, {
          count: attachedProviders.length,
          name: escapeHtml(plugin.manifest.name),
        }))
      ) {
        // The toggle switched itself off on click; turn it back on since the user cancelled
        event.source.checked = true;
        return;
      }
    }

    try {
      // Persist isEnabled=false, tear down the runtime, and revoke nodeExecution consent
      // (session grant + persisted) in one place so re-enabling re-prompts — issue #8512
      // Phase 2: "consent is revocable" via the existing toggle, no separate UI. See
      // PluginService.disablePlugin for why the revoke is funnelled there.
      await this._pluginService.disablePlugin(plugin.manifest.id);

      // Reload plugins to get the updated state from the service
    } catch (error) {
      PluginLog.err('Failed to disable plugin:', error);
    }
  }

  isPluginLoading(plugin: PluginInstance): boolean {
    const state = this._pluginService.pluginStates().get(plugin.manifest.id);
    return state?.status === 'loading' || false;
  }

  requiresNodeExecution(plugin: PluginInstance): boolean {
    return plugin.manifest.permissions?.includes('nodeExecution') || false;
  }

  canEnablePlugin(plugin: PluginInstance): boolean {
    // Plugin can be enabled if there's no error AND either:
    // 1. It doesn't require nodeExecution, OR
    // 2. We're running in Electron
    return !plugin.error && (!this.requiresNodeExecution(plugin) || IS_ELECTRON);
  }

  getPluginAuthor(plugin: PluginInstance): string | null {
    const author = (plugin.manifest as PluginManifestAuthor).author;
    return typeof author === 'string' && author.trim().length > 0 ? author.trim() : null;
  }

  getNodeExecutionMessage(): string {
    return this._translateService.instant('PLUGINS.NODE_EXECUTION_REQUIRED');
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    if (!file.name.endsWith('.zip')) {
      this.uploadError.set(
        this._translateService.instant(T.PLUGINS.PLEASE_SELECT_ZIP_FILE),
      );
      return;
    }

    if (file.size > MAX_PLUGIN_ZIP_SIZE) {
      this.uploadError.set(
        this._translateService.instant(T.PLUGINS.FILE_TOO_LARGE, {
          maxSize: this.maxPluginSizeMB,
          fileSize: (file.size / 1024 / 1024).toFixed(1),
        }),
      );
      return;
    }

    this.uploadError.set(null);
    if (!(await this._confirmInstall())) {
      input.value = '';
      return;
    }

    this.isUploading.set(true);

    try {
      const plugin = await this._pluginService.loadPluginFromZip(file);
      this._showInstalledPlugin(plugin);
      // A plugin whose code fails at load time still resolves, with `error`
      // set and its card showing the failure; only a clean load gets a snack.
      if (!plugin.error) {
        this._snackService.open({
          type: 'SUCCESS',
          msg: T.PLUGINS.PLUGIN_INSTALLED,
          translateParams: { name: plugin.manifest.name },
        });
      }

      // Clear the input
      input.value = '';
    } catch (error) {
      PluginLog.err('Failed to load plugin from ZIP:', error);
      this.uploadError.set(
        error instanceof Error
          ? error.message
          : this._translateService.instant(T.PLUGINS.FAILED_TO_INSTALL),
      );
    } finally {
      this.isUploading.set(false);
    }
  }

  /**
   * Installs or updates a listed plugin from its pinned release. Shows the same risk
   * warning as a ZIP upload: the checksum proves the file is the listed one, not
   * that its code was reviewed.
   */
  async installCommunityPlugin(plugin: CommunityPlugin): Promise<void> {
    const { id, release } = plugin;
    if (
      !id ||
      !release ||
      this.isUploading() ||
      this.pluginStates().get(id)?.linkedRelease
    ) {
      return;
    }
    // Re-checked: another install may have started while the dialog was open.
    if (
      !(await this._confirmInstall()) ||
      this.isUploading() ||
      this.pluginStates().get(id)?.linkedRelease
    ) {
      return;
    }

    this.isUploading.set(true);
    try {
      const file = await downloadVerifiedCommunityPlugin(id, release);
      const installed = await this._pluginService.loadPluginFromZip(file);
      this._showInstalledPlugin(installed);
      if (!installed.error) {
        this._snackService.open({
          type: 'SUCCESS',
          msg: T.PLUGINS.PLUGIN_INSTALLED,
          translateParams: { name: installed.manifest.name },
        });
      }
    } catch (error) {
      PluginLog.err('Failed to install community plugin:', id, error);
      if (error instanceof CommunityPluginDownloadError) {
        this._snackService.open({
          type: 'ERROR',
          msg: COMMUNITY_DOWNLOAD_ERROR_KEYS[error.reason],
          translateParams: { name: plugin.name, maxSize: this.maxPluginSizeMB },
        });
      } else if (error instanceof Error) {
        // loadPluginFromZip throws translated messages, as shown for ZIP uploads.
        this._snackService.open({
          type: 'ERROR',
          msg: error.message,
          isSkipTranslate: true,
        });
      } else {
        this._snackService.open({ type: 'ERROR', msg: T.PLUGINS.FAILED_TO_INSTALL });
      }
    } finally {
      this.isUploading.set(false);
    }
  }

  private _showInstalledPlugin(plugin: PluginInstance): void {
    this.setTypeFilter('all');
    this.setSearch(plugin.manifest.name);
    this.setView('installed');
  }

  async clearPluginCache(): Promise<void> {
    // Counts the same plugins clearUploadedPluginsFromMemory removes. With none
    // installed, nothing visible is lost, so the cache is cleared without asking.
    const uploadedCount = getUploadedPluginIds(this._pluginService.pluginStates()).length;
    const includesRepoPlugins = this.hasRepoPlugins();
    if (
      uploadedCount > 0 &&
      !(await this._confirmInDialog(
        includesRepoPlugins
          ? this.repoLabels.CONFIRM_REMOVE_ALL
          : T.PLUGINS.CONFIRM_CLEAR_CACHE,
        { count: uploadedCount },
        includesRepoPlugins
          ? this.repoLabels.REMOVE_ALL
          : T.PLUGINS.REMOVE_ALL_UPLOADED_PLUGINS,
      ))
    ) {
      return;
    }

    try {
      this.isUploading.set(true);
      this.uploadError.set(null);

      // Awaited so persisted nodeExecution consent is cleared for every wiped uploaded
      // plugin before the method returns (issue #8512 Phase 2 — see the service method).
      await this._pluginService.clearUploadedPluginsFromMemory();
      this._repoUpdate.set(null);

      PluginLog.log('Uploaded plugins removed');
    } catch (error) {
      PluginLog.err('Failed to remove uploaded plugins:', error);
      this.uploadError.set(
        error instanceof Error
          ? error.message
          : this._translateService.instant(T.PLUGINS.FAILED_TO_REMOVE_UPLOADED_PLUGINS),
      );
    } finally {
      this.isUploading.set(false);
    }
  }

  async removeUploadedPlugin(plugin: PluginInstance): Promise<void> {
    // The name comes from the uploaded ZIP and the dialog renders the message as HTML.
    if (
      !(await this._confirmInDialog(
        T.PLUGINS.CONFIRM_REMOVE,
        { name: escapeHtml(plugin.manifest.name) },
        T.PLUGINS.REMOVE,
      ))
    ) {
      return;
    }

    try {
      this.isUploading.set(true);
      this.uploadError.set(null);

      await this._pluginService.removeUploadedPlugin(plugin.manifest.id);
      if (this._repoUpdate()?.id === plugin.manifest.id) this._repoUpdate.set(null);

      PluginLog.log(`Plugin ${plugin.manifest.id} removed successfully`);
    } catch (error) {
      PluginLog.err('Failed to remove plugin:', error);
      this.uploadError.set(
        error instanceof Error
          ? error.message
          : this._translateService.instant(T.PLUGINS.FAILED_TO_REMOVE),
      );
    } finally {
      this.isUploading.set(false);
    }
  }

  /** Resolves true only for the OK button; Cancel, Esc and backdrop resolve false. */
  // Uploaded code is unreviewed, so the full risk list is shown here, right before it
  // is installed, instead of above every plugin on the page.
  private async _confirmInstall(): Promise<boolean> {
    const t = (key: string): string => escapeHtml(this._translateService.instant(key));
    const risks = [
      T.PLUGINS.RISK_DATA_ACCESS,
      T.PLUGINS.RISK_MALICIOUS_CODE,
      T.PLUGINS.RISK_SYSTEM_ACCESS,
      T.PLUGINS.RISK_PERFORMANCE,
    ];
    const message =
      `<p>${t(T.PLUGINS.SECURITY_WARNING)}</p>` +
      `<ul>${risks.map((risk) => `<li>${t(risk)}</li>`).join('')}</ul>` +
      `<p>${t(T.PLUGINS.RECOMMENDATION)}</p>`;
    const result = await firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          restoreFocus: true,
          data: { message, okTxt: T.PLUGINS.INSTALL_PLUGIN },
        })
        .afterClosed(),
    );
    return result === true;
  }

  private async _confirmInDialog(
    message: string,
    translateParams: Record<string, string | number>,
    okTxt?: string,
  ): Promise<boolean> {
    const result = await firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          restoreFocus: true,
          data: { message, translateParams, okTxt },
        })
        .afterClosed(),
    );
    return result === true;
  }

  getPluginDescription(plugin: PluginInstance): string {
    // Use manifest description if available
    if (plugin.manifest.description) {
      return plugin.manifest.description;
    }

    // Fallback: generate a basic description based on plugin manifest
    const features: string[] = [];

    if (plugin.manifest.hooks?.length > 0) {
      features.push(
        this._translateService.instant(T.PLUGINS.HOOKS, {
          count: plugin.manifest.hooks.length,
        }),
      );
    }

    if (plugin.manifest.permissions?.length > 0) {
      features.push(
        this._translateService.instant(T.PLUGINS.PERMISSIONS, {
          count: plugin.manifest.permissions.length,
        }),
      );
    }

    if (plugin.manifest.type) {
      features.push(
        this._translateService.instant(T.PLUGINS.TYPE, {
          type: plugin.manifest.type,
        }),
      );
    }

    return features.length > 0
      ? features.join(' • ')
      : this._translateService.instant(T.PLUGINS.NO_ADDITIONAL_INFO);
  }

  /**
   * Hosts the plugin can actually reach via `PluginAPI.request`. `allowedHosts` only takes
   * effect when the plugin also declares the `http` capability — the bridge rejects `request`
   * without it — so the UI must not advertise "network access" for `allowedHosts` alone.
   */
  getApiAccess(plugin: PluginInstance): PluginApiAccess[] {
    return this._pluginSecurity.getDeclaredApiAccess(plugin.manifest);
  }

  /** Declared permissions not described by getApiAccess (nothing checks them). */
  getOtherPermissions(plugin: PluginInstance): string[] {
    const described = new Set(this.getApiAccess(plugin).map((a) => a.permission));
    return (plugin.manifest.permissions ?? []).filter((p) => !described.has(p));
  }

  getDetailsTitle(plugin: PluginInstance): string {
    const details = this._translateService.instant(T.PLUGINS.DETAILS);
    const summary = this.getPermissionsHooksTitle(plugin);
    return summary ? `${details} · ${summary}` : details;
  }

  getPermissionsHooksTitle(plugin: PluginInstance): string {
    const parts: string[] = [];
    const pCount = plugin.manifest.permissions?.length || 0;
    const hCount = plugin.manifest.hooks?.length || 0;

    if (pCount > 0) {
      parts.push(`${this._translateService.instant(T.PLUGINS.PERMISSIONS)} (${pCount})`);
    }
    if (hCount > 0) {
      parts.push(`${this._translateService.instant(T.PLUGINS.HOOKS)} (${hCount})`);
    }

    return parts.join(' / ');
  }

  hasConfigHandler(plugin: PluginInstance): boolean {
    return this._pluginBridge.hasConfigHandler(plugin.manifest.id);
  }

  isIssueProviderPlugin(plugin: PluginInstance): boolean {
    return plugin.manifest.type === 'issueProvider';
  }

  /** Open connection setup in the dedicated workspace, including from the plugins window. */
  goToIntegrations(): Promise<boolean> {
    this._dialog.getDialogById('plugins-window')?.close();
    return this._router.navigate(['/integrations']);
  }

  openPluginConfig(plugin: PluginInstance): void {
    this._pluginBridge.invokeConfigHandler(plugin.manifest.id);
  }

  async openConfigDialog(plugin: PluginInstance): Promise<void> {
    try {
      // Get the plugin path
      const pluginPath = this._pluginService.getPluginPath(plugin.manifest.id);
      if (!pluginPath) {
        throw new Error(`Plugin path not found for ${plugin.manifest.id}`);
      }

      await this._pluginConfigService.openPluginConfigDialog(plugin.manifest, pluginPath);
    } catch (error) {
      PluginLog.err('Failed to open config dialog:', error);
      // A snack, not `uploadError`: that one renders in the "Install Plugin" card,
      // far from the plugin whose settings button was clicked. The thrown messages
      // are untranslated developer text, so they stay in the log above.
      this._snackService.open({ type: 'ERROR', msg: T.PLUGINS.FAILED_TO_LOAD_CONFIG });
    }
  }

  /**
   * Comma-separated names of the plugin's languages, in the UI language.
   * Plugins without `i18n.languages` are English-only.
   */
  getPluginLanguages(plugin: PluginInstance): string {
    const languages = plugin.manifest.i18n?.languages;
    const codes = languages?.length ? languages : [LanguageCode.en];
    const displayNames = this._languageDisplayNames();

    return codes.map((code) => getLanguageName(displayNames, code)).join(', ');
  }

  /**
   * Check if plugin supports the current app language
   */
  supportsCurrentLanguage(plugin: PluginInstance): boolean {
    const currentLang = this._globalConfigService.localization()?.lng;
    if (!currentLang) {
      return false;
    }

    const languages = plugin.manifest.i18n?.languages;
    if (!languages || languages.length === 0) {
      // English-only plugins support English
      return currentLang === LanguageCode.en;
    }

    return languages.includes(currentLang);
  }
}

/**
 * Starting tab and type filter, taken from the Marketplace route's query params
 * (the Integrations page links to `?view=discover&type=integration`). Unknown
 * values fall back to the default view.
 */
export const getInitialPluginBrowserState = (
  data: unknown,
): { view: 'installed' | 'discover'; type: 'all' | 'integration' | 'plugin' } => {
  const { view, type } = (data ?? {}) as { view?: unknown; type?: unknown };
  return {
    view: view === 'discover' ? 'discover' : 'installed',
    type: type === 'integration' || type === 'plugin' ? type : 'all',
  };
};
