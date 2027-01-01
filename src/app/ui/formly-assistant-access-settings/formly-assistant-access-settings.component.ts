import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import {
  AssistantAccessApi,
  getAssistantAccessApi,
} from '../../core/platform/assistant-access-api';
import { T } from '../../t.const';
import { Log } from '../../core/log';
import { SnackService } from '../../core/snack/snack.service';
import { DialogConfirmComponent } from '../dialog-confirm/dialog-confirm.component';
import {
  LOCAL_REST_API_HOST,
  LOCAL_REST_API_PORT,
} from '../../../../electron/shared-with-frontend/local-rest-api.model';
import {
  ASSISTANT_ACCESS_CLIENTS,
  ASSISTANT_ACCESS_PATH,
  AssistantAccessClient,
  AssistantAccessConnection,
  AssistantAccessConnectionInput,
  AssistantAccessScope,
  AssistantAccessState,
} from '../../../../electron/shared-with-frontend/assistant-access.model';
import {
  ASSISTANT_CLIENT_LABELS,
  getAssistantClientSetup,
} from './assistant-access-setup';
import { ASSISTANT_ACCESS_PROJECTS } from './assistant-access-projects.token';

const KEY_PLACEHOLDER = '<ACCESS_KEY>';
const LABELS = T.GCF.MISC.ASSISTANT_ACCESS;
const PRESETS = {
  capture: {
    label: LABELS.CAPTURE,
    hint: LABELS.CAPTURE_HINT,
    scopes: ['tasks:capture'],
  },
  read: { label: LABELS.READ, hint: LABELS.READ_HINT, scopes: ['tasks:read'] },
  manage: {
    label: LABELS.MANAGE,
    hint: LABELS.MANAGE_HINT,
    scopes: ['tasks:read', 'tasks:create', 'tasks:edit', 'tasks:complete'],
  },
} satisfies Record<
  string,
  { label: string; hint: string; scopes: AssistantAccessScope[] }
>;
type Preset = keyof typeof PRESETS;
const PRESET_NAMES = Object.keys(PRESETS) as Preset[];
const HOSTED_DEVICE_CONFIG = [
  'ULTRA_TASKS_RELAY_URL=https://<YOUR_RELAY_HOST>',
  'ULTRA_TASKS_RELAY_DEVICE_KEY=<RELAY_DEVICE_KEY>',
  'ULTRA_TASKS_LOCAL_ASSISTANT_KEY=<LOCAL_ASSISTANT_KEY>',
].join('\n');
const HOSTED_DEVICE_COMMAND =
  'node --env-file="<PATH_TO_PRIVATE_ENV_FILE>" tools/hosted-mcp/device/index.cjs';

type ConnectionDraft = Omit<AssistantAccessConnectionInput, 'client'> & {
  client: AssistantAccessClient;
  id?: string;
};

/**
 * Assistant (MCP) access: switch, granted permissions, access key and client
 * setup snippets.
 *
 * Like the REST API settings, everything here is owned by the Electron main
 * process and stays on this device; the component talks to it over IPC and is
 * keyless on purpose. The access key is only ever known right after it was
 * generated — main keeps a verifier, not the key — so it is shown once.
 */
@Component({
  selector: 'assistant-access-settings',
  templateUrl: './formly-assistant-access-settings.component.html',
  styleUrl: './formly-assistant-access-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatButton, MatCheckbox, NgTemplateOutlet, TranslatePipe],
})
export class AssistantAccessSettingsComponent implements OnInit {
  readonly focusWhenReady = input(false);
  readonly T = T;
  readonly labels = LABELS;
  readonly url = `http://${LOCAL_REST_API_HOST}:${LOCAL_REST_API_PORT}${ASSISTANT_ACCESS_PATH}`;
  readonly port = LOCAL_REST_API_PORT;
  readonly state = signal<AssistantAccessState | null>(null);
  readonly isBusy = signal(false);
  /** Only set right after generating; never read back from main. */
  readonly newKey = signal<string | null>(null);
  readonly draft = signal<ConnectionDraft | null>(null);
  readonly issued = signal<{
    id: string;
    client: AssistantAccessClient;
    key: string;
  } | null>(null);
  readonly hostedConnection = signal<AssistantAccessConnection | null>(null);
  readonly isPanelOpen = computed(
    () => !!(this.draft() || this.issued() || this.hostedConnection()),
  );
  readonly hostedDeviceConfig = HOSTED_DEVICE_CONFIG;
  readonly hostedDeviceCommand = HOSTED_DEVICE_COMMAND;
  readonly clientOptions = ASSISTANT_ACCESS_CLIENTS;
  readonly clientLabels = ASSISTANT_CLIENT_LABELS;
  readonly presets = PRESETS;
  readonly presetNames = PRESET_NAMES;
  readonly scopeOptions: {
    value: AssistantAccessScope;
    label: string;
    requiresRead?: true;
  }[] = [
    { value: 'tasks:capture', label: T.GCF.MISC.ASSISTANT_ACCESS_SCOPE_CAPTURE },
    { value: 'tasks:read', label: T.GCF.MISC.ASSISTANT_ACCESS_SCOPE_READ },
    {
      value: 'tasks:read_notes',
      label: T.GCF.MISC.ASSISTANT_ACCESS_SCOPE_READ_NOTES,
      requiresRead: true,
    },
    { value: 'tasks:create', label: LABELS.CREATE },
    { value: 'tasks:edit', label: LABELS.EDIT, requiresRead: true },
    { value: 'tasks:complete', label: LABELS.COMPLETE, requiresRead: true },
    { value: 'tasks:organize', label: LABELS.ORGANIZE, requiresRead: true },
    { value: 'tasks:time', label: LABELS.TIME, requiresRead: true },
    { value: 'tasks:recurrence', label: LABELS.RECURRENCE, requiresRead: true },
    { value: 'tasks:attachments', label: LABELS.ATTACHMENTS, requiresRead: true },
    { value: 'tasks:lifecycle', label: LABELS.LIFECYCLE, requiresRead: true },
    { value: 'tasks:delete', label: LABELS.DELETE, requiresRead: true },
  ];
  private readonly _projectAccess = inject(ASSISTANT_ACCESS_PROJECTS);
  readonly projects = this._projectAccess.projects;
  readonly inboxId = this._projectAccess.inboxId;
  readonly clientSetup = computed(() => {
    const issued = this.issued();
    return issued ? getAssistantClientSetup(issued.client, this.url, issued.id) : null;
  });
  readonly draftPreset = computed(() =>
    this._presetForScopes(this.draft()?.scopes ?? []),
  );
  readonly connectionRows = computed(() =>
    (this.state()?.connections ?? []).map((connection) => {
      const preset = this._presetForScopes(connection.scopes);
      return {
        connection,
        client: this.clientLabels[connection.client ?? 'other'],
        access: preset ? PRESETS[preset].label : LABELS.CUSTOM,
      };
    }),
  );

  readonly isEnabled = computed(() => !!this.state()?.isEnabled);
  readonly hasScope = (scope: AssistantAccessScope): boolean =>
    !!this.state()?.scopes.includes(scope);

  readonly claudeCodeSnippet = computed(
    () =>
      `claude mcp add --scope user --transport http ultra-tasks ${this.url} ` +
      `--header "Authorization: Bearer ${this.newKey() ?? KEY_PLACEHOLDER}"`,
  );
  readonly jsonSnippet = computed(() =>
    JSON.stringify(
      {
        mcpServers: {
          // eslint-disable-next-line @typescript-eslint/naming-convention
          'ultra-tasks': {
            type: 'http',
            url: this.url,
            headers: { Authorization: `Bearer ${this.newKey() ?? KEY_PLACEHOLDER}` },
          },
        },
      },
      null,
      2,
    ),
  );

  private readonly _snackService = inject(SnackService);
  private readonly _translate = inject(TranslateService);
  private readonly _dialog = inject(MatDialog);
  private readonly _clipboard = inject(Clipboard);
  private readonly _injector = inject(Injector);
  private readonly _accessToggle = viewChild<MatCheckbox>('accessToggle');
  private readonly _clientInput = viewChild<ElementRef<HTMLSelectElement>>('clientInput');
  private readonly _addButton = viewChild('addButton', { read: ElementRef });
  private readonly _setupHeading =
    viewChild<ElementRef<HTMLHeadingElement>>('setupHeading');
  private readonly _hostedHeading =
    viewChild<ElementRef<HTMLHeadingElement>>('hostedHeading');
  private _returnFocus?: HTMLButtonElement;

  /** Selects a read-only field's text on focus, so it can be copied at once. */
  selectText(event: FocusEvent): void {
    (event.target as HTMLInputElement | HTMLTextAreaElement | null)?.select();
  }

  ngOnInit(): void {
    effect(
      () => {
        if (this.focusWhenReady() && this.state()) {
          afterNextRender(
            () => {
              if (this.focusWhenReady()) {
                this._accessToggle()?.focus();
              }
            },
            { injector: this._injector },
          );
        }
      },
      { injector: this._injector },
    );
    void this._run(async (ea) => ea.getAssistantAccessState());
  }

  async toggle(isEnabled: boolean, source?: MatCheckbox): Promise<void> {
    await this._run((ea) => ea.setAssistantAccessEnabled(isEnabled));
    if (!this.isEnabled()) {
      this.draft.set(null);
      this.issued.set(null);
      this.hostedConnection.set(null);
      this.newKey.set(null);
    }
    // After a failed save `[checked]` is unchanged, so it never re-renders and
    // the box would stay as clicked while the setting did not change.
    if (source) {
      source.checked = this.isEnabled();
    }
  }

  async setScope(
    scope: AssistantAccessScope,
    isGranted: boolean,
    source?: MatCheckbox,
  ): Promise<void> {
    const current = this.state()?.scopes ?? [];
    const next = isGranted
      ? [...current, scope]
      : current.filter(
          (s) =>
            s !== scope &&
            // Notes are only reachable through a task read.
            !(scope === 'tasks:read' && s === 'tasks:read_notes'),
        );
    await this._run((ea) => ea.setAssistantAccessScopes(next));
    if (source) {
      source.checked = this.hasScope(scope);
    }
  }

  async generateKey(): Promise<void> {
    await this._run(async (ea) => {
      const { credential, state } = await ea.rotateAssistantAccessCredential();
      this.newKey.set(credential);
      return state;
    });
  }

  startConnection(
    connection?: AssistantAccessConnection,
    trigger?: HTMLButtonElement,
  ): void {
    this._returnFocus = trigger;
    this.issued.set(null);
    this.newKey.set(null);
    this.draft.set(
      connection
        ? { ...connection, client: connection.client ?? 'other' }
        : {
            name: '',
            client: 'codex',
            projectIds: [this.inboxId],
            scopes: [...PRESETS.capture.scopes],
          },
    );
    this._focus(() => this._clientInput()?.nativeElement);
  }

  cancelConnection(): void {
    this.draft.set(null);
    this._restoreFocus();
  }

  setDraftClient(client: string): void {
    const selected = this.clientOptions.find((candidate) => candidate === client);
    if (selected) {
      this._changeDraft({ client: selected });
    }
  }

  setDraftName(name: string): void {
    this._changeDraft({ name });
  }

  setPreset(preset: string): void {
    const selected = this.presetNames.find((candidate) => candidate === preset);
    if (selected) {
      const projectIds =
        selected === 'capture' ? [this.inboxId] : (this.draft()?.projectIds ?? null);
      this._changeDraft({ scopes: [...PRESETS[selected].scopes], projectIds });
    }
  }

  setDraftScope(scope: AssistantAccessScope, checked: boolean): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    const current = draft.scopes;
    const scopes = checked
      ? [...current, scope]
      : current.filter(
          (candidate) =>
            candidate !== scope &&
            !(
              scope === 'tasks:read' &&
              this.scopeOptions.some(
                (option) => option.value === candidate && option.requiresRead,
              )
            ),
        );
    const projectIds =
      checked &&
      scope === 'tasks:capture' &&
      draft.projectIds &&
      !draft.projectIds.includes(this.inboxId)
        ? [...draft.projectIds, this.inboxId]
        : draft.projectIds;
    this._changeDraft({ scopes, projectIds });
  }

  setAllProjects(all: boolean): void {
    this._changeDraft({ projectIds: all ? null : [this.inboxId] });
  }

  setDraftProject(projectId: string, checked: boolean): void {
    const current = this.draft()?.projectIds ?? [];
    this._changeDraft({
      projectIds: checked
        ? [...current, projectId]
        : current.filter((id) => id !== projectId),
    });
  }

  async saveConnection(): Promise<void> {
    const draft = this.draft();
    if (!draft || !draft.scopes.length || draft.projectIds?.length === 0) {
      return;
    }
    const { id, client, scopes, projectIds } = draft;
    const name = draft.name.trim() || this._translate.instant(this.clientLabels[client]);
    await this._run(async (ea) => {
      const connection = { name, client, scopes, projectIds };
      if (id) {
        const state = await ea.updateAssistantAccessConnection(id, connection);
        this.cancelConnection();
        return state;
      }
      const { credential, connectionId, state } =
        await ea.createAssistantAccessConnection(connection);
      this._showSetup(connectionId, client, credential);
      this.draft.set(null);
      return state;
    });
  }

  async replaceKey(
    connection: AssistantAccessConnection,
    trigger?: HTMLButtonElement,
  ): Promise<void> {
    if (!(await this._confirm(LABELS.REPLACE_KEY, LABELS.REPLACE_KEY_CONFIRM))) {
      return;
    }
    await this._run(async (ea) => {
      const { credential, state } = await ea.rotateAssistantAccessConnectionCredential(
        connection.id,
      );
      this._returnFocus = trigger;
      this._showSetup(connection.id, connection.client ?? 'other', credential);
      return state;
    });
  }

  async revoke(connection: AssistantAccessConnection): Promise<void> {
    if (!(await this._confirm(LABELS.REVOKE, LABELS.REVOKE_CONFIRM, true))) {
      return;
    }
    await this._run(async (ea) => {
      const state = await ea.revokeAssistantAccessConnection(connection.id);
      if (this.issued()?.id === connection.id) {
        this.issued.set(null);
      }
      this._restoreFocus();
      return state;
    });
  }

  async refresh(): Promise<void> {
    await this._run((ea) => ea.getAssistantAccessState());
  }

  closeSetup(): void {
    this.issued.set(null);
    this._restoreFocus();
  }

  openHostedSetup(
    connection: AssistantAccessConnection,
    trigger?: HTMLButtonElement,
  ): void {
    this.hostedConnection.set(connection);
    this._returnFocus = trigger;
    this._focus(() => this._hostedHeading()?.nativeElement);
  }

  closeHostedSetup(): void {
    this.hostedConnection.set(null);
    this._restoreFocus();
  }

  copy(value: string): void {
    this._snackService.open(
      this._clipboard.copy(value)
        ? { type: 'SUCCESS', msg: LABELS.COPIED }
        : { type: 'ERROR', msg: LABELS.COPY_FAILED },
    );
  }

  private _presetForScopes(scopes: AssistantAccessScope[]): Preset | undefined {
    return this.presetNames.find((preset) => {
      const presetScopes: AssistantAccessScope[] = PRESETS[preset].scopes;
      return (
        scopes.length === presetScopes.length &&
        presetScopes.every((scope) => scopes.includes(scope))
      );
    });
  }

  private _changeDraft(changes: Partial<ConnectionDraft>): void {
    this.draft.update((draft) => (draft ? { ...draft, ...changes } : null));
  }

  private _showSetup(id: string, client: AssistantAccessClient, key: string): void {
    this.issued.set({ id, client, key });
    this._focus(() => this._setupHeading()?.nativeElement);
  }

  private _restoreFocus(): void {
    const target = this._returnFocus;
    this._returnFocus = undefined;
    this._focus(() => target ?? this._addButton()?.nativeElement);
  }

  private _focus(target: () => HTMLElement | undefined): void {
    afterNextRender(() => target()?.focus(), { injector: this._injector });
  }

  private _confirm(
    title: string,
    message: string,
    isDestructive = false,
  ): Promise<boolean> {
    return firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          data: { title, message, okTxt: title, isDestructive },
        })
        .afterClosed(),
    );
  }

  private async _run(
    action: (api: AssistantAccessApi) => Promise<AssistantAccessState>,
  ): Promise<void> {
    const api = getAssistantAccessApi();
    if (this.isBusy() || !api) {
      return;
    }
    this.isBusy.set(true);
    try {
      this.state.set(await action(api));
    } catch {
      // Never log the key — the app has a user-visible log export.
      Log.err('Assistant access settings: IPC call failed');
      this._snackService.open({
        type: 'ERROR',
        msg: T.GCF.MISC.ASSISTANT_ACCESS_SAVE_ERROR,
      });
    } finally {
      this.isBusy.set(false);
    }
  }
}
