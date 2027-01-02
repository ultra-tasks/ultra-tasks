import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LS } from '../../core/persistence/storage-keys.const';
import { StartupQuote } from '../../core/startup-quote/startup-quote.util';
import { StartupQuoteComponent } from './startup-quote.component';

describe('StartupQuoteComponent', () => {
  const w = window as Window & { startupQuote?: StartupQuote };
  let original: StartupQuote | undefined;

  const render = (text: string): ComponentFixture<StartupQuoteComponent> => {
    w.startupQuote = { text, by: 'Someone' };
    const fixture = TestBed.createComponent(StartupQuoteComponent);
    fixture.detectChanges();
    return fixture;
  };
  const isShown = (fixture: ComponentFixture<StartupQuoteComponent>): boolean =>
    !!fixture.nativeElement.querySelector('blockquote');

  beforeEach(() => {
    original = w.startupQuote;
    localStorage.removeItem(LS.STARTUP_QUOTE_DISMISSED);
    TestBed.configureTestingModule({
      imports: [StartupQuoteComponent, TranslateModule.forRoot()],
    });
  });
  afterEach(() => {
    w.startupQuote = original;
    localStorage.removeItem(LS.STARTUP_QUOTE_DISMISSED);
  });

  it('stays dismissed until there is another quote', () => {
    const fixture = render('First');
    expect(isShown(fixture)).toBe(true);

    fixture.nativeElement.querySelector('button').click();
    fixture.detectChanges();

    expect(isShown(fixture)).toBe(false);
    expect(isShown(render('First'))).toBe(false);
    expect(isShown(render('Second'))).toBe(true);
  });
});
