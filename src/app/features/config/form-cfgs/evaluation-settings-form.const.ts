import { ConfigFormSection, EvaluationConfig } from '../global-config.model';
import { T } from '../../../t.const';

export const EVALUATION_SETTINGS_FORM_CFG: ConfigFormSection<EvaluationConfig> = {
  title: T.GCF.EVALUATION.TITLE,
  key: 'evaluation',
  items: [
    {
      key: 'isHideEvaluationSheet',
      type: 'slide-toggle',
      templateOptions: {
        isInverted: true,
        label: T.GCF.EVALUATION.SHOW_EVALUATION_SHEET,
      },
    },
  ],
};
