import { HttpClient } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { distinctUntilChanged, map, timeout } from 'rxjs/operators';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- same dependency as UpdateCheckService
import { GlobalConfigService } from '../../features/config/global-config.service';
import { Log } from '../log';
import { LS } from '../persistence/storage-keys.const';
import { parseStartupQuotes, StartupQuoteList } from './startup-quote.util';

const BUNDLED_URL = './assets/startup-quotes.json';
/** The same file on main, so a merged change reaches installed apps. */
export const PUBLIC_QUOTES_URL =
  'https://raw.githubusercontent.com/ultra-tasks/ultra-tasks/main/src/assets/startup-quotes.json';
const REFRESH_INTERVAL = 7 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT = 15 * 1000;

/**
 * Keeps the list for the startup screen in localStorage, where the inline script
 * in index.html can read it before anything else has loaded. The newest revision
 * of the stored, the bundled and the public list wins; offline, the bundled one
 * is always there.
 *
 * Privacy: the weekly refresh is a bare GET without identifiers, and turning off
 * `misc.isCheckForUpdates` turns it off too.
 */
@Injectable({ providedIn: 'root' })
export class StartupQuoteService {
  private _http = inject(HttpClient);
  private _globalConfigService = inject(GlobalConfigService);
  private _destroyRef = inject(DestroyRef);

  async init(): Promise<void> {
    this._globalConfigService.misc$
      .pipe(
        map((misc) => !!misc?.isShowProductivityTipLonger),
        distinctUntilChanged(),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((isHold) =>
        localStorage.setItem(LS.STARTUP_QUOTE_HOLD, isHold ? '1' : '0'),
      );

    await this._accept(BUNDLED_URL);

    const lastRefresh = Number(localStorage.getItem(LS.STARTUP_QUOTES_LAST_REFRESH)) || 0;
    if (
      this._globalConfigService.misc()?.isCheckForUpdates !== false &&
      Math.abs(Date.now() - lastRefresh) >= REFRESH_INTERVAL &&
      (await this._accept(PUBLIC_QUOTES_URL))
    ) {
      localStorage.setItem(LS.STARTUP_QUOTES_LAST_REFRESH, String(Date.now()));
    }
  }

  /** Stores the list at `url` if it is newer. False if it could not be read. */
  private async _accept(url: string): Promise<boolean> {
    try {
      const list = parseStartupQuotes(
        await firstValueFrom(this._http.get<unknown>(url).pipe(timeout(REQUEST_TIMEOUT))),
      );
      if (!list) {
        throw new Error('Malformed quote list');
      }
      if (list.revision > (this._stored()?.revision ?? 0)) {
        localStorage.setItem(LS.STARTUP_QUOTES, JSON.stringify(list));
      }
      return true;
    } catch (err) {
      // Being offline is a normal state.
      Log.log('Startup quotes not refreshed', { error: (err as Error)?.message });
      return false;
    }
  }

  private _stored(): StartupQuoteList | null {
    try {
      return parseStartupQuotes(
        JSON.parse(localStorage.getItem(LS.STARTUP_QUOTES) || 'null'),
      );
    } catch {
      return null;
    }
  }
}
