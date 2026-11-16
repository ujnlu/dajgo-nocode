import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { compileContractApp } from '../packages/shared/scripts/compile-contract-app.mjs';
import {
  appChromeSource,
  attachPageFamilyPresentationRuntime,
  extractAppChrome,
} from '../packages/shared/scripts/create-vite-app.mjs';

// A page family owns what is inside <main>, so the brand, the navigation and the
// persona switcher — the first thing anyone sees, and the half of the recorded
// comparison that read worst — were the one region no batch could touch.

const PACK = JSON.parse(readFileSync(
  new URL('../packages/shared/IndustryPacks/toc/toc-restaurant/app-definition.json', import.meta.url),
  'utf8',
));

const shellFor = (audience, components) => compileContractApp({
  template: 'web-persistent',
  audience,
  projectTitle: PACK.app.name,
  components,
  appDefinition: { audience, app: PACK.app },
})['client/src/pages/Home.tsx'];

test('the public shell hands its header over, in both variants', () => {
  for (const components of [['CatalogView', 'EntityForm', 'EntityList', 'PageSection'], ['PageSection']]) {
    const extracted = extractAppChrome(shellFor('toc', components));

    assert.ok(extracted.header, `${components.length} components: no header extracted`);
    assert.match(extracted.source, /<AppChromeHeader /u);
    assert.doesNotMatch(extracted.source, /<header/u, 'the shell may not keep a header the batch cannot write');
  }
});

// It takes the shell's own values as props, so the markup moves unchanged rather than
// being rebuilt — and nothing the header did is lost by moving it.
test('the moved header keeps every marker browser QA reads', () => {
  const chrome = appChromeSource(extractAppChrome(shellFor('toc', ['EntityForm', 'PageSection'])).header);

  assert.match(chrome, /data-role-switcher/u);
  assert.match(chrome, /data-role-option|data-role-cycle/u);
  assert.match(chrome, /data-view-target/u);
  assert.match(chrome, /data-navigation-toggle="brand"/u);
  assert.match(chrome, /export function Header\(/u);
});

// The generated default is the first thing the theme gate sees; if it could not pass,
// every batch would fail on a file the compiler wrote.
test('the generated default paints inside the compiled theme', () => {
  const chrome = appChromeSource(extractAppChrome(shellFor('toc', ['EntityForm', 'PageSection'])).header);

  assert.doesNotMatch(chrome, /#[0-9a-fA-F]{3,8}\b/u, 'no literal colour');
  assert.doesNotMatch(chrome, /\b(?:bg|border|ring|divide)-(?:white|black)(?![\w/-])/u, 'no bare palette surface');
});

// The operational shell's header reads different values, so it keeps its own.
test('a shell whose header takes other values is left alone', () => {
  const extracted = extractAppChrome(shellFor('tob', ['EntityList', 'EntityForm']));

  assert.equal(extracted.header, null);
  assert.match(extracted.source, /<header/u);
});

test('handing the header over does not disturb the family chrome', () => {
  const extracted = extractAppChrome(shellFor('toc', ['EntityForm', 'PageSection']));
  const wired = attachPageFamilyPresentationRuntime(extracted.source);

  assert.match(wired, /<ActiveFamilyChrome family=\{activePageFamily\} \/>/u);
  assert.match(wired, /<AppChromeHeader /u);
});
