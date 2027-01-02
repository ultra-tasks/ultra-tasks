import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import {
  isOfficialEntry,
  MarketplaceCatalogEntry,
} from '../../marketplace-catalog.model';
import { MARKETPLACE_REVIEW_URL } from '../../marketplace-submissions.model';

@Component({
  selector: 'marketplace-catalog',
  imports: [DatePipe, MatButtonModule, MatIcon, NgTemplateOutlet, TranslatePipe],
  templateUrl: './marketplace-catalog.component.html',
  styleUrl: './marketplace-catalog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarketplaceCatalogComponent {
  private readonly _detailHeading = viewChild<ElementRef<HTMLElement>>('detailHeading');
  private readonly _catalogHeading = viewChild<ElementRef<HTMLElement>>('catalogHeading');
  private readonly _listingButtons = viewChildren('listingButton', { read: ElementRef });
  readonly entries = input.required<readonly MarketplaceCatalogEntry[]>();
  readonly selected = input<MarketplaceCatalogEntry | null>(null);
  readonly loading = input(false);
  readonly failed = input(false);
  readonly installAction = input<'install' | 'update' | 'installed' | null>(null);
  readonly working = input(false);

  readonly selectEntry = output<string>();
  readonly acceptRelease = output<MarketplaceCatalogEntry>();
  readonly back = output<void>();
  readonly refresh = output<void>();

  readonly T = T;
  readonly isOfficial = isOfficialEntry;
  readonly L = T.PLUGINS.SUBMISSIONS;
  readonly securityUrl = MARKETPLACE_REVIEW_URL + '/security/policy';

  readonly reviewUrl = computed(() => {
    const selected = this.selected();
    return selected ? `${MARKETPLACE_REVIEW_URL}/issues/${selected.issueNumber}` : null;
  });

  readonly publisherUrl = computed(() => {
    const selected = this.selected();
    return selected
      ? 'https://github.com/' +
          encodeURIComponent(selected.owner) +
          '/' +
          encodeURIComponent(selected.repository)
      : null;
  });

  focusDetail(): void {
    this._detailHeading()?.nativeElement.focus();
  }

  restoreBrowseFocus(id: string | undefined): void {
    const index = this.entries().findIndex((entry) => entry.id === id);
    const target = this._listingButtons()[index] ?? this._catalogHeading();
    target?.nativeElement.focus();
  }
}
