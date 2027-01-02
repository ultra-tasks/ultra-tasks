import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { IS_TAURI_ACCOUNT_SYNC_TOKEN } from '../../../app.constants';
import { Log } from '../../../core/log';
import { SnackService } from '../../../core/snack/snack.service';
import { T } from '../../../t.const';
import { AccountDataSummaryService } from '../account-data-summary.service';
import { TauriProfileSwitchService } from './tauri-profile-switch.service';

/** The Account page's way to sign in from Tauri's local profile, and back to that profile. */
@Component({
  selector: 'tauri-profile-switch',
  templateUrl: './tauri-profile-switch.component.html',
  styleUrl: './tauri-profile-switch.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatCheckbox, MatIcon, TranslatePipe],
})
export class TauriProfileSwitchComponent implements OnInit {
  private readonly _switch = inject(TauriProfileSwitchService);
  private readonly _dataSummary = inject(AccountDataSummaryService);
  private readonly _snack = inject(SnackService);

  /** Another provider already syncs the local profile. */
  readonly hasProvider = input(false);
  readonly setupRequested = output<void>();

  readonly T = T;
  readonly isAccountProfile = inject(IS_TAURI_ACCOUNT_SYNC_TOKEN);
  readonly hasTasks = signal(false);
  readonly isBringTasks = signal(true);
  readonly isSwitching = signal(false);

  async ngOnInit(): Promise<void> {
    if (!this.isAccountProfile) {
      this.hasTasks.set((await this._dataSummary.local()).hasUserData);
    }
  }

  openAccount(): Promise<void> {
    return this._run(() =>
      this._switch.openAccountProfile(this.hasTasks() && this.isBringTasks()),
    );
  }

  openLocal(): Promise<void> {
    return this._run(() => this._switch.openLocalProfile());
  }

  /** Stays busy after a success: the app is about to close. */
  private async _run(open: () => Promise<void>): Promise<void> {
    this.isSwitching.set(true);
    try {
      await open();
    } catch {
      Log.err('Tauri: Could not open the other profile');
      this._snack.open({ type: 'ERROR', msg: T.TAURI_PROFILE.SWITCH_FAILED });
      this.isSwitching.set(false);
    }
  }
}
