# Ultra Tasks 0.5.0

This release adds a large round of fixes for recurring tasks, reminders, planning and sync, a new import screen with Microsoft To Do, separate connections for assistants, and the first downloads of the Tauri preview.

## What's new since 0.4.0

### Import

- **Settings → Import & export** lists each source with its own steps and shows whether it adds tasks or replaces your data. Restoring a backup asks for confirmation first.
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
- The sync status shows when the app is preparing, transferring, or applying updates.
- The account page has a clearer layout, and you can sign out from there and from the account settings. Signing out keeps the tasks on the device.
- Encrypted data on WebDAV and other file sync is replaced only after the app has synced first.

### Assistants (Electron desktop app)

- Create a separate connection for each assistant and choose which projects and actions it can use. Advanced permissions let it organize tasks and reminders, track time, and archive or restore tasks. Deleting tasks and bulk edits need your approval in the app.
- `ultra-tasks.mcpb` connects Claude Desktop to the app on the same computer. [Setup guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.23-Connect-an-AI-Assistant.md)
- For cloud assistants, run a self-hosted HTTPS relay and the desktop companion. The relay and the assistant provider can see the task data you choose to share. [Assistant access](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/3.01-API.md#assistant-access-mcp)

### Plugin marketplace pilot (Electron desktop app)

- Link a public GitHub release, review its version and declared access, and install it disabled. You approve each update yourself. The public catalog is limited to releases accepted through maintainer review. [Plugin guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.21-Manage-Plugins.md)

### Other changes

- Security updates for attachments, clipboard images and bundled libraries. Anonymized exports also mask custom provider addresses and calendar identifiers.
- Updated translations in 27 languages, faster startup, and the app starts in your system language on first launch.
- On new installs, break reminders are off, the idle dialog appears only while you track a task, and Pomodoro overtime is on. Existing setups keep their values.
- On Android, starting the focus timer again right after stopping it no longer risks a crash.

## Try the Tauri preview

Tauri is a smaller version of the desktop app that we are testing. Electron is still the main desktop app. To try the preview, download the file for your computer whose name starts with `Ultra-Tasks-Tauri-Preview`. It installs as a separate app called **Ultra Tasks Tauri**, next to the Electron app, and does not change your Electron data. To stop, uninstall it and keep using Electron.

| System              | Download ends with                     | Ultra Tasks sync     |
| ------------------- | -------------------------------------- | -------------------- |
| Windows x64         | `Windows-x64.exe`                      | Yes, in account mode |
| Windows ARM64       | `Windows-arm64.exe`                    | Yes, in account mode |
| macOS Apple silicon | `macOS-arm64.dmg`                      | Yes, on macOS 14+    |
| macOS Intel         | `macOS-x64.dmg`                        | Yes, on macOS 14+    |
| Linux x64           | `Linux-x64.AppImage`, `.deb` or `.rpm` | Not yet, local only  |

**Without sync:** open the app. It starts empty. To bring your tasks, export a migration file in Electron under **Settings → Import & export**, then import it in Tauri.

**With Ultra Tasks sync:** close the app, start it once in account mode, and sign in. After that it opens your account whenever you start it normally.

- macOS, in Terminal: `open -a "Ultra Tasks Tauri" --args --account-sync`
- Windows, in PowerShell: `& "$env:LOCALAPPDATA\Ultra Tasks Tauri\ultra-tasks-tauri.exe" --account-sync`

**Not in Tauri yet:** other sync services (WebDAV, Dropbox, OneDrive, Nextcloud and local files), the Microsoft To Do import, the local REST API, idle detection, global shortcuts, taskbar badges and automatic backups. Plugins are unavailable in account mode. [Tauri guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/tauri-desktop-evaluation.md)

## Before you install

Wait for sync to finish. Open **Import & export** in Settings, turn on **Encrypt this export**, and export an **Ultra Tasks backup (.json)**. Keep the file, its passphrase, and your account recovery key somewhere safe.

## Report a problem

[Open an issue](https://github.com/ultra-tasks/ultra-tasks/issues) with the app version, operating system, install type, and steps to reproduce the problem. Remove private data from any logs you attach. Report security issues through the [security policy](https://github.com/ultra-tasks/ultra-tasks/blob/main/SECURITY.md).

## Desktop downloads

- Windows Setup and Portable for x64 and ARM64. These direct-download executables are unsigned, so Windows may show a warning. The Tauri installers are unsigned too.
- macOS DMGs for Intel, Apple silicon, and Universal, plus Intel and Apple silicon ZIPs. The Mac downloads, including Tauri, are signed with a Developer ID and notarized by Apple.
- Linux x64 AppImage, DEB, and RPM.

## Mobile and web

- Android builds are distributed through Google Play Beta and as signed APKs.
- iOS builds are distributed to the private TestFlight group.
- A standalone web archive is available for self-hosting.

Verify direct downloads against `SHA256SUMS.txt`. [Full changelog from 0.4.0](https://github.com/ultra-tasks/ultra-tasks/compare/ultra-tasks-v0.4.0...ultra-tasks-v0.5.0)
