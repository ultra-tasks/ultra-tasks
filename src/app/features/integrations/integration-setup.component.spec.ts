import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { PluginService } from '../../plugins/plugin.service';
import { PluginBridgeService } from '../../plugins/plugin-bridge.service';
import { PluginMetaPersistenceService } from '../../plugins/plugin-meta-persistence.service';
import { PluginIssueProviderRegistryService } from '../../plugins/issue-provider/plugin-issue-provider-registry.service';
import { PluginInstance } from '../../plugins/plugin-api.model';
import { PluginState } from '../../plugins/plugin-state.model';
import { selectPluginMetadataFeatureState } from '../../plugins/store/plugin-metadata.reducer';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { DialogEditIssueProviderComponent } from '../issue/dialog-edit-issue-provider/dialog-edit-issue-provider.component';
import { selectUnarchivedProjects } from '../project/store/project.selectors';
import { ISSUE_PROVIDER_DEFAULT_COMMON_CFG } from '../issue/issue.const';
import { IssueProvider } from '../issue/issue.model';
import { IntegrationCapabilityService } from './integration-capability.service';
import { IntegrationService } from './integration.service';
import { IntegrationSetupComponent } from './integration-setup.component';
import { IntegrationProviderChoice } from './integration-provider-catalog';

const ID = 'github-issue-provider';
const CHOICE: IntegrationProviderChoice = {
  key: 'GITHUB',
  name: 'GitHub Issues',
  isCalendar: false,
  pluginId: ID,
};
const DRAFT: IssueProvider = {
  ...ISSUE_PROVIDER_DEFAULT_COMMON_CFG,
  id: 'draft-repo',
  issueProviderKey: 'GITHUB',
  isEnabled: true,
  pluginId: ID,
  pluginConfig: { repo: 'studio/app' },
};

const pluginState = (
  id: string,
  type: PluginState['type'],
  isEnabled = false,
  isCalendar = false,
): PluginState => ({
  manifest: {
    id,
    name: id,
    manifestVersion: 1,
    version: '1.0.0',
    minSupVersion: '0.4.0',
    type: 'issueProvider',
    hooks: [],
    permissions: [],
    issueProvider: {
      issueProviderKey: id === ID ? 'GITHUB' : undefined,
      pollIntervalMs: 60000,
      icon: 'extension',
      useAgendaView: isCalendar,
    },
  },
  type,
  path: id,
  isEnabled,
  status: 'not-loaded',
});

describe('IntegrationSetupComponent connector setup', () => {
  let fixture: ComponentFixture<IntegrationSetupComponent>;
  let component: IntegrationSetupComponent;
  let activate: jasmine.Spy;
  let enable: jasmine.Spy;
  let unload: jasmine.Spy;
  let dialogOpen: jasmine.Spy;
  let persistedEnabled: jasmine.Spy;
  let save: jasmine.Spy;
  const providers = signal<IssueProvider[]>([]);
  const states = signal(new Map<string, PluginState>());
  const registeredIds = new Map<string, string>();

  beforeEach(() => {
    providers.set([]);
    states.set(new Map([[ID, pluginState(ID, 'built-in')]]));
    registeredIds.clear();
    const instance: PluginInstance = {
      manifest: states().get(ID)!.manifest,
      isEnabled: true,
      loaded: true,
    };
    activate = jasmine.createSpy('activatePlugin').and.callFake(async () => {
      registeredIds.set('GITHUB', ID);
      states.set(new Map([[ID, { ...pluginState(ID, 'built-in', true), instance }]]));
      return instance;
    });
    enable = jasmine.createSpy('enableAndActivatePlugin').and.resolveTo(instance);
    unload = jasmine.createSpy('unloadPlugin');
    dialogOpen = jasmine
      .createSpy('open')
      .and.returnValue({ afterClosed: () => of(undefined) });
    persistedEnabled = jasmine.createSpy('isPluginEnabled').and.resolveTo(false);
    save = jasmine.createSpy('saveConnection').and.callFake((provider) => provider);
    TestBed.configureTestingModule({
      imports: [IntegrationSetupComponent, TranslateModule.forRoot()],
      providers: [
        provideMockStore({
          selectors: [
            { selector: selectUnarchivedProjects, value: [] },
            { selector: selectPluginMetadataFeatureState, value: [] },
          ],
        }),
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: PluginBridgeService, useValue: { clearOAuthToken: async () => {} } },
        {
          provide: PluginMetaPersistenceService,
          useValue: { isPluginEnabled: persistedEnabled },
        },
        {
          provide: PluginService,
          useValue: {
            pluginStates: states,
            activatePlugin: activate,
            enableAndActivatePlugin: enable,
            unloadPlugin: unload,
          },
        },
        {
          provide: PluginIssueProviderRegistryService,
          useValue: {
            registrationVersion: signal(0),
            getProvider: (key: string) => {
              const pluginId = registeredIds.get(key);
              return pluginId ? { pluginId } : undefined;
            },
          },
        },
        { provide: IntegrationCapabilityService, useValue: { fields: () => [] } },
        { provide: IntegrationService, useValue: { providers, saveConnection: save } },
      ],
    });
    fixture = TestBed.createComponent(IntegrationSetupComponent);
    component = fixture.componentInstance;
  });

  it('groups shipped connectors and exposes only registered, enabled community providers', () => {
    states.set(
      new Map([
        [ID, pluginState(ID, 'built-in')],
        ['events', pluginState('events', 'built-in', false, true)],
        ['community-on', pluginState('community-on', 'uploaded', true)],
        ['community-off', pluginState('community-off', 'uploaded')],
      ]),
    );
    registeredIds.set('plugin:community-on', 'community-on');
    const [work, calendar] = component.choiceGroups();
    expect(work.choices.map((entry) => entry.key)).toEqual(
      jasmine.arrayContaining(['CALDAV', 'GITHUB', 'plugin:community-on']),
    );
    expect(work.choices.map((entry) => entry.key)).not.toContain('plugin:community-off');
    expect(calendar.choices.map((entry) => entry.key)).toEqual(['ICAL', 'plugin:events']);
  });

  it('unloads a fresh connector when account setup is canceled without persisting opt-in', async () => {
    await component.connect(CHOICE);
    expect(dialogOpen.calls.mostRecent().args[0]).toBe(DialogEditIssueProviderComponent);
    expect(activate).toHaveBeenCalledOnceWith(ID, true);
    expect(unload).toHaveBeenCalledOnceWith(ID);
    expect(enable).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('asks before restarting an off connector with an enabled saved connection', async () => {
    providers.set([{ ...DRAFT, id: 'already-saved' }]);
    await component.connect(CHOICE);
    expect(dialogOpen.calls.mostRecent().args[0]).toBe(DialogConfirmComponent);
    expect(activate).not.toHaveBeenCalled();
    expect(enable).not.toHaveBeenCalled();
  });

  it('keeps an explicitly disabled connector off when setup is canceled', async () => {
    const store = TestBed.inject(MockStore);
    store.overrideSelector(selectPluginMetadataFeatureState, [
      { id: ID, isEnabled: false },
    ]);
    store.refreshState();
    await component.connect(CHOICE);
    expect(dialogOpen.calls.mostRecent().args[0]).toBe(DialogConfirmComponent);
    expect(activate).not.toHaveBeenCalled();
    expect(enable).not.toHaveBeenCalled();
  });

  it('keeps a preview connector adopted elsewhere when setup is closed', async () => {
    dialogOpen.and.returnValue({ afterClosed: () => of(DRAFT) });
    await component.connect(CHOICE);
    persistedEnabled.and.resolveTo(true);
    fixture.destroy();
    await Promise.resolve();
    expect(unload).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('persists opt-in only when saving a new connection', async () => {
    dialogOpen.and.returnValue({ afterClosed: () => of(DRAFT) });
    await component.connect(CHOICE);
    expect(enable).not.toHaveBeenCalled();
    await component.save();
    expect(enable).toHaveBeenCalledOnceWith(ID);
    expect(save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        id: DRAFT.id,
        pluginConfig: jasmine.objectContaining({ repo: 'studio/app' }),
      }),
      'sync',
      jasmine.any(String),
      '',
    );
    expect(unload).not.toHaveBeenCalled();
  });
});
