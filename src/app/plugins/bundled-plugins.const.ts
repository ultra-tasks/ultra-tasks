import { InjectionToken } from '@angular/core';
import { IS_NATIVE_PLATFORM } from '../util/is-native-platform';
import { MS_TODO_OAUTH_CONFIG } from './oauth/ms-todo-import-oauth';

// Each plugin's `id` (from its manifest.json, distinct from the asset path
// here) becomes the entityId prefix for all data it persists via
// `persistDataSynced` — keyed entries land under `<pluginId>:<key>` in IDB,
// the op-log, and on the sync wire. Once a plugin ships, renaming its id
// orphans every user's stored data: there is no automatic re-keying. Treat
// pluginIds as permanent for any plugin that has ever been published.
export const BUNDLED_PLUGIN_PATHS = [
  'assets/bundled-plugins/yesterday-tasks-plugin',
  'assets/bundled-plugins/sync-md',
  'assets/bundled-plugins/api-test-plugin', // Developer and E2E fixture
  'assets/bundled-plugins/procrastination-buster',
  'assets/bundled-plugins/automations',
  'assets/bundled-plugins/github-issue-provider',
  'assets/bundled-plugins/clickup-issue-provider',
  'assets/bundled-plugins/gitea-issue-provider',
  'assets/bundled-plugins/linear-issue-provider',
  'assets/bundled-plugins/trello-issue-provider',
  'assets/bundled-plugins/azure-devops-issue-provider',
  'assets/bundled-plugins/redmine-issue-provider',
  'assets/bundled-plugins/nextcloud-deck-issue-provider',
  'assets/bundled-plugins/brain-dump',
  'assets/bundled-plugins/voice-reminder',
  'assets/bundled-plugins/google-calendar-provider',
  'assets/bundled-plugins/caldav-calendar-provider',
  'assets/bundled-plugins/doc-mode',
  'assets/bundled-plugins/app-auto-track',
  'assets/bundled-plugins/parallel-code',
  'assets/bundled-plugins/ms-todo-import',
].filter(
  (path) => MS_TODO_OAUTH_CONFIG || path !== 'assets/bundled-plugins/ms-todo-import',
);

type BundledPluginPath = (typeof BUNDLED_PLUGIN_PATHS)[number];

// Bundled plugins that cannot work in the Android/iOS apps, so they are neither listed
// nor loaded there; a copy enabled earlier (or via synced metadata) stays dormant.
// ms-todo-import: Microsoft rejects its sign-in token requests from the native WebViews
// (#9546), so its importer button is hidden there and the plugin has no entry point.
const NATIVE_UNSUPPORTED_BUNDLED_PLUGIN_PATHS: ReadonlySet<BundledPluginPath> = new Set([
  'assets/bundled-plugins/ms-todo-import',
]);

export const getBundledPluginPaths = (isNative: boolean): BundledPluginPath[] =>
  BUNDLED_PLUGIN_PATHS.filter(
    (path) => !isNative || !NATIVE_UNSUPPORTED_BUNDLED_PLUGIN_PATHS.has(path),
  );

/** The bundled plugin paths discovered on the current platform, incl. discover-only ones. */
export const PLATFORM_PLUGIN_PATHS = new InjectionToken<readonly string[]>(
  'PLATFORM_PLUGIN_PATHS',
  {
    providedIn: 'root',
    factory: () => [
      ...getBundledPluginPaths(IS_NATIVE_PLATFORM),
      'assets/bundled-plugins/ai-productivity-prompts', // discover-only
    ],
  },
);

// Reserved ids: an uploaded plugin may not reuse a bundled plugin's manifest id (it would
// let unverified code impersonate a built-in — and, with nodeExecution now openable to
// uploaded plugins, claim a bundled dir's "verified built-in" consent dialog in the main
// process, which decides bundled-vs-uploaded by on-disk dir). This set MUST contain the
// manifest id of every entry in BUNDLED_PLUGIN_PATHS; the invariant is guarded by
// electron/bundled-plugin-ids.test.cjs (a filesystem-reading node test, since a browser
// Karma spec cannot read the manifests) so the two lists cannot silently drift again.
export const BUNDLED_PLUGIN_IDS = new Set<string>([
  'ai-productivity-prompts',
  'api-test-plugin',
  'app-auto-track',
  'automations',
  'azure-devops-issue-provider',
  'brain-dump',
  'caldav-calendar-provider',
  'clickup-issue-provider',
  'doc-mode',
  'gitea-issue-provider',
  'github-issue-provider',
  'google-calendar-provider',
  'linear-issue-provider',
  'ms-todo-import',
  'nextcloud-deck-issue-provider',
  'parallel-code',
  'procrastination-buster',
  'redmine-issue-provider',
  'sync-md',
  'ticktick-import',
  'todoist-import',
  'trello-issue-provider',
  'voice-reminder',
  'yesterday-tasks',
]);
