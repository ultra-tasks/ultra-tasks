import { inject, Injectable } from '@angular/core';
import { T } from '../../../t.const';
import { SnackService } from '../../../core/snack/snack.service';
import { Task } from '../task.model';
import { TaskService } from '../task.service';
import {
  TaskComment,
  TaskCommentEntry,
  TaskCommentFields,
  TaskCommentKey,
} from './task-comment.model';
import { createTaskCommentKey } from './task-comment.util';

@Injectable({ providedIn: 'root' })
export class TaskCommentService {
  private readonly _taskService = inject(TaskService);
  private readonly _snackService = inject(SnackService);

  add(taskId: string, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this._write(taskId, createTaskCommentKey(), { text: trimmed, created: Date.now() });
  }

  edit(taskId: string, { key, text, created }: TaskCommentEntry, newText: string): void {
    const trimmed = newText.trim();
    if (!trimmed || trimmed === text) return;
    this._write(taskId, key, { text: trimmed, created, edited: Date.now() });
  }

  remove(taskId: string, { key, ...comment }: TaskCommentEntry): void {
    this._write(taskId, key, null);
    this._snackService.open({
      msg: T.F.TASK.CONTEXT.COMMENT_DELETED,
      actionStr: T.G.UNDO,
      actionFn: () => this._write(taskId, key, comment),
    });
  }

  private _write(taskId: string, key: TaskCommentKey, value: TaskComment | null): void {
    const changes: TaskCommentFields = { [key]: value };
    this._taskService.update(taskId, changes as Partial<Task>);
  }
}
