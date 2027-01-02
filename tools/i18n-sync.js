#!/usr/bin/env node
'use strict';

// Keeps every language current with the English texts of the app and the bundled
// plugins. Usage and workflow: docs/i18n-script-usage.md.
//
// tools/i18n-source-hashes.json records, per text, the English wording that the
// translations were made from. A text is pending when a language lacks it or
// when its English no longer matches that record, which a plain "missing key"
// check cannot see.

const { createHash } = require('node:crypto');
const {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} = require('node:fs');
const { dirname, join, relative } = require('node:path');
const { isLocaleOnlyPluralForm } = require('./clean-translations');
const {
  collectLeafKeys,
  collectPlaceholders,
  findBraceDefect,
  getValueAtPath,
} = require('./test-lng-files');

const ROOT = join(__dirname, '..');
const APP_SCOPE = 'app';
const HASHES_FILE = join('tools', 'i18n-source-hashes.json');
const PENDING_FILE = join('.tmp', 'i18n', 'pending.json');
const UNTRANSLATED_PLUGINS = new Set([
  'boilerplate-solid-js', // sample code for plugin authors
  // Replaced by the importer in Settings, which uses the app's own texts.
  'ticktick-import',
  'todoist-import',
]);

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const hashText = (text) => createHash('sha256').update(text).digest('hex').slice(0, 10);

const isExtraPlural = (key, englishKeys) =>
  !englishKeys.includes(key) && isLocaleOnlyPluralForm(key, englishKeys);

const findScopes = (root) => {
  const scopes = { [APP_SCOPE]: join(root, 'src', 'assets', 'i18n') };
  const pluginRoot = join(root, 'packages', 'plugin-dev');
  const plugins = existsSync(pluginRoot) ? readdirSync(pluginRoot).sort() : [];
  for (const plugin of plugins) {
    if (UNTRANSLATED_PLUGINS.has(plugin)) continue;
    const directory = [
      join(pluginRoot, plugin, 'i18n'),
      join(pluginRoot, plugin, 'src', 'i18n'),
    ].find((candidate) => existsSync(join(candidate, 'en.json')));
    if (directory) scopes[plugin] = directory;
  }
  return scopes;
};

const loadProject = (root = ROOT) => {
  const scopes = findScopes(root);
  const languages = readdirSync(scopes[APP_SCOPE])
    .filter((file) => file.endsWith('.json') && file !== 'en.json')
    .map((file) => file.slice(0, -'.json'.length))
    .sort();
  const hashesPath = join(root, HASHES_FILE);
  const hashes = existsSync(hashesPath) ? readJson(hashesPath) : {};
  const texts = {};
  for (const [scope, directory] of Object.entries(scopes)) {
    texts[scope] = { en: readJson(join(directory, 'en.json')) };
    for (const language of languages) {
      const file = join(directory, `${language}.json`);
      texts[scope][language] = existsSync(file) ? readJson(file) : {};
    }
  }
  return { root, scopes, languages, hashes, texts };
};

/** scope -> key -> { en, languages, current? }, only for texts that need work. */
const findPending = ({ languages, hashes, texts }) => {
  const pending = {};
  for (const [scope, byLanguage] of Object.entries(texts)) {
    for (const key of collectLeafKeys(byLanguage.en)) {
      const en = getValueAtPath(byLanguage.en, key);
      const translated = languages.filter(
        (language) => getValueAtPath(byLanguage[language], key) !== undefined,
      );
      const isSameEnglish = hashes[scope]?.[key] === hashText(en);
      const needed = isSameEnglish
        ? languages.filter((language) => !translated.includes(language))
        : languages;
      if (needed.length === 0) continue;

      pending[scope] ??= {};
      pending[scope][key] = { en, languages: needed };
      if (!isSameEnglish && translated.length > 0) {
        // What the languages say now: a small English edit rarely needs a rewrite.
        pending[scope][key].current = Object.fromEntries(
          translated.map((language) => [
            language,
            getValueAtPath(byLanguage[language], key),
          ]),
        );
      }
    }
  }
  return pending;
};

const unique = (values) => [...new Set(values)].sort();

// Tag names and real links. Attributes, the number of <strong>s and example
// addresses may differ; syntax hints such as "#<tag>" are not HTML.
const collectMarkup = (text) =>
  unique([
    ...[...text.matchAll(/<(a|b|br|code|div|em|li|ol|p|strong|ul)\b/gi)].map((match) =>
      match[1].toLowerCase(),
    ),
    ...[...text.matchAll(/https?:\/\/[\w.:/?&=%#~+@-]+/gi)]
      .map((match) => match[0].replace(/[.,:;]+$/, ''))
      .filter((url) => !/example|host|domain/i.test(url)),
  ]);

const findTranslationDefect = (en, translation) => {
  if (typeof translation !== 'string' || !translation.trim()) return 'empty';
  const braceDefect = findBraceDefect(translation);
  if (braceDefect) return braceDefect;
  const isSame = (a, b) => a.join('\n') === b.join('\n');
  if (
    !isSame(unique(collectPlaceholders(en)), unique(collectPlaceholders(translation)))
  ) {
    return 'placeholders differ from English';
  }
  return isSame(collectMarkup(en), collectMarkup(translation))
    ? null
    : 'HTML tags or links differ from English';
};

const setValueAtPath = (object, key, value) => {
  const path = key.split('.');
  const last = path.pop();
  let current = object;
  for (const part of path) current = current[part] ??= {};
  current[last] = value;
};

/** English key order; drops texts English no longer has, keeps extra plural forms. */
const orderLikeEnglish = (en, translation) => {
  const englishKeys = collectLeafKeys(en);
  const extraPlurals = collectLeafKeys(translation).filter((key) =>
    isExtraPlural(key, englishKeys),
  );
  const copy = (source, prefix) => {
    const result = {};
    for (const [name, value] of Object.entries(source)) {
      const key = prefix ? `${prefix}.${name}` : name;
      if (value !== null && typeof value === 'object') {
        const child = copy(value, key);
        if (Object.keys(child).length > 0) result[name] = child;
      } else {
        const translated = getValueAtPath(translation, key);
        if (translated !== undefined) result[name] = translated;
      }
    }
    return result;
  };
  const ordered = copy(en, '');
  for (const key of extraPlurals) {
    setValueAtPath(ordered, key, getValueAtPath(translation, key));
  }
  return ordered;
};

const saveTranslations = ({ root, scopes, languages, texts }, scope) => {
  for (const language of languages) {
    writeJson(
      join(scopes[scope], `${language}.json`),
      orderLikeEnglish(texts[scope].en, texts[scope][language]),
    );
  }
  return relative(root, scopes[scope]);
};

const saveHashes = ({ root, hashes, texts }) => {
  const current = {};
  for (const scope of Object.keys(texts)) {
    const entries = collectLeafKeys(texts[scope].en)
      .filter((key) => hashes[scope]?.[key])
      .map((key) => [key, hashes[scope][key]]);
    if (entries.length > 0) current[scope] = Object.fromEntries(entries);
  }
  writeJson(join(root, HASHES_FILE), current);
};

/**
 * Applies `{ language: { scope: { key: text } } }`. Every pending language of a
 * key must be present, because the recorded English wording covers all of them.
 * Returns the problems found; nothing is written when there are any.
 */
const applyTranslations = (project, translations) => {
  const { languages, hashes, texts } = project;
  const pending = findPending(project);
  const problems = [];
  const touched = new Map();

  for (const [language, byScope] of Object.entries(translations)) {
    if (!languages.includes(language)) {
      problems.push(`${language}: unknown language`);
      continue;
    }
    for (const [scope, byKey] of Object.entries(byScope)) {
      if (!texts[scope]) {
        problems.push(`${language} ${scope}: unknown scope`);
        continue;
      }
      const englishKeys = collectLeafKeys(texts[scope].en);
      for (const [key, text] of Object.entries(byKey)) {
        const sourceKey = isExtraPlural(key, englishKeys)
          ? key.replace(/[^.]+$/, 'OTHER')
          : key;
        const isKnown = englishKeys.includes(sourceKey);
        const defect = isKnown
          ? findTranslationDefect(getValueAtPath(texts[scope].en, sourceKey), text)
          : 'not in en.json';
        if (defect) {
          problems.push(`${language} ${scope} ${key}: ${defect}`);
          continue;
        }
        if (!touched.has(scope)) touched.set(scope, new Set());
        touched.get(scope).add(sourceKey);
      }
    }
  }

  for (const [scope, keys] of touched) {
    for (const key of keys) {
      const missing = (pending[scope]?.[key]?.languages ?? []).filter(
        (language) => translations[language]?.[scope]?.[key] === undefined,
      );
      if (missing.length > 0) {
        problems.push(`${scope} ${key}: no translation for ${missing.join(', ')}`);
      }
    }
  }
  if (problems.length > 0) return problems;

  for (const [language, byScope] of Object.entries(translations)) {
    for (const [scope, byKey] of Object.entries(byScope)) {
      for (const [key, text] of Object.entries(byKey)) {
        setValueAtPath(texts[scope][language], key, text);
      }
    }
  }
  for (const [scope, keys] of touched) {
    hashes[scope] ??= {};
    for (const key of keys) {
      hashes[scope][key] = hashText(getValueAtPath(texts[scope].en, key));
    }
    saveTranslations(project, scope);
  }
  saveHashes(project);
  return [];
};

/** Records the current English as translated, for edits that change no meaning. */
const acceptEnglish = (project, ids) => {
  const { hashes, texts } = project;
  const pending = findPending(project);
  const isAll = ids.includes('--all');
  const problems = ids
    .filter((id) => id !== '--all')
    .filter((id) => {
      const [scope, key] = id.split(':');
      return !pending[scope]?.[key];
    })
    .map((id) => `${id}: not pending`);
  if (problems.length > 0) return problems;

  for (const [scope, byKey] of Object.entries(pending)) {
    for (const [key, { en, current }] of Object.entries(byKey)) {
      if (!isAll && !ids.includes(`${scope}:${key}`)) continue;
      // Without a text in every language there is nothing to keep.
      if (Object.keys(current ?? {}).length !== project.languages.length) {
        problems.push(`${scope}:${key}: not translated into every language yet`);
        continue;
      }
      hashes[scope] ??= {};
      hashes[scope][key] = hashText(en);
    }
  }
  if (problems.length === 0) saveHashes(project);
  return problems;
};

const mergeTranslations = (files) => {
  const merged = {};
  for (const file of files) {
    for (const [language, byScope] of Object.entries(readJson(file))) {
      for (const [scope, byKey] of Object.entries(byScope)) {
        merged[language] ??= {};
        merged[language][scope] = { ...merged[language][scope], ...byKey };
      }
    }
  }
  return merged;
};

const countPending = (pending) =>
  Object.values(pending).reduce((sum, byKey) => sum + Object.keys(byKey).length, 0);

const isStableVersion = (version) => !version.includes('-');

const run = ([command, ...args], root = ROOT) => {
  const project = loadProject(root);
  if (command === 'status' || command === 'pending') {
    const pending = findPending(project);
    const count = countPending(pending);
    if (command === 'pending') writeJson(join(root, PENDING_FILE), pending);
    for (const [scope, byKey] of Object.entries(pending)) {
      const keys = Object.keys(byKey);
      const more = keys.length > 5 ? `, … ${keys.length - 5} more` : '';
      console.log(`${scope}: ${keys.length} (${keys.slice(0, 5).join(', ')}${more})`);
    }
    console.log(
      count === 0
        ? `All ${project.languages.length} languages are up to date.`
        : `${count} English text(s) are new or changed and need translating ` +
            `(docs/i18n-script-usage.md).`,
    );
    if (command === 'pending' && count > 0) console.log(`Details: ${PENDING_FILE}`);
    const isRelease =
      args.includes('--release') &&
      isStableVersion(readJson(join(root, 'package.json')).version);
    return count > 0 && isRelease ? 1 : 0;
  }
  if ((command === 'apply' || command === 'accept') && args.length > 0) {
    const problems =
      command === 'apply'
        ? applyTranslations(project, mergeTranslations(args))
        : acceptEnglish(project, args);
    problems.forEach((problem) => console.error(problem));
    console.log(
      problems.length > 0
        ? `${problems.length} problem(s); nothing was changed.`
        : `Done. ${countPending(findPending(project))} text(s) still pending.`,
    );
    return problems.length > 0 ? 1 : 0;
  }
  console.error(
    'Usage: node tools/i18n-sync.js status [--release] | pending | ' +
      'apply <file.json...> | accept <scope:KEY...|--all>',
  );
  return 1;
};

if (require.main === module) process.exitCode = run(process.argv.slice(2));

module.exports = {
  acceptEnglish,
  applyTranslations,
  findPending,
  findTranslationDefect,
  loadProject,
  run,
};
