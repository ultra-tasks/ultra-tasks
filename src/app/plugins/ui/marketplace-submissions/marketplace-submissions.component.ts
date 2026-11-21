import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import {
  MarketplaceSubmissionError,
  MarketplaceSubmissionPhase,
  MarketplaceSubmissionPreview,
  MarketplaceSubmissionsService,
} from '../../marketplace-submissions.service';

type Page = 'list' | 'submit' | 'track' | 'review' | 'publish';

const labels = T.PLUGINS.SUBMISSIONS;
const AWAITING_ISSUE = 'awaiting-issue';

const statusLabels: Record<MarketplaceSubmissionPhase, string> = {
  [AWAITING_ISSUE]: labels.AWAITING_ISSUE,
  checking: labels.CHECKING,
  review: labels.IN_REVIEW,
  changes: labels.CHANGES_REQUESTED,
  approved: labels.APPROVED,
  publishing: labels.PUBLISHING,
  published: labels.PUBLISHED,
  revoked: labels.REVOKED,
  closed: labels.CLOSED,
};

const reviewLabels: Record<MarketplaceSubmissionPhase, string> = {
  [AWAITING_ISSUE]: labels.SUBMISSION_HANDOFF,
  checking: labels.REVIEW_PENDING,
  review: labels.REVIEW_ACTIVE,
  changes: labels.REVIEW_FEEDBACK_HINT,
  approved: labels.REVIEW_APPROVED,
  publishing: labels.PUBLISH_WAIT,
  published: labels.PUBLISH_LIVE,
  revoked: labels.REVIEWED_REVOKED,
  closed: labels.REVIEW_CLOSED,
};

const phaseIcons: Record<MarketplaceSubmissionPhase, string> = {
  [AWAITING_ISSUE]: 'pending',
  checking: 'fact_check',
  review: 'verified_user',
  changes: 'feedback',
  approved: 'check_circle',
  publishing: 'publish',
  published: 'public',
  revoked: 'block',
  closed: 'block',
};

const errorLabels: Record<MarketplaceSubmissionError['reason'], string> = {
  invalidRelease: labels.RELEASE_REQUIRED,
  previewFailed: labels.PREVIEW_FAILED,
  unsupported: labels.UNSUPPORTED_RELEASE,
  duplicate: labels.DUPLICATE_RELEASE,
  invalidIssue: labels.ISSUE_INVALID,
  notFound: labels.TRACK_FAILED,
  unavailable: labels.STATUS_UNAVAILABLE,
  storage: labels.STORAGE_ERROR,
  clipboard: labels.COPY_FAILED,
  notApproved: labels.PUBLISH_UNAVAILABLE,
  invalidDetails: labels.INVALID_DETAILS,
};

@Component({
  selector: 'marketplace-submissions',
  templateUrl: './marketplace-submissions.component.html',
  styleUrl: './marketplace-submissions.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButton,
    MatCheckbox,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    NgTemplateOutlet,
    TranslatePipe,
  ],
})
export class MarketplaceSubmissionsComponent implements OnInit {
  readonly startSubmission = input(false);
  readonly discover = output<void>();
  readonly viewListing = output<{ id: string; sha256: string }>();
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _injector = inject(Injector);
  private readonly _service = inject(MarketplaceSubmissionsService);
  private readonly _title = viewChild<ElementRef<HTMLElement>>('pageTitle');
  private readonly _selectedNonce = signal<string | null>(null);
  private _previewController?: AbortController;
  private _enteredFromDiscover = false;

  protected readonly T = T;
  protected readonly labels = labels;
  protected readonly repoLabels = T.PLUGINS.REPO;
  protected readonly statusLabels = statusLabels;
  protected readonly reviewLabels = reviewLabels;
  protected readonly phaseIcons = phaseIcons;
  protected readonly page = signal<Page>('list');
  protected readonly tracked = this._service.submissions;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly releaseUrl = signal('');
  protected readonly issueUrl = signal('');
  protected readonly steps = signal('');
  protected readonly hasPermission = signal(false);
  protected readonly preview = signal<MarketplaceSubmissionPreview | null>(null);
  protected readonly selected = computed(() =>
    this.tracked().find((submission) => submission.nonce === this._selectedNonce()),
  );
  protected readonly activity = computed(() =>
    [...(this.selected()?.activity ?? [])].reverse(),
  );
  protected readonly activityLabels = {
    ...statusLabels,
    checking: labels.SUBMISSION_OPENED,
  };
  protected readonly checkLabel = computed(() => {
    const entry = this.selected();
    if (!entry) return labels.CHECKS_PENDING;
    if (
      ['review', 'approved', 'publishing', 'published', 'revoked'].includes(
        entry.phase,
      ) ||
      entry.activity.some(({ phase }) => phase === 'review')
    ) {
      return labels.CHECKS_PASSED;
    }
    return entry.phase === 'changes' ? labels.CHECKS_FAILED : labels.CHECKS_PENDING;
  });

  ngOnInit(): void {
    if (this.startSubmission()) {
      this._enteredFromDiscover = true;
      this.showSubmission();
    }
  }

  protected showSubmission(): void {
    this.releaseUrl.set('');
    this.steps.set('');
    this.hasPermission.set(false);
    this.preview.set(null);
    this._show('submit');
  }

  protected cancelSubmission(): void {
    this._previewController?.abort();
    this._previewController = undefined;
    this.busy.set(false);
    if (this._enteredFromDiscover) {
      this.discover.emit();
    } else {
      this.showList();
    }
  }

  protected showList(): void {
    this._enteredFromDiscover = false;
    this._selectedNonce.set(null);
    this._show('list');
  }

  protected showReview(nonce: string): void {
    this._selectedNonce.set(nonce);
    this.issueUrl.set('');
    this._show(this.selected()?.phase === 'awaiting-issue' ? 'track' : 'review');
  }

  protected showPublication(): void {
    if (this.selected()?.phase === 'approved') this._show('publish');
  }

  protected editReleaseUrl(url: string): void {
    this.releaseUrl.set(url);
    this.preview.set(null);
    this.hasPermission.set(false);
    this.error.set(null);
  }

  protected async loadRelease(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.releaseUrl().trim()) return;
    const controller = new AbortController();
    const detach = this._destroyRef.onDestroy(() => controller.abort());
    this._previewController = controller;
    this.preview.set(null);
    this.error.set(null);
    this.busy.set(true);
    try {
      const candidate = await this._service.preview(this.releaseUrl(), controller.signal);
      if (!controller.signal.aborted) this.preview.set(candidate);
    } catch (error) {
      if (!controller.signal.aborted) {
        this.error.set(this._errorLabel(error, labels.PREVIEW_FAILED));
      }
    } finally {
      if (!this._destroyRef.destroyed) detach();
      if (this._previewController === controller) {
        this._previewController = undefined;
        this.busy.set(false);
      }
    }
  }

  protected submitForReview(event: Event): void {
    event.preventDefault();
    const candidate = this.preview();
    const steps = this.steps().trim();
    if (this.busy() || !candidate || !steps || !this.hasPermission()) return;
    this.error.set(null);
    try {
      const entry = this._service.submit(candidate, steps);
      this._enteredFromDiscover = false;
      this.showReview(entry.nonce);
    } catch (error) {
      this.error.set(this._errorLabel(error, labels.STORAGE_ERROR));
    }
  }

  protected reopenDraft(): void {
    const entry = this.selected();
    if (this.busy() || entry?.phase !== 'awaiting-issue') return;
    this.error.set(null);
    try {
      this._service.reopenSubmission(entry.nonce);
    } catch (error) {
      this.error.set(this._errorLabel(error, labels.TRACK_FAILED));
    }
  }

  protected findReview(): Promise<void> {
    return this._refresh();
  }

  protected trackReview(event: Event): Promise<void> | undefined {
    event.preventDefault();
    const url = this.issueUrl().trim();
    return url ? this._refresh(url) : undefined;
  }

  protected refreshReview(): Promise<void> {
    return this._refresh();
  }

  protected async publishRelease(): Promise<void> {
    const entry = this.selected();
    if (this.busy() || entry?.phase !== 'approved') return;
    this.error.set(null);
    this.busy.set(true);
    try {
      const updated = await this._service.requestPublish(entry.nonce);
      if (this._selectedNonce() === entry.nonce && updated.phase !== 'approved') {
        this.showReview(entry.nonce);
      }
    } catch (error) {
      if (this._selectedNonce() === entry.nonce && this.page() === 'publish') {
        if (this.selected()?.phase !== 'approved') {
          this.showReview(entry.nonce);
        } else {
          this.error.set(this._errorLabel(error, labels.PUBLISH_UNAVAILABLE));
        }
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async _refresh(issueUrl?: string): Promise<void> {
    const entry = this.selected();
    if (!entry || this.busy()) return;
    this.error.set(null);
    this.busy.set(true);
    try {
      const updated = await this._service.refresh(entry.nonce, issueUrl);
      if (this._selectedNonce() !== entry.nonce) return;
      if (updated.phase === 'awaiting-issue') {
        this.error.set(labels.REVIEW_NOT_FOUND);
      } else if (
        this.page() === 'track' ||
        (this.page() === 'publish' && updated.phase !== 'approved')
      ) {
        this.showReview(entry.nonce);
      }
    } catch (error) {
      if (this._selectedNonce() !== entry.nonce) return;
      this.error.set(
        entry.phase === 'awaiting-issue' &&
          !issueUrl &&
          error instanceof MarketplaceSubmissionError &&
          error.reason === 'notFound'
          ? labels.REVIEW_NOT_FOUND
          : this._errorLabel(error, labels.STATUS_UNAVAILABLE),
      );
    } finally {
      this.busy.set(false);
    }
  }

  private _errorLabel(error: unknown, fallback: string): string {
    return error instanceof MarketplaceSubmissionError
      ? errorLabels[error.reason]
      : fallback;
  }

  private _show(page: Page): void {
    this.page.set(page);
    this.error.set(null);
    afterNextRender(() => this._title()?.nativeElement.focus(), {
      injector: this._injector,
    });
  }
}
