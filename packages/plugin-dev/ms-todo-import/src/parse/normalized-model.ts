/** Scoped to the importer rather than adding a public plugin API capability. */
export interface MsTodoRepeatSchedule {
  quickSetting:
    | 'DAILY'
    | 'WEEKLY_CURRENT_WEEKDAY'
    | 'MONDAY_TO_FRIDAY'
    | 'MONTHLY_CURRENT_DATE'
    | 'MONTHLY_NTH_WEEKDAY'
    | 'YEARLY_CURRENT_DATE'
    | 'CUSTOM';
  repeatCycle?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  repeatEvery?: number;
  monday?: boolean;
  tuesday?: boolean;
  wednesday?: boolean;
  thursday?: boolean;
  friday?: boolean;
  saturday?: boolean;
  sunday?: boolean;
  repeatUntilDay?: string;
}

/**
 * Normalized intermediate shape between the Microsoft Graph To Do payload and
 * the Super Productivity import plan. Everything lossy is flagged per task so
 * the preview/summary UI can honestly report what will be / was dropped.
 */

export interface MsTodoList {
  extId: string;
  title: string;
  /** the built-in "Tasks" list */
  isDefault: boolean;
  /** the built-in "Flagged email" list — unchecked in the preview by default */
  isFlaggedEmails: boolean;
  /** number of imported values shortened to the parser's safe limits */
  truncatedFieldCount?: number;
}

export interface MsTodoTask {
  extId: string;
  projectExtId: string;
  /** null = task; set = a step (checklist item) imported as sub-task */
  parentExtId: string | null;
  title: string;
  notes: string;
  /** steps only: checked steps are imported as done */
  isDone: boolean;
  categories: string[];
  /** importance `high` (the star) */
  isImportant: boolean;
  /** YYYY-MM-DD; MS To Do due dates have no time */
  dueDay: string | null;
  isRecurring: boolean;
  /**
   * The recurrence as a repeat schedule, when it maps exactly. `notes` then
   * leaves the rule out; `notesWithRule` keeps it for when the repeat cannot
   * be set up.
   */
  repeat: { schedule: MsTodoRepeatSchedule; notesWithRule: string } | null;
  /** The task has a reminder in To Do, imported or not. */
  hasReminder: boolean;
  /** Future non-recurring reminder on the due day (or without a due day). */
  remindAt: number | null;
  hasAttachments: boolean;
  /** number of imported values shortened to the parser's safe limits */
  truncatedFieldCount?: number;
}

export interface MsTodoImportModel {
  projects: MsTodoList[];
  /**
   * In final creation order: per list, tasks each immediately followed by
   * their steps — a parent always precedes its children.
   */
  tasks: MsTodoTask[];
}
