import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import bundledList from '../../../assets/startup-quotes.json';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { LS } from '../persistence/storage-keys.const';
import { PUBLIC_QUOTES_URL, StartupQuoteService } from './startup-quote.service';
import { parseStartupQuotes } from './startup-quote.util';

const list = (revision: number, text = 'Quote ' + revision): unknown => ({
  revision,
  quotes: [{ text, by: 'Someone' }],
});

describe('startup quotes', () => {
  let http: HttpTestingController;
  const keys = [LS.STARTUP_QUOTES, LS.STARTUP_QUOTE_HOLD, LS.STARTUP_QUOTES_LAST_REFRESH];

  const setup = (misc: Record<string, unknown> = {}): StartupQuoteService => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: GlobalConfigService,
          useValue: { misc$: of(misc), misc: signal(misc) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(StartupQuoteService);
  };
  const flushBundled = async (body: unknown): Promise<void> => {
    http.expectOne('./assets/startup-quotes.json').flush(body as object);
    await new Promise((resolve) => setTimeout(resolve));
  };
  const storedRevision = (): number =>
    JSON.parse(localStorage.getItem(LS.STARTUP_QUOTES) as string).revision;

  beforeEach(() => keys.forEach((key) => localStorage.removeItem(key)));
  afterEach(() => {
    http?.verify();
    keys.forEach((key) => localStorage.removeItem(key));
  });

  it('accepts every entry of the bundled list', () => {
    expect(parseStartupQuotes(bundledList)?.quotes.length).toBe(
      bundledList.quotes.length,
    );
  });

  it('rejects malformed lists', () => {
    [
      null,
      'text',
      { revision: 1, quotes: [] },
      { quotes: [{ text: 'a', by: 'b' }] },
      { revision: 1, quotes: [null] },
      { revision: 1, quotes: [{ text: 'No author' }] },
      { revision: 1, quotes: [{ text: 'x'.repeat(221), by: 'b' }] },
    ].forEach((value) => expect(parseStartupQuotes(value)).toBeNull());
  });

  it('prefers the newer public list', async () => {
    const done = setup().init();
    await flushBundled(list(1));
    http.expectOne(PUBLIC_QUOTES_URL).flush(list(2) as object);
    await done;
    expect(storedRevision()).toBe(2);
    expect(localStorage.getItem(LS.STARTUP_QUOTES_LAST_REFRESH)).not.toBeNull();
  });

  it('keeps a newer stored list, and the bundled one when offline', async () => {
    const done = setup().init();
    await flushBundled(list(3));
    http.expectOne(PUBLIC_QUOTES_URL).error(new ProgressEvent('error'));
    await done;
    expect(storedRevision()).toBe(3);
    expect(localStorage.getItem(LS.STARTUP_QUOTES_LAST_REFRESH)).toBeNull();
  });

  it('does not go online again within a week', async () => {
    localStorage.setItem(LS.STARTUP_QUOTES_LAST_REFRESH, String(Date.now() - 1000));
    const done = setup().init();
    await flushBundled(list(1));
    await done;
    expect(storedRevision()).toBe(1);
  });

  it('does not go online when update checks are off', async () => {
    const done = setup({ isCheckForUpdates: false }).init();
    await flushBundled(list(1));
    await done;
    expect(storedRevision()).toBe(1);
  });

  it('mirrors the setting for the inline script', async () => {
    const done = setup({
      isShowProductivityTipLonger: true,
      isCheckForUpdates: false,
    }).init();
    await flushBundled(list(1));
    await done;
    expect(localStorage.getItem(LS.STARTUP_QUOTE_HOLD)).toBe('1');
  });
});
