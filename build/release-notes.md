# Ultra Tasks 0.5.1

Export an encrypted backup and keep your account recovery key before upgrading.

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

This release incorporates upstream changes from Super Productivity. [Upstream base 25cce3b3](https://github.com/super-productivity/super-productivity/commit/25cce3b318e0609cfd93f55236da70d0917c501b), plus selected later changes listed in the [upstream audit](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/maintenance/upstream-audit-2026-12.md).
