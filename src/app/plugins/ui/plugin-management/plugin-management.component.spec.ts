import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSlideToggleChange } from '@angular/material/slide-toggle';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { GlobalConfigService } from '../../../features/config/global-config.service';
import { SnackService } from '../../../core/snack/snack.service';
import { PluginBridgeService } from '../../plugin-bridge.service';
import { PluginConfigService } from '../../plugin-config.service';
import { PluginMetaPersistenceService } from '../../plugin-meta-persistence.service';
import { PluginInstance, PluginManifest, PluginHooks } from '../../plugin-api.model';
import { PluginService } from '../../plugin.service';
import { PluginState } from '../../plugin-state.model';
import {
  getInitialPluginBrowserState,
  PluginManagementComponent,
} from './plugin-management.component';
import { T } from '../../../t.const';
import { DialogConfirmComponent } from '../../../ui/dialog-confirm/dialog-confirm.component';
import { CommunityPlugin } from '../../util/community-plugin.util';
import { strToU8, zipSync } from 'fflate';
import { RepoPluginPreview, RepoPluginService } from '../../repo-plugin.service';
import { RepoPluginDialogComponent } from '../repo-plugin-dialog/repo-plugin-dialog.component';
import { MarketplaceCatalogEntry } from '../../marketplace-catalog.model';
import { MarketplaceCatalogService } from '../../marketplace-catalog.service';
import {
  MarketplaceInstallation,
  MarketplaceInstallationsService,
} from '../../marketplace-installations.service';

import { ALL_TASKS_REPORT_SCOPE } from '../../marketplace-report-data.service';
import { MarketplaceSummaryDialogComponent } from '../marketplace-summary-dialog/marketplace-summary-dialog.component';

type PluginManifestWithAuthor = PluginManifest & { author?: string };

const reviewedEntry: MarketplaceCatalogEntry = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  description: 'Make a local summary of selected tasks.',
  owner: 'studio-tools',
  repository: 'focus-snapshot',
  version: '1.0.0',
  tag: 'v1.0.0',
  commit: 'b'.repeat(40),
  sha256: 'a'.repeat(64),
  issueNumber: 42,
  reviewedAt: '2026-11-18T12:00:00.000Z',
  publishedAt: '2026-11-18T13:00:00.000Z',
  capability: 'task-report',
  artifactUrl:
    'https://raw.githubusercontent.com/ultra-tasks/ultra-tasks/marketplace-catalog/marketplace/artifacts/' +
    'a'.repeat(64) +
    '.zip',
};

describe('PluginManagementComponent', () => {
  let fixture: ComponentFixture<PluginManagementComponent>;
  let component: PluginManagementComponent;
  let routerNavigateSpy: jasmine.Spy;
  let pluginsWindowRef: { close: jasmine.Spy };
  let loadPluginFromZipSpy: jasmine.Spy;
  let snackOpenSpy: jasmine.Spy;
  let repoCheckUpdateSpy: jasmine.Spy;
  let catalogEntries: WritableSignal<readonly MarketplaceCatalogEntry[]>;
  let catalogRefresh: jasmine.Spy;
  let reviewed: WritableSignal<readonly MarketplaceInstallation[]>;
  let reviewedInstall: jasmine.Spy;
  let reviewedUpdate: jasmine.Spy;

  beforeEach(() => {
    loadPluginFromZipSpy = jasmine.createSpy('loadPluginFromZip');
    snackOpenSpy = jasmine.createSpy('open');
    repoCheckUpdateSpy = jasmine.createSpy('checkUpdate');
    catalogEntries = signal([]);
    reviewed = signal([]);
    reviewedInstall = jasmine.createSpy('reviewedInstall').and.resolveTo(undefined);
    reviewedUpdate = jasmine.createSpy('reviewedUpdate').and.resolveTo(undefined);
    catalogRefresh = jasmine
      .createSpy('refresh')
      .and.callFake(async () => catalogEntries());
    routerNavigateSpy = jasmine
      .createSpy('navigate')
      .and.returnValue(Promise.resolve(true));
    pluginsWindowRef = { close: jasmine.createSpy('close') };
    TestBed.configureTestingModule({
      imports: [PluginManagementComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: PluginService,
          useValue: {
            pluginStates: signal(new Map()),
            loadPluginFromZip: loadPluginFromZipSpy,
            getPluginIconsSignal: () => signal(new Map()),
          },
        },
        {
          provide: PluginMetaPersistenceService,
          useValue: {},
        },
        {
          provide: RepoPluginService,
          useValue: { checkUpdate: repoCheckUpdateSpy },
        },
        {
          provide: MarketplaceCatalogService,
          useValue: { entries: catalogEntries, refresh: catalogRefresh },
        },
        {
          provide: MarketplaceInstallationsService,
          useValue: {
            installations: reviewed,
            revoked: signal(new Set()),
            install: reviewedInstall,
            update: reviewedUpdate,
          },
        },
        {
          provide: PluginConfigService,
          useValue: {},
        },
        {
          provide: GlobalConfigService,
          useValue: { localization: signal({ lng: 'en' }) },
        },
        {
          // Confirms by default (e.g. the install warning); tests override via stubConfirmDialog.
          provide: MatDialog,
          useValue: {
            open: () => ({ afterClosed: () => of(true) }),
            getDialogById: (id: string) =>
              id === 'plugins-window' ? pluginsWindowRef : undefined,
          },
        },
        {
          provide: Router,
          useValue: { navigate: routerNavigateSpy },
        },
        {
          provide: Store,
          useValue: { selectSignal: () => signal([]) },
        },
        {
          provide: PluginBridgeService,
          useValue: { hasConfigHandler: () => false },
        },
        {
          provide: SnackService,
          useValue: { open: snackOpenSpy },
        },
      ],
    });

    fixture = TestBed.createComponent(PluginManagementComponent);
    component = fixture.componentInstance;
  });

  it('starts on Installed with all types when opened without route data', () => {
    expect(component.view()).toBe('installed');
    expect(component.typeFilter()).toBe('all');
    expect(getInitialPluginBrowserState(null)).toEqual({
      view: 'installed',
      type: 'all',
    });
  });

  it('offers public submission only on desktop', () => {
    component.openMarketplaceSubmission();
    expect(component.view()).toBe('installed');
    (component as { supportsRepoLink: boolean }).supportsRepoLink = true;
    component.openMarketplaceSubmission();
    expect(component.view()).toBe('submissions');
    expect(component.startSubmission()).toBeTrue();
  });

  it('opens only the digest selected by a submission in Discover', () => {
    const entry = reviewedEntry;
    catalogEntries.set([entry]);
    component.openApprovedMarketplaceListing({ id: entry.id, sha256: 'c'.repeat(64) });
    expect(component.view()).toBe('discover');
    expect(component.selectedMarketplaceListing()).toBeNull();
    component.openApprovedMarketplaceListing(entry);
    expect(component.selectedMarketplaceListing()).toBe(entry);
    expect(component.visibleMarketplaceListings()).toContain(entry);
  });

  it('hands the selected reviewed release to installation without using the ZIP importer', async () => {
    await component.acceptReviewedRelease(reviewedEntry);
    expect(reviewedInstall).toHaveBeenCalledOnceWith(
      reviewedEntry,
      jasmine.any(AbortSignal),
    );
    expect(loadPluginFromZipSpy).not.toHaveBeenCalled();
    expect(component.view()).toBe('installed');
  });

  it('keeps the ZIP action and omits empty management options for reviewed reports', () => {
    (component as { supportsRepoLink: boolean }).supportsRepoLink = true;
    reviewed.set([
      {
        entry: reviewedEntry,
        definition: {
          schemaVersion: 2,
          heading: 'Focus',
          period: 'all',
          format: 'markdown',
          sections: [],
        },
        enabled: true,
      },
    ]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(T.PLUGINS.BROWSER.MANUAL_INSTALL);
    expect(fixture.nativeElement.querySelector('details.install-card')).toBeNull();
  });

  it('keeps the ZIP import disclosure in Discover on the web', () => {
    component.setView('discover');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details.install-card')).not.toBeNull();
  });

  it('omits the ZIP import disclosure from Discover on desktop', () => {
    (component as { supportsRepoLink: boolean }).supportsRepoLink = true;
    component.setView('discover');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details.install-card')).toBeNull();
  });

  it('updates a reviewed report only after explicit confirmation against the installed digest', async () => {
    (component as { supportsRepoLink: boolean }).supportsRepoLink = true;
    reviewed.set([
      {
        entry: reviewedEntry,
        definition: {
          schemaVersion: 2,
          heading: 'Focus',
          period: 'all',
          format: 'markdown',
          sections: [],
        },
        enabled: true,
      },
    ]);
    const candidate = { ...reviewedEntry, version: '1.1.0', sha256: 'c'.repeat(64) };
    stubConfirmDialog(false);
    await component.acceptReviewedRelease(candidate);
    expect(reviewedUpdate).not.toHaveBeenCalled();
    stubConfirmDialog(true);
    await component.acceptReviewedRelease(candidate);
    expect(reviewedUpdate).toHaveBeenCalledOnceWith(
      candidate,
      reviewedEntry.sha256,
      jasmine.any(AbortSignal),
    );
  });

  it('runs an installed report on all tasks', () => {
    const open = spyOn(TestBed.inject(MatDialog), 'open');
    const installation: MarketplaceInstallation = {
      entry: { ...reviewedEntry, owner: 'ultra-tasks' },
      definition: {
        schemaVersion: 2,
        heading: 'Focus',
        period: 'all',
        format: 'markdown',
        sections: [],
      },
      enabled: true,
    };
    reviewed.set([installation]);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain(T.PLUGINS.SUBMISSIONS.OFFICIAL);
    expect(text).not.toContain(T.PLUGINS.SUBMISSIONS.REVIEWED + ' ');
    component.runReviewedReport(installation);
    expect(open).toHaveBeenCalledOnceWith(MarketplaceSummaryDialogComponent, {
      data: { scope: ALL_TASKS_REPORT_SCOPE, reportId: reviewedEntry.id },
    });
  });

  it('honors an explicitly requested Discover filter', () => {
    expect(
      getInitialPluginBrowserState({ view: 'discover', type: 'integration' }),
    ).toEqual({ view: 'discover', type: 'integration' });
  });

  it('ignores unknown view and type values', () => {
    expect(getInitialPluginBrowserState({ view: 'x', type: 'theme' })).toEqual({
      view: 'installed',
      type: 'all',
    });
  });

  it('returns trimmed plugin author from the manifest', () => {
    const manifest: PluginManifestWithAuthor = {
      id: 'test-plugin',
      name: 'Test Plugin',
      manifestVersion: 1,
      version: '1.0.0',
      minSupVersion: '1.0.0',
      hooks: [],
      permissions: [],
      author: '  Super Productivity  ',
    };

    expect(
      component.getPluginAuthor({
        manifest,
        loaded: false,
        isEnabled: false,
      }),
    ).toBe('Super Productivity');
  });

  it('hides missing or blank plugin authors', () => {
    const manifest: PluginManifestWithAuthor = {
      id: 'test-plugin',
      name: 'Test Plugin',
      manifestVersion: 1,
      version: '1.0.0',
      minSupVersion: '1.0.0',
      hooks: [],
      permissions: [],
    };
    const blankAuthorManifest: PluginManifestWithAuthor = {
      ...manifest,
      author: '   ',
    };

    expect(
      component.getPluginAuthor({
        manifest,
        loaded: false,
        isEnabled: false,
      }),
    ).toBeNull();

    expect(
      component.getPluginAuthor({
        manifest: blankAuthorManifest,
        loaded: false,
        isEnabled: false,
      }),
    ).toBeNull();
  });

  const zipInputEvent = (): Event => {
    const input = document.createElement('input');
    input.type = 'file';
    const file = new File(['zip'], 'plugin.zip');
    Object.defineProperty(input, 'files', { value: [file] });
    return { target: input } as unknown as Event;
  };

  it('shows a success snack after a plugin ZIP installs', async () => {
    loadPluginFromZipSpy.and.returnValue(
      Promise.resolve({ manifest: { name: 'My Plugin' } }),
    );
    component.setView('discover');
    component.setSearch('unrelated search');
    component.setTypeFilter('integration');

    await component.onFileSelected(zipInputEvent());

    expect(snackOpenSpy).toHaveBeenCalledWith({
      type: 'SUCCESS',
      msg: T.PLUGINS.PLUGIN_INSTALLED,
      translateParams: { name: 'My Plugin' },
    });
    expect(component.uploadError()).toBeNull();
    expect(component.view()).toBe('installed');
    expect(component.searchQuery()).toBe('My Plugin');
    expect(component.typeFilter()).toBe('all');
  });

  it('shows no snack when the plugin loads but fails to run', async () => {
    loadPluginFromZipSpy.and.returnValue(
      Promise.resolve({ manifest: { name: 'My Plugin' }, error: 'boom' }),
    );

    await component.onFileSelected(zipInputEvent());

    expect(snackOpenSpy).not.toHaveBeenCalled();
  });

  it('shows the error instead of a snack when a plugin ZIP fails to install', async () => {
    loadPluginFromZipSpy.and.returnValue(Promise.reject(new Error('bad zip')));

    await component.onFileSelected(zipInputEvent());

    expect(snackOpenSpy).not.toHaveBeenCalled();
    expect(component.uploadError()).toBe('bad zip');
  });

  it('shows the risk warning before installing and installs only when confirmed', async () => {
    loadPluginFromZipSpy.and.returnValue(
      Promise.resolve({ manifest: { name: 'My Plugin' } }),
    );
    const openSpy = stubConfirmDialog(true);

    await component.onFileSelected(zipInputEvent());

    expect(openSpy).toHaveBeenCalledOnceWith(DialogConfirmComponent, {
      restoreFocus: true,
      data: {
        message: jasmine.stringContaining(T.PLUGINS.RISK_DATA_ACCESS),
        okTxt: T.PLUGINS.INSTALL_PLUGIN,
      },
    });
    expect(loadPluginFromZipSpy).toHaveBeenCalled();
  });

  it('installs nothing and clears the file input when the risk warning is cancelled', async () => {
    stubConfirmDialog(undefined);
    const event = zipInputEvent();
    const input = event.target as HTMLInputElement;
    const valueSetter = spyOnProperty(input, 'value', 'set');

    await component.onFileSelected(event);

    expect(loadPluginFromZipSpy).not.toHaveBeenCalled();
    expect(valueSetter).toHaveBeenCalledWith('');
    expect(component.isUploading()).toBe(false);
  });

  const baseManifest: PluginManifest = {
    id: 'github-issue-provider',
    name: 'GitHub Issues',
    manifestVersion: 1,
    version: '1.0.0',
    minSupVersion: '1.0.0',
    hooks: [],
    permissions: [],
  };

  it('checks a linked release without applying it and keeps review openable after dismissal', async () => {
    (component as { supportsRepoLink: boolean }).supportsRepoLink = true;
    const linkedRelease = {
      repositoryId: 41,
      ownerId: 23,
      owner: 'studio-tools',
      repository: 'focus-snapshot',
      releaseId: 42,
      assetId: 43,
      tag: 'v1.0.0',
      sha256: 'a'.repeat(64),
    };
    const plugin = { manifest: baseManifest, loaded: false, isEnabled: false };
    const states = TestBed.inject(PluginService).pluginStates as WritableSignal<
      Map<string, PluginState>
    >;
    states.set(
      new Map([
        [
          baseManifest.id,
          {
            manifest: baseManifest,
            status: 'not-loaded' as const,
            path: `uploaded://${baseManifest.id}`,
            type: 'uploaded' as const,
            isEnabled: false,
            linkedRelease,
          },
        ],
      ]),
    );
    const candidate: RepoPluginPreview = {
      release: {
        ...linkedRelease,
        repositoryUrl: 'https://github.com/studio-tools/focus-snapshot',
        releaseId: 44,
        assetId: 45,
        tag: 'v1.1.0',
        notes: '',
        size: 500,
      },
      manifest: { ...baseManifest, version: '1.1.0' },
    };
    repoCheckUpdateSpy.and.resolveTo(candidate);
    const open = stubConfirmDialog(undefined);

    await component.checkRepoUpdate(plugin);

    expect(repoCheckUpdateSpy).toHaveBeenCalledOnceWith(
      baseManifest.id,
      jasmine.any(AbortSignal),
    );
    expect(open).not.toHaveBeenCalled();
    expect(component.repoUpdate()?.state).toBe('ready');

    await component.reviewRepoUpdate(plugin);

    expect(open).toHaveBeenCalledOnceWith(
      RepoPluginDialogComponent,
      jasmine.objectContaining({
        data: { kind: 'update', current: baseManifest, enabled: false, candidate },
      }),
    );
    expect(component.repoUpdate()?.state).toBe('ready');
    expect(states().get(baseManifest.id)?.manifest.version).toBe('1.0.0');
  });

  it('detects issue-provider plugins', () => {
    expect(
      component.isIssueProviderPlugin({
        manifest: { ...baseManifest, type: 'issueProvider' },
        loaded: true,
        isEnabled: true,
      }),
    ).toBe(true);

    expect(
      component.isIssueProviderPlugin({
        manifest: { ...baseManifest, type: 'standard' },
        loaded: true,
        isEnabled: true,
      }),
    ).toBe(false);
  });

  it('counts every declared permission and hook in the details title', () => {
    // instant() echoes the key here (no translations loaded).
    expect(
      component.getPermissionsHooksTitle({
        manifest: {
          ...baseManifest,
          permissions: ['http', 'getTasks'],
          allowedHosts: ['api.example.com'],
          hooks: [PluginHooks.TASK_COMPLETE],
        },
        loaded: true,
        isEnabled: true,
      }),
    ).toBe('PLUGINS.PERMISSIONS (2) / PLUGINS.HOOKS (1)');
    expect(
      component.getPermissionsHooksTitle({
        manifest: { ...baseManifest, hooks: [PluginHooks.TASK_COMPLETE] },
        loaded: true,
        isEnabled: true,
      }),
    ).toBe('PLUGINS.HOOKS (1)');
  });

  it('lists every declared permission exactly once, as checked access or as other', () => {
    const plugin = {
      manifest: {
        ...baseManifest,
        permissions: ['http', 'getTasks', 'nodeExecution'],
        allowedHosts: ['api.example.com'],
      },
      loaded: true,
      isEnabled: true,
    };

    expect(component.getApiAccess(plugin).map((a) => a.permission)).toEqual([
      'nodeExecution',
      'http',
    ]);
    expect(component.getOtherPermissions(plugin)).toEqual(['getTasks']);
  });

  it('lists "http" without allowed hosts as an other permission', () => {
    expect(
      component.getOtherPermissions({
        manifest: { ...baseManifest, permissions: ['http'] },
        loaded: true,
        isEnabled: true,
      }),
    ).toEqual(['http']);
  });

  it('retires unreviewed Discover listings while keeping the legacy update metadata', async () => {
    component.communityPlugins.set([
      {
        name: 'Legacy fixture',
        shortDescription: 'An inherited link',
        url: 'https://example.com/legacy',
        author: 'someone',
      },
    ]);
    component.setView('discover');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Legacy fixture');
    expect(fixture.nativeElement.textContent).toContain(
      T.PLUGINS.SUBMISSIONS.CATALOG_EMPTY,
    );
    expect(component.communityPluginRows().length).toBe(1);
  });

  describe('reviewed catalog browsing at scale', () => {
    beforeEach(() => {
      catalogEntries.set(
        Array.from({ length: 500 }, (_, index) => {
          const suffix = String(index).padStart(3, '0');
          return {
            ...reviewedEntry,
            id: 'studio-tools.catalog-' + suffix,
            name: 'Catalog ' + suffix,
            issueNumber: index + 1,
            description: index % 2 === 0 ? 'Summarize estimates' : 'Report tracked tasks',
            owner: index === 499 ? 'last-author' : 'studio-tools',
          };
        }),
      );
      component.setView('discover');
    });

    it('renders bounded pages and reaches the last reviewed release', () => {
      fixture.detectChanges();
      expect(
        fixture.nativeElement.querySelectorAll('marketplace-catalog article').length,
      ).toBe(24);
      expect(component.pageCount()).toBe(21);
      component.goToPage(20);
      fixture.detectChanges();
      expect(
        fixture.nativeElement.querySelectorAll('marketplace-catalog article').length,
      ).toBe(20);
      expect(fixture.nativeElement.textContent).toContain('Catalog 499');
      expect(fixture.nativeElement.textContent).not.toContain('Catalog 000');
    });

    it('searches purpose and author and resets a later page', async () => {
      component.goToPage(20);
      component.setSearch('  LAST   tasks  ');
      expect(component.currentPage()).toBe(0);
      expect(component.visibleMarketplaceListings().map(({ name }) => name)).toEqual([
        'Catalog 499',
      ]);
      component.setSearch('estimate');
      // The type filter belongs to Installed; Discover lists reports only.
      component.setTypeFilter('integration');
      expect(component.resultCount()).toBe(250);
      component.setSearch('no such report');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.resultCount()).toBe(0);
      expect(fixture.nativeElement.querySelector('.empty-state')).not.toBeNull();
      // Discover has no type filter, so its hint must not mention types.
      expect(fixture.nativeElement.querySelector('.empty-state p').textContent).toContain(
        T.PLUGINS.BROWSER.TRY_SEARCH_DISCOVER,
      );
      expect(fixture.nativeElement.querySelector('.catalog-pagination')).toBeNull();
    });

    it('keeps installed results separate and clamps after the catalog shrinks', () => {
      component.setSearch('Catalog 499');
      component.setView('installed');
      expect(component.resultCount()).toBe(0);
      component.setView('discover');
      expect(component.resultCount()).toBe(1);
      component.setSearch('');
      component.goToPage(20);
      catalogEntries.update((entries) => entries.slice(0, 30));
      expect(component.currentPage()).toBe(1);
      expect(component.visibleMarketplaceListings().length).toBe(6);
    });
  });

  it('navigates directly to the integrations workspace', async () => {
    await component.goToIntegrations();

    expect(routerNavigateSpy).toHaveBeenCalledWith(['/integrations']);
  });

  // From a work view /active/tasks redirects back to the current URL, so no
  // NavigationEnd fires and the window would not close itself.
  it('closes the plugins window when going to integrations', async () => {
    await component.goToIntegrations();

    expect(pluginsWindowRef.close).toHaveBeenCalledTimes(1);
  });

  describe('getPluginLanguages', () => {
    const pluginWithLanguages = (languages?: string[]): PluginInstance => ({
      manifest: {
        ...baseManifest,
        ...(languages ? { i18n: { languages } } : {}),
      },
      loaded: true,
      isEnabled: true,
    });

    it('names the languages in the UI language', () => {
      TestBed.inject(TranslateService).use('de');

      expect(component.getPluginLanguages(pluginWithLanguages(['de', 'fr']))).toBe(
        'Deutsch, Französisch',
      );
    });

    it('names English in the UI language for plugins without languages', () => {
      TestBed.inject(TranslateService).use('de');

      expect(component.getPluginLanguages(pluginWithLanguages())).toBe('Englisch');
      expect(component.getPluginLanguages(pluginWithLanguages([]))).toBe('Englisch');
      expect(component.getPluginLanguages(pluginWithLanguages(['en']))).toBe('Englisch');
    });

    it('names app locale codes with a region or script', () => {
      TestBed.inject(TranslateService).use('en');

      expect(
        component.getPluginLanguages(
          pluginWithLanguages(['pt-br', 'ro-md', 'zh', 'zh-tw']),
        ),
      ).toBe(
        'Portuguese (Brazil), Romanian (Moldova), Chinese (Simplified), Chinese (Traditional)',
      );
    });

    it('follows a UI language switch without recreating the component', () => {
      const translateService = TestBed.inject(TranslateService);
      const plugin = pluginWithLanguages(['fr']);

      translateService.use('en');
      expect(component.getPluginLanguages(plugin)).toBe('French');

      translateService.use('de');
      expect(component.getPluginLanguages(plugin)).toBe('Französisch');
    });

    it('falls back to the raw code for an invalid language code', () => {
      TestBed.inject(TranslateService).use('de');

      expect(
        component.getPluginLanguages(pluginWithLanguages(['de', 'not a code!'])),
      ).toBe('Deutsch, not a code!');
    });
  });

  // Stubs MatDialog.open so the confirm dialog closes with `result`:
  // true = confirmed, false = Cancel, undefined = Esc or backdrop click.
  const stubConfirmDialog = (result: boolean | undefined): jasmine.Spy => {
    const openSpy = jasmine
      .createSpy('open')
      .and.returnValue({ afterClosed: () => of(result) });
    Object.assign(TestBed.inject(MatDialog), { open: openSpy });
    return openSpy;
  };

  it('lists only ZIP-installed plugins, including ones that are turned off', () => {
    const state = (
      id: string,
      type: PluginState['type'],
      manifestType?: PluginManifest['type'],
    ): PluginState => ({
      manifest: { ...baseManifest, id, name: id, type: manifestType },
      status: 'not-loaded',
      path: type === 'uploaded' ? `uploaded://${id}` : `assets/bundled-plugins/${id}`,
      type,
      isEnabled: false,
    });
    const pluginStates = TestBed.inject(PluginService).pluginStates as WritableSignal<
      Map<string, PluginState>
    >;
    pluginStates.set(
      new Map([
        ['builtin-a', state('builtin-a', 'built-in')],
        ['github', state('github', 'built-in', 'issueProvider')],
        ['uploaded-a', state('uploaded-a', 'uploaded', 'issueProvider')],
        ['builtin-b', state('builtin-b', 'built-in')],
        ['api-test-plugin', { ...state('api-test-plugin', 'built-in'), isEnabled: true }],
      ]),
    );

    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(component.installedCount()).toBe(1);
    expect(
      Array.from(host.querySelectorAll('.installed-plugin h3'), (el) => el.textContent),
    ).toEqual(['uploaded-a']);

    pluginStates.update(
      (states) => new Map([...states].filter(([id]) => id !== 'uploaded-a')),
    );
    fixture.detectChanges();
    expect(component.installedCount()).toBe(0);
    expect(host.querySelector('.installed-plugin')).toBeNull();
    expect(host.querySelector('.empty-state button[mat-stroked-button]')).not.toBeNull();
  });

  describe('listed community plugins', () => {
    const zipBytes = new Uint8Array(
      zipSync({
        // eslint-disable-next-line @typescript-eslint/naming-convention
        'manifest.json': strToU8(JSON.stringify({ id: 'listed', version: '1.2.0' })),
      }),
    );
    let listed: CommunityPlugin;
    let pluginStates: WritableSignal<Map<string, PluginState>>;
    let fetchSpy: jasmine.Spy;

    const uploaded = (id: string, version: string): PluginState => ({
      manifest: { ...baseManifest, id, version },
      status: 'not-loaded',
      path: `uploaded://${id}`,
      type: 'uploaded',
      isEnabled: false,
    });

    beforeEach(async () => {
      const digest = await crypto.subtle.digest('SHA-256', zipBytes);
      listed = {
        name: 'Listed',
        shortDescription: '',
        url: 'https://example.com',
        author: 'someone',
        id: 'listed',
        release: {
          version: '1.2.0',
          downloadUrl: 'https://example.com/listed.zip',
          sha256: Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join(''),
        },
      };
      component.communityPlugins.set([listed]);
      pluginStates = TestBed.inject(PluginService).pluginStates as WritableSignal<
        Map<string, PluginState>
      >;
      fetchSpy = spyOn(window, 'fetch').and.callFake(() =>
        Promise.resolve(new Response(zipBytes)),
      );
    });

    afterEach(() => {
      // Empty again so the template (rendered on teardown) needs no further stubs.
      pluginStates.set(new Map());
    });

    it('marks the entry by the installed uploaded plugin with the same id', () => {
      expect(component.communityPluginRows()[0].status).toBe('notInstalled');

      pluginStates.set(new Map([['listed', uploaded('listed', '1.2.0')]]));
      expect(component.communityPluginRows()[0].status).toBe('installed');
      expect(component.communityUpdates().size).toBe(0);

      pluginStates.set(new Map([['listed', uploaded('listed', '1.1.0')]]));
      expect(component.communityPluginRows()[0].status).toBe('updateAvailable');
      expect(component.communityUpdates().get('listed')).toEqual({
        plugin: listed,
        release: listed.release!,
      });
    });

    it('ignores a built-in plugin with the same id', () => {
      pluginStates.set(
        new Map([['listed', { ...uploaded('listed', '1.0.0'), type: 'built-in' }]]),
      );

      expect(component.communityPluginRows()[0].status).toBe('notInstalled');
    });

    it('downloads, verifies and installs the release after the risk warning', async () => {
      const openSpy = stubConfirmDialog(true);
      loadPluginFromZipSpy.and.returnValue(
        Promise.resolve({ manifest: { id: 'listed', name: 'Listed' } }),
      );

      await component.installCommunityPlugin(listed);

      expect(openSpy).toHaveBeenCalledOnceWith(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: jasmine.stringContaining(T.PLUGINS.RISK_DATA_ACCESS),
          okTxt: T.PLUGINS.INSTALL_PLUGIN,
        },
      });
      expect(fetchSpy).toHaveBeenCalledWith(listed.release!.downloadUrl, {
        credentials: 'omit',
      });
      const file: File = loadPluginFromZipSpy.calls.mostRecent().args[0];
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(zipBytes);
      expect(snackOpenSpy).toHaveBeenCalledWith({
        type: 'SUCCESS',
        msg: T.PLUGINS.PLUGIN_INSTALLED,
        translateParams: { name: 'Listed' },
      });
      expect(component.isUploading()).toBe(false);
    });

    it('downloads nothing when the risk warning is cancelled', async () => {
      stubConfirmDialog(undefined);

      await component.installCommunityPlugin(listed);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(loadPluginFromZipSpy).not.toHaveBeenCalled();
    });

    it('installs nothing and says so when the download does not match the hash', async () => {
      stubConfirmDialog(true);
      fetchSpy.and.callFake(() =>
        Promise.resolve(new Response(new TextEncoder().encode('swapped'))),
      );

      await component.installCommunityPlugin(listed);

      expect(loadPluginFromZipSpy).not.toHaveBeenCalled();
      expect(snackOpenSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          type: 'ERROR',
          msg: T.PLUGINS.COMMUNITY_HASH_MISMATCH,
          translateParams: jasmine.objectContaining({ name: 'Listed' }),
        }),
      );
      expect(component.isUploading()).toBe(false);
    });

    it('shows the install error, as for a ZIP upload, when the plugin is rejected', async () => {
      stubConfirmDialog(true);
      loadPluginFromZipSpy.and.returnValue(Promise.reject(new Error('Manifest invalid')));

      await component.installCommunityPlugin(listed);

      expect(snackOpenSpy).toHaveBeenCalledWith({
        type: 'ERROR',
        msg: 'Manifest invalid',
        isSkipTranslate: true,
      });
      expect(component.isUploading()).toBe(false);
    });

    it('points to the manual install when the download fails', async () => {
      stubConfirmDialog(true);
      fetchSpy.and.callFake(() => Promise.reject(new TypeError('Failed to fetch')));

      await component.installCommunityPlugin(listed);

      expect(snackOpenSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({ msg: T.PLUGINS.COMMUNITY_DOWNLOAD_FAILED }),
      );
    });
  });

  it('titles the details section with the permission summary when there is one', () => {
    const withHooks = {
      manifest: { ...baseManifest, hooks: [PluginHooks.TASK_COMPLETE] },
      loaded: true,
      isEnabled: true,
    };
    const plain = { manifest: baseManifest, loaded: true, isEnabled: true };

    expect(component.getDetailsTitle(withHooks)).toBe(
      'PLUGINS.DETAILS · PLUGINS.HOOKS (1)',
    );
    expect(component.getDetailsTitle(plain)).toBe('PLUGINS.DETAILS');
  });

  describe('clearPluginCache', () => {
    let clearUploadedSpy: jasmine.Spy;
    let pluginStates: WritableSignal<Map<string, PluginState>>;

    const stateFor = (id: string, type: PluginState['type']): PluginState => ({
      manifest: { ...baseManifest, id, name: id },
      status: 'not-loaded',
      path: type === 'uploaded' ? `uploaded://${id}` : `assets/bundled-plugins/${id}`,
      type,
      isEnabled: false,
    });

    beforeEach(() => {
      clearUploadedSpy = jasmine
        .createSpy('clearUploadedPluginsFromMemory')
        .and.resolveTo();
      const pluginService = TestBed.inject(PluginService);
      Object.assign(pluginService, { clearUploadedPluginsFromMemory: clearUploadedSpy });
      pluginStates = pluginService.pluginStates as WritableSignal<
        Map<string, PluginState>
      >;
      pluginStates.set(
        new Map([
          ['uploaded-a', stateFor('uploaded-a', 'uploaded')],
          ['bundled', stateFor('bundled', 'built-in')],
          ['uploaded-b', stateFor('uploaded-b', 'uploaded')],
        ]),
      );
    });

    afterEach(() => {
      // Plugin cards are not under test and need service methods this mock lacks.
      pluginStates.set(new Map());
    });

    it('asks in the app dialog with the number of uploaded plugins, then clears', async () => {
      const openSpy = stubConfirmDialog(true);

      await component.clearPluginCache();

      expect(openSpy).toHaveBeenCalledOnceWith(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: T.PLUGINS.CONFIRM_CLEAR_CACHE,
          translateParams: { count: 2 },
          okTxt: T.PLUGINS.REMOVE_ALL_UPLOADED_PLUGINS,
        },
      });
      expect(clearUploadedSpy).toHaveBeenCalledTimes(1);
    });

    it('removes nothing when the user cancels', async () => {
      const openSpy = stubConfirmDialog(false);

      await component.clearPluginCache();

      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(clearUploadedSpy).not.toHaveBeenCalled();
    });

    it('removes nothing when the dialog is dismissed with Esc or the backdrop', async () => {
      const openSpy = stubConfirmDialog(undefined);

      await component.clearPluginCache();

      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(clearUploadedSpy).not.toHaveBeenCalled();
    });

    it('clears the cache without asking when no uploaded plugin is installed', async () => {
      const openSpy = stubConfirmDialog(true);
      pluginStates.set(new Map([['bundled', stateFor('bundled', 'built-in')]]));

      await component.clearPluginCache();

      expect(openSpy).not.toHaveBeenCalled();
      expect(clearUploadedSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('removeUploadedPlugin', () => {
    let removeSpy: jasmine.Spy;

    const uploadedPlugin = (name: string): PluginInstance => ({
      manifest: { ...baseManifest, id: 'uploaded-a', name },
      loaded: false,
      isEnabled: false,
    });

    beforeEach(() => {
      removeSpy = jasmine.createSpy('removeUploadedPlugin').and.resolveTo();
      Object.assign(TestBed.inject(PluginService), { removeUploadedPlugin: removeSpy });
    });

    it('asks in the app dialog, then removes the plugin', async () => {
      const openSpy = stubConfirmDialog(true);

      await component.removeUploadedPlugin(uploadedPlugin('My Plugin'));

      expect(openSpy).toHaveBeenCalledOnceWith(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: T.PLUGINS.CONFIRM_REMOVE,
          translateParams: { name: 'My Plugin' },
          okTxt: T.PLUGINS.REMOVE,
        },
      });
      expect(removeSpy).toHaveBeenCalledOnceWith('uploaded-a');
    });

    it('escapes HTML in the plugin name, which comes from the uploaded ZIP', async () => {
      const openSpy = stubConfirmDialog(false);

      await component.removeUploadedPlugin(uploadedPlugin('<b>Evil</b>'));

      const config = openSpy.calls.mostRecent().args[1] as {
        data: { translateParams: { name: string } };
      };
      expect(config.data.translateParams.name).toBe('&lt;b&gt;Evil&lt;/b&gt;');
    });

    it('keeps the plugin when the user cancels', async () => {
      stubConfirmDialog(false);

      await component.removeUploadedPlugin(uploadedPlugin('My Plugin'));

      expect(removeSpy).not.toHaveBeenCalled();
    });

    it('keeps the plugin when the dialog is dismissed with Esc or the backdrop', async () => {
      stubConfirmDialog(undefined);

      await component.removeUploadedPlugin(uploadedPlugin('My Plugin'));

      expect(removeSpy).not.toHaveBeenCalled();
    });
  });

  describe('disabling a plugin with attached issue providers', () => {
    let disableSpy: jasmine.Spy;
    let issueProviders: WritableSignal<{ id: string; pluginId?: string }[]>;

    const plugin: PluginInstance = {
      manifest: { ...baseManifest, name: '<i>GitHub</i>', type: 'issueProvider' },
      loaded: true,
      isEnabled: true,
    };

    // MatSlideToggle has already flipped itself off when (change) fires.
    const toggleOffEvent = (): MatSlideToggleChange =>
      ({ checked: false, source: { checked: false } }) as unknown as MatSlideToggleChange;

    // onPluginToggle does not return the disable promise; let it settle.
    const toggleOff = async (event: MatSlideToggleChange): Promise<void> => {
      component.onPluginToggle(plugin, event);
      await new Promise((resolve) => setTimeout(resolve));
    };

    beforeEach(() => {
      disableSpy = jasmine.createSpy('disablePlugin').and.resolveTo();
      Object.assign(TestBed.inject(PluginService), { disablePlugin: disableSpy });
      issueProviders = signal([
        { id: 'ip-1', pluginId: baseManifest.id },
        { id: 'ip-2', pluginId: baseManifest.id },
        { id: 'ip-3', pluginId: 'other-plugin' },
      ]);
      // The component reads the providers once at construction, so build it again
      // with a Store that returns them.
      Object.assign(TestBed.inject(Store), { selectSignal: () => issueProviders });
      component = TestBed.createComponent(PluginManagementComponent).componentInstance;
    });

    it('asks in the app dialog with the provider count and escaped name, then disables', async () => {
      const openSpy = stubConfirmDialog(true);
      const event = toggleOffEvent();

      await toggleOff(event);

      expect(openSpy).toHaveBeenCalledOnceWith(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: T.PLUGINS.CONFIRM_DISABLE_WITH_ISSUE_PROVIDERS,
          translateParams: { count: 2, name: '&lt;i&gt;GitHub&lt;/i&gt;' },
          okTxt: undefined,
        },
      });
      expect(disableSpy).toHaveBeenCalledOnceWith(baseManifest.id);
      expect(event.source.checked).toBe(false);
    });

    it('turns the toggle back on and keeps the plugin enabled when the user cancels', async () => {
      stubConfirmDialog(false);
      const event = toggleOffEvent();

      await toggleOff(event);

      expect(disableSpy).not.toHaveBeenCalled();
      expect(event.source.checked).toBe(true);
    });

    it('turns the toggle back on when the dialog is dismissed with Esc or the backdrop', async () => {
      stubConfirmDialog(undefined);
      const event = toggleOffEvent();

      await toggleOff(event);

      expect(disableSpy).not.toHaveBeenCalled();
      expect(event.source.checked).toBe(true);
    });

    it('disables without asking when no issue provider uses the plugin', async () => {
      const openSpy = stubConfirmDialog(false);
      issueProviders.set([{ id: 'ip-3', pluginId: 'other-plugin' }]);

      await toggleOff(toggleOffEvent());

      expect(openSpy).not.toHaveBeenCalled();
      expect(disableSpy).toHaveBeenCalledOnceWith(baseManifest.id);
    });
  });

  describe('enabling a plugin that needs Node.js execution consent', () => {
    let setPluginEnabledSpy: jasmine.Spy;
    let activatePluginSpy: jasmine.Spy;
    let checkConsentSpy: jasmine.Spy;

    const plugin: PluginInstance = {
      manifest: { ...baseManifest, permissions: ['nodeExecution'] },
      loaded: false,
      isEnabled: false,
    };

    // MatSlideToggle has already flipped itself on when (change) fires.
    const toggleOnEvent = (): MatSlideToggleChange =>
      ({ checked: true, source: { checked: true } }) as unknown as MatSlideToggleChange;

    // onPluginToggle does not return the enable promise; let it settle.
    const toggleOn = async (event: MatSlideToggleChange): Promise<void> => {
      component.onPluginToggle(plugin, event);
      await new Promise((resolve) => setTimeout(resolve));
    };

    beforeEach(() => {
      checkConsentSpy = jasmine.createSpy('checkNodeExecutionPermission');
      activatePluginSpy = jasmine.createSpy('activatePlugin').and.resolveTo(null);
      setPluginEnabledSpy = jasmine.createSpy('setPluginEnabled').and.resolveTo();
      Object.assign(TestBed.inject(PluginService), {
        checkNodeExecutionPermission: checkConsentSpy,
        activatePlugin: activatePluginSpy,
      });
      Object.assign(TestBed.inject(PluginMetaPersistenceService), {
        setPluginEnabled: setPluginEnabledSpy,
      });
    });

    it('turns the toggle back off and enables nothing when consent is denied', async () => {
      checkConsentSpy.and.resolveTo(false);
      const event = toggleOnEvent();

      await toggleOn(event);

      expect(setPluginEnabledSpy).not.toHaveBeenCalled();
      expect(activatePluginSpy).not.toHaveBeenCalled();
      expect(event.source.checked).toBe(false);
    });

    it('enables and activates the plugin when consent is granted', async () => {
      checkConsentSpy.and.resolveTo(true);
      const event = toggleOnEvent();

      await toggleOn(event);

      expect(setPluginEnabledSpy).toHaveBeenCalledOnceWith(baseManifest.id, true);
      expect(activatePluginSpy).toHaveBeenCalledOnceWith(baseManifest.id, true);
      expect(event.source.checked).toBe(true);
    });
  });

  describe('openConfigDialog', () => {
    const plugin = { manifest: baseManifest, loaded: true, isEnabled: true };
    let openConfigSpy: jasmine.Spy;

    beforeEach(() => {
      openConfigSpy = jasmine.createSpy('openPluginConfigDialog');
      Object.assign(TestBed.inject(PluginService), {
        getPluginPath: () => 'uploaded://github-issue-provider',
      });
      Object.assign(TestBed.inject(PluginConfigService), {
        openPluginConfigDialog: openConfigSpy,
      });
    });

    [
      { label: 'an Error', thrown: new Error('No config schema found') },
      { label: 'a non-Error value', thrown: 'boom' },
    ].forEach(({ label, thrown }) => {
      it(`shows a translated error snack, not the Install Plugin card, for ${label}`, async () => {
        openConfigSpy.and.rejectWith(thrown);

        await component.openConfigDialog(plugin);

        expect(snackOpenSpy).toHaveBeenCalledWith({
          type: 'ERROR',
          msg: T.PLUGINS.FAILED_TO_LOAD_CONFIG,
        });
        expect(component.uploadError()).toBeNull();
      });
    });
  });
});
