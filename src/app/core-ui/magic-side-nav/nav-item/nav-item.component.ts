import { of, switchMap } from 'rxjs';
import { TODAY_TAG } from '../../../features/tag/tag.const';
import { resolveTagIcon } from '../../../features/tag/resolve-tag-icon.util';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { RouterLink, RouterModule } from '@angular/router';

import { GlobalThemeService } from '../../../core/theme/global-theme.service';
import {
  WorkContextCommon,
  WorkContextType,
} from '../../../features/work-context/work-context.model';
import { Project } from '../../../features/project/project.model';
import { Tag } from '../../../features/tag/tag.model';
import { DEFAULT_PROJECT_ICON } from '../../../features/project/project.const';
import { AppFeaturesConfig } from '../../../features/config/global-config.model';
import { WorkContextMenuComponent } from '../../work-context-menu/work-context-menu.component';
import { FolderContextMenuComponent } from '../../folder-context-menu/folder-context-menu.component';
import { ContextMenuComponent } from '../../../ui/context-menu/context-menu.component';
import { MagicNavConfigService } from '../magic-nav-config.service';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { CdkDragPlaceholder } from '@angular/cdk/drag-drop';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuItem, MatMenuModule, MatMenuPanel } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  selectDueTaskCounts,
  selectOpenTaskIds,
} from '../../../features/tasks/store/task.selectors';
import { Store } from '@ngrx/store';
import { isSingleEmoji } from '../../../util/extract-first-emoji';
import { MenuTreeKind } from '../../../features/menu-tree/store/menu-tree.model';
import { PluginIconComponent } from '../../../plugins/ui/plugin-icon/plugin-icon.component';
import { AccountAttentionBadgeComponent } from '../../../features/native-sync/account-attention-badge/account-attention-badge.component';

@Component({
  selector: 'nav-item',
  imports: [
    RouterLink,
    RouterModule,
    WorkContextMenuComponent,
    FolderContextMenuComponent,
    ContextMenuComponent,
    CdkDragPlaceholder,
    MatIconButton,
    MatIcon,
    MatMenuItem,
    MatMenuModule,
    MatTooltip,
    TranslatePipe,
    PluginIconComponent,
    AccountAttentionBadgeComponent,
  ],
  templateUrl: './nav-item.component.html',
  styleUrl: './nav-item.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'g-multi-btn-wrapper',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '[class.hasTasks]': 'workContextHasTasks()',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '[class.isActiveContext]': 'isActiveContext()',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '[class.isHidden]': 'isHidden()',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '[class.variant-nav]': "variant() === 'nav'",
  },
  standalone: true,
})
export class NavItemComponent {
  readonly T = T;
  private readonly _globalThemeService = inject(GlobalThemeService);
  private readonly _navConfigService = inject(MagicNavConfigService);
  readonly isHideNavTaskCount = this._navConfigService.isHideNavTaskCount;
  private readonly _translateService = inject(TranslateService);
  private readonly _iconRegistrationEffect = effect(() => {
    const svgUrl = this.svgIcon();
    if (svgUrl && svgUrl.startsWith('assets/')) {
      const iconName = this._generateIconName(svgUrl);
      this._globalThemeService.registerSvgIcon(iconName, svgUrl);
    }
  });
  private readonly _store = inject(Store);
  private static readonly _registeredIcons = new Set<string>();
  private static _nextAttentionId = 0;

  mode = input<'work' | 'folder' | 'row'>('work');
  variant = input<'default' | 'nav'>('default');
  container = input<'route' | 'href' | 'action' | 'group' | null>(null);

  navRoute = input<string | any[] | undefined>(undefined);
  navHref = input<string | undefined>(undefined);
  expanded = input<boolean>(false);

  ariaControls = input<string | null>(null);
  // Work context inputs
  workContext = input<WorkContextCommon | null>(null);
  type = input<WorkContextType | null>(null);
  defaultIcon = input<string>(DEFAULT_PROJECT_ICON);

  // Id of the project/tag whose pages are open (set only on its routes), so its
  // row is marked current on its task list and on its sub-pages alike.
  activeWorkContextId = input<string>('');
  // Folder inputs

  folderId = input<string | null>(null);
  treeKind = input<MenuTreeKind>(MenuTreeKind.PROJECT);
  // Variant styling to integrate into magic-side-nav without deep selectors
  showMoreButton = input<boolean>(true);

  // Presentational row inputs
  label = input<string | undefined>(undefined);
  shortcut = input<string | null | undefined>(null);
  icon = input<string | undefined>(undefined);
  svgIcon = input<string | undefined>(undefined);
  showLabels = input<boolean>(true);
  // Optional: menu trigger for dropdown
  menuTriggerFor = input<MatMenuPanel | null>(null);

  // Tour class for Shepherd.js guide
  tourClass = input<string | null>(null);

  // Feature flag key for disable-feature context menu
  featureConfigKey = input<keyof AppFeaturesConfig | undefined>(undefined);

  // The row leads to the account: it carries a small "!" while sync needs the user. The badge
  // decides by itself whether there is anything to show; this only says the row may carry it.
  showAccountAttention = input<boolean>(false);
  // Names the badge's hidden text, so a collapsed rail (whose aria-label replaces the row's
  // content) can still describe the row with it.
  readonly attentionTextId = `nav-attention-${NavItemComponent._nextAttentionId++}`;

  // Events
  clicked = output<void>();

  private readonly _openTaskIds = toSignal(this._store.select(selectOpenTaskIds), {
    initialValue: new Set<string>(),
  });

  readonly isTodayContext = computed(
    () => this.type() === WorkContextType.TAG && this.workContext()?.id === TODAY_TAG.id,
  );

  // Only Today's row subscribes; project and tag counts keep their own membership.
  readonly dueTaskCounts = toSignal(
    toObservable(this.isTodayContext).pipe(
      switchMap((isToday) =>
        isToday
          ? this._store.select(selectDueTaskCounts)
          : of({ today: 0, overdue: 0, total: 0 }),
      ),
    ),
    { initialValue: { today: 0, overdue: 0, total: 0 } },
  );

  // Memoized computation for better performance
  nrOfOpenTasks = computed<number>(() => {
    const wc = this.workContext();
    if (this.isTodayContext()) return this.dueTaskCounts().total;
    if (!wc || wc.taskIds.length === 0) return 0;

    const openTaskIds = this._openTaskIds();
    const undoneTaskCount = wc.taskIds.filter((tid) => openTaskIds.has(tid)).length;
    return undoneTaskCount;
  });

  workContextHasTasks = computed<boolean>(() => {
    const wc = this.workContext();
    return !!wc && wc.taskIds.length > 0;
  });

  isActiveContext = computed<boolean>(() => {
    const wc = this.workContext();
    return !!wc && wc.id === this.activeWorkContextId();
  });

  isHidden = computed<boolean>(() => {
    const wc = this.workContext();
    return !!(wc as Project | null)?.isHiddenFromMenu;
  });

  readonly workContextIcon = computed(() => {
    const wc = this.workContext();
    return (
      (wc && this.type() === WorkContextType.TAG ? resolveTagIcon(wc) : wc?.icon) ||
      this.defaultIcon()
    );
  });

  // Emoji detection for work context icons
  isWorkContextEmojiIcon = computed<boolean>(() => {
    const wc = this.workContext();
    if (!wc) return false;
    const icon = this.workContextIcon();
    return isSingleEmoji(icon);
  });

  workContextIconColor = computed<string | null>(() => {
    if (this.mode() !== 'work') {
      return null;
    }
    const wc = this.workContext();
    const wcType = this.type();
    if (!wc || !wcType) {
      return null;
    }
    const defaultIcon = this.defaultIcon();
    if (defaultIcon === 'today' || defaultIcon === 'inbox') {
      return null;
    }
    if (wcType === WorkContextType.TAG) {
      const tag = wc as Tag;
      if (tag.color) {
        return tag.color;
      }
    }
    return wc.theme?.primary || null;
  });

  // Emoji detection for presentational icons
  isPresentationalEmojiIcon = computed<boolean>(() => {
    const iconValue = this.icon();
    return iconValue ? isSingleEmoji(iconValue) : false;
  });

  private _generateIconName(svgUrl: string): string {
    const match = svgUrl.match(/bundled-plugins\/([^\/]+)\/([^\/]+\.svg)$/);
    if (match) {
      const pluginId = match[1];
      const fileName = match[2].replace('.svg', '');
      return `plugin-${pluginId}-${fileName}`;
    }
    return svgUrl.replace(/\//g, '_').replace(/\.svg$/, '');
  }

  namedSvgIcon = computed<string | undefined>(() => {
    const svgUrl = this.svgIcon();
    if (!svgUrl) return undefined;

    // If it starts with 'assets/', generate a name and register it
    if (svgUrl.startsWith('assets/')) {
      return this._generateIconName(svgUrl);
    }

    // Otherwise, assume it's already a registered icon name (e.g., for custom plugins)
    return svgUrl;
  });

  // Extract plugin ID from custom plugin icon name (pattern: plugin-${pluginId}-icon)
  customPluginId = computed<string | null>(() => {
    const svgUrl = this.svgIcon();
    if (!svgUrl) return null;

    const match = svgUrl.match(/^plugin-(.+)-icon$/);
    return match ? match[1] : null;
  });

  disableFeature(): void {
    const key = this.featureConfigKey();
    if (!key) return;
    const labelKey = this.label();
    const translatedLabel = labelKey ? this._translateService.instant(labelKey) : '';
    this._navConfigService.disableFeature(key, translatedLabel);
  }
}
