import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ClipboardImageService } from '../../../core/clipboard-image/clipboard-image.service';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { TaskAttachmentService } from '../task-attachment/task-attachment.service';
import { DEFAULT_TASK, Task } from '../task.model';
import { TaskCommentService } from './task-comment.service';
import { TaskCommentsComponent } from './task-comments.component';

describe('TaskCommentsComponent', () => {
  let fixture: ComponentFixture<TaskCommentsComponent>;
  let comments: jasmine.SpyObj<TaskCommentService>;
  let attachments: jasmine.SpyObj<TaskAttachmentService>;
  const task = {
    ...DEFAULT_TASK,
    id: 't1',
    projectId: 'p1',
    title: 'Task',
    comment_a: { text: 'First', created: 1 },
    comment_b: { text: 'Second', created: 2 },
    comment_c: null,
  } as unknown as Task;
  const el = (): HTMLElement => fixture.nativeElement;
  const press = (target: HTMLElement, init: KeyboardEventInit): KeyboardEvent => {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(ev);
    fixture.detectChanges();
    return ev;
  };
  const enter = (text: string): void => {
    const box = el().querySelector<HTMLTextAreaElement>('.e2e-comment-input')!;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    press(box, { key: 'Enter' });
  };

  beforeEach(() => {
    comments = jasmine.createSpyObj('TaskCommentService', ['add', 'edit', 'remove']);
    attachments = jasmine.createSpyObj('TaskAttachmentService', ['addAttachment']);
    TestBed.configureTestingModule({
      imports: [TaskCommentsComponent, TranslateModule.forRoot()],
      providers: [
        { provide: TaskCommentService, useValue: comments },
        { provide: TaskAttachmentService, useValue: attachments },
        { provide: ClipboardImageService, useValue: {} },
        {
          provide: DateTimeFormatService,
          useValue: { currentLocale: () => 'en-GB', formatTime: () => '' },
        },
      ],
    });
    fixture = TestBed.createComponent(TaskCommentsComponent);
    fixture.componentRef.setInput('task', task);
    fixture.detectChanges();
  });

  it('is folded to the latest comment', () => {
    expect(el().querySelector('.latest')!.textContent).toBe('Second');
    expect(el().querySelectorAll('.comment').length).toBe(0);
    el().querySelector<HTMLElement>('.comments-toggle')!.click();
    fixture.detectChanges();
    expect(el().querySelectorAll('.comment').length).toBe(2);
  });

  it('adds text as a comment', () => {
    enter('  Hello ');
    expect(comments.add).toHaveBeenCalledOnceWith('t1', 'Hello');
    enter('   ');
    expect(comments.add).toHaveBeenCalledTimes(1);
  });

  it('adds a link or an image address as an attachment', () => {
    enter('https://www.example.com/a/');
    expect(attachments.addAttachment).toHaveBeenCalledWith(
      't1',
      jasmine.objectContaining({
        type: 'LINK',
        path: 'https://www.example.com/a/',
        title: 'example.com/a',
      }),
    );
    enter('https://example.com/a.png');
    expect(attachments.addAttachment).toHaveBeenCalledWith(
      't1',
      jasmine.objectContaining({ type: 'IMG' }),
    );
    enter('see https://example.com');
    expect(comments.add).toHaveBeenCalledOnceWith('t1', 'see https://example.com');
  });

  it('keeps typing from the shortcuts of the row, and Shift+Enter for a new line', () => {
    const onKey = jasmine.createSpy('keydown');
    el().addEventListener('keydown', onKey);
    const box = el().querySelector<HTMLTextAreaElement>('.e2e-comment-input')!;
    press(box, { key: 'd' });
    expect(press(box, { key: 'Enter', shiftKey: true }).defaultPrevented).toBe(false);
    expect(onKey).not.toHaveBeenCalled();
    expect(comments.add).not.toHaveBeenCalled();
  });

  it('saves an edit once on Enter and drops it on Escape', () => {
    const cmp = fixture.componentInstance;
    cmp.isExpanded.set(true);
    cmp.editedKey.set('comment_a');
    fixture.detectChanges();
    const edit = (): HTMLTextAreaElement => el().querySelector('.comment textarea')!;
    edit().value = 'Dropped';
    press(edit(), { key: 'Escape' });
    expect(comments.edit).not.toHaveBeenCalled();

    cmp.editedKey.set('comment_a');
    fixture.detectChanges();
    edit().value = 'Changed';
    press(edit(), { key: 'Enter' });
    expect(comments.edit).toHaveBeenCalledOnceWith(
      't1',
      jasmine.objectContaining({ key: 'comment_a' }),
      'Changed',
    );
  });

  it('only shows the comments of an archived task', () => {
    fixture.componentRef.setInput('isReadOnly', true);
    fixture.componentInstance.isExpanded.set(true);
    fixture.detectChanges();
    expect(el().querySelectorAll('.comment').length).toBe(2);
    expect(el().querySelector('.comment-controls')).toBeNull();
    expect(el().querySelector('.composer')).toBeNull();
  });
});
