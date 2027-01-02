import { isMotionOff } from '../../util/prefers-reduced-motion';
import {
  ANI_ENTER_TIMING_,
  ANI_SETTLE_DISTANCE,
  TRANSITION_DURATION_ENTER,
} from './animation.const';

const PAGE_SETTLE_ID = 'page-settle';

/** How long a page takes to settle, for code that waits for it. */
export const PAGE_SETTLE_MS = parseInt(TRANSITION_DURATION_ENTER, 10);

/**
 * Fades a page in while it rises the last few pixels. The page before it is
 * already gone, so two pages are never on top of each other.
 *
 * Plain Web Animations rather than an Angular route trigger: a trigger around
 * the page makes Angular hold back every animation inside it and discard them
 * when the page is done, and discarding painted one frame of the list in its
 * start state (rows blank or 8px taller) at the end of each switch.
 */
export const settlePage = (pageEl: HTMLElement): void => {
  if (isMotionOff() || typeof pageEl.animate !== 'function') {
    return;
  }
  // A switch during a switch starts over instead of stacking two fades.
  pageEl.getAnimations().forEach((animation) => {
    if (animation.id === PAGE_SETTLE_ID) animation.cancel();
  });
  pageEl.animate(
    [
      { opacity: 0, transform: `translateY(${ANI_SETTLE_DISTANCE})` },
      { opacity: 1, transform: 'none' },
    ],
    { id: PAGE_SETTLE_ID, duration: PAGE_SETTLE_MS, easing: ANI_ENTER_TIMING_ },
  );
};
