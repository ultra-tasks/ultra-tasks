import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { LayoutService } from './layout.service';
import { hideAddTaskBar, showAddTaskBar } from './store/layout.actions';
import { BehaviorSubject, of } from 'rxjs';
import { BreakpointObserver, BreakpointState } from '@angular/cdk/layout';
import { NavigationEnd, Router } from '@angular/router';
import { WorkContextService } from '../../features/work-context/work-context.service';

describe('LayoutService', () => {
  let service: LayoutService;
  let mockStore: jasmine.SpyObj<Store>;

  const mockRenderedTaskElement = (
    el: HTMLElement,
    top: number = 0,
    height: number = 40,
  ): void => {
    Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
    spyOn(el, 'getBoundingClientRect').and.returnValue({
      top,
      height,
    } as DOMRect);
    spyOn(el, 'getClientRects').and.returnValue([
      {
        height,
      },
    ] as unknown as DOMRectList);
  };

  beforeEach(() => {
    const storeSpy = jasmine.createSpyObj('Store', ['dispatch', 'pipe', 'select']);
    const breakpointObserverSpy = jasmine.createSpyObj('BreakpointObserver', ['observe']);
    const routerSpy = jasmine.createSpyObj('Router', [], {
      events: of(new NavigationEnd(0, '/', '/')),
      url: '/',
    });
    const workContextServiceSpy = jasmine.createSpyObj('WorkContextService', [], {
      onWorkContextChange$: of(null),
      activeWorkContext$: of(null),
    });

    // Setup default return values
    storeSpy.pipe.and.returnValue(of(false));
    storeSpy.select.and.returnValue(of({}));
    breakpointObserverSpy.observe.and.returnValue(
      of({ matches: false, breakpoints: {} }),
    );

    TestBed.configureTestingModule({
      providers: [
        LayoutService,
        { provide: Store, useValue: storeSpy },
        { provide: BreakpointObserver, useValue: breakpointObserverSpy },
        { provide: Router, useValue: routerSpy },
        { provide: WorkContextService, useValue: workContextServiceSpy },
      ],
    });

    service = TestBed.inject(LayoutService);
    mockStore = TestBed.inject(Store) as jasmine.SpyObj<Store>;
  });

  it('uses the same exclusive max-width boundaries as the shared SCSS breakpoints', () => {
    const breakpointObserver = TestBed.inject(
      BreakpointObserver,
    ) as jasmine.SpyObj<BreakpointObserver>;

    // mq(xs, max): the phone shell
    expect(breakpointObserver.observe).toHaveBeenCalledWith('(max-width: 599px)');
    // mq(sm, max): the compact shell (rail nav, bottom-sheet panels)
    expect(breakpointObserver.observe).toHaveBeenCalledWith('(max-width: 959px)');
  });

  describe('breakpoint signals', () => {
    let queries: Map<string, BehaviorSubject<BreakpointState>>;

    const matches = (isMatching: boolean): BreakpointState => ({
      matches: isMatching,
      breakpoints: {},
    });

    beforeEach(() => {
      queries = new Map();
      const observer = TestBed.inject(
        BreakpointObserver,
      ) as jasmine.SpyObj<BreakpointObserver>;
      observer.observe.and.callFake((query) => {
        const key = typeof query === 'string' ? query : query.join(',');
        if (!queries.has(key)) {
          queries.set(key, new BehaviorSubject(matches(false)));
        }
        return queries.get(key)!;
      });
      // The signals subscribe when the service is created, so build a fresh one.
      TestBed.runInInjectionContext(() => {
        service = new LayoutService();
      });
    });

    it('keeps the phone shell and the compact shell on their own queries', () => {
      expect(service.isXs()).toBe(false);
      expect(service.isCompactShell()).toBe(false);

      // 600 to 959px: the desktop shell in its compact step (landscape phone, small
      // tablet, unfolded foldable). Not the phone shell: it keeps its bottom nav,
      // drawer and full-screen pages to below 600px.
      queries.get('(max-width: 959px)')!.next(matches(true));
      expect(service.isCompactShell()).toBe(true);
      expect(service.isXs()).toBe(false);
      expect(service.isShowMobileBottomNav()).toBe(false);

      queries.get('(max-width: 599px)')!.next(matches(true));
      expect(service.isXs()).toBe(true);
      expect(service.isShowMobileBottomNav()).toBe(true);
    });

    it('is no longer compact at 960px and up', () => {
      queries.get('(max-width: 959px)')!.next(matches(true));
      expect(service.isCompactShell()).toBe(true);

      queries.get('(max-width: 959px)')!.next(matches(false));
      expect(service.isCompactShell()).toBe(false);
    });
  });

  describe('scrollPageToTop', () => {
    let wrapper: HTMLElement;
    let page: HTMLElement;

    // A box that reports a scrollTop, with the scrollTo that answers it recorded.
    const scrollable = (
      parent: Element,
      scrollTop: number,
    ): { el: HTMLElement; scrollTo: jasmine.Spy } => {
      const el = parent.appendChild(document.createElement('div'));
      Object.defineProperty(el, 'scrollTop', { value: scrollTop, configurable: true });
      return { el, scrollTo: spyOn(el, 'scrollTo') };
    };

    beforeEach(() => {
      // The shape of app.component.html: the routed page follows the outlet.
      wrapper = document.createElement('div');
      wrapper.classList.add('route-wrapper');
      wrapper.appendChild(document.createElement('router-outlet'));
      page = wrapper.appendChild(document.createElement('tag-task-page'));
      document.body.appendChild(wrapper);
    });

    afterEach(() => wrapper.remove());

    it('scrolls the scrolled box inside the routed page back to its top', () => {
      const pageScrollTo: jasmine.Spy = spyOn(page, 'scrollTo');
      const { el: inner } = scrollable(page, 0);
      const list = scrollable(inner, 340);

      service.scrollPageToTop();

      expect(list.scrollTo).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ top: 0 }),
      );
      expect(pageScrollTo).not.toHaveBeenCalled();
    });

    it('scrolls the routed page itself when that is the scroller', () => {
      Object.defineProperty(page, 'scrollTop', { value: 80, configurable: true });
      const pageScrollTo: jasmine.Spy = spyOn(page, 'scrollTo');

      service.scrollPageToTop();

      expect(pageScrollTo).toHaveBeenCalledOnceWith(jasmine.objectContaining({ top: 0 }));
    });

    it('leaves a box that is already at the top alone', () => {
      const list = scrollable(page, 0);

      service.scrollPageToTop();

      expect(list.scrollTo).not.toHaveBeenCalled();
    });

    it('looks five levels into the page, no deeper', () => {
      let parent: Element = page;
      for (let level = 1; level <= 4; level++) {
        parent = parent.appendChild(document.createElement('div'));
      }
      const fifth = scrollable(parent, 10);
      const sixth = scrollable(fifth.el, 10);

      service.scrollPageToTop();

      expect(fifth.scrollTo).toHaveBeenCalled();
      expect(sixth.scrollTo).not.toHaveBeenCalled();
    });

    it('does nothing when no page is routed', () => {
      page.remove();

      expect(() => service.scrollPageToTop()).not.toThrow();
    });
  });

  describe('Focus restoration', () => {
    let mockTaskElement: HTMLElement;

    beforeEach(() => {
      // Create a mock task element
      mockTaskElement = document.createElement('div');
      mockTaskElement.id = 't-task123';
      mockTaskElement.tabIndex = 0;
      document.body.appendChild(mockTaskElement);
    });

    afterEach(() => {
      // These tests shadow the native document.activeElement getter with an own
      // data property via Object.defineProperty. Delete it so the prototype
      // accessor shows through again; otherwise a stale activeElement leaks into
      // later specs (e.g. TaskService.focusTaskById reads the clobbered value).
      Reflect.deleteProperty(document, 'activeElement');
      if (mockTaskElement && mockTaskElement.parentNode) {
        mockTaskElement.parentNode.removeChild(mockTaskElement);
      }
      // Restore the native activeElement getter — the tests below shadow it with
      // a static own property via Object.defineProperty, which otherwise leaks
      // into later specs and freezes document.activeElement (e.g. breaking
      // task.service focusTaskById, which reads the real activeElement).
      delete (document as unknown as { activeElement?: unknown }).activeElement;
    });

    it('should store focused task element when showing add task bar', () => {
      // Focus the task element
      spyOnProperty(document, 'activeElement').and.returnValue(mockTaskElement);

      // Show add task bar
      service.showAddTaskBar();

      // Verify the dispatch was called
      expect(mockStore.dispatch).toHaveBeenCalledWith(showAddTaskBar());
    });

    it('should focus newly created task with preventScroll when task id provided', (done) => {
      const newTaskId = 'task-new';
      const newTaskElement = document.createElement('div');
      newTaskElement.id = `t-${newTaskId}`;
      newTaskElement.tabIndex = 0;
      mockRenderedTaskElement(newTaskElement);
      document.body.appendChild(newTaskElement);

      spyOn(newTaskElement, 'focus');

      service.hideAddTaskBar(newTaskId);

      expect(mockStore.dispatch).toHaveBeenCalledWith(hideAddTaskBar());

      setTimeout(() => {
        expect(newTaskElement.focus).toHaveBeenCalledWith({ preventScroll: true });
        document.body.removeChild(newTaskElement);
        done();
      }, 100);
    });

    it('should focus pending task id with preventScroll when hide is called without parameter', (done) => {
      const pendingTaskId = 'pending-task';
      const pendingTaskElement = document.createElement('div');
      pendingTaskElement.id = `t-${pendingTaskId}`;
      pendingTaskElement.tabIndex = 0;
      mockRenderedTaskElement(pendingTaskElement);
      document.body.appendChild(pendingTaskElement);

      spyOn(pendingTaskElement, 'focus');

      service.setPendingFocusTaskId(pendingTaskId);
      service.hideAddTaskBar();

      expect(mockStore.dispatch).toHaveBeenCalledWith(hideAddTaskBar());

      setTimeout(() => {
        expect(pendingTaskElement.focus).toHaveBeenCalledWith({ preventScroll: true });
        document.body.removeChild(pendingTaskElement);
        done();
      }, 100);
    });

    it('leaves the focus alone when hide is called with null', fakeAsync(() => {
      const newTaskElement = document.createElement('div');
      newTaskElement.id = 't-new-task';
      newTaskElement.tabIndex = 0;
      mockRenderedTaskElement(newTaskElement);
      document.body.appendChild(newTaskElement);
      spyOn(newTaskElement, 'focus');
      spyOn(mockTaskElement, 'focus');

      try {
        service.setPendingFocusTaskId('new-task');
        service.hideAddTaskBar(null);
        tick(100);

        expect(mockStore.dispatch).toHaveBeenCalledWith(hideAddTaskBar());
        expect(newTaskElement.focus).not.toHaveBeenCalled();
        expect(mockTaskElement.focus).not.toHaveBeenCalled();
      } finally {
        newTaskElement.remove();
      }
    }));

    it('should restore focus to task with preventScroll when hiding add task bar without new task id', (done) => {
      // Spy on focus method
      spyOn(mockTaskElement, 'focus');

      // Set as active element
      spyOnProperty(document, 'activeElement').and.returnValue(mockTaskElement);

      // Show add task bar (which stores the focused element)
      service.showAddTaskBar();

      // Hide add task bar
      service.hideAddTaskBar();

      // Wait for the timeout to restore focus
      setTimeout(() => {
        expect(mockTaskElement.focus).toHaveBeenCalledWith({ preventScroll: true });
        done();
      }, 100);
    });

    it('should not store focus if active element is not a task', (done) => {
      // Spy on focus method
      spyOn(mockTaskElement, 'focus');

      // Create a non-task element
      const nonTaskElement = document.createElement('input');
      nonTaskElement.id = 'some-input';
      document.body.appendChild(nonTaskElement);
      spyOnProperty(document, 'activeElement').and.returnValue(nonTaskElement);

      // Show add task bar
      service.showAddTaskBar();

      // Hide add task bar
      service.hideAddTaskBar();

      // Wait for the timeout
      setTimeout(() => {
        expect(mockTaskElement.focus).not.toHaveBeenCalled();
        document.body.removeChild(nonTaskElement);
        done();
      }, 100);
    });

    it('should not restore focus if element is removed from DOM', (done) => {
      // Spy on focus method
      spyOn(mockTaskElement, 'focus');

      // Set as active element
      spyOnProperty(document, 'activeElement').and.returnValue(mockTaskElement);

      // Show add task bar (which stores the focused element)
      service.showAddTaskBar();

      // Remove element from DOM
      if (mockTaskElement.parentNode) {
        mockTaskElement.parentNode.removeChild(mockTaskElement);
      }

      // Hide add task bar
      service.hideAddTaskBar();

      // Wait for the timeout
      setTimeout(() => {
        expect(mockTaskElement.focus).not.toHaveBeenCalled();
        done();
      }, 100);
    });

    it('should fallback to previously focused task when new task element is missing', (done) => {
      spyOn(mockTaskElement, 'focus');

      spyOnProperty(document, 'activeElement').and.returnValue(mockTaskElement);

      service.showAddTaskBar();

      service.hideAddTaskBar('missing-task');

      setTimeout(() => {
        expect(mockTaskElement.focus).toHaveBeenCalledWith({ preventScroll: true });
        done();
      }, 100);
    });
  });

  describe('scrollToNewTask', () => {
    it('should scroll an existing task into view after a short delay', (done) => {
      const scrollContainer = document.createElement('div');
      const taskId = 'scroll-task';
      const taskElement = document.createElement('div');
      taskElement.id = `t-${taskId}`;
      Object.defineProperty(scrollContainer, 'clientHeight', { value: 400 });
      Object.defineProperty(scrollContainer, 'scrollHeight', { value: 1000 });
      Object.defineProperty(scrollContainer, 'scrollTop', { value: 50, writable: true });
      Object.defineProperty(taskElement, 'offsetTop', { value: 250 });
      Object.defineProperty(scrollContainer, 'offsetTop', { value: 0 });
      spyOn(window, 'getComputedStyle').and.callFake((target: Element) => {
        if (target === scrollContainer) {
          return { overflowY: 'auto' } as CSSStyleDeclaration;
        }
        return { overflowY: 'visible' } as CSSStyleDeclaration;
      });
      mockRenderedTaskElement(taskElement, 250);

      scrollContainer.appendChild(taskElement);
      document.body.appendChild(scrollContainer);

      service.scrollToNewTask(taskId);

      setTimeout(() => {
        expect(scrollContainer.scrollTop).toBe(70);

        document.body.removeChild(scrollContainer);
        done();
      }, 100);
    });

    it('should do nothing if the task element is missing', (done) => {
      service.scrollToNewTask('missing-task');

      setTimeout(() => {
        expect().nothing();
        done();
      }, 100);
    });
  });

  describe('focusTaskInViewIfPossible', () => {
    it('should center and focus an existing task inside a scrollable container', () => {
      const scrollContainer = document.createElement('div');
      const taskId = 'focus-task';
      const taskElement = document.createElement('div');
      taskElement.id = `t-${taskId}`;
      spyOn(taskElement, 'focus');
      Object.defineProperty(scrollContainer, 'clientHeight', { value: 300 });
      Object.defineProperty(scrollContainer, 'scrollHeight', { value: 1000 });
      Object.defineProperty(scrollContainer, 'scrollTop', { value: 0, writable: true });
      Object.defineProperty(taskElement, 'offsetTop', { value: 200 });
      Object.defineProperty(scrollContainer, 'offsetTop', { value: 0 });
      spyOn(window, 'getComputedStyle').and.callFake((target: Element) => {
        if (target === scrollContainer) {
          return { overflowY: 'auto' } as CSSStyleDeclaration;
        }
        return { overflowY: 'visible' } as CSSStyleDeclaration;
      });
      mockRenderedTaskElement(taskElement, 200);

      scrollContainer.appendChild(taskElement);
      document.body.appendChild(scrollContainer);

      const result = service.focusTaskInViewIfPossible(taskId);

      expect(result).toBe(taskElement);
      expect(scrollContainer.scrollTop).toBe(70);
      expect(taskElement.focus).toHaveBeenCalledWith({ preventScroll: true });

      document.body.removeChild(scrollContainer);
    });

    // Real layout, no mocks: a task row's offsetParent is its own `task-list`
    // (`position: relative`), not the scroll container. Sections, groups and
    // sub-task lists each add such a list, so the row's `offsetTop` alone says
    // nothing about where it sits in the scroller.
    it('should center a task nested in a positioned list far down the scroll container', () => {
      const taskId = 'nested-task';
      const scrollContainer = document.createElement('div');
      scrollContainer.style.cssText = 'height: 300px; overflow-y: auto;';
      scrollContainer.innerHTML = `
        <div style="height: 1000px"></div>
        <div style="position: relative">
          <div id="t-${taskId}" tabindex="0" style="height: 40px"></div>
        </div>
        <div style="height: 1000px"></div>`;
      document.body.appendChild(scrollContainer);

      service.focusTaskInViewIfPossible(taskId);

      // 1000 (content above) - 150 (half the container) + 20 (half the row)
      expect(scrollContainer.scrollTop).toBe(870);

      document.body.removeChild(scrollContainer);
    });

    it('should return null when the task element is missing', () => {
      expect(service.focusTaskInViewIfPossible('missing-task')).toBeNull();
    });
  });

  describe('focusTaskInViewWhenReady', () => {
    it('should retry until the task element is rendered', (done) => {
      const scrollContainer = document.createElement('div');
      const taskId = 'delayed-focus-task';
      const taskElement = document.createElement('div');
      taskElement.id = `t-${taskId}`;
      spyOn(taskElement, 'focus');
      Object.defineProperty(scrollContainer, 'clientHeight', { value: 300 });
      Object.defineProperty(scrollContainer, 'scrollHeight', { value: 1000 });
      Object.defineProperty(scrollContainer, 'scrollTop', { value: 20, writable: true });
      Object.defineProperty(taskElement, 'offsetTop', { value: 150 });
      Object.defineProperty(scrollContainer, 'offsetTop', { value: 0 });
      spyOn(window, 'getComputedStyle').and.callFake((target: Element) => {
        if (target === scrollContainer) {
          return { overflowY: 'auto' } as CSSStyleDeclaration;
        }
        return { overflowY: 'visible' } as CSSStyleDeclaration;
      });
      mockRenderedTaskElement(taskElement, 180);

      service.focusTaskInViewWhenReady(taskId);

      setTimeout(() => {
        scrollContainer.appendChild(taskElement);
        document.body.appendChild(scrollContainer);
      }, 100);

      setTimeout(() => {
        expect(scrollContainer.scrollTop).toBe(20);
        expect(taskElement.focus).toHaveBeenCalledWith({ preventScroll: true });
        // The reveal itself never highlights: `focusItem` is set by every
        // navigation caller, and only a search jump earns the attention
        // outline, so the caller opts in via `highlightTaskBriefly`. (#5476)
        expect(taskElement.classList.contains('highlight-searched-task')).toBeFalse();
        document.body.removeChild(scrollContainer);
        done();
      }, 400);
    });

    it('should drop an older pending reveal when another task is focused directly', fakeAsync(() => {
      const onSuccess = jasmine.createSpy('onSuccess');
      service.focusTaskInViewWhenReady('late', onSuccess);

      service.focusTaskInViewIfPossible('other');
      const lateRow = document.createElement('div');
      lateRow.id = 't-late';
      lateRow.style.height = '20px';
      document.body.appendChild(lateRow);
      tick(5000);
      lateRow.remove();

      expect(onSuccess).not.toHaveBeenCalled();
    }));

    describe('with a text field focused when the row appears', () => {
      let input: HTMLInputElement;
      let lateRow: HTMLElement;

      beforeEach(() => {
        input = document.createElement('input');
        lateRow = document.createElement('div');
        lateRow.id = 't-late';
        lateRow.tabIndex = 0;
        lateRow.style.height = '20px';
        document.body.appendChild(input);
      });

      afterEach(() => {
        input.remove();
        lateRow.remove();
      });

      it('should leave the focus in a field opened since the jump', fakeAsync(() => {
        service.focusTaskInViewWhenReady('late');
        input.focus();
        document.body.appendChild(lateRow);
        tick(5000);

        expect(document.activeElement).toBe(input);
      }));

      it('should take the focus from the field the jump started in', fakeAsync(() => {
        input.focus();
        service.focusTaskInViewWhenReady('late');
        document.body.appendChild(lateRow);
        tick(5000);

        expect(document.activeElement).toBe(lateRow);
      }));
    });

    it('should stop without calling onSuccess once the retries are exhausted', fakeAsync(() => {
      const onSuccess = jasmine.createSpy('onSuccess');

      // No element with id `t-never-rendered` exists, so the task never becomes
      // focusable. Use a small retry budget so the loop exhausts quickly.
      service.focusTaskInViewWhenReady('never-rendered', onSuccess, 2);

      // 2 retries * 250ms delay; fakeAsync fails the spec if a timer is left over.
      tick(500);

      expect(onSuccess).not.toHaveBeenCalled();
    }));
  });

  describe('highlightTaskBriefly', () => {
    it('should add the highlight class and remove it after the duration', fakeAsync(() => {
      const el = document.createElement('div');

      service.highlightTaskBriefly(el);
      expect(el.classList.contains('highlight-searched-task')).toBeTrue();

      tick(3000);
      expect(el.classList.contains('highlight-searched-task')).toBeFalse();
    }));

    it('should move the highlight to the latest element when re-triggered', fakeAsync(() => {
      const first = document.createElement('div');
      const second = document.createElement('div');

      service.highlightTaskBriefly(first);
      tick(1000);
      service.highlightTaskBriefly(second);

      expect(first.classList.contains('highlight-searched-task')).toBeFalse();
      expect(second.classList.contains('highlight-searched-task')).toBeTrue();

      tick(3000);
      expect(second.classList.contains('highlight-searched-task')).toBeFalse();
    }));
  });
});
