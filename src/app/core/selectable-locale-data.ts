import locale_ar from '@angular/common/locales/ar';
import locale_cs from '@angular/common/locales/cs';
import locale_de from '@angular/common/locales/de';
import locale_es from '@angular/common/locales/es';
import locale_fa from '@angular/common/locales/fa';
import locale_fi from '@angular/common/locales/fi';
import locale_fr from '@angular/common/locales/fr';
import locale_hr from '@angular/common/locales/hr';
import locale_id from '@angular/common/locales/id';
import locale_it from '@angular/common/locales/it';
import locale_ja from '@angular/common/locales/ja';
import locale_ko from '@angular/common/locales/ko';
import locale_nb from '@angular/common/locales/nb';
import locale_nl from '@angular/common/locales/nl';
import locale_pl from '@angular/common/locales/pl';
import locale_pt from '@angular/common/locales/pt';
import locale_ro from '@angular/common/locales/ro';
import locale_ro_md from '@angular/common/locales/ro-MD';
import locale_ru from '@angular/common/locales/ru';
import locale_sk from '@angular/common/locales/sk';
import locale_sv from '@angular/common/locales/sv';
import locale_tr from '@angular/common/locales/tr';
import locale_uk from '@angular/common/locales/uk';
import locale_vi from '@angular/common/locales/vi';
import locale_zh from '@angular/common/locales/zh';

// All selectable locale data is registered during the same idle startup task.
// Group it into one lazy chunk instead of dozens of tiny HTTP requests.
export const SELECTABLE_LOCALE_DATA = {
  ar: locale_ar,
  cs: locale_cs,
  de: locale_de,
  es: locale_es,
  fa: locale_fa,
  fi: locale_fi,
  fr: locale_fr,
  hr: locale_hr,
  id: locale_id,
  it: locale_it,
  ja: locale_ja,
  ko: locale_ko,
  nb: locale_nb,
  nl: locale_nl,
  pl: locale_pl,
  pt: locale_pt,
  ro: locale_ro,
  ro_md: locale_ro_md,
  ru: locale_ru,
  sk: locale_sk,
  sv: locale_sv,
  tr: locale_tr,
  uk: locale_uk,
  vi: locale_vi,
  zh: locale_zh,
} as const;
