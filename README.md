<div align="center">

<a href="https://ultratasks.app"><img src="src/assets/ultra-tasks/logo.svg" alt="Ultra Tasks" width="80" /></a>

# Ultra Tasks

### A clearer day. A little more you.

A calm, free and open-source to-do list, planner and time tracker.<br />
Make room for your work, your plans, and everything in between.

**[Download Ultra Tasks](#download)** · [Try it in your browser](https://app.ultratasks.app/) · [▶ Watch the demo](docs/brand/ultra-tasks-demo.mp4) · [Explore the website](https://ultratasks.app) · [Give feedback](https://github.com/ultra-tasks/ultra-tasks/issues/new/choose)

Windows · macOS · Linux · Android · Web<br />
**Works offline. No account needed. No ads or tracking in the app.**

</div>

![Ultra Tasks Today in light mode, with tasks, project labels, estimates, and navigation in one workspace.](docs/brand/screenshots/today-light.png)

<details>
<summary>Prefer the lights down? See dark mode.</summary>

![The same Today workspace in dark mode, showing a mix of work and personal tasks.](docs/brand/screenshots/today-dark.png)

</details>

## From a full head to a calmer day

### Capture it. Get back to what matters.

Add a task in a few keystrokes, right where it belongs. Projects, tags, estimates, and scheduling shorthand help you get the details down while the thought is still fresh.

Keep a quick thought in your Inbox, add something directly to a project section, or break a bigger task into smaller steps. Use as much structure as you need.

### See the week, not just today.

Upcoming brings the days ahead into view so you can spread the load. Use the calendar to give work a time slot, and keep Today for the things you want to focus on now.

![Upcoming in Ultra Tasks, with tasks and time estimates arranged across the days ahead.](docs/brand/screenshots/upcoming.png)

### One task. One timer. Room to focus.

Start tracking time on a task, or settle into Focus mode for a quieter workspace. Your time stays connected to your tasks, so you can look back at where the day went.

![Ultra Tasks Focus mode with a running countdown for a single task.](docs/brand/screenshots/focus.png)

### A little structure. Your way.

Keep projects as lists, turn their sections into board columns, or switch to Calendar or Upcoming. Add subtasks and notes when a plan needs more detail. Choose light or dark mode and a palette that feels like you.

![The Work project in Board layout, with tasks grouped into This week, Up next, and Ideas.](docs/brand/screenshots/project-board.png)

Screenshots use sample tasks. Appearance may vary by release.

## Your tasks. Your time. Your business.

- **Local first.** Core tasks, planning, and time tracking work on your device, offline, without an account.
- **Quiet by default.** No ads, analytics, or telemetry in the app. Reminders are there when you choose to enable them.
- **Your data stays yours.** Export a backup, protect it with a password, or browse local recovery points.
- **Sync is optional.** Connect a provider when you need it. Provider support and encryption options are explained in the [sync guide](docs/wiki/3.08-Sync-Integration-Comparison.md). Ultra Tasks sync, our end-to-end encrypted sync, is in beta: [create an account](https://app.ultratasks.app/account?view=signup) on the official service or host it yourself.
- **Open source.** Read the code, run it yourself, and help improve it.

## How Ultra Tasks differs from Super Productivity

Ultra Tasks began as a fork of [Super Productivity](https://github.com/super-productivity/super-productivity), and both apps are offline first, free of tracking, and keep time tracking right beside your tasks. Here is where we have gone our own way.

- **A much lighter desktop app.** We are moving from Electron to [Tauri](https://v2.tauri.app/start/), which uses the web view already on your computer instead of packing a whole browser into the app. On an Apple silicon Mac, the download shrinks from 140 MB to 12 MB. You can [try the first preview](#a-lighter-desktop-app-with-tauri) in 0.5.0.
- **Everyday life comes first.** Super Productivity is built for focused work, with deep tools for developers and time sheets. We keep those tools within reach, but start the design from a passing thought, a busy week, and a day that mixes work with everything else.
- **One sync to do well.** Instead of spreading new work across many providers, we put it into Ultra Tasks sync, where end-to-end encryption is always on and you can run the server yourself. OneDrive and WebDAV remain for people who prefer their own storage, and receive fixes rather than new features.
- **Assistants are guests.** Nothing is connected until you say so. Give each AI assistant its own key, choose the projects and actions it can use, and approve any deletion yourself.
- **Improvements stay open.** Ultra Tasks uses the AGPL. Anyone who shares a modified version, or runs one as an online service, has to offer its source code too. Code from Super Productivity keeps its MIT rights.

Not sure which app suits you? Read the [side-by-side comparison](https://ultratasks.app/guides/ultra-tasks-vs-super-productivity/), including when Super Productivity is the better choice.

## And the details you would hope for

- **Repeating tasks and reminders.** Keep everyday routines in reach.
- **Keyboard shortcuts.** Capture, navigate, and start working without reaching for the mouse.
- **Imports from Todoist, TickTick and Microsoft To Do.** Preview what comes over before you bring your tasks in. Microsoft To Do import is part of the standard desktop app. Follow the guide for [Todoist](https://ultratasks.app/guides/move-from-todoist/) or [TickTick](https://ultratasks.app/guides/move-from-ticktick/).
- **Optional integrations.** Connect tools such as Jira, GitHub, GitLab, and Linear. Setup and capabilities vary by provider; see the [integration guide](docs/wiki/3.07-Issue-Integration-Comparison.md).

## Download

**[Choose your download](https://ultratasks.app/download/)** · [Latest release and checksums](https://github.com/ultra-tasks/ultra-tasks/releases/latest)

Ultra Tasks is free and in beta. Choose your platform:

- **[Windows](https://ultratasks.app/download/#windows):** [Microsoft Store](https://apps.microsoft.com/detail/9PK998SNVCDS), or an installer or portable app for x64 and ARM64.
- **[macOS](https://ultratasks.app/download/#macos):** Apple Silicon, Intel, and universal downloads.
- **[Linux](https://ultratasks.app/download/#linux):** x64 AppImage, DEB, and RPM.
- **[Android](https://ultratasks.app/download/#android):** [Google Play](https://ultratasks.app/download/android-play), or a signed APK, with a variant without Google Play services.
- **[Web](https://app.ultratasks.app/):** no install or account. Tasks stay in that browser and do not sync yet.

The platform links lead to the maintained download page, so they do not point to an older release when a new version ships. The iOS beta is open to invited TestFlight testers. Linux AppImages may need FUSE. Updates are installed manually; the optional update check tells you when a new release is available.

### A lighter desktop app with Tauri

The standard desktop downloads still use Electron. Version 0.5.0 includes the first preview of the app built with Tauri. It installs next to the standard app as **Ultra Tasks Tauri** and keeps its own data, so you can try it without touching your current setup.

| Mac download (Apple silicon) |   Size |
| ---------------------------- | -----: |
| Electron, the standard app   | 140 MB |
| Tauri, the preview           |  12 MB |

To try it, open the [latest release](https://github.com/ultra-tasks/ultra-tasks/releases/latest) and pick the file for your computer that starts with `Ultra-Tasks-Tauri-Preview`.

It is an early preview, and some features of the standard app are still missing. Ultra Tasks sync works on Windows and on macOS 14 or later, once you have started the app in account mode. It does not work on Linux yet, and neither do other sync options on any system. Keep the standard app for everyday use, and see the [preview guide](docs/tauri-desktop-evaluation.md) for setup and limits.

<sub>Sizes of the two 0.5.0 disk images, January 2027.</sub>

<details>
<summary>Installing an early release</summary>

The Microsoft Store version is signed by Microsoft. The other Windows downloads are unsigned, so SmartScreen may ask for confirmation. macOS downloads are signed with a Developer ID and notarized by Apple from 0.4.0 onward.

Keep a backup before trying a development build or upgrading. Ultra Tasks installs separately from Super Productivity; existing tasks are transferred through an explicit backup export/import. Mixed-client and provider-by-provider sync validation is still in progress. See the [installation and compatibility notes](docs/ultra-tasks-builds.md).

</details>

## Help shape what comes next

Ultra Tasks is independently maintained by [Adrian Chase](https://github.com/ac9492). Early feedback helps decide what deserves attention next.

If you enjoy using it, please give this repository a star. It helps other people find Ultra Tasks.

[Report a bug](https://github.com/ultra-tasks/ultra-tasks/issues/new/choose), [suggest an improvement](https://github.com/ultra-tasks/ultra-tasks/issues/new?template=feature_request.yml), or share how it fits into your day. Include your platform, app version, and what you were trying to do. Please use sample tasks in screenshots and keep personal data out of reports.

Designers, testers, accessibility reviewers, translators, and developers are welcome. Start with the [contribution guide](CONTRIBUTING.md), [development setup](docs/wiki/2.11-Run-the-Development-Server.md), or [desktop build notes](docs/ultra-tasks-builds.md). For private vulnerability reports, follow the [security policy](SECURITY.md).

## Built on good work

Ultra Tasks began as a UX-focused fork of [Super Productivity](https://github.com/super-productivity/super-productivity), created by Johannes Millan and its contributors. It builds on their task management, planning, time-tracking, and integration foundation, with an independent direction focused on a calmer everyday experience. It is not affiliated with or endorsed by Super Productivity. Please bring fork-specific support to this repository.

The combined Ultra Tasks distribution is licensed under [GNU AGPL-3.0-only](LICENSE). Inherited Super Productivity code retains its [MIT rights and notices](LICENSES/MIT-UPSTREAM.txt); third-party components retain their own licenses. See the [licensing policy](LICENSING.md) and [Contributor License Agreement](CONTRIBUTOR_LICENSE_AGREEMENT.md).

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)
