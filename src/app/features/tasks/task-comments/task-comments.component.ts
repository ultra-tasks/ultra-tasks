import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { ClipboardImageService } from '../../../core/clipboard-image/clipboard-image.service';
import { DropPasteIcons } from '../../../core/drop-paste-input/drop-paste.model';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import { RenderLinksPipe } from '../../../ui/pipes/render-links.pipe';
import { clipboardHasText } from '../../../util/clipboard-has-text';
import { isImageUrlSimple } from '../../../util/is-image-url';
import { isImeKeyEvent } from '../../../util/is-ime-key-event';
import { TaskAttachmentService } from '../task-attachment/task-attachment.service';
import { Task } from '../task.model';
import { TaskCommentEntry, TaskCommentKey } from './task-comment.model';
import { TaskCommentService } from './task-comment.service';
import { getTaskComments } from './task-comment.util';

const SINGLE_URL = /^https?:\/\/\S+$/i;

/**
 * The comments of a task, folded to the latest one, and the one box that takes
 * everything: text becomes a comment, a link or a pasted image an attachment.
 */
@Component({
  selector: 'task-comments',
  templateUrl: './task-comments.component.html',
  styleUrl: './task-comments.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatIcon,
    MatIconButton,
    MatTooltip,
    TranslatePipe,
    LocaleDatePipe,
    RenderLinksPipe,
  ],
})
export class TaskCommentsComponent {
  private readonly _commentService = inject(TaskCommentService);
  private readonly _attachmentService = inject(TaskAttachmentService);
  private readonly _clipboardImageService = inject(ClipboardImageService);
  private readonly _translateService = inject(TranslateService);

  readonly T = T;
  readonly task = input.required<Task>();
  /** For an archived task, which cannot be changed. */
  readonly isReadOnly = input(false);

  readonly comments = computed(() => getTaskComments(this.task()));
  readonly latest = computed(() => this.comments().at(-1));
  readonly isExpanded = signal(false);
  readonly editedKey = signal<TaskCommentKey | null>(null);
  readonly draft = signal('');
  private readonly _editEl = viewChild<ElementRef<HTMLTextAreaElement>>('editEl');

  constructor() {
    effect(() => {
      const el = this._editEl()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  submit(): void {
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    const taskId = this.task().id;
    if (SINGLE_URL.test(text)) {
      const type = isImageUrlSimple(text) ? 'IMG' : 'LINK';
      this._attachmentService.addAttachment(taskId, {
        id: null,
        type,
        path: text,
        title: text.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''),
        icon: DropPasteIcons[type],
      });
      return;
    }
    this._commentService.add(taskId, text);
  }

  onDraftKeydown(ev: KeyboardEvent): void {
    // The row's own shortcuts must not see what is typed here.
    ev.stopPropagation();
    if (isImeKeyEvent(ev)) return;
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      this.submit();
    } else if (ev.key === 'Escape') {
      (ev.target as HTMLElement).blur();
    }
  }

  async onPaste(ev: ClipboardEvent): Promise<void> {
    if (!ev.clipboardData || clipboardHasText(ev.clipboardData)) return;
    const progress = this._clipboardImageService.handlePasteWithProgress(ev);
    if (!progress) return;
    ev.preventDefault();
    // Read before the await: the panel may show another task by then.
    const taskId = this.task().id;
    const { success, imageUrl } = await progress.resultPromise;
    if (!success || !imageUrl) return;
    this._attachmentService.addAttachment(taskId, {
      id: null,
      type: 'IMG',
      path: imageUrl,
      title: this._translateService.instant(T.F.TASK.ADDITIONAL_INFO.PASTED_IMAGE_TITLE),
    });
  }

  onEditKeydown(ev: KeyboardEvent, comment: TaskCommentEntry): void {
    ev.stopPropagation();
    if (isImeKeyEvent(ev)) return;
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      this.saveEdit(comment, (ev.target as HTMLTextAreaElement).value);
    } else if (ev.key === 'Escape') {
      this.editedKey.set(null);
    }
  }

  saveEdit(comment: TaskCommentEntry, text: string): void {
    // Blur follows Enter and Escape, when the edit is already settled.
    if (this.editedKey() !== comment.key) return;
    this.editedKey.set(null);
    this._commentService.edit(this.task().id, comment, text);
  }

  remove(comment: TaskCommentEntry): void {
    this._commentService.remove(this.task().id, comment);
  }
}
