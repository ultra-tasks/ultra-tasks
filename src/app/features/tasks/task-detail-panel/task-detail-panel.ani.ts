import { transition, trigger } from '@angular/animations';
import { SETTLE_IN_ANI } from '../../../ui/animations/settle.ani';

export const taskDetailPanelTaskChangeAnimation = trigger('taskDetailPanelTaskChange', [
  transition('disabled => disabled', []),
  transition('* => disabled', []),
  transition('disabled => *', []),
  transition('* <=> *', SETTLE_IN_ANI),
  transition(':enter', []),
]);
