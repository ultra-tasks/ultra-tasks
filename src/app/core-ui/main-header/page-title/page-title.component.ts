import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { MatRipple } from '@angular/material/core';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuTrigger } from '@angular/material/menu';
import { WorkContextMenuComponent } from '../../work-context-menu/work-context-menu.component';
import { LayoutService } from '../../layout/layout.service';
import { PageOptionsMenuComponent } from '../page-options-menu/page-options-menu.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { toSignal } from '@angular/core/rxjs-interop';
import { of } from 'rxjs';
import { filter, map, switchMap } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import { WorkContextService } from '../../../features/work-context/work-context.service';
import { WorkContextType } from '../../../features/work-context/work-context.model';
import { resolveTagIcon } from '../../../features/tag/resolve-tag-icon.util';
import {
  DEFAULT_PROJECT_ICON,
  INBOX_PROJECT,
} from '../../../features/project/project.const';
import { TODAY_TAG } from '../../../features/tag/tag.const';
import { NAV_SECTION_ICON } from '../../magic-side-nav/nav-section-icons.const';
import { isSingleEmoji } from '../../../util/extract-first-emoji';
import { selectIsProjectSharedOnPlainspace } from '../../../features/issue/store/issue-provider.selectors';
import { PlainspaceShareService } from '../../../features/issue/providers/plainspace/plainspace-share.service';
import { TaskViewCustomizerService } from '../../../features/task-view-customizer/task-view-customizer.service';
import { TaskViewCustomizerPanelComponent } from '../../../features/task-view-customizer/task-view-customizer-panel/task-view-customizer-panel.component';
import { GlobalConfigService } from '../../../features/config/global-config.service';
import { PlannerUnscheduledPanelService } from '../../../features/planner/planner-unscheduled-panel/planner-unscheduled-panel.service';
import { KeyboardConfig } from '@sp/keyboard-config';
import { PluginBridgeService } from '../../../plugins/plugin-bridge.service';
import { PluginService } from '../../../plugins/plugin.service';
import { PluginIconComponent } from '../../../plugins/ui/plugin-icon/plugin-icon.component';

@Component({
  selector: 'page-title',
  standalone: true,
  imports: [
    RouterLink,
    MatRipple,
    MatTooltip,
    MatButton,
    MatIconButton,
    MatIcon,
    MatMenuTrigger,
    WorkContextMenuComponent,
    PageOptionsMenuComponent,
    TaskViewCustomizerPanelComponent,
    TranslatePipe,
    PluginIconComponent,
    NgTemplateOutlet,
  ],
  template: `
    @if (activeWorkContextTypeAndId()) {
      @if (isStaticTitle()) {
        <!-- A page of its own (Search, Upcoming, a plugin, History): the title
             names the page. Linking it to the task list, which is somewhere
             else, is misleading, so it is a plain heading. -->
        <h1 class="page-title page-title--static">
          <ng-container *ngTemplateOutlet="titleBody"></ng-container>
        </h1>
      } @else {
        <a
          [matTooltip]="T.MH.GO_TO_TASK_LIST | translate"
          class="page-title"
          mat-ripple
          routerLink="/active/tasks"
        >
          <ng-container *ngTemplateOutlet="titleBody"></ng-container>
        </a>
      }
      @if (isPlannerPage() && !isXs()) {
        <!-- Upcoming only: opens the unscheduled-tasks panel beside the days. -->
        <button
          mat-button
          type="button"
          class="planner-unscheduled-toggle mat-button-compact"
          [attr.aria-expanded]="plannerPanel.isOpen()"
          (click)="plannerPanel.toggle()"
        >
          <mat-icon>checklist</mat-icon>
          {{ T.F.PLANNER.UNSCHEDULED_TITLE | translate }}
        </button>
      }
      @if (!isSpecialSection()) {
        <div class="page-title-actions">
          @if (isSharedOnPlainspace()) {
            <button
              (click)="openInPlainspace()"
              [matTooltip]="T.PLAINSPACE.OPEN_IN_PLAINSPACE | translate"
              [attr.aria-label]="T.PLAINSPACE.OPEN_IN_PLAINSPACE | translate"
              mat-icon-button
            >
              <mat-icon svgIcon="plainspace"></mat-icon>
            </button>
          }
          @if (isXs()) {
            <!-- A phone has room for one button beside the title, so the menu,
                 sort/filter and Project view are one: the same controls at every
                 width, in one menu. -->
            <page-options-menu
              [contextId]="activeWorkContextTypeAndId()!.activeId"
              [contextType]="activeWorkContextTypeAndId()!.activeType"
              [isWorkViewPage]="isWorkViewPage()"
            ></page-options-menu>
          } @else {
            <button
              [matMenuTriggerFor]="workContextMenu.menu()"
              [matTooltip]="T.MH.PAGE_OPTIONS | translate"
              [attr.aria-label]="T.MH.PAGE_OPTIONS | translate"
              class="project-settings-btn"
              mat-icon-button
            >
              <mat-icon>more_vert</mat-icon>
            </button>
            <!-- In its trigger's block, for the same reason as the customizer
                 panel's below. -->
            <work-context-menu
              #workContextMenu
              [contextId]="activeWorkContextTypeAndId()!.activeId"
              [contextType]="activeWorkContextTypeAndId()!.activeType"
            ></work-context-menu>
            @if (isWorkViewPage()) {
              <button
                class="task-filter-btn"
                [class.isCustomized]="taskViewCustomizerService.isCustomized()"
                [matMenuTriggerFor]="customizerPanel.menu"
                [attr.aria-label]="T.MH.SORT_GROUP_FILTER | translate"
                mat-icon-button
                matTooltip="{{ T.MH.SORT_GROUP_FILTER | translate }} {{
                  kb.toggleTaskViewCustomizerPanel
                    ? '[' + kb.toggleTaskViewCustomizerPanel + ']'
                    : ''
                }}"
              >
                <mat-icon>tune</mat-icon>
              </button>
              <!-- Inside the trigger's own block, which is a constraint rather
                   than a preference: a template reference declared in a sibling
                   @if is not in scope here, so moving it out silently breaks the
                   trigger's customizerPanel.menu binding. It costs the row
                   nothing anyway -- it renders only into the overlay and its host
                   is display: contents, so it is not a flex item and charges no
                   gap. Sharing the condition also keeps it uninstantiated on the
                   views that have no trigger for it. -->
              <task-view-customizer-panel #customizerPanel></task-view-customizer-panel>
            }
          }
        </div>
      }
    }

    <ng-template #titleBody>
      @if (sectionIcon(); as icon) {
        <!-- Same icon the side nav shows for this section; it inherits the
               title color, as the nav's route icons inherit theirs. -->
        <mat-icon class="page-title-icon">{{ icon }}</mat-icon>
      } @else if (pluginId(); as id) {
        <plugin-icon
          class="page-title-icon"
          [pluginId]="id"
          [size]="20"
          [fallbackIcon]="pluginFallbackIcon()"
        ></plugin-icon>
      } @else if (activeWorkContext()) {
        <mat-icon
          class="page-title-icon"
          [class.page-title-icon--emoji]="isContextEmojiIcon()"
          [style.color]="contextIconColor()"
          >{{ contextIcon() }}</mat-icon
        >
      }
      <span class="page-title-text"
        >{{ displayTitle() }}
        @if (titleSuffix(); as suffix) {
          <span class="page-title-suffix"> · {{ suffix }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: contents;
        --page-title-icon-size: 20px;
      }

      .page-title--static {
        margin: 0;
        cursor: default;
      }

      .page-title {
        display: flex;
        align-items: center;
        gap: var(--s);
        /* The title role (18/24, 600) with its own tracking. */
        font: var(--type-title);
        letter-spacing: var(--track-title);
        overflow: hidden;
        max-width: 100%;
        cursor: pointer;
        border-radius: var(--r-md);
        /* Inline padding comes from main-header, which owns the row's spacing
           scale and reads these same tokens back when it sizes the row. The
           fallbacks only apply if this component is ever mounted outside the
           header. */
        /* Logical, because the tokens are named logically and the row is
           RTL-correct by construction elsewhere. As a physical shorthand the
           "inline-end" token landed on the physical right, so RTL got the two
           swapped. */
        padding-block: var(--s);
        padding-inline: var(--header-title-padding-inline-start, var(--s))
          var(--header-title-padding-inline-end, var(--s2));

        /* The title yields before the action row does, so a long context name
           ellipsizes instead of pushing the buttons off screen (#7477). This
           used to be expressed by making the nav unshrinkable, but the nav now
           has to be able to shrink in order to scroll as a last resort
           (#9480) — so the priority is stated here instead. Both are
           shrinkable; the title just absorbs essentially all of it, down to the
           floor below. */
        flex-shrink: 999;

        /* Keep enough of the name to tell which context this is, however tight
           the row gets. The title yields first (flex-shrink: 999 above), so
           without a floor it is squeezed to nothing to buy one more action: a
           320px project name measured 70px at an 800px window and 2px at
           600px. What the title refuses to give up comes out of the action row,
           which scrolls -- so this costs scroll, never a lost button.

           It has to be on THIS box and not on the text inside it. A flex item
           with overflow hidden may shrink below its content's minimum, so a
           floor on .page-title-text alone leaves the text at its full 6ch while
           this box collapses to its padding and clips it -- measured: a 40px
           box around a 60px span, i.e. the floor bought nothing.

           Declared by main-header, which owns the row's spacing scale and the
           breakpoint it changes at; the fallback only applies if this component
           is ever mounted outside the header.

           The cost, stated plainly: a hard floor cannot also hug short content
           -- CSS has no min() over max-content -- so a title under six
           characters gets 12-18px of box it does not fill. That is a fifth of
           what the flat 160px floor this replaces cost ("Today" lost 77px to
           it), and it buys the guarantee above.

           BORDER-box, and deliberately left that way: the app sets
           box-sizing: border-box globally, so this box's own inline padding
           (8px above 600px) comes out of the floor and the name gets the token
           minus that. Padding it back out was tried and is not affordable --
           at 650px with the right panel open, the floor plus the title's own
           action buttons already fill the wrapper, and the extra 8px pushes
           the nav past the header's clip edge, which is the #9480 failure this
           row exists to avoid. So the token is a floor on the BOX: read it as
           "about six characters", not as an exact promise to the name. */
        min-width: var(--header-title-text-min, 0px);
        /* A link to the task list: keep the heading look. */
        color: inherit;
        text-decoration: none;

        &:focus {
          outline: none;
        }

        &:focus-visible {
          outline: var(--focus-ring-width) solid var(--focus-ring-color);
          outline-offset: calc(-1 * var(--focus-ring-width));
        }
      }

      /* The floor is stated as "how much of the NAME survives", so where the
         icon shares the box it is added on top -- otherwise six characters of
         floor buy three characters of name. A :has() selector rather than a
         class, because the icon's own template condition already decides this;
         where :has() is unsupported the floor degrades to a smaller one rather
         than breaking. */
      .page-title:has(.page-title-icon) {
        min-width: calc(
          var(--header-title-text-min, 0px) + var(--page-title-icon-size) + var(--s)
        );
      }

      /* Phone: the tracked-task slot, which pushes the actions to the row's end
         on wider windows, is out of the row there (see .pill-slot in
         main-header). The space after the name does it instead, so the options
         button, sync and the rest sit on the right. 599px is the phone
         breakpoint (mq(xs, max)), which inline styles can't include. */
      @media screen and (max-width: 599px) {
        .page-title {
          margin-inline-end: auto;
        }
      }

      .page-title-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }

      /* The context after a page's name: secondary to the name. */
      .page-title-suffix {
        font-weight: 400;
        color: var(--text-color-muted);
      }

      /* Mirrors the side-nav icon so the same project/tag or section reads
         identically in the nav and the header (icon value, emoji handling and
         theme/tag color). See nav-item.component. */
      /* One source for the size: the title's floor has to add this box on top
         of the name it reserves, so a change here must reach that calc. */
      .page-title-icon {
        flex: 0 0 auto;
        font-size: var(--page-title-icon-size);
        width: var(--page-title-icon-size);
        height: var(--page-title-icon-size);
        line-height: var(--page-title-icon-size);
        overflow: visible;

        &.page-title-icon--emoji {
          font-family:
            'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif;
          /* Same size as an emoji icon in the side nav. */
          font-size: var(--icon-sm);
          font-feature-settings: normal;
          font-variation-settings: normal;
          text-transform: none;
          letter-spacing: normal;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          text-rendering: optimizeLegibility;
        }
      }

      .page-title-actions {
        display: flex;
        align-items: center;
        /* Don't let the menu/filter buttons shrink; the title absorbs the
           squeeze instead (#7477). */
        flex: 0 0 auto;
        gap: var(--header-title-action-gap, var(--s-quarter));
        margin-left: calc(-1 * var(--header-title-actions-inset, var(--s)));
        margin-right: var(--header-title-actions-gutter, var(--s2));
      }

      /* Every header glyph is 20px, the title's menu and filter included (the
         action row beside them is on the same grid). */
      .page-title-actions .mat-icon {
        font-size: var(--icon-md);
        width: var(--icon-md);
        height: var(--icon-md);
        line-height: var(--icon-md);
      }

      .project-settings-btn {
        opacity: 1;
        color: var(--text-color-muted);

        /*display: none;*/
        /*@media (min-width: 600px) {*/
        /*  display: block;*/
        /*  transition: var(--transition-standard);*/
        /*  opacity: 0;*/
        /*  position: relative;*/
        /*  z-index: 1;*/
        /*}*/

        /*&:hover,*/
        /*.page-title:hover + .page-title-actions &,*/
        /*.page-title-actions:hover & {*/
        /*  opacity: 1;*/
        /*}*/
      }

      .task-filter-btn {
        position: relative;
        color: var(--text-color-muted);
        transition: all 0.2s ease;
        overflow: visible !important;

        .mat-icon {
          transition: transform 0.2s ease;
          display: block;
        }

        /* An active filter is a pressed toggle: the "selected" role. */
        &.isCustomized {
          color: var(--palette-selected-ink);
          background-color: var(--palette-selected);
          box-shadow: none;

          .mat-icon {
            font-variation-settings: 'FILL' 1;
          }
        }

        /* A finger has no hover: after a tap this would stay on. */
        @media (hover: hover) {
          &:hover:not(.isCustomized):not(:disabled) {
            background-color: var(--state-hover);
          }
        }

        &:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          background: transparent !important;
        }
      }

      /* Ink the title's buttons while the pointer or the focus is in the header.
         Only where there is a pointer to hover with: on a touch screen the focus
         stays on a button after a menu closes (focus returns to its trigger), so
         without this gate the buttons stayed black until a tap elsewhere. */
      @media (hover: hover) {
        :host-context(.wrapper:hover) .project-settings-btn,
        :host-context(.wrapper:hover) .task-filter-btn:not(.isCustomized),
        :host-context(.wrapper:focus-within) .project-settings-btn,
        :host-context(.wrapper:focus-within) .task-filter-btn:not(.isCustomized),
        .page-title-actions:is(:hover, :focus-within) .project-settings-btn,
        .page-title-actions:is(:hover, :focus-within)
          .task-filter-btn:not(.isCustomized) {
          color: var(--text-color);
        }
      }

      .project-settings-btn[aria-expanded='true'] {
        color: var(--palette-selected-ink);
        background-color: var(--palette-selected);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageTitleComponent {
  private _layoutService = inject(LayoutService);
  private _router = inject(Router);
  private _workContextService = inject(WorkContextService);
  readonly taskViewCustomizerService = inject(TaskViewCustomizerService);
  private readonly _configService = inject(GlobalConfigService);
  private _translateService = inject(TranslateService);
  private _store = inject(Store);
  private _plainspaceShareService = inject(PlainspaceShareService);
  private _pluginBridge = inject(PluginBridgeService);
  private _pluginService = inject(PluginService);

  readonly T = T;

  private _langChange = toSignal(this._translateService.onLangChange, {
    initialValue: null,
  });

  // Get data directly from services instead of inputs
  activeWorkContextTitle = toSignal(this._workContextService.activeWorkContextTitle$);
  activeWorkContextTypeAndId = toSignal(
    this._workContextService.activeWorkContextTypeAndId$,
  );
  // Full active context — drives the header icon (icon value, theme/tag color,
  // emoji detection). Mirrors the side-nav treatment for visual consistency.
  activeWorkContext = toSignal(this._workContextService.activeWorkContext$);

  // Whether the active project is shared on Plainspace — drives the visible
  // "Open in Plainspace" header button. Uses the same shared-detection selector
  // as the Collaborate-on-Plainspace menu entry. False for tags/special
  // sections, so the button stays project-only.
  isSharedOnPlainspace = toSignal(
    this._workContextService.activeWorkContextTypeAndId$.pipe(
      switchMap(({ activeId, activeType }) =>
        activeType === WorkContextType.PROJECT
          ? this._store.select(selectIsProjectSharedOnPlainspace(activeId))
          : of(false),
      ),
    ),
    { initialValue: false },
  );

  // Single source for the current URL path — all route-derived signals compute off this.
  // Query and fragment are stripped so end-anchored matchers work for e.g. `/config#plugins`.
  private _url$ = this._router.events.pipe(
    filter((event): event is NavigationEnd => event instanceof NavigationEnd),
    map((event) => event.urlAfterRedirects.split(/[?#]/, 1)[0]),
  );
  private _url = toSignal(this._url$, {
    initialValue: this._router.url.split(/[?#]/, 1)[0],
  });

  // Routes that get their own title and icon and have no work-context menu.
  // Order is irrelevant — patterns are mutually exclusive end-anchors.
  private static readonly _ROUTE_SECTIONS: ReadonlyArray<
    readonly [RegExp, string, string]
  > = [
    [/schedule$/, T.MH.SCHEDULE, NAV_SECTION_ICON.SCHEDULE],
    [/planner$/, T.MH.PLANNER, NAV_SECTION_ICON.PLANNER],
    [/boards$/, T.MH.BOARDS, NAV_SECTION_ICON.BOARDS],
    [/habits$/, T.MH.HABITS, NAV_SECTION_ICON.HABITS],
    [/search$/, T.MH.SEARCH, NAV_SECTION_ICON.SEARCH],
    [/integrations$/, T.F.INTEGRATIONS.TITLE, 'hub'],
    [/scheduled-list$/, T.WW.RECURRING_TASKS, NAV_SECTION_ICON.RECURRING_TASKS],
    [/donate$/, T.MH.DONATE, NAV_SECTION_ICON.DONATE],
    [/config$/, T.PS.GLOBAL_SETTINGS, NAV_SECTION_ICON.SETTINGS],
    [/native-sync$/, T.NATIVE_SYNC.TITLE, 'account_circle'],
    [/archived-projects$/, T.MH.ARCHIVED_PROJECTS, NAV_SECTION_ICON.ARCHIVED_PROJECTS],
  ];

  // Pages OF a work context that have a name of their own: the history, the
  // metrics and the daily summary. They used to fall through to the context's
  // name ("Today"), which left a phone, with no sidebar to orient by, with a
  // header that did not say where it was. Unlike _ROUTE_SECTIONS they keep the
  // work-context menu (they still belong to a context), and the context follows
  // the name as a suffix: "History · Work".
  private static readonly _CONTEXT_SECTIONS: ReadonlyArray<
    readonly [RegExp, string, string]
  > = [
    [/\/(history|worklog|quick-history)$/, T.MH.HISTORY, 'history'],
    [/\/metrics$/, T.MH.METRICS, 'bar_chart'],
    [/\/daily-summary(\/[^/]+)?$/, T.MH.DAILY_SUMMARY, 'done_all'],
  ];

  private _routeSection = computed(() =>
    PageTitleComponent._ROUTE_SECTIONS.find(([re]) => re.test(this._url())),
  );
  private _contextSection = computed(() =>
    PageTitleComponent._CONTEXT_SECTIONS.find(([re]) => re.test(this._url())),
  );
  private _routeTitleKey = computed(() => this._routeSection()?.[1]);
  sectionIcon = computed(() => (this._routeSection() ?? this._contextSection())?.[2]);

  // Plugin pages are titled like the built-in sections, with the label and
  // icon of the plugin's nav entry.
  pluginId = computed(() => this._url().match(/^\/plugins\/([^/]+)\/index$/)?.[1]);
  private _pluginMenuEntry = computed(() => {
    const id = this.pluginId();
    return id
      ? this._pluginBridge.menuEntries().find((e) => e.pluginId === id)
      : undefined;
  });
  pluginFallbackIcon = computed(() => {
    const icon = this._pluginMenuEntry()?.icon;
    // An SVG path is not a Material icon name.
    return icon && !/\.svg$/i.test(icon) ? icon : 'extension';
  });

  isSpecialSection = computed(() => !!this._routeSection() || !!this.pluginId());
  /** A plain heading rather than the link to the task list (see the template). */
  isStaticTitle = computed(() => this.isSpecialSection() || !!this._contextSection());
  readonly plannerPanel = inject(PlannerUnscheduledPanelService);
  // The phone layout (below 600px): one options button, no unscheduled panel.
  readonly isXs = this._layoutService.isXs;
  /** Upcoming (not a project's Upcoming layout, which has no unscheduled panel). */
  readonly isPlannerPage = computed(() => this._routeSection()?.[1] === T.MH.PLANNER);
  isWorkViewPage = computed(() => /tasks$/.test(this._url()));

  displayTitle = computed(() => {
    const contextSection = this._contextSection();
    if (contextSection) {
      return this._translateService.instant(contextSection[1]);
    }
    const key = this._routeTitleKey();
    if (key) {
      this._langChange();
      return this._translateService.instant(key);
    }
    const pluginId = this.pluginId();
    if (pluginId) {
      // No menu entry when the manifest sets isSkipMenuEntry.
      return (
        this._pluginMenuEntry()?.label ??
        this._pluginService.getAllPluginStates().get(pluginId)?.manifest.name ??
        pluginId
      );
    }
    return this.activeWorkContextTitle();
  });

  /**
   * The work context a page of it belongs to, as a suffix to the page's name:
   * "History · Work". Muted, and cut first when the row is tight, so the name of
   * the page is what survives.
   */
  titleSuffix = computed(() =>
    this._contextSection() ? (this.activeWorkContextTitle() ?? null) : null,
  );

  // Icon shown next to the title, defaulting the same way the nav does
  // (`list_alt` for projects, `label` for tags) when none is set.
  contextIcon = computed<string>(() => {
    const wc = this.activeWorkContext();
    if (!wc) {
      return DEFAULT_PROJECT_ICON;
    }
    const defaultIcon = wc.type === WorkContextType.TAG ? 'label' : DEFAULT_PROJECT_ICON;
    return (
      (wc.type === WorkContextType.TAG ? resolveTagIcon(wc) : wc.icon) || defaultIcon
    );
  });

  isContextEmojiIcon = computed<boolean>(() => isSingleEmoji(this.contextIcon()));

  // Same color rule as the side nav: tag color wins, else the theme primary;
  // null (inherit) when neither is set. Emoji ignore the color anyway.
  contextIconColor = computed<string | null>(() => {
    const wc = this.activeWorkContext();
    if (!wc) {
      return null;
    }
    // Today and Inbox read like the nav's destinations (ink): the stored colour
    // of the virtual Today tag is a legacy blue that follows no palette.
    if (wc.id === TODAY_TAG.id || wc.id === INBOX_PROJECT.id) {
      return null;
    }
    if (wc.type === WorkContextType.TAG) {
      // `color` lives on Tag only; WorkContext doesn't surface it in its type.
      const tagColor = (wc as { color?: string | null }).color;
      if (tagColor) {
        return tagColor;
      }
    }
    return wc.theme?.primary || null;
  });

  get kb(): KeyboardConfig {
    return (this._configService.cfg()?.keyboard as KeyboardConfig) || {};
  }

  openInPlainspace(): void {
    const active = this.activeWorkContextTypeAndId();
    if (active) {
      void this._plainspaceShareService.openProjectOnPlainspace(active.activeId);
    }
  }
}
