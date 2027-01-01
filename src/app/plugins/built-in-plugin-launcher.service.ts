import { computed, inject, Injectable } from '@angular/core';
import { BuiltInPluginService } from './built-in-plugin.service';
import { PluginBridgeService } from './plugin-bridge.service';
import { PluginBridgeContextService } from './plugin-bridge-context.service';

const DOC_MODE = 'doc-mode';

@Injectable({ providedIn: 'root' })
export class BuiltInPluginLauncherService {
  private readonly _features = inject(BuiltInPluginService);
  private readonly _bridge = inject(PluginBridgeService);
  private readonly _contextBridge = inject(PluginBridgeContextService);

  readonly isDocMode = computed(
    () => this._bridge.workContextEmbedPluginId() === DOC_MODE,
  );

  async addMultipleTasks(): Promise<void> {
    if (await this._features.enable('brain-dump', true)) {
      await this._bridge.executeShortcut('brain-dump:open-brain-dump');
    }
  }

  async showYesterdaysTasks(): Promise<void> {
    if (await this._features.enable('yesterday-tasks', true)) {
      await this._bridge.executeShortcut('yesterday-tasks:show_yesterday');
    }
  }

  async setDocMode(show: boolean): Promise<boolean> {
    if (show === this.isDocMode()) return true;

    const initiatedIn = await this._contextBridge.getActiveWorkContext();
    if (!initiatedIn || (show && !(await this._features.enable(DOC_MODE, true)))) {
      return false;
    }
    const currentContext = await this._contextBridge.getActiveWorkContext();
    if (
      !currentContext ||
      currentContext.id !== initiatedIn.id ||
      currentContext.type !== initiatedIn.type
    ) {
      return false;
    }

    // Loading the feature can restore Doc Mode for a previously opted-in context.
    if (show === this.isDocMode()) return true;

    const action = this._bridge
      .workContextHeaderButtons()
      .find((button) => button.pluginId === DOC_MODE);
    if (!action) return false;
    await Promise.resolve(action.onClick(currentContext));
    return true;
  }
}
