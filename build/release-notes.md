# Ultra Tasks 0.5.0-beta.2

This testing release comes before the final 0.5.0. Export an encrypted backup and keep your account recovery key before upgrading.

## What's new since beta 1

### Import

- **Settings → Import & export** now lists each source with its own steps and shows whether it adds tasks or replaces your data. Restoring a backup asks for confirmation first.
- Import from Microsoft To Do by signing in with your Microsoft account. The app asks for read access to your tasks only. Available in the Electron desktop app.

### Recurring tasks

- A weekly task that you complete no longer comes back when another device adds its own copy.
- Complete a future occurrence early, separate one date from the series, repeat deadlines, and keep notes on a single occurrence apart from the notes for the series.
- Search finds a recurring task while no copy is open. The Recurring tasks panel shows the next dates.

### Planning, calendar and focus

- Tasks land where you drop them in the planner, and times after midnight count toward the right day when you use a later day start.
- CalDAV and Google Calendar connections can also add all-day tasks and your tracked time as events. Both options are off by default.
- Duplicate a project with its recurring tasks. Paste images into the Add task bar.
- On desktop, the app can start when you log in, ring until you act on a reminder, and come to the front when a focus session ends. All three are off by default.

### Sync and account

- Many cases where two devices change the same task, list or day now keep both changes.
- The account page has a clearer layout, and you can sign out from there and from the account settings. Signing out keeps the tasks on the device.
- Encrypted data on WebDAV and other file sync is replaced only after the app has synced first.

### Assistants (MCP)

- The release now includes `ultra-tasks.mcpb`, an extension that connects Claude Desktop to the app on the same computer. [Setup guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.23-Connect-an-AI-Assistant.md)

### Other changes

- Security updates for attachments, clipboard images and bundled libraries.
- Updated translations in 27 languages, faster startup, and the app starts in your system language on first launch.
- On new installs, break reminders are off, the idle dialog appears only while you track a task, and Pomodoro overtime is on. Existing setups keep their values.
- On Android, starting the focus timer again right after stopping it no longer risks a crash.

Beta 1 introduced separate assistant connections with their own permissions, visible sync stages and the plugin marketplace pilot. [Beta 1 release notes](https://github.com/ultra-tasks/ultra-tasks/releases/tag/ultra-tasks-v0.5.0-beta.1)

This release incorporates upstream changes from Super Productivity. [Upstream base 25cce3b3](https://github.com/super-productivity/super-productivity/commit/25cce3b318e0609cfd93f55236da70d0917c501b), plus selected later changes listed in the [upstream audit](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/maintenance/upstream-audit-2026-12.md).
