# Ultra Tasks 0.5.0-beta.1

This opt-in testing release expands desktop assistant access, shows each stage of account sync, and introduces previews of the plugin marketplace and the Tauri desktop app. Export an encrypted backup and keep your account recovery key before upgrading.

## What's new

### Assistant access (Electron desktop app)

- Create separate assistant connections and choose which projects and actions each can access. You can replace or revoke each connection's key independently. Existing assistant keys keep their original permissions.
- Turn on advanced permissions for a named connection to let it organize tasks and reminders, track time, manage recurrence and attachments, or archive and restore tasks. Deleting tasks and bulk edits need your approval in the app.
- Connect local assistants directly. For cloud assistants, run a self-hosted HTTPS relay and the desktop companion. The app and companion must stay open, and the relay and assistant provider can see the task data you choose to share. [Assistant setup guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/3.01-API.md#assistant-access-mcp)

### Accounts and everyday work

- During account sync, the status shows when the app is preparing, transferring, or applying updates.
- On iOS, a remembered account can reopen offline after the system closes the app. After upgrading an older installation, sign in or unlock with your password once to turn this on.
- Find connections by provider in Integrations. Settings gives built-in features their own controls and keeps downloaded plugins in Marketplace.
- On mobile, long project menus scroll, Settings clears the system status bar, and the new-task card stands out while you type. The floating Add task button leaves the inline subtask field clear.
- On desktop, dragging across text in an inline subtask draft selects it.

### Plugin marketplace pilot (Electron desktop app)

- Link a public GitHub release, review its version and declared access, and install it disabled. You approve each update yourself. Linked plugins stay on your own device, separate from the public catalog. ZIP import remains available.
- The public catalog is limited to releases accepted through maintainer review. After you install and turn on a reviewed report, select tasks and choose **Task summaries** in the **Actions** menu to preview and copy its text. [Plugin guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.21-Manage-Plugins.md)

### Privacy and security fixes

- Anonymized exports now mask custom provider addresses such as GitHub Enterprise and CalDAV servers, along with CalDAV calendar and linked event identifiers. Exported logs also hide usernames in `/var/home` paths. Normal backups are unchanged.
- Jira text with unusual markup no longer triggers the slow pattern matching found in two formatting rules.

### Tauri desktop preview

Tauri is a separate, opt-in preview for Windows x64. Standard desktop downloads use Electron. The preview keeps its own profile, starts with sync off, and can import an encrypted Electron migration file. A separate account-sync pilot uses its own profile and protected session storage. [Tauri evaluation guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/tauri-desktop-evaluation.md)

This release incorporates upstream changes from Super Productivity. [Upstream base 25cce3b3](https://github.com/super-productivity/super-productivity/commit/25cce3b318e0609cfd93f55236da70d0917c501b)
