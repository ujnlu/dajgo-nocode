import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { authoredLocaleGate, foreignChromeIn } from '../packages/forge/scripts/authored-locale.mjs';

// A delivered zh-CN restaurant opened its edit dialog with `EDIT RECORD` set in Latin caps
// above 编辑食材. Nothing in the flow reads that string: `localizationGap` translates the
// *contract* — entity and field labels, View titles, navigation, states, roles — and runs
// only when the pack's own language differs from the product's, so a zh-CN product from a
// zh-CN request skips it. Chrome the pages invent afterwards has no reader at all, and the
// cost is not one English phrase: one dialog got the Latin eyebrow and the others did not.

async function app(pages, { locale = 'zh-CN' } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-locale-chrome-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { locale, entities: [], views: [] } }),
  );
  for (const [file, source] of Object.entries(pages)) {
    await writeFile(path.join(root, 'client/src/pages/views', file), source);
  }
  return root;
}

test('a Latin eyebrow over a Chinese heading is reported with its line', async () => {
  const result = await authoredLocaleGate(await app({
    'food-inventory.tsx': [
      "import { ViewRoot } from '@/business';",
      'export default function View() {',
      '  return (<ViewRoot>',
      '    <p>EDIT RECORD</p>',
      '    <h2>编辑食材</h2>',
      '  </ViewRoot>);',
      '}',
    ].join('\n'),
  }));

  assert.equal(result.status, 'fail');
  assert.equal(result.problems.length, 1);
  assert.equal(result.problems[0].text, 'EDIT RECORD');
  assert.equal(result.problems[0].line, 4);
  assert.match(result.problems[0].file, /food-inventory\.tsx$/u);
  assert.match(result.detail, /zh-CN/u);
});

test('a placeholder is chrome too, and so is an alt', async () => {
  const result = await authoredLocaleGate(await app({
    'menu-gallery.tsx': '<input placeholder="Search dishes" /><img alt="Dish photo" />',
  }));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems.map(problem => problem.text), ['Search dishes', 'Dish photo']);
});

// The words a Chinese product writes in Latin letters on purpose. Reporting these would
// make the gate noise, and noise is how a gate stops being read.
test('units, formats and acronyms a native reader reads as native are not reported', () => {
  // Explicit home scripts: this is what a zh-CN product's own `homeScriptsFor('zh-CN')`
  // resolves to, and the strings below need that context to mean what the test says --
  // without it, 导出/库存/客户/配置/编号 are themselves off-home (Latin is the implied
  // default) and would be reported for the same reason `EDIT RECORD` is elsewhere.
  for (const clean of ['PDF 导出', '库存 12 kg', 'VIP 客户', 'API 配置', '编号 ID', 'Wi-Fi']) {
    assert.deepEqual(foreignChromeIn(`<span>${clean}</span>`, ['han']), [], clean);
  }
});

// The regex reads TSX, where `>` is also a comparison and a generic. Reporting a variable
// name as UI copy is how a source-reading gate starts failing pages that are correct.
test('code between angle brackets is not chrome', () => {
  const source = [
    'const rows: Array<string> = useMemo(() => buildRows(records), [records]);',
    'return items.length > 0 ? <Table rows={rows} /> : <Empty />;',
    'return <div>{summaryLabel}</div>;',
  ].join('\n');

  assert.deepEqual(foreignChromeIn(source), []);
});

test('the scaffold banner is a comment and an import is not chrome', () => {
  const source = [
    '// Replace everything below. Compose from the primitives under @/components/ui.',
    "import { ViewRoot } from '@/business';",
    '/* archetype EntityList — the industry pack reading of this surface */',
    '<ViewRoot>库存</ViewRoot>',
  ].join('\n');

  // ['han']: a zh-CN product, so 库存 (live JSX text) is home and unreported on its own
  // merits -- the actual claim this test makes is that the Latin words sitting in the `//`
  // and `/* */` lines above it, which *would* be reported as foreign chrome if they were
  // live code in this product, are not, because a comment is not chrome.
  assert.deepEqual(foreignChromeIn(source, ['han']), []);
});

test('a product whose own language is Latin is not held to this', async () => {
  const result = await authoredLocaleGate(await app(
    { 'view.tsx': '<p>EDIT RECORD</p>' },
    { locale: 'pt-BR' },
  ));

  assert.equal(result.status, 'skip');
  assert.match(result.detail, /Latin script/u);
});

test('the gate runs in forge verify', async () => {
  const { readFile } = await import('node:fs/promises');
  const stages = await readFile(new URL('../packages/forge/scripts/stages.mjs', import.meta.url), 'utf8');

  assert.match(stages, /authored-locale\.mjs'\)\)\.authoredLocaleGate\(root\)/u);
});
