import { animate, style, transition, trigger } from '@angular/animations';
import {
  ANI_ENTER_TIMING,
  ANI_LEAVE_TIMING,
  ANI_SETTLE_DISTANCE,
} from './animation.const';

// The add task bar: drops in from the top edge it belongs to. Moved, not
// squeezed: scaling one axis would squash the text and icons inside it.
export const blendInOutAnimation = [
  trigger('blendInOut', [
    transition(':enter', [
      style({ opacity: 0, transform: `translateY(-${ANI_SETTLE_DISTANCE})` }),
      animate(ANI_ENTER_TIMING, style({ opacity: 1, transform: 'translateY(0)' })),
    ]),
    transition(':leave', [
      style({ opacity: 1, transform: 'translateY(0)' }),
      animate(
        ANI_LEAVE_TIMING,
        style({ opacity: 0, transform: `translateY(-${ANI_SETTLE_DISTANCE})` }),
      ),
    ]),
  ]),
];
