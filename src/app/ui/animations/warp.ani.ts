import { animate, animateChild, style, transition, trigger } from '@angular/animations';
import { ANI_ENTER_TIMING, ANI_LEAVE_TIMING } from './animation.const';

// Full-screen layers only (focus mode): a slight scale says "over everything",
// where a page that takes another page's place just settles (page-settle.ts).
const WARP_SCALE = 'scale(1.04)';

const WARP_IN = [
  style({ opacity: 0, transform: WARP_SCALE }),
  animate(ANI_ENTER_TIMING, style({ opacity: 1, transform: 'scale(1)' })),
  animateChild(),
];

export const warpAnimation = [
  trigger('warp', [
    transition(':enter', WARP_IN),
    transition(':leave', [
      style({ opacity: 1, transform: 'scale(1)' }),
      animate(ANI_LEAVE_TIMING, style({ opacity: 0, transform: WARP_SCALE })),
    ]),
  ]),
];

export const warpInAnimation = [trigger('warpIn', [transition(':enter', WARP_IN)])];
