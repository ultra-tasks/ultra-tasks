# Translation Guide

Ultra Tasks uses JSON files for translations, located in `src/assets/i18n/`.

## How to Contribute

When you add or change a text, edit **only `en.json`** and run `npm run int`. The
other languages are updated together before each release; see
[Keeping translations current](i18n-script-usage.md).

> **Exception – placeholders:** when an English string gains or loses a placeholder such as `{{count}}`, an HTML tag or a link, update its translations in the same change, using the same tool. `npm run int:test` fails when a translation does not match its English.

To correct a translation, edit the value in that language's file and run `npm run int:test`.

## Using translations in code

[T](../src/app/t.const.ts) contains translation keys, not display text. After
editing [en.json](../src/assets/i18n/en.json), run `npm run int` to regenerate T;
this command does not touch the other languages.

Translate both template text and attributes (ensure the component exposes T and
imports the translate pipe as neighboring components do):

```html
<button [title]="T.G.SAVE | translate">{{ T.G.SAVE | translate }}</button>
```

In TypeScript, use `TranslateService` where an API expects display text. APIs
that already translate keys, such as [SnackService](../src/app/core/snack/snack.service.ts),
should receive the key directly; check the receiving API before replacing a string.
Reuse existing keys and their nested naming structure before adding new ones.

Run `npm run int:test` for locale/placeholder consistency and the applicable
[code checks](../AGENTS.md#core-commands). These checks do not prove that text is
translated on screen; verify the changed UI as well.

## Important Notes

### Fallback Language

**English (`en.json`) is the fallback language.** If a key is missing from a locale file, the app displays the English text.
An empty string (`""`) is not missing: it is shown as blank text, so leave untranslated keys out of the file instead.

### Suffixes for Inflected/Dative Forms (`_NTH`)

Some keys have duplicates with an `_NTH` suffix (e.g., `ORD_FIRST` vs `ORD_FIRST_NTH`).

- `ORD_FIRST` is used as a standalone option in the quick-setting menu (e.g., "first").
- `ORD_FIRST_NTH` is used inside full sentences (e.g., dative/inflected form in German or other inflected languages like "Monthly on the first Monday").
- In languages without inflection (like English), these values are identical.

### Untranslated Keys

Leave a key out of the locale file until you have a translation for it; it then falls back to English. Do not set it to an empty string (`""`): that renders as blank text in the app, and `npm run int:test` fails on it. Do not copy the English text into the locale file either, unless it is the actual translation.

### File Format

- Nested JSON structure
- Keys use SCREAMING_SNAKE_CASE
- Keep the structure intact - only change the string values

### Example

```json
{
  "G": {
    "CANCEL": "Abbrechen",
    "SAVE": "Speichern"
  }
}
```

## Tips

- Use `en.json` as reference for context
- Keep translations concise (UI space is limited)
- Test your translations locally if possible (`ng serve`)
