import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../../t.const';
import {
  MarketplaceSubmission,
  MarketplaceSubmissionError,
  MarketplaceSubmissionPreview,
  MarketplaceSubmissionsService,
} from '../../marketplace-submissions.service';
import { MarketplaceSubmissionsComponent } from './marketplace-submissions.component';

const labels = T.PLUGINS.SUBMISSIONS;
const repositoryUrl = 'https://github.com/studio-tools/focus-snapshot';
const releaseUrl = repositoryUrl + '/releases/tag/v1.0.0';
const createdAt = '2026-01-01T12:00:00.000Z';
const candidate: MarketplaceSubmissionPreview = {
  manifest: {
    id: 'studio-tools.focus-snapshot',
    name: 'Focus Snapshot',
    description: 'Summarize selected tasks.',
    version: '1.0.0',
    manifestVersion: 1,
    minSupVersion: '1.0.0',
    hooks: [],
    permissions: [],
    ultraTasks: {
      formatVersion: 1,
      apiVersion: 1,
      platforms: ['desktop'],
      publicCapability: 'selected-tasks-summary',
    },
  },
  release: {
    repositoryId: 1,
    ownerId: 2,
    owner: 'studio-tools',
    repository: 'focus-snapshot',
    repositoryUrl,
    releaseId: 3,
    assetId: 4,
    tag: 'v1.0.0',
    notes: 'Initial release',
    sha256: 'a'.repeat(64),
    size: 500,
  },
  sourceCommit: 'b'.repeat(40),
  license: 'MIT',
};
const pending: MarketplaceSubmission = {
  ...candidate.release,
  releaseUrl,
  nonce: 'c'.repeat(32),
  name: candidate.manifest.name,
  pluginId: candidate.manifest.id,
  version: candidate.manifest.version,
  description: '',
  sourceCommit: candidate.sourceCommit,
  license: candidate.license,
  createdAt,
  phase: 'awaiting-issue',
  activity: [{ phase: 'awaiting-issue', date: createdAt }],
};
const approved: MarketplaceSubmission = {
  ...pending,
  issueNumber: 42,
  issueUrl: 'https://github.com/ultra-tasks/ultra-tasks/issues/42',
  phase: 'approved',
  activity: [...pending.activity, { phase: 'approved', date: createdAt }],
};

describe('MarketplaceSubmissionsComponent', () => {
  let fixture: ComponentFixture<MarketplaceSubmissionsComponent>;
  let service: jasmine.SpyObj<MarketplaceSubmissionsService>;
  let host: HTMLElement;
  const submissions = signal<readonly MarketplaceSubmission[]>([]);

  const show = (startSubmission = false): void => {
    fixture.componentRef.setInput('startSubmission', startSubmission);
    fixture.detectChanges();
  };

  const button = (label: string): HTMLButtonElement | undefined =>
    Array.from(host.querySelectorAll('button')).find((element) =>
      element.textContent?.includes(label),
    );

  const click = (label: string): void => {
    const element = button(label);
    expect(element).withContext(label).toBeDefined();
    element?.click();
    fixture.detectChanges();
  };

  const setValue = (selector: string, value: string): void => {
    const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    expect(input).withContext(selector).not.toBeNull();
    if (input) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
  };

  const update = async (): Promise<void> => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    submissions.set([]);
    service = jasmine.createSpyObj<MarketplaceSubmissionsService>(
      'MarketplaceSubmissionsService',
      ['preview', 'submit', 'refresh', 'requestPublish', 'reopenSubmission'],
      { submissions },
    );
    TestBed.configureTestingModule({
      imports: [MarketplaceSubmissionsComponent, TranslateModule.forRoot()],
      providers: [{ provide: MarketplaceSubmissionsService, useValue: service }],
    });
    fixture = TestBed.createComponent(MarketplaceSubmissionsComponent);
    host = fixture.nativeElement;
  });

  it('requires a loaded release and authorship confirmation before opening the public draft', async () => {
    service.preview.and.resolveTo(candidate);
    service.submit.and.callFake(() => {
      submissions.set([pending]);
      return pending;
    });
    show(true);
    setValue('input[type=url]', releaseUrl);
    click(labels.LOAD_RELEASE);
    await update();
    setValue('textarea', 'Select a task and run Focus Snapshot.');

    expect(service.preview).toHaveBeenCalledOnceWith(
      releaseUrl,
      jasmine.any(AbortSignal),
    );
    expect(service.submit).not.toHaveBeenCalled();
    expect(button(labels.SUBMIT_FOR_REVIEW)?.disabled).toBeTrue();

    host.querySelector<HTMLInputElement>('input[type=checkbox]')?.click();
    fixture.detectChanges();
    click(labels.SUBMIT_FOR_REVIEW);

    expect(service.submit).toHaveBeenCalledOnceWith(
      candidate,
      'Select a task and run Focus Snapshot.',
    );
    expect(button(labels.FIND_REVIEW)).toBeDefined();

    service.refresh.and.callFake(async () => {
      const checking: MarketplaceSubmission = { ...approved, phase: 'checking' };
      submissions.set([checking]);
      return checking;
    });
    click(labels.FIND_REVIEW);
    await update();
    expect(service.refresh).toHaveBeenCalledOnceWith(pending.nonce, undefined);
    expect(host.textContent).toContain(labels.CHECKING);
    expect(button(labels.REVIEW_PUBLICATION)).toBeUndefined();
  });

  it('opens publication only from approval and exposes the listing once the exact release is live', async () => {
    submissions.set([approved]);
    service.requestPublish.and.callFake(async () => {
      const requested = { ...approved, publishRequested: true };
      submissions.set([requested]);
      return requested;
    });
    const viewListing = jasmine.createSpy('viewListing');
    fixture.componentInstance.viewListing.subscribe(viewListing);
    show();
    click(labels.VIEW_REVIEW);
    click(labels.REVIEW_PUBLICATION);

    expect(host.textContent).toContain(approved.sha256);
    expect(service.requestPublish).not.toHaveBeenCalled();
    click(labels.PUBLISH_RELEASE);
    await update();
    expect(service.requestPublish).toHaveBeenCalledOnceWith(approved.nonce);
    expect(host.textContent).toContain(labels.AWAITING_GITHUB);

    const published: MarketplaceSubmission = {
      ...approved,
      phase: 'published',
      live: false,
    };
    service.refresh.and.callFake(async () => {
      submissions.set([published]);
      return published;
    });
    click(labels.REFRESH_STATUS);
    await update();
    expect(host.textContent).toContain(labels.PUBLISHED);
    expect(button(labels.VIEW_LISTING)).toBeUndefined();

    submissions.set([{ ...published, live: true }]);
    fixture.detectChanges();
    click(labels.VIEW_LISTING);
    expect(viewListing).toHaveBeenCalledOnceWith({
      id: approved.pluginId,
      sha256: approved.sha256,
    });
  });

  it('shows a failed GitHub handoff as retryable and leaves publication when approval changes', async () => {
    submissions.set([{ ...approved, publishRequested: true }]);
    show();
    click(labels.VIEW_REVIEW);
    click(labels.REVIEW_PUBLICATION);
    const failed = {
      ...approved,
      publishRequested: false,
      message: 'The catalog was unavailable. Please retry.',
    };
    service.refresh.and.callFake(async () => {
      submissions.set([failed]);
      return failed;
    });
    click(labels.REFRESH_STATUS);
    await update();
    expect(host.textContent).toContain(failed.message);
    expect(host.textContent).not.toContain(labels.AWAITING_GITHUB);

    service.requestPublish.and.callFake(async () => {
      submissions.set([{ ...approved, phase: 'revoked', live: false }]);
      throw new MarketplaceSubmissionError('notApproved');
    });
    click(labels.PUBLISH_RELEASE);
    await update();
    expect(host.querySelector('[role=status]')?.textContent).toContain(labels.REVOKED);
    expect(button(labels.SUBMIT_NEW_RELEASE)).toBeDefined();
    expect(button(labels.PUBLISH_RELEASE)).toBeUndefined();
  });
});
