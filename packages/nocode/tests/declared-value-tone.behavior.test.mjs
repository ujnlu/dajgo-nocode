// The colour of a value, read from the declaration that states it.
//
// This suite runs `status-tone.tsx` rather than reading it, because the defect it covers
// is not visible in the source: every assertion below passes a value the lexicon does not
// recognise, and the question is what happens *after* it does not recognise it.
//
// The measured defect: 「已超支」 rendered at hue 160° — green — on a budget console whose
// PRD asked for over-budget rows to be marked. It was not judged good news; it was the
// N-th value in a declared option list and `categoricalStyle` hands out `--chart-N` by
// index. That is worse than no colour: a reader who scans a column for red and finds the
// over-budget row in green has been told the opposite of the truth, and the tone carries
// no signal to correct it.
//
// `status-tone.tsx:14-20` is right to refuse to guess from the words — it measured its own
// lexicon at 2 right out of 9 and wrote the score in the file. What it did after refusing
// was fall through to something worse than a guess. The declaration is what these tests
// hold it to: the packs state `category` on 3,620 of their options, over a closed domain
// of four values (`open` / `active` / `done` / `cancelled`), and nothing read it.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import { tsxRuntimeTypeScript } from './paths.mjs';

const structures = fileURLToPath(new URL('../template-fragment/structures/', import.meta.url));

// Same runtime discovery as the other behaviour suites: the fragment is TSX, so it needs a
// transpiler, and the repo does not vendor one.
const ts = tsxRuntimeTypeScript();
const needsRuntime = ts
  ? {}
  : { skip: 'TSX behaviour not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required).' };

const jsx = (type, props) => ({ type, props: props ?? {} });

// `status-tone.tsx` imports `@/business` for the option copy and `./design-system` for the
// chip class. Neither is what is under test, so both are substituted; everything under
// `./` that is not substituted is loaded from source.
function load(name, { modules = new Map(), optionLabels = {} } = {}) {
  const externals = {
    react: { useMemo: work => work() },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/business': {
      optionLabel: (_entity, _field, value) => optionLabels[value] ?? value,
      stateLabel: value => optionLabels[value] ?? value,
    },
    '@/lib/utils': { cn: (...classes) => classes.filter(Boolean).join(' ') },
  };
  const context = vm.createContext({ console, Intl, Date });
  function require_(request) {
    if (Object.hasOwn(externals, request)) return externals[request];
    if (request.endsWith('.css')) return {};
    assert.ok(request.startsWith('./'), `Unsubstituted external: ${request}`);
    const stem = path.join(structures, request);
    const filename = ['.tsx', '.ts'].map(ext => stem + ext).find(existsSync);
    assert.ok(filename, `Missing source ${request}`);
    if (modules.has(filename)) return modules.get(filename);
    const result = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      },
    });
    assert.deepEqual(
      result.diagnostics.filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error),
      [], filename,
    );
    const module = { exports: {} };
    modules.set(filename, module.exports);
    vm.runInContext(`(function(require,module,exports){${result.outputText}\n})`, context, { filename })(
      require_, module, module.exports,
    );
    modules.set(filename, module.exports);
    return module.exports;
  }
  return require_(name);
}

const tone = () => load('./status-tone');

// A budget console as a pack declares one. The option list is the shape 3,620 options in
// the corpus use: a value, the words for it, and the *category* — the pack's own statement
// of where the value sits between "still open" and "went wrong".
//
// 「已超支」 is declared `cancelled`, which is the domain's only negative category, and it
// is the fourth value in the list. Both facts matter: the fourth chart colour is the green
// the defect reported, so a renderer reading the declaration and a renderer reading the
// index give visibly different answers here.
const BUDGET_STATES = ['未开始', '执行中', '已结项', '已超支'];
const BUDGET_OPTIONS = [
  { value: '未开始', label: '未开始', category: 'open' },
  { value: '执行中', label: '执行中', category: 'active' },
  { value: '已结项', label: '已结项', category: 'done' },
  { value: '已超支', label: '已超支', category: 'cancelled' },
];

// Which `--business-status-*` family a style object came out of, or null when the colour
// came from the categorical chart palette instead. Reads the produced style rather than
// re-deriving it, so it cannot agree with the implementation by construction.
function toneOf(style) {
  const matched = /--business-status-([a-z]+)-background/u.exec(String(style?.backgroundColor ?? ''));
  return matched ? matched[1] : null;
}
const isCategorical = style => String(style?.backgroundColor ?? '').includes('--chart-');

test('a value declared cancelled is never coloured as good news', needsRuntime, () => {
  const { statusAppearance } = tone();
  const style = statusAppearance(BUDGET_STATES, '已超支', undefined, BUDGET_OPTIONS);
  // The reported defect, stated as the thing that must not happen: 「已超支」 took
  // `--chart-4`, and `--chart-4` is the green. An index is not a fact about the business.
  assert.ok(!isCategorical(style),
    'a value whose declaration states a negative category must not fall through to the '
    + `index palette; got ${JSON.stringify(style)}`);
  assert.equal(toneOf(style), 'danger',
    'the pack declared this value `cancelled`; the only reading of that is bad news');
});

test('the declared categories carry their own polarity, not the lexicon\'s', needsRuntime, () => {
  const { statusAppearance } = tone();
  // `done` is the good outcome, `cancelled` the bad one, and neither word appears in any
  // of these values — the lexicon matches none of the four, which is the point. Every
  // answer below comes from the declaration.
  assert.equal(toneOf(statusAppearance(BUDGET_STATES, '已结项', undefined, BUDGET_OPTIONS)), 'success');
  assert.equal(toneOf(statusAppearance(BUDGET_STATES, '已超支', undefined, BUDGET_OPTIONS)), 'danger');
  // `open` and `active` are lifecycle positions, not outcomes. They must stay
  // distinguishable from each other — that is what the categorical palette is for — and
  // neither may claim success or danger.
  for (const state of ['未开始', '执行中']) {
    const style = statusAppearance(BUDGET_STATES, state, undefined, BUDGET_OPTIONS);
    assert.ok(!['success', 'danger'].includes(toneOf(style) ?? ''),
      `${state} is declared a lifecycle position, not an outcome, so it may not be `
      + 'coloured as either');
  }
});

test('a declaration with no polarity to read stays neutral rather than taking a chart hue', needsRuntime, () => {
  const { statusAppearance } = tone();
  // The same four values with the categories stripped: a `derive`-authored product, which
  // is four of the five evaluated contracts. There is now nothing to read, and the rule is
  // the one the defect argues for — no colour beats the wrong colour. 「已超支」 must not
  // come out green here either.
  const bare = BUDGET_OPTIONS.map(({ value, label }) => ({ value, label }));
  const style = statusAppearance(BUDGET_STATES, '已超支', undefined, bare);
  assert.ok(!['success'].includes(toneOf(style) ?? ''),
    'with no declared polarity the renderer knows nothing, and must not say this value is good');
  assert.ok(isCategorical(style) || toneOf(style) === 'neutral',
    'a value with no declared polarity is told apart, not judged');
});

// The other half of the defect: the *column*. A view that names which column drives its
// colour is naming a column that must be coloured, and 66 packs name one.
test('a view that declares its colour column gets that column coloured', needsRuntime, () => {
  const { chipColumnStates } = tone();
  assert.equal(typeof chipColumnStates, 'function',
    'the declaration that names the colour column needs a consumer; `colorField` has none');
  const lifecycle = { field: 'status', states: ['a', 'b'] };
  // A column whose name says nothing. `健康度` is a closed option set driving the colour of
  // a whole surface, and no lexicon of state words reaches it — which is why the view
  // states it instead.
  const health = { name: 'health', label: '健康度', options: ['良好', '预警', '危险'] };
  assert.deepEqual(
    chipColumnStates({ colorField: 'health' }, lifecycle, health), health.options,
    'the view named this column; naming it is the whole declaration',
  );
  // And the declaration is exclusive about nothing it does not name: the entity's own
  // lifecycle keeps its chip.
  assert.deepEqual(
    chipColumnStates({ colorField: 'health' }, lifecycle, { name: 'status', options: ['a', 'b'] }),
    lifecycle.states,
  );
});

test('no colour column declared leaves the existing behaviour exactly as it was', needsRuntime, () => {
  const { chipColumnStates } = tone();
  const lifecycle = { field: 'status', states: ['a', 'b'] };
  // Point 4: a product that declares nothing must render what it rendered before. The
  // lifecycle column is a chip, a column the contract calls a state is a chip, and a plain
  // closed set — a category, a cuisine — is not.
  assert.deepEqual(chipColumnStates({}, lifecycle, { name: 'status', options: ['a', 'b'] }), lifecycle.states);
  assert.deepEqual(
    chipColumnStates({}, null, { name: 'orderStatus', label: '订单状态', options: ['x', 'y'] }),
    ['x', 'y'],
    'a column the contract itself calls a state keeps the chip it already had',
  );
  assert.equal(
    chipColumnStates({}, null, { name: 'cuisine', label: '菜品分类', options: ['川菜', '粤菜'] }),
    null,
    'colouring every closed option set is the confetti this deliberately does not do',
  );
});
