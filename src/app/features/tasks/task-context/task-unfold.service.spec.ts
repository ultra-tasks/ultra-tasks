import { TestBed } from '@angular/core/testing';
import { TaskUnfoldService } from './task-unfold.service';

describe('TaskUnfoldService', () => {
  let service: TaskUnfoldService;

  beforeEach(() => {
    service = TestBed.inject(TaskUnfoldService);
  });

  it('unfolds and folds each task on its own', () => {
    service.toggle('a');
    service.toggle('b');
    service.toggle('a');
    expect([...service.ids()]).toEqual(['b']);
  });

  it('opens the description of a task that is already unfolded', () => {
    service.toggle('a');
    service.openNote('a');
    expect(service.ids().has('a')).toBe(true);
    expect(service.noteFocusId()).toBe('a');
  });
});
