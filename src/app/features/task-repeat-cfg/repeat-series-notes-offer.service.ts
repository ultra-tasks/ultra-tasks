import { inject, Injectable, Injector } from '@angular/core';
import { Store } from '@ngrx/store';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { removeCheckedChecklistItems } from '../markdown-checklist/checklist-operations';
import { Task } from '../tasks/task.model';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { updateTaskRepeatCfg } from './store/task-repeat-cfg.actions';
import { selectTaskRepeatCfgFeatureState } from './store/task-repeat-cfg.selectors';
import { toSeriesNotes } from './series-notes.util';

/** Explicit user edits only; checklist progress and replay must never update a series. */
@Injectable({ providedIn: 'root' })
export class RepeatSeriesNotesOfferService {
  private readonly _injector = inject(Injector);

  offerNotesChange(task: Task, newNotes: string): void {
    if (!task.repeatCfgId || task.parentId || task.isDone) return;
    const store = this._injector.get(Store);
    const getCfg = (): ReturnType<
      typeof selectTaskRepeatCfgFeatureState
    >['entities'][string] =>
      store.selectSignal(selectTaskRepeatCfgFeatureState)().entities[task.repeatCfgId!];
    const cfg = getCfg();
    if (!cfg) return;
    const original = toSeriesNotes(cfg.notes);
    const next = toSeriesNotes(newNotes);
    if (
      toSeriesNotes(task.notes) !== original ||
      next === original ||
      next === toSeriesNotes(removeCheckedChecklistItems(task.notes ?? ''))
    )
      return;

    const cfgId = cfg.id;
    this._injector.get(SnackService).open({
      msg: T.F.TASK_REPEAT.SNACK_NOTES_THIS_OCCURRENCE,
      actionStr: T.F.TASK_REPEAT.USE_NOTES_FROM_NOW_ON,
      config: { duration: 10000 },
      actionFn: () => {
        const currentCfg = getCfg();
        const currentTask = store.selectSignal(selectTaskEntities)()[task.id];
        // Don't write through a stale offer after sync, detachment, or deletion.
        if (
          !currentCfg ||
          currentCfg.id !== cfgId ||
          toSeriesNotes(currentCfg.notes) !== original ||
          !currentTask ||
          currentTask.repeatCfgId !== cfgId
        )
          return;
        const notes = toSeriesNotes(currentTask.notes);
        if (notes === original) return;
        store.dispatch(
          updateTaskRepeatCfg({ taskRepeatCfg: { id: cfgId, changes: { notes } } }),
        );
      },
    });
  }
}
