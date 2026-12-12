import { inject, Injectable, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { IS_ELECTRON } from '../app.constants';
import { PluginLog } from '../core/log';
import { SnackService } from '../core/snack/snack.service';
import { T } from '../t.const';
import {
  DialogConfirmComponent,
  DialogConfirmData,
} from '../ui/dialog-confirm/dialog-confirm.component';
import { BUILT_IN_FEATURES, BuiltInFeatureId } from './built-in-features.const';
import { PluginBridgeService } from './plugin-bridge.service';
import { PluginConfigService } from './plugin-config.service';
import { PluginService } from './plugin.service';

const DESKTOP_PLATFORM = IS_ELECTRON
  ? window.ea.isMacOS()
    ? 'mac'
    : window.ea.isLinux()
      ? 'linux'
      : 'windows'
  : null;

type FeatureAction = 'configure' | 'open';

/** Host controls for the existing shipped plugin identities and saved data. */
@Injectable({ providedIn: 'root' })
export class BuiltInPluginService {
  private readonly _plugins = inject(PluginService);
  private readonly _bridge = inject(PluginBridgeService);
  private readonly _config = inject(PluginConfigService);
  private readonly _dialog = inject(MatDialog);
  private readonly _router = inject(Router);
  private readonly _translate = inject(TranslateService);
  private readonly _snack = inject(SnackService);
  private readonly _pending = signal<ReadonlySet<BuiltInFeatureId>>(new Set());

  readonly pending = this._pending.asReadonly();
  readonly states = this._plugins.pluginStates;

  supports(id: BuiltInFeatureId): boolean {
    const platforms = BUILT_IN_FEATURES[id].platforms;
    return (
      !platforms || (DESKTOP_PLATFORM !== null && platforms.includes(DESKTOP_PLATFORM))
    );
  }

  async enable(id: BuiltInFeatureId, confirm = false): Promise<boolean> {
    const state = this.states().get(id);
    if (state?.type !== 'built-in' || !this.supports(id) || this.pending().has(id)) {
      return false;
    }
    if (state.status === 'loaded' && state.isEnabled) {
      return true;
    }

    this._setPending(id, true);
    try {
      if (confirm && !state.isEnabled) {
        const { label, description } = BUILT_IN_FEATURES[id];
        const confirmed = await firstValueFrom(
          this._dialog
            .open<DialogConfirmComponent, DialogConfirmData, boolean>(
              DialogConfirmComponent,
              {
                data: {
                  title: this._translate.instant(T.PLUGINS.BUILT_IN.ENABLE_TITLE, {
                    feature: this._translate.instant(label),
                  }),
                  message: description,
                  okTxt: T.PLUGINS.BUILT_IN.TURN_ON,
                },
              },
            )
            .afterClosed(),
        );
        if (confirmed !== true) {
          return false;
        }
      }
      // Retrying an enabled feature can renew this device's permission without
      // writing its existing enabled preference again.
      const current = this.states().get(id);
      const instance = current?.isEnabled
        ? await this._plugins.activatePlugin(id, true)
        : await this._plugins.enableAndActivatePlugin(id);
      return !!instance?.loaded;
    } catch (error) {
      PluginLog.err('Failed to enable built-in feature', id, error);
      return false;
    } finally {
      this._setPending(id, false);
    }
  }

  async disable(id: BuiltInFeatureId): Promise<void> {
    const state = this.states().get(id);
    if (
      state?.type !== 'built-in' ||
      !state.isEnabled ||
      state.status === 'loading' ||
      this.pending().has(id)
    ) {
      return;
    }
    this._setPending(id, true);
    try {
      await this._plugins.disablePlugin(id);
    } catch (error) {
      PluginLog.err('Failed to disable built-in feature', id, error);
    } finally {
      this._setPending(id, false);
    }
  }

  getAction(id: BuiltInFeatureId): FeatureAction | null {
    const state = this.states().get(id);
    if (state?.type !== 'built-in' || state.status !== 'loaded' || !state.isEnabled) {
      return null;
    }
    if (state.manifest.jsonSchemaCfg || this._bridge.hasConfigHandler(id)) {
      return 'configure';
    }
    return BUILT_IN_FEATURES[id].view ? 'open' : null;
  }

  async open(id: BuiltInFeatureId): Promise<void> {
    const state = this.states().get(id);
    if (!state || !this.supports(id) || !this.getAction(id)) {
      return;
    }
    try {
      if (state.manifest.jsonSchemaCfg) {
        await this._config.openPluginConfigDialog(state.manifest, state.path);
      } else if (this._bridge.hasConfigHandler(id)) {
        this._bridge.invokeConfigHandler(id);
      } else {
        await this._router.navigate(['/plugins', id, 'index']);
      }
    } catch (error) {
      PluginLog.err('Failed to open built-in feature settings', id, error);
      this._snack.open({ type: 'ERROR', msg: T.PLUGINS.FAILED_TO_LOAD_CONFIG });
    }
  }

  private _setPending(id: BuiltInFeatureId, pending: boolean): void {
    this._pending.update((ids) => {
      const next = new Set(ids);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}
