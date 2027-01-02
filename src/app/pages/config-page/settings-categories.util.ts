import { T } from '../../t.const';

export interface SettingsCategory {
  /** The tab the page opens, shared with the `?tab=` deep links. */
  readonly index: number;
  readonly label: string;
  readonly icon: string;
}

// Indices are link targets, not positions: never renumber or reuse one.
export const GENERAL_CATEGORY_INDEX = 0;
export const TASKS_CATEGORY_INDEX = 1;
export const TIME_CATEGORY_INDEX = 2;
export const DATA_CATEGORY_INDEX = 5;
export const APPEARANCE_CATEGORY_INDEX = 6;
export const KEYBOARD_CATEGORY_INDEX = 7;
export const NOTIFICATIONS_CATEGORY_INDEX = 8;

/** Phones only: the version, changelog, logs and privacy policy of the footer. */
export const ABOUT_CATEGORY_INDEX = 10;
export const FEATURES_CATEGORY_INDEX = 11;
export const DESKTOP_CATEGORY_INDEX = 12;

export interface SettingsCategoryContext {
  /** The keyboard form section exists: the Android app removes it. */
  hasKeyboardSections: boolean;
  /** There are settings only the desktop app has. */
  hasDesktopSections: boolean;
  /** Settings is the full-screen drill-down: a phone, or a short window on a touch screen. */
  isDrillDown: boolean;
  /** The primary input is a finger, so a soft keyboard has to fill the key-capture fields. */
  isTouchPrimary: boolean;
}

/**
 * The categories of the Settings window, derived from what the device can show
 * instead of one fixed list (an empty "Keyboard shortcuts" page in the Android
 * app, 60 key-capture fields a soft keyboard cannot fill on a phone).
 *
 * - Keyboard shortcuts: only with a keyboard form section, and not on a
 *   touch-only phone. A tablet keeps it: it may have a hardware keyboard.
 * - Desktop app: only in the desktop app.
 * - About: only where the window's footer is gone (the drill-down), as the way
 *   to the version, changelog, update check, logs and privacy policy.
 */
export const getSettingsCategories = ({
  hasKeyboardSections,
  hasDesktopSections,
  isDrillDown,
  isTouchPrimary,
}: SettingsCategoryContext): SettingsCategory[] => [
  { index: GENERAL_CATEGORY_INDEX, label: T.PS.TABS.GENERAL, icon: 'tune' },
  {
    index: APPEARANCE_CATEGORY_INDEX,
    label: T.PS.REFINEMENT.APPEARANCE,
    icon: 'palette',
  },
  { index: FEATURES_CATEGORY_INDEX, label: T.PS.REGROUP.FEATURES, icon: 'widgets' },
  { index: TASKS_CATEGORY_INDEX, label: T.PS.REDESIGN.TASKS, icon: 'task_alt' },
  { index: TIME_CATEGORY_INDEX, label: T.PS.REDESIGN.TIME, icon: 'timer' },
  {
    index: NOTIFICATIONS_CATEGORY_INDEX,
    label: T.PS.REGROUP.NOTIFICATIONS,
    icon: 'notifications',
  },
  ...(hasKeyboardSections && !(isDrillDown && isTouchPrimary)
    ? [
        {
          index: KEYBOARD_CATEGORY_INDEX,
          label: T.PS.REFINEMENT.KEYBOARD,
          icon: 'keyboard',
        },
      ]
    : []),
  ...(hasDesktopSections
    ? [
        {
          index: DESKTOP_CATEGORY_INDEX,
          label: T.PS.REGROUP.DESKTOP,
          icon: 'desktop_windows',
        },
      ]
    : []),
  { index: DATA_CATEGORY_INDEX, label: T.PS.REFINEMENT.DATA, icon: 'import_export' },
  ...(isDrillDown
    ? [{ index: ABOUT_CATEGORY_INDEX, label: T.PS.REFINEMENT.ABOUT, icon: 'info' }]
    : []),
];
