import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_SLIDE_TOGGLE_DEFAULT_OPTIONS,
  MatSlideToggle,
} from '@angular/material/slide-toggle';
import { TranslatePipe } from '@ngx-translate/core';
import {
  BUILT_IN_FEATURES,
  BuiltInFeatureId,
} from '../../../plugins/built-in-features.const';
import { BuiltInPluginService } from '../../../plugins/built-in-plugin.service';
import { T } from '../../../t.const';

@Component({
  selector: 'built-in-features',
  imports: [MatButton, MatSlideToggle, TranslatePipe],
  providers: [
    {
      provide: MAT_SLIDE_TOGGLE_DEFAULT_OPTIONS,
      useValue: { disableToggleValue: true },
    },
  ],
  templateUrl: './built-in-features.component.html',
  styleUrl: './built-in-features.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuiltInFeaturesComponent {
  readonly ids = input.required<readonly BuiltInFeatureId[]>();
  readonly heading = input<string>();
  readonly features = inject(BuiltInPluginService);
  readonly T = T;

  readonly rows = computed(() => {
    const states = this.features.states();
    const pending = this.features.pending();
    return this.ids().flatMap((id) => {
      const state = states.get(id);
      const supported = this.features.supports(id);
      if (state?.type !== 'built-in' || (!supported && !state.isEnabled)) {
        return [];
      }
      const { label, description } = BUILT_IN_FEATURES[id];
      const action = this.features.getAction(id);
      return [
        {
          id,
          label,
          description,
          supported,
          actionLabel:
            action === 'configure'
              ? T.PLUGINS.CONFIGURE
              : action === 'open'
                ? id === 'automations'
                  ? T.PLUGINS.BUILT_IN.MANAGE_RULES
                  : T.PLUGINS.BUILT_IN.OPEN
                : null,
          pending: pending.has(id) || state.status === 'loading',
          enabled: state.isEnabled,
          retryLabel:
            state.status === 'error'
              ? T.PLUGINS.BUILT_IN.RETRY
              : state.manifest.permissions?.includes('nodeExecution') &&
                  state.status === 'not-loaded' &&
                  state.isEnabled
                ? T.PLUGINS.BUILT_IN.ALLOW_ON_DEVICE
                : null,
        },
      ];
    });
  });

  toggle(id: BuiltInFeatureId, enabled: boolean): void {
    if (enabled) {
      void this.features.disable(id);
    } else {
      void this.features.enable(id);
    }
  }
}
