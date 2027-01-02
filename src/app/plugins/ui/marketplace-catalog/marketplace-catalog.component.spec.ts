import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MarketplaceCatalogEntry } from '../../marketplace-catalog.model';
import { MarketplaceCatalogComponent } from './marketplace-catalog.component';

const ENTRY: MarketplaceCatalogEntry = {
  id: 'studio-tools.focus-snapshot',
  name: 'Focus Snapshot',
  description: 'Summarizes the tasks you select.',
  owner: 'studio-tools',
  repository: 'focus-snapshot',
  version: '1.2.3',
  tag: 'v1.2.3',
  commit: 'b'.repeat(40),
  sha256: 'a'.repeat(64),
  issueNumber: 42,
  reviewedAt: '2026-11-18T12:00:00.000Z',
  publishedAt: '2026-11-18T12:00:01.000Z',
  capability: 'task-report',
  artifactUrl: 'https://example.com/package.zip',
};

describe('MarketplaceCatalogComponent', () => {
  let fixture: ComponentFixture<MarketplaceCatalogComponent>;
  let element: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MarketplaceCatalogComponent, TranslateModule.forRoot()],
    });
    fixture = TestBed.createComponent(MarketplaceCatalogComponent);
    fixture.componentRef.setInput('entries', [ENTRY]);
    element = fixture.nativeElement;
  });

  it('presents the exact reviewed version and opens the listing by plugin id', () => {
    const select = jasmine.createSpy('select entry');
    fixture.componentInstance.selectEntry.subscribe(select);
    fixture.detectChanges();

    expect(element.querySelector('article')?.textContent).toContain('Focus Snapshot');
    expect(element.querySelector('.reviewed')?.textContent).toContain('v1.2.3');
    element.querySelector('article button')?.dispatchEvent(new MouseEvent('click'));
    expect(select).toHaveBeenCalledOnceWith(ENTRY.id);
  });

  it('exposes the review and release identity without offering the archive', () => {
    fixture.componentRef.setInput('selected', ENTRY);
    fixture.detectChanges();

    const links = Array.from(element.querySelectorAll('a'), (link) => link.href);
    expect(links).toEqual([
      'https://github.com/ultra-tasks/ultra-tasks/issues/42',
      'https://github.com/studio-tools/focus-snapshot',
      'https://github.com/ultra-tasks/ultra-tasks/security/policy',
    ]);
    expect(element.querySelector('details')?.textContent).toContain(ENTRY.commit);
    expect(element.querySelector('details')?.textContent).toContain(ENTRY.sha256);
    expect(element.querySelectorAll('button').length).toBe(1);
  });

  it('does not call a plugin Ultra Tasks published itself independently reviewed', () => {
    const official = { ...ENTRY, owner: 'ultra-tasks' };
    fixture.componentRef.setInput('entries', [official]);
    fixture.componentRef.setInput('selected', official);
    fixture.detectChanges();
    expect(element.querySelector('.reviewed')?.textContent).toContain(
      'PLUGINS.SUBMISSIONS.OFFICIAL',
    );
    expect(element.textContent).toContain('PLUGINS.SUBMISSIONS.CATALOG_OFFICIAL_SCOPE');
  });

  it('requests installation of the exact listing only after the user clicks install', () => {
    const accept = jasmine.createSpy('accept release');
    fixture.componentInstance.acceptRelease.subscribe(accept);
    fixture.componentRef.setInput('selected', ENTRY);
    fixture.componentRef.setInput('installAction', 'install');
    fixture.detectChanges();

    expect(accept).not.toHaveBeenCalled();
    Array.from(element.querySelectorAll('button'))
      .find((button) =>
        button.textContent?.includes('PLUGINS.SUBMISSIONS.INSTALL_REVIEWED'),
      )
      ?.click();
    expect(accept).toHaveBeenCalledOnceWith(ENTRY);
  });

  it('offers a retry while retaining the last known review listings', () => {
    const refresh = jasmine.createSpy('refresh');
    fixture.componentInstance.refresh.subscribe(refresh);
    fixture.componentRef.setInput('failed', true);
    fixture.detectChanges();

    expect(element.querySelector('article')?.textContent).toContain('Focus Snapshot');
    element.querySelector('.callout button')?.dispatchEvent(new MouseEvent('click'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('focuses the listing heading and returns to the named browse action', () => {
    fixture.componentRef.setInput('selected', ENTRY);
    fixture.detectChanges();
    fixture.componentInstance.focusDetail();
    expect(document.activeElement).toBe(element.querySelector('h2'));

    fixture.componentRef.setInput('selected', null);
    fixture.detectChanges();
    fixture.componentInstance.restoreBrowseFocus(ENTRY.id);
    const listingButton = element.querySelector('article button');
    expect(document.activeElement).toBe(listingButton);
    expect(listingButton?.getAttribute('aria-label')).toContain(ENTRY.name);
  });
});
