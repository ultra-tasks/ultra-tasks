# Ultra Tasks 0.5.1

This release translates the whole app into 27 languages, gives every view the same see-through look, adds new startup quotes, and fixes problems with time fields and the calendar.

## What's new since 0.5.0

### Languages

- The app and most bundled plugins are now fully translated into 27 languages besides English. Many older translations that were outdated, cut short or still used the old app name are repaired. The translations were made with AI and have not been reviewed by native speakers. To suggest a better wording, [open an issue](https://github.com/ultra-tasks/ultra-tasks/issues).

### Appearance

- On macOS, List, Today, Upcoming and other views now look as see-through as Board. The month calendar and the backlog match them on every platform, and colored text on the see-through background is easier to read.

### Startup quotes

- A new, source-checked list of quotes and a redesigned startup screen. The quote stays the same all day and also shows in Today when the list is empty. Select the X to hide it until the next day.
- To see the quote for longer, turn on **Keep the quote on screen long enough to read it** in Settings. It is off by default.
- New quotes are downloaded from GitHub once a week without any personal data. Turning off **Automatically check for new versions** in Settings turns this off too.

### Fixes

- Choosing a day and then quickly entering a time in the schedule dialog no longer switches the day back to today.
- A time typed quickly in Settings is no longer cut short.
- In the calendar, short tasks under **Any time** have their normal height again. 0.5.0 drew them as a thin line.
- On iPhone and iPad, the share sheet shows the name Ultra Tasks.

Version 0.5.0 added the new import screen, the recurring task fixes, assistant connections and the first Tauri downloads. [0.5.0 release notes](https://github.com/ultra-tasks/ultra-tasks/releases/tag/ultra-tasks-v0.5.0)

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

- Android builds are distributed through Google Play and as signed APKs.
- iOS builds are distributed to the private TestFlight group.
- A standalone web archive is available for self-hosting.

Verify direct downloads against `SHA256SUMS.txt`. [Full changelog from 0.5.0](https://github.com/ultra-tasks/ultra-tasks/compare/ultra-tasks-v0.5.0...ultra-tasks-v0.5.1)
