# Keeping translations current

Ultra Tasks ships in English and 27 other languages. Features change English
only; the other languages are brought up to date in one batch before a release,
normally by an AI agent. This page is the procedure for that batch.
[TRANSLATING.md](TRANSLATING.md) covers adding texts and using them in code.

## How it works

`npm run i18n` ([tools/i18n-sync.js](../tools/i18n-sync.js)) covers the app
(`src/assets/i18n/`) and the bundled plugins (`packages/plugin-dev/*/i18n/`).
[tools/i18n-source-hashes.json](../tools/i18n-source-hashes.json) records which
English wording the translations were made from, so the tool finds texts that are
new **and** texts whose English changed after they were translated.

| Command                                            | What it does                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run i18n -- status`                           | Counts the texts that need translating. Also part of `npm run int:test`.                       |
| `npm run i18n -- pending`                          | Writes them, with the current translations, to `.tmp/i18n/pending.json`.                       |
| `npm run i18n -- apply <file.json...>`             | Checks translations, writes them to the language files and records the English.                |
| `npm run i18n -- accept <scope:KEY...>` or `--all` | Keeps the translations of English edits that change no meaning, such as a typo.                |
| `npm run i18n -- status --release`                 | Fails when texts are pending and `package.json` has a stable version. Betas may be incomplete. |

The release workflow runs the last one, so a stable release cannot ship with
missing or outdated translations.

## When

- **While building a feature:** edit `en.json` only. Until the batch runs, a new
  text shows in English and a changed text shows its older translation.
- **Exception:** a changed English text that gains or loses a placeholder, HTML
  tag or link must be translated in the same change, because `npm run int:test`
  rejects translations that no longer match.
- **Before each stable release:** run the batch below after the last text change.

## The batch

1. `npm run i18n -- pending`, then read `.tmp/i18n/pending.json`. Each entry has
   the English (`en`), the `languages` that need it, and for changed English the
   `current` translations.
2. If only spelling or punctuation of the English changed, `accept` those keys.
3. Translate the rest. Write one file per language or group of languages, for
   example `.tmp/i18n/de.json`. `app` is the app; a plugin is named by its folder:

   ```json
   {
     "de": {
       "app": { "G.SAVE": "Speichern" },
       "github-issue-provider": { "CFG.TOKEN": "Zugriffstoken" }
     }
   }
   ```

4. `npm run i18n -- apply .tmp/i18n/*.json` with **all** files at once (leave out
   `pending.json`). It writes nothing until every pending language of a text is
   there and placeholders, HTML tags and links match the English.
5. `npm run int:test`, then open the changed screens in German (long words), one
   of Chinese or Japanese, and Arabic (right to left).

For a large batch, languages are independent and can be split between agents.

## Translation rules

- Look up how the language file already names a thing, and use the same word and
  the same form of address. Keep a feature's name identical everywhere.
- Write natural, short interface text, not word for word. Use the key and the
  place it is used in the code to find the meaning of short words ("Open",
  "Done", "All").
- Never lose a safety fact: data is deleted, cannot be undone, a password cannot
  be recovered, other devices are affected.
- Keep unchanged: `{{placeholders}}`, `${…}`, HTML tags, links, paths, `→` in
  menu paths, shortcuts and product names (Ultra Tasks, GitHub, Jira, WebDAV…).
- These are different things: _deadline_ (must be finished by), _planned date_
  (when to work on it) and _reminder_. _Calendar_ is the former Schedule view.
  _Issue_ is a ticket in a tracker.
- The product's sync is "Ultra Tasks sync". SuperSync is the older upstream
  service and keeps its name.
- Plurals: languages with more forms than English may add `FEW`, `MANY` and so on
  beside `ONE` and `OTHER`. Where a count has no plural keys, word it so that it
  fits any number, for example "Tasks: {{count}}".
- If a translation really is the same as the English, write it anyway.

## Adding a language or a plugin

A plugin takes part as soon as it has `i18n/en.json`; list all its languages in
its manifest, or they are never loaded. A new language is picked up once its file
exists in `src/assets/i18n/`; every text is then missing and becomes pending.
Selecting it in the app needs an entry in
[`LanguageCode`](../src/app/core/locale.constants.ts) and in the
[language settings](../src/app/features/config/).
