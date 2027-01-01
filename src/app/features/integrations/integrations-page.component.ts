import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { IntegrationService } from './integration.service';
import { IntegrationCapabilityService } from './integration-capability.service';
import { IntegrationSetupComponent } from './integration-setup.component';
import { IntegrationItemDialogComponent } from './integration-item-dialog.component';
import {
  integrationForTask,
  IntegrationMode,
  visibleIntegrationTask,
  TaskIntegration,
} from './integration.model';
import { IssueService } from '../issue/issue.service';
import { IssueProvider, SearchResultItem } from '../issue/issue.model';
import { Task } from '../tasks/task.model';
import { selectProjectFeatureState } from '../project/store/project.selectors';
import { DialogEditIssueProviderComponent } from '../issue/dialog-edit-issue-provider/dialog-edit-issue-provider.component';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { getIssueProviderTooltip } from '../issue/mapping-helper/get-issue-provider-tooltip';
import { isImeKeyEvent } from '../../util/is-ime-key-event';
import { T } from '../../t.const';
import { PlainspaceReconnectNoticeComponent } from '../plainspace/reconnect-notice/plainspace-reconnect-notice.component';
import { PluginService } from '../../plugins/plugin.service';
import { integrationPluginProviders } from './integration-provider-catalog';
import { IS_ELECTRON } from '../../app.constants';
import { ASSISTANT_ACCESS_SETTING_ID } from '../config/settings-form.util';

type IntegrationFilter = 'all' | 'sync' | 'import' | 'hidden' | 'stopped';

@Component({
  selector: 'integrations-page',
  standalone: true,
  imports: [
    FormsModule,
    MatButton,
    MatIcon,
    TranslatePipe,
    IntegrationSetupComponent,
    PlainspaceReconnectNoticeComponent,
  ],
  templateUrl: './integrations-page.component.html',
  styleUrl: './integrations.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationsPageComponent {
  readonly T = T;
  readonly I = T.F.INTEGRATIONS;
  readonly assistantAccess = T.GCF.MISC.ASSISTANT_ACCESS;
  readonly isElectron = IS_ELECTRON;
  readonly providerScope = getIssueProviderTooltip;
  readonly data = inject(IntegrationService);
  readonly capabilities = inject(IntegrationCapabilityService);
  private readonly _issues = inject(IssueService);
  private readonly _dialog = inject(MatDialog);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _plugins = inject(PluginService);
  private readonly _projects = inject(Store).selectSignal(selectProjectFeatureState);
  private readonly _router = inject(Router);
  readonly setup = signal(false);
  readonly filter = signal<IntegrationFilter>('all');
  readonly search = signal('');
  readonly providerId = signal('');
  readonly selected = signal<Set<string>>(new Set());
  readonly selectedSourcesReady = computed(() =>
    this.rows()
      .filter((row) => this.selected().has(row.task.id))
      .every((row) => this.capabilities.isReady(row.link.providerKey)),
  );
  readonly busy = signal(false);
  readonly error = signal(false);
  readonly result = signal(false);
  readonly enablingConnector = signal(false);
  readonly connections = computed(() => {
    const states = this._plugins.pluginStates();
    const pluginProviders = integrationPluginProviders(states);
    return this.data.providers().map((provider) => {
      const plugin = pluginProviders.find(
        (entry) =>
          entry.key === provider.issueProviderKey &&
          (!('pluginId' in provider) ||
            !provider.pluginId ||
            entry.pluginId === provider.pluginId),
      );
      const ready = this.capabilities.isReady(provider.issueProviderKey);
      const calendar =
        plugin?.isCalendar || this.capabilities.isCalendar(provider.issueProviderKey);
      const connectorOff = plugin && !states.get(plugin.pluginId)?.isEnabled;
      let status: string = T.F.ISSUE.DIALOG.CONNECTED;
      let settingsLabel: string = this.I.SETTINGS;
      if (!ready) {
        status = connectorOff ? this.I.CONNECTOR_DISABLED : this.I.CONNECTOR_UNAVAILABLE;
        settingsLabel = plugin?.isBundled
          ? this.I.ENABLE_CONNECTOR
          : this.I.MANAGE_IN_MARKETPLACE;
      } else if (!provider.isEnabled) {
        status = this.I.CONNECTION_PAUSED;
      } else if (calendar) {
        status =
          'pluginConfig' in provider && provider.pluginConfig?.['isAutoTimeBlock']
            ? this.I.CALENDAR_TIME_BLOCKING
            : this.I.CALENDAR_RECEIVE_ONLY;
      }
      return {
        provider,
        name: plugin?.name || this.capabilities.name(provider.issueProviderKey),
        plugin,
        ready,
        status,
        settingsLabel,
        icon: calendar ? 'calendar_month' : 'hub',
      };
    });
  });
  readonly browseProvider = signal<IssueProvider | null>(null);
  readonly sourceSearch = signal('');
  readonly sourceItems = signal<SearchResultItem[]>([]);
  readonly selectedSource = signal<Set<string>>(new Set());
  readonly browseMode = signal<IntegrationMode>('sync');
  readonly copyTags = signal(false);
  readonly tabs: { key: IntegrationFilter; label: string }[] = [
    { key: 'all', label: this.I.ALL },
    { key: 'sync', label: this.I.SYNCED },
    { key: 'import', label: this.I.IMPORTED },
    { key: 'hidden', label: this.I.HIDDEN },
    { key: 'stopped', label: this.I.STOPPED },
  ];
  readonly rows = computed(() =>
    this.data.tasks().flatMap((task) => {
      const link = integrationForTask(task);
      if (!link) return [];
      return [
        {
          task,
          link,
          hidden: !visibleIntegrationTask(task, this.data.entities()),
          project: this._projects().entities[task.projectId]?.title ?? '',
          provider: this.data.providers().find((p) => p.id === link.providerId),
        },
      ];
    }),
  );
  readonly counts = computed(() => {
    const rows = this.rows();
    return {
      all: rows.filter((r) => !r.hidden && !r.link.stopped).length,
      sync: rows.filter((r) => !r.hidden && !r.link.stopped && r.link.mode === 'sync')
        .length,
      import: rows.filter((r) => !r.hidden && !r.link.stopped && r.link.mode === 'import')
        .length,
      hidden: rows.filter((r) => r.hidden).length,
      stopped: rows.filter((r) => r.link.stopped).length,
    };
  });
  readonly filteredRows = computed(() =>
    this.rows().filter((row) => {
      const f = this.filter();
      const query = this.search().trim().toLowerCase();
      return (
        (!this.providerId() || row.link.providerId === this.providerId()) &&
        (f === 'hidden'
          ? row.hidden
          : f === 'stopped'
            ? row.link.stopped
            : !row.hidden && !row.link.stopped && (f === 'all' || row.link.mode === f)) &&
        (!query ||
          `${row.task.title} ${row.project} ${this.capabilities.name(row.link.providerKey)} ${row.link.remoteId}`
            .toLowerCase()
            .includes(query))
      );
    }),
  );
  readonly groups = computed(() => {
    const groups = new Map<
      string,
      {
        id: string;
        name: string;
        provider?: IssueProvider;
        scope: string;
        sections: {
          mode: IntegrationMode;
          rows: {
            task: Task;
            link: TaskIntegration;
            hidden: boolean;
            project: string;
            provider: IssueProvider | undefined;
          }[];
        }[];
      }
    >();
    for (const row of this.filteredRows()) {
      let group = groups.get(row.link.providerId);
      if (!group) {
        group = {
          id: row.link.providerId,
          provider: row.provider,
          name: this.capabilities.name(row.link.providerKey),
          scope: row.provider ? getIssueProviderTooltip(row.provider) : '',
          sections: [],
        };
        groups.set(group.id, group);
      }
      let section = group.sections.find((s) => s.mode === row.link.mode);
      if (!section) {
        section = { mode: row.link.mode, rows: [] };
        group.sections.push(section);
      }
      section.rows.push(row);
    }
    return [...groups.values()];
  });
  /** Filters, cards and the Connect button only make sense once something is connected. */
  readonly hasProvider = computed(() => this.data.providers().length > 0);
  readonly hasCalendar = computed(() =>
    this.data.providers().some((p) => this.capabilities.isCalendar(p.issueProviderKey)),
  );

  newSet(): Set<string> {
    return new Set<string>();
  }
  selectedIds(): string[] {
    return [...this.selected()];
  }
  changeFilter(filter: IntegrationFilter): void {
    this.filter.set(filter);
    this.selected.set(new Set());
  }
  select(id: string, checked: boolean): void {
    this.selected.update((selected) => {
      const next = new Set(selected);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  selectAll(): void {
    this.selected.set(new Set(this.filteredRows().map((r) => r.task.id)));
  }
  hide(): void {
    this.data.setHidden([...this.selected()], this.filter() !== 'hidden');
    this.selected.set(new Set());
  }
  async refresh(): Promise<void> {
    await this.run(async () => {
      for (const id of this.selected()) {
        const task = this.data.entities()[id];
        if (task?.issueId && task.issueProviderId)
          await this._issues.refreshIssueTask(task, false);
      }
    });
  }

  async stop(): Promise<void> {
    if (!this.selected().size) return;
    const confirmed = await firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          data: {
            message: this.I.STOP_HELP,
            okTxt: this.I.STOP,
            cancelTxt: this.I.CANCEL,
          },
        })
        .afterClosed(),
    );
    if (confirmed) {
      this.data.stop([...this.selected()]);
      this.selected.set(new Set());
      this.result.set(true);
    }
  }
  async resume(): Promise<void> {
    const confirmed = await firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          data: {
            message: this.I.RESUME_HELP,
            okTxt: this.I.RESUME,
            cancelTxt: this.I.CANCEL,
          },
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    await this.run(async () => {
      for (const id of this.selected()) await this.data.resume(id);
      this.selected.set(new Set());
    });
  }
  policy(task: Task, provider: IssueProvider): void {
    this._dialog.open(IntegrationItemDialogComponent, { data: { task, provider } });
  }
  async settings(provider: IssueProvider): Promise<void> {
    if (!this.capabilities.isReady(provider.issueProviderKey)) {
      const plugin = this.connections().find(
        (entry) => entry.provider.id === provider.id,
      )?.plugin;
      if (!plugin?.isBundled) {
        await this._router.navigate(['/plugins'], {
          queryParams: { view: 'installed', type: 'integration' },
        });
        return;
      }
      if (this.enablingConnector()) return;
      this.enablingConnector.set(true);
      this.error.set(false);
      try {
        const confirmed = await firstValueFrom(
          this._dialog
            .open<DialogConfirmComponent, unknown, boolean>(DialogConfirmComponent, {
              data: {
                message: this.I.ENABLE_CONNECTOR_HELP,
                okTxt: this.I.ENABLE_CONNECTOR,
              },
            })
            .afterClosed(),
        );
        if (!confirmed || this._destroyRef.destroyed) return;
        if (!this.capabilities.isReady(provider.issueProviderKey)) {
          await this._plugins.enableAndActivatePlugin(plugin.pluginId);
        }
        if (!this.capabilities.isReady(provider.issueProviderKey)) {
          this.error.set(true);
          return;
        }
      } catch {
        this.error.set(true);
        return;
      } finally {
        this.enablingConnector.set(false);
      }
    }
    // Re-read the connection after confirmation in case it changed elsewhere.
    const current = this.data.providers().find((entry) => entry.id === provider.id);
    if (!current || this._destroyRef.destroyed) return;
    this._dialog.open(DialogEditIssueProviderComponent, {
      data: { issueProvider: current },
      restoreFocus: true,
    });
  }
  openMarketplace(): Promise<boolean> {
    return this._router.navigate(['/plugins'], {
      queryParams: { view: 'discover' },
    });
  }
  openAssistantAccess(): Promise<boolean> {
    return this._router.navigate(['/config'], {
      queryParams: { section: ASSISTANT_ACCESS_SETTING_ID },
    });
  }
  connected(provider: IssueProvider): void {
    this.setup.set(false);
    this.openSource(provider);
  }
  openSource(provider: IssueProvider): void {
    this.browseProvider.set(provider);
    this.sourceItems.set([]);
    this.selectedSource.set(new Set());
    this.browseMode.set(provider.integrationMode ?? 'sync');
    this.sourceSearch.set(provider.pinnedSearch ?? '');
  }
  pinSearch(): void {
    const provider = this.browseProvider();
    if (!provider) return;
    const pinnedSearch = provider.pinnedSearch ? '' : this.sourceSearch().trim();
    this.data.setPinnedSearch(provider.id, pinnedSearch);
    this.browseProvider.set({ ...provider, pinnedSearch });
  }
  onSourceSearchKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'Enter' && !isImeKeyEvent(ev)) {
      void this.searchSource();
    }
  }

  async searchSource(): Promise<void> {
    const provider = this.browseProvider();
    if (!provider) return;
    await this.run(async () => {
      const items = await this._issues.searchIssues(
        this.sourceSearch(),
        provider.id,
        provider.issueProviderKey,
      );
      const ids = new Set(
        this.rows()
          .filter((r) => r.link.providerId === provider.id)
          .map((r) => r.link.remoteId),
      );
      this.sourceItems.set(items.filter((i) => !ids.has(String(i.issueData.id))));
      this.selectedSource.set(new Set());
    });
  }
  selectSource(id: string, checked: boolean): void {
    this.selectedSource.update((ids) => {
      const next = new Set(ids);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  async addSource(): Promise<void> {
    const provider = this.browseProvider();
    if (!provider) return;
    await this.run(async () => {
      for (const item of this.sourceItems().filter((i) =>
        this.selectedSource().has(String(i.issueData.id)),
      )) {
        await this.data.addItem(item, provider, this.browseMode(), this.copyTags());
      }
      this.sourceItems.set(
        this.sourceItems().filter(
          (i) => !this.selectedSource().has(String(i.issueData.id)),
        ),
      );
      this.selectedSource.set(new Set());
    });
  }
  async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(false);
    this.result.set(false);
    try {
      await work();
      this.result.set(true);
    } catch {
      this.error.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
