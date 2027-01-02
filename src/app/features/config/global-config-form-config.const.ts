import { MISC_SETTINGS_FORM_CFG } from './form-cfgs/misc-settings-form.const';
import { APP_FEATURES_FORM_CFG } from './form-cfgs/app-features-form.const';
import { KEYBOARD_SETTINGS_FORM_CFG } from './form-cfgs/keyboard-form.const';
import {
  ConfigFormConfig,
  ConfigFormSection,
  GenericConfigFormSection,
} from './global-config.model';
import { T } from '../../t.const';
import { ASSISTANT_ACCESS_SETTING_ID } from './settings-form.util';
import { IDLE_FORM_CFG } from './form-cfgs/idle-form.const';
import { TAKE_A_BREAK_FORM_CFG } from './form-cfgs/take-a-break-form.const';
import { IMEX_FORM } from './form-cfgs/imex-form.const';
import { LANGUAGE_SELECTION_FORM_FORM } from './form-cfgs/language-selection-form.const';
import { EVALUATION_SETTINGS_FORM_CFG } from './form-cfgs/evaluation-settings-form.const';
import { TIME_TRACKING_FORM_CFG } from './form-cfgs/time-tracking-form.const';
import { IS_ELECTRON } from '../../app.constants';
import { IS_ANDROID_WEB_VIEW } from '../../util/is-android-web-view';
import { SCHEDULE_FORM_CFG } from './form-cfgs/schedule-form.const';
import { FOCUS_MODE_FORM_CFG } from './form-cfgs/focus-mode-form.const';
import { FOCUS_MODE_LOCAL_FORM_CFG } from './form-cfgs/focus-mode-local-form.const';
import { IS_NATIVE_PLATFORM } from '../../util/is-native-platform';
import { IS_MOBILE } from '../../util/is-mobile';
import { IS_IOS } from '../../util/is-ios';
import { REMINDER_FORM_CFG } from './form-cfgs/reminder-form.const';
import { SHORT_SYNTAX_FORM_CFG } from './form-cfgs/short-syntax-form.const';
import { CLIPBOARD_IMAGES_FORM } from './form-cfgs/clipboard-images-form.const';
import { TASKS_SETTINGS_FORM_CFG } from './form-cfgs/tasks-settings-form.const';
import { TASK_WIDGET_FORM_CFG } from './form-cfgs/task-widget-form.const';

/** What decides whether a settings section exists on this device. */
export interface ConfigSectionPlatform {
  isElectron: boolean;
  isAndroidApp: boolean;
  /** A phone or tablet: the browser on it, or the iOS or Android app. */
  isMobile: boolean;
}

export const isConfigSectionAvailable = (
  cfg: Pick<
    ConfigFormSection<unknown>,
    'isElectronOnly' | 'isHideForAndroidApp' | 'isHideForMobile'
  >,
  platform: ConfigSectionPlatform,
): boolean =>
  (platform.isElectron || !cfg.isElectronOnly) &&
  !(platform.isAndroidApp && cfg.isHideForAndroidApp) &&
  !(platform.isMobile && cfg.isHideForMobile);

const filterGlobalConfigForm = (cfg: ConfigFormSection<any>): boolean =>
  isConfigSectionAvailable(cfg, {
    isElectron: IS_ELECTRON,
    isAndroidApp: IS_ANDROID_WEB_VIEW,
    // Never the desktop app: a Mac reports touch events and would pass as an iPad.
    isMobile: !IS_ELECTRON && (IS_MOBILE || IS_IOS || IS_NATIVE_PLATFORM),
  });

/** What names a section in links, search and the DOM: a part's own id, or the slice key. */
export const getSectionId = (
  section: Pick<GenericConfigFormSection, 'id' | 'key'>,
): string => section.id ?? section.key;

interface SectionPart {
  id: string;
  title: string;
  help?: string;
  /** Field keys, or the `id` or `type` of a field without a key. */
  fields: readonly string[];
}

/**
 * Presentation only: shows the fields of one config slice as several sections, so
 * settings can sit by topic instead of by where they are stored. Every part keeps
 * the slice's key, model and save path. The first section returned keeps the
 * slice's own title and every field no part claims, so a new field is never lost.
 */
export const splitSection = <M>(
  cfg: ConfigFormSection<M>,
  parts: readonly SectionPart[],
): [ConfigFormSection<M>, ...ConfigFormSection<M>[]] => {
  const items = cfg.items ?? [];
  const isIn = (part: SectionPart, item: (typeof items)[number]): boolean =>
    part.fields.includes(String(item.key ?? item.id ?? item.type));
  return [
    { ...cfg, items: items.filter((item) => !parts.some((part) => isIn(part, item))) },
    ...parts.map((part) => ({
      ...cfg,
      id: part.id,
      title: part.title,
      help: part.help,
      items: items.filter((item) => isIn(part, item)),
    })),
  ];
};

const [STARTUP_SECTION, INTERFACE_SECTION, WINDOW_SECTION, LOCAL_ACCESS_SECTION] =
  splitSection(MISC_SETTINGS_FORM_CFG, [
    {
      id: 'interface',
      title: T.PS.REGROUP.INTERFACE,
      fields: [
        'isHideNavTaskCount',
        'isDisableAnimations',
        'isDisableCelebration',
        'isVerticalActionBar',
      ],
    },
    {
      id: 'window',
      title: T.PS.REGROUP.WINDOW,
      fields: [
        'isMinimizeToTray',
        'isTrayShowCurrentCountdown',
        'isShowDueTaskBadge',
        'isUseCustomWindowTitleBar',
      ],
    },
    {
      id: 'localAccess',
      title: T.PS.REGROUP.LOCAL_ACCESS,
      fields: ['local-rest-api-settings', ASSISTANT_ACCESS_SETTING_ID],
    },
  ]);

const [TASKS_SECTION, TRAY_TASK_SECTION] = splitSection(TASKS_SETTINGS_FORM_CFG, [
  { id: 'trayTask', title: T.PS.REGROUP.TRAY_TASK, fields: ['isTrayShowCurrent'] },
]);

const [TIME_TRACKING_SECTION, TRACKING_ALERTS_SECTION] = splitSection(
  TIME_TRACKING_FORM_CFG,
  [
    {
      id: 'trackingAlerts',
      title: T.PS.REGROUP.TRACKING_ALERTS,
      help: T.GCF.TIME_TRACKING.HELP,
      fields: [
        'isNotifyWhenTimeEstimateExceeded',
        'isTrackingReminderEnabled',
        'isTrackingReminderShowOnMobile',
        'isTrackingReminderNotify',
        'isTrackingReminderFocusWindow',
        'trackingReminderMinTime',
      ],
    },
  ],
);

/** A part whose fields all need another platform has nothing to show. */
const hasContent = (section: ConfigFormSection<any>): boolean =>
  !!section.customSection || !!section.items?.length;

const available = (sections: ConfigFormSection<any>[]): ConfigFormConfig =>
  sections.filter(filterGlobalConfigForm).filter(hasContent);

// Presentation grouping preserves the stored section keys and platform availability.
export const GLOBAL_GENERAL_FORM_CONFIG: ConfigFormConfig = available([
  LANGUAGE_SELECTION_FORM_FORM,
  STARTUP_SECTION,
]);

export const GLOBAL_FEATURES_FORM_CONFIG: ConfigFormConfig = available([
  APP_FEATURES_FORM_CFG,
]);

export const GLOBAL_APPEARANCE_FORM_CONFIG: ConfigFormConfig = available([
  INTERFACE_SECTION,
]);

export const GLOBAL_TASKS_FORM_CONFIG: ConfigFormConfig = available([
  TASKS_SECTION,
  SHORT_SYNTAX_FORM_CFG,
  SCHEDULE_FORM_CFG,
]);

export const GLOBAL_TIME_FORM_CONFIG: ConfigFormConfig = available([
  TIME_TRACKING_SECTION,
  IDLE_FORM_CFG,
  FOCUS_MODE_FORM_CFG,
  ...(IS_NATIVE_PLATFORM ? [] : [FOCUS_MODE_LOCAL_FORM_CFG]),
  EVALUATION_SETTINGS_FORM_CFG,
]);

/** Everything that interrupts you, in one place. The sounds follow on the page. */
export const GLOBAL_NOTIFICATIONS_FORM_CONFIG: ConfigFormConfig = available([
  REMINDER_FORM_CFG,
  TRACKING_ALERTS_SECTION,
  TAKE_A_BREAK_FORM_CFG,
]);

export const GLOBAL_KEYBOARD_FORM_CONFIG: ConfigFormConfig = available([
  KEYBOARD_SETTINGS_FORM_CFG,
]);

export const GLOBAL_DESKTOP_FORM_CONFIG: ConfigFormConfig = available([
  WINDOW_SECTION,
  TRAY_TASK_SECTION,
  TASK_WIDGET_FORM_CFG,
  LOCAL_ACCESS_SECTION,
]);

export const GLOBAL_DATA_FORM_CONFIG: ConfigFormConfig = available([
  // NOTE: the backup form is added dynamically due to async prop required
  IMEX_FORM,
  CLIPBOARD_IMAGES_FORM,
]);
