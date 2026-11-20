import { InjectionToken, Signal } from '@angular/core';

export const ASSISTANT_ACCESS_PROJECTS = new InjectionToken<{
  inboxId: string;
  projects: Signal<readonly { id: string; title: string }[]>;
}>('Assistant access projects');
