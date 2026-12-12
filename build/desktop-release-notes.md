# Ultra Tasks 0.5.0-beta.1

This opt-in testing release expands desktop assistant access, shows each stage of account sync, and introduces previews of the plugin marketplace and the Tauri desktop app. Ultra Tasks 0.4.0 remains the stable release. Follow the backup steps below before installing the beta.

## What's new

### Assistant access (Electron desktop app)

- Create separate assistant connections and choose which projects and actions each can access. You can replace or revoke each connection's key independently. Existing assistant keys keep their original permissions.
- Turn on advanced permissions for a named connection to let it organize tasks and reminders, track time, manage recurrence and attachments, or archive and restore tasks. Deleting tasks and bulk edits need your approval in the app.
- Connect local assistants directly. For cloud assistants, run a self-hosted HTTPS relay and the desktop companion. The app and companion must stay open, and the relay and assistant provider can see the task data you choose to share. [Assistant setup guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/3.01-API.md#assistant-access-mcp)

### Accounts and everyday work

- During account sync, the status shows when the app is preparing, transferring, or applying updates.
- Find connections by provider in Integrations. Settings gives built-in features their own controls and keeps downloaded plugins in Marketplace.
- On mobile, long project menus scroll, Settings clears the system status bar, and the new-task card stands out while you type. The floating Add task button leaves the inline subtask field clear.
- On desktop, dragging across text in an inline subtask draft selects it.

### Plugin marketplace pilot (Electron desktop app)

- Link a public GitHub release, review its version and declared access, and install it disabled. You approve each update yourself. Linked plugins stay on your own device, separate from the public catalog. ZIP import remains available.
- The public catalog is limited to releases accepted through maintainer review. After you install and turn on a reviewed report, select tasks and choose **Task summaries** in the **Actions** menu to preview and copy its text. [Plugin guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.21-Manage-Plugins.md)

### Privacy and security fixes

- Anonymized exports now mask custom provider addresses such as GitHub Enterprise and CalDAV servers, along with CalDAV calendar and linked event identifiers. Exported logs also hide usernames in `/var/home` paths. Normal backups are unchanged.
- Jira text with unusual markup no longer triggers the slow pattern matching found in two formatting rules.

## Tauri desktop preview (Windows x64)

Tauri is a separate, opt-in app. Standard desktop downloads use Electron. The preview installs as **Ultra Tasks Tauri**, keeps its own profile, and starts with sync off. It can import an encrypted migration file exported from Electron.

- **Account pilot:** start the preview with `--account-sync` to test account sync in another separate profile with Windows-protected session storage. Plugins are unavailable in this mode.
- **Electron only:** assistant access, the local REST API, repository plugin installs, plugins that run Node.js, idle detection, global shortcuts, taskbar badges, and automatic backups.
- **Not included in a migration:** account sessions, active sync settings, provider and plugin credentials stored on the device, and attachments that Electron stores as files. Issue connections and imported plugins start disabled. The encrypted file can still contain older issue credentials, so keep it private.

[Tauri evaluation guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/tauri-desktop-evaluation.md)

## Before you install

1. Wait for sync to finish. Open **Import & export** in Settings, turn on **Encrypt this export**, and export an **Ultra Tasks backup (.json)**. Keep the file, its passphrase, and your account recovery key somewhere safe.
2. Keep your 0.4.0 installer. If you try Tauri, keep the original Electron app and profile too.

## Return to 0.4.0

- **Electron:** export another encrypted backup first so you keep changes made in the beta. Restoring a backup replaces the data in the app and, if sync is on, can replace it on your other devices too. Turn sync off before restoring your pre-beta backup, and compare the data before you turn it back on.
- **Tauri:** quit Tauri and open the original Electron profile. Changes made in the local trial stay there, so export them first if you need them. In the account pilot, wait for **Up to date** before closing Tauri.

## Report a problem

[Open an issue](https://github.com/ultra-tasks/ultra-tasks/issues) with the app version, operating system, install type, and steps to reproduce the problem. Remove private data from any logs you attach. Report security issues through the [security policy](https://github.com/ultra-tasks/ultra-tasks/blob/main/SECURITY.md).

## Desktop downloads

- Windows Setup and Portable for x64 and ARM64. These direct-download executables are unsigned.
- macOS DMGs for Intel, Apple silicon, and Universal, plus Intel and Apple silicon ZIPs. The desktop release workflow verifies Developer ID signing and notarization before publication.
- Linux x64 AppImage, DEB, and RPM.
- Tauri preview for Windows x64, as a separately named, unsigned installer.

## Mobile and web

- Android builds are distributed through Google Play Beta and as signed APKs.
- iOS builds are distributed to the private TestFlight group.
- A standalone web archive is available for self-hosting.

Verify direct downloads against `SHA256SUMS.txt`. [Full changelog from 0.4.0](https://github.com/ultra-tasks/ultra-tasks/compare/ultra-tasks-v0.4.0...ultra-tasks-v0.5.0-beta.1)
