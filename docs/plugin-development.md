# Ultra Tasks Plugin Development Guide

This is a comprehensive documentation of the Ultra Tasks plugin system, inherited from Super Productivity. This guide covers everything you need to know about creating plugins for Ultra Tasks.

These docs might not always be perfectly up to date. You find the latest typescript interfaces here:
[types.ts](../packages/plugin-api/src/types.ts)

Personally I think the best way to figure out how to write a plugin is to check out the example plugins:

- [yesterday-tasks-plugin](../packages/plugin-dev/yesterday-tasks-plugin)
- [procrastination-buster](../packages/plugin-dev/procrastination-buster)
- [api-test-plugin](../packages/plugin-dev/api-test-plugin)

If you want to build a sophisticated UI there is a boilerplate available for solidjs:
[boilerplate-solid-js](../packages/plugin-dev/boilerplate-solid-js)

---

## Table of Contents

- [Quick Start](#quick-start)
- [Plugin Manifest](#plugin-manifest)
- [Plugin Types](#plugin-types)
- [Available API Methods](#available-api-methods)
- [Best Practices](#best-practices)
- [Security Considerations](#security-considerations)
- [Testing Your Plugin](#testing-your-plugin)

## Quick Start

### 1. Basic Plugin Structure

```
my-plugin/
├── manifest.json      # Plugin metadata (required)
├── plugin.js          # Host-side plugin code (optional for iframe-only plugins)
├── index.html         # UI interface (required when omitting plugin.js; requires iFrame:true in manifest)
└── icon.svg           # Plugin icon (optional)
```

`plugin.js` is required for plugins that need host-side setup at plugin load time,
shortcuts, header buttons, background behavior, or host-side API handlers. A UI-only
iframe plugin can ship only `manifest.json` and `index.html` when the manifest sets
`iFrame: true`.

### 2. Minimal Example

**manifest.json:**

```json
{
  "id": "hello-world",
  "name": "Hello World Plugin",
  "version": "1.0.0",
  "description": "My first Ultra Tasks plugin",
  "manifestVersion": 1,
  "minSupVersion": "14.0.0",
  "hooks": [],
  "permissions": []
}
```

**plugin.js:**

```javascript
console.log('Hello World plugin loaded!');

// Show a notification
PluginAPI.showSnack({
  msg: 'Hello from my plugin!',
  type: 'SUCCESS',
});

// Demo a simple counter
await PluginAPI.setCounter('hello-count', 0);
PluginAPI.registerHeaderButton({
  label: 'Hello (Count: 0)',
  icon: 'waving_hand',
  onClick: async () => {
    const newCount = await PluginAPI.incrementCounter('hello-count');
    PluginAPI.showSnack({
      msg: `Button clicked! Count: ${newCount}`,
      type: 'INFO',
    });
  },
});
```

## Plugin Manifest

### Package a GitHub release for personal linking

Use the same ZIP layout as a manual install, with `manifest.json` and the plugin
entry files at the root. Add the Ultra Tasks compatibility fields to the manifest
for repository installs. An example for the GitHub owner `studio-tools` follows.

```json
{
  "id": "studio-tools.focus-snapshot",
  "name": "Focus Snapshot",
  "version": "0.2.0",
  "manifestVersion": 1,
  "minSupVersion": "19.0.0",
  "hooks": [],
  "permissions": [],
  "ultraTasks": {
    "formatVersion": 1,
    "apiVersion": 1,
    "platforms": ["desktop"]
  }
}
```

- Use the lowercase GitHub owner followed by a dot and a stable plugin ID. Keep that ID across releases so settings remain attached to the plugin.
- Create a stable release tagged `v0.2.0` (or `0.2.0`), matching the manifest version. Attach your built archive with the exact name `plugin.zip`. Use the release body for notes users should review before approval.
- Paste the public repo URL or release URL into **Settings → Marketplace → Installed → Add from repository** in the desktop app. The compatibility check uses `ultraTasks`. The inherited `minSupVersion` is available for legacy ZIP consumers.
- Use a new version for new bytes. The repository flow verifies GitHub’s archive digest and checks repository and owner identity before offering an update. Plugins that declare `nodeExecution` use the manual ZIP flow and its existing system-access consent.

Repository linking is device-local. It installs the selected build disabled and
requires approval for each update. The community listing workflow appears in
[Get Listed in the App](#get-listed-in-the-app).

The `manifest.json` file is required for all plugins and defines the plugin's metadata and configuration.

Use
[`PluginManifest`](../packages/plugin-api/src/types.ts)
as the authoritative field contract. In particular, `hooks` and `permissions`
are required arrays (use `[]` when unused), while `description` is optional.
Do not rely on the installer's deliberately minimal runtime checks to infer the
TypeScript contract.

Of the declared permissions, the app checks only `nodeExecution`, `http`
together with `allowedHosts`, and `deleteProject`. The rest are shown in the
plugin's details but not enforced; see [Security Considerations](#security-considerations).

### Complete Manifest Example

```json
{
  "id": "my-advanced-plugin",
  "name": "My Advanced Plugin",
  "version": "2.1.0",
  "description": "An advanced plugin with UI and hooks",
  "manifestVersion": 1,
  "minSupVersion": "14.0.2",
  "icon": "icon.svg",
  "iFrame": true,
  "sidePanel": false,
  "permissions": ["getTasks", "updateTask"],
  "hooks": ["taskComplete", "taskUpdate", "currentTaskChange"]
}
```

## Plugin Types

### 1. JavaScript Plugins (`plugin.js`)

Pure JavaScript plugins with full API access. **These run in the host app's own
renderer** (via `new Function`), not in a sandbox — plugin code shares the page's
context and can reach privileged host APIs, so only install plugins whose source you
trust (see [Security Considerations](#security-considerations)).

**Use when:**

- For setup background stuff that is to be executed even when the plugin ui (iFrame) is not shown
- For registering and handling keyboard shortcuts
- You want to listen to app hooks/events
- You need programmatic interaction with tasks/projects

**Example:**

```javascript
// Register multiple UI elements
PluginAPI.registerHeaderButton({
  label: 'My Button',
  icon: 'star',
  onClick: async () => {
    const tasks = await PluginAPI.getTasks();
    console.log(`You have ${tasks.length} tasks`);
  },
});

PluginAPI.registerHook(PluginAPI.Hooks.TASK_COMPLETE, (taskId) => {
  console.log(`Task ${taskId} completed!`);
});
```

### 2. HTML/Iframe Plugins (`index.html`)

Plugins that render custom UI in an iframe. The iframe sandbox attribute limits
some browser capabilities, but `allow-same-origin` means it is not a security
boundary from the host app.

**Use when:**

- You need custom UI/visualizations
- You want to display charts, forms, or complex interfaces

Iframe-only plugins do not need a `plugin.js` file if all plugin behavior lives inside
`index.html`. Ultra Tasks automatically adds the default menu or side-panel entry
from the manifest when the plugin is loaded.

**Important:** Iframe plugins are served through `srcdoc` and receive a filtered
Plugin API message bridge as their supported interface. Because the iframe is
same-origin, plugin code can also reach the parent directly; do not treat the
bridge as enforced isolation. Inline CSS, JavaScript, and small assets directly
in `index.html`; arbitrary extra files from the ZIP are not served to the iframe.
External URLs can work when the app/runtime CSP allows them, but they are not part
of the portable plugin contract.

**Example index.html:**

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <title>My Plugin UI</title>

    <!-- CSS must be inlined. Theme variables and UI Kit are injected automatically. -->
    <style>
      body {
        padding: var(--s3);
      }

      .task-list {
        background: var(--card-bg);
        border-radius: var(--card-border-radius);
        padding: var(--s2);
        box-shadow: var(--whiteframe-shadow-2dp);
      }

      .task-item {
        padding: var(--s);
        border-bottom: 1px solid var(--divider-color);
      }
    </style>
  </head>
  <body>
    <h1>My Plugin</h1>
    <div id="content">
      <button id="loadTasks">Load Tasks</button>
      <div
        id="taskList"
        class="task-list"
      ></div>
    </div>

    <!-- JavaScript must be inlined -->
    <script>
      document.getElementById('loadTasks').addEventListener('click', async () => {
        try {
          const tasks = await PluginAPI.getTasks();
          const taskList = document.getElementById('taskList');

          taskList.innerHTML = '<h3>Your Tasks:</h3>';

          tasks.forEach((task) => {
            const taskEl = document.createElement('div');
            taskEl.className = 'task-item';
            taskEl.textContent = task.title;
            taskList.appendChild(taskEl);
          });

          PluginAPI.showSnack({
            msg: `Loaded ${tasks.length} tasks`,
            type: 'SUCCESS',
          });
        } catch (error) {
          console.error('Error loading tasks:', error);
          PluginAPI.showSnack({
            msg: 'Failed to load tasks',
            type: 'ERROR',
          });
        }
      });
    </script>
  </body>
</html>
```

### Theme Variables & UI Kit

Iframe plugins automatically receive:

1. **CSS variables** — All theme variables (colors, spacing, shadows, transitions) are injected as CSS custom properties on `:root`. Use `var(--c-primary)`, `var(--bg)`, `var(--text-color)`, etc.

2. **UI Kit CSS reset** — By default, basic HTML elements (`button`, `input`, `select`, `textarea`, `table`, `a`, `h1`–`h6`, `p`, `code`, `pre`, `hr`, etc.) are styled to match the app's look. This is injected before your plugin's own styles, so your CSS always wins.

   To disable the UI Kit, add `"uiKit": false` to your manifest.

**Button variants:**

- Default `<button>` — Neutral card-background button with border
- `<button class="btn-primary">` — Filled primary-color button (text in the palette's ink for the accent)
- `<button class="btn-outline">` — Transparent button with primary-color border and text, fills on hover

**Card component:**

- `<div class="card">` — Card with background, shadow, rounded corners, and border
- `<div class="card card-clickable">` — Adds hover lift effect and primary border highlight

**Utility classes:**

- `.text-muted` — Muted text color (`var(--text-color-muted)`)
- `.text-primary` — Primary theme color (`var(--c-primary)`)
- `.page-fade` — Fade-in animation (0.3s ease)

**Key CSS variables:**

- `--bg`, `--bg-darker` — Background colors
- `--text-color`, `--text-color-muted` — Text colors
- `--c-primary`, `--c-accent`, `--c-warn` — Theme colors
- `--card-bg`, `--card-shadow`, `--card-border-radius` — Card styling
- `--divider-color` — Border/divider color
- `--s`, `--s1-5`, `--s2`, `--s3`, `--s4`, `--s-half`, `--s-quarter` — Spacing scale
- `--type-title`, `--type-heading`, `--type-body`, `--type-body-strong`, `--type-meta` — Type roles, for the `font` shorthand
- `--r-md`, `--ctl-md`, `--icon-md`, `--icon-lg` — Corner radius, control height and icon sizes
- `--palette-accent-text`, `--palette-accent-ink` — Accent-coloured text, and text on an accent fill
- `--palette-border`, `--palette-separator`, `--focus-ring-color` — Card borders, hairlines between rows, and the focus ring
- `--transition-standard` — Standard transition
- `--font-primary-stack` — App font stack
- `--whiteframe-shadow-1dp` through `--whiteframe-shadow-24dp` — Elevation shadows
- `--is-dark-theme` — `1` if dark theme, `0` if light

## Available API Methods

### Data Operations

#### Tasks

- `getTasks()` - Get all active tasks
- `getArchivedTasks()` - Get archived tasks
- `getCurrentContextTasks()` - Get tasks in current context
- `getSelectedTask()` - Get the task selected in the task detail panel, or `null`
- `getFocusedTask()` - Get the currently focused task row, or `null`. Task-row focus is cleared when focus moves elsewhere, including into iframe side panels; use `getSelectedTask()` for persistent side-panel task context.
- `addTask(task)` - Create a new task. A fixed `id` lets multiple devices create the same task (e.g. on a timer) without duplicates. Use 1–200 letters, digits, hyphens or underscores; reserved object names are invalid.
- `updateTask(taskId, updates)` - Update existing task. Setting `dueDay` adds the task to the end of that day. A scheduled time (`dueWithTime`) takes precedence, so pass `dueWithTime: null` with `dueDay` to plan a timed task for a whole day. A reminder moves with `dueWithTime` and is removed with it, unless you set `remindAt` yourself.
- `deleteTask(taskId)` - Delete a task
- `batchUpdateForProject(request)` - Batch create/update/delete/reorder tasks of one project
- `reorderTasks(taskIds, contextId, contextType)` - Reorder tasks in a project or tag
- `addTaskRepeatCfg(taskId, schedule?)` / `updateTaskRepeatCfg(repeatCfgId, updates)` - Make an existing top-level task repeat, or change its schedule. Without a schedule it repeats daily. Resolves with the repeat config id.
- `startTracking(taskId)` / `stopTracking()` - Start or stop time tracking. Rejects for an unknown or done task, and for a parent whose subtasks are all done.
- `selectTask(taskId)` - Select a task or subtask and open its detail panel, from any view

#### Application State

- `getAppState()` - Get the current application state (read-only; returns `PluginAppState`). An overview of the data returned is the JSON file exported via `Settings > Sync & Backup > Import/Export > Export data`. Example: `const state = await PluginAPI.getAppState();`
- `getDayContext()` - `{ todayStr, startOfNextDayDiffMs }`. `todayStr` is the user's logical day (YYYY-MM-DD): before the configured start of the next day it is still the previous calendar day. Re-read it on `DAY_CHANGE`.
- `reInitData()` - Reload the app's data from storage
- `getActiveWorkContext()` - The active project or tag (Today has the id `TODAY`), or `null` before the initial data load

#### Projects

- `getAllProjects()` - Get all projects
- `addProject(project)` - Create new project
- `updateProject(projectId, updates)` - Update project
- `deleteProject(projectId)` - Delete a project **and the tasks it contains** (backlog and subtasks included), the same cascade the UI's "Delete project" applies. Deleting the Inbox is rejected, and if the deleted project is the active one the app falls back to the Today context.
- `openProject(projectId)` - Navigate to a project's task list. Rejects for an unknown project.

Feature-detect `getDayContext`, `startTracking`, `stopTracking`, `addTaskRepeatCfg` and `openProject` on older hosts.

#### Tags

- `getAllTags()` - Get all tags
- `addTag(tag)` - Create new tag
- `updateTag(tagId, updates)` - Update tag

#### Simple Counters

Simple counters let you track lightweight metrics (e.g., daily clicks or habits) that persist and sync with your data. There are two levels: **basic** (key-value pairs for today's count) and **full model** (full CRUD on `SimpleCounter` entities with date-specific values).

##### Basic Counters

These treat counters as a simple `{ [id: string]: number }` map for today's values (auto-upserts via NgRx).

| Method                                  | Description                                                                      | Example                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `getAllCounters()`                      | Get all counters as `{ [id: string]: number }`                                   | `const counters = await PluginAPI.getAllCounters(); console.log(counters['my-key']);` |
| `getCounter(id)`                        | Get today's value for a counter (returns `null` if unset)                        | `const val = await PluginAPI.getCounter('daily-commits');`                            |
| `setCounter(id, value)`                 | Set today's value (non-negative number; validates id regex `/^[A-Za-z0-9_-]+$/`) | `await PluginAPI.setCounter('daily-commits', 5);`                                     |
| `incrementCounter(id, incrementBy = 1)` | Increment and return new value (floors at 0)                                     | `const newVal = await PluginAPI.incrementCounter('daily-commits', 2);`                |
| `decrementCounter(id, decrementBy = 1)` | Decrement and return new value (floors at 0)                                     | `const newVal = await PluginAPI.decrementCounter('daily-commits');`                   |
| `deleteCounter(id)`                     | Delete the counter                                                               | `await PluginAPI.deleteCounter('daily-commits');`                                     |

**Example:**

```javascript
// Track daily commits
let commits = (await PluginAPI.getCounter('daily-commits')) ?? 0;
await PluginAPI.incrementCounter('daily-commits');
PluginAPI.showSnack({
  msg: `Commits today: ${await PluginAPI.getCounter('daily-commits')}`,
  type: 'INFO',
});
```

##### Full SimpleCounter Model

For advanced use: Full CRUD on counters with metadata (title, enabled state, date-specific values via `countOnDay: { [date: string]: number }`).

| Method                                   | Description                                                                       | Example                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `getAllSimpleCounters()`                 | Get all as `SimpleCounter[]`                                                      | `const all = await PluginAPI.getAllSimpleCounters();`                 |
| `getSimpleCounter(id)`                   | Get one by id (returns `undefined` if not found)                                  | `const counter = await PluginAPI.getSimpleCounter('my-id');`          |
| `updateSimpleCounter(id, updates)`       | Partial update (e.g., `{ title: 'New Title', countOnDay: { '2025-11-17': 10 } }`) | `await PluginAPI.updateSimpleCounter('my-id', { isEnabled: false });` |
| `toggleSimpleCounter(id)`                | Toggle `isOn` state (throws if not found)                                         | `await PluginAPI.toggleSimpleCounter('my-id');`                       |
| `setSimpleCounterEnabled(id, isEnabled)` | Set enabled state                                                                 | `await PluginAPI.setSimpleCounterEnabled('my-id', true);`             |
| `deleteSimpleCounter(id)`                | Delete by id                                                                      | `await PluginAPI.deleteSimpleCounter('my-id');`                       |
| `setSimpleCounterToday(id, value)`       | Set today's value (YYYY-MM-DD)                                                    | `await PluginAPI.setSimpleCounterToday('my-id', 10);`                 |
| `setSimpleCounterDate(id, date, value)`  | Set value for specific date (validates YYYY-MM-DD)                                | `await PluginAPI.setSimpleCounterDate('my-id', '2025-11-16', 5);`     |

**Example:**

```javascript
// Create/update a habit counter
await PluginAPI.updateSimpleCounter('habit-streak', {
  title: 'Daily Streak',
  type: 'ClickCounter',
  isEnabled: true,
  countOnDay: { '2025-11-17': 1 }, // Today's count
});
await PluginAPI.toggleSimpleCounter('habit-streak');
const counter = await PluginAPI.getSimpleCounter('habit-streak');
console.log(`Streak on: ${counter.isOn}`);
```

### UI Operations

#### Notifications

```javascript
// Show snackbar notification
PluginAPI.showSnack({
  msg: 'Operation completed!',
  type: 'SUCCESS', // SUCCESS, ERROR, INFO, WARNING
  ico: 'check', // Optional Material icon
  // Optional action button; the snack then stays visible longer.
  // plugin.js only: functions cannot cross the iframe message boundary.
  action: { label: 'Undo', onClick: () => console.log('Undo clicked') },
});

// System notification
PluginAPI.notify({
  title: 'Task Complete',
  body: 'Great job!',
  ico: 'done',
});
```

#### Dialogs

```javascript
// Open a dialog
const result = await PluginAPI.openDialog({
  title: 'Confirm Action',
  htmlContent: '<p>Are you sure?</p>',
  buttons: [{ label: 'No' }, { label: 'Yes', color: 'primary', raised: true }],
});

if (result === 'Yes') {
  // Continue with the confirmed action
}
```

`openDialog()` resolves with the clicked button label. If the user dismisses
the dialog without clicking a button, it resolves with `undefined`. The legacy
`content`, `okBtnLabel`, and `cancelBtnLabel` fields are still accepted, but new
plugins should use `htmlContent` and `buttons`.

The host sanitizes `htmlContent` before rendering it, rebuilding the markup from
an allowlist. Semantic HTML, native form controls (including their `id`s and
values), `class`, `data-*`, `aria-*`, and inline layout styles are preserved.
Removed are scripts, event-handler attributes, unsafe URLs, inline `<svg>`, and
any `style` attribute containing `url(`, since dialog layout never needs to load
a resource. Elements outside the allowlist are unwrapped, so their text stays
visible while the tag itself is dropped.

Escape untrusted values before interpolating them into the HTML string: the
sanitizer is a safety net for the host, not a substitute for escaping in your
plugin. Use `content` when plain text is sufficient.

#### Views

- `showIndexHtmlAsView()` - Show the plugin's `index.html` as its own view
- `showInWorkContext()` - Show the plugin's `index.html` in place of the task list while a project or Today is the active context; does nothing in other contexts
- `closeWorkContextView()` - Return to the task list

### Translation and Formatting

- `translate(key, params?)` - Translate one of the plugin's own i18n keys (see [PLUGIN_I18N.md](../packages/plugin-dev/PLUGIN_I18N.md))
- `formatDate(date, format)` - Format a date in the app's locale; `format` is `short`, `medium`, `long`, `time` or `datetime`
- `getCurrentLanguage()` - The app's current language code

### Messaging

- `onMessage(handler)` - Handle messages between the plugin's `plugin.js` and its iframe UI

### OAuth Sign-in (plugin.js only)

- `startOAuthFlow(config)` - Start an OAuth sign-in
- `getOAuthToken()` - Read the plugin's stored token
- `clearOAuthToken()` - Remove the stored token

### Registration Methods (plugin.js only)

#### Header Button

```javascript
PluginAPI.registerHeaderButton({
  id: 'my-header-btn', // Optional unique ID
  label: 'Click Me',
  icon: 'star', // Material icon name
  onClick: () => {
    console.log('Header button clicked');
  },
});
```

#### Menu Entry

```javascript
PluginAPI.registerMenuEntry({
  label: 'My Plugin Action',
  icon: 'extension',
  onClick: () => {
    console.log('Menu item clicked');
  },
});
```

#### Task Context Menu Entry

Task context-menu entries can only be registered from host-side `plugin.js` code.
The callback receives only the selected task ID; use the task API to read or
update the task when needed.

```javascript
PluginAPI.registerTaskContextMenuEntry({
  id: 'copy-external-link', // Unique within this plugin
  label: 'Copy external link',
  icon: 'link', // Optional Material icon ligature name (custom SVGs are not supported)
  showFor: ['TASK'], // Optional: TASK, SUBTASK, or both when omitted; [] is invalid
  onClick: ({ taskId }) => {
    console.log('Selected task:', taskId);
  },
});
```

Entries appear under **Plugin actions** in the task's context menu. Labels contain at
most 80 characters; add a short plugin-specific prefix yourself when disambiguation is
needed. Re-registering the same `id` replaces the previous entry, and all entries are
removed when the plugin unloads.

#### Side Panel Button

```javascript
PluginAPI.registerSidePanelButton({
  label: 'My Panel',
  icon: 'dashboard',
  onClick: () => {
    PluginAPI.showIndexHtmlAsView();
  },
});
```

#### Keyboard Shortcut

```javascript
PluginAPI.registerShortcut({
  id: 'my-shortcut', // optional, derived from the label when omitted
  label: 'My Plugin Shortcut',
  onExec: () => {
    console.log('Shortcut triggered');
  },
});

// Removes it again.
PluginAPI.unregisterShortcut('my-shortcut');
```

Plugins do not pick the key combination: the shortcut shows up under **Plugin
Shortcuts** in the keyboard settings, where the user assigns one. The binding is
stored per shortcut id, so keep the id stable across app starts.

#### Hooks

```javascript
// Available hooks
const hooks = {
  TASK_COMPLETE: 'taskComplete',
  TASK_UPDATE: 'taskUpdate',
  TASK_DELETE: 'taskDelete',
  CURRENT_TASK_CHANGE: 'currentTaskChange',
  FINISH_DAY: 'finishDay',
  LANGUAGE_CHANGE: 'languageChange',
  PERSISTED_DATA_CHANGED: 'persistedDataChanged',
  DATA_CHANGED: 'dataChanged',
  DAY_CHANGE: 'dayChange',
  ACTION: 'action',
};
```

`DATA_CHANGED` fires after tasks, projects or tags change from any source,
including remote sync. Use it to refresh views only: it fires on every device,
so writing in response repeats the write on each. `DAY_CHANGE` fires with
`{ todayStr }` when the user's logical day changes.

`PERSISTED_DATA_CHANGED` fires whenever this plugin's persisted data
changes — local writes, remote sync deliveries, and bulk imports —
_after_ the host has finished its initial boot load. The handler
receives no payload; re-call `loadSyncedData(key?)` for any key your
plugin tracks to get fresh data. There is no replay-on-register and no
guaranteed ordering across rapid changes, so handlers must be
idempotent. The typical pattern is: call `loadSyncedData()` once on
plugin init, then subscribe to this hook for subsequent updates.

```javascript
// Register hook listener
PluginAPI.registerHook(PluginAPI.Hooks.TASK_COMPLETE, (taskId) => {
  console.log(`Task ${taskId} completed!`);
});

// Listen to Redux actions
PluginAPI.registerHook(PluginAPI.Hooks.ACTION, (action) => {
  if (action.type === 'ADD_TASK_SUCCESS') {
    console.log('New task added:', action.payload);
    // Bonus: Increment a counter on task add
    PluginAPI.incrementCounter('tasks-added-today');
  }
});
```

### Data Persistence

You can persist data that will also be synced via the `persistDataSynced` and
`loadSyncedData` APIs. Host-side `plugin.js` code can use `localStorage` for
data that should stay local. Iframe plugins should prefer the synced
persistence APIs because direct iframe browser storage is not part of the
portable plugin contract and can vary by runtime.

```javascript
// Save plugin data
await PluginAPI.persistDataSynced(JSON.stringify({ count: 42 }));

// Load saved data
const data = await PluginAPI.loadSyncedData();
console.log(data); // '{ count: 42 }'
```

### Listing synced data keys

`listSyncedDataKeys(prefix?)` returns a sorted snapshot of the calling plugin's
non-empty keys. It excludes the legacy unkeyed entry. The optional prefix is a
literal string, not a pattern or path. Colons and Unicode are preserved without
normalization. Sorting uses JavaScript's default string order, not locale order.

```javascript
if (typeof PluginAPI.listSyncedDataKeys === 'function') {
  const keys = await PluginAPI.listSyncedDataKeys('attachment:task-id:');
  for (const key of keys) {
    const data = await PluginAPI.loadSyncedData(key);
    // A record can disappear between listing and loading it.
    if (data !== null) renderAttachment(JSON.parse(data));
  }
}
```

This works in both `plugin.js` and plugin iframes. It only reads applied
application state, including previously unknown keys received by normal sync.
It does not flush queued writes, wait for compression, trigger sync, or confirm
disk persistence or delivery to another client. `loadSyncedData` can return a
pending local value before a new key appears in this list. An existing key stays
listed while its replacement is pending. Re-read after `persistedDataChanged`.
Feature-detect the method when supporting older hosts.

For example, an attachment plugin can store each attachment's metadata under an
independent key. After sync, a second client needs to discover keys containing
UUIDs it has never seen. `loadSyncedData(key)` requires a known key, and
`persistedDataChanged` does not enumerate keys. Listing the existing records
avoids a shared index blob that concurrent additions could overwrite.

### Secret Storage

For credentials — IMAP/SMTP passwords, API tokens, app passwords — use
`setSecret` / `getSecret` / `deleteSecret`. Secrets are stored **local-only**:
they are never synced, exported, or included in backups, and each plugin can
only read its own keys.

```javascript
// Store a credential (key must be a non-empty string)
await PluginAPI.setSecret('imapPassword', 'app-password-123');

// Read it back when you need to connect
const pw = await PluginAPI.getSecret('imapPassword'); // string | null

// Remove it (e.g. when the user disconnects)
await PluginAPI.deleteSecret('imapPassword');
```

Rules of thumb:

- **Never** put a credential in `persistDataSynced` or in issue-provider
  config — those sync to the server and land in exports/backups. Keep only
  non-secret connection details there (host, port, username, filters) and put
  the password/token in secret storage.
- Secrets are **per-device**: a value set on desktop is not available on mobile,
  so prompt the user to enter the credential on each device. (This matches how
  IMAP app-passwords are typically used anyway.)
- Secrets are stored unencrypted at rest today (the same as plugin OAuth
  tokens); the guarantee is "stays on this device, never synced," not
  hardware-level encryption. Don't store anything you wouldn't accept living in
  the app's local profile.
- All secrets for a plugin are purged automatically when the plugin is
  uninstalled.

#### Secrets in issue-provider plugins

Issue-provider plugins get the same secret API (an issue provider is a normal
plugin that also calls `registerIssueProvider`). Your definition callbacks
(`getHeaders`, `getById`, `searchIssues`, …) run in your plugin's context, so
they can read secrets directly:

```javascript
PluginAPI.registerIssueProvider({
  // Declare only NON-secret fields here — their values are stored in the
  // synced issue-provider config:
  configFields: [
    { key: 'host', type: 'text', label: 'Host' },
    { key: 'username', type: 'text', label: 'Username' },
  ],
  // getHeaders may return a Promise, so read the credential from secret
  // storage instead of from `config`:
  async getHeaders(config) {
    const token = await PluginAPI.getSecret('apiToken');
    return token ? { Authorization: `Bearer ${token}` } : {};
  },
  async getById(issueId, config, http) {
    /* ... http call uses the headers above ... */
  },
  // ...
});
```

The host passes only the synced `config` into these callbacks — there is no
secret parameter, and the declarative `configFields` form always writes to the
synced config. So collect the secret through your own UI (a config dialog
registered via `registerConfigHandler`, or a side panel) and store it with
`setSecret` there; do **not** add the credential as a `configFields` entry.

## Best Practices

### 1. Performance

- **Lazy load resources**: Don't load everything on plugin initialization
- **Be responsive with using resources**: Avoid heavy operations and don't save excessive amounts of data.
- **Keep it lightweight**: Ultra Tasks is not the only app on the users system and your plugin is not the only plugin.

### 2. User Experience

- **Provide feedback**: Show loading states and confirmations
- **Be non-intrusive**: Don't spam notifications
- **Follow the app's design**: Use the injected theme variables and try to keep styles minimal.
- **Respect user preferences**: Check dark mode, and language settings (if possible or stick to english if not)

### 3. Security

- **Request minimal permissions**: Only what you need

### Node.js Script Execution

Plugins with `"permissions": ["nodeExecution"]` can run Node.js scripts in the Electron
desktop app after the user allows the desktop permission prompt.

Both built-in and uploaded (community) plugins may request `nodeExecution`. The grant is
issued by the Electron **main** process after a native consent dialog and is bound to the
plugin id. For uploaded plugins the app cannot verify the manifest, so the dialog flags
the plugin as unverified third-party code with full machine access that Ultra Tasks
cannot sandbox, and defaults to **Deny** — only allow plugins whose source you trust. If
the user denies, the plugin returns to a disabled state; enabling it again reopens the
prompt.

Consent handling differs by plugin type:

- **Uploaded (community) plugins:** consent is remembered **once per plugin** in a
  main-owned, local-only store (`Allow` is not asked again on the next launch). The
  consent is **never synced** — granting on one device does not auto-grant on another;
  the other device prompts afresh on first node use. Consent is automatically cleared
  (forcing a fresh prompt) when you **disable**, **uninstall**, or **re-upload** the
  plugin, so replacing a plugin's code under the same id always re-asks. To revoke access
  without removing the plugin, simply disable it.
- **Built-in plugins** (e.g. `sync-md`) use the same ask-once consent, shown with the
  verified on-disk name. Disabling the plugin clears it.

> **Plugin id constraints (for `nodeExecution`):** the consent grant keys on your
> manifest `id`, so it must be a single safe token — no whitespace, control/bidi
> characters, `:`, path separators (`/`, `\`), and at most 100 characters. Lowercase
> kebab-case is recommended; dots and uppercase are accepted.

> **Security note:** a granted `nodeExecution` plugin can run any program with full
> access to your files and system. The file/IPC channel a plugin uses to talk to a
> companion process is an open local channel — treat any data it reads as untrusted
> input (never `eval`/`require` its contents).

```javascript
const result = await plugin.executeNodeScript({
  script: `
    const os = require('os');
    return os.hostname();
  `,
  timeout: 5000,
});

if (result.success) {
  console.log('Hostname:', result.result);
}
```

**Important — use `plugin.onReady()` for startup calls:**

`executeNodeScript` requires the Electron IPC bridge to be available. On cold boot this
bridge may not be ready when `plugin.js` first runs. Always put `executeNodeScript` calls
(and any other startup init code) inside `plugin.onReady()`:

```javascript
// ❌ May fail on cold boot
const result = await plugin.executeNodeScript({ script: 'return true' });

// ✅ Correct — fires after the bridge is confirmed available
plugin.onReady(async () => {
  const result = await plugin.executeNodeScript({ script: 'return true' });
});
```

`plugin.onReady(fn)` fires after `plugin.js` has fully evaluated **and** the app has
confirmed the Node.js IPC bridge is responding (with automatic retry). If the bridge is
unavailable after retries, an error is shown in the plugin management UI and `onReady` does
not fire.

You can also use `onReady` for any other startup work that should run after the plugin
script has finished setting up its hooks and registrations — not just for `nodeExecution`.

**Iframe plugins:** `PluginAPI.onReady()` is available inside `index.html`. It fires on
the next microtask after the callback is registered — without an IPC bridge ping. This is
fine in practice because iframe plugins are rendered on user navigation (well after host
startup). Iframe API calls still go through the host bridge when they are made;
cold-boot bridge pings are only performed for host-side plugin code.

**Clean up with `plugin.onUnload()`:**

Code-based plugins (`plugin.js`) run directly in the app's renderer. When the plugin is
disabled, reloaded, or uninstalled, the host stops timers created with the plain
`setTimeout`/`setInterval` names and turns further Plugin API calls into no-ops (they
return a promise that never settles). Anything else — `window.setInterval`, event
listeners, `speechSynthesis`, open connections — keeps running until the app is fully
reloaded. Register a teardown callback to clear it yourself:

```javascript
const intervalId = setInterval(doWork, 60000);

plugin.onUnload(() => {
  clearInterval(intervalId);
  // also: removeEventListener, speechSynthesis.cancel(), close connections, …
});
```

The host invokes the callback at the start of plugin teardown. Its synchronous part can
still call the Plugin API (e.g. to persist data) — but don't register new hooks or
listeners from inside it (the plugin is going away; re-registering `onUnload` there is
ignored). The returned promise is **not awaited** — do cleanup and API calls before any
`await`, since teardown continues immediately and API calls made after it are
ignored. Registering again replaces the previous callback, so register once and do all
cleanup there. Errors thrown by the callback are logged and do not block teardown.

Plugins distributed independently of the app should feature-detect it
(`if (plugin.onUnload) { ... }`) — hosts predating the hook don't provide it.

**Iframe plugins:** `onUnload` exists but is a no-op — the host unmounts the iframe on
unload, which takes its timers and listeners with it. Don't rely on it for unload-time
persistence in iframes; persist when the data changes instead.

### 4. Don't spam the logs

`console.logs` should be kept to a minimum.

### 5. Iframe plugins: keep assets self-contained

1. **Prefer self-contained HTML**: inline CSS, JavaScript, and small assets are the
   most portable option for iframe plugins

```html
<!-- Portable: Everything needed by the iframe is in index.html -->
<!DOCTYPE html>
<html>
  <head>
    <style>
      /* All styles here */
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script>
      // All JavaScript here
    </script>
  </body>
</html>
```

## Security Considerations

### Execution model & trust

Plugins are **not** strongly sandboxed from the host — installing a plugin means
trusting its code with your data:

- JavaScript (`plugin.js`) plugins run in the host app's renderer via `new Function`,
  in the same context as the app. They can reach privileged host APIs (including, on
  desktop, `window.ea`).
- Iframe plugins render with the `allow-same-origin` sandbox flag (required so the UI
  paints on the packaged `file://` desktop build). Being same-origin, they can read
  `window.parent.ea` directly, so the `postMessage` bridge is a convenience, not a hard
  security boundary.
- Filesystem/process access on desktop goes through `executeNodeScript()`, which stays
  gated by an explicit main-process consent prompt (`nodeExecution` permission). This is
  the only sanctioned way for a plugin to run native code.
- There is no `window.ea.exec()`: the old IPC that ran arbitrary shell commands via
  `child_process.exec` (reachable by any plugin/iframe/XSS, bypassing the `nodeExecution`
  consent) was removed. Legacy `COMMAND` task attachments no longer execute.

Only install plugins from sources you trust, and read the code first.

### Iframe API Surface

Iframe plugins receive a filtered `window.PluginAPI` object injected into `index.html`.
The iframe can use the injected task/project/tag APIs, dialog and notification APIs,
navigation helpers, persistence helpers, counters, action dispatch, `registerHook()`,
and `registerWorkContextHeaderButton()`. Callback-heavy registration methods such as
`registerHeaderButton()`, `registerMenuEntry()`, `registerTaskContextMenuEntry()`,
`registerSidePanelButton()`, `registerShortcut()`/`unregisterShortcut()`, and
`registerConfigHandler()` must be called from host-side `plugin.js` code. APIs not
injected into the iframe are unavailable, even if they exist on the host-side plugin bridge.

`executeNodeScript()` is proxied through the host bridge for iframe plugins when
the desktop app grants the plugin `nodeExecution` permission.

### Iframe Boundary

- Iframe plugins render with `allow-same-origin` (required so the UI paints on the
  packaged `file://` desktop build; an opaque-origin iframe stays blank — see #8467)
- Because they are same-origin, iframe plugins can read `window.parent.ea` directly;
  the filtered `postMessage` bridge is the intended API, not an enforced boundary
- Remote assets depend on the app/runtime CSP and should not be relied on
- Restoring opaque-origin isolation (serving the renderer from an `app://` scheme) is
  tracked separately

## Testing Your Plugin

### 1. Local Development

1. Build the plugin ZIP and install it from **Settings → Marketplace → Install from a ZIP file**
2. Open DevTools (F12 or Ctrl+Shift+i) to see console logs
3. Use the API Test Plugin as reference

### 2. Debugging Tips

```javascript
// Add debug logging
const DEBUG = true;

function log(...args) {
  if (DEBUG) {
    console.log('[MyPlugin]', ...args);
  }
}

// Test API methods
async function testAPI() {
  log('Testing getTasks...');
  const tasks = await PluginAPI.getTasks();
  log('Tasks:', tasks);

  log('Testing showSnack...');
  PluginAPI.showSnack({
    msg: 'API test successful!',
    type: 'SUCCESS',
  });
}
```

### 3. Common Issues

**Plugin not loading:**

- Check manifest.json syntax
- Verify minSupVersion compatibility
- Look for errors in console

**API methods failing:**

- Check if method is available in current context
- Verify permissions in manifest
- If `executeNodeScript` fails on startup or cold boot, wrap your init code in
  `plugin.onReady(async () => { ... })` — this ensures the Node.js bridge is ready before
  your code runs

**Iframe not displaying:**

- Check that all resources are inlined
- Verify no external dependencies
- Look for CSP violations in console

## Resources

- **Plugin API Types**: [`packages/plugin-api`](../packages/plugin-api) (published upstream as [@super-productivity/plugin-api](https://www.npmjs.com/package/@super-productivity/plugin-api))
- **Plugin Boilerplate**: [boilerplate-solid-js](../packages/plugin-dev/boilerplate-solid-js)
- **Example Plugins**: [plugin-dev](../packages/plugin-dev)
- **Inherited community plugins** — [community-plugins.json](../src/assets/community-plugins.json), used only to offer updates for plugins already installed from it. Discover lists the Marketplace catalog.

## Contributing

If you create a useful plugin, consider:

1. Posting on reddit or GitHub discussions about it
2. [Getting it listed in the app](#get-listed-in-the-app)

### Get Listed in the App

The public Marketplace accepts reports: configuration files without code, which
Ultra Tasks turns into a table or list on every platform. Use the
[Focus Snapshot starter](../packages/plugin-dev/marketplace-examples/focus-snapshot/README.md)
to package your first report. The
[official reports](../packages/plugin-dev/marketplace-examples) next to it show
what the format can do.

Place `manifest.json` and `summary.json` at the root of your public GitHub
repository and include those two files in `plugin.zip`. The manifest uses the
lowercase GitHub owner as the ID prefix, a stable version matching the tag,
`manifestVersion: 1`, and the following public report metadata:

```json
{
  "ultraTasks": {
    "formatVersion": 1,
    "apiVersion": 1,
    "publicCapability": "task-report"
  },
  "hooks": [],
  "permissions": []
}
```

`summary.json` describes the report. Every key is required:

```json
{
  "schemaVersion": 2,
  "heading": "Timesheet",
  "period": "thisWeek",
  "format": "markdown",
  "sections": [
    {
      "title": "By day",
      "tasks": "worked",
      "rows": "day",
      "columns": ["date", "project", "title", "tracked"],
      "layout": "table",
      "totals": true
    }
  ]
}
```

| Key        | Values                                                                                                                                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `period`   | What the report opens with: `today`, `yesterday`, `lastWorkday` (since the last day with activity), `thisWeek`, `lastWeek`, `thisMonth`, `lastMonth`, or `all`. People can pick another one.               |
| `format`   | `markdown`, or `csv` for a report with a single section.                                                                                                                                                   |
| `sections` | One to six. A section's `title` is shown when there is more than one.                                                                                                                                      |
| `tasks`    | `worked` (time tracked in the period), `done` (finished in the period), `all` (either of these), `planned` (not done and due today or earlier), or `open` (not done). The last two ignore the period.      |
| `rows`     | `task`, `project`, or `day` (one row per task and day, only with `worked`).                                                                                                                                |
| `columns`  | In your order, each at most once: `title`, `project`, `tags`, `due`, `done`, `estimate`, `tracked`, and `date` with `day` rows. Include `title`; with `project` rows use `project`, `estimate`, `tracked`. |
| `layout`   | `table` or `list`.                                                                                                                                                                                         |
| `totals`   | Adds up the time columns.                                                                                                                                                                                  |

Headings and titles are up to 120 characters.

Supply a plugin name and description, release notes, and a recognizable SPDX
license at the tagged commit. The build packages both files as committed. The
review workflow compares each archive member against that exact source commit.
The app verifies the published ZIP digest before installation. Ultra Tasks
builds the report locally from the fields above. Notes, attachments, and issue
links are not available to it. The public archive contains configuration data, so
a report has no access to network, credentials, files, or app APIs.

Submit from **Settings → Marketplace → Discover → Submit a release** and finish
creating the review issue on GitHub. In **My submissions**, track the automated
checks and the maintainer's decision. The maintainer verifies authorship or
consent, the license, report scope, and behavior with a clean profile.
When approved, use **Review publication → Publish release** and post the copied
command in the issue using the submitting GitHub account. Every new version
receives a fresh review.

#### Port an upstream plugin

Start with a feature that reports on tasks. For a print or report plugin, extract
its title, columns, and totals into `summary.json`.
Ultra Tasks owns the preview and copy action, while the plugin author owns the
report's layout and wording. Keep the upstream license and attribution and
confirm repository ownership or maintainer permission before submitting.

The public format covers reports. Existing JavaScript plugins
that use broader task access, connectors, native access, custom application
views, or background hooks can still be tested in the personal plugin workflow
when compatible. The starter includes a separate personal ZIP example. Existing
ZIP and repository-linked installations remain in **Installed**, where any
previously listed version update is also managed. Discover uses the reviewed
catalog.

#### Maintainer setup

Deploy the [Marketplace workflow](../.github/workflows/marketplace-releases.yml)
and [issue template](../.github/ISSUE_TEMPLATE/marketplace_release.md) on the
repository's default `main` branch. Enable GitHub Actions and public issues.
Configure the `marketplace-catalog` environment for deployments from `main` and
restrict writes to the `marketplace-catalog` branch to trusted automation. The
first publication creates that branch. The index is `marketplace/catalog-v2.json`;
don't create `catalog.json`, which only 0.5.0 reads.

The app skips catalog entries with a `publicCapability` it doesn't know, so a new
kind of plugin can be added to the same file.

A maintainer other than the submitter records the decision. The exception is an
official plugin in a repository owned by `ultra-tasks`: its submitter may approve
it, and the app labels it **By Ultra Tasks** instead of **Reviewed**. Run **Marketplace releases** in
Actions with the issue number and exact ZIP digest. Select **approve** after
attesting to review, or **changes** and provide feedback. Select **revoke** with
the exact digest and feedback to remove a published release. The catalog records
the revoked digest so the app stops using it after refresh and across
offline restarts. Retest a new release in a clean profile before approving it.

Happy plugin development! 🚀

## Bonus: Vibe Coding your Plugins

### Tips

- Don't test on your real world data! Use a test instance, such as a local development server (see [Run the Development Server](wiki/2.11-Run-the-Development-Server.md)).
- Be as specific as possible
- Outline what APIs your plugin should use
- Test for errors (`Ctrl+Shift+i` opens the console) and iterate until it works. Don't expect that everything works on your first try.
- Read the code! Don't trust it blindly.

### Example

```md
Can you write me a plugin for Ultra Tasks that plays a beep sound every time i click on a header button (You need to add a header button via PluginAPI.registerHeaderButton).

Here are the docs: https://github.com/ac9492/ultra-tasks/blob/main/docs/plugin-development.md

Don't use any PluginAPI methods that are not listed in the guide.

Please give me the output as flat zip file to download.
```
