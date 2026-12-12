import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { ASSISTANT_ACCESS_PROJECTS } from './assistant-access-projects.token';
import { AssistantAccessSettingsComponent } from './formly-assistant-access-settings.component';
import { SnackService } from '../../core/snack/snack.service';
import { INBOX_PROJECT } from '../../features/project/project.const';
import { T } from '../../t.const';
import {
  AssistantAccessConnection,
  AssistantAccessState,
} from '../../../../electron/shared-with-frontend/assistant-access.model';

describe('AssistantAccessSettingsComponent', () => {
  let fixture: ComponentFixture<AssistantAccessSettingsComponent>;
  let component: AssistantAccessSettingsComponent;
  let snackServiceSpy: jasmine.SpyObj<SnackService>;
  let clipboard: jasmine.SpyObj<Clipboard>;
  let confirm: boolean;

  const state = (
    overrides: Partial<AssistantAccessState> = {},
  ): AssistantAccessState => ({
    isEnabled: true,
    scopes: [],
    hasCredential: false,
    connections: [],
    isListening: true,
    ...overrides,
  });

  const setEa = (api: Record<string, unknown>): void => {
    (window as unknown as { ea: unknown }).ea = {
      getAssistantAccessState: jasmine.createSpy().and.resolveTo(state()),
      ...api,
    };
  };

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    snackServiceSpy = jasmine.createSpyObj<SnackService>('SnackService', ['open']);
    clipboard = jasmine.createSpyObj<Clipboard>('Clipboard', { copy: true });
    confirm = true;
    await TestBed.configureTestingModule({
      imports: [AssistantAccessSettingsComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: ASSISTANT_ACCESS_PROJECTS,
          useValue: { inboxId: INBOX_PROJECT.id, projects: signal([INBOX_PROJECT]) },
        },
        { provide: SnackService, useValue: snackServiceSpy },
        { provide: Clipboard, useValue: clipboard },
        {
          provide: MatDialog,
          useValue: { open: () => ({ afterClosed: () => of(confirm) }) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AssistantAccessSettingsComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    delete (window as unknown as { ea?: unknown }).ea;
  });

  it('focuses the switch once deferred settings are ready', async () => {
    setEa({});
    fixture.componentRef.setInput('focusWhenReady', true);
    fixture.detectChanges();
    await settle();

    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('mat-checkbox input'),
    );
  });

  it('hides everything but the switch while access is off', async () => {
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(state({ isEnabled: false, isListening: false })),
    });
    fixture.detectChanges();
    await settle();

    expect(component.isEnabled()).toBe(false);
    expect(fixture.nativeElement.querySelector('.scope')).toBeNull();
    expect(fixture.nativeElement.querySelector('.snippet')).toBeNull();
  });

  it('switches access on over IPC', async () => {
    const setAssistantAccessEnabled = jasmine
      .createSpy()
      .and.resolveTo(state({ isEnabled: true }));
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(state({ isEnabled: false })),
      setAssistantAccessEnabled,
    });
    fixture.detectChanges();
    await settle();

    await component.toggle(true);

    expect(setAssistantAccessEnabled).toHaveBeenCalledOnceWith(true);
    expect(component.isEnabled()).toBe(true);
  });

  it('revoking read access also revokes notes access', async () => {
    const setAssistantAccessScopes = jasmine
      .createSpy()
      .and.callFake(async (scopes) => state({ scopes }));
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(
          state({ scopes: ['tasks:read', 'tasks:read_notes', 'tasks:capture'] }),
        ),
      setAssistantAccessScopes,
    });
    fixture.detectChanges();
    await settle();

    await component.setScope('tasks:read', false);

    expect(setAssistantAccessScopes).toHaveBeenCalledOnceWith(['tasks:capture']);
  });

  it('shows a generated key once and puts it into the setup snippets', async () => {
    setEa({
      rotateAssistantAccessCredential: jasmine.createSpy().and.resolveTo({
        credential: 'sp_mcp_NEWKEY',
        state: state({ hasCredential: true }),
      }),
    });
    fixture.detectChanges();
    await settle();
    expect(component.claudeCodeSnippet()).toContain('<ACCESS_KEY>');

    await component.generateKey();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.key-value').value).toBe('sp_mcp_NEWKEY');
    expect(component.claudeCodeSnippet()).toContain(
      'http://127.0.0.1:3876/mcp --header "Authorization: Bearer sp_mcp_NEWKEY"',
    );
    expect(JSON.parse(component.jsonSnippet())).toEqual({
      mcpServers: {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        'ultra-tasks': {
          type: 'http',
          url: 'http://127.0.0.1:3876/mcp',
          headers: { Authorization: 'Bearer sp_mcp_NEWKEY' },
        },
      },
    });
  });

  it('reports a change that could not be saved', async () => {
    setEa({
      setAssistantAccessEnabled: jasmine.createSpy().and.rejectWith(new Error('EACCES')),
    });
    fixture.detectChanges();
    await settle();

    await component.toggle(false);

    expect(snackServiceSpy.open).toHaveBeenCalledWith({
      type: 'ERROR',
      msg: T.GCF.MISC.ASSISTANT_ACCESS_SAVE_ERROR,
    });
    expect(component.isBusy()).toBe(false);
  });

  it('puts the switch and a permission back when the change could not be saved', async () => {
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(state({ hasCredential: true })),
      setAssistantAccessEnabled: jasmine.createSpy().and.rejectWith(new Error('EACCES')),
      setAssistantAccessScopes: jasmine.createSpy().and.rejectWith(new Error('EACCES')),
    });
    fixture.detectChanges();
    await settle();
    const inputs: HTMLInputElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('mat-checkbox input'),
    );
    const [enabledInput, readInput] = inputs;

    // The app renders after every click; without that the boxes' own bindings
    // never see the clicked state and resetting them would write nothing.
    readInput.click();
    fixture.detectChanges();
    await settle();
    enabledInput.click();
    fixture.detectChanges();
    await settle();

    expect(readInput.checked).toBe(false);
    expect(enabledInput.checked).toBe(true);
  });

  it('starts with an Inbox-only grant and shows a client-specific setup with a separately copied key', async () => {
    const connection: AssistantAccessConnection = {
      id: 'nextconnection',
      name: 'Local coding',
      client: 'gemini-cli',
      scopes: ['tasks:capture'],
      projectIds: [INBOX_PROJECT.id],
    };
    const createAssistantAccessConnection = jasmine.createSpy().and.resolveTo({
      connectionId: connection.id,
      credential: 'sp_mcp_NEWKEY',
      state: state({ connections: [connection] }),
    });
    setEa({ createAssistantAccessConnection });
    fixture.detectChanges();
    await settle();

    component.startConnection();
    fixture.detectChanges();
    await settle();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.connection-panel select'),
    );
    component.setDraftClient('gemini-cli');
    component.setDraftName(connection.name);
    await component.saveConnection();
    await settle();

    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.connection-panel h3'),
    );
    expect(createAssistantAccessConnection).toHaveBeenCalledOnceWith({
      name: connection.name,
      client: connection.client,
      scopes: connection.scopes,
      projectIds: connection.projectIds,
    });
    const snippet = fixture.nativeElement.querySelector('pre').textContent;
    expect(snippet).toContain('"httpUrl": "http://127.0.0.1:3876/mcp"');
    expect(snippet).not.toContain('sp_mcp_NEWKEY');
    component.copy(component.issued()!.key);
    expect(clipboard.copy).toHaveBeenCalledOnceWith('sp_mcp_NEWKEY');

    component.closeSetup();
    fixture.detectChanges();
    expect(component.issued()).toBeNull();
    expect(fixture.nativeElement.querySelector('pre')).toBeNull();
  });

  it('updates the connection status after checking for activity', async () => {
    const connection: AssistantAccessConnection = {
      id: 'seen',
      name: 'Codex',
      client: 'codex',
      scopes: ['tasks:read'],
      projectIds: null,
    };
    const getAssistantAccessState = jasmine
      .createSpy()
      .and.resolveTo(state({ connections: [connection] }));
    setEa({ getAssistantAccessState });
    fixture.detectChanges();
    await settle();

    const status = fixture.nativeElement.querySelector('.connection [aria-live]');
    expect(status.textContent).toContain(T.GCF.MISC.ASSISTANT_ACCESS.WAITING);
    getAssistantAccessState.and.resolveTo(
      state({ connections: [{ ...connection, lastUsedAt: Date.now() }] }),
    );
    await component.refresh();
    fixture.detectChanges();

    expect(status.textContent).toContain(T.GCF.MISC.ASSISTANT_ACCESS.LAST_USED);
  });

  it('requires Read for notes, edits and advanced grants while allowing creation on its own', async () => {
    setEa({});
    fixture.detectChanges();
    await settle();

    component.startConnection();
    component.setPreset('manage');
    expect(component.draft()?.scopes).toEqual([
      'tasks:read',
      'tasks:create',
      'tasks:edit',
      'tasks:complete',
    ]);
    component.setDraftScope('tasks:read_notes', true);
    component.setDraftScope('tasks:recurrence', true);
    component.setDraftScope('tasks:delete', true);
    component.setDraftScope('tasks:read', false);

    expect(component.draft()?.scopes).toEqual(['tasks:create']);
  });

  it('shows hosted setup for an existing connection using only credential placeholders', async () => {
    const connection: AssistantAccessConnection = {
      id: 'hosted',
      name: 'Remote assistant',
      scopes: ['tasks:read'],
      projectIds: null,
    };
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(state({ connections: [connection] })),
    });
    fixture.detectChanges();
    await settle();

    component.openHostedSetup(connection);
    fixture.detectChanges();
    await settle();

    const setup = fixture.nativeElement.querySelector('.connection-panel');
    expect(document.activeElement).toBe(setup.querySelector('h3'));
    expect(setup.textContent).toContain(T.GCF.MISC.ASSISTANT_ACCESS.HOSTED_DISCLOSURE);
    expect(setup.textContent).toContain(
      'ULTRA_TASKS_RELAY_DEVICE_KEY=<RELAY_DEVICE_KEY>',
    );
    expect(setup.textContent).toContain(
      'ULTRA_TASKS_LOCAL_ASSISTANT_KEY=<LOCAL_ASSISTANT_KEY>',
    );
    expect(setup.textContent).toContain('tools/hosted-mcp/device/index.cjs');
    expect(component.issued()).toBeNull();

    component.closeHostedSetup();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.connection-panel')).toBeNull();
  });

  it('revokes only the selected connection after confirmation', async () => {
    const selected: AssistantAccessConnection = {
      id: 'selected',
      name: 'Codex',
      scopes: ['tasks:read'],
      projectIds: null,
    };
    const remaining: AssistantAccessConnection = { ...selected, id: 'remaining' };
    const revokeAssistantAccessConnection = jasmine
      .createSpy()
      .and.resolveTo(state({ connections: [remaining] }));
    setEa({
      getAssistantAccessState: jasmine
        .createSpy()
        .and.resolveTo(state({ connections: [selected, remaining] })),
      revokeAssistantAccessConnection,
    });
    fixture.detectChanges();
    await settle();

    confirm = false;
    await component.revoke(selected);
    expect(revokeAssistantAccessConnection).not.toHaveBeenCalled();
    confirm = true;
    await component.revoke(selected);
    expect(revokeAssistantAccessConnection).toHaveBeenCalledOnceWith(selected.id);
    expect(component.state()?.connections).toEqual([remaining]);
  });

  it('does not throw when the Electron bridge is unavailable', async () => {
    fixture.detectChanges();
    await settle();
    await component.toggle(true);
    expect(component.state()).toBeNull();
  });
});
