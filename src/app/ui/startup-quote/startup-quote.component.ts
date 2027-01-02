import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { LS } from '../../core/persistence/storage-keys.const';
import { StartupQuote } from '../../core/startup-quote/startup-quote.util';
import { T } from '../../t.const';

/** The quote this start of the app opened with (chosen in index.html). */
@Component({
  selector: 'startup-quote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatIconButton, TranslatePipe],
  template: `
    @if (quote && !isDismissed()) {
      <figure>
        @if (quote.title) {
          <figcaption>{{ quote.title }}</figcaption>
          <blockquote>{{ quote.text }}</blockquote>
        } @else {
          <blockquote>“{{ quote.text }}”</blockquote>
          <figcaption>{{ quote.by }}</figcaption>
        }
      </figure>
      <button
        mat-icon-button
        type="button"
        [attr.aria-label]="T.G.DISMISS | translate"
        [title]="T.G.DISMISS | translate"
        (click)="dismiss()"
      >
        <mat-icon>close</mat-icon>
      </button>
    }
  `,
  styleUrl: './startup-quote.component.scss',
})
export class StartupQuoteComponent {
  readonly T = T;
  readonly quote = (window as Window & { startupQuote?: StartupQuote }).startupQuote;
  readonly isDismissed = signal(
    !!this.quote && localStorage.getItem(LS.STARTUP_QUOTE_DISMISSED) === this.quote.text,
  );

  /** Hides this quote; the next day's quote shows again. */
  dismiss(): void {
    if (this.quote) {
      localStorage.setItem(LS.STARTUP_QUOTE_DISMISSED, this.quote.text);
    }
    this.isDismissed.set(true);
  }
}
