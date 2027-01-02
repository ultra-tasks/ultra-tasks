import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { APP_LOCK_METHOD_LABELS } from '../app-lock-method-labels.const';
import { AppLockService } from '../app-lock.service';

/** Covers the whole app; while it is only `covered`, there is nothing to press. */
@Component({
  selector: 'app-lock-screen',
  templateUrl: './app-lock-screen.component.html',
  styleUrl: './app-lock-screen.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, TranslatePipe],
})
export class AppLockScreenComponent {
  readonly appLock = inject(AppLockService);
  readonly T = T;

  readonly unlockLabel = computed(() => {
    const method = this.appLock.support()?.method;
    return method ? APP_LOCK_METHOD_LABELS[method] : T.APP_LOCK.UNLOCK;
  });

  private readonly _unlockButton = viewChild<unknown, ElementRef<HTMLElement>>(
    'unlockButton',
    { read: ElementRef },
  );

  constructor() {
    effect(() => this._unlockButton()?.nativeElement.focus());
  }
}
