import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { shellChromeCopy } from '../packages/shared/scripts/generation-locale.mjs';
import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';
import {
  LARGE_NAVIGATION_THRESHOLD,
  largeNavigationFailures,
} from '../packages/shared/scripts/navigation-shape.mjs';

// The predicate verifyGenerationLocale sweeps client/src once the locale is neither zh
// nor ja. Held here so the scaffold is measured by the gate that judges it.
const HAN_RUN = /[\p{Script=Han}]{2,}/u;

// The recorded 数字纪念馆 release: a Chinese brief for a Brazilian municipal cemetery.
// The contract copy was Portuguese and the shell the scaffold wrote was Chinese --
// 搜索业务模块, 全部功能, 业务导航, 演示身份 -- so the product read as two languages and
// no reader could read the whole page. GENERATION_LOCALE_MIXED covers the contract; the
// shell is not in the contract, and the Han sweep was skipped because the manifest
// still said zh-CN. Declaring the locale correctly does not repair it either: the sweep
// then fails on shell source no batch wrote.
async function scaffoldShell(locale, viewCount = 4, audience = 'tob') {
  const assignments = Array.from({ length: viewCount }, (unused, index) => ({
    viewId: `view-${index + 1}`,
    familyId: index % 2 === 0 ? 'family-home' : 'family-ops',
  }));
  const root = await mkdtemp(path.join(tmpdir(), 'shell-chrome-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        name: 'Memorial Digital',
        locale,
        audience,
        roles: [
          { id: 'visitor', label: 'Visitante' },
          { id: 'registrar', label: 'Administração' },
        ],
        views: assignments.map((item, index) => ({
          id: item.viewId,
          type: ['Dashboard', 'EntityList', 'CalendarView', 'ChartView'][index % 4],
          entity: 'Memorial',
        })),
        navigation: assignments.map(item => ({ view: item.viewId, label: `Memoriais ${item.viewId}` })),
        entities: [{ name: 'Memorial', fields: [{ name: 'nome' }] }],
      },
    }),
  );
  await materializeAuthoredFamilySlices(root, {
    authoring: 'ai-authored',
    families: [
      { id: 'family-home', implementationPath: 'client/src/pages/families/family-home.tsx' },
      { id: 'family-ops', implementationPath: 'client/src/pages/families/family-ops.tsx' },
    ],
    assignments,
  });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');
  await rm(root, { force: true, recursive: true });
  return shell;
}

// The shell no longer renders chrome, so the copy it used to leak is gone with it.
// What it still writes is the NAVIGATION data, whose group headings the batch renders
// verbatim -- so those remain product copy and remain the thing this file guards.
test('a Portuguese product gets no Chinese copy from the shell', async () => {
  const shell = await scaffoldShell('pt-BR');
  const chrome = shellChromeCopy('pt-BR');

  assert.doesNotMatch(shell, HAN_RUN, 'the Han sweep would fail the run on scaffold source');
  const groups = new Set(Object.values(chrome.groups));
  const rendered = [...shell.matchAll(/"group": "([^"]+)"/gu)].map(match => match[1]);
  assert.ok(rendered.length > 0, 'the destinations carry their group heading');
  assert.ok(rendered.every(group => groups.has(group)), `unlocalized groups: ${rendered}`);
  assert.equal(chrome.navigationLabel, 'Navegação principal');
});

test('a large navigation carries localized groups and an untranslated requirement', async () => {
  const viewCount = LARGE_NAVIGATION_THRESHOLD + 4;
  const shell = await scaffoldShell('pt-BR', viewCount);

  assert.doesNotMatch(shell, HAN_RUN);
  assert.match(shell, /"group": "Visão geral"/u, 'group headings are rendered, so they are copy');
  // The requirement is an instruction to the batch, not product copy, so it stays in
  // the language the contract comment is written in.
  assert.match(shell, /data-navigation-total/u);
});

// ja is one of the two locales the Han sweep skips, so Chinese copy inside a Japanese
// product is invisible to every gate. The table is the only thing that can catch it.
test('Japanese groups are translated even though no sweep would report it', async () => {
  const shell = await scaffoldShell('ja-JP', LARGE_NAVIGATION_THRESHOLD + 2);
  const chrome = shellChromeCopy('ja-JP');

  const groups = new Set(Object.values(chrome.groups));
  const rendered = [...shell.matchAll(/"group": "([^"]+)"/gu)].map(match => match[1]);
  assert.ok(rendered.length > 0);
  assert.ok(rendered.every(group => groups.has(group)), `unlocalized groups: ${rendered}`);
  assert.doesNotMatch(shell, /搜索业务模块|全部功能|业务导航/u);
});

test('a Chinese product still ships the copy this scaffold was written in', async () => {
  const shell = await scaffoldShell('zh-CN', LARGE_NAVIGATION_THRESHOLD + 2);

  assert.match(shell, /"group": "业务模块"|"group": "业务台账"/u);
});

test('an undeclared locale keeps the source language rather than guessing', () => {
  assert.equal(shellChromeCopy('').searchLabel, shellChromeCopy('zh-CN').searchLabel);
  assert.equal(shellChromeCopy(undefined).personaLabel, '演示身份');
});

// A locale with no entry is still a leak, but an English one the Han sweep can see and
// report, rather than a Chinese one it is content to pass through.
test('an unlisted language falls back to English, not to the source', () => {
  assert.equal(shellChromeCopy('nl-NL').showAll, 'All features');
  assert.doesNotMatch(shellChromeCopy('nl-NL').navigationLabel, HAN_RUN);
});

test('every listed language covers every key the shell renders', () => {
  const reference = shellChromeCopy('zh-CN');

  for (const locale of ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'tr', 'zh']) {
    const chrome = shellChromeCopy(locale);
    assert.deepEqual(
      Object.keys(chrome).sort(),
      Object.keys(reference).sort(),
      `${locale} is missing a chrome key`,
    );
    assert.deepEqual(Object.keys(chrome.groups).sort(), Object.keys(reference.groups).sort());
    assert.match(
      chrome.countTemplate,
      /\{visible\}[\s\S]*\{total\}|\{total\}[\s\S]*\{visible\}/u,
      `${locale} must place both counts, in whichever order the language wants them`,
    );
    for (const value of [...Object.values(chrome.groups), chrome.navigationLabel, chrome.showAll]) {
      if (locale === 'zh' || locale === 'ja') continue;
      assert.doesNotMatch(value, HAN_RUN, `${locale} still carries source-language copy`);
    }
  }
});

// 图2's `全部功能（11）`: the scaffold gave a memorial portal for grieving families a
// business-module directory -- a search box over eleven "features", grouped by
// operations category. The compiled shell has never built that for a consumer product;
// only this path did, for every audience alike.
// The module directory -- search box, grouped sections, "N of M features" -- was
// emitted for every audience, so a memorial portal for grieving families opened with a
// business-module search over eleven "features". No audience gets it from the shell
// now; above the threshold both get the requirement, and a consumer product's answer
// to it is its own information architecture rather than a directory.
test('no audience is handed a business-module directory', async () => {
  for (const audience of ['toc', 'tob']) {
    const shell = await scaffoldShell('pt-BR', LARGE_NAVIGATION_THRESHOLD + 4, audience);
    assert.doesNotMatch(shell, /Buscar módulos/u, `${audience} must not be handed a module search`);
    assert.doesNotMatch(shell, /useState/u, 'and no state to drive one');
    assert.doesNotMatch(shell, /<nav\b/u);
    assert.match(shell, /const NAVIGATION = /u, 'the destinations still arrive as data');
  }
});
