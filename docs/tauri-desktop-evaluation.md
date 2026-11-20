# Tauri v2 desktop evaluation

This branch adds a separate desktop host for the existing Angular app. Its name is **Ultra Tasks Tauri** and its application identifier is `app.ultratasks.tauri`. It has a fresh WebView profile. Use a disposable data set or import a backup exported from Electron to evaluate the app.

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

The host provides a native window, a single app instance, a tray menu with task capture, external web and email links, system notifications, and a native dialog for text exports. Closing through the window or tray waits for pending local writes. The renderer uses the existing IndexedDB implementation. Most app logic, including tasks, projects, and the sync data model, lives in the shared Angular app and packages. The regular release commands continue to produce the Electron desktop app and the Capacitor mobile apps.

The Windows x64 gauntlet produced a standalone executable and an unsigned NSIS installer. The actual packaged WebView2 smoke covers startup, confirmation cancellation, rejected native requests, task creation, clean exit, and task persistence after relaunch. The Angular and Rust suites cover the desktop close handshake and local write ordering, the notification adapter, platform detection, URL and path validation, and atomic file writes. Chromium and Linux-hosted Playwright WebKit exercised the shared renderer in desktop and phone layouts.

## Desktop release gates

| Area                   | What needs to be proved before replacing Electron                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Existing user data     | Build a verified transfer for the Electron profile, including IndexedDB or SQLite, archives, preferences, and plugin data. Prove rollback and compare task and archive counts before and after. Cover native keychain or encrypted file stores with explicit reauthentication or a secure transfer. A manual backup is useful for evaluation and should be checked for coverage before treating it as a migration. |
| Accounts and providers | Verify passkeys, system-browser OAuth including cold and warm callbacks, origin allowlists, credential persistence, local-file sync, OneDrive, WebDAV, and issue integrations. Electron rewrites request headers and handles some preflights in `electron/main-window.ts`. Tauri currently relies on WebView networking.                                                                                           |
| Desktop integrations   | Port and exercise the local REST and MCP services, Node-backed plugins, idle and suspend handling, global shortcuts, taskbar or Dock badges, native attachment paths, automatic backups, and existing tray and window settings. The Angular feature gates still distinguish these Electron services.                                                                                                               |
| Packaging              | Exercise a signed update from the last shipped Electron build on every distribution channel. Include installer identity and rollback, Windows Store, Apple signing and notarization, and the Linux package formats already published. The evaluation bundles have a separate identity.                                                                                                                             |
| Plugin isolation       | Review what each renderer script or frame can invoke before broadening the native capability list. The current plugin UI still uses dynamic inline code. Native commands are limited to the main local WebView and individually allowed.                                                                                                                                                                           |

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
