import { T } from '../t.const';

type DesktopPlatform = 'mac' | 'windows' | 'linux';
interface BuiltInFeature {
  label: string;
  description: string;
  platforms?: readonly DesktopPlatform[];
  view?: true;
}

const labels = T.PLUGINS.BUILT_IN;
const details = T.PLUGINS.BUILT_IN.DESCRIPTION;

export type BuiltInFeatureId =
  | 'brain-dump'
  | 'doc-mode'
  | 'yesterday-tasks'
  | 'voice-reminder'
  | 'automations'
  | 'parallel-code'
  | 'app-auto-track'
  | 'procrastination-buster'
  | 'ai-productivity-prompts'
  | 'sync-md';

// These keys are existing plugin IDs and storage namespaces.
/* eslint-disable @typescript-eslint/naming-convention */
export const BUILT_IN_FEATURES: Record<BuiltInFeatureId, BuiltInFeature> = {
  'brain-dump': { label: labels.BRAIN_DUMP, description: details.BRAIN_DUMP },
  'doc-mode': { label: labels.DOC_MODE, description: details.DOC_MODE },
  'yesterday-tasks': {
    label: labels.YESTERDAYS_TASKS,
    description: details.YESTERDAYS_TASKS,
  },
  'voice-reminder': { label: labels.VOICE_REMINDER, description: details.VOICE_REMINDER },
  automations: {
    label: labels.AUTOMATIONS,
    description: details.AUTOMATIONS,
    view: true,
  },
  'parallel-code': {
    label: labels.PARALLEL_CODE,
    description: details.PARALLEL_CODE,
    platforms: ['mac', 'linux'],
  },
  'app-auto-track': {
    label: labels.APP_AUTO_TRACK,
    description: details.APP_AUTO_TRACK,
    platforms: ['mac', 'windows'],
  },
  'procrastination-buster': {
    label: labels.PROCRASTINATION_BUSTER,
    description: details.PROCRASTINATION_BUSTER,
    view: true,
  },
  'ai-productivity-prompts': {
    label: labels.AI_PRODUCTIVITY_PROMPTS,
    description: details.AI_PRODUCTIVITY_PROMPTS,
    view: true,
  },
  'sync-md': {
    label: labels.MARKDOWN_SYNC,
    description: details.MARKDOWN_SYNC,
    platforms: ['mac', 'windows', 'linux'],
    view: true,
  },
};
/* eslint-enable @typescript-eslint/naming-convention */

export const BUILT_IN_FEATURE_GROUPS = {
  capture: ['brain-dump'],
  views: ['doc-mode', 'yesterday-tasks'],
  reminders: ['voice-reminder'],
  taskOptions: ['automations', 'parallel-code'],
  tracking: ['app-auto-track'],
  timeOptions: ['procrastination-buster', 'ai-productivity-prompts'],
  files: ['sync-md'],
} as const satisfies Record<string, readonly BuiltInFeatureId[]>;
