import { AppDataCompleteLegacy } from '../../imex/sync/sync.model';

export type AllowedDBKeys = keyof AppDataCompleteLegacy | 'SUP_COMPLETE_BACKUP';

// INDEXEDDB
export enum DB {
  BACKUP = 'SUP_COMPLETE_BACKUP',
  // and lots of non hard-coded AppDataComplete keys
}

// REAL LS
export enum LS {
  APP_START_COUNT = 'APP_START_COUNT',
  APP_START_COUNT_LAST_START_DAY = 'APP_START_COUNT_LAST_START_DAY',
  // Epoch ms first observed by SyncSafetyBannerService (seeded once, lazily, on
  // its first run). Used only to tell "used for a while" by wall-clock time for
  // the sync-setup nudge. NOT a true install date: for installs that predate
  // this feature it is seeded at upgrade time, so don't reuse it as one.
  SYNC_SAFETY_FIRST_SEEN = 'SUP_SYNC_SAFETY_FIRST_SEEN',
  RATE_DIALOG_STATE = 'SUP_RATE_DIALOG_STATE',
  // Set on an unhandled error or any detected data damage; read by the rating
  // prompt to hold off for a cooldown after a bad experience. Time only.
  LAST_CRITICAL_ERROR_TIME = 'SUP_LAST_CRITICAL_ERROR_TIME',
  LAST_LOCAL_SYNC_MODEL_CHANGE = 'SUP_LAST_LOCAL_SYNC_MODEL_CHANGE',
  // Epoch ms of the last successful local (auto-)backup write. Recorded by
  // LocalBackupService._backup() only when a platform writer actually wrote (past
  // the meaningful-data and A3 near-empty guards), so it never advances on a
  // skipped/empty/degraded write. Surfaced in Settings so users can see they're
  // protected (#7901).
  LAST_LOCAL_BACKUP = 'SUP_LAST_LOCAL_BACKUP',
  LOCAL_UI_HELPER = 'SUP_UI_HELPER',

  ACTION_LOG = 'SUP_ACTION_LOG',
  ACTION_BEFORE_LAST_ERROR_LOG = 'SUP_LAST_ERROR_ACTION_LOG',
  CHECK_STRAY_PERSISTENCE_BACKUP = 'SUP_CHECK_STRAY_PERSISTENCE_BACKUP',
  IS_PROJECT_LIST_EXPANDED = 'SUP_IS_PROJECT_LIST_EXPANDED',
  IS_TAG_LIST_EXPANDED = 'SUP_IS_TAG_LIST_EXPANDED',

  LAST_NOTE_BANNER_DAY = 'SUP_LAST_NOTE_BANNER_DAY',

  // Set once the user acts on or dismisses the "set up sync to keep your data
  // safe" startup banner, so the nudge is shown at most once ever.
  SYNC_SAFETY_NUDGE_DISMISSED = 'SUP_SYNC_SAFETY_NUDGE_DISMISSED',

  // Set once the "your browser may clear this app's data" warning was shown, so
  // each browser shows it once. Settings › Sync & Backup keeps saying it.
  STORAGE_WARNING_SHOWN = 'SUP_STORAGE_WARNING_SHOWN',

  // Release tag the user already acted on in the desktop "update available"
  // banner, so each new version is announced at most once. Device-local on
  // purpose: other devices run other builds.
  UPDATE_CHECK_DISMISSED_VERSION = 'SUP_UPDATE_CHECK_DISMISSED_VERSION',

  // Startup quotes. The inline script in index.html reads the first two before
  // Angular loads, so their values are repeated there.
  STARTUP_QUOTES = 'SUP_STARTUP_QUOTES',
  STARTUP_QUOTE_HOLD = 'SUP_STARTUP_QUOTE_HOLD',
  STARTUP_QUOTES_LAST_REFRESH = 'SUP_STARTUP_QUOTES_LAST_REFRESH',
  // Text of the quote dismissed in Today, so the next day's quote shows again.
  STARTUP_QUOTE_DISMISSED = 'SUP_STARTUP_QUOTE_DISMISSED',

  // Per-install delay (ms) added to Android due-date notifications so devices
  // don't all hit SuperSync at the same second. Device-local on purpose: the
  // point is that it differs between devices.
  DUE_DATE_NOTIFICATION_OFFSET_MS = 'SUP_DUE_DATE_NOTIFICATION_OFFSET_MS',
  // Epoch ms the iOS reminder-limit notice was last shown (device-local).
  IOS_REMINDER_LIMIT_NOTICE_AT = 'SUP_IOS_REMINDER_LIMIT_NOTICE_AT',

  // Notification ids each mobile reminder effect has armed natively. Native
  // alarms outlive the app, so the next run needs these to cancel alarms for
  // tasks completed or deleted (e.g. via sync) while it was closed.
  MOBILE_ARMED_REMINDER_IDS = 'SUP_MOBILE_ARMED_REMINDER_IDS',
  MOBILE_ARMED_REPEAT_REMINDER_IDS = 'SUP_MOBILE_ARMED_REPEAT_REMINDER_IDS',
  MOBILE_ARMED_DUE_DATE_IDS = 'SUP_MOBILE_ARMED_DUE_DATE_IDS',
  MOBILE_ARMED_DEADLINE_IDS = 'SUP_MOBILE_ARMED_DEADLINE_IDS',

  // Epoch ms until which the "encrypt your SuperSync account" migration banner
  // stays hidden. Set when the user picks "Later" (or opens the flow), so — unlike
  // a permanent dismiss — an unencrypted E2EE-intended account is re-nudged calmly
  // rather than nagged every sync or forgotten forever. Device-local, no telemetry.
  SUPER_SYNC_ENCRYPTION_MIGRATION_SNOOZE_UNTIL = 'SUP_SUPER_SYNC_ENCRYPTION_MIGRATION_SNOOZE_UNTIL',
  // #11671: id of the one rejected SuperSync full-state op this device healed
  // past. Bounds the heal of pre-v20.1.0 misclassified rejections to one per
  // device, so a genuine rejection cannot loop. Device-local.
  SUPER_SYNC_HEALED_REJECTED_FULL_STATE_OP_ID = 'SUP_SUPER_SYNC_HEALED_REJECTED_FULL_STATE_OP_ID',

  SELECTED_TIME_VIEW = 'SELECTED_TIME_VIEW',
  SCHEDULE_IS_CALENDAR_WEEK = 'SUP_SCHEDULE_IS_CALENDAR_WEEK',
  SCHEDULE_WEEK_ROW_HEIGHT = 'SUP_SCHEDULE_WEEK_ROW_HEIGHT',

  CAL_EVENTS_CACHE = 'SUP_CAL_EVENTS_CACHE',
  CALENDER_EVENTS_SKIPPED_TODAY = 'SUP_CALENDER_EVENTS_SKIPPED_TODAY',
  CALENDER_EVENTS_LAST_SKIP_DAY = 'SUP_CALENDER_EVENTS_LAST_SKIP_DAY',
  HIDDEN_CALENDAR_EVENT_IDS = 'SUP_HIDDEN_CALENDAR_EVENT_IDS',
  HIDDEN_CALENDAR_PROVIDER_IDS = 'SUP_HIDDEN_CALENDAR_PROVIDER_IDS',
  // Ids of calendar providers whose last fetch failed, kept across restarts so a
  // broken calendar is reported once and not on every app start. Device-local.
  CAL_PROVIDER_FAILING_IDS = 'SUP_CAL_PROVIDER_FAILING_IDS',

  ISSUE_SEARCH_CACHE = 'SUP_ISSUE_SEARCH_CACHE',

  // NOTE: key is different, but we keep it to avoid showing it again
  IS_SKIP_TOUR = 'SUP_IS_SHOW_TOUR',

  // Historic name (the old preset screen): now set once the first real task is
  // added, so a reload after that does not start onboarding over.
  ONBOARDING_PRESET_DONE = 'SUP_ONBOARDING_PRESET_DONE',
  ONBOARDING_HINTS_DONE = 'SUP_ONBOARDING_HINTS_DONE',
  FIRST_RUN_SETUP_DONE = 'ULTRA_FIRST_RUN_SETUP_DONE',
  // Upcoming's unscheduled-tasks panel (device-local presentation, never synced):
  // whether it is open, and which project it is filtered to ('ALL' or a project id).
  PLANNER_UNSCHEDULED_OPEN = 'ULTRA_PLANNER_UNSCHEDULED_OPEN',
  PLANNER_UNSCHEDULED_FILTER = 'ULTRA_PLANNER_UNSCHEDULED_FILTER',
  // Quick tour (device-local, never synced): the running step and its task, so
  // a reload resumes it. Removed once the tour ends.
  QUICK_TOUR_STATE = 'SUP_QUICK_TOUR_STATE',

  LAST_FULLSCREEN_EDIT_VIEW_MODE = 'SUP_LAST_FULLSCREEN_EDIT_VIEW_MODE',

  // Remembers the last-used idle-dialog mode so it pre-selects next time
  LAST_IDLE_DIALOG_MODE = 'SUP_LAST_IDLE_DIALOG_MODE',

  WEB_APP_INSTALL = 'WEB_APP_INSTALL',

  IS_ADD_TO_BOTTOM = 'SUP_IS_ADD_TO_BOTTOM',

  FOCUS_MODE_MODE = 'FOCUS_MODE_MODE',
  LAST_COUNTDOWN_DURATION = 'LAST_COUNTDOWN_DURATION',
  FOCUS_MODE_SESSION = 'FOCUS_MODE_SESSION',

  DARK_MODE = 'DARK_MODE',
  CUSTOM_THEME = 'CUSTOM_THEME',
  COLOR_PALETTE = 'SUP_COLOR_PALETTE',

  SELECTED_BOARD = 'SELECTED_BOARD',
  // Per-project layout choice (list/calendar/...). Device-local presentation
  // preference, never synced; the project id is appended: `${LS.PROJECT_LAYOUT}:${id}`.
  PROJECT_LAYOUT = 'SUP_PROJECT_LAYOUT',
  DONE_TASKS_HIDDEN = 'DONE_TASKS_HIDDEN',
  // Id of the seeded example task, or 'true' (older installs, or tasks
  // that already existed). Device-local.
  EXAMPLE_TASKS_CREATED = 'SUP_EXAMPLE_TASKS_CREATED',
  LATER_TODAY_TASKS_HIDDEN = 'LATER_TODAY_TASKS_HIDDEN',
  OVERDUE_TASKS_HIDDEN = 'OVERDUE_TASKS_HIDDEN',
  REPEAT_CFGS_HIDDEN = 'REPEAT_CFGS_HIDDEN',
  PLAINSPACE_CLAIM_POOL_HIDDEN = 'PLAINSPACE_CLAIM_POOL_HIDDEN',
  // Plainspace account/identity — local-only, never synced (device identity).
  PLAINSPACE_ACCOUNT = 'SUP_PLAINSPACE_ACCOUNT',
  // Recently deleted trash — device-local, never synced.
  RECENTLY_DELETED_EMPTIED_AT = 'SUP_RECENTLY_DELETED_EMPTIED_AT',

  // Magic side nav
  NAV_SIDEBAR_EXPANDED = 'SUP_NAV_SIDEBAR_EXPANDED',
  NAV_SIDEBAR_WIDTH = 'SUP_NAV_SIDEBAR_WIDTH',
  // The one first-use line in the phone drawer (row menus open on a long press).
  // Device-local, never synced.
  NAV_ROW_MENU_HINT_SEEN = 'SUP_NAV_ROW_MENU_HINT_SEEN',
  RIGHT_PANEL_WIDTH = 'SUP_RIGHT_PANEL_WIDTH',

  // Task view customizer
  TASK_VIEW_CUSTOMIZER_BY_CONTEXT = 'SUP_TASK_VIEW_CUSTOMIZER_BY_CONTEXT',

  // Tracked work sessions not yet added to the calendar. Device-local, never
  // synced: only the device that tracked the time adds the event.
  WORK_SESSION_LOG = 'SUP_WORK_SESSION_LOG',
}

// Prefix for device-local, never-synced note drafts (see LocalDraftService).
// Full key: `${LS_LOCAL_DRAFT_PREFIX}${entityType}:${entityId}`.
export const LS_LOCAL_DRAFT_PREFIX = 'SUP_LOCAL_DRAFT_';

// SESSION STORAGE
export enum SS {
  NOTE_TMP = 'NOTE_TMP_EDIT',
  PROJECT_TMP = 'PROJECT_TMP_EDIT',
  JIRA_WONKY_COOKIE = 'JIRA_WONKY_COOKIE',
  TODO_TMP = 'TODO_TMP_EDIT',
  ADD_TASK_BAR_TXT = 'ADD_TASK_BAR_TXT',
  ADD_TASK_BAR_NOTE = 'ADD_TASK_BAR_NOTE',
}

// LEGACY KEYS
export const DB_LEGACY_PROJECT_PREFIX = 'SUP_P_';
