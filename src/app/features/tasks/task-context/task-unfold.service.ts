import { Injectable, signal } from '@angular/core';

/** Which task rows are unfolded. Kept for this session on this device only. */
@Injectable({ providedIn: 'root' })
export class TaskUnfoldService {
  private readonly _ids = signal<ReadonlySet<string>>(new Set());
  readonly ids = this._ids.asReadonly();
  /** The task whose description is to take the focus once its row is unfolded. */
  readonly noteFocusId = signal<string | null>(null);

  openNote(taskId: string): void {
    this.set(taskId, true);
    this.noteFocusId.set(taskId);
  }

  set(taskId: string, isUnfolded: boolean): void {
    if (this._ids().has(taskId) === isUnfolded) return;
    const ids = new Set(this._ids());
    if (isUnfolded) ids.add(taskId);
    else ids.delete(taskId);
    this._ids.set(ids);
  }

  toggle(taskId: string): void {
    this.set(taskId, !this._ids().has(taskId));
  }
}
