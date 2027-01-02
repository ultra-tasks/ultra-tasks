# Tauri v2 desktop evaluation

This branch adds a separate desktop host for the existing Angular app. Its name is **Ultra Tasks Tauri** and its application identifier is `app.ultratasks.tauri`. The default local trial uses its own WebView profile and runs with sync disabled. An opt-in mode in the packaged builds opens a separate profile for Ultra Tasks account use.

## Build and test

Install the normal JavaScript dependencies with `npm ci` so the TypeScript transform and post-install patches run. Install stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. The project script fetches the pinned Tauri CLI when first used.

```text
npm run tauri:dev
npm run tauri:build
npm run tauri:build -- --no-bundle
npm run quiet -- tauri:test
npm run quiet -- tauri:smoke:windows
```

`tauri:dev` serves the renderer on `127.0.0.1:1420`. The packaged build embeds the Angular output from `dist/tauri/browser`, with Angular's service worker disabled. Development and packaged builds use different web origins and have separate site storage. Cargo writes to `src-tauri/.target` so Angular's development watcher ignores transient native build files. Run the Windows smoke with the packaged executable after closing any other Ultra Tasks Tauri instance. To use a different build, pass its executable path after the script name. The test uses an isolated profile and a temporary loopback-only debugging port.

The host provides a native window, a single app instance, a tray menu with task capture, external web and email links, system notifications, and a native dialog for text exports. Closing through the window or tray waits for pending local writes. On macOS the window shows the same blurred desktop behind Glass surfaces as the Electron app. That needs WebKit's private transparency switch, so this build can't go to the Mac App Store. The renderer uses the existing IndexedDB implementation. Most app logic, including tasks, projects, and the sync data model, lives in the shared Angular app and packages. The regular release commands continue to produce the Electron desktop app and the Capacitor mobile apps.

Assistant access (MCP) works as in Electron. The Rust host in `assistant_server.rs` checks each request and its key, then hands it to the renderer, which runs the protocol and tools from `electron/mcp`. Quit any app that uses port 3876 and run `npm run quiet -- tauri:smoke:assistant-access <executable>` to check a build with an isolated profile. Linux needs a display, for example through `xvfb-run`.

The Windows x64 gauntlet produced a standalone executable and an unsigned NSIS installer. The actual packaged WebView2 smoke covers startup, confirmation cancellation, rejected native requests, task creation, clean exit, and task persistence after relaunch. The Angular and Rust suites cover the desktop close handshake and local write ordering, the notification adapter, platform detection, URL and path validation, and atomic file writes. Chromium and Linux-hosted Playwright WebKit exercised the shared renderer in desktop and phone layouts.

With the release build in place, run the Windows profile migration smoke from the same checkout. Point `ULTRA_ELECTRON_EXECUTABLE` to the matching unpackaged Electron runtime, such as `node_modules/electron/dist/electron.exe` after `npm ci`.

```text
npm run quiet -- electron:build
npm run quiet -- tauri:smoke:migration
```

The smoke uses disposable Electron and Tauri profiles. It exercises the migration file and encrypted JSON backup, plaintext and wrong-password refusal, archive and task persistence after restart, refusal to overwrite the populated destination, and rollback to the original Electron profile with its OS-encrypted test credential still intact.

The Windows x64 candidate accepted an encrypted JSON backup exported by the packaged Electron 0.3.0 app code. The task appeared in Tauri and was still present when the original disposable Electron profile reopened.

## Try an existing Electron profile locally

1. Finish any pending edits in Electron and wait for sync to finish. In **Settings → Import & export**, choose **Export migration file** if it’s available. On an earlier Electron build, take that device offline while keeping the app running and signed in, then turn on **Encrypt this export** and choose **Ultra Tasks backup (.json)**. Going offline keeps incoming changes from arriving while the backup is written. Keep the file and its passphrase somewhere you control. Quit Electron without signing out to preserve your remembered session for rollback.
2. Launch Ultra Tasks Tauri with a fresh profile. On the welcome screen, select **Restore backup**, then **Continue**, to open **Settings → Import & export** without adding the example task. Choose **Import migration file**, open the file from Electron, and enter its passphrase. Review the task counts and choose **Apply migration**. Import checks the encrypted file and rechecks that the destination is unused inside the import lock.
3. Compare active tasks, projects, recent and old archives, and a sample of notes and settings against Electron. Quit and relaunch Tauri, then check the imported content again.

The transfer carries the restorable application model, including both archive tiers and plugin user data already included in the model. Older issue credentials embedded in connection settings can be present in the encrypted file, so handle it as a sensitive backup. The destination starts with issue connections and imported plugins disabled and receives no active sync settings or assistant capture key. The file omits the source operation log and sync identity, device-local provider or plugin credentials, native account sessions and device trust, attachments stored as files by Electron, and desktop service tokens or permissions.

## Roll back the local trial

Quit Tauri and reopen Electron with the original profile. The export leaves the source data and credential stores in place. Keep the original profile and installed app available during evaluation.

Tauri changes made after export stay in the trial profile. Create an ordinary encrypted backup in Tauri if you need to preserve them before switching back. Reconcile those changes in Electron before syncing. A full backup restore replaces the receiving app's dataset and can propagate that replacement to other devices when sync is active.

## Test cutover with an existing Ultra Tasks account

Use the packaged app on Windows, on macOS 14 or later, or on Linux (builds after 0.5.0). Open **Account** in the sidebar and choose **Sign in**. The app restarts into the account profile on its sign-in page. If the local profile has tasks, **Bring the tasks from this computer along** copies them. An account that already has tasks then asks which ones to keep. The local profile keeps its own copy.

0.5.0 has no such button. Close any open Tauri window there, then launch the account mode from PowerShell or a terminal. The same flag works in later builds.

```powershell
& .\src-tauri\.target\release\ultra-tasks-tauri.exe --account-sync
```

```sh
open -a "Ultra Tasks Tauri" --args --account-sync
```

```sh
ultra-tasks-tauri --account-sync
```

After that first launch, opening the app normally (Dock, Applications, the Start menu or the Linux app menu) returns to the account profile, also after signing out. **Use the app without an account** on the Account page restarts into the local profile, and the app then keeps opening that one until you choose **Sign in** again. `--local-profile` opens the local profile for one launch.

Use `--account-profile-dir <absolute folder>` to select a new directory for a disposable account-mode profile. Reuse that directory only when testing its own relaunch. The default account-mode profile keeps its WebView data and protected credentials separate from the local trial and Electron. Windows seals the session with DPAPI. macOS keeps it in the login keychain, and asks again for permission to read it after an unsigned or ad hoc signed build changes. Linux keeps it in the desktop keyring through the Secret Service API (GNOME Keyring or KWallet). Without a keyring the account still syncs, but the app says so and asks you to sign in again after each start; it never writes the session to a plain file. In account mode the server supplies the workspace, so use a fresh account-mode profile and leave the trial migration file in the local trial.

Only the built-in plugins run in this mode, because a plugin shares the page with the signed-in account. Synced preferences of other plugins still belong to the account and apply when you reopen Electron.

1. In Electron, connect to an Ultra Tasks test account and wait for the workspace to finish syncing. Keep the original Electron profile signed in so it can receive changes when you return to it. Confirm any changes from a second device have arrived before leaving Electron.
2. Open the fresh Tauri account-mode profile. Sign in to the same account again, complete its verification steps, and wait for the existing account workspace to download. Compare representative tasks, project membership, and any recent edits with Electron. Quit and relaunch Tauri to check that the protected session is restored.
3. For a two-device check, make a distinct task edit in each app and confirm both edits arrive in the other app. Wait for Tauri to report **Up to date** before closing it. Reopen the original Electron profile and wait for it to sync. The server carries the Tauri edits back to Electron. If Tauri is offline or still has pending edits, reopen it and let it sync before returning to Electron.

On a self-hosted test server, add `http://tauri.localhost` (Windows) and `tauri://localhost` (macOS and Linux) to the comma-separated `CORS_ORIGINS` list alongside the existing account origins. Run the evaluation with disposable profiles and a disposable server account. Production deployment and signed installer upgrades are separate release checks.

### Run the live Windows cutover smoke

Use the client checkout's packaged no-bundle build and Electron build. In a separate `ultra-tasks-server` checkout with dependencies installed, set `ULTRA_CLIENT_DIST` to the absolute client path `dist/tauri/browser`. Run `npm run test:provider-migration:harness` and wait for `PROVIDER_MIGRATION_READY`. The harness defaults to port `4244`; set `ULTRA_MIGRATION_PORT` to choose another port.

Close the existing Tauri process. Set `ULTRA_ELECTRON_EXECUTABLE` to the matching unpackaged Electron runtime and `E2E_ULTRA_URL` to the harness's loopback origin, such as `http://127.0.0.1:4244`. The smoke uses the harness's `empty` test account by default. Set `E2E_TAURI_ACCOUNT` to an unused fixture username when reusing a started harness.

```text
npm run quiet -- tauri:smoke:account-cutover
```

The Windows x64 smoke passed in both desktop apps against the disposable account server. Fresh Tauri sign-in downloaded the existing Electron workspace. Both devices synced edits into one dataset, and Tauri restored its Windows-protected session after quitting. The original Electron profile received an edit written while it was closed. Signing out in Tauri removed its remembered session while Electron continued syncing. The test uses a loopback proxy to supply the packaged WebView's CORS allowlist.

## Adoption sequence

Start with an opt-in trial before broad desktop adoption. Keep an Electron download available during that rollout. Make Tauri the default for new desktop installations after the target-platform and signing checks pass. Broaden existing-profile cutover after verifying self-hosted and hosted account setup, provider and issue-connection setup, attachment handling, and interrupted upgrade recovery.

The [candidate workflow](../.github/workflows/tauri-release-candidate.yml) packages Windows x64 and ARM64, macOS Intel and Apple Silicon, and Linux x64 when the pilot branch is pushed. It uploads test artifacts to GitHub Actions. Windows runs the installed-app smoke, with migration and rollback on x64. Linux checks the packaged GTK window under X11 and reopens the account profile from a plain launch. macOS verifies the disk image and app bundle. Device testing still needs to cover native macOS behavior, Linux Wayland, accessibility, and production signing and upgrade paths.

For a first public Windows preview, verify the signed installer on a clean machine and keep its separate app identity. Try an encrypted backup from the current Electron release and reopen the original Electron profile afterward. If the preview enables Ultra Tasks sync, verify its packaged origin and password and browser sign-in with a disposable account on the actual target server. Browser sign-in runs through the system browser. Keep Tauri open until sign-in completes. If Tauri quits while waiting, start sign-in again.

## Desktop release gates

| Area                   | What needs to be proved before replacing Electron                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing user data     | Extend the encrypted local trial to cover attachments and remaining device-local data. Verify active tasks, archives, settings, and plugin data against a disposable Electron profile. Prove rollback with edits entered in Tauri and reauthenticate securely for live use on the new host.                                                                                                                                                                                                                             |
| Accounts and providers | Verify passkeys, system-browser OAuth including cold and warm callbacks, origin allowlists, credential persistence, local-file sync, OneDrive, WebDAV, and issue integrations. Electron rewrites request headers and handles some preflights in `electron/main-window.ts`. Tauri sends these requests from the host (`src-tauri/src/web_requests.rs`), and receives browser sign-ins on a local port (`src-tauri/src/oauth_callback.rs`). Jira, OneDrive, and the OAuth providers still need a try with a real account. |
| Desktop integrations   | Port and exercise the local REST service, Node-backed plugins, idle and suspend handling, global shortcuts, taskbar or Dock badges, native attachment paths, and existing tray and window settings. The Angular feature gates still distinguish these Electron services.                                                                                                                                                                                                                                                |
| Packaging              | Exercise a signed update from the last shipped Electron build on every distribution channel. Include installer identity and rollback, Windows Store, Apple signing and notarization, and the Linux package formats already published. The evaluation bundles have a separate identity.                                                                                                                                                                                                                                  |
| Plugin isolation       | Review what each renderer script or frame can invoke before broadening the native capability list. The current plugin UI still uses dynamic inline code. Any script in the local profile, uploaded plugins included, can send host requests to public servers; the host asks the person before it reaches a local one. Native commands are limited to the main local WebView and individually allowed.                                                                                                                  |

## Platform gauntlet

| Platform | Test on a real target before shipping                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows  | Run the packaged build on the oldest supported WebView2 runtime and test Windows x64 and ARM64. Exercise the native save dialog, notification delivery from an installed app, tray behavior, startup and updates from a signed installer. Current Windows Store packaging uses a separate Electron AppX pipeline.                                                                          |
| macOS    | Test WKWebView on the oldest supported OS and on Intel and Apple Silicon where supported. Exercise custom app origin and IPC, IndexedDB after quitting, close and Dock behavior, native notifications, OAuth callback, VoiceOver, and signed update. Use native UI automation for packaged macOS coverage.                                                                                 |
| Linux    | Build on the oldest supported distribution and test X11 and Wayland. Verify WebKitGTK startup and storage, tray availability, focus restoration, GTK or portal file pickers, notifications, and packaging on each target. The WebView and Linux distribution determine parts of web and media support.                                                                                     |
| Android  | Continue using the existing Capacitor build. Test keyboard resize and safe-area insets on older and current Android WebView, plus rotation, touch menus, back navigation, elapsed timers, alarm permission, notifications, sharing, widgets, and OAuth links. A future mobile port would also have to replace the native file picker and WebDAV bridges.                                   |
| iOS      | Continue using the existing Capacitor build. Test an actual device on the minimum supported OS and current iOS for safe areas, keyboard resize, background/resume, share extension/App Group storage, reminder delivery, universal links, and account and WebDAV bridges. Mobile Playwright WebKit can cover renderer regressions. Device testing is required for the native integrations. |

[Tauri WebView versions](https://v2.tauri.app/reference/webview-versions/) · [Windows installers](https://v2.tauri.app/distribute/windows-installer/) · [Linux AppImage](https://v2.tauri.app/distribute/appimage/) · [Tauri WebDriver coverage](https://v2.tauri.app/develop/tests/webdriver/)

Angular 22 warns that the repository's Chrome 107 target is outside its browser support. The existing iOS deployment target is 16.0. Before choosing desktop or mobile OS minimums, check actual system WebViews for IndexedDB, Web Crypto, and Web Locks. Native account code needs Web Locks. A WebKit browser test served over loopback cannot establish that the `tauri://localhost` origin exposes those APIs. [Angular browser support](https://angular.dev/reference/versions#browser-support)

## Upstream maintenance

On 2026-11-19, the fork baseline `1555bf629e` and upstream `master` at `811f5625ae` had 294 fork-only and 452 upstream-only commits. Since merge base `25cce3b318`, both sides changed 770 of the same paths, including 437 in `src/app`. The overlap describes files to watch during integration. Git can still merge many edits within an overlapping file.

Shared task, UI, sync, and provider fixes can continue to come from upstream through merges or cherry-picks. Upstream Electron changes will need a behavior and security review after a switch. Relevant fixes to lifecycle, native integrations, or packaging would need manual ports. The likely friction points are desktop gates in `src/app`, Electron preload, window setup and IPC, plus `package.json`, `angular.json`, and release workflows. Keeping Rust and the Tauri bridge small limits how many shared Angular call sites become fork-specific. A future mobile host switch would introduce another native maintenance surface.
