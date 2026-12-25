import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { SnackService } from '../../core/snack/snack.service';
import { SnackParams } from '../../core/snack/snack.model';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { DEFAULT_TASK_REPEAT_CFG, TaskRepeatCfg } from './task-repeat-cfg.model';
import { selectTaskRepeatCfgFeatureState } from './store/task-repeat-cfg.selectors';
import { updateTaskRepeatCfg } from './store/task-repeat-cfg.actions';
import { RepeatSeriesNotesOfferService } from './repeat-series-notes-offer.service';

describe('RepeatSeriesNotesOfferService', () => {
  const cfg: TaskRepeatCfg = {
    ...DEFAULT_TASK_REPEAT_CFG,
    id: 'cfg',
    notes: '- [ ] Milk',
  };
  const task: Task = {
    ...DEFAULT_TASK,
    projectId: '',
    id: 't1',
    repeatCfgId: cfg.id,
    notes: cfg.notes,
  };
  let service: RepeatSeriesNotesOfferService;
  let store: MockStore;
  let snack: jasmine.SpyObj<SnackService>;
  let dispatch: jasmine.Spy;
  const setTask = (nextTask: Task): void => {
    store.overrideSelector(selectTaskEntities, { t1: nextTask });
    store.refreshState();
  };
  const setSeries = (nextCfg: TaskRepeatCfg): void => {
    store.overrideSelector(selectTaskRepeatCfgFeatureState, {
      ids: ['cfg'],
      entities: { cfg: nextCfg },
    });
    store.refreshState();
  };
  const click = (): void => {
    (snack.open.calls.mostRecent().args[0] as SnackParams).actionFn?.();
  };

  beforeEach(() => {
    snack = jasmine.createSpyObj('SnackService', ['open']);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [
            {
              selector: selectTaskRepeatCfgFeatureState,
              value: { ids: ['cfg'], entities: { cfg } },
            },
            { selector: selectTaskEntities, value: { t1: task } },
          ],
        }),
        { provide: SnackService, useValue: snack },
      ],
    });
    service = TestBed.inject(RepeatSeriesNotesOfferService);
    store = TestBed.inject(MockStore);
    dispatch = spyOn(store, 'dispatch');
  });

  it('offers a first edit and uses current notes with all checklist ticks cleared only on click', () => {
    service.offerNotesChange(task, '- [ ] Milk\n- [ ] Tea');
    expect(snack.open).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    setTask({ ...task, notes: '- [x] Milk\n- [ ] Tea\n- [ ] Bread' });
    click();
    expect(dispatch).toHaveBeenCalledOnceWith(
      updateTaskRepeatCfg({
        taskRepeatCfg: {
          id: 'cfg',
          changes: { notes: '- [ ] Milk\n- [ ] Tea\n- [ ] Bread' },
        },
      }),
    );
  });

  it('never offers tick progress, clearing checked items or an occurrence-specific edit', () => {
    service.offerNotesChange(task, '- [x] Milk');
    service.offerNotesChange({ ...task, notes: '- [x] Milk' }, '');
    service.offerNotesChange({ ...task, notes: 'Daily minutes' }, 'Different minutes');
    service.offerNotesChange({ ...task, repeatCfgId: undefined }, 'Nonrecurring notes');
    expect(snack.open).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not overwrite a template updated by another device before click', () => {
    service.offerNotesChange(task, 'Local change');
    setSeries({ ...cfg, notes: 'Remote change' });
    setTask({ ...task, notes: 'Local change' });
    click();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not promote notes after the occurrence is detached or reverted', () => {
    service.offerNotesChange(task, 'Local change');
    setTask({ ...task, repeatCfgId: undefined, notes: 'Local change' });
    click();
    setTask(task);
    click();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
