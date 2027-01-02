import { computed, inject, Injectable, Injector, resource } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import type { MarketplaceReportScope } from './marketplace-report-data.service';

/** Lets menus offer installed reports without pulling the Marketplace into the main bundle. */
@Injectable({ providedIn: 'root' })
export class MarketplaceReportLauncherService {
  private readonly _injector = inject(Injector);
  private readonly _matDialog = inject(MatDialog);
  private readonly _marketplace = resource({
    loader: async () => {
      const [{ MarketplaceInstallationsService }, { MarketplaceSummaryDialogComponent }] =
        await Promise.all([
          import('./marketplace-installations.service'),
          import('./ui/marketplace-summary-dialog/marketplace-summary-dialog.component'),
        ]);
      return {
        reports: this._injector.get(MarketplaceInstallationsService).runnable,
        dialog: MarketplaceSummaryDialogComponent,
      };
    },
  });

  readonly hasReports = computed(
    () => this._marketplace.hasValue() && this._marketplace.value().reports().length > 0,
  );

  open(scope: MarketplaceReportScope): void {
    if (!this.hasReports() || !this._marketplace.hasValue()) return;
    this._matDialog.open(this._marketplace.value().dialog, { data: { scope } });
  }
}
