import { ChangeDetectionStrategy, Component } from '@angular/core';
import { StartupQuote } from '../../core/startup-quote/startup-quote.util';

/** The quote this start of the app opened with (chosen in index.html). */
@Component({
  selector: 'startup-quote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (quote) {
      <figure>
        @if (quote.title) {
          <figcaption>{{ quote.title }}</figcaption>
          <blockquote>{{ quote.text }}</blockquote>
        } @else {
          <blockquote>“{{ quote.text }}”</blockquote>
          <figcaption>{{ quote.by }}</figcaption>
        }
      </figure>
    }
  `,
  styleUrl: './startup-quote.component.scss',
})
export class StartupQuoteComponent {
  readonly quote = (window as Window & { startupQuote?: StartupQuote }).startupQuote;
}
