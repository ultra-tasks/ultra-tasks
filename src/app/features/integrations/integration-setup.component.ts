import { PluginBridgeService } from '../../plugins/plugin-bridge.service';
import { shouldScopePluginOAuth } from '../../plugins/oauth/plugin-oauth-token-key.util';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
  OnDestroy,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { PluginService } from '../../plugins/plugin.service';
import { PluginIssueProviderRegistryService } from '../../plugins/issue-provider/plugin-issue-provider-registry.service';
import { IssueProvider } from '../issue/issue.model';
import { PluginMetaPersistenceService } from '../../plugins/plugin-meta-persistence.service';
import { PluginInstance } from '../../plugins/plugin-api.model';
import { selectPluginMetadataFeatureState } from '../../plugins/store/plugin-metadata.reducer';
import { DialogEditIssueProviderComponent } from '../issue/dialog-edit-issue-provider/dialog-edit-issue-provider.component';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { selectUnarchivedProjects } from '../project/store/project.selectors';
import { getIssueProviderTooltip } from '../issue/mapping-helper/get-issue-provider-tooltip';
import { IntegrationCapabilityService } from './integration-capability.service';
import { IntegrationFieldsComponent } from './integration-fields.component';
import { IntegrationService } from './integration.service';
import { IntegrationMode, configureIntegrationPolicy } from './integration.model';
import { FieldSyncConfig } from '../issue/two-way-sync/issue-sync.model';
import { T } from '../../t.const';
import {
  IntegrationProviderChoice,
  integrationPluginProviders,
} from './integration-provider-catalog';

const BUILT_IN_CHOICES: readonly IntegrationProviderChoice[] = [
  { key: 'JIRA', name: 'Jira', isCalendar: false },
  { key: 'GITLAB', name: 'GitLab', isCalendar: false },
  { key: 'ICAL', name: 'Calendar (iCal / Outlook)', isCalendar: true },
  { key: 'CALDAV', name: 'CalDAV Todo', isCalendar: false },
  { key: 'OPEN_PROJECT', name: 'OpenProject', isCalendar: false },
  { key: 'PLAINSPACE', name: 'Plainspace', isCalendar: false },
];

@Component({
  selector: 'integration-setup',
  standalone: true,
  imports: [MatButton, MatIcon, TranslatePipe, FormsModule, IntegrationFieldsComponent],
  templateUrl: './integration-setup.component.html',
  styleUrl: './integrations.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationSetupComponent implements OnDestroy {
  private readonly _bridge = inject(PluginBridgeService);
  private readonly _pluginMetadata = inject(PluginMetaPersistenceService);
  private readonly _metadata = inject(Store).selectSignal(
    selectPluginMetadataFeatureState,
  );
  private _preview?: { pluginId: string; instance: PluginInstance | null };
  private _pendingDialog?: { close: () => void };
  private _destroyed = false;
  readonly I = T.F.INTEGRATIONS;
  readonly done = output<IssueProvider>();
  readonly setupCanceled = output<void>();
  readonly marketplace = output<void>();
  readonly capabilities = inject(IntegrationCapabilityService);
  private readonly _registry = inject(PluginIssueProviderRegistryService);
  private readonly _plugins = inject(PluginService);
  private readonly _dialog = inject(MatDialog);
  private readonly _integrations = inject(IntegrationService);
  readonly projects = inject(Store).selectSignal(selectUnarchivedProjects);
  readonly step = signal(0);
  readonly draft = signal<IssueProvider | null>(null);
  readonly mode = signal<IntegrationMode>('sync');
  readonly policy = signal<FieldSyncConfig>({});
  readonly projectId = signal('');
  readonly projectName = signal('');
  readonly createProject = signal(true);
  readonly busy = signal(false);
  readonly error = signal(false);
  readonly steps = [
    this.I.STEP_CONNECT,
    this.I.STEP_MODE,
    this.I.STEP_MAP,
    this.I.STEP_REVIEW,
  ];
  readonly scope = computed(() =>
    this.draft() ? getIssueProviderTooltip(this.draft()!) : '',
  );
  readonly choiceGroups = computed(() => {
    this._registry.registrationVersion();
    const states = this._plugins.pluginStates();
    const byKey = new Map(BUILT_IN_CHOICES.map((choice) => [choice.key, choice]));
    for (const provider of integrationPluginProviders(states)) {
      const ready =
        states.get(provider.pluginId)?.isEnabled &&
        this._registry.getProvider(provider.key)?.pluginId === provider.pluginId;
      if (!byKey.has(provider.key) && (provider.isBundled || ready)) {
        byKey.set(provider.key, provider);
      }
    }
    const choices = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
    return [
      {
        title: this.I.CHOOSE_TASKS_AND_ISSUES,
        icon: 'extension',
        choices: choices.filter((choice) => !choice.isCalendar),
      },
      {
        title: this.I.CHOOSE_CALENDARS,
        icon: 'calendar_month',
        choices: choices.filter((choice) => choice.isCalendar),
      },
    ];
  });

  async connect(choice: IntegrationProviderChoice): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(false);
    try {
      if (!(await this._prepareConnector(choice)) || this._destroyed) return;
      const dialog = this._dialog.open<
        DialogEditIssueProviderComponent,
        unknown,
        IssueProvider
      >(DialogEditIssueProviderComponent, {
        data: { issueProviderKey: choice.key, deferSave: true },
        restoreFocus: true,
      });
      this._pendingDialog = dialog;
      const configured = await firstValueFrom(dialog.afterClosed());
      this._pendingDialog = undefined;
      if (!configured) return;
      this.draft.set(configured);
      if (this._destroyed) return;
      this.policy.set(
        Object.fromEntries(
          this.capabilities
            .fields(configured)
            .map((field) => [
              field.key,
              field.defaultDirection === 'off' ? 'off' : 'pullOnly',
            ]),
        ),
      );
      this.projectName.set(getIssueProviderTooltip(configured));
      this.step.set(1);
    } catch {
      this.error.set(true);
    } finally {
      try {
        if (this.step() === 0 || this._destroyed) await this._discardDraft();
      } finally {
        this.busy.set(false);
      }
    }
  }

  private async _prepareConnector(choice: IntegrationProviderChoice): Promise<boolean> {
    const pluginId = choice.pluginId;
    if (!pluginId) return true;
    const registered = this._registry.getProvider(choice.key);
    if (registered?.pluginId === pluginId) return true;
    const state = this._plugins.pluginStates().get(pluginId);
    if (registered || state?.type !== 'built-in') {
      this.error.set(true);
      return false;
    }

    const isEnabled = this._metadata().find((entry) => entry.id === pluginId)?.isEnabled;
    const hasEnabledConnection = this._integrations
      .providers()
      .some(
        (provider) =>
          provider.isEnabled &&
          (provider.issueProviderKey === choice.key ||
            ('pluginId' in provider && provider.pluginId === pluginId)),
      );
    // Registering an explicitly paused driver can resume old connections.
    // Only a deliberate enable may do that, before starting a new draft.
    if (
      isEnabled !== true &&
      (isEnabled === false ||
        hasEnabledConnection ||
        state.manifest.permissions?.includes('nodeExecution'))
    ) {
      const dialog = this._dialog.open<DialogConfirmComponent, unknown, boolean>(
        DialogConfirmComponent,
        {
          data: { message: this.I.ENABLE_CONNECTOR_HELP, okTxt: this.I.ENABLE_CONNECTOR },
        },
      );
      this._pendingDialog = dialog;
      const confirmed = await firstValueFrom(dialog.afterClosed());
      this._pendingDialog = undefined;
      if (!confirmed || this._destroyed) return false;
      await this._plugins.enableAndActivatePlugin(pluginId);
    } else {
      const instance = await this._plugins.activatePlugin(pluginId, true);
      if (isEnabled === undefined && !state.isEnabled) {
        this._preview = { pluginId, instance };
      }
    }
    const ready = this._registry.getProvider(choice.key)?.pluginId === pluginId;
    this.error.set(!ready);
    return ready;
  }

  ngOnDestroy(): void {
    this._destroyed = true;
    this._pendingDialog?.close();
    void this._discardDraft();
  }

  async back(): Promise<void> {
    if (this.busy()) return;
    if (this.step() !== 1) {
      this.step.update((step) => step - 1);
      return;
    }
    this.busy.set(true);
    try {
      await this._discardDraft();
      this.step.set(0);
    } finally {
      this.busy.set(false);
    }
  }

  private async _discardDraft(): Promise<void> {
    const provider = this.draft();
    this.draft.set(null);
    if (provider && 'pluginId' in provider && shouldScopePluginOAuth(provider.pluginId)) {
      void this._bridge
        .clearOAuthToken(provider.pluginId, provider.id)
        .catch(() => undefined);
    }
    const preview = this._preview;
    this._preview = undefined;
    if (preview && !(await this._pluginMetadata.isPluginEnabled(preview.pluginId))) {
      const state = this._plugins.pluginStates().get(preview.pluginId);
      if (state && state.instance === (preview.instance ?? undefined)) {
        this._plugins.unloadPlugin(preview.pluginId);
      }
    }
  }

  async save(): Promise<void> {
    const provider = this.draft();
    if (!provider || this.busy()) return;
    this.busy.set(true);
    this.error.set(false);
    try {
      const preview = this._preview;
      if (preview) {
        const alreadyEnabled = await this._pluginMetadata.isPluginEnabled(
          preview.pluginId,
        );
        if (this._destroyed) return;
        if (!alreadyEnabled) {
          const instance = await this._plugins.enableAndActivatePlugin(preview.pluginId);
          if (!instance?.loaded) {
            this.error.set(true);
            return;
          }
        }
      }
      if (this._destroyed) return;
      const saved = this._integrations.saveConnection(
        configureIntegrationPolicy(provider, this.policy()),
        this.mode(),
        this.createProject() ? this.projectName() : '',
        this.createProject() ? '' : this.projectId(),
      );
      this.draft.set(null);
      this._preview = undefined;
      this.done.emit(saved);
    } catch {
      this.error.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
