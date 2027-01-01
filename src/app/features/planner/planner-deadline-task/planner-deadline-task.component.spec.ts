import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PlannerDeadlineTaskComponent } from './planner-deadline-task.component';
import { TaskService } from '../../tasks/task.service';
import { DEFAULT_TASK, TaskCopy } from '../../tasks/task.model';

describe('PlannerDeadlineTaskComponent', () => {
  let fixture: ComponentFixture<PlannerDeadlineTaskComponent>;
  let taskServiceMock: jasmine.SpyObj<TaskService>;

  const card = (): HTMLElement =>
    (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLElement;

  beforeEach(() => {
    taskServiceMock = jasmine.createSpyObj('TaskService', ['setSelectedId']);

    TestBed.configureTestingModule({
      imports: [PlannerDeadlineTaskComponent],
      providers: [{ provide: TaskService, useValue: taskServiceMock }],
    });

    fixture = TestBed.createComponent(PlannerDeadlineTaskComponent);
    fixture.componentRef.setInput('task', {
      ...DEFAULT_TASK,
      id: 'deadline-task-1',
      title: 'Hand in report',
      deadlineDay: '2026-11-20',
    } as TaskCopy);
    fixture.detectChanges();
  });

  it('opens the task on click', () => {
    card().click();

    expect(taskServiceMock.setSelectedId).toHaveBeenCalledOnceWith('deadline-task-1');
  });

  it('is a real button, so the keyboard reaches and opens it', () => {
    expect(card().tagName).toBe('BUTTON');
  });
});
