import { TestBed } from '@angular/core/testing';
import { SnackService } from '../../../core/snack/snack.service';
import { TaskService } from '../task.service';
import { TaskCommentEntry } from './task-comment.model';
import { TaskCommentService } from './task-comment.service';

describe('TaskCommentService', () => {
  let service: TaskCommentService;
  let update: jasmine.Spy;
  let open: jasmine.Spy;
  const entry: TaskCommentEntry = { key: 'comment_a', text: 'old', created: 5 };

  beforeEach(() => {
    update = jasmine.createSpy('update');
    open = jasmine.createSpy('open');
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskService, useValue: { update } },
        { provide: SnackService, useValue: { open } },
      ],
    });
    service = TestBed.inject(TaskCommentService);
  });

  it('should write a new comment as a field of its own', () => {
    service.add('t', '  hello ');
    const [id, changes] = update.calls.mostRecent().args;
    expect(id).toBe('t');
    const keys = Object.keys(changes);
    expect(keys.length).toBe(1);
    expect(keys[0]).toMatch(/^comment_.+/);
    expect(changes[keys[0]]).toEqual({ text: 'hello', created: jasmine.any(Number) });
  });

  it('should not write empty or unchanged text', () => {
    service.add('t', '  ');
    service.edit('t', entry, ' old ');
    service.edit('t', entry, '');
    expect(update).not.toHaveBeenCalled();
  });

  it('should keep the original date when editing', () => {
    service.edit('t', entry, 'new');
    expect(update).toHaveBeenCalledOnceWith('t', {
      comment_a: { text: 'new', created: 5, edited: jasmine.any(Number) },
    });
  });

  it('should restore a removed comment on undo', () => {
    service.remove('t', entry);
    expect(update).toHaveBeenCalledOnceWith('t', { comment_a: null });
    open.calls.mostRecent().args[0].actionFn();
    expect(update.calls.mostRecent().args).toEqual([
      't',
      { comment_a: { text: 'old', created: 5 } },
    ]);
  });
});
