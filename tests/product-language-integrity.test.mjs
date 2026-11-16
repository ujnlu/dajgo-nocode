import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  ENGLISH_OPERATIONAL_SHELL_SEGMENTS,
  languageMix,
  unformattedLocaleFields,
  untranslatedShellChrome,
  visibleCopyStrings,
} from '../packages/shared/scripts/generation-locale.mjs';

// The compiled operational shell writes ~115 strings of its own -- record chrome, state
// chrome, empty and error copy -- in Chinese. localizeOperationalShellSource applied its
// one translation table only when the locale started with `en` and returned the source
// untouched otherwise, so every pt, es, fr, de, it, tr, ko and ar product shipped a
// Chinese shell. The Han sweep would have caught it, except the recorded run also had
// the locale wrong, and fixing the locale alone turns this into a failure no batch can
// repair, because no batch wrote the source it fires on.

test('the shell segment table is the compiler and the gate reading one list', async () => {
  const compiler = await readFile(
    new URL('../packages/shared/scripts/compile-contract-app.mjs', import.meta.url),
    'utf8',
  );

  assert.match(
    compiler,
    /import \{ ENGLISH_OPERATIONAL_SHELL_SEGMENTS \} from '\.\/generation-locale\.mjs'/u,
    'two copies of this table would drift, and the gate would check the wrong one',
  );
  assert.ok(ENGLISH_OPERATIONAL_SHELL_SEGMENTS.size > 100);
  assert.equal(ENGLISH_OPERATIONAL_SHELL_SEGMENTS.get('正在读取服务端数据'), 'Loading server data');
});

// Script classification cannot separate English from Portuguese, so the compiler's own
// fallback is checked by name rather than by script.
test('English shell chrome in a Portuguese product is a release blocker', () => {
  const found = untranslatedShellChrome(
    [{ relativePath: 'client/src/pages/Home.tsx', source: '<p>Loading server data</p><p>No records yet</p>' }],
    'pt-BR',
  );

  assert.deepEqual(found.map(entry => entry.value).sort(), ['Loading server data', 'No records yet']);
});

test('the same chrome in an English or Chinese product is not a finding', () => {
  const source = [{ relativePath: 'Home.tsx', source: 'Loading server data' }];

  assert.deepEqual(untranslatedShellChrome(source, 'en-US'), []);
  assert.deepEqual(untranslatedShellChrome(source, 'en-GB'), []);
  assert.deepEqual(untranslatedShellChrome(source, 'zh-CN'), []);
});

// "Save", "Type", "File" and "Value" are in the table and in every TypeScript source as
// identifiers and attribute names. A gate that fired on those would be worked around.
test('single-word chrome is not searched for, because it is not distinguishable', () => {
  assert.deepEqual(
    untranslatedShellChrome(
      [{ relativePath: 'Home.tsx', source: 'type Value = { file: string }; const Save = 1;' }],
      'pt-BR',
    ),
    [],
  );
});

// The Han sweep asks "is there Chinese here", which zh and ja can never fail, and which
// cannot see Portuguese prose sitting inside a Chinese product either.
test('the language split is measured for every locale, in both directions', () => {
  const portugueseInChinese = languageMix([
    '保存故事，让记忆长存。',
    '留在人们心里的故事',
    '按姓名或墓位编号搜索',
    'Encontre o memorial de um familiar ou amigo.',
    'Selecione um memorial para conhecer sua história.',
    'Preservando histórias e eternizando memórias.',
  ]);

  assert.equal(portugueseInChinese.dominant.script, 'zh');
  assert.deepEqual(
    portugueseInChinese.minority.map(group => group.script),
    ['latn'],
    'a Chinese product carrying Portuguese prose is just as unreadable',
  );
});

test('a brand and a place name are still not a second language', () => {
  const mix = languageMix([
    '保存故事，让记忆长存。',
    '留在人们心里的故事',
    '按姓名或墓位编号搜索',
    'Memorial Digital',
    'CORUMBIARA',
    'RONDÔNIA',
  ]);

  assert.deepEqual(mix.minority, []);
});

// The scaffold's own guidance blocks are long English prose sitting directly above the
// chrome they describe. Counting them would fire this gate on every correct app.
test('comments and code are not visible copy', () => {
  const source = `
    /* Shell wiring only, not a design. This batch owns this file for the whole run:
       recompose the topology, navigation shape, and chrome from the installed
       business components and @/components/ui/* primitives. */
    // Keep navigation pushing viewPath(viewId) or browser QA fails every destination.
    export default function Home() {
      const wide = columns > 2 && rows < 8;
      return (
        <nav aria-label="业务导航" className="flex flex-wrap gap-x-5 text-sm">
          <a href="/memoriais">Memoriais em destaque</a>
          <p title="Buscar memoriais">已显示 3 个功能</p>
        </nav>
      );
    }
  `;

  assert.deepEqual(visibleCopyStrings(source).sort(), [
    'Buscar memoriais',
    'Memoriais em destaque',
    '已显示 3 个功能',
    '业务导航',
  ].sort());
  // `@/components/ui/*` inside a block comment is `/` then `*`, not a terminator, so
  // the rest of the guidance block does not leak back out as copy.
  assert.ok(!visibleCopyStrings(source).some(value => value.includes('primitives')));
});

test('the gate reads product source, not the whole client tree', async () => {
  const verifier = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );
  const gate = /export async function verifyGenerationLocale\(root\) \{([\s\S]*?)\n\}/u.exec(verifier)?.[1] ?? '';

  assert.match(gate, /const authoredSources = productSources\.filter\(/u);
  assert.match(gate, /NON_PRODUCT_SOURCE_PATH\.test\(relativePath\)/u);
  assert.ok(
    gate.indexOf('authoredSources') < gate.indexOf('languageMix('),
    'vendored primitives ship their own copy and would fire this gate on every app',
  );
  assert.match(gate, /GENERATION_LOCALE_CHROME_UNTRANSLATED/u);
  assert.ok(
    gate.indexOf('const disallowHan') < gate.indexOf('languageMix('),
    'the Han sweep is kept as it was; the split check is added beside it, not instead of it',
  );
});

// 图2 again, the part that is not about language: `Nascimento 1938-09-12` in a Brazilian
// product. "Use the locale manifest for date/number/currency formatting" has been in the
// localization guidance from the start; the compiler rendered every value as
// String(value) and nothing checked that anyone else did better.
test('a displayed date field with no formatter is a finding', () => {
  const app = {
    entities: [{ name: 'Memorial', fields: [{ name: 'nascimento', type: 'date' }, { name: 'nome', type: 'text' }] }],
    views: [{ id: 'directory', type: 'EntityList', entity: 'Memorial', columns: ['nome', 'nascimento'] }],
  };

  assert.deepEqual(
    unformattedLocaleFields(app, [{ source: '<dd>{String(record.values.nascimento)}</dd>' }]),
    ['Memorial.nascimento (date)'],
  );
  assert.deepEqual(
    unformattedLocaleFields(app, [
      { source: "record.values.nascimento; new Intl.DateTimeFormat('pt-BR').format(parsed)" },
    ]),
    [],
  );
  assert.deepEqual(
    unformattedLocaleFields(app, [
      { source: 'record.values.nascimento; value.toLocaleDateString(PRODUCT_LOCALE)' },
    ]),
    [],
    'any locale formatter satisfies it; the compiler is not the only way to render a date',
  );

  // A static marketing page compiles its sections and never reads a record, yet the
  // contract it embeds still lists every field by name. Nothing rendered is nothing to
  // format, and pointing a repair at a page with no dates on it would be noise.
  assert.deepEqual(
    unformattedLocaleFields(app, [{ source: 'const declaredSchema = { "Memorial": ["nome", "nascimento"] };' }]),
    [],
  );
});

// `<input type="date">` holds the ISO value on purpose. Demanding a formatter there
// would ask a batch to break its own form to satisfy a gate.
test('a date that only ever appears in a form is exempt', () => {
  const app = {
    entities: [{ name: 'Memorial', fields: [{ name: 'nascimento', type: 'date' }] }],
    views: [{ id: 'novo', type: 'EntityForm', entity: 'Memorial', fields: ['nascimento'] }],
  };

  assert.deepEqual(unformattedLocaleFields(app, [{ source: '<input type="date" />' }]), []);
});

test('the compiled shell satisfies the gate it is checked by', async () => {
  const { compileContractApp } = await import(
    '../packages/shared/scripts/compile-contract-app.mjs'
  );
  const app = {
    audience: 'tob',
    app: {
      name: 'Memorial',
      locale: 'pt-BR',
      entities: [
        {
          name: 'Memorial',
          label: 'Memorial',
          fields: [
            { name: 'nome', label: 'Nome', type: 'text' },
            { name: 'nascimento', label: 'Nascimento', type: 'date' },
          ],
        },
      ],
      views: [
        { id: 'lista', type: 'EntityList', entity: 'Memorial', title: 'Memoriais', columns: ['nome', 'nascimento'] },
      ],
      navigation: [{ view: 'lista', label: 'Memoriais' }],
      roles: [{ id: 'visitante', label: 'Visitante' }],
    },
  };
  const compile = localizationMessages =>
    Object.entries(
      compileContractApp({
        template: 'web-db-user',
        appDefinition: app,
        components: ['EntityList'],
        projectTitle: 'Memorial',
        audience: 'tob',
        generationLocale: {
          locale: 'pt-BR',
          direction: 'ltr',
          timeZone: 'America/Sao_Paulo',
          currency: 'BRL',
        },
        localizationMessages,
      }),
    ).map(([relativePath, source]) => ({ relativePath, source }));

  assert.deepEqual(
    unformattedLocaleFields(app.app, compile({})),
    [],
    'shipping a gate the compiler itself fails would fail every run on code no batch wrote',
  );

  // With nothing supplied the compiler falls back to English rather than leaving
  // Chinese, and the gate reports exactly that: readable, wrong language, not shippable.
  const untranslated = untranslatedShellChrome(compile({}), 'pt-BR');
  assert.ok(untranslated.length > 0, 'the English fallback is a finding, not an outcome');
  assert.ok(
    untranslated.some(entry => entry.value === 'Loading server data'),
    'and it names the copy a reader would actually meet',
  );

  const translated = compile(
    Object.fromEntries(
      [...ENGLISH_OPERATIONAL_SHELL_SEGMENTS.keys()].map(source => [source, `pt:${source}`]),
    ),
  );
  assert.deepEqual(untranslatedShellChrome(translated, 'pt-BR'), []);
  assert.ok(
    translated.some(entry => entry.source.includes('pt:正在读取服务端数据')),
    'the supplied translation is what ships',
  );
});

// The gate names the unformatted field only after a run has already shipped it, and no
// gate can decide whether a record surface is designed. Both rules belong in the
// always-read guidance, ahead of the failure.
test('the always-read guidance carries both rules 图2 broke', async () => {
  const localization = await readFile(
    new URL('../references/generation-localization.md', import.meta.url),
    'utf8',
  );
  const interaction = await readFile(
    new URL('../references/interaction-integrity.md', import.meta.url),
    'utf8',
  );

  assert.match(localization, /Format displayed values, do not print them/u);
  assert.match(
    localization,
    /format a date-only value in UTC/u,
    'the shift that turns 1938-09-12 into the 11th is the part that gets rediscovered',
  );
  assert.match(interaction, /A record surface is a designed page, not the record's field list/u);
  assert.match(interaction, /publishes the storage shape/u);
});
