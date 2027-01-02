import { animate, style } from '@angular/animations';
import { ANI_ENTER_TIMING, ANI_SETTLE_DISTANCE } from './animation.const';

/** New content in the same place: it fades in while rising the last few pixels. */
export const SETTLE_IN_ANI = [
  style({ opacity: 0, transform: `translateY(${ANI_SETTLE_DISTANCE})` }),
  animate(ANI_ENTER_TIMING, style({ opacity: 1, transform: 'translateY(0)' })),
];
