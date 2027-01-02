import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSlideToggle, MatSlideToggleChange } from '@angular/material/slide-toggle';
import { TranslatePipe } from '@ngx-translate/core';
import { APP_LOCK_METHOD_LABELS } from '../../../core/app-lock/app-lock-method-labels.const';
import { AppLockService } from '../../../core/app-lock/app-lock.service';
import { T } from '../../../t.const';
import { SettingHelpComponent } from '../../../ui/setting-help/setting-help.component';

/** Device-local, like the lock itself. Renders nothing where there is no lock. */
@Component({
  selector: 'app-lock-settings',
  templateUrl: './app-lock-settings.component.html',
  styleUrl: './app-lock-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButton,
    MatFormField,
    MatInput,
    MatSlideToggle,
    SettingHelpComponent,
    TranslatePipe,
  ],
})
export class AppLockSettingsComponent {
  readonly appLock = inject(AppLockService);
  readonly T = T;

  readonly label = computed(() => {
    const support = this.appLock.support();
    return support && APP_LOCK_METHOD_LABELS[support.method];
  });

  constructor() {
    // A fingerprint or PIN may have been added since the app started.
    void this.appLock.refreshSupport();
  }

  async toggle(change: MatSlideToggleChange): Promise<void> {
    if (!change.checked) {
      this.appLock.disable();
      return;
    }
    await this.appLock.enable();
    // The switch moved on its own; it stays on only if the person was confirmed.
    change.source.checked = this.appLock.isEnabled();
  }
}
