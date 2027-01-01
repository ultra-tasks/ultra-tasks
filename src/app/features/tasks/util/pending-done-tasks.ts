const DONE_ANIMATION_DURATION = 200;

/** Tasks ticked, but not yet dispatched while their checkmark animates. */
export class PendingDoneTasks {
  private _ids = new Set<string>();

  /** Returns false if the task wasn't pending. */
  cancel(taskId: string): boolean {
    return this._ids.delete(taskId);
  }

  add(taskId: string, onDone: () => void): void {
    this._ids.add(taskId);
    window.setTimeout(() => {
      if (this._ids.delete(taskId)) onDone();
    }, DONE_ANIMATION_DURATION);
  }
}
