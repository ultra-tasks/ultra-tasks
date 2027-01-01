import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActiveWorkContext, PluginWorkContextHeaderBtnCfg } from './plugin-api.model';
import { BuiltInPluginLauncherService } from './built-in-plugin-launcher.service';
import { BuiltInPluginService } from './built-in-plugin.service';
import { PluginBridgeService } from './plugin-bridge.service';
import { PluginBridgeContextService } from './plugin-bridge-context.service';

describe('BuiltInPluginLauncherService', () => {
  const today: ActiveWorkContext = {
    id: 'TODAY',
    type: 'TODAY',
    title: 'Today',
    taskIds: [],
  };
  let service: BuiltInPluginLauncherService;
  const enable = jasmine.createSpy<BuiltInPluginService['enable']>('enable');
  const executeShortcut =
    jasmine.createSpy<PluginBridgeService['executeShortcut']>('executeShortcut');
  const getActiveWorkContext =
    jasmine.createSpy<PluginBridgeContextService['getActiveWorkContext']>(
      'getActiveWorkContext',
    );
  const workContextEmbedPluginId = signal<string | null>(null);
  const onDocClick =
    jasmine.createSpy<PluginWorkContextHeaderBtnCfg['onClick']>('onDocClick');

  beforeEach(() => {
    enable.calls.reset();
    enable.and.resolveTo(true);
    executeShortcut.calls.reset();
    executeShortcut.and.resolveTo(true);
    getActiveWorkContext.calls.reset();
    getActiveWorkContext.and.resolveTo(today);
    workContextEmbedPluginId.set(null);
    onDocClick.calls.reset();
    onDocClick.and.stub();
    TestBed.configureTestingModule({
      providers: [
        { provide: BuiltInPluginService, useValue: { enable } },
        {
          provide: PluginBridgeService,
          useValue: {
            executeShortcut,
            workContextEmbedPluginId,
            workContextHeaderButtons: () => [
              { pluginId: 'doc-mode', onClick: onDocClick },
            ],
          },
        },
        { provide: PluginBridgeContextService, useValue: { getActiveWorkContext } },
      ],
    });
    service = TestBed.inject(BuiltInPluginLauncherService);
  });

  it('runs the existing capture shortcut after the opted-in feature is ready', async () => {
    await service.addMultipleTasks();
    expect(enable).toHaveBeenCalledOnceWith('brain-dump', true);
    expect(executeShortcut).toHaveBeenCalledOnceWith('brain-dump:open-brain-dump');
  });

  it('keeps Yesterday’s Tasks closed when activation is cancelled', async () => {
    enable.and.resolveTo(false);
    await service.showYesterdaysTasks();
    expect(enable).toHaveBeenCalledOnceWith('yesterday-tasks', true);
    expect(executeShortcut).not.toHaveBeenCalled();
  });

  it('preserves a prior context opt-in that is restored during activation', async () => {
    enable.and.callFake(async () => {
      workContextEmbedPluginId.set('doc-mode');
      return true;
    });
    expect(await service.setDocMode(true)).toBe(true);
    expect(service.isDocMode()).toBe(true);
    expect(onDocClick).not.toHaveBeenCalled();
  });

  it('does not select Doc Mode in another context while the confirmation is open', async () => {
    getActiveWorkContext.and.returnValues(
      Promise.resolve(today),
      Promise.resolve({ ...today, id: 'p1', type: 'PROJECT' }),
    );
    expect(await service.setDocMode(true)).toBe(false);
    expect(onDocClick).not.toHaveBeenCalled();
  });

  it('returns from Doc Mode to List without turning the feature off globally', async () => {
    workContextEmbedPluginId.set('doc-mode');
    onDocClick.and.callFake(() => workContextEmbedPluginId.set(null));
    expect(await service.setDocMode(false)).toBe(true);
    expect(service.isDocMode()).toBe(false);
    expect(onDocClick).toHaveBeenCalledOnceWith(today);
    expect(enable).not.toHaveBeenCalled();
  });
});
