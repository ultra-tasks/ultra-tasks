import { getDbDateStr, isDBDateStr } from '../../util/get-db-date-str';
import { getNextCopyDay } from './get-repeat-cfg-rows.util';
import { TaskRepeatCfg } from './task-repeat-cfg.model';
import { dateStrToUtcDate } from '../../util/date-str-to-utc-date';
import { getNewestPossibleDueDate } from './store/get-newest-possible-due-date.util';

/**
 * Whether this day of a series can be finished early: a future day, as today
 * and past days already have their copy.
 *
 * After completion only the next date is real, the ones behind it move with
 * every completion. There, an open copy is the one to complete, and once
 * today's copy is done the count already starts from today.
 */
export const isRepeatDayCompletable = (
  cfg: TaskRepeatCfg,
  day: string | undefined,
  todayStr: string,
  hasOpenCopy: boolean,
): boolean => {
  if (
    !day ||
    !isDBDateStr(day) ||
    day <= todayStr ||
    cfg.isPaused ||
    cfg.deletedInstanceDates?.includes(day) ||
    (cfg.repeatUntilDay && day > cfg.repeatUntilDay)
  ) {
    return false;
  }
  if (cfg.repeatFromCompletionDate) {
    return (
      !hasOpenCopy &&
      cfg.lastTaskCreationDay !== todayStr &&
      day === getNextCopyDay(cfg, todayStr, hasOpenCopy)
    );
  }
  // Guard stale callers too: a future date must still be a real occurrence.
  const candidate = getNewestPossibleDueDate(cfg, dateStrToUtcDate(day));
  return !!candidate && getDbDateStr(candidate) === day;
};
