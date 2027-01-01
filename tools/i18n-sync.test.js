const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  acceptEnglish,
  applyTranslations,
  findPending,
  findTranslationDefect,
  loadProject,
  run,
} = require('./i18n-sync');
const { collectLeafKeys, getValueAtPath } = require('./test-lng-files');

const write = (root, file, value) => {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value));
};
const read = (root, file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const APP = 'src/assets/i18n';
const PLUGIN = 'packages/plugin-dev/demo/i18n';

// Two languages, one plugin, everything translated and recorded.
const makeProject = (t, version = '1.0.0') => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true }));
  write(root, 'package.json', { version });
  write(root, `${APP}/en.json`, { G: { SAVE: 'Save', HELLO: 'Hello {{name}}' } });
  write(root, `${APP}/de.json`, { G: { HELLO: 'Hallo {{name}}', SAVE: 'Speichern' } });
  write(root, `${APP}/pl.json`, { G: { SAVE: 'Zapisz', HELLO: 'Cześć {{name}}' } });
  write(root, `${PLUGIN}/en.json`, { TITLE: 'Demo' });
  write(root, `${PLUGIN}/de.json`, { TITLE: 'Vorführung' });
  write(root, `${PLUGIN}/pl.json`, { TITLE: 'Pokaz' });
  assert.deepEqual(acceptEnglish(loadProject(root), ['--all']), []);
  return root;
};

test('reports nothing when every language matches the recorded English', (t) => {
  assert.deepEqual(findPending(loadProject(makeProject(t))), {});
});

test('finds new texts, changed English and single missing languages', (t) => {
  const root = makeProject(t);
  write(root, `${APP}/en.json`, {
    G: { SAVE: 'Save now', HELLO: 'Hello {{name}}', NEW: 'New' },
  });
  write(root, `${PLUGIN}/pl.json`, {});

  assert.deepEqual(findPending(loadProject(root)), {
    app: {
      'G.NEW': { en: 'New', languages: ['de', 'pl'] },
      'G.SAVE': {
        en: 'Save now',
        languages: ['de', 'pl'],
        current: { de: 'Speichern', pl: 'Zapisz' },
      },
    },
    demo: { TITLE: { en: 'Demo', languages: ['pl'] } },
  });
});

test('a new text stays pending when its English was copied into the languages', (t) => {
  const root = makeProject(t);
  for (const language of ['en', 'de', 'pl']) {
    const file = `${APP}/${language}.json`;
    const texts = read(root, file);
    write(root, file, { G: { ...texts.G, NEW: 'New' } });
  }
  assert.deepEqual(Object.keys(findPending(loadProject(root)).app), ['G.NEW']);
});

test('applies translations in English order, with extra plurals and without leftovers', (t) => {
  const root = makeProject(t);
  write(root, `${APP}/en.json`, {
    N: { ONE: '{{count}} task', OTHER: '{{count}} tasks' },
    G: { HELLO: 'Hello {{name}}' },
  });
  const problems = applyTranslations(loadProject(root), {
    de: { app: { 'N.ONE': '{{count}} Aufgabe', 'N.OTHER': '{{count}} Aufgaben' } },
    pl: {
      app: {
        'N.ONE': '{{count}} zadanie',
        'N.FEW': '{{count}} zadania',
        'N.OTHER': '{{count}} zadań',
      },
    },
  });

  assert.deepEqual(problems, []);
  assert.equal(
    fs.readFileSync(path.join(root, APP, 'pl.json'), 'utf8'),
    `${JSON.stringify(
      {
        N: {
          ONE: '{{count}} zadanie',
          OTHER: '{{count}} zadań',
          FEW: '{{count}} zadania',
        },
        G: { HELLO: 'Cześć {{name}}' },
      },
      null,
      2,
    )}\n`,
  );
  assert.deepEqual(findPending(loadProject(root)), {});
  assert.equal(read(root, 'tools/i18n-source-hashes.json').app['G.SAVE'], undefined);
});

test('writes nothing when a translation is broken or a language is left out', (t) => {
  const root = makeProject(t);
  write(root, `${APP}/en.json`, { G: { SAVE: 'Save', HELLO: 'Hi {{name}}' } });
  const before = fs.readFileSync(path.join(root, APP, 'de.json'), 'utf8');

  assert.deepEqual(
    applyTranslations(loadProject(root), {
      de: { app: { 'G.HELLO': 'Hi {{name}}', 'G.GONE': 'x' } },
      xx: {},
    }),
    [
      'de app G.GONE: not in en.json',
      'xx: unknown language',
      'app G.HELLO: no translation for pl',
    ],
  );
  assert.equal(fs.readFileSync(path.join(root, APP, 'de.json'), 'utf8'), before);
});

test('checks placeholders, markup and empty texts', () => {
  const en = 'Open <b>{{name}}</b> at https://example.com/a';
  assert.equal(
    findTranslationDefect(en, 'https://example.com/a: <b>{{name}}</b> öffnen'),
    null,
  );
  assert.match(findTranslationDefect(en, 'Öffnen'), /placeholders/);
  assert.match(findTranslationDefect(en, '{{name}} öffnen'), /HTML/);
  assert.equal(findTranslationDefect(en, ' '), 'empty');
  assert.equal(findTranslationDefect('{{a}}', '{{{a}}'), 'brace run');
});

test('accepts English edits that change no meaning, but not untranslated texts', (t) => {
  const root = makeProject(t);
  write(root, `${APP}/en.json`, {
    G: { SAVE: 'Save.', HELLO: 'Hello {{name}}', NEW: 'New' },
  });
  assert.deepEqual(acceptEnglish(loadProject(root), ['app:G.NEW']), [
    'app:G.NEW: not translated into every language yet',
  ]);
  assert.deepEqual(acceptEnglish(loadProject(root), ['app:G.SAVE']), []);
  assert.deepEqual(Object.keys(findPending(loadProject(root)).app), ['G.NEW']);
});

test('only a stable release fails on pending texts', (t) => {
  t.mock.method(console, 'log', () => {});
  for (const [version, expected] of [
    ['1.1.0', 1],
    ['1.1.0-beta.1', 0],
  ]) {
    const root = makeProject(t, version);
    assert.equal(run(['status', '--release'], root), 0);
    write(root, `${PLUGIN}/en.json`, { TITLE: 'Demo 2' });
    assert.equal(run(['status', '--release'], root), expected);
    assert.equal(run(['status'], root), 0);
  }
});

test('every shipped translation keeps the placeholders, markup and links of its English', () => {
  const { languages, texts } = loadProject();
  const defects = [];
  for (const [scope, byLanguage] of Object.entries(texts)) {
    for (const key of collectLeafKeys(byLanguage.en)) {
      const en = getValueAtPath(byLanguage.en, key);
      for (const language of languages) {
        const translation = getValueAtPath(byLanguage[language], key);
        // A missing text shows English; `status` reports it.
        if (translation === undefined) continue;
        const defect = findTranslationDefect(en, translation);
        if (defect) defects.push(`${language} ${scope} ${key}: ${defect}`);
      }
    }
  }
  assert.deepEqual(defects, []);
});

// A language missing from the manifest is never loaded, however complete its file is.
test('plugin translations are listed in the plugin manifest', () => {
  const project = loadProject();
  for (const [scope, directory] of Object.entries(project.scopes)) {
    if (scope === 'app') continue;
    const plugin = path.join(__dirname, '..', 'packages', 'plugin-dev', scope);
    const manifest = [
      path.join(plugin, 'src', 'manifest.json'),
      path.join(plugin, 'manifest.json'),
    ].find((file) => fs.existsSync(file));
    const files = fs.readdirSync(directory).map((file) => path.basename(file, '.json'));
    const { languages } = JSON.parse(fs.readFileSync(manifest, 'utf8')).i18n;
    assert.deepEqual([...languages].sort(), files.sort(), scope);
  }
});
