import localeEnGB from '@angular/common/locales/en-GB';
import localeEnUS from '@angular/common/locales/en';

/**
 * All of available app languages
 * ! Should use lowercase
 */
export enum LanguageCode {
  ar = 'ar',
  de = 'de',
  cs = 'cs',
  en = 'en',
  es = 'es',
  fa = 'fa',
  fi = 'fi',
  fr = 'fr',
  hr = 'hr',
  id = 'id',
  it = 'it',
  ja = 'ja',
  ko = 'ko',
  nl = 'nl',
  nb = 'nb',
  pl = 'pl',
  pt = 'pt',
  pt_br = 'pt-br', // Portuguese (Brazil)
  ru = 'ru',
  sk = 'sk',
  sv = 'sv',
  tr = 'tr',
  uk = 'uk',
  zh = 'zh', // Chinese (Simplified)
  zh_tw = 'zh-tw', // Chinese (Traditional)
  ro = 'ro',
  ro_md = 'ro-md', // Romanian (Moldova)
  vi = 'vi', // Vietnamese
}

/**
 * Single source of truth for "is this a language code the app knows?".
 * Used to validate and filter plugin `i18n.languages` declarations, which are
 * plain strings from a third-party manifest.
 */
export const SUPPORTED_LANGUAGE_CODES: ReadonlySet<string> = new Set<string>(
  Object.values(LanguageCode),
);

/**
 * We're assuming that the other language speakers are likely to speak English
 * and as English offers most likely the best experience, we use it as default
 */
export const AUTO_SWITCH_LNGS: LanguageCode[] = [
  LanguageCode.zh,
  LanguageCode.zh_tw,
  LanguageCode.ar,
  LanguageCode.fa,
  LanguageCode.ja,
  LanguageCode.ko,
  LanguageCode.ru,
  LanguageCode.tr,
];

export const RTL_LANGUAGES: LanguageCode[] = [LanguageCode.ar, LanguageCode.fa];

/**
 * This is a specification used to date-time localization
 * ! Should use lowercase
 */
export const DateTimeLocales = {
  ...LanguageCode,
  en_gb: `${LanguageCode.en}-gb`,
  en_us: `${LanguageCode.en}-us`,
  tr_tr: `${LanguageCode.tr}-tr`,
  de_de: `${LanguageCode.de}-de`,
  fr_fr: `${LanguageCode.fr}-fr`,
  es_es: `${LanguageCode.es}-es`,
  it_it: `${LanguageCode.it}-it`,
  ru_ru: `${LanguageCode.ru}-ru`,
  zh_cn: `${LanguageCode.zh}-cn`,
  ja_jp: `${LanguageCode.ja}-jp`,
  ko_kr: `${LanguageCode.ko}-kr`,
  cs_cz: `${LanguageCode.cs}-cz`,
  sk_sk: `${LanguageCode.sk}-sk`,
  uk_ua: `${LanguageCode.uk}-ua`,
  ro_ro: `${LanguageCode.ro}-ro`,
  ro_md: `${LanguageCode.ro}-md`,
  pl_pl: `${LanguageCode.pl}-pl`,
} as const;

export type DateTimeLocale = (typeof DateTimeLocales)[keyof typeof DateTimeLocales];

/**
 * Maps locale keys to dynamic import functions for lazy loading.
 * Both English locales are already registered at bootstrap. The remaining
 * selectable locales load together in a lazy chunk during idle startup.
 */
const loadSelectableLocale =
  (
    locale: keyof typeof import('./selectable-locale-data').SELECTABLE_LOCALE_DATA,
  ): (() => Promise<{ default: unknown }>) =>
  () =>
    import('./selectable-locale-data').then(({ SELECTABLE_LOCALE_DATA }) => ({
      default: SELECTABLE_LOCALE_DATA[locale],
    }));
export const LocaleImportFns: Record<
  keyof typeof DateTimeLocales,
  () => Promise<{ default: unknown }>
> = {
  en: () => Promise.resolve({ default: localeEnGB }),
  en_gb: () => Promise.resolve({ default: localeEnGB }),
  // The same en-US data is statically loaded by registerDefaultLocale();
  // importing it again emits a redundant network-only re-export chunk.
  en_us: () => Promise.resolve({ default: localeEnUS }),
  tr_tr: loadSelectableLocale('tr'),
  de_de: loadSelectableLocale('de'),
  de: loadSelectableLocale('de'),
  fr_fr: loadSelectableLocale('fr'),
  es_es: loadSelectableLocale('es'),
  es: loadSelectableLocale('es'),
  it_it: loadSelectableLocale('it'),
  pt_br: loadSelectableLocale('pt'),
  ru_ru: loadSelectableLocale('ru'),
  ru: loadSelectableLocale('ru'),
  zh_cn: loadSelectableLocale('zh'),
  ja_jp: loadSelectableLocale('ja'),
  ja: loadSelectableLocale('ja'),
  ko_kr: loadSelectableLocale('ko'),
  ko: loadSelectableLocale('ko'),
  zh_tw: loadSelectableLocale('zh'),
  ar: loadSelectableLocale('ar'),
  cs_cz: loadSelectableLocale('cs'),
  cs: loadSelectableLocale('cs'),
  fa: loadSelectableLocale('fa'),
  fi: loadSelectableLocale('fi'),
  fr: loadSelectableLocale('fr'),
  id: loadSelectableLocale('id'),
  it: loadSelectableLocale('it'),
  pl_pl: loadSelectableLocale('pl'),
  pl: loadSelectableLocale('pl'),
  pt: loadSelectableLocale('pt'),
  nl: loadSelectableLocale('nl'),
  nb: loadSelectableLocale('nb'),
  hr: loadSelectableLocale('hr'),
  uk_ua: loadSelectableLocale('uk'),
  uk: loadSelectableLocale('uk'),
  sk_sk: loadSelectableLocale('sk'),
  sk: loadSelectableLocale('sk'),
  sv: loadSelectableLocale('sv'),
  tr: loadSelectableLocale('tr'),
  zh: loadSelectableLocale('zh'),
  ro: loadSelectableLocale('ro'),
  ro_ro: loadSelectableLocale('ro'),
  ro_md: loadSelectableLocale('ro_md'),
  vi: loadSelectableLocale('vi'),
};

/**
 * Angular locale data for common browser-culture region variants that
 * are NOT user-selectable in the dropdown — they back the "System default"
 * option, which follows the browser's regional locale (see
 * `DateTimeFormatService`). English regions need their own data because
 * Angular's `DatePipe` would otherwise fall back through `en` (registered as
 * en-GB) and render 24h time for en-AU/en-CA/en-NZ users, while the
 * `Intl`-based code paths already render 12h for the same locale.
 *
 * Kept separate from {@link DateTimeLocales} so the `DateTimeLocale` union
 * stays limited to genuinely selectable locales. Scope is English regions
 * only: English is the most common navigator.language and the one language
 * whose bare code is pinned to en-GB. Other regional variants (es-MX,
 * fr-CA, …) still fall back to their bare language code — not always
 * region-correct, but out of scope here.
 *
 * Keys are snake_case forms of the browser culture tag (`en-AU` -> `en_au`);
 * `registerNavigatorLocale` (locale-registration.ts, awaited by an app
 * initializer before first render) matches the browser culture language against
 * them — the same `getBrowserCultureLang()` value the pipe's locale resolves to.
 * Registration itself passes no id — each data file self-reports its BCP-47
 * id, which `registerLocaleData` normalizes to lowercase.
 */
export const NAVIGATOR_FALLBACK_LOCALE_IMPORT_FNS: Record<
  string,
  () => Promise<{ default: unknown }>
> = {
  en_au: () => import('@angular/common/locales/en-AU'),
  en_ca: () => import('@angular/common/locales/en-CA'),
  en_ie: () => import('@angular/common/locales/en-IE'),
  en_in: () => import('@angular/common/locales/en-IN'),
  en_nz: () => import('@angular/common/locales/en-NZ'),
  en_ph: () => import('@angular/common/locales/en-PH'),
  en_sg: () => import('@angular/common/locales/en-SG'),
  en_za: () => import('@angular/common/locales/en-ZA'),
};

/** Default locale data, statically imported for instant availability */
export const DEFAULT_LOCALE_DATA = localeEnGB;

export const DEFAULT_LANGUAGE = LanguageCode.en;
export const DEFAULT_LOCALE = DateTimeLocales.en_gb;
export const DEFAULT_FIRST_DAY_OF_WEEK = 1; // monday
