# Upstream backport, December 2026 to January 2027

Source: `super-productivity/super-productivity`, every non-merge commit from the
last shared commit `25cce3b318` up to `dfbf99bc8b` (v21.0.0): 1174 commits.
This is a selective backport, not a merge. A merge would conflict in about 800
files. GitHub's "behind" count therefore stays as it is. It continues
[the November review](upstream-fixes-2026-11.md).

The work was done from GitHub without the computer that holds the earlier
`port/*` branches, so those branches hold another version of many of these
ports. Compare before merging any of them on top of this one.

## Result

| Group                                                       | Commits |
| ----------------------------------------------------------- | ------- |
| Ported or adapted                                           | 495     |
| Already in the fork                                         | 91      |
| Small features left for a decision                          | 10      |
| Not wanted in this fork                                     | 114     |
| Not needed: replaced by a later commit, or the fork differs | 196     |
| Dependency updates, see the list for what is left out       | 59      |
| Sync server only                                            | 22      |
| Upstream docs, tests, CI and version stamps                 | 187     |

Each adapted group is one commit that lists its upstream commits. Clean ports
keep the upstream message.

## What to know before a release

- **Defaults for new installs** follow `5b0c18991a`: break reminders are off, the
  idle dialog appears only while a task is tracked, and Pomodoro overtime is on.
  Existing setups keep their values.
- **Language:** the app starts in the system language on first launch.
- **Android release builds are minified** from 0.6.0 on. Google Play requires it
  from 15 February 2027. CI launches a minified build of both flavors, but
  sign-in, sync and reminders need one manual pass on a release build.
- **Idle preloading of screens** was left out, because the fork loads screens on
  demand on purpose.
- **Translations:** 27 languages took the upstream strings. About 1,200 strings
  per language exist only in the fork and still show in English.

## Left for a decision

Small features that fit the fork but add settings, synced fields or surface. None is a fix.

- [`68ddd0fbe5`](https://github.com/super-productivity/super-productivity/commit/68ddd0fbe5) feat(boards): add "Today, overdue, or unscheduled" to Planned Date #11930 (#12617)
- [`52a5905041`](https://github.com/super-productivity/super-productivity/commit/52a5905041) feat(search): find recurring tasks between two copies (#12885)
- [`2385b5989f`](https://github.com/super-productivity/super-productivity/commit/2385b5989f) feat(task-repeat-cfg): add context menu to recurring tasks (#12566)
- [`ced34e5982`](https://github.com/super-productivity/super-productivity/commit/ced34e5982) feat(i18n): add Hebrew localization and RTL support (#11087)
- [`418fe3b1cb`](https://github.com/super-productivity/super-productivity/commit/418fe3b1cb) feat(recurring): pause repeating tasks until a date (#12394)
- [`69fbccc102`](https://github.com/super-productivity/super-productivity/commit/69fbccc102) refactor(repeat): one series-offer hook and a clearer offer snack (#12292)
- [`18c569b8de`](https://github.com/super-productivity/super-productivity/commit/18c569b8de) feat(repeat): offer to apply occurrence tag/time edits to series (#12274)
- [`625e31a43a`](https://github.com/super-productivity/super-productivity/commit/625e31a43a) feat(sync): speed up a new device's first sync of a long history (#12098)
- [`5f066630cf`](https://github.com/super-productivity/super-productivity/commit/5f066630cf) feat(tasks): drag a selected group in Today, tag views and the planner (#11635)
- [`b5eddf5182`](https://github.com/super-productivity/super-productivity/commit/b5eddf5182) feat(sync): list local changes in the sync import conflict dialog (#11726)

## Native Android and iOS

Ported for 0.6.0. `android/` was merged as a whole with upstream v21.0.0, which also brought in the Android half of commits whose app side was ported earlier. What the fork keeps or leaves out:

- its stricter navigation and bridge checks, account reminders, and credentials that stay in memory when the Keystore is broken
- its own completion notification without buttons, app name, links and icons
- no handover of the old online mode (`704f323e0a`) and no pausing of a recurring task until a date (`418fe3b1cb`)
- no iOS home screen widget (`ba469f8a4a`), so the widget parts of `4b6c827b95` are left out

- [`8901a54dcc`](https://github.com/super-productivity/super-productivity/commit/8901a54dcc) feat(android): keep the widget up to date with other devices while the app is closed (#13036)
- [`9ea2cd1399`](https://github.com/super-productivity/super-productivity/commit/9ea2cd1399) fix(android-widget): keep task titles readable after a light/dark switch (#13029)
- [`0abec0f3ca`](https://github.com/super-productivity/super-productivity/commit/0abec0f3ca) feat(android): keep repeat reminders coming without sync
- [`7b9c8b5574`](https://github.com/super-productivity/super-productivity/commit/7b9c8b5574) fix(android): keep widget refresh from crashing on finished broadcast (#12783)
- [`6b254d26db`](https://github.com/super-productivity/super-productivity/commit/6b254d26db) fix(reminder): show mobile reminder texts in the app language
- [`fdb59b355f`](https://github.com/super-productivity/super-productivity/commit/fdb59b355f) feat(android): keep alarm-style reminders ringing until acted on (#12547)
- [`dae22a220a`](https://github.com/super-productivity/super-productivity/commit/dae22a220a) feat(widget): add tag and overdue lists to Android widget (#12443)
- [`58ecf79c55`](https://github.com/super-productivity/super-productivity/commit/58ecf79c55) fix(android): refresh widget off the main thread (#12440)
- [`cc1a7c594d`](https://github.com/super-productivity/super-productivity/commit/cc1a7c594d) chore(android): re-enable R8 minification for release builds (#12420)
- [`e7a97044d6`](https://github.com/super-productivity/super-productivity/commit/e7a97044d6) fix(android): reminder taps, leftover notifications, synced titles and widget permission (#12365)
- [`43ab557276`](https://github.com/super-productivity/super-productivity/commit/43ab557276) fix(android): keep background reminders moved or restored on another device (#12362)
- [`4b6c827b95`](https://github.com/super-productivity/super-productivity/commit/4b6c827b95) feat(ios): haptics, status-bar tap to top, dark widget and launch screen, localized share sheet (#12345)
- [`98d8fc865c`](https://github.com/super-productivity/super-productivity/commit/98d8fc865c) fix(ios): adopt the UIScene life cycle so Xcode 27 builds launch (#12301)
- [`efca9dde25`](https://github.com/super-productivity/super-productivity/commit/efca9dde25) fix(android): skip splash hold on Android 12-13 to avoid crash
- [`dbcc287101`](https://github.com/super-productivity/super-productivity/commit/dbcc287101) fix(android): never tear down a service with a newer start queued (#12271)
- [`1fbe39bf7c`](https://github.com/super-productivity/super-productivity/commit/1fbe39bf7c) fix(android): stop saving WebView state to avoid binder overflow (#12225)
- [`a8886d478c`](https://github.com/super-productivity/super-productivity/commit/a8886d478c) fix(android): keep widget done taps until their op is written (#12069)
- [`cfb00b7c9d`](https://github.com/super-productivity/super-productivity/commit/cfb00b7c9d) feat(android): let Today widget move on to a new day (#12055)
- [`f42ab06fae`](https://github.com/super-productivity/super-productivity/commit/f42ab06fae) fix(android): avoid boot and reminder ANRs from Play vitals (#12046)
- [`a5ff4af2aa`](https://github.com/super-productivity/super-productivity/commit/a5ff4af2aa) fix(android,e2e): stop launcher ANR dialogs from breaking the IME test; fix schedule-tray E2E races (#12027)
- [`7af662069b`](https://github.com/super-productivity/super-productivity/commit/7af662069b) feat(android-widget): open Today from a Today widget (#11969)
- [`dc3a81b09b`](https://github.com/super-productivity/super-productivity/commit/dc3a81b09b) feat(android-widget): label checkboxes for screen readers, widen touch targets (#11970)
- [`6544bd59ce`](https://github.com/super-productivity/super-productivity/commit/6544bd59ce) feat(android-widget): file quick adds from a project widget into that project (#11968)
- [`a91581aa75`](https://github.com/super-productivity/super-productivity/commit/a91581aa75) fix(android): notify about exceeded time estimate while app is backgrounded (#11967)
- [`f627e12720`](https://github.com/super-productivity/super-productivity/commit/f627e12720) feat(android): add per-widget project selection (#11382)
- [`d9cbcec261`](https://github.com/super-productivity/super-productivity/commit/d9cbcec261) fix(android): keep fired repeat reminders on screen (#11916)
- [`e322761769`](https://github.com/super-productivity/super-productivity/commit/e322761769) fix(android): derive background reminders from repeat configs (#11858)
- [`c7f6032980`](https://github.com/super-productivity/super-productivity/commit/c7f6032980) fix(android): keep only the app origin in the bridge WebView (#11582)
- [`52e28aadf1`](https://github.com/super-productivity/super-productivity/commit/52e28aadf1) fix(android): address startup review findings (#11533)
- [`fcc77e7f47`](https://github.com/super-productivity/super-productivity/commit/fcc77e7f47) fix(android): keep system splash until the web boot splash paints (#11516)
- [`012f2c0d00`](https://github.com/super-productivity/super-productivity/commit/012f2c0d00) feat(android): background reminders for WebDAV/Nextcloud (#11364)
- [`eb30470011`](https://github.com/super-productivity/super-productivity/commit/eb30470011) fix(android): don't replay create-task URL after an update relaunch (#11183)
- [`ebeef60f67`](https://github.com/super-productivity/super-productivity/commit/ebeef60f67) fix(android): apply tracking/focus notification actions without the WebView (#10690)

## Not wanted in this fork

### Community plugin catalogue entry

Community plugin catalogue entry: the fork has its own reviewed Marketplace.

- [`5f69007998`](https://github.com/super-productivity/super-productivity/commit/5f69007998) Plugin added: Study Courses & Timetable (#10106)
- [`7db670191a`](https://github.com/super-productivity/super-productivity/commit/7db670191a) feat(plugins): list Completed Tasks Report (#12200)
- [`3ec20fbedb`](https://github.com/super-productivity/super-productivity/commit/3ec20fbedb) add Focus Stats to community plugins list (#12486)
- [`dca0da989d`](https://github.com/super-productivity/super-productivity/commit/dca0da989d) feat(plugins): add Todoist Sync to community plugins (#12542)
- [`bd821e48d0`](https://github.com/super-productivity/super-productivity/commit/bd821e48d0) Add Central Mission plugin to community plugins list (#12511)
- [`08c6dff73a`](https://github.com/super-productivity/super-productivity/commit/08c6dff73a) feat(plugins): add Done Calendar and Goal Dashboard to community plugins (#12260)
- [`4d24e8ef59`](https://github.com/super-productivity/super-productivity/commit/4d24e8ef59) feat(plugins): add Medication Log to the community catalog (#12627)
- [`b5410dcbf1`](https://github.com/super-productivity/super-productivity/commit/b5410dcbf1) feat(plugins): list Year Unwrapped community plugin (#12881)
- [`502ac08a55`](https://github.com/super-productivity/super-productivity/commit/502ac08a55) feat(plugins): update the four Ridonculous community plugins (#12877)
- [`e724d4e2a4`](https://github.com/super-productivity/super-productivity/commit/e724d4e2a4) fix(community-plugins): add Vikunja catalog entry (#10583)
- [`17044fb354`](https://github.com/super-productivity/super-productivity/commit/17044fb354) feat(plugins): update Daily Report / Reporte diario to 1.3.1 (#12485)
- [`44d09db671`](https://github.com/super-productivity/super-productivity/commit/44d09db671) Add Daily Report / Reporte diario community plugin (#12331)
- [`58a6ce9e9f`](https://github.com/super-productivity/super-productivity/commit/58a6ce9e9f) feat(plugins): add Liquid Glass UI to community plugins (#11812)
- [`8278046d7a`](https://github.com/super-productivity/super-productivity/commit/8278046d7a) feat(plugins): add install release for Joplin Notes Sync community plugin (#11716)
- [`a773ba8794`](https://github.com/super-productivity/super-productivity/commit/a773ba8794) feat(plugins): add Dynamic Time Board to community plugins (#11152)
- [`1df24ae87a`](https://github.com/super-productivity/super-productivity/commit/1df24ae87a) feat(plugins): list Cat Court and Desk Pet community plugins
- [`5e4affeee0`](https://github.com/super-productivity/super-productivity/commit/5e4affeee0) Move QuestArc to GitHub and bump version (#11852)
- [`d61045d200`](https://github.com/super-productivity/super-productivity/commit/d61045d200) feat(plugins): update Gamify to 1.1.1 (#11782)
- [`e072c41b64`](https://github.com/super-productivity/super-productivity/commit/e072c41b64) fix(plugins): remove dead Auto Tag Manager entry
- [`66e98535c4`](https://github.com/super-productivity/super-productivity/commit/66e98535c4) feat(plugins): bump Dashboard to 1.10.0 (#11821)
- [`4d2d5525c4`](https://github.com/super-productivity/super-productivity/commit/4d2d5525c4) fix(plugins): delist nonfunctional sp-mcp-bridge community plugin
- [`2629b7f79c`](https://github.com/super-productivity/super-productivity/commit/2629b7f79c) feat(plugins): add Gamify to community plugins (#11680)
- [`b42f5fbd21`](https://github.com/super-productivity/super-productivity/commit/b42f5fbd21) feat(plugins): enable one-click install for Dashboard 1.9.0 (#11611)
- [`4cb49f934e`](https://github.com/super-productivity/super-productivity/commit/4cb49f934e) feat(plugins): list Deadlines community plugin (#11362)
- [`879c8df8d3`](https://github.com/super-productivity/super-productivity/commit/879c8df8d3) feat(plugins): add Task Colors to the community catalog (#11491)
- [`131d341d55`](https://github.com/super-productivity/super-productivity/commit/131d341d55) feat(plugins): update Timesheet to 2.2.0 (#11390)
- [`7f7db17963`](https://github.com/super-productivity/super-productivity/commit/7f7db17963) feat(plugins): list Ridonculous plugins for one-click install (#11367)
- [`351af7cf2c`](https://github.com/super-productivity/super-productivity/commit/351af7cf2c) feat(plugins): list standalone markdown notes plugin (#11096)
- [`3e5b573362`](https://github.com/super-productivity/super-productivity/commit/3e5b573362) feat(plugins): add Timesheet to community plugins (#11224)
- [`c2ed566c08`](https://github.com/super-productivity/super-productivity/commit/c2ed566c08) feat(plugins): list monday.com issue provider in community plugins (#11133)

### New bundled plugin outside the fork scope (invoicing, Gantt, Obsidian, plugin builder)

New bundled plugin outside the fork scope (invoicing, Gantt, Obsidian, plugin builder).

- [`e89cffdd51`](https://github.com/super-productivity/super-productivity/commit/e89cffdd51) feat(obsidian): add optional plugin for tasks in vault notes (#12988)
- [`688354882e`](https://github.com/super-productivity/super-productivity/commit/688354882e) fix(plugins): keep task dependency links when a delete is undone (#12268)
- [`5d6f05fd18`](https://github.com/super-productivity/super-productivity/commit/5d6f05fd18) feat(plugins): add task dependencies and Gantt plugin (#12239)
- [`18dccd56cb`](https://github.com/super-productivity/super-productivity/commit/18dccd56cb) feat(plugins): add bundled invoicing plugin, off by default (#11854)
- [`ad4d7f3f01`](https://github.com/super-productivity/super-productivity/commit/ad4d7f3f01) fix(plugins): ignore code blocks tagged with other file names (#11603)
- [`4977f1a205`](https://github.com/super-productivity/super-productivity/commit/4977f1a205) fix(plugins): pick complete files from AI answers with snippets (#11598)
- [`6beef29bd1`](https://github.com/super-productivity/super-productivity/commit/6beef29bd1) fix(plugins): parse AI answers with untagged or file-named code blocks
- [`d1e6abf055`](https://github.com/super-productivity/super-productivity/commit/d1e6abf055) feat(plugins): embed API types in AI prompt
- [`91ba090445`](https://github.com/super-productivity/super-productivity/commit/91ba090445) feat(plugins): add guided Build your own plugin dialog
- [`5a6d557efc`](https://github.com/super-productivity/super-productivity/commit/5a6d557efc) feat(plugins): help AI assistants write working plugins (#11366)
- [`ae754d784d`](https://github.com/super-productivity/super-productivity/commit/ae754d784d) feat(plugins): make it easier for users to build their own plugins (#11345)

### Upstream store, rating or auto-update channel; the fork ships its own unsigned builds and manual updates

Upstream store, rating or auto-update channel; the fork ships its own unsigned builds and manual updates.

- [`721515781e`](https://github.com/super-productivity/super-productivity/commit/721515781e) fix(release): leave issue numbers out of the store texts (#12884)
- [`b36b846d4c`](https://github.com/super-productivity/super-productivity/commit/b36b846d4c) fix(release): end App Store notes on a whole line (#12867)
- [`1b22abc6bf`](https://github.com/super-productivity/super-productivity/commit/1b22abc6bf) feat(electron): let the Windows app update itself (#12755)
- [`35b62e34dd`](https://github.com/super-productivity/super-productivity/commit/35b62e34dd) fix(app): follow store rules for donations and ratings, list all languages on iOS (#12713)
- [`95408ec326`](https://github.com/super-productivity/super-productivity/commit/95408ec326) feat(rate): ask for a Store rating in Microsoft Store and Mac App Store builds (#12680)
- [`61cb7b02af`](https://github.com/super-productivity/super-productivity/commit/61cb7b02af) feat(release): upload MS Store appx via msstore CLI (#12600)
- [`6c215d2d9d`](https://github.com/super-productivity/super-productivity/commit/6c215d2d9d) feat(release): add Playwright script for MS Store upload (#12607)
- [`6f647ef1f7`](https://github.com/super-productivity/super-productivity/commit/6f647ef1f7) test(ci): shard Angular specs locally and across CI jobs (#11585)
- [`704f323e0a`](https://github.com/super-productivity/super-productivity/commit/704f323e0a) feat(android): hand legacy online mode over to the offline app (#11587)
- [`2ea4b32ed1`](https://github.com/super-productivity/super-productivity/commit/2ea4b32ed1) fix(build): declare URI scheme in the Microsoft Store appx manifest (#11553)

### Nested subtasks (three levels) and its follow-ups

Nested subtasks (three levels) and its follow-ups: changes the task model for every synced client.

- [`961c9d7107`](https://github.com/super-productivity/super-productivity/commit/961c9d7107) feat(caldav): import nested todos at once, keep three levels (#12797)
- [`df7769ea26`](https://github.com/super-productivity/super-productivity/commit/df7769ea26) fix(tasks): show open nested subtasks as open under a finished subtask (#12751)
- [`5b2b97f2f5`](https://github.com/super-productivity/super-productivity/commit/5b2b97f2f5) fix(tasks): keep a deeper nested task in its group (#12734)
- [`322c5fae92`](https://github.com/super-productivity/super-productivity/commit/322c5fae92) fix(subtasks): correct shortcuts, collapse buttons and drags of nested subtasks (#12695)
- [`5dde430d21`](https://github.com/super-productivity/super-productivity/commit/5dde430d21) feat(tasks): nest subtasks up to three levels (#12576)
- [`4378803051`](https://github.com/super-productivity/super-productivity/commit/4378803051) fix(tasks): keep nested subtasks out of group drags and sections

### Upstream redesign of a screen the fork has restyled (navigation, add bar, detail panel, menus, history, metrics, theme)

Upstream redesign of a screen the fork has restyled (navigation, add bar, detail panel, menus, history, metrics, theme).

- [`9ef15bdd10`](https://github.com/super-productivity/super-productivity/commit/9ef15bdd10) feat(theme): rework the macOS Liquid Glass theme (#12767)
- [`1f45e68a99`](https://github.com/super-productivity/super-productivity/commit/1f45e68a99) feat(onboarding): show one prompt on the first screen instead of two
- [`721179b7ef`](https://github.com/super-productivity/super-productivity/commit/721179b7ef) feat(tasks): show the add task bar's choices inside the bar (#12716)
- [`afa25143b0`](https://github.com/super-productivity/super-productivity/commit/afa25143b0) feat(work-view): draw a moon for the all-done state (#12589)
- [`fce500a8bf`](https://github.com/super-productivity/super-productivity/commit/fce500a8bf) feat(work-view): welcome users to an empty Today and empty projects (#12489)
- [`bce8e42d0f`](https://github.com/super-productivity/super-productivity/commit/bce8e42d0f) style(tasks): polish tags and links rows in detail panel (#12481)
- [`21f22896e9`](https://github.com/super-productivity/super-productivity/commit/21f22896e9) feat(history): one-column History with tidier day rows (#12463)
- [`4246f89f80`](https://github.com/super-productivity/super-productivity/commit/4246f89f80) feat(tasks): flat grouped rows in task detail panel (#12460)
- [`2a21dd6ff7`](https://github.com/super-productivity/super-productivity/commit/2a21dd6ff7) feat(metrics): replace stats table with a two-line summary (#12459)
- [`669417f7e6`](https://github.com/super-productivity/super-productivity/commit/669417f7e6) feat(nav): pin Search, Help and Settings in the phone drawer (#12456)
- [`42936b2785`](https://github.com/super-productivity/super-productivity/commit/42936b2785) feat(mobile-nav): make the panels button swappable by long-press (#12451)
- [`83fcdc839b`](https://github.com/super-productivity/super-productivity/commit/83fcdc839b) feat(tasks): polish the task context menu (#12449)
- [`b1494d214b`](https://github.com/super-productivity/super-productivity/commit/b1494d214b) feat(work-context): add quick Appearance picker and group menu (#12447)
- [`4168a0cba2`](https://github.com/super-productivity/super-productivity/commit/4168a0cba2) feat(tasks): declutter the task context menu (#12409)
- [`f61ca8a836`](https://github.com/super-productivity/super-productivity/commit/f61ca8a836) feat(search): search as a panel over the current view (#12393)
- [`306649d6b6`](https://github.com/super-productivity/super-productivity/commit/306649d6b6) style(schedule): calendar events read as real commitments (#12387)
- [`1e8be9b024`](https://github.com/super-productivity/super-productivity/commit/1e8be9b024) style(tasks): bleed current task, keep its tint when selected
- [`63db5b7988`](https://github.com/super-productivity/super-productivity/commit/63db5b7988) style(tasks): round the current task's corners in square themes
- [`c0ea8f0ecd`](https://github.com/super-productivity/super-productivity/commit/c0ea8f0ecd) style(schedule): one frame for the create-task field, no hint overlap (#12305)
- [`5c20fa8569`](https://github.com/super-productivity/super-productivity/commit/5c20fa8569) style(schedule): keep the time badge off event titles, fix narrow events (#12303)
- [`c8b9dc4ba9`](https://github.com/super-productivity/super-productivity/commit/c8b9dc4ba9) feat(tasks): align the context menu's quick rows and drop their grid lines (#12298)
- [`c4116d301e`](https://github.com/super-productivity/super-productivity/commit/c4116d301e) style(schedule): calmer week header and view toggle (#12302)
- [`479029ea42`](https://github.com/super-productivity/super-productivity/commit/479029ea42) feat(tasks): toggle tags from chips in the task context menu (#12294)
- [`b6825ec557`](https://github.com/super-productivity/super-productivity/commit/b6825ec557) feat(tasks): set priority inline in the task context menu (#12289)
- [`a3f1c32381`](https://github.com/super-productivity/super-productivity/commit/a3f1c32381) feat(mobile): label the bottom-bar icons (#12286)
- [`53cf0f121b`](https://github.com/super-productivity/super-productivity/commit/53cf0f121b) feat(schedule): filled event blocks, quieter header, fewer icons (#12287)
- [`7dc8d64fd1`](https://github.com/super-productivity/super-productivity/commit/7dc8d64fd1) feat(nav): reduce side nav row height for mouse users (#12284)
- [`c5d7020f5a`](https://github.com/super-productivity/super-productivity/commit/c5d7020f5a) feat(nav): remove close button from mobile nav drawer (#12279)
- [`d444f4274e`](https://github.com/super-productivity/super-productivity/commit/d444f4274e) feat(plugins): show plugins as compact rows in Features, Integrations and Community tabs (#10942)
- [`d4cb580702`](https://github.com/super-productivity/super-productivity/commit/d4cb580702) style(theme): inset rounded menu highlights in Liquid Glass
- [`84307e0fd0`](https://github.com/super-productivity/super-productivity/commit/84307e0fd0) feat(mobile-nav): open the drawer with a swipe from the right edge (#11640)
- [`1195636dea`](https://github.com/super-productivity/super-productivity/commit/1195636dea) feat(ui): fast fade-through page transitions (#11452)
- [`9f44d38952`](https://github.com/super-productivity/super-productivity/commit/9f44d38952) refactor(ui): move global progress bar to header edge and drop its label (#11453)
- [`460c2ea1ac`](https://github.com/super-productivity/super-productivity/commit/460c2ea1ac) feat(plugins): upgrade plugin UI kit to match the app (#11447)
- [`5898bb0244`](https://github.com/super-productivity/super-productivity/commit/5898bb0244) feat(startup): app-shaped launch screen and smooth, fast first load (#11429)
- [`324b77b178`](https://github.com/super-productivity/super-productivity/commit/324b77b178) feat(onboarding): one-idea Inbox tip and a leaner last tour card (#11427)
- [`7ee4d19b74`](https://github.com/super-productivity/super-productivity/commit/7ee4d19b74) feat(tasks): group task context menu and quiet its icons (#11236)

### Plainspace

Plainspace: upstream-hosted team service, not part of Ultra Tasks.

- [`24aade86d2`](https://github.com/super-productivity/super-productivity/commit/24aade86d2) feat(supersync): self-host Plainspace next to SuperSync (#12567)
- [`0c7a6c175a`](https://github.com/super-productivity/super-productivity/commit/0c7a6c175a) fix(plainspace): offer to remove link when Space is deleted (#12235)
- [`718aed4ce8`](https://github.com/super-productivity/super-productivity/commit/718aed4ce8) feat(plainspace): manage shared tasks from the project context menu (#12108)
- [`2579f7b266`](https://github.com/super-productivity/super-productivity/commit/2579f7b266) feat(plainspace): show team ownership and claim tasks in the project list (#12100)

### Views / Smart Lists / view editor

Views / Smart Lists / view editor: the fork keeps lists, sections and project boards instead (excluded in the November review).

- [`b9df772d19`](https://github.com/super-productivity/super-productivity/commit/b9df772d19) feat(boards): sort views by project (#11846)
- [`498867a23b`](https://github.com/super-productivity/super-productivity/commit/498867a23b) feat(config): allow a single view as the default start page (#11961)
- [`896f3d0d45`](https://github.com/super-productivity/super-productivity/commit/896f3d0d45) fix(boards): smooth list/board switch in view editor (#11584)
- [`db110727a1`](https://github.com/super-productivity/super-productivity/commit/db110727a1) feat(task-view-customizer): only offer "Save as view" when a sort, group or filter is active (#11501)
- [`63dbedf193`](https://github.com/super-productivity/super-productivity/commit/63dbedf193) fix(views): make the view editor's drag handle reachable by touch (#11450)
- [`334ad46bce`](https://github.com/super-productivity/super-productivity/commit/334ad46bce) feat(views): redesign the view editor with rule chips (#11428)
- [`25c06254a6`](https://github.com/super-productivity/super-productivity/commit/25c06254a6) feat(views): done inline, flat sections, pinned view, prefilled add bar (#11426)
- [`199bf4bdef`](https://github.com/super-productivity/super-productivity/commit/199bf4bdef) feat(views): Save as view keeps done tasks, keyboard in the view menu (#11400)
- [`bad9e67ffa`](https://github.com/super-productivity/super-productivity/commit/bad9e67ffa) feat(views): rows on phones, card/row parity and long columns (#11395)
- [`2de7811915`](https://github.com/super-productivity/super-productivity/commit/2de7811915) refactor(views): simplify views: editor from the filter button, panel split, rule table, plan doc (#11392)
- [`5c0457dbe9`](https://github.com/super-productivity/super-productivity/commit/5c0457dbe9) Smart Lists (#11349)

### Moves a built-in provider into a bundled plugin; conflicts with the fork connection settings and sign-in

Moves a built-in provider into a bundled plugin; conflicts with the fork connection settings and sign-in.

- [`1784d10b03`](https://github.com/super-productivity/super-productivity/commit/1784d10b03) feat(plugins): migrate OpenProject and CalDAV todos to bundled plugins (#12371)
- [`36658ba94b`](https://github.com/super-productivity/super-productivity/commit/36658ba94b) feat(plugins): migrate GitLab to a bundled plugin (#11547)

### AI Command plugin

AI Command plugin: excluded in the November review; sends task text to third parties.

- [`2b2c8628e1`](https://github.com/super-productivity/super-productivity/commit/2b2c8628e1) feat(ai-command): add to today, row menu, multi-select, kept panel (#11494)
- [`f5a4ad302e`](https://github.com/super-productivity/super-productivity/commit/f5a4ad302e) fix(ai-command): declare dataSharing for the bundled plugin (#11451)
- [`8a12205fce`](https://github.com/super-productivity/super-productivity/commit/8a12205fce) feat(ai-command): add AI Command plugin, bundled and off by default (#11443)

## Not needed

A later upstream commit replaced these, they change a screen or feature that the fork built differently, or the fork already solves the problem another way.

- [`62c5034cfb`](https://github.com/super-productivity/super-productivity/commit/62c5034cfb) Improve UX/UI (English) (#10845)
- [`dfb197329a`](https://github.com/super-productivity/super-productivity/commit/dfb197329a) ci(flathub): fill metainfo release description from release Highlights (#12219)
- [`1203411857`](https://github.com/super-productivity/super-productivity/commit/1203411857) fix(sync): name all tasks at stake when a synced device joins an account (#12920)
- [`f75370e087`](https://github.com/super-productivity/super-productivity/commit/f75370e087) fix(sync): show stored settings when switching sync provider (#12832)
- [`31b6efb793`](https://github.com/super-productivity/super-productivity/commit/31b6efb793) fix(sync): keep an entity deleted when an unsent edit beats only an older one (#12919)
- [`2b630a483d`](https://github.com/super-productivity/super-productivity/commit/2b630a483d) fix(sync): keep a task deleted between two edits of another device (#12902)
- [`b964c42559`](https://github.com/super-productivity/super-productivity/commit/b964c42559) fix(sync): remember a former sync after compaction removed all its ops (#12901)
- [`c3c521d9ae`](https://github.com/super-productivity/super-productivity/commit/c3c521d9ae) fix(tasks): add the task when the bar closes right after Enter (#12894)
- [`3672aca444`](https://github.com/super-productivity/super-productivity/commit/3672aca444) fix(sync): drop rejected full-state ops too when adopting a snapshot (#12893)
- [`bacd6ded07`](https://github.com/super-productivity/super-productivity/commit/bacd6ded07) feat(tasks): duplicate selected tasks in place (#11779)
- [`3df7d5bb6a`](https://github.com/super-productivity/super-productivity/commit/3df7d5bb6a) fix(sync): don't treat a transient WebDAV 404 as a remote reset (#12879)
- [`8228eec94d`](https://github.com/super-productivity/super-productivity/commit/8228eec94d) fix(sync): retire a device's stale own import when adopting a file snapshot (#12862)
- [`7c3b50079e`](https://github.com/super-productivity/super-productivity/commit/7c3b50079e) fix(tasks): complete a task when its circle is tapped on touch (#12859)
- [`ab439b30b1`](https://github.com/super-productivity/super-productivity/commit/ab439b30b1) docs(sync): name the reminder among what a replayed transfer clears
- [`ebe73c6d40`](https://github.com/super-productivity/super-productivity/commit/ebe73c6d40) feat(ms-todo-import): import every list, completed tasks and their dates (#12719)
- [`c8970d757c`](https://github.com/super-productivity/super-productivity/commit/c8970d757c) feat(ios): add an add-task button to the home screen widget (#12775)
- [`5b5093ce43`](https://github.com/super-productivity/super-productivity/commit/5b5093ce43) fix: point in-app GitHub issue links to valid issue templates (#12505)
- [`327d9c67f6`](https://github.com/super-productivity/super-productivity/commit/327d9c67f6) feat(linear): backlog filter, sub-issues, team and project pickers (#11276)
- [`e516de0e6f`](https://github.com/super-productivity/super-productivity/commit/e516de0e6f) feat(simple-counter): add completion sound and notifications for timed habits (#12507)
- [`1f593be3d6`](https://github.com/super-productivity/super-productivity/commit/1f593be3d6) fix(sync): ask when returning to an earlier SuperSync account (#12795)
- [`d6c03263d4`](https://github.com/super-productivity/super-productivity/commit/d6c03263d4) test(sync): let the drag-out case hit the removal anchor
- [`0d036c6882`](https://github.com/super-productivity/super-productivity/commit/0d036c6882) test(sync): cover section edits over the REST API across devices
- [`19a3d00719`](https://github.com/super-productivity/super-productivity/commit/19a3d00719) fix(boards): keep the logical day when moving timed tasks (#12782)
- [`4ab056bb29`](https://github.com/super-productivity/super-productivity/commit/4ab056bb29) feat(tasks): start and pause tracking from the done box on touch (#12123)
- [`1bfc67b401`](https://github.com/super-productivity/super-productivity/commit/1bfc67b401) fix(tasks): keep the title of a full add task bar in view (#12766)
- [`cf84e36129`](https://github.com/super-productivity/super-productivity/commit/cf84e36129) build(plugins): build every bundled plugin in plugins:build (#12014)
- [`158109c50d`](https://github.com/super-productivity/super-productivity/commit/158109c50d) feat(electron): open new installs wider and calm the first start (#12752)
- [`80fae8f1d4`](https://github.com/super-productivity/super-productivity/commit/80fae8f1d4) fix(sync): keep both sides after a new Dropbox or OneDrive sign-in (#12739)
- [`3167a27d4c`](https://github.com/super-productivity/super-productivity/commit/3167a27d4c) fix(sync): keep SuperSync sign-ins valid without an end date (#12736)
- [`b51991716c`](https://github.com/super-productivity/super-productivity/commit/b51991716c) fix(tasks): keep the words typed last when a task is added mid-parse (#11628)
- [`d69d6912b9`](https://github.com/super-productivity/super-productivity/commit/d69d6912b9) fix(plugins): declare tracked time in CalDAV Events data sharing
- [`c44b37d86f`](https://github.com/super-productivity/super-productivity/commit/c44b37d86f) fix(sync): don't drop the sync after setting the password (#12678)
- [`7e42b6dd3b`](https://github.com/super-productivity/super-productivity/commit/7e42b6dd3b) test(e2e): avoid live clock swaps and mid-animation menu clicks (#12626)
- [`14be52d321`](https://github.com/super-productivity/super-productivity/commit/14be52d321) fix(sync): keep the newest day when a plan crosses tracking (#12628)
- [`c81cdef6d4`](https://github.com/super-productivity/super-productivity/commit/c81cdef6d4) fix(sync): update parent totals when a subtask syncs as a row (#12624)
- [`7171e21ae4`](https://github.com/super-productivity/super-productivity/commit/7171e21ae4) ci(android): cache test dependencies from master builds
- [`8343ad8195`](https://github.com/super-productivity/super-productivity/commit/8343ad8195) fix(sync): let Free up space pass a stuck full-state op (#12583)
- [`c2dbb19e70`](https://github.com/super-productivity/super-productivity/commit/c2dbb19e70) fix(sync-providers): cap error body scan to stop ReDoS hangs (#12549)
- [`794307b627`](https://github.com/super-productivity/super-productivity/commit/794307b627) fix(settings): clip tab hover and press ripple to the rounded corners (#10940)
- [`9185f65d9b`](https://github.com/super-productivity/super-productivity/commit/9185f65d9b) docs: point remaining wiki links to super-productivity.com/docs
- [`63f778da81`](https://github.com/super-productivity/super-productivity/commit/63f778da81) fix(e2e): allow Podman via COMPOSE env var (#12209)
- [`bd16cbeece`](https://github.com/super-productivity/super-productivity/commit/bd16cbeece) feat(supersync): open the WebSocket with a short-lived ticket, not the JWT (#12471)
- [`431eb4d786`](https://github.com/super-productivity/super-productivity/commit/431eb4d786) feat(supersync): release image that serves the web app at /app/ (#12470)
- [`3eb0c0da83`](https://github.com/super-productivity/super-productivity/commit/3eb0c0da83) feat(daily-summary): hide empty time parts and link week to History (#12458)
- [`4811a3ff29`](https://github.com/super-productivity/super-productivity/commit/4811a3ff29) test(android): wait for alarm cancel before focus alarm test (#12439)
- [`c4d63781fc`](https://github.com/super-productivity/super-productivity/commit/c4d63781fc) Android ring mode notification sound issues (#12421)
- [`96a97fefdb`](https://github.com/super-productivity/super-productivity/commit/96a97fefdb) fix(sync): close the SuperSync WebSocket when sync is turned off (#12357)
- [`63ff761594`](https://github.com/super-productivity/super-productivity/commit/63ff761594) fix(sync): wait for pending writes on quit when the quit sync bounces (#12349)
- [`d288c9b57f`](https://github.com/super-productivity/super-productivity/commit/d288c9b57f) fix(sync): let Disable Encryption complete after another device turned it off (#12361)
- [`06b6442be0`](https://github.com/super-productivity/super-productivity/commit/06b6442be0) refactor(sync): remove dead code in conflict detection and resolution (#12346)
- [`b009998a57`](https://github.com/super-productivity/super-productivity/commit/b009998a57) refactor(sync): remove unused error classes, vector-clock helpers, upload options and imex members (#12347)
- [`2adb791c1d`](https://github.com/super-productivity/super-productivity/commit/2adb791c1d) chore(lint): drop require-entity-registry, which has nothing to check (#12351)
- [`c5382f1347`](https://github.com/super-productivity/super-productivity/commit/c5382f1347) fix(ui): render button text in the app typeface (#12332)
- [`185e810cef`](https://github.com/super-productivity/super-productivity/commit/185e810cef) feat(screenshots): capture homepage chapters in one demo story
- [`4a942d01fe`](https://github.com/super-productivity/super-productivity/commit/4a942d01fe) fix(tasks): open menu submenus level with their trigger (#12308)
- [`be3a1b1812`](https://github.com/super-productivity/super-productivity/commit/be3a1b1812) test: destroy the TestBed module after each spec (~40% faster unit tests) (#12295)
- [`dddcd8977d`](https://github.com/super-productivity/super-productivity/commit/dddcd8977d) test(screenshots): add website homepage hero capture
- [`c317345092`](https://github.com/super-productivity/super-productivity/commit/c317345092) test(sync): assert key cache clears in remaining encryption specs (#12293)
- [`65045c09ad`](https://github.com/super-productivity/super-productivity/commit/65045c09ad) fix(work-view): keep scrolling over phone status tooltips
- [`f9d1c2f725`](https://github.com/super-productivity/super-productivity/commit/f9d1c2f725) feat(work-view): explain phone status numbers on tap
- [`3c4efc679e`](https://github.com/super-productivity/super-productivity/commit/3c4efc679e) fix(ui): clarify empty Inbox, Worklog and Metrics copy (#12277)
- [`90e2d01a2c`](https://github.com/super-productivity/super-productivity/commit/90e2d01a2c) fix(sync): persist the repaired archive after file snapshot hydration (#12198)
- [`826926e5f1`](https://github.com/super-productivity/super-productivity/commit/826926e5f1) fix(sync): ask instead of skipping a REPAIR over missing ops (#12249)
- [`ba469f8a4a`](https://github.com/super-productivity/super-productivity/commit/ba469f8a4a) feat(widget): port the Android home screen widget to iOS via WidgetKit (#12212)
- [`d5acaa89fa`](https://github.com/super-productivity/super-productivity/commit/d5acaa89fa) style(ui): move the last raw state alphas to --state-\* tokens (#11209)
- [`b9d468d36f`](https://github.com/super-productivity/super-productivity/commit/b9d468d36f) fix(sync): fix four sync audit findings (#12192)
- [`883d0b677a`](https://github.com/super-productivity/super-productivity/commit/883d0b677a) feat(ci): suggest docs pages on new Q&A discussions (dry run) (#12052)
- [`2efd85fe16`](https://github.com/super-productivity/super-productivity/commit/2efd85fe16) feat(schedule): open all-tasks list from day panel hint (#12065)
- [`2d7ac63fc2`](https://github.com/super-productivity/super-productivity/commit/2d7ac63fc2) fix(sync): keep done and add to Today when edits cross (#12036)
- [`511e5844a7`](https://github.com/super-productivity/super-productivity/commit/511e5844a7) test(sync): point move:20725012 pin at accepted residual #11892 (#12037)
- [`b6cc2da120`](https://github.com/super-productivity/super-productivity/commit/b6cc2da120) ci(electron): run the idle-resume regression in CI (#11911)
- [`ea3f2e1f65`](https://github.com/super-productivity/super-productivity/commit/ea3f2e1f65) fix(header): open project settings when clicking the title on a tasklist (#11793)
- [`72283395de`](https://github.com/super-productivity/super-productivity/commit/72283395de) feat(video): add a Microsoft To Do migration reel and update the import docs (#11926)
- [`3a36027037`](https://github.com/super-productivity/super-productivity/commit/3a36027037) fix(sync): keep same-sync edits when a task snapshot restores it (#11899)
- [`1617626a6f`](https://github.com/super-productivity/super-productivity/commit/1617626a6f) docs(wiki): replace GitHub Wiki pages with stubs linking to the website (#11907)
- [`67a65bb9fb`](https://github.com/super-productivity/super-productivity/commit/67a65bb9fb) docs(sync): say a kept time delta does not block the #11184 re-send
- [`4f1b475707`](https://github.com/super-productivity/super-productivity/commit/4f1b475707) feat(help): link in-app help to the website docs (#11901)
- [`6239650c41`](https://github.com/super-productivity/super-productivity/commit/6239650c41) docs(notice): credit the vendored signs-of-ai-writing Vale rules
- [`8ab7043044`](https://github.com/super-productivity/super-productivity/commit/8ab7043044) docs: link the published docs at super-productivity.com/docs (#11904)
- [`a15689ff62`](https://github.com/super-productivity/super-productivity/commit/a15689ff62) docs: initialize directory structure for new docs (#10598)
- [`ff756e0e33`](https://github.com/super-productivity/super-productivity/commit/ff756e0e33) fix(sync): re-send local edits that lose to opaque remote ops (#11884)
- [`cc492b1177`](https://github.com/super-productivity/super-productivity/commit/cc492b1177) fix(simple-counter): save stopwatch time on desktop quit with sync off
- [`5940dd7f68`](https://github.com/super-productivity/super-productivity/commit/5940dd7f68) feat(sync): show a distinct syncing icon #10224 (#11844)
- [`6c02dae393`](https://github.com/super-productivity/super-productivity/commit/6c02dae393) refactor(root-store): centralize the task-shared meta-reducer wrapper #7919 (#11434)
- [`9980fd76f2`](https://github.com/super-productivity/super-productivity/commit/9980fd76f2) fix(sync): keep saving tracked time on desktop quit when manual-only (#11842)
- [`fb3cdd14ca`](https://github.com/super-productivity/super-productivity/commit/fb3cdd14ca) fix(sync): skip sync on desktop quit when manual-only (#11836)
- [`06f746a8d4`](https://github.com/super-productivity/super-productivity/commit/06f746a8d4) fix(sync): keep tracked time when two devices create one repeat instance (#11834)
- [`a97cc05270`](https://github.com/super-productivity/super-productivity/commit/a97cc05270) feat(screenshots): add captioned Play phone set for listing A/B test
- [`a49119c851`](https://github.com/super-productivity/super-productivity/commit/a49119c851) feat(work-view): add task button on section and group headers (#11758)
- [`86008c2310`](https://github.com/super-productivity/super-productivity/commit/86008c2310) docs(sync): add private CA guide for Android WebDAV (#11750)
- [`01149fbae6`](https://github.com/super-productivity/super-productivity/commit/01149fbae6) ci(e2e): shard the regular E2E suite by measured duration
- [`0e7be763af`](https://github.com/super-productivity/super-productivity/commit/0e7be763af) refactor(sync): move OAuth provider setup out of the sync wrapper (#11733)
- [`a8642b0ef7`](https://github.com/super-productivity/super-productivity/commit/a8642b0ef7) refactor(sync): move the USE_REMOTE rebuild out of the op-log sync service (#11723)
- [`2b1152b17c`](https://github.com/super-productivity/super-productivity/commit/2b1152b17c) ci(e2e): split the sync suites by measured duration and drop two queued CI jobs (#11721)
- [`862405be17`](https://github.com/super-productivity/super-productivity/commit/862405be17) refactor(sync): move the SuperSync setup encryption prompt out of the sync wrapper (#11708)
- [`b653fc8be9`](https://github.com/super-productivity/super-productivity/commit/b653fc8be9) fix(sync): read a task move as a projectId write so a concurrent edit survives it (#11687)
- [`a3a9095d9c`](https://github.com/super-productivity/super-productivity/commit/a3a9095d9c) feat(sync): name failed ops in the log and triage fuzz findings (#11701)
- [`c50893d8d5`](https://github.com/super-productivity/super-productivity/commit/c50893d8d5) fix(supersync): keep sending retained ops before a causal REPAIR (#11688)
- [`108534af29`](https://github.com/super-productivity/super-productivity/commit/108534af29) test(sync): add a second project and task moves to the sync fuzz harness (#11683)
- [`9456a57185`](https://github.com/super-productivity/super-productivity/commit/9456a57185) chore(sync): drop dead excluded server tests, stale docs and unused exports (#11676)
- [`129620f701`](https://github.com/super-productivity/super-productivity/commit/129620f701) fix(plugins): GitLab data-sharing disclosure, issue links and dead filter setting (#11597)
- [`079ac0d919`](https://github.com/super-productivity/super-productivity/commit/079ac0d919) chore(agents): remove dangling skills link, fix translate pipe in command (#11596)
- [`760dfcedfd`](https://github.com/super-productivity/super-productivity/commit/760dfcedfd) docs(agents): document typecheck and share .claude commands
- [`28ef40475c`](https://github.com/super-productivity/super-productivity/commit/28ef40475c) refactor(project): keep sidebar visibility in the sidebar menu only (#11574)
- [`677251b3bd`](https://github.com/super-productivity/super-productivity/commit/677251b3bd) fix(log): redact OS home folder from exported logs
- [`ecc6ba0629`](https://github.com/super-productivity/super-productivity/commit/ecc6ba0629) feat(screenshots): native window capture for Flathub (KDE auto, GNOME prompt) (#11497)
- [`88d81e14dd`](https://github.com/super-productivity/super-productivity/commit/88d81e14dd) fix(nav): drop separator between boards and projects sections
- [`55198f6e49`](https://github.com/super-productivity/super-productivity/commit/55198f6e49) fix(sync): drop locally deleted tags from remote archived tasks (#11466) (#11477)
- [`f7d6818a1e`](https://github.com/super-productivity/super-productivity/commit/f7d6818a1e) refactor(op-log): remove test-only appendBatch and no-op cache invalidation (#11473)
- [`2016f34796`](https://github.com/super-productivity/super-productivity/commit/2016f34796) feat(sync): simpler SuperSync setup (#11442)
- [`b79e556629`](https://github.com/super-productivity/super-productivity/commit/b79e556629) test: speed up slow specs (fake-indexeddb 6.2.7, plainspace retry) (#11324)
- [`f6f97b31dc`](https://github.com/super-productivity/super-productivity/commit/f6f97b31dc) fix(window): repair macOS drag dead zones and refine the nav divider (#10176)
- [`9c920a501c`](https://github.com/super-productivity/super-productivity/commit/9c920a501c) feat(daily-summary): wrap up the week on Fridays (#11259)
- [`05d3bf4d0a`](https://github.com/super-productivity/super-productivity/commit/05d3bf4d0a) fix(sync): revert keep-pending on catch-up file snapshot (#11142) (#11168)
- [`1df35f78b3`](https://github.com/super-productivity/super-productivity/commit/1df35f78b3) feat(supersync): prepare the AI assistant connector for directories
- [`009e3a96fb`](https://github.com/super-productivity/super-productivity/commit/009e3a96fb) fix(sync): let section moves of different tasks commute (#10969) (#11141)
- [`3659efb239`](https://github.com/super-productivity/super-productivity/commit/3659efb239) feat(onboarding): skip repeated swipe step and mention import
- [`29ef81f636`](https://github.com/super-productivity/super-productivity/commit/29ef81f636) docs(readme): reposition tagline on focused private work
- [`a21a222dd9`](https://github.com/super-productivity/super-productivity/commit/a21a222dd9) fix(plugins): keep a new refresh token from the token refresh (#13056)
- [`dc26e46a19`](https://github.com/super-productivity/super-productivity/commit/dc26e46a19) fix(ui): open Habits on a long press of the mobile header button (#13041)
- [`c51599b681`](https://github.com/super-productivity/super-productivity/commit/c51599b681) fix(theme): show only the name of an installed theme in the closed select (#12953)
- [`56909a0262`](https://github.com/super-productivity/super-productivity/commit/56909a0262) fix(search): treat a final sigma and a medial sigma as one letter (#12914)
- [`7f8dfecb5e`](https://github.com/super-productivity/super-productivity/commit/7f8dfecb5e) fix(caldav): add the trailing slash to the server URL (#12406)
- [`bfb0fd25fc`](https://github.com/super-productivity/super-productivity/commit/bfb0fd25fc) feat(plugins): make plugin management page searchable (#12504)
- [`98b273e192`](https://github.com/super-productivity/super-productivity/commit/98b273e192) feat(plugin): add estimate support for gitlab (#12538)
- [`2d77d5d06e`](https://github.com/super-productivity/super-productivity/commit/2d77d5d06e) feat(plugin-api): read project folders and move projects into them (#10490)
- [`a9ab003957`](https://github.com/super-productivity/super-productivity/commit/a9ab003957) refactor(markdown): share selection updates for list and quote formatting (#12645)
- [`cd428c5c60`](https://github.com/super-productivity/super-productivity/commit/cd428c5c60) feat(tasks): show the year on due-date badges outside the current year (#11242)
- [`d5a4ff753a`](https://github.com/super-productivity/super-productivity/commit/d5a4ff753a) fix(plugins): make plugin lint commands run (#13001)
- [`d7228380f5`](https://github.com/super-productivity/super-productivity/commit/d7228380f5) feat(task-repeat): offer notes of a copy for the whole recurring task (#12917)
- [`c104d0ad4a`](https://github.com/super-productivity/super-productivity/commit/c104d0ad4a) feat(task-repeat): finish the next copy of a recurring task before its day (#12913)
- [`27a87f5bc9`](https://github.com/super-productivity/super-productivity/commit/27a87f5bc9) feat(task-repeat): show when each recurring task comes next in its project (#12883)
- [`8aea138633`](https://github.com/super-productivity/super-productivity/commit/8aea138633) fix(shortcuts): keep W on a view and focus its first task (#12461)
- [`f595d1cb80`](https://github.com/super-productivity/super-productivity/commit/f595d1cb80) fix(plugins): show the loading icon when animations are off
- [`023f1b44b0`](https://github.com/super-productivity/super-productivity/commit/023f1b44b0) feat(electron): make open-task links clickable in notes and titles (#12798)
- [`d398e486ca`](https://github.com/super-productivity/super-productivity/commit/d398e486ca) fix(right-panel): keep the wallpaper overlay from dimming the side panel (#12788)
- [`509bd398c1`](https://github.com/super-productivity/super-productivity/commit/509bd398c1) feat(caldav): add opt-in push of planned date and deadline (#12721)
- [`845258b124`](https://github.com/super-productivity/super-productivity/commit/845258b124) fix(side-nav): show one button per section at rest and let Tab reach all
- [`f03eb91eb9`](https://github.com/super-productivity/super-productivity/commit/f03eb91eb9) feat(settings): make switched-off features easy to find and switch on (#12757)
- [`483ac90cd6`](https://github.com/super-productivity/super-productivity/commit/483ac90cd6) feat(ms-todo-import): run the import in the Android and iOS apps (#12712)
- [`4b2c062d8d`](https://github.com/super-productivity/super-productivity/commit/4b2c062d8d) fix(import): say on phones where the Microsoft To Do import runs (#12681)
- [`6573e5e12e`](https://github.com/super-productivity/super-productivity/commit/6573e5e12e) fix(right-panel): keep the detail panel readable over a background image (#12671)
- [`04f8029713`](https://github.com/super-productivity/super-productivity/commit/04f8029713) fix(gitlab): let a new setup be saved without a scope (#12686)
- [`241202d252`](https://github.com/super-productivity/super-productivity/commit/241202d252) refactor(planner): remove unused add-tomorrow-to-today code (#12636)
- [`2c1f87726c`](https://github.com/super-productivity/super-productivity/commit/2c1f87726c) fix(planner): keep a task's time when its old planner day starts (#12625)
- [`14b283cf47`](https://github.com/super-productivity/super-productivity/commit/14b283cf47) fix(build): resolve NG8011 and NG8113 template warnings
- [`ed87142477`](https://github.com/super-productivity/super-productivity/commit/ed87142477) fix(tasks): keep schedule date from overlapping its icon (#12570)
- [`873d21cd81`](https://github.com/super-productivity/super-productivity/commit/873d21cd81) feat(tasks): show parent row right below title in detail panel
- [`69c3f8607f`](https://github.com/super-productivity/super-productivity/commit/69c3f8607f) fix(date): show quick-date tooltip month-first under ISO 8601 (#12569)
- [`c6f34c45b6`](https://github.com/super-productivity/super-productivity/commit/c6f34c45b6) fix(work-context): skip updated snack for live edits in appearance and settings (#12550)
- [`2b75ba798e`](https://github.com/super-productivity/super-productivity/commit/2b75ba798e) fix(security): confine clipboard image IPC to its dir (#12526)
- [`2d96e3aeb2`](https://github.com/super-productivity/super-productivity/commit/2d96e3aeb2) feat(habits): add avoid direction for habit streaks (#12078)
- [`5181a26b36`](https://github.com/super-productivity/super-productivity/commit/5181a26b36) fix(gitlab): map issue description to task notes (#12397)
- [`2b44cd28ca`](https://github.com/super-productivity/super-productivity/commit/2b44cd28ca) feat(tasks): show empty links and tags as chips in task detail (#12288)
- [`ad172563c5`](https://github.com/super-productivity/super-productivity/commit/ad172563c5) fix(settings): grow wrapped tabs for long translations
- [`6156bea0ae`](https://github.com/super-productivity/super-productivity/commit/6156bea0ae) fix(settings): fit labeled tabs at every page width
- [`2820772982`](https://github.com/super-productivity/super-productivity/commit/2820772982) fix(settings): always show tab labels next to icons
- [`29c72e2b8a`](https://github.com/super-productivity/super-productivity/commit/29c72e2b8a) feat(work-view): rewrite Inbox empty state around capture (#12273)
- [`8ff316f93a`](https://github.com/super-productivity/super-productivity/commit/8ff316f93a) fix(sync): keep done and add to Today for tasks with a reminder (#12222)
- [`1c6671b747`](https://github.com/super-productivity/super-productivity/commit/1c6671b747) feat(tasks): add open-task protocol action and copy task link #9941 (#11887)
- [`1616966a7a`](https://github.com/super-productivity/super-productivity/commit/1616966a7a) feat(capture): let create_task file a task into a named project (#11280)
- [`42c2c184e9`](https://github.com/super-productivity/super-productivity/commit/42c2c184e9) refactor(electron): extract and test before-close hold handlers (#11882)
- [`4976f64c73`](https://github.com/super-productivity/super-productivity/commit/4976f64c73) feat(mcp) add get/set/stop task tracking (#11860)
- [`70f7982203`](https://github.com/super-productivity/super-productivity/commit/70f7982203) feat(plugins): add task detail blocks for plugins (#11894)
- [`9936cbbb5c`](https://github.com/super-productivity/super-productivity/commit/9936cbbb5c) Fix widget tap stalls, preserve task schedules, and protect private exports (#12081)
- [`52016ad40e`](https://github.com/super-productivity/super-productivity/commit/52016ad40e) feat(help): text help toggle, trimmed help texts, docs links (#12060)
- [`c59f891d1d`](https://github.com/super-productivity/super-productivity/commit/c59f891d1d) feat(imex): group import/export settings by purpose (#12053)
- [`907c09b016`](https://github.com/super-productivity/super-productivity/commit/907c09b016) refactor(tasks): task scheduling facade (#11993)
- [`03674f0994`](https://github.com/super-productivity/super-productivity/commit/03674f0994) feat(mcp): added tags to createTask (#11863)
- [`b20ca10d50`](https://github.com/super-productivity/super-productivity/commit/b20ca10d50) fix(plugins): share one init run so iframe views get first API replies
- [`4456e7b435`](https://github.com/super-productivity/super-productivity/commit/4456e7b435) refactor(issue-providers): consolidate transition and field-read helpers #7914 (#11849)
- [`6d5bf47be5`](https://github.com/super-productivity/super-productivity/commit/6d5bf47be5) refactor(tasks): #8299 refactor archives to TaskArchiveOrchestrator (#11738)
- [`c956d81d9b`](https://github.com/super-productivity/super-productivity/commit/c956d81d9b) fix(linear): keep issue identifier in refreshed titles (#11820)
- [`50ab2ddb26`](https://github.com/super-productivity/super-productivity/commit/50ab2ddb26) feat(plugins): repeat configs via plugin API, import Todoist repeats (#11853)
- [`bbf6c5cf72`](https://github.com/super-productivity/super-productivity/commit/bbf6c5cf72) feat(assistant-access): create_task takes a deadline and an estimate (#11593)
- [`36580ec5e5`](https://github.com/super-productivity/super-productivity/commit/36580ec5e5) fix(mobile-bottom-nav): open the destination picked from slot menu (#11752)
- [`b00eafdc8c`](https://github.com/super-productivity/super-productivity/commit/b00eafdc8c) feat(schedule): list overdue tasks in the day panel (#11703)
- [`68c7c20efc`](https://github.com/super-productivity/super-productivity/commit/68c7c20efc) feat(caldav): auto import todos by default for new providers
- [`08c6052018`](https://github.com/super-productivity/super-productivity/commit/08c6052018) fix(electron): trust self-signed hosts of configs under test and scheme-less URLs (#11601)
- [`3ea884c32b`](https://github.com/super-productivity/super-productivity/commit/3ea884c32b) fix(electron): accept invalid certs only for configured hosts (#11569)
- [`dcc3d96481`](https://github.com/super-productivity/super-productivity/commit/dcc3d96481) feat(ui): polish animations and follow OS reduced motion
- [`3208324def`](https://github.com/super-productivity/super-productivity/commit/3208324def) refactor(issue): share dotted-path field reads in issue content #7914 (#11211)
- [`e20c20eca0`](https://github.com/super-productivity/super-productivity/commit/e20c20eca0) fix(ui): tokenize inline input and schedule preview z-indexes (#11135)
- [`cd7edf63ee`](https://github.com/super-productivity/super-productivity/commit/cd7edf63ee) refactor(plugins): drop pass-through API mappers and share sync-value extraction #7916 (#11018)
- [`f7626d1e80`](https://github.com/super-productivity/super-productivity/commit/f7626d1e80) fix(startup): center launch logo on window; skip tip after quick starts (#11531)
- [`0ae49b2aa2`](https://github.com/super-productivity/super-productivity/commit/0ae49b2aa2) feat(plugins): show what data plugins send off the device (#11444)
- [`c168239c73`](https://github.com/super-productivity/super-productivity/commit/c168239c73) fix(boards): clarify completion behavior with tag filters (#11418)
- [`7a2f66e608`](https://github.com/super-productivity/super-productivity/commit/7a2f66e608) feat(settings): show the time tracking switch on the Time & Tracking tab (#11363)
- [`259bfdfa09`](https://github.com/super-productivity/super-productivity/commit/259bfdfa09) feat(tasks): added user hint and button for deadlines in add task bar (#11146)
- [`7f10968868`](https://github.com/super-productivity/super-productivity/commit/7f10968868) feat(daily-summary): show project icon instead of colored border (#11257)
- [`80573ec537`](https://github.com/super-productivity/super-productivity/commit/80573ec537) fix(schedule): hide drop-to-schedule hint in mobile bottom sheet (#11239)
- [`a045772091`](https://github.com/super-productivity/super-productivity/commit/a045772091) fix(electron): don't raise the window on resume/unlock (#10727)
- [`c11fd8d9e0`](https://github.com/super-productivity/super-productivity/commit/c11fd8d9e0) fix(plugins): enforce minimum app version (#11019)
- [`7a4ea7d483`](https://github.com/super-productivity/super-productivity/commit/7a4ea7d483) fix(focus-mode): make cancelling a running session explicit (#11040)
- [`af82c33b6c`](https://github.com/super-productivity/super-productivity/commit/af82c33b6c) feat(plugins): expose existing sync request to typed iframe clients (#11053)
- [`9e17128485`](https://github.com/super-productivity/super-productivity/commit/9e17128485) feat(work-view): explain each list in its empty state (#11176)

## Sync server

The fork runs its own server from another repository. Check these there.

- [`bfd8bd1f8f`](https://github.com/super-productivity/super-productivity/commit/bfd8bd1f8f) fix(super-sync-server): do not blame the link when verification fails (#12898)
- [`8e8b42308b`](https://github.com/super-productivity/super-productivity/commit/8e8b42308b) fix(super-sync-server): harden unauthenticated auth endpoints (#12854)
- [`955cf9abd5`](https://github.com/super-productivity/super-productivity/commit/955cf9abd5) feat(supersync): say when a mail provider rejects our emails
- [`1181f7a258`](https://github.com/super-productivity/super-productivity/commit/1181f7a258) fix(sync-server): keep returning devices in sync after a restore (#12789)
- [`edb92396bc`](https://github.com/super-productivity/super-productivity/commit/edb92396bc) test(sync-server): raise timeout for health-alert script spec (#12585)
- [`57f0d62329`](https://github.com/super-productivity/super-productivity/commit/57f0d62329) docs(supersync): fix self-host doc drift and tighten smoke-test checks (#12484)
- [`ee549aca31`](https://github.com/super-productivity/super-productivity/commit/ee549aca31) fix(sync-server): exempt /app/ from limits only when the web app is bundled (#12483)
- [`5a40d5f418`](https://github.com/super-productivity/super-productivity/commit/5a40d5f418) feat(sync-server): name-constrained root for the self-host own CA (#12474)
- [`0dc1ef3845`](https://github.com/super-productivity/super-productivity/commit/0dc1ef3845) feat(sync-server): run the self-host stack behind your own reverse proxy (#12473)
- [`ea9c550e5d`](https://github.com/super-productivity/super-productivity/commit/ea9c550e5d) feat(supersync): run a self-hosted server without SMTP (#12467)
- [`9a21c576f3`](https://github.com/super-productivity/super-productivity/commit/9a21c576f3) feat(sync-server): Let's Encrypt or own CA for the self-host stack, chosen from SUPERSYNC_DOMAIN (#12472)
- [`cac542a2ce`](https://github.com/super-productivity/super-productivity/commit/cac542a2ce) feat(sync-server): single-file self-host compose stack with generated secrets (#12466)
- [`61c68fbd2d`](https://github.com/super-productivity/super-productivity/commit/61c68fbd2d) fix(sync-server): clarify monitor's no-device user count label
- [`dccd3b2237`](https://github.com/super-productivity/super-productivity/commit/dccd3b2237) fix(supersync-server): disambiguate passkey verification link with a match code (#9032) (#11612)
- [`bfe8593f6c`](https://github.com/super-productivity/super-productivity/commit/bfe8593f6c) fix(sync-server): skip quota projection on bad index or timeout
- [`fb5f50b8cc`](https://github.com/super-productivity/super-productivity/commit/fb5f50b8cc) fix(sync): share quota pre-gate helper (#8594)
- [`fd8c401cb4`](https://github.com/super-productivity/super-productivity/commit/fd8c401cb4) feat(sync-server): make Caddy memory cap configurable
- [`6aaf1e689f`](https://github.com/super-productivity/super-productivity/commit/6aaf1e689f) fix(supersync): send errorCode on snapshot 413 replies (#11876)
- [`2ec2f9ee45`](https://github.com/super-productivity/super-productivity/commit/2ec2f9ee45) fix(super-sync-server): correct the quota growth estimate and close review gaps in sync tests and CI (#11713)
- [`1edf2716a6`](https://github.com/super-productivity/super-productivity/commit/1edf2716a6) fix(super-sync-server): bound the quota report's growth query (#11705)
- [`bc702983f3`](https://github.com/super-productivity/super-productivity/commit/bc702983f3) test(super-sync-server): pin unique, gap-free server_seq under concurrent uploads (#11682)
- [`71873d6b7e`](https://github.com/super-productivity/super-productivity/commit/71873d6b7e) feat(super-sync-server): add a read-only quota headroom report (#11675)

## Dependency updates

Applied for 0.6.0, at upstream's versions or the newest matching release that was
at least six days old. `ws` is raised further, to 8.23.4, for four later
advisories, and `npm audit fix` covers the rest that needs no major version.

Left out:

- **ngx-translate 17 to 18 and Formly 7 to 11** (part of `77adfecce0`):
  ngx-translate 18 removes `TranslateModule`, so the change touches about 180
  files, and it swallows failed language loads unless configured. Do it on its own.
- **The replacement for node-fetch** (part of `e371b466ea`): it rewrites the
  desktop app's Jira requests, including proxies and self-signed certificates,
  and needs a check against a real Jira server.
- **Electron 44.10** (`8ada9334c2`), **CodeQL** and the `vite` version of
  `56a33a7250`: the fork already has newer ones.
- **Sync server packages** (`5e61481f37`, `35c50f196e`, `f20f54713b`,
  `9502cc75c3`, `7cd1e6d869` and parts of `624d05a714` and `5b5108e671`): the
  fork's server is in another repository.

- [`1f9a5d1cb0`](https://github.com/super-productivity/super-productivity/commit/1f9a5d1cb0) chore(deps): bump vulnerable dev-only packages (#12818)
- [`a64d4eadad`](https://github.com/super-productivity/super-productivity/commit/a64d4eadad) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 7 updates (#12652)
- [`b52643eef5`](https://github.com/super-productivity/super-productivity/commit/b52643eef5) chore(deps): bump vite in plugin-dev to patched versions (#12786)
- [`6e5d31503c`](https://github.com/super-productivity/super-productivity/commit/6e5d31503c) chore(deps)(deps): bump the github-actions-minor group across 3 directories with 9 updates (#12499)
- [`1bd2b952bf`](https://github.com/super-productivity/super-productivity/commit/1bd2b952bf) chore(deps): bump dev-only cross-spawn, minimatch and glob (#12441)
- [`77adfecce0`](https://github.com/super-productivity/super-productivity/commit/77adfecce0) build(deps): upgrade Angular-related dependencies to latest (#12353)
- [`2cb1d01f17`](https://github.com/super-productivity/super-productivity/commit/2cb1d01f17) fix(deps): raise ws override to 8.23.1 for GHSA-37g9-w4hg-h9qr (#12228)
- [`d7ff46ff48`](https://github.com/super-productivity/super-productivity/commit/d7ff46ff48) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 7 updates (#12133)
- [`01807eee8d`](https://github.com/super-productivity/super-productivity/commit/01807eee8d) chore(deps): bump the capacitor group with 5 updates (#12157)
- [`a67f7a2f6e`](https://github.com/super-productivity/super-productivity/commit/a67f7a2f6e) chore(deps): bump @fontsource/open-sans from 5.2.7 to 5.3.0 (#12163)
- [`85f195109c`](https://github.com/super-productivity/super-productivity/commit/85f195109c) chore(deps): bump glob from 14.0.3 to 14.0.7 (#12177)
- [`5ac6c648ff`](https://github.com/super-productivity/super-productivity/commit/5ac6c648ff) chore(deps): bump the typescript-eslint group with 3 updates (#12158)
- [`784c68c171`](https://github.com/super-productivity/super-productivity/commit/784c68c171) chore(deps): bump the rollup-native group with 3 updates (#12159)
- [`5e61481f37`](https://github.com/super-productivity/super-productivity/commit/5e61481f37) chore(deps): bump fastify from 5.12.7 to 5.12.8 (#12161)
- [`274728ac82`](https://github.com/super-productivity/super-productivity/commit/274728ac82) chore(deps): bump addressable (#12184)
- [`d486f3a61d`](https://github.com/super-productivity/super-productivity/commit/d486f3a61d) chore(deps): bump tsup from 8.5.1 to 9.0.0 (#11334)
- [`d596d4396a`](https://github.com/super-productivity/super-productivity/commit/d596d4396a) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 6 updates (#11954)
- [`793418938b`](https://github.com/super-productivity/super-productivity/commit/793418938b) chore(deps): drop unused eslint-plugin-jsdoc
- [`e371b466ea`](https://github.com/super-productivity/super-productivity/commit/e371b466ea) chore(deps): angular 22.2.6/7 with valid lockfile; drop node-fetch (#11879)
- [`5b5108e671`](https://github.com/super-productivity/super-productivity/commit/5b5108e671) chore(deps): bump dotenv from 17.4.2 to 18.0.10 (#11766)
- [`70061e3102`](https://github.com/super-productivity/super-productivity/commit/70061e3102) chore(deps)(deps): bump anthropics/claude-code-action (#11765)
- [`66ff041759`](https://github.com/super-productivity/super-productivity/commit/66ff041759) chore(deps): bump eslint-plugin-jsdoc from 63.0.10 to 65.4.5 (#11764)
- [`c57a14e30c`](https://github.com/super-productivity/super-productivity/commit/c57a14e30c) chore(deps): bump the capacitor group with 3 updates (#11761)
- [`22f5ff592d`](https://github.com/super-productivity/super-productivity/commit/22f5ff592d) chore(deps): bump the typescript-eslint group with 3 updates (#11762)
- [`073214fed9`](https://github.com/super-productivity/super-productivity/commit/073214fed9) chore(deps): bump the rollup-native group with 3 updates (#11763)
- [`35c50f196e`](https://github.com/super-productivity/super-productivity/commit/35c50f196e) fix(deps): bump @fastify/static to 10.1.10 in super-sync-server (#11749)
- [`008ac1eb9c`](https://github.com/super-productivity/super-productivity/commit/008ac1eb9c) build(deps): bump addressable (#11742)
- [`b5270e5d43`](https://github.com/super-productivity/super-productivity/commit/b5270e5d43) chore(deps): bump @noble/ciphers from 2.2.0 to 2.4.0 (#11335)
- [`3768ff16bf`](https://github.com/super-productivity/super-productivity/commit/3768ff16bf) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 9 updates (#11614)
- [`4bc64e8544`](https://github.com/super-productivity/super-productivity/commit/4bc64e8544) chore(deps): drop the npm-ignored resolutions block #8843 (#11207)
- [`dd4a5c45d4`](https://github.com/super-productivity/super-productivity/commit/dd4a5c45d4) chore(deps): bump the rollup-native group across 1 directory with 3 updates (#11332)
- [`bfd38e638d`](https://github.com/super-productivity/super-productivity/commit/bfd38e638d) chore(deps): bump @lmdb/lmdb-linux-x64 from 3.5.6 to 3.5.9 (#11338)
- [`a66c72a566`](https://github.com/super-productivity/super-productivity/commit/a66c72a566) chore(deps): bump follow-redirects from 1.16.1 to 1.16.2 (#11372)
- [`072730064a`](https://github.com/super-productivity/super-productivity/commit/072730064a) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 3 updates (#11411)
- [`c373a615d6`](https://github.com/super-productivity/super-productivity/commit/c373a615d6) chore(deps): group @rollup/rollup-\* native pins in dependabot (#11329)
- [`6ca8a79349`](https://github.com/super-productivity/super-productivity/commit/6ca8a79349) chore(deps)(deps): bump actions/cache in /.github/actions/setup-e2e (#11310)
- [`f20f54713b`](https://github.com/super-productivity/super-productivity/commit/f20f54713b) chore(deps): bump @types/ws from 8.18.1 to 8.18.2 (#11305)
- [`b4cbbedd0f`](https://github.com/super-productivity/super-productivity/commit/b4cbbedd0f) chore(deps)(deps): bump actions/setup-node (#11311)
- [`70cdfb8190`](https://github.com/super-productivity/super-productivity/commit/70cdfb8190) chore(deps)(deps): bump actions/cache (#11312)
- [`9502cc75c3`](https://github.com/super-productivity/super-productivity/commit/9502cc75c3) chore(deps): bump @electric-sql/pglite from 0.5.3 to 0.5.12 (#11308)
- [`0b5832fbec`](https://github.com/super-productivity/super-productivity/commit/0b5832fbec) chore(deps): bump @capacitor/filesystem (#11301)
- [`89395fe0a4`](https://github.com/super-productivity/super-productivity/commit/89395fe0a4) chore(deps): bump the typescript-eslint group with 3 updates (#11302)
- [`7cd1e6d869`](https://github.com/super-productivity/super-productivity/commit/7cd1e6d869) chore(deps): bump @fastify/static from 10.1.6 to 10.1.7 (#11307)
- [`9719ec1e2a`](https://github.com/super-productivity/super-productivity/commit/9719ec1e2a) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 3 updates (#11309)
- [`624d05a714`](https://github.com/super-productivity/super-productivity/commit/624d05a714) chore(deps): group prisma in dependabot, bump simplewebauthn to 13.3.3 (#11295)
- [`7b5545ac4d`](https://github.com/super-productivity/super-productivity/commit/7b5545ac4d) chore(deps): bump uuid and @capacitor/cli (#11270)
- [`f58c1b4b3f`](https://github.com/super-productivity/super-productivity/commit/f58c1b4b3f) chore(deps): bump seroval (#11271)
- [`56a33a7250`](https://github.com/super-productivity/super-productivity/commit/56a33a7250) chore(deps): bump vite from 7.3.6 to 7.3.7 (#10987)
- [`b9a46bc36a`](https://github.com/super-productivity/super-productivity/commit/b9a46bc36a) chore(deps)(deps): bump actions/setup-python from 6.3.0 to 7.1.0 (#11149)
- [`b81752c339`](https://github.com/super-productivity/super-productivity/commit/b81752c339) chore(deps)(deps): bump actions/dependency-review-action (#10883)
- [`8ada9334c2`](https://github.com/super-productivity/super-productivity/commit/8ada9334c2) chore(deps): bump electron from 44.7.0 to 44.10.0 (#11177)
- [`24ce58408b`](https://github.com/super-productivity/super-productivity/commit/24ce58408b) chore(deps)(deps): bump nick-fields/retry from 3.0.2 to 4.0.0 (#10882)
- [`5d28b2378c`](https://github.com/super-productivity/super-productivity/commit/5d28b2378c) chore(deps)(deps): bump nick-fields/retry in /.github/actions/setup-deps (#10884)
- [`e21c026988`](https://github.com/super-productivity/super-productivity/commit/e21c026988) chore(deps): bump the typescript-eslint group with 3 updates (#10871)
- [`26b07ea883`](https://github.com/super-productivity/super-productivity/commit/26b07ea883) chore(deps): bump serialize-javascript from 7.0.5 to 7.1.4 (#11125)
- [`040a36bc31`](https://github.com/super-productivity/super-productivity/commit/040a36bc31) chore(deps): bump undici from 7.29.1 to 7.30.1 (#11127)
- [`7f5cd8469e`](https://github.com/super-productivity/super-productivity/commit/7f5cd8469e) chore(deps): bump fast-uri from 3.1.8 to 3.1.9 (#11129)
- [`de95406607`](https://github.com/super-productivity/super-productivity/commit/de95406607) chore(deps-dev): bump undici (#11130)
- [`0712d6bb46`](https://github.com/super-productivity/super-productivity/commit/0712d6bb46) chore(deps)(deps): bump the github-actions-minor group across 1 directory with 7 updates (#11148)

## Ported

- [`93448f7e21`](https://github.com/super-productivity/super-productivity/commit/93448f7e21) fix(calendar): write the event of a subtask created with a time
- [`73fc7f7369`](https://github.com/super-productivity/super-productivity/commit/73fc7f7369) fix(tasks): keep the input when the new tag prompt is cancelled (#11918)
- [`4d8ce1fe22`](https://github.com/super-productivity/super-productivity/commit/4d8ce1fe22) fix(daily-summary): reset every checklist item of the rituals note (#12099)
- [`8577017c6c`](https://github.com/super-productivity/super-productivity/commit/8577017c6c) fix(ai-productivity-prompts): encode ChatGPT query parameter with encodeURIComponent (#12960)
- [`669f2d9f63`](https://github.com/super-productivity/super-productivity/commit/669f2d9f63) fix(duration): reject unsupported multi-letter units (#12958)
- [`8d5c94ab9d`](https://github.com/super-productivity/super-productivity/commit/8d5c94ab9d) fix(tasks): keep the timer running when done tasks are archived (#12253)
- [`ca03d933d2`](https://github.com/super-productivity/super-productivity/commit/ca03d933d2) fix(reminders): keep the group buttons after handling one early reminder (#12400)
- [`abca3a37e2`](https://github.com/super-productivity/super-productivity/commit/abca3a37e2) fix(tasks): use the logical day for the approaching-deadline badge (#12401)
- [`eb8902a682`](https://github.com/super-productivity/super-productivity/commit/eb8902a682) feat(planner): add context menu to deadline cards (#12521)
- [`0750ac2ae5`](https://github.com/super-productivity/super-productivity/commit/0750ac2ae5) feat(task-view-customizer): filter tasks by project folder (#12516)
- [`6b49d368ef`](https://github.com/super-productivity/super-productivity/commit/6b49d368ef) feat(tracking-presence): add Continue here to the remote tracking pill (#12522)
- [`c8fdd221b5`](https://github.com/super-productivity/super-productivity/commit/c8fdd221b5) fix(calendar): write the event of a task created with a time (#13046)
- [`e597d0b489`](https://github.com/super-productivity/super-productivity/commit/e597d0b489) fix(mcp): accept legacy requests carrying Mcp-Method header (#12541)
- [`ab2cf80be3`](https://github.com/super-productivity/super-productivity/commit/ab2cf80be3) fix(tasks): allow dragging a subtask into a section (#13043)
- [`171533f6f3`](https://github.com/super-productivity/super-productivity/commit/171533f6f3) fix(calendar): move the event when an update changes the time (#13042)
- [`dfce026ac5`](https://github.com/super-productivity/super-productivity/commit/dfce026ac5) feat(task-repeat-cfg): allow moving a recurring task's project without a live instance (#12181) (#12603)
- [`ba7ff2a7ac`](https://github.com/super-productivity/super-productivity/commit/ba7ff2a7ac) fix(tasks): set no reminder for a passed time typed into a title (#13039)
- [`0b144f8bd5`](https://github.com/super-productivity/super-productivity/commit/0b144f8bd5) fix(plugins): limit the task id a plugin can set (#13028)
- [`a97fedf05c`](https://github.com/super-productivity/super-productivity/commit/a97fedf05c) fix: harden reminders, time blocks, restores and promotion sync (#13026)
- [`af135772dc`](https://github.com/super-productivity/super-productivity/commit/af135772dc) fix(ui): stop the closed mobile menu's shadow showing in Safari (#13040)
- [`0ffb854efb`](https://github.com/super-productivity/super-productivity/commit/0ffb854efb) fix(search): open the History day that lists an archived task (#13038)
- [`8bc0e5c33e`](https://github.com/super-productivity/super-productivity/commit/8bc0e5c33e) fix(electron): show stopped tray icon while a focus session is paused (#13035)
- [`087385b134`](https://github.com/super-productivity/super-productivity/commit/087385b134) fix(calendar): keep past and done imports off the calendar (#13034)
- [`45bd497a84`](https://github.com/super-productivity/super-productivity/commit/45bd497a84) fix(tasks): keep the space at the end of the text on a pick (#13033)
- [`5f724e9c94`](https://github.com/super-productivity/super-productivity/commit/5f724e9c94) fix(schedule): skip the reminder when a drop time has passed (#13032)
- [`5e5af5719a`](https://github.com/super-productivity/super-productivity/commit/5e5af5719a) build(husky): run git hooks in new worktrees (#13031)
- [`55ceb2935c`](https://github.com/super-productivity/super-productivity/commit/55ceb2935c) fix(sync-md): read a tab-indented row as a subtask (#13030)
- [`540a9e0687`](https://github.com/super-productivity/super-productivity/commit/540a9e0687) fix: correct worklog totals, schedule dates and add-task parsing (#13027)
- [`5a2fae8e5a`](https://github.com/super-productivity/super-productivity/commit/5a2fae8e5a) fix(sync-md): never delete tasks for good when the file changes (#13004)
- [`a17cbf185a`](https://github.com/super-productivity/super-productivity/commit/a17cbf185a) fix(sync): keep a done beside a task planned for a time (#13002)
- [`647387b08b`](https://github.com/super-productivity/super-productivity/commit/647387b08b) fix(linux): keep chrome-sandbox in the deb and rpm packages (#12319)
- [`2237d7219f`](https://github.com/super-productivity/super-productivity/commit/2237d7219f) fix(ui): make success snacks follow the theme success color #8684 (#12493)
- [`3afbf94c3b`](https://github.com/super-productivity/super-productivity/commit/3afbf94c3b) fix(task-repeat): show the year on other recurring dates (#13011)
- [`64c036b0ff`](https://github.com/super-productivity/super-productivity/commit/64c036b0ff) fix(task-repeat): show the year in recurring row tooltips (#13009)
- [`5a11df7534`](https://github.com/super-productivity/super-productivity/commit/5a11df7534) fix(sync-md): make the type check pass and run in CI (#13006)
- [`97e43d414e`](https://github.com/super-productivity/super-productivity/commit/97e43d414e) fix(schedule): show a dragged block's preview as soon as the drag starts (#12423)
- [`4bf02f44d2`](https://github.com/super-productivity/super-productivity/commit/4bf02f44d2) fix(android-widget): open the keyboard when the quick-add dialog opens (#12667)
- [`07b2e2ec3f`](https://github.com/super-productivity/super-productivity/commit/07b2e2ec3f) refactor(util): remove unused getDiffInYears helper (#12643)
- [`ce80eb35a3`](https://github.com/super-productivity/super-productivity/commit/ce80eb35a3) refactor(sync-md): drop workarounds for fixed batch update bugs (#13003)
- [`637f0e6e8b`](https://github.com/super-productivity/super-productivity/commit/637f0e6e8b) fix(plugins): keep tasks and dates right in batch updates (#12984)
- [`6dfc0cf0e3`](https://github.com/super-productivity/super-productivity/commit/6dfc0cf0e3) test(header): stop sync button specs waiting on shared isOnline$ (#12981)
- [`2d3d5e38a5`](https://github.com/super-productivity/super-productivity/commit/2d3d5e38a5) fix(shortcuts): ignore keys typed in plugin shadow DOM fields (#12985)
- [`e9cbbfe463`](https://github.com/super-productivity/super-productivity/commit/e9cbbfe463) fix(sync): hold background sync until a target switch is settled (#12980)
- [`5351c6a7ff`](https://github.com/super-productivity/super-productivity/commit/5351c6a7ff) fix(calendar): remove time block when a task loses its time (#12822)
- [`3c84035e59`](https://github.com/super-productivity/super-productivity/commit/3c84035e59) fix(sync-md): prevent task and note loss when syncing (#12826)
- [`9e353c8174`](https://github.com/super-productivity/super-productivity/commit/9e353c8174) fix(sync): apply an op once that the sync file holds twice (#12952)
- [`d45542b09c`](https://github.com/super-productivity/super-productivity/commit/d45542b09c) fix(sync): add up habit counts made on two devices (#12927)
- [`f445f2013c`](https://github.com/super-productivity/super-productivity/commit/f445f2013c) fix: keep hidden projects in their menu folder and move tasks by one visible row (#12908)
- [`564add0b29`](https://github.com/super-productivity/super-productivity/commit/564add0b29) fix(search): name the archived project of a found task (#12906)
- [`e04e02d5a8`](https://github.com/super-productivity/super-productivity/commit/e04e02d5a8) fix(today): show an appointment once and keep its reminder (#12905)
- [`9377c0fd8d`](https://github.com/super-productivity/super-productivity/commit/9377c0fd8d) fix(schedule): make the current-time row clickable and keep today's split valid after midnight (#12560)
- [`40f9854641`](https://github.com/super-productivity/super-productivity/commit/40f9854641) fix(planner): put a dragged card where it is released (#12903)
- [`88b7a56a9b`](https://github.com/super-productivity/super-productivity/commit/88b7a56a9b) fix(schedule): keep a drag and a menu alive when the minute changes (#12896)
- [`4ac663fe2a`](https://github.com/super-productivity/super-productivity/commit/4ac663fe2a) fix(tasks): keep what is typed right after T in the duration dialog
- [`c40defecc9`](https://github.com/super-productivity/super-productivity/commit/c40defecc9) fix(ical): keep one task when one occurrence of a recurring event is edited #12384 (#12402)
- [`e0688f65ac`](https://github.com/super-productivity/super-productivity/commit/e0688f65ac) fix(electron): show the window on Wayland without GPU acceleration
- [`48ac9e7d7f`](https://github.com/super-productivity/super-productivity/commit/48ac9e7d7f) fix(electron): stop splitting the app between Wayland and X11
- [`abfe7130d9`](https://github.com/super-productivity/super-productivity/commit/abfe7130d9) fix(tasks): clear the reminder when a typed day takes the time away
- [`a063f1b72d`](https://github.com/super-productivity/super-productivity/commit/a063f1b72d) fix(search): keep the focus in a search opened right after a jump
- [`b5acd0b3b1`](https://github.com/super-productivity/super-productivity/commit/b5acd0b3b1) fix: close four gaps found reviewing the 2026-12-23 merges (#12852)
- [`706551b15c`](https://github.com/super-productivity/super-productivity/commit/706551b15c) fix(tasks): show the tick of done tasks when animations are disabled
- [`4ea45df001`](https://github.com/super-productivity/super-productivity/commit/4ea45df001) fix(plugins): clear a reminder on every device when a plugin clears it
- [`746a17aafe`](https://github.com/super-productivity/super-productivity/commit/746a17aafe) fix(tasks): keep the time of a task picked for its own Planner day
- [`519b5c96de`](https://github.com/super-productivity/super-productivity/commit/519b5c96de) fix(tasks): keep pasted lines in order when only some name a date
- [`492d2c9fdc`](https://github.com/super-productivity/super-productivity/commit/492d2c9fdc) fix(schedule): show late recurring tasks past midnight in the day view
- [`234563622c`](https://github.com/super-productivity/super-productivity/commit/234563622c) fix(electron): keep desktop focus timers in sync (#12395)
- [`62ba72adbd`](https://github.com/super-productivity/super-productivity/commit/62ba72adbd) fix(issue): plan a picked issue that already has a task
- [`974e20c825`](https://github.com/super-productivity/super-productivity/commit/974e20c825) fix(tasks): keep the add position in lists a title names
- [`3468248b51`](https://github.com/super-productivity/super-productivity/commit/3468248b51) fix(plugins): keep the reminder in step with a time set by updateTask
- [`8034583746`](https://github.com/super-productivity/super-productivity/commit/8034583746) fix(planner): drop the reminder when a move drops the time
- [`3c44f55bac`](https://github.com/super-productivity/super-productivity/commit/3c44f55bac) fix(boards): let a "No date" rule change to a date rule
- [`ca3f6a4329`](https://github.com/super-productivity/super-productivity/commit/ca3f6a4329) fix(sync): wait for saved provider before first OAuth sync (#12805)
- [`407b456784`](https://github.com/super-productivity/super-productivity/commit/407b456784) fix(tasks): keep a ticked task done when its view is left (#12817)
- [`7068e6cdba`](https://github.com/super-productivity/super-productivity/commit/7068e6cdba) fix(sync): use common tenant when OneDrive Tenant ID is empty (#12768)
- [`3f8bda69a5`](https://github.com/super-productivity/super-productivity/commit/3f8bda69a5) fix(tasks): reveal hidden task instead of false deleted error (#12804)
- [`adfd2d6ea6`](https://github.com/super-productivity/super-productivity/commit/adfd2d6ea6) feat(schedule): suggest tags and projects when naming a task on the schedule (#12425)
- [`5d81d651aa`](https://github.com/super-productivity/super-productivity/commit/5d81d651aa) fix(sync): re-send winning deletes in the order they were made (#12773)
- [`d68f4c2624`](https://github.com/super-productivity/super-productivity/commit/d68f4c2624) fix(plugins): create brain dump tasks in the order written #12582 (#12599)
- [`a426e1d426`](https://github.com/super-productivity/super-productivity/commit/a426e1d426) fix(schedule): keep a dragged block where it was grabbed (#12424)
- [`fbb9cb98a8`](https://github.com/super-productivity/super-productivity/commit/fbb9cb98a8) refactor(util): narrow unknown errors in getErrorTxt (#12644)
- [`b7eae1b896`](https://github.com/super-productivity/super-productivity/commit/b7eae1b896) fix(sync): skip startup sync when manual sync only is enabled (#11792)
- [`461fb3d52f`](https://github.com/super-productivity/super-productivity/commit/461fb3d52f) fix(tasks): skip done animation delay when animations are disabled (#12650) (#12651)
- [`140bfbcdd8`](https://github.com/super-productivity/super-productivity/commit/140bfbcdd8) fix(simple-counter): clear streak settings on other devices (#12468)
- [`e7bdeac5c1`](https://github.com/super-productivity/super-productivity/commit/e7bdeac5c1) fix(github): import up to 1,000 issues instead of the first 50 (#12508)
- [`bd9164f915`](https://github.com/super-productivity/super-productivity/commit/bd9164f915) fix(plugins): register the icon of bundled plugins (#10768)
- [`f58d401fe3`](https://github.com/super-productivity/super-productivity/commit/f58d401fe3) fix(metric): exclude uncompleted zero-time tasks from activity heatmap (#12414)
- [`5de160a2d5`](https://github.com/super-productivity/super-productivity/commit/5de160a2d5) fix(duration): preserve whole minutes in decimal hours #12674 (#12675)
- [`8be7c46ba2`](https://github.com/super-productivity/super-productivity/commit/8be7c46ba2) fix(schedule): keep a Shift-dropped block's day when released on a timed block (#12551)
- [`04276e879b`](https://github.com/super-productivity/super-productivity/commit/04276e879b) fix(schedule): let clicks in the work-start and work-end rows reach the day column (#12564)
- [`9c2befb5d1`](https://github.com/super-productivity/super-productivity/commit/9c2befb5d1) feat(schedule): round the corners of fixed-time blocks and the drag preview (#12426)
- [`9b8000982e`](https://github.com/super-productivity/super-productivity/commit/9b8000982e) fix(schedule): make the 23:55 slot clickable (#12556)
- [`eba0c4a570`](https://github.com/super-productivity/super-productivity/commit/eba0c4a570) feat(schedule): drag on the schedule to set a new block's length (#12427)
- [`3ade7dc253`](https://github.com/super-productivity/super-productivity/commit/3ade7dc253) feat(tasks): allow picking past planned dates and deadlines (#12799)
- [`b1a53b8f11`](https://github.com/super-productivity/super-productivity/commit/b1a53b8f11) fix(calendar): delete the events of subtasks deleted with their parent (#12796)
- [`f8c812192c`](https://github.com/super-productivity/super-productivity/commit/f8c812192c) fix(local-rest-api): take tasks out of a section without side effects
- [`90b1d45081`](https://github.com/super-productivity/super-productivity/commit/90b1d45081) feat(google-calendar): optionally add tasks planned for a day as all-day events (#12779)
- [`13a4d8302c`](https://github.com/super-productivity/super-productivity/commit/13a4d8302c) feat(calendar): optionally add tasks planned for a day as all-day time blocks (#12777)
- [`f648c5f03a`](https://github.com/super-productivity/super-productivity/commit/f648c5f03a) fix(local-rest-api): place section tasks with the app's own ops
- [`9b471ee1db`](https://github.com/super-productivity/super-productivity/commit/9b471ee1db) fix(android): keep widget rows from crashing on a swapped list (#12791)
- [`828bbe65be`](https://github.com/super-productivity/super-productivity/commit/828bbe65be) feat(local-rest-api): add section routes
- [`340bfaaa6f`](https://github.com/super-productivity/super-productivity/commit/340bfaaa6f) fix(tasks): start a current task before one planned for later today
- [`d8af363f0a`](https://github.com/super-productivity/super-productivity/commit/d8af363f0a) fix(links): allow SnapNote note links to open (#12780)
- [`98d5c36bc2`](https://github.com/super-productivity/super-productivity/commit/98d5c36bc2) feat(calendar): log tracked work sessions to Google Calendar (#12781)
- [`009cdb8c02`](https://github.com/super-productivity/super-productivity/commit/009cdb8c02) fix(sync): keep a concurrent edit beside a promoted subtask (#12772)
- [`381e1c92b4`](https://github.com/super-productivity/super-productivity/commit/381e1c92b4) fix(i18n): complete and correct the translations in all 28 languages (#12761)
- [`ce8ee5c415`](https://github.com/super-productivity/super-productivity/commit/ce8ee5c415) feat(work-view): show the number of tasks on collapsed groups (#12765)
- [`79fe6faa76`](https://github.com/super-productivity/super-productivity/commit/79fe6faa76) fix(sync): keep a concurrent edit beside a shortcut typed into a title (#12760)
- [`565732e6bf`](https://github.com/super-productivity/super-productivity/commit/565732e6bf) fix(tasks): let a typed time and estimate end with their task
- [`907b13150b`](https://github.com/super-productivity/super-productivity/commit/907b13150b) fix(tasks): create a new tag when its question is answered with Enter
- [`b2990f5ddd`](https://github.com/super-productivity/super-productivity/commit/b2990f5ddd) fix(tasks): open the duration dialog with the cursor in the estimate
- [`674f4fe6eb`](https://github.com/super-productivity/super-productivity/commit/674f4fe6eb) fix(planner): let a dragged task land anywhere in the day's column
- [`67af4b2155`](https://github.com/super-productivity/super-productivity/commit/67af4b2155) feat(schedule): add calendar-style week view toggle (#12501)
- [`8e96a9d6f3`](https://github.com/super-productivity/super-productivity/commit/8e96a9d6f3) fix(schedule): count the tray's free time from now wherever today is shown (#12759)
- [`a223d7be59`](https://github.com/super-productivity/super-productivity/commit/a223d7be59) fix(tasks): book work after midnight on the app's day (#12753)
- [`cb4e8c957c`](https://github.com/super-productivity/super-productivity/commit/cb4e8c957c) fix(tasks): list tasks tagged through their title in the tag's order (#12758)
- [`627e25157d`](https://github.com/super-productivity/super-productivity/commit/627e25157d) feat(i18n): translate the first minutes of a new install
- [`03c53e2f86`](https://github.com/super-productivity/super-productivity/commit/03c53e2f86) fix(plugins): save counters that a plugin creates (#12756)
- [`4755ed99f0`](https://github.com/super-productivity/super-productivity/commit/4755ed99f0) fix(ui): keep a text field open on the Enter that confirms an IME word (#12746)
- [`dbf88e5627`](https://github.com/super-productivity/super-productivity/commit/dbf88e5627) fix(time-tracking): keep start and end of earlier days after finishing a day (#12747)
- [`dae94d9bf3`](https://github.com/super-productivity/super-productivity/commit/dae94d9bf3) fix(startup): warn only once that the browser may clear the data (#12754)
- [`6926fb3150`](https://github.com/super-productivity/super-productivity/commit/6926fb3150) fix(imports): plan TickTick tasks at their start and explain kept levels (#12749)
- [`d06477b64f`](https://github.com/super-productivity/super-productivity/commit/d06477b64f) fix(tasks): start the next task with an empty add bar (#12750)
- [`8c375eeb5d`](https://github.com/super-productivity/super-productivity/commit/8c375eeb5d) fix(sync): keep derived encryption keys across app starts (#12741)
- [`7821b93c4e`](https://github.com/super-productivity/super-productivity/commit/7821b93c4e) fix(tasks): keep all fields when copying a task or project (#12748)
- [`6f8a3be489`](https://github.com/super-productivity/super-productivity/commit/6f8a3be489) fix(onboarding): confirm a task that is planned for another day (#12744)
- [`11198413eb`](https://github.com/super-productivity/super-productivity/commit/11198413eb) fix(work-view): drop "No tasks planned" above tasks on Today (#12745)
- [`8ccfc5ca71`](https://github.com/super-productivity/super-productivity/commit/8ccfc5ca71) fix(tasks): start the second task with an empty input on phones (#12742)
- [`cdd724acca`](https://github.com/super-productivity/super-productivity/commit/cdd724acca) fix(android): ring the focus alarm when the phone sleeps at the end (#12722)
- [`1cb9b5f934`](https://github.com/super-productivity/super-productivity/commit/1cb9b5f934) fix(sync): report a broken Android WebDAV download as a network error (#12735)
- [`ee6ceb0641`](https://github.com/super-productivity/super-productivity/commit/ee6ceb0641) fix(sync): keep a skipped date when the series changes on another device (#12726)
- [`3cf4e687b2`](https://github.com/super-productivity/super-productivity/commit/3cf4e687b2) fix(schedule): show short tasks as separate blocks (#12718)
- [`1f4e3bf186`](https://github.com/super-productivity/super-productivity/commit/1f4e3bf186) fix(schedule): keep tasks whole when a tiny rest follows a break (#12717)
- [`b65ec70954`](https://github.com/super-productivity/super-productivity/commit/b65ec70954) feat(api): create tags through the Local REST API (#12715)
- [`7aa23fc0e7`](https://github.com/super-productivity/super-productivity/commit/7aa23fc0e7) fix(ui): let J and K enter the task list, and clear up dates, search and names (#12706)
- [`c141f48bc2`](https://github.com/super-productivity/super-productivity/commit/c141f48bc2) fix(issue): keep backlog imports out of Today when the Today view is open (#12591)
- [`f6d71893cc`](https://github.com/super-productivity/super-productivity/commit/f6d71893cc) fix(mobile): show page and habit names, and open the backlog with a tap (#12704)
- [`ac4334e73b`](https://github.com/super-productivity/super-productivity/commit/ac4334e73b) fix(tasks): don't lose typed text when adding tasks quickly (#12696)
- [`fd4967f9cc`](https://github.com/super-productivity/super-productivity/commit/fd4967f9cc) fix(habits): open the habit dialog once on a long press (#12683)
- [`76743a5780`](https://github.com/super-productivity/super-productivity/commit/76743a5780) fix(i18n): start in the system language on first launch (#12684)
- [`21b03479a1`](https://github.com/super-productivity/super-productivity/commit/21b03479a1) fix(work-context): open projects whose id ends in "tag" (#12676)
- [`b496a476b9`](https://github.com/super-productivity/super-productivity/commit/b496a476b9) fix(sync): agree on time when last subtask crosses an add (#12638)
- [`0d8e8929ae`](https://github.com/super-productivity/super-productivity/commit/0d8e8929ae) fix(context-menu): open at the pointer while a page animates in
- [`a5ea24820b`](https://github.com/super-productivity/super-productivity/commit/a5ea24820b) fix(plugins): resolve short syntax on plugin-created subtasks #12165 (#12173)
- [`ff788efaaa`](https://github.com/super-productivity/super-productivity/commit/ff788efaaa) fix(doc-mode): stop shipping duplicate editor.js in builds
- [`4c8b1c6c3a`](https://github.com/super-productivity/super-productivity/commit/4c8b1c6c3a) Fix ISO 8601 compact task date formatting (#11348) (#11448)
- [`50ea02023b`](https://github.com/super-productivity/super-productivity/commit/50ea02023b) fix(jira): send non-browser UA so Jira POSTs pass XSRF check (#12548)
- [`402f355854`](https://github.com/super-productivity/super-productivity/commit/402f355854) fix(electron): allow anytype links to open (#11164)
- [`800b6d990d`](https://github.com/super-productivity/super-productivity/commit/800b6d990d) fix(sync-ui): honor ISO format for device last-seen timestamps (#11543)
- [`dd3b858e9c`](https://github.com/super-productivity/super-productivity/commit/dd3b858e9c) fix(onboarding): clearer first screen and first task on desktop (#12488)
- [`a38400e11c`](https://github.com/super-productivity/super-productivity/commit/a38400e11c) fix(worklog): don't place untracked tasks on future days (#12478)
- [`0d19167d30`](https://github.com/super-productivity/super-productivity/commit/0d19167d30) fix(styles): let component heading styles beat global heading rules (#12450)
- [`fbb2b46507`](https://github.com/super-productivity/super-productivity/commit/fbb2b46507) fix(ui): name real repeat entry point, run glyph shortcuts in menus (#12446)
- [`544a2e9618`](https://github.com/super-productivity/super-productivity/commit/544a2e9618) fix(electron): fall back to copy when rename fails with EXDEV (#12416)
- [`2f399a0944`](https://github.com/super-productivity/super-productivity/commit/2f399a0944) fix(android): keep keyboard suggestions in task title fields (#12430)
- [`74043006c2`](https://github.com/super-productivity/super-productivity/commit/74043006c2) fix(mentions): keep the tag suggestion list on screen on phones (#12429)
- [`27754b81d3`](https://github.com/super-productivity/super-productivity/commit/27754b81d3) feat(api): report idle-paused other-device sessions in /status (#12408)
- [`9a17de20f0`](https://github.com/super-productivity/super-productivity/commit/9a17de20f0) fix(schedule): size day parts of overnight calendar events by their own span (#12388)
- [`7a3fda46a7`](https://github.com/super-productivity/super-productivity/commit/7a3fda46a7) fix(sync): reissue a note order crossed by a listed note's LWW row (#12381)
- [`99b9ca4b48`](https://github.com/super-productivity/super-productivity/commit/99b9ca4b48) fix: bug-triage batch (Android icons, plugins, task panel, worklog, settings, side nav) (#12380)
- [`67000bbe00`](https://github.com/super-productivity/super-productivity/commit/67000bbe00) fix(sync): stop reading WebDAV sync files that contain a not-found sentence as errors (#12348)
- [`52b15cd7d1`](https://github.com/super-productivity/super-productivity/commit/52b15cd7d1) perf: speed up startup and cut repeated reminder, calendar and archive work (#12334)
- [`17756a0ba1`](https://github.com/super-productivity/super-productivity/commit/17756a0ba1) feat(tracking-presence): ask before taking over remote tracking (#12323)
- [`a092daa76c`](https://github.com/super-productivity/super-productivity/commit/a092daa76c) test(sync): cover done vs tracked add to Today on SuperSync (#12291)
- [`6a0c7c0a54`](https://github.com/super-productivity/super-productivity/commit/6a0c7c0a54) fix(reminder): keep notification Done for a never-created repeat copy (#12275)
- [`024a1cf46a`](https://github.com/super-productivity/super-productivity/commit/024a1cf46a) fix(history): hide dash totals when only untimed tasks exist (#12282)
- [`56485b7b6b`](https://github.com/super-productivity/super-productivity/commit/56485b7b6b) fix(tasks): stop Enter on detail-row buttons opening row editor (#12285)
- [`f6154403ef`](https://github.com/super-productivity/super-productivity/commit/f6154403ef) fix(work-view): keep searched task on screen in sorted lists (#11482) (#12276)
- [`8a95819856`](https://github.com/super-productivity/super-productivity/commit/8a95819856) feat(tasks): add priority button to the add task bar (#12278)
- [`4bb0d6a62e`](https://github.com/super-productivity/super-productivity/commit/4bb0d6a62e) fix(planner): compute week range from the local date (#12270)
- [`ada9b89bc0`](https://github.com/super-productivity/super-productivity/commit/ada9b89bc0) fix(sync): show real cause for CORS and TLS sync failures (#12272)
- [`3ee8e77622`](https://github.com/super-productivity/super-productivity/commit/3ee8e77622) perf: stop per-second recompute and re-render while time tracking (#12269)
- [`454c58f4ab`](https://github.com/super-productivity/super-productivity/commit/454c58f4ab) fix(tasks): delete pasted draft images removed from the add bar (#12267)
- [`f43d63f7a8`](https://github.com/super-productivity/super-productivity/commit/f43d63f7a8) fix(planner): drop old planner day when a time is set via update (#12266)
- [`c24307224f`](https://github.com/super-productivity/super-productivity/commit/c24307224f) feat(task-view-customizer): group by priority (#11008) (#12204)
- [`257bf0827c`](https://github.com/super-productivity/super-productivity/commit/257bf0827c) fix(tasks): fixed planer date and time shortcut (#12188)
- [`fe8355e3cf`](https://github.com/super-productivity/super-productivity/commit/fe8355e3cf) perf(electron): serialize backups in the renderer, not main (#12265)
- [`d789535fd3`](https://github.com/super-productivity/super-productivity/commit/d789535fd3) fix(caldav): never complete or delete a recurring VTODO series (#12240)
- [`bdc82eda1e`](https://github.com/super-productivity/super-productivity/commit/bdc82eda1e) fix(config): register global shortcuts from state after hydration (#12227)
- [`c906d6744a`](https://github.com/super-productivity/super-productivity/commit/c906d6744a) fix(reminder): keep notification Done for overdue repeat instance (#12224)
- [`f808c68369`](https://github.com/super-productivity/super-productivity/commit/f808c68369) fix(reminders): arm next alarm for wait-for-completion repeats (#12229)
- [`de919f4af0`](https://github.com/super-productivity/super-productivity/commit/de919f4af0) fix(tasks): clear a text tag when its #word is deleted at once (#12217)
- [`f13b2f19a3`](https://github.com/super-productivity/super-productivity/commit/f13b2f19a3) fix(tasks): set total time spent on pasted subtasks (#12226)
- [`60c537656f`](https://github.com/super-productivity/super-productivity/commit/60c537656f) fix(sync-md): keep a task whose identified row can't be parsed (#12199)
- [`c6e3bb0afa`](https://github.com/super-productivity/super-productivity/commit/c6e3bb0afa) feat(local-rest-api): support project backlog placement on task writes (#12168)
- [`d03e0b2838`](https://github.com/super-productivity/super-productivity/commit/d03e0b2838) fix(tasks): honor the custom day start for timed deadlines (#12095)
- [`c51dc31e37`](https://github.com/super-productivity/super-productivity/commit/c51dc31e37) fix(schedule): show only the real repeat instance across spring-forward (#12166)
- [`91ca2d9a45`](https://github.com/super-productivity/super-productivity/commit/91ca2d9a45) fix(plugins): add allow-downloads to plugin iframe sandbox (#12187)
- [`dab399b0e3`](https://github.com/super-productivity/super-productivity/commit/dab399b0e3) fix(focus-mode): show remaining time in task widget and tray for Pomodoro/Countdown (#11966)
- [`f627ae5bd4`](https://github.com/super-productivity/super-productivity/commit/f627ae5bd4) feat(tasks): paste image attachments when creating tasks (#11546)
- [`f5c67a8355`](https://github.com/super-productivity/super-productivity/commit/f5c67a8355) feat(api): allow setting task priority via the local REST API (#11922)
- [`16ed0e5756`](https://github.com/super-productivity/super-productivity/commit/16ed0e5756) Prefer in-progress tasks when starting the timer (#11826)
- [`f334724f09`](https://github.com/super-productivity/super-productivity/commit/f334724f09) fix(error-handler): strip tags from error text in an inert document (#12111)
- [`0c84d03d2d`](https://github.com/super-productivity/super-productivity/commit/0c84d03d2d) fix(planner): keep timed tasks out of dueDay placement (#11522)
- [`63ad6f5d95`](https://github.com/super-productivity/super-productivity/commit/63ad6f5d95) feat(ical-nicknames) added basic nicknames for ical calendars (#11517)
- [`2942486653`](https://github.com/super-productivity/super-productivity/commit/2942486653) fix(ui): close the enlarged image when animations are disabled (#12147)
- [`4ed39655b7`](https://github.com/super-productivity/super-productivity/commit/4ed39655b7) fix(time-tracking): keep unsynced parent time on the first subtask (#11951)
- [`e0644423cd`](https://github.com/super-productivity/super-productivity/commit/e0644423cd) perf(electron): cap the tray menu and drop per-element drag regions (#11106)
- [`7d32bc0ef4`](https://github.com/super-productivity/super-productivity/commit/7d32bc0ef4) feat(electron): add a start on system startup setting #5572 (#10780)
- [`0a19b38b07`](https://github.com/super-productivity/super-productivity/commit/0a19b38b07) feat(jira): sync the task deadline to the Jira due date (#10197)
- [`97ed195e0c`](https://github.com/super-productivity/super-productivity/commit/97ed195e0c) fix(schedule): compare picked day labels when suggesting a time #12170 (#12171)
- [`a0c68a8f2b`](https://github.com/super-productivity/super-productivity/commit/a0c68a8f2b) fix(reminders): lead with dismissal for future scheduled tasks #12154 (#12169)
- [`a394aaf4ce`](https://github.com/super-productivity/super-productivity/commit/a394aaf4ce) fix(jira): read story points from select and text fields (#12115)
- [`e92f876772`](https://github.com/super-productivity/super-productivity/commit/e92f876772) fix(tasks): keep the bulk tag menu usable in touch selection mode (#11957)
- [`c04c716dc4`](https://github.com/super-productivity/super-productivity/commit/c04c716dc4) fix(issue): stop polling a provider once it is disabled (#11953)
- [`89464ad547`](https://github.com/super-productivity/super-productivity/commit/89464ad547) fix(schedule): preserve booked end times while tracking #11862 (#11865)
- [`5385a6a03b`](https://github.com/super-productivity/super-productivity/commit/5385a6a03b) fix(nav): link to recurring tasks from the repeat dialog #11319 (#11775)
- [`83a94b394d`](https://github.com/super-productivity/super-productivity/commit/83a94b394d) fix(tasks): keep the OS progress bar at zero without an estimate (#12176)
- [`95d04adbe7`](https://github.com/super-productivity/super-productivity/commit/95d04adbe7) fix(tasks): add the typed sub-task draft on clicking Add subtask again (#12146)
- [`9282e54a30`](https://github.com/super-productivity/super-productivity/commit/9282e54a30) fix(tasks): keep the tags when an edited title has only skipped #words (#12129)
- [`2cdb1ba526`](https://github.com/super-productivity/super-productivity/commit/2cdb1ba526) fix(task-repeat): name the Gregorian day in repeat labels for Persian (#12117)
- [`e2f39abeda`](https://github.com/super-productivity/super-productivity/commit/e2f39abeda) fix(deadline): start the calendar at the logical today (#12016)
- [`485e5905c5`](https://github.com/super-productivity/super-productivity/commit/485e5905c5) fix(menu): run modified arrow shortcuts listed in an open menu (#12015)
- [`a697c389a9`](https://github.com/super-productivity/super-productivity/commit/a697c389a9) fix(caldav-calendar): keep backslashes in event titles and descriptions (#12114)
- [`c7b15ebadd`](https://github.com/super-productivity/super-productivity/commit/c7b15ebadd) fix(sync): offer to free up space from the storage-full notice (#12178)
- [`f10710d639`](https://github.com/super-productivity/super-productivity/commit/f10710d639) fix(work-view): allow drops into collapsed sections (#11085)
- [`d65f06ff33`](https://github.com/super-productivity/super-productivity/commit/d65f06ff33) fix(android): read compressed SuperSync ops in background check
- [`279dcb68b4`](https://github.com/super-productivity/super-productivity/commit/279dcb68b4) fix(shortcuts): preserve task selection when Escape closes the bulk menu (#12101)
- [`f29903e290`](https://github.com/super-productivity/super-productivity/commit/f29903e290) fix(schedule): clarify which occurrence a reminder applies to
- [`05fbc51d36`](https://github.com/super-productivity/super-productivity/commit/05fbc51d36) fix(schedule): keep task drafts when dismissing a reminder (#12091)
- [`2133cab29b`](https://github.com/super-productivity/super-productivity/commit/2133cab29b) Preserve archived task edits on restore and keep sign-in diagnostics private (#12080)
- [`60814a3876`](https://github.com/super-productivity/super-productivity/commit/60814a3876) fix(sync): let SuperSync clients heal a rejected snapshot once (#12082)
- [`6d3db54558`](https://github.com/super-productivity/super-productivity/commit/6d3db54558) fix(sync): show the HTTP status when sign-in is refused (#12073)
- [`0edc6032df`](https://github.com/super-productivity/super-productivity/commit/0edc6032df) fix(i18n): drop stale storage-quota and sync-on-close translations (#12074)
- [`3f5eeaac3a`](https://github.com/super-productivity/super-productivity/commit/3f5eeaac3a) fix(task-repeat): keep moved subtasks on future recurring copies (#12070)
- [`dccbce6589`](https://github.com/super-productivity/super-productivity/commit/dccbce6589) feat(tasks): restore archived task from its details dialog (#12071)
- [`d403e1bc0e`](https://github.com/super-productivity/super-productivity/commit/d403e1bc0e) fix(tasks): keep reminders when repeat save races day change (#12064)
- [`65f8f24e5a`](https://github.com/super-productivity/super-productivity/commit/65f8f24e5a) fix(nav): keep mobile drawer nav taps from being dropped (#12066)
- [`19a45bf82b`](https://github.com/super-productivity/super-productivity/commit/19a45bf82b) fix(op-log): explain iOS Lockdown Mode when IndexedDB is missing (#12034)
- [`897a528762`](https://github.com/super-productivity/super-productivity/commit/897a528762) fix(tasks): keep side-nav click when it closes the task panel (#12063)
- [`0c2de59563`](https://github.com/super-productivity/super-productivity/commit/0c2de59563) feat(search): say when only completed tasks match (#12062)
- [`57bec050f2`](https://github.com/super-productivity/super-productivity/commit/57bec050f2) fix(task-repeat): fix removed subtasks returning, clarify wording (#12059)
- [`bdb721d8c0`](https://github.com/super-productivity/super-productivity/commit/bdb721d8c0) feat(import): open the imported project from the import summary (#12058)
- [`8d53c03070`](https://github.com/super-productivity/super-productivity/commit/8d53c03070) fix(reminder): stop planned-for-today alerts from old default (#12057)
- [`aeb0ec4a65`](https://github.com/super-productivity/super-productivity/commit/aeb0ec4a65) refactor(tasks): remove dead isSkipRemoveReminder flag (#12056)
- [`b3a510b777`](https://github.com/super-productivity/super-productivity/commit/b3a510b777) feat(onboarding): offer import from another app in first tip (#12051)
- [`c22332baff`](https://github.com/super-productivity/super-productivity/commit/c22332baff) fix(reminder): wait for real initial sync before reminder dialog (#12048)
- [`396cec7839`](https://github.com/super-productivity/super-productivity/commit/396cec7839) fix(tasks): make add bar and calendar times follow custom day start (#12042)
- [`7d63372b60`](https://github.com/super-productivity/super-productivity/commit/7d63372b60) fix(tasks): keep times before a custom day start on the picked day (#12041)
- [`c266994548`](https://github.com/super-productivity/super-productivity/commit/c266994548) fix(worklog): number non-Monday weeks by their ISO week (#12030)
- [`1e75a5f5aa`](https://github.com/super-productivity/super-productivity/commit/1e75a5f5aa) fix(tasks): show 1 as highest in numbers priority preset (#12031)
- [`38b21ac067`](https://github.com/super-productivity/super-productivity/commit/38b21ac067) fix(tasks): keep time tracked when another day is edited in the estimate dialog (#12017)
- [`d69e29c1dd`](https://github.com/super-productivity/super-productivity/commit/d69e29c1dd) fix(daily-summary): export the summary's own day after midnight (#12024)
- [`28c96cf7f0`](https://github.com/super-productivity/super-productivity/commit/28c96cf7f0) fix(jira): send the right UTC offset for half-hour time zones (#12022)
- [`c423c504ae`](https://github.com/super-productivity/super-productivity/commit/c423c504ae) fix(i18n): restore four dropped placeholders in the Dutch translation (#12023)
- [`e24ddc23a3`](https://github.com/super-productivity/super-productivity/commit/e24ddc23a3) i18n(zh): add 6 missing Simplified Chinese translations (#12026)
- [`f2e01ca03b`](https://github.com/super-productivity/super-productivity/commit/f2e01ca03b) feat(android): offer Inbox as a start page and widget list (#11988)
- [`e820b275f4`](https://github.com/super-productivity/super-productivity/commit/e820b275f4) feat(local-rest-api): log one debug line per request #9947 (#11788)
- [`7c3e78e01c`](https://github.com/super-productivity/super-productivity/commit/7c3e78e01c) fix(tasks): keep the project chip a label on touch devices (#12019)
- [`42fbecb00c`](https://github.com/super-productivity/super-productivity/commit/42fbecb00c) fix(worklog): handle zero tracked time in estimate exports (#11991)
- [`fd2db45c13`](https://github.com/super-productivity/super-productivity/commit/fd2db45c13) feat(azure-devops): show acceptance criteria and system info (#11995)
- [`47ae50177c`](https://github.com/super-productivity/super-productivity/commit/47ae50177c) fix(i18n): complete pt-br and pt translations and restore dropped pt placeholders (#11971)
- [`cc221ffc7d`](https://github.com/super-productivity/super-productivity/commit/cc221ffc7d) feat(i18n): add missing zh-TW translations (#11996)
- [`2e4985f642`](https://github.com/super-productivity/super-productivity/commit/2e4985f642) fix(issue): keep other issue updates when one refresh fails (#11948)
- [`15ddfae90a`](https://github.com/super-productivity/super-productivity/commit/15ddfae90a) fix(sync): skip warnings for identical recurring task edits (#11871) (#11900)
- [`470630d65b`](https://github.com/super-productivity/super-productivity/commit/470630d65b) fix(schedule): keep a touch drag from opening the task menu #11977 (#11985)
- [`fe68ccb5f2`](https://github.com/super-productivity/super-productivity/commit/fe68ccb5f2) perf(electron): skip identical same-day backup writes (#11945)
- [`1d83f717fc`](https://github.com/super-productivity/super-productivity/commit/1d83f717fc) fix(schedule): keep expanded trays from covering the grid (#11778)
- [`ce714f6c38`](https://github.com/super-productivity/super-productivity/commit/ce714f6c38) fix(work-view): apply Today grouping to Overdue and Later Today lists (#11795)
- [`21f6db9d9e`](https://github.com/super-productivity/super-productivity/commit/21f6db9d9e) fix(issue): keep polling local-network providers while offline (#11791)
- [`32d29c7d01`](https://github.com/super-productivity/super-productivity/commit/32d29c7d01) fix(focus-mode): create the picker's task from the text as typed (#11947)
- [`c6b8a714b4`](https://github.com/super-productivity/super-productivity/commit/c6b8a714b4) fix(deadline): keep a turned-off reminder and use the logical day for quick dates (#11949)
- [`2b04017d5e`](https://github.com/super-productivity/super-productivity/commit/2b04017d5e) fix(recurring): read repeat occurrence days from their ids across timezones (#11952)
- [`3b8b2050cd`](https://github.com/super-productivity/super-productivity/commit/3b8b2050cd) fix(tasks): keep time tracked while the estimate dialog is open (#11987)
- [`e5bfaed785`](https://github.com/super-productivity/super-productivity/commit/e5bfaed785) fix(short-syntax): only read a bare number after @ as an hour (#11998)
- [`b0663fae95`](https://github.com/super-productivity/super-productivity/commit/b0663fae95) fix(short-syntax): keep a date-only deadline all-day when editing a title (#11950)
- [`ddbb4e9344`](https://github.com/super-productivity/super-productivity/commit/ddbb4e9344) fix(ical): treat STATUS:CANCELLED case-insensitively everywhere (#11982)
- [`08f2088e70`](https://github.com/super-productivity/super-productivity/commit/08f2088e70) fix(tasks): ignore modified arrow keys in the detail panel's item navigation (#11983)
- [`e7f4e0bcc7`](https://github.com/super-productivity/super-productivity/commit/e7f4e0bcc7) fix(local-rest-api): reject a dueDay that is not a date (#11806)
- [`b776f10609`](https://github.com/super-productivity/super-productivity/commit/b776f10609) fix(tasks): don't allow adding the same tag twice via auto-chips (#11942)
- [`7fde813b87`](https://github.com/super-productivity/super-productivity/commit/7fde813b87) fix(tasks): use the logical day in the time estimate dialog (#11986)
- [`64498a7fc1`](https://github.com/super-productivity/super-productivity/commit/64498a7fc1) fix: harden repeat reminders, wiki stubs, imports and history months (#12010)
- [`071187416f`](https://github.com/super-productivity/super-productivity/commit/071187416f) fix(electron): match Windows 11 tray icon to the taskbar theme (#11963)
- [`34c57e938a`](https://github.com/super-productivity/super-productivity/commit/34c57e938a) fix(oauth): open Google sign-in fullscreen on iPad
- [`81b962aa08`](https://github.com/super-productivity/super-productivity/commit/81b962aa08) fix(tasks): keep drop position when retagging across tag groups (#11935)
- [`d137059eca`](https://github.com/super-productivity/super-productivity/commit/d137059eca) fix(history): localize month names in the history view (#11934)
- [`d1343828f7`](https://github.com/super-productivity/super-productivity/commit/d1343828f7) fix(android): skip reminder for the task being tracked (#11790)
- [`d0caf4b887`](https://github.com/super-productivity/super-productivity/commit/d0caf4b887) fix(sync): re-send a done that loses beside a pending time delta
- [`3e99e6624f`](https://github.com/super-productivity/super-productivity/commit/3e99e6624f) fix(daily-summary): save stopwatch time before "finish day and close"
- [`62927f9624`](https://github.com/super-productivity/super-productivity/commit/62927f9624) fix(i18n): restore the deleted "more events" plural forms
- [`9ad1fd15c3`](https://github.com/super-productivity/super-productivity/commit/9ad1fd15c3) fix(duration): reject "1h,30m" and read "1hour30min" as 90 minutes
- [`144dd939db`](https://github.com/super-productivity/super-productivity/commit/144dd939db) fix(focus-mode): raise the window once, only when the timer ends a session or break
- [`42f40591c9`](https://github.com/super-productivity/super-productivity/commit/42f40591c9) fix(sync): add connect and read timeouts to native SuperSync sign-in POST (#11794)
- [`637512ff2e`](https://github.com/super-productivity/super-productivity/commit/637512ff2e) fix/multi select context menu hotkeys (#11870)
- [`dfdc63211d`](https://github.com/super-productivity/super-productivity/commit/dfdc63211d) feat(focus-mode): opt-in raise window when session or break ends (#11877)
- [`2796e857f0`](https://github.com/super-productivity/super-productivity/commit/2796e857f0) fix(caldav): cap poll interval at one day to avoid timer overflow
- [`4085a2ae07`](https://github.com/super-productivity/super-productivity/commit/4085a2ae07) fix(tools): keep locale-only CLDR plural forms when cleaning translations (#10169)
- [`46321d94f4`](https://github.com/super-productivity/super-productivity/commit/46321d94f4) feat(i18n): update Dutch translations (#11804)
- [`ceb868f431`](https://github.com/super-productivity/super-productivity/commit/ceb868f431) fix(caldav): poll at the provider's interval from the first timer (#11817)
- [`dda3501f4c`](https://github.com/super-productivity/super-productivity/commit/dda3501f4c) feat(sidebar): add option to hide task count badges (#11822)
- [`f418c4be30`](https://github.com/super-productivity/super-productivity/commit/f418c4be30) fix(duration): parse "45 m", spelled-out units and every decimal comma (#11606)
- [`b7e9404bc7`](https://github.com/super-productivity/super-productivity/commit/b7e9404bc7) fix(focus-mode): update open-issue link when switching task (#11630)
- [`04ac43c908`](https://github.com/super-productivity/super-productivity/commit/04ac43c908) fix(idle): read GNOME idle time correctly from dbus-send and spawn gdbus directly (#11744)
- [`811169ce63`](https://github.com/super-productivity/super-productivity/commit/811169ce63) fix(side-nav): stop replaying Ctrl+B/Shift+D after focus mode
- [`6c1aab4835`](https://github.com/super-productivity/super-productivity/commit/6c1aab4835) fix(idle): only report loginctl idle time when IdleHint=yes
- [`c1a77d15e5`](https://github.com/super-productivity/super-productivity/commit/c1a77d15e5) feat(task-repeat) make deadlines recurring (#11279)
- [`e9fa4f6dac`](https://github.com/super-productivity/super-productivity/commit/e9fa4f6dac) fix(sync): preserve task links on provider deletion (#11835) (#11840)
- [`1a11d8d577`](https://github.com/super-productivity/super-productivity/commit/1a11d8d577) fix(automations): zero-pad imported H:MM time triggers (#11807)
- [`74ccf6aa0e`](https://github.com/super-productivity/super-productivity/commit/74ccf6aa0e) fix(boards): allow drops into empty list sections #11771 (#11780)
- [`5cf1530ac1`](https://github.com/super-productivity/super-productivity/commit/5cf1530ac1) feat(search): find tasks by attached link URLs (#11776)
- [`db01606400`](https://github.com/super-productivity/super-productivity/commit/db01606400) fix(markdown): keep line breaks out of the =WxH leading whitespace (#10167)
- [`068feba686`](https://github.com/super-productivity/super-productivity/commit/068feba686) fix(tasks): read [X] and \* [ ] checkboxes when pasting markdown (#11757)
- [`57f86a1833`](https://github.com/super-productivity/super-productivity/commit/57f86a1833) refactor(date): add offset-aware day-key helper #7915 (#11808)
- [`a994ce8dcd`](https://github.com/super-productivity/super-productivity/commit/a994ce8dcd) fix(android): keep finished focus break instead of auto-starting work
- [`790dcc8c7f`](https://github.com/super-productivity/super-productivity/commit/790dcc8c7f) i18n: add missing translations, fix sync conflict buttons, rename Boards to Views (#11843)
- [`7ffd0eded9`](https://github.com/super-productivity/super-productivity/commit/7ffd0eded9) fix(reminders): stop offering day/week leads for repeating tasks (#11838)
- [`07c73fe176`](https://github.com/super-productivity/super-productivity/commit/07c73fe176) fix(markdown): leave =WxH inside fenced code blocks alone (#10168)
- [`fbe85f81a7`](https://github.com/super-productivity/super-productivity/commit/fbe85f81a7) fix: metrics empty-state link and clearer storage warning (#11828)
- [`5c6ed48e66`](https://github.com/super-productivity/super-productivity/commit/5c6ed48e66) fix(sync): use the read timeout on iOS for native HTTP requests (#11837)
- [`5170126271`](https://github.com/super-productivity/super-productivity/commit/5170126271) fix(issue): clean up stale provider references (#11690)
- [`a972aec4a8`](https://github.com/super-productivity/super-productivity/commit/a972aec4a8) fix(sync): keep provider selection after restart #11774 (#11789)
- [`3b49d09975`](https://github.com/super-productivity/super-productivity/commit/3b49d09975) fix(calendar): fail the connection test when the response is not iCal (#11824)
- [`f8fa5e1589`](https://github.com/super-productivity/super-productivity/commit/f8fa5e1589) fix(util): drop superseded args in throttle after a late timer
- [`2b3f78edbf`](https://github.com/super-productivity/super-productivity/commit/2b3f78edbf) feat(boards): show deadline on board task cards (#11059)
- [`9b96939514`](https://github.com/super-productivity/super-productivity/commit/9b96939514) fix(plugins): report the resolved system theme (#11538)
- [`6b2565e111`](https://github.com/super-productivity/super-productivity/commit/6b2565e111) perf(planner): stop per-second planner and done-sound work (#11769)
- [`a645e6a832`](https://github.com/super-productivity/super-productivity/commit/a645e6a832) fix(local-rest-api): reject standalone subtask restores (#11541)
- [`d35dfcede4`](https://github.com/super-productivity/super-productivity/commit/d35dfcede4) fix(plugins): resolve the system language for translations and hooks (#11537)
- [`1e93fb9ebf`](https://github.com/super-productivity/super-productivity/commit/1e93fb9ebf) fix(plugins): show import preview options one per line (#11770)
- [`bb605a4022`](https://github.com/super-productivity/super-productivity/commit/bb605a4022) fix(sync): use native HTTP for SuperSync sign-in on mobile (#11753)
- [`e5683c8087`](https://github.com/super-productivity/super-productivity/commit/e5683c8087) fix(nav): exclude archived-project tasks from tag counts (#11542)
- [`396801553b`](https://github.com/super-productivity/super-productivity/commit/396801553b) fix(plugins): reopen closed cache connections (#11536)
- [`6edabddfae`](https://github.com/super-productivity/super-productivity/commit/6edabddfae) fix(calendar): show an event again after its linked task is deleted #10641 (#11545)
- [`6e92e539a4`](https://github.com/super-productivity/super-productivity/commit/6e92e539a4) fix(reminders): reschedule for the logical tomorrow with a day-start offset (#11624)
- [`cfe4bdd57d`](https://github.com/super-productivity/super-productivity/commit/cfe4bdd57d) fix(tasks): save a retyped duration after the dial changed it (#11563)
- [`0eb6fc4e0e`](https://github.com/super-productivity/super-productivity/commit/0eb6fc4e0e) fix(markdown): keep checklist spacing clear in RTL (#11540)
- [`d062283852`](https://github.com/super-productivity/super-productivity/commit/d062283852) feat(i18n): complete Simplified Chinese translations (#11647)
- [`abe4f55698`](https://github.com/super-productivity/super-productivity/commit/abe4f55698) fix(project): preserve recurrences in duplicated projects #11552 (#11557)
- [`a919188c0c`](https://github.com/super-productivity/super-productivity/commit/a919188c0c) fix(issue): encode Basic auth credentials of issue providers as UTF-8 (#11725)
- [`709828868c`](https://github.com/super-productivity/super-productivity/commit/709828868c) fix(tasks): move a subtask shown on its own within its list with Top/Bottom (#11629)
- [`dba473239d`](https://github.com/super-productivity/super-productivity/commit/dba473239d) fix(tasks): place pasted Markdown lists where the add bar says (#11627)
- [`0cf2a05da2`](https://github.com/super-productivity/super-productivity/commit/0cf2a05da2) fix(issue): keep a local title when the first refresh only reformats it (#11626)
- [`a241d8b09c`](https://github.com/super-productivity/super-productivity/commit/a241d8b09c) fix(tasks): let Escape cancel dragging a single task (#11625)
- [`9814a8d742`](https://github.com/super-productivity/super-productivity/commit/9814a8d742) fix(tasks): keep an early-morning schedule time with a day-start offset (#11623)
- [`903ddb8cac`](https://github.com/super-productivity/super-productivity/commit/903ddb8cac) fix(issue-panel): show a configured provider once its plugin registers (#11622)
- [`8f767e331d`](https://github.com/super-productivity/super-productivity/commit/8f767e331d) fix(issue): import an issue once when its add button is double-clicked (#11621)
- [`9b12f429ac`](https://github.com/super-productivity/super-productivity/commit/9b12f429ac) fix(duration): keep shortcuts working after closing a dialog right away (#11618)
- [`71207a8e26`](https://github.com/super-productivity/super-productivity/commit/71207a8e26) fix(schedule): keep a task's reminder option when dragging it (#11617)
- [`c0c43e6f5e`](https://github.com/super-productivity/super-productivity/commit/c0c43e6f5e) fix(tasks): keep editing a task title when Enter confirms an IME candidate (#11562)
- [`8af76bd7e0`](https://github.com/super-productivity/super-productivity/commit/8af76bd7e0) fix(focus-mode): keep a task done when its Pomodoro break ends (#11561)
- [`dbd1664abb`](https://github.com/super-productivity/super-productivity/commit/dbd1664abb) fix(short-syntax): keep email addresses in the title instead of reading them as dates (#11560)
- [`68ad9657b3`](https://github.com/super-productivity/super-productivity/commit/68ad9657b3) fix(tasks): stop Home/End in text fields scrolling the page on macOS
- [`c9a85dec15`](https://github.com/super-productivity/super-productivity/commit/c9a85dec15) fix(supersync): keep the native error code when a native request fails (#11724)
- [`c6bdada898`](https://github.com/super-productivity/super-productivity/commit/c6bdada898) feat(api): report the logical day in GET /status (#11715)
- [`f953b53944`](https://github.com/super-productivity/super-productivity/commit/f953b53944) feat(task-repeat): turn one future occurrence into a normal task (#11700)
- [`5dda6b3853`](https://github.com/super-productivity/super-productivity/commit/5dda6b3853) feat(tracking-presence): ring play button while another device tracks
- [`a904bb71b1`](https://github.com/super-productivity/super-productivity/commit/a904bb71b1) feat(focus-mode): notify on iOS when a session ends in background
- [`1a7c90966c`](https://github.com/super-productivity/super-productivity/commit/1a7c90966c) feat(planner): open the task from a deadline card
- [`b6e5f07bef`](https://github.com/super-productivity/super-productivity/commit/b6e5f07bef) feat(history): link archive snackbars to History
- [`2ea16f550c`](https://github.com/super-productivity/super-productivity/commit/2ea16f550c) perf(startup): trim 197 kB from the initial bundle
- [`954256df8d`](https://github.com/super-productivity/super-productivity/commit/954256df8d) feat(tasks): hint that attachments stay on one repeating instance (#11663)
- [`a0c3e72043`](https://github.com/super-productivity/super-productivity/commit/a0c3e72043) fix(sync): encode WebDAV Basic auth credentials as UTF-8 (#11658)
- [`0fc09063f8`](https://github.com/super-productivity/super-productivity/commit/0fc09063f8) fix(sync): make sync error messages say what to do next (#11653)
- [`40862ee76b`](https://github.com/super-productivity/super-productivity/commit/40862ee76b) fix(search): scroll to tasks nested in sections on reveal (#11662)
- [`1bd9e5abfe`](https://github.com/super-productivity/super-productivity/commit/1bd9e5abfe) fix(add-task-bar): drop stale archive search claim and dead code (#11659)
- [`ec759d26fb`](https://github.com/super-productivity/super-productivity/commit/ec759d26fb) fix(calendar): report a failing calendar once per failure streak (#11654)
- [`5a139e16b1`](https://github.com/super-productivity/super-productivity/commit/5a139e16b1) fix(caldav): match the exact UID, stay calm when a VTODO is gone
- [`8bfec2de09`](https://github.com/super-productivity/super-productivity/commit/8bfec2de09) feat(worklog): show time per project in the worklog export dialog (#11639)
- [`45187908f3`](https://github.com/super-productivity/super-productivity/commit/45187908f3) fix(plugins): stop plugin timers and API calls after unload (#11595)
- [`6ebec0fba6`](https://github.com/super-productivity/super-productivity/commit/6ebec0fba6) fix(issue): never auto-delete a plugin issue task on a 404 refresh (#11600)
- [`2fd10595cf`](https://github.com/super-productivity/super-productivity/commit/2fd10595cf) fix(focus-mode): keep phone timer group below mode selector (#11580)
- [`259b174236`](https://github.com/super-productivity/super-productivity/commit/259b174236) chore(tooling): add typecheck script for app, specs and Electron
- [`261af57bd9`](https://github.com/super-productivity/super-productivity/commit/261af57bd9) fix(schedule): skip locale weekend days for overflowing work (#11568)
- [`3c9af77a4c`](https://github.com/super-productivity/super-productivity/commit/3c9af77a4c) fix(work-view): offer to clear a filter hiding a searched task (#11555)
- [`3ed125b344`](https://github.com/super-productivity/super-productivity/commit/3ed125b344) fix(simple-counter): keep mobile counter tray above bottom nav (#11549)
- [`95a9433d08`](https://github.com/super-productivity/super-productivity/commit/95a9433d08) fix(task-repeat): honor a later first occurrence on after-completion repeats #11266 (#11341)
- [`8b45262970`](https://github.com/super-productivity/super-productivity/commit/8b45262970) fix(router-header): apply language change immediately after switching language in options (#11131)
- [`f09e2382dd`](https://github.com/super-productivity/super-productivity/commit/f09e2382dd) chore(i18n): update ru translation (#11425)
- [`fb7402e097`](https://github.com/super-productivity/super-productivity/commit/fb7402e097) feat(gitea): add "Include pull requests" option to issue provider (#11275)
- [`7eb06148f0`](https://github.com/super-productivity/super-productivity/commit/7eb06148f0) perf(daily-summary): release the task stream when the page closes (#11185)
- [`f36a1b8860`](https://github.com/super-productivity/super-productivity/commit/f36a1b8860) fix(ticktick-import): reject a file with an unterminated quoted field (#11206)
- [`01b089e990`](https://github.com/super-productivity/super-productivity/commit/01b089e990) fix(focus-mode): keep the task picker open while an IME is composing (#11204)
- [`7e22d499fe`](https://github.com/super-productivity/super-productivity/commit/7e22d499fe) fix(notes): don't continue a list when Enter confirms an IME candidate (#11203)
- [`e079deac02`](https://github.com/super-productivity/super-productivity/commit/e079deac02) fix(electron): refresh the tray task list when a Today task is renamed (#11202)
- [`c8c83f5328`](https://github.com/super-productivity/super-productivity/commit/c8c83f5328) fix(automations): keep tags when a rule runs several tag actions (#11186)
- [`573c4d6889`](https://github.com/super-productivity/super-productivity/commit/573c4d6889) fix(worklog): keep tag history when a subtask's parent has another tag (#11198)
- [`90523f698f`](https://github.com/super-productivity/super-productivity/commit/90523f698f) fix(i18n): use one German word for tags (#11288)
- [`0c1adf6a69`](https://github.com/super-productivity/super-productivity/commit/0c1adf6a69) fix(mobile): don't restore focus to bottom nav after touch-closing a panel (#11532)
- [`adea66af5d`](https://github.com/super-productivity/super-productivity/commit/adea66af5d) fix(sound): suspend after unlock of a running AudioContext
- [`0de1555aa6`](https://github.com/super-productivity/super-productivity/commit/0de1555aa6) fix(sound): suspend idle AudioContext to release audio stream
- [`75bc255e51`](https://github.com/super-productivity/super-productivity/commit/75bc255e51) fix(worklog): include archived projects in worklog export
- [`5ca8ed87b2`](https://github.com/super-productivity/super-productivity/commit/5ca8ed87b2) fix(calendar): allow loopback OAuth server in Mac App Store build
- [`750a99e2e5`](https://github.com/super-productivity/super-productivity/commit/750a99e2e5) feat(idle): always reset break timer when tracking idle as break
- [`1150d3044a`](https://github.com/super-productivity/super-productivity/commit/1150d3044a) feat(api): expose tracking on other device in /status
- [`01c9168570`](https://github.com/super-productivity/super-productivity/commit/01c9168570) feat: add claude protocol scheme to allowed list (#10548)
- [`c5eb3f6c42`](https://github.com/super-productivity/super-productivity/commit/c5eb3f6c42) fix(tracking-reminder): subtract untracked work from pomodoro (#11512)
- [`177ca9629a`](https://github.com/super-productivity/super-productivity/commit/177ca9629a) feat(electron): add --start-minimized launch flag (#11321)
- [`748a6c4b71`](https://github.com/super-productivity/super-productivity/commit/748a6c4b71) fix(calendar): don't import cancelled or moved-away events (#11515)
- [`d10dcc3132`](https://github.com/super-productivity/super-productivity/commit/d10dcc3132) feat(tasks): open the project from a task's project chip #9060 (#11342)
- [`3869817a6d`](https://github.com/super-productivity/super-productivity/commit/3869817a6d) fix(worklog): export the displayed week from the daily summary (#11200)
- [`5b0ccc842d`](https://github.com/super-productivity/super-productivity/commit/5b0ccc842d) fix(repeat): honor partial custom weekdays in the local REST API (#11273)
- [`d1ad9196c6`](https://github.com/super-productivity/super-productivity/commit/d1ad9196c6) fix(issue): start update polls for plugin providers that register late (#11274)
- [`47aa915172`](https://github.com/super-productivity/super-productivity/commit/47aa915172) fix(local-rest-api): reject archiving a subtask on its own (#11369)
- [`6433723c36`](https://github.com/super-productivity/super-productivity/commit/6433723c36) fix(sync): restore a deleted counter as the other devices know it (#11504)
- [`590178d7b9`](https://github.com/super-productivity/super-productivity/commit/590178d7b9) fix(android): don't recreate launcher trampoline on resume (#11503)
- [`445fe01b2f`](https://github.com/super-productivity/super-productivity/commit/445fe01b2f) fix(android): suppress activity transition on launch hop (#11500)
- [`40937b10b4`](https://github.com/super-productivity/super-productivity/commit/40937b10b4) fix(notes): make whole fullscreen note editor area focus on click (#11492)
- [`b48ef61a91`](https://github.com/super-productivity/super-productivity/commit/b48ef61a91) fix(sync): restore a deleted counter intact when a remote update wins (#11474)
- [`dd62cfee28`](https://github.com/super-productivity/super-productivity/commit/dd62cfee28) fix(sync): keep Today up/down moves in step with a concurrent delete (#11476)
- [`c41384e580`](https://github.com/super-productivity/super-productivity/commit/c41384e580) fix(android): match system splash to the web boot splash (#11446)
- [`b3c0675ef8`](https://github.com/super-productivity/super-productivity/commit/b3c0675ef8) fix(azure-devops): never reopen a removed work item
- [`d340f12126`](https://github.com/super-productivity/super-productivity/commit/d340f12126) feat(azure-devops): push done state to work items
- [`6c69d68a16`](https://github.com/super-productivity/super-productivity/commit/6c69d68a16) fix(boards): keep manual order when a board edit crosses a reorder (#11415)
- [`a5ebb17d90`](https://github.com/super-productivity/super-productivity/commit/a5ebb17d90) fix(menus): make context menus work by keyboard (#11416)
- [`dfcab29471`](https://github.com/super-productivity/super-productivity/commit/dfcab29471) fix: follow-ups from review of last 2 days of merges (#11368)
- [`3466b42aaf`](https://github.com/super-productivity/super-productivity/commit/3466b42aaf) fix(dialogs): keep the keyboard down when dialogs open on touch (#11381)
- [`92a5f7d962`](https://github.com/super-productivity/super-productivity/commit/92a5f7d962) feat(plugins): add dataChanged/dayChange hooks, day context and tracking API (#11359)
- [`7c43f752d9`](https://github.com/super-productivity/super-productivity/commit/7c43f752d9) fix(onboarding): show pause icon in timer-running hint (#11357)
- [`cc275b9634`](https://github.com/super-productivity/super-productivity/commit/cc275b9634) fix(sync): push pending ops when mobile app goes to background (#11330)
- [`89ee7a16e1`](https://github.com/super-productivity/super-productivity/commit/89ee7a16e1) refactor(shared-schema): keep zod out of the initial app bundle (#11358)
- [`39ba09ee11`](https://github.com/super-productivity/super-productivity/commit/39ba09ee11) fix(op-log): don't report compaction deferred by dispatch as failure (#11340)
- [`c68b5eaf59`](https://github.com/super-productivity/super-productivity/commit/c68b5eaf59) fix(reminders): stop stale and lost Android reminders (#11323)
- [`0e78a2c695`](https://github.com/super-productivity/super-productivity/commit/0e78a2c695) fix(api): map plannedAt to dueWithTime (#11093)
- [`c4f5b214b2`](https://github.com/super-productivity/super-productivity/commit/c4f5b214b2) feat(task-view-customizer): support multi-tag filtering (#11095)
- [`5b0c18991a`](https://github.com/super-productivity/super-productivity/commit/5b0c18991a) feat(config): calmer defaults for new installs (#11315)
- [`4f3998b547`](https://github.com/super-productivity/super-productivity/commit/4f3998b547) fix(time): follow the 24h datetime locale in time inputs #8565 (#11318)
- [`22ad1b6271`](https://github.com/super-productivity/super-productivity/commit/22ad1b6271) feat(focus-mode): opt-in web notifications on session/break end #7550 (#11316)
- [`0386ed924d`](https://github.com/super-productivity/super-productivity/commit/0386ed924d) feat(android): add tasks from the home-screen widget without opening the app (#11317)
- [`e8015ea167`](https://github.com/super-productivity/super-productivity/commit/e8015ea167) perf(side-nav): keep mobile drawer mounted, ignore repeat taps (#10820) (#11297)
- [`22278be378`](https://github.com/super-productivity/super-productivity/commit/22278be378) fix(tasks): omit the view's own tag when grouping by tag #9630 (#11313)
- [`e3f3938293`](https://github.com/super-productivity/super-productivity/commit/e3f3938293) fix(worklog): keep weeks crossing a month boundary whole (#9950) (#11299)
- [`22e4de788d`](https://github.com/super-productivity/super-productivity/commit/22e4de788d) fix(project): offer menu-hidden projects in all pickers (#11285)
- [`02483466df`](https://github.com/super-productivity/super-productivity/commit/02483466df) fix(short-syntax): read @09h as 09:00, not in 9 hours (#11180) (#11287)
- [`82439106cb`](https://github.com/super-productivity/super-productivity/commit/82439106cb) fix(add-task-bar): search other projects from project context (#11296)
- [`7c506851da`](https://github.com/super-productivity/super-productivity/commit/7c506851da) fix(issue): match numeric OpenProject ids on backlog import #11223 (#11284)
- [`285c8c5e9c`](https://github.com/super-productivity/super-productivity/commit/285c8c5e9c) fix(linux): use spaceless Exec in .rpm desktop entry (#11136) (#11265)
- [`305ccfab6f`](https://github.com/super-productivity/super-productivity/commit/305ccfab6f) fix(tasks): allow dragging a timed task into a subtask list (#11027) (#11264)
- [`6b0f7884cc`](https://github.com/super-productivity/super-productivity/commit/6b0f7884cc) perf(work-view): build the Done list on first expand only (#11269)
- [`870a9d33d1`](https://github.com/super-productivity/super-productivity/commit/870a9d33d1) fix(simple-counter): key streaks on the logical day (#11195)
- [`4403b170c0`](https://github.com/super-productivity/super-productivity/commit/4403b170c0) fix(planner): allow dragging planner tasks onto side nav projects (#11268)
- [`1ebc2cb0cc`](https://github.com/super-productivity/super-productivity/commit/1ebc2cb0cc) fix(i18n): flag empty translation values instead of documenting them as fallback (#11196)
- [`e63746e9dd`](https://github.com/super-productivity/super-productivity/commit/e63746e9dd) fix(task-view-customizer): open the header filter from the shortcut (#11205)
- [`293d6d09a7`](https://github.com/super-productivity/super-productivity/commit/293d6d09a7) fix(schedule): allow typing hours 20-23 in 12h time input (#11258)
- [`19cecf2a1a`](https://github.com/super-productivity/super-productivity/commit/19cecf2a1a) perf(startup): faster Android cold start and boot timing logs (#11247)
- [`22b6fd925b`](https://github.com/super-productivity/super-productivity/commit/22b6fd925b) fix(task-repeat): add a repeat instance to its section with addTaskToSection (#11243)
- [`5b050b9661`](https://github.com/super-productivity/super-productivity/commit/5b050b9661) fix(tabs): scroll paginated tab headers with wheel and trackpad gestures (#11132)
- [`4c5a1951e1`](https://github.com/super-productivity/super-productivity/commit/4c5a1951e1) feat(reminders): loop a bell for alarm-style reminders on desktop #4381 (#11015)
- [`f958c66b22`](https://github.com/super-productivity/super-productivity/commit/f958c66b22) fix(mobile): show global progress bar above bottom nav (#11241)
- [`bebba056c7`](https://github.com/super-productivity/super-productivity/commit/bebba056c7) fix(work-view): stop empty state hint flashing on navigation (#11240)
- [`5cc89702d8`](https://github.com/super-productivity/super-productivity/commit/5cc89702d8) fix(task-repeat): put a new repeat instance where the previous one was (#11197)
- [`7b2e7651da`](https://github.com/super-productivity/super-productivity/commit/7b2e7651da) chore(sync): log entity key and clocks on remote op skip (#11238)
- [`1f2b4e135a`](https://github.com/super-productivity/super-productivity/commit/1f2b4e135a) fix(schedule): stop timed repeat task showing twice (#11212) (#11233)
- [`b57387c39a`](https://github.com/super-productivity/super-productivity/commit/b57387c39a) fix(task-repeat): create today's copy when series replanned to today (#11237)
- [`eb7e56b679`](https://github.com/super-productivity/super-productivity/commit/eb7e56b679) fix(sync): skip the forced download when the local clock covers rejections (#11229)
- [`71a9d9b63a`](https://github.com/super-productivity/super-productivity/commit/71a9d9b63a) fix(task-repeat): reap overdue instances with global estimate (#11231)
- [`37e099bc75`](https://github.com/super-productivity/super-productivity/commit/37e099bc75) fix(short-syntax): parse existing multi word tags after # (#11234)
- [`6fedd5966b`](https://github.com/super-productivity/super-productivity/commit/6fedd5966b) fix(caldav): stringify native XHR header values for iOS (#11235)
- [`95660b691b`](https://github.com/super-productivity/super-productivity/commit/95660b691b) feat(tasks): set enterkeyhint on add-task input
- [`06b30d6f66`](https://github.com/super-productivity/super-productivity/commit/06b30d6f66) fix(ui): clear macOS traffic lights in narrow add-task bar (#11227)
- [`cc9e56e08f`](https://github.com/super-productivity/super-productivity/commit/cc9e56e08f) refactor(local-rest-api): move task and focus routes out of core (#11225)
- [`56b32292ad`](https://github.com/super-productivity/super-productivity/commit/56b32292ad) fix(tasks): offer menu-hidden projects in the add-task-bar picker (#11092)
- [`10b4222f5f`](https://github.com/super-productivity/super-productivity/commit/10b4222f5f) fix(ios): cap Pomodoro resume credit at session end (#10599) (#11174)
- [`22b6058eff`](https://github.com/super-productivity/super-productivity/commit/22b6058eff) refactor(task-repeat): share recurrence date primitives #7913 (#11022)
- [`d46b4c4a8d`](https://github.com/super-productivity/super-productivity/commit/d46b4c4a8d) perf(archive): check archive existence with a count instead of a read (#11107)
- [`668c07694d`](https://github.com/super-productivity/super-productivity/commit/668c07694d) fix(plugins): allow uploaded index.html up to 1MB #10578 (#11062)
- [`0874aac1e7`](https://github.com/super-productivity/super-productivity/commit/0874aac1e7) fix(plugins): use the logical day for plugin counter reads and writes #11035 (#11037)
- [`fb9a46a0ae`](https://github.com/super-productivity/super-productivity/commit/fb9a46a0ae) perf(metrics): stop rebuilding counter charts on every store update (#11108)
- [`8521ae8252`](https://github.com/super-productivity/super-productivity/commit/8521ae8252) fix(local-rest-api): keep the reminder in sync when PATCH /tasks/:id changes dueWithTime (#11013)
- [`9fe322ea57`](https://github.com/super-productivity/super-productivity/commit/9fe322ea57) feat(electron): add New task, Today and Inbox to the dock menu and jump list (#11017)
- [`46f0db9c2a`](https://github.com/super-productivity/super-productivity/commit/46f0db9c2a) feat(calendar): log tracked work sessions as calendar events (#11181)
- [`fc2f4350b8`](https://github.com/super-productivity/super-productivity/commit/fc2f4350b8) fix(android): order widget tasks like the Today screen (#11109) (#11178)
- [`8a9f095525`](https://github.com/super-productivity/super-productivity/commit/8a9f095525) fix(reminders): add full-screen intent to alarm-style reminders (#10171)
- [`c4d5479686`](https://github.com/super-productivity/super-productivity/commit/c4d5479686) fix(linux): use spaceless Exec in .deb desktop entry (#11117) (#11134)
