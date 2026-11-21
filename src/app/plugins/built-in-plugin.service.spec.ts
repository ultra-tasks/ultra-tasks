import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { SnackService } from '../core/snack/snack.service';
import { BuiltInPluginService } from './built-in-plugin.service';
import { PluginBridgeService } from './plugin-bridge.service';
import { PluginConfigService } from './plugin-config.service';
import { PluginService } from './plugin.service';
import { PluginState } from './plugin-state.model';

describe('BuiltInPluginService', () => {
  const id = 'voice-reminder';
  const manifest: PluginState['manifest'] = {
    id,
    name: 'Voice Reminder',
    version: '1.0.0',
    minSupVersion: '18.0.0',
    manifestVersion: 1,
    permissions: [],
    hooks: [],
  };
  const state: PluginState = {
    manifest,
    type: 'built-in',
    path: 'assets/bundled-plugins/voice-reminder',
    status: 'not-loaded',
    isEnabled: false,
  };
  const loaded = { manifest, loaded: true, isEnabled: true };
  let states: ReturnType<typeof signal<Map<string, PluginState>>>;
  let service: BuiltInPluginService;
  let plugins: jasmine.SpyObj<PluginService>;
  let confirm: jasmine.Spy;
  let configure: jasmine.Spy;

  beforeEach(() => {
    states = signal(new Map([[id, state]]));
    plugins = jasmine.createSpyObj(
      'PluginService',
      ['activatePlugin', 'enableAndActivatePlugin', 'disablePlugin'],
      { pluginStates: states },
    );
    plugins.activatePlugin.and.resolveTo(loaded);
    plugins.enableAndActivatePlugin.and.resolveTo(loaded);
    plugins.disablePlugin.and.resolveTo();
    confirm = jasmine
      .createSpy('confirm')
      .and.returnValue({ afterClosed: () => of(false) });
    configure = jasmine.createSpy('configure');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PluginService, useValue: plugins },
        {
          provide: PluginBridgeService,
          useValue: { hasConfigHandler: () => true, invokeConfigHandler: configure },
        },
        { provide: PluginConfigService, useValue: {} },
        { provide: MatDialog, useValue: { open: confirm } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
        { provide: SnackService, useValue: { open: jasmine.createSpy('open') } },
      ],
    });
    service = TestBed.inject(BuiltInPluginService);
  });

  it('leaves an opted-out feature off when the user cancels from a contextual entry', async () => {
    expect(await service.enable(id, true)).toBeFalse();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(plugins.enableAndActivatePlugin).not.toHaveBeenCalled();
    expect(plugins.activatePlugin).not.toHaveBeenCalled();
  });

  it('enables the original plugin only after accepting the contextual prompt', async () => {
    confirm.and.returnValue({ afterClosed: () => of(true) });

    expect(await service.enable(id, true)).toBeTrue();
    expect(plugins.enableAndActivatePlugin).toHaveBeenCalledOnceWith(id);
  });

  it('opens the existing configuration for an enabled plugin without changing its opt-in', async () => {
    states.set(new Map([[id, { ...state, status: 'loaded', isEnabled: true }]]));

    expect(await service.enable(id, true)).toBeTrue();
    await service.open(id);

    expect(configure).toHaveBeenCalledOnceWith(id);
    expect(confirm).not.toHaveBeenCalled();
    expect(plugins.enableAndActivatePlugin).not.toHaveBeenCalled();
  });

  it('retries an enabled feature without persisting its opt-in again', async () => {
    states.set(new Map([[id, { ...state, isEnabled: true }]]));

    expect(await service.enable(id)).toBeTrue();
    expect(plugins.activatePlugin).toHaveBeenCalledOnceWith(id, true);
    expect(plugins.enableAndActivatePlugin).not.toHaveBeenCalled();
  });

  it('never runs desktop-only features in a browser', async () => {
    states.set(new Map([['sync-md', { ...state, isEnabled: true }]]));

    expect(service.supports('sync-md')).toBeFalse();
    expect(await service.enable('sync-md')).toBeFalse();
    expect(plugins.activatePlugin).not.toHaveBeenCalled();
    expect(plugins.disablePlugin).not.toHaveBeenCalled();
  });
});
