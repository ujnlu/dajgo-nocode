import test from 'node:test';
import assert from 'node:assert/strict';
import { guardPage } from '../scripts/guard-pages.mjs';
import { pageGuardGaps, pageGuards } from '../scripts/capability-coverage.mjs';

const bespoke = `import { useState } from 'react';

export default function ClientListView() {
  const [query, setQuery] = useState('');
  return (
    <main className="p-6">
      <h1>Clients</h1>
      <input value={query} onChange={event => setQuery(event.target.value)} />
    </main>
  );
}
`;

// The whole point: what comes out satisfies the check that reported what went in. Asserted
// against `pageGuardGaps` itself rather than against the text of the output, because a
// repair measured by its own output is the shape that reports success on a file it did not
// guard.
test('a bespoke page comes out guarded, by the reporting check\'s own reading', () => {
  assert.deepEqual(pageGuardGaps([{ file: 'a.tsx', source: bespoke }]).map(gap => gap.unguarded),
    [['route access', 'entity read access']]);
  const repaired = guardPage(bespoke, { viewId: 'client-list' });
  assert.equal(repaired.status, 'guarded');
  assert.deepEqual(pageGuardGaps([{ file: 'a.tsx', source: repaired.source }]), []);
});

// The bespoke markup is moved, not rewritten. A repair that reindents JSX or wraps a
// return it picked out of several is a repair whose diff nobody can read, on a file whose
// author is the one person who can tell whether it still says what they wrote.
test('every line the author wrote survives verbatim', () => {
  const { source } = guardPage(bespoke, { viewId: 'client-list' });
  for (const line of bespoke.split('\n').slice(2).filter(text => text.trim() !== '')) {
    assert.ok(source.includes(line), `dropped or reformatted: ${line}`);
  }
  assert.ok(source.includes('function ClientListViewBody()'), 'the page itself is renamed, once');
  assert.equal((source.match(/export default/gu) ?? []).length, 1);
});

// Refusals, each of which leaves the file alone. The list is short on purpose — this
// guesses at nothing it cannot rename mechanically.
test('anything it cannot rename mechanically is refused, not guessed at', () => {
  const cases = {
    'an arrow function default export': 'export default () => <main />;\n',
    'a bare default export': 'function Page() { return <main />; }\nexport default Page;\n',
    'a component taking props': 'export default function Page({ id }) { return <main>{id}</main>; }\n',
    'a name it already uses': 'const PageBody = 1;\nexport default function Page() { return <main>{PageBody}</main>; }\n',
    'a self-reference': 'export default function Page() { return <Page />; }\n',
  };
  for (const [shape, source] of Object.entries(cases)) {
    const result = guardPage(source, { viewId: 'x' });
    assert.equal(result.status, 'refused', shape);
    assert.equal(result.source, undefined, `${shape}: a refusal must hand back no rewrite`);
    assert.ok(result.why.length > 0, `${shape}: and must say why`);
  }
});

// `guard-pages` runs over every page file, and most of them are the scaffold's own.
test('a generated pass-through and an already-guarded page are left alone', () => {
  const generated = "import { ViewRenderer } from '@/view-renderer/ViewRenderer';\n"
    + 'export default function View() { const view = viewById(\'a\'); if (!view) return null; '
    + 'return <ViewRenderer view={view} />; }\n';
  assert.equal(guardPage(generated, { viewId: 'a' }).status, 'skipped');
  const already = guardPage(bespoke, { viewId: 'client-list' }).source;
  assert.equal(guardPage(already, { viewId: 'client-list' }).status, 'skipped');
});

// The refusal is the product's own, in the product's own languages: an invented English
// string fails the `locale` gate on every product that is not English, and the browser
// pass's read-access probe finds a refusal by `data-route-denied`.
test('the denial it writes is the one the renderer already writes', () => {
  const { source } = guardPage(bespoke, { viewId: 'client-list' });
  assert.match(source, /data-route-denied="true"/u);
  assert.match(source, /role="alert"/u);
  for (const language of ['zh', 'en', 'ko', 'tr']) {
    assert.match(source, new RegExp(`\\b${language}:`, 'u'), `no ${language} copy`);
  }
});

// The names the analysis reads literally cannot be aliased into place, so a page already
// importing them must not have them imported twice either.
test('names the page already has are not imported a second time', () => {
  const holder = "import { ReadGate, useActor } from '@/business';\n"
    + 'export default function Page() { const { role } = useActor(); '
    + 'return <ReadGate entity="X"><main>{role}</main></ReadGate>; }\n';
  // Read-gated already, route not: exactly the `plate-search.tsx` half-guarded shape.
  // The two fields this is about, rather than the whole record — `pageGuards` answers more
  // questions than these and gains more over time.
  const { refusesRoute, refusesRead } = pageGuards(holder);
  assert.deepEqual({ refusesRoute, refusesRead }, { refusesRoute: false, refusesRead: true });
  const { source } = guardPage(holder, { viewId: 'plate-search' });
  assert.equal((source.match(/from '@\/business'/gu) ?? []).length, 1,
    'the second import of the same names is the one tsc will not forgive');
  assert.deepEqual(pageGuardGaps([{ file: 'plate-search.tsx', source }]), []);
});

// 一个名字出现在页面的**正文**里，不是这一页绑定了它。
//
// `binds` 原来问的是 `\bname\b` 在页面里出现过没有，而出现这些名字最常见的地方正是页面自己的
// 散文：`<p>… or pick a listing and see what looks like it</p>`。那个 `pick` 让导入注入认定
// 这一页已经有 `pick`，于是不写那行 import —— 而它接着生成的守卫正要调用 `pick({...})`。
// 产出的页面 `TS2304: Cannot find name 'pick'`，typecheck 红，而工具报告的是「已守卫」。
//
// 「一页把这些名字绑给了别的东西时不能靠加 import 修好」的意图仍然成立：那是绑定，不是提及。
test('a name in the page prose is not a binding, so the import is still written', () => {
  const page = 'export default function Page() {\n'
    + '  return <main><p>Search by words, or pick a listing to see what looks like it.</p></main>;\n'
    + '}\n';
  const { source } = guardPage(page, { viewId: 'marketplace' });
  assert.match(source, /import \{[^}]*\bpick\b[^}]*\} from '@\/components\/structures\/copy'/u,
    '守卫用了 pick，那一行 import 必须跟着写出来');
  assert.deepEqual(pageGuardGaps([{ file: 'marketplace.tsx', source }]), []);
});

test('a real binding of one of those names is still refused rather than double-imported', () => {
  const page = "const pick = (a) => a;\nexport default function Page() { return <main>{pick(1)}</main>; }\n";
  const { source } = guardPage(page, { viewId: 'x' });
  assert.equal((source.match(/from '@\/components\/structures\/copy'/gu) ?? []).length, 0,
    '页面自己声明了 pick —— 再导入一个同名的是 tsc 不会放过的重复声明');
});
