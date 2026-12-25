import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { ProjectService } from '../../../features/project/project.service';
import {
  ProjectLayout,
  ProjectLayoutService,
} from '../../../features/project/project-layout.service';
import { SelectOptionRowComponent } from '../../../ui/select-option-row/select-option-row.component';
import { T } from '../../../t.const';
import { TODAY_TAG } from '../../../features/tag/tag.const';
import { BuiltInPluginLauncherService } from '../../../plugins/built-in-plugin-launcher.service';

/**
 * The project layouts, in menu order. Shared by this control (the desktop
 * header) and the phone's page-options menu, which lists the same four.
 */
export const PROJECT_VIEW_OPTIONS: ReadonlyArray<{
  id: ProjectLayout;
  labelKey: string;
  icon: string;
}> = [
  { id: 'list', labelKey: T.F.PROJECT.LAYOUT.LIST, icon: 'view_list' },
  { id: 'board', labelKey: T.F.PROJECT.LAYOUT.BOARD, icon: 'view_kanban' },
  { id: 'calendar', labelKey: T.F.PROJECT.LAYOUT.CALENDAR, icon: 'calendar_view_week' },
  { id: 'upcoming', labelKey: T.F.PROJECT.LAYOUT.UPCOMING, icon: 'edit_calendar' },
];
export const DOC_MODE_OPTION = {
  labelKey: T.PLUGINS.BUILT_IN.DOC_MODE,
  icon: 'description',
};

@Component({
  selector: 'project-view-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatIcon,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatTooltip,
    TranslatePipe,
    SelectOptionRowComponent,
  ],
  styles: `
    :host {
      display: contents;
    }
    .project-view-trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--s-half);
      min-height: var(--ctl-md);
      padding: 0 var(--s);
      border: 1px solid var(--divider-color);
      border-radius: var(--r-md);
      background: transparent;
      color: var(--text-color);
      font: var(--type-label);
      cursor: pointer;
    }
    @media (hover: hover) {
      .project-view-trigger:hover {
        background: var(--state-hover);
      }
    }
    .project-view-trigger:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }
    .project-view-trigger mat-icon {
      width: var(--icon-md);
      height: var(--icon-md);
      font-size: var(--icon-md);
    }
    .project-view-trigger.is-compact {
      box-sizing: border-box;
      width: var(--header-button-size, 40px);
      height: var(--header-button-size, 40px);
      padding: 0;
      justify-content: center;
    }
    .project-view-trigger.is-compact .project-view-label,
    .project-view-trigger.is-compact .project-view-chevron {
      display: none;
    }
  `,
  template: `
    @if (isProjectView() || isTodayView()) {
      <button
        type="button"
        class="project-view-trigger"
        [class.is-compact]="compact()"
        [matMenuTriggerFor]="viewMenu"
        [matTooltip]="label() | translate"
        [attr.aria-label]="label() | translate"
      >
        <mat-icon [fontIcon]="activeOption().icon"></mat-icon>
        <span class="project-view-label">{{ activeOption().labelKey | translate }}</span>
        <mat-icon
          class="project-view-chevron"
          aria-hidden="true"
          >expand_more</mat-icon
        >
      </button>
      <mat-menu #viewMenu="matMenu">
        @for (option of availableOptions(); track option.id) {
          <button
            mat-menu-item
            role="menuitemradio"
            [class.is-selected]="!launcher.isDocMode() && layout() === option.id"
            [attr.aria-checked]="!launcher.isDocMode() && layout() === option.id"
            (click)="selectLayout(option.id)"
          >
            <select-option-row
              [title]="option.labelKey | translate"
              [icon]="option.icon"
              [isSelected]="!launcher.isDocMode() && layout() === option.id"
              [showCheckmark]="true"
            ></select-option-row>
          </button>
        }
        <button
          mat-menu-item
          role="menuitemradio"
          [class.is-selected]="launcher.isDocMode()"
          [attr.aria-checked]="launcher.isDocMode()"
          (click)="launcher.setDocMode(true)"
        >
          <select-option-row
            [title]="docMode.labelKey | translate"
            [icon]="docMode.icon"
            [isSelected]="launcher.isDocMode()"
            [showCheckmark]="true"
          ></select-option-row>
        </button>
        @if (
          !launcher.isDocMode() && (layout() === 'calendar' || layout() === 'upcoming')
        ) {
          <hr />
          <button
            mat-menu-item
            role="menuitemcheckbox"
            [class.is-selected]="prefs().isShowCalendarEvents"
            [attr.aria-checked]="prefs().isShowCalendarEvents"
            (click)="toggleCalendarEvents($event)"
          >
            <select-option-row
              [title]="T.F.PROJECT.LAYOUT.SHOW_CALENDAR_EVENTS | translate"
              icon="event"
              [isSelected]="prefs().isShowCalendarEvents"
              [showCheckmark]="true"
            ></select-option-row>
          </button>
        }
      </mat-menu>
    }
  `,
})
export class ProjectViewMenuComponent {
  readonly T = T;
  readonly launcher = inject(BuiltInPluginLauncherService);
  readonly compact = input(false);
  private readonly _router = inject(Router);
  private readonly _layouts = inject(ProjectLayoutService);
  private readonly _project = toSignal(inject(ProjectService).currentProject$, {
    initialValue: null,
  });
  private readonly _url = toSignal(
    this._router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this._router.url },
  );
  readonly projectId = computed(() => this._project()?.id ?? null);
  readonly isProjectView = computed(
    () =>
      !!this.projectId() &&
      /^\/(project\/[^/]+|active)\/tasks(?:[?;#]|$)/.test(this._url()),
  );
  readonly isTodayView = computed(
    () => this._url().split(/[?;#]/, 1)[0] === `/tag/${TODAY_TAG.id}/tasks`,
  );
  readonly label = computed(() =>
    this.isTodayView() ? T.PLUGINS.BUILT_IN.VIEW : T.F.PROJECT.LAYOUT.LABEL,
  );
  readonly prefs = computed(() => this._layouts.prefsFor(this.projectId() ?? ''));
  readonly layout = computed(() => (this.isTodayView() ? 'list' : this.prefs().layout));
  readonly availableOptions = computed(() =>
    this.isTodayView() ? PROJECT_VIEW_OPTIONS.slice(0, 1) : PROJECT_VIEW_OPTIONS,
  );
  readonly docMode = DOC_MODE_OPTION;
  readonly activeOption = computed(() =>
    this.launcher.isDocMode()
      ? DOC_MODE_OPTION
      : (this.availableOptions().find((option) => option.id === this.layout()) ??
        PROJECT_VIEW_OPTIONS[0]),
  );

  async selectLayout(layout: ProjectLayout): Promise<void> {
    const projectId = this.isProjectView() ? this.projectId() : null;
    if (this.launcher.isDocMode() && !(await this.launcher.setDocMode(false))) return;
    if (projectId && projectId === this.projectId() && this.isProjectView()) {
      this.setLayout(layout);
    }
  }

  setLayout(layout: ProjectLayout): void {
    const projectId = this.projectId();
    if (projectId) this._layouts.setLayout(projectId, layout);
  }

  toggleCalendarEvents(event: Event): void {
    event.stopPropagation();
    const projectId = this.projectId();
    if (projectId) {
      this._layouts.setShowCalendarEvents(projectId, !this.prefs().isShowCalendarEvents);
    }
  }
}
