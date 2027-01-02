import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { InlineMarkdownComponent } from '../../../ui/inline-markdown/inline-markdown.component';
import { RepeatSeriesNotesOfferService } from '../../task-repeat-cfg/task-repeat-cfg.service';
import { DialogEditTaskAttachmentComponent } from '../task-attachment/dialog-edit-attachment/dialog-edit-task-attachment.component';
import { TaskAttachmentListComponent } from '../task-attachment/task-attachment-list/task-attachment-list.component';
import { TaskAttachmentService } from '../task-attachment/task-attachment.service';
import { TaskCommentsComponent } from '../task-comments/task-comments.component';
import { Task } from '../task.model';
import { TaskService } from '../task.service';
import { TaskUndoService } from '../task-undo.service';
import { TaskUnfoldService } from './task-unfold.service';

const FOLDED_NOTE_LINES = 4;
const FOLDED_NOTE_CHARS = 400;

/**
 * What an unfolded task row shows below its title: the description, the files
 * and links, and the comments. Created only while the row is unfolded.
 */
@Component({
  selector: 'task-context',
  templateUrl: './task-context.component.html',
  styleUrl: './task-context.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    InlineMarkdownComponent,
    MatIcon,
    MatIconButton,
    MatTooltip,
    TaskAttachmentListComponent,
    TaskCommentsComponent,
    TranslatePipe,
  ],
})
export class TaskContextComponent {
  private readonly _taskService = inject(TaskService);
  private readonly _taskUndoService = inject(TaskUndoService);
  private readonly _repeatSeriesNotes = inject(RepeatSeriesNotesOfferService);
  private readonly _attachmentService = inject(TaskAttachmentService);
  private readonly _unfoldService = inject(TaskUnfoldService);
  private readonly _matDialog = inject(MatDialog);

  readonly T = T;
  readonly task = input.required<Task>();

  readonly isNoteExpanded = signal(false);
  readonly isNoteFocused = signal(false);
  readonly isNoteFocusRequested = computed(
    () => this._unfoldService.noteFocusId() === this.task().id,
  );
  readonly isLongNote = computed(() => {
    const notes = this.task().notes ?? '';
    return (
      notes.length > FOLDED_NOTE_CHARS || notes.split('\n').length > FOLDED_NOTE_LINES
    );
  });
  readonly isNoteFolded = computed(
    () => this.isLongNote() && !this.isNoteExpanded() && !this.isNoteFocused(),
  );

  changeNotes(notes: string): void {
    const task = this.task();
    if ((task.notes ?? '') === notes) return;
    this._repeatSeriesNotes.offerNotesChange(task, notes);
    if (!this._taskUndoService.updateNotes(task.id, task.notes ?? '', notes)) {
      this._taskService.update(task.id, { notes });
    }
  }

  onNoteFocused(): void {
    this.isNoteFocused.set(true);
    // Stays open after the edit, so the text does not jump away on blur.
    this.isNoteExpanded.set(true);
  }

  onNoteBlurred(): void {
    this.isNoteFocused.set(false);
    if (this.isNoteFocusRequested()) this._unfoldService.noteFocusId.set(null);
  }

  addAttachment(): void {
    const taskId = this.task().id;
    this._matDialog
      .open(DialogEditTaskAttachmentComponent, { data: { taskId } })
      .afterClosed()
      .subscribe((result) => {
        if (result) this._attachmentService.addAttachment(taskId, { ...result });
      });
  }
}
