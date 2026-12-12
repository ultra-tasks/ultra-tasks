import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormlyFieldConfig } from '@ngx-formly/core';
import { FieldType } from '@ngx-formly/material';
import { AssistantAccessSettingsComponent } from './formly-assistant-access-settings.component';

@Component({
  selector: 'formly-assistant-access-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AssistantAccessSettingsComponent],
  host: {
    tabindex: '-1',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '(focus)': 'hasFocus.set(true)',
    // eslint-disable-next-line @typescript-eslint/naming-convention
    '(blur)': 'hasFocus.set(false)',
  },
  styles: ':host { display: block; }',
  template: `
    @defer (on immediate) {
      <assistant-access-settings [focusWhenReady]="hasFocus()" />
    }
  `,
})
export class FormlyAssistantAccessFieldComponent extends FieldType<FormlyFieldConfig> {
  readonly hasFocus = signal(false);
}
