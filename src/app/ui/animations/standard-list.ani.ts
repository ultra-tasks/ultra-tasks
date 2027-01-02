import {
  animate,
  group,
  keyframes,
  query,
  style,
  transition,
  trigger,
} from '@angular/animations';
import { ANI_ENTER_TIMING, ANI_LEAVE_TIMING } from './animation.const';

// All rows move together. They used to start 40ms after one another, which made
// a change of 25 rows (showing done tasks, clearing a filter) take over a second.
// Rows open and close like a drawer, without being scaled down to a dot.
export const STANDARD_LIST_ANI = [
  query(':enter', style({ opacity: 0, height: 0, overflow: 'hidden' }), {
    optional: true,
  }),
  group([
    query(
      ':leave',
      [
        style({ opacity: 1, height: '*', overflow: 'hidden' }),
        animate(ANI_LEAVE_TIMING, style({ opacity: 0, height: 0 })),
      ],
      { optional: true },
    ),
    query(
      ':enter',
      animate(
        ANI_ENTER_TIMING,
        keyframes([
          style({ opacity: 0, height: 0, offset: 0 }),
          style({ opacity: 1, height: '*', offset: 0.99 }),
          style({ height: 'auto', offset: 1.0 }),
        ]),
      ),
      { optional: true },
    ),
  ]),
];

export const standardListAnimation = trigger('standardList', [
  transition(':increment, :decrement', STANDARD_LIST_ANI),
]);
