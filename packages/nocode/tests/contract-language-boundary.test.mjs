import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import { templateFile, tsxRuntimeTypeScript} from './paths.mjs';

const translation = await import(await templateFile('client/src/business/contract-translation.ts'));
const root = fileURLToPath(new URL('../template-fragment/', import.meta.url));
const view = { id: 'finance', title: 'التقارير المالية', entities: ['Payment'], actions: [], regions: [], systemResource: 'report', reportId: 'summary' };
const contract = {
  id: 'lab', name: 'مختبر', locale: 'ar-SA', entities: [], roles: [], actions: [], stateMachines: [],
  views: [view], navigation: [{ view: view.id, label: view.title, group: 'المالية', roles: ['admin'] }],
  translations: { 'en-US': { views: { finance: 'Financial reports' } } },
};

test('navigation uses the declared view translation when no separate navigation copy exists', () => {
  const result = translation.translateContract(contract, 'en-US');
  assert.equal(result.navigation[0].label, 'Financial reports');
  assert.equal(result.views[0].title, 'Financial reports');
  assert.equal(contract.navigation[0].label, view.title, 'translation must not mutate the declaration');
  assert.equal(result.navigation[0].view, view.id);
  assert.equal(result.navigation[0].roles, contract.navigation[0].roles);
});

test('explicit navigation and group translations take precedence', () => {
  const source = structuredClone(contract);
  Object.assign(source.translations['en-US'], {
    navigation: { finance: 'Accounts' }, navigationGroups: { 'المالية': 'Finance' },
  });
  const result = translation.translateContract(source, 'en-US');
  assert.equal(result.navigation[0].label, 'Accounts');
  assert.equal(result.navigation[0].group, 'Finance');
});

test('unavailable translations preserve declared copy and the original locale', () => {
  assert.equal(translation.translateContract(contract, 'ar-SA'), contract);
  assert.equal(translation.translateContract(contract, 'fr-FR'), contract);
  assert.equal(translation.translateContract(contract, 'en-US').navigation[0].group, 'المالية');
});

// Real TSX execution; only React state, UI wrappers, actor and network/PDF boundaries
// are substituted. This exercises the raw view passed by generated pages all the way
// through ViewRenderer and PeriodReportView, including the PDF click handler.
const ts = tsxRuntimeTypeScript();
const needsRuntime = ts ? {} : { skip: 'Set NOCODE_TSX_RUNTIME to an installed app to verify TSX behavior.' };
const report = {
  id: 'summary', label: 'التقرير السنوي', currency: 'USD',
  columns: [{ key: 'income', label: 'الإيرادات' }, { key: 'profit', label: 'صافي الربح', formula: 'income - expenses' }],
  rows: [{ period: '2026-01', values: { income: 100, profit: 80 } }],
  totals: { income: 100, profit: 80 }, snapshots: [{ key: 'debt', label: 'ديون الموردين', value: 20 }],
};
const reportCopy = { label: 'Annual financial report', columns: { income: 'Revenue', profit: 'Net profit' }, snapshots: { debt: 'Supplier debt' } };

function renderReport(source, locale = 'en-US', inputView = view) {
  const localized = translation.translateContract(source, locale);
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const wrapper = props => props.children;
  const downloads = [];
  const modules = new Map();
  const externals = {
    react: {
      useState: value => [value, () => {}], useEffect() {}, useRef: () => ({ current: null }),
      Suspense: wrapper,
      // ViewRenderer declares its lazy map at module load. A report must never
      // render that unrelated component or load its WebGL dependency.
      lazy: () => () => assert.fail('A report route must not render the lazy map'),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: wrapper },
    '@/business': { useActor: () => ({ role: 'admin', loading: false, visibleViewIds: [] }), usePermissions: () => ({ canRead: true }), navigationRolesFor: () => ['admin'], viewReachableBy: () => true, ReadOnlySurfaceProvider: wrapper },
    '@/business/contract-translation': translation,
    '@/components/structures/contract-i18n': { CONTRACT: localized },
    './contract-i18n': { CONTRACT: localized },
    './copy': { pick: copy => copy.en },
    '@/components/structures/copy': { pick: copy => copy.en },
    '@/components/structures/field-render': { RelationLabels: wrapper },
    '@/lib/utils': { cn: (...values) => values.join(' ') },
    '@/lib/trpc': { trpc: { manusDomain: { report: { useQuery: () => ({ data: report }) } } } },
    './record-pdf': { downloadRecordPdf: async input => { downloads.push(input); } },
    './view-registry': { AUDIENCE: 'tob', CANONICAL_KIND: { finance: 'Dashboard' }, LANDING_VIEW_ID: '' },
    wouter: {},
  };
  function load(name) {
    if (Object.hasOwn(externals, name)) return externals[name];
    const file = name === 'renderer'
      ? 'view-renderer/ViewRenderer.tsx'
      : name === '@/components/structures/period-report-view'
        ? 'structures/period-report-view.tsx' : null;
    if (!file) return new Proxy({}, { get: (_target, key) => props => jsx(String(key), props) });
    if (modules.has(file)) return modules.get(file);
    const result = ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), {
      fileName: file, reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    assert.deepEqual(result.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error), []);
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${result.outputText}\n})`, { Intl, Date })(load, module, module.exports);
    modules.set(file, module.exports);
    return module.exports;
  }
  function expand(node) {
    if (Array.isArray(node)) return node.flatMap(expand);
    if (node == null || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [node];
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return [{ ...node, props: { ...node.props, children: expand(node.props.children) } }];
  }
  const tree = expand(load('renderer').ViewRenderer({ view: inputView }));
  function nodes(tree) { return tree.flatMap(node => typeof node === 'object' ? [node, ...nodes(node.props.children)] : []); }
  function content(tree) { return tree.map(node => typeof node === 'object' ? content(node.props.children) : String(node)).join(''); }
  return { all: nodes(tree), text: content(tree), content, downloads, localized };
}

test('raw generated page views reach the report with their translated heading', needsRuntime, () => {
  const rendered = renderReport(contract);
  const heading = rendered.all.find(node => node.type === 'h1');
  assert.equal(rendered.content(heading.props.children), 'Financial reports');
});

test('declared report translations reach table, balances and downloaded PDF without rewriting values', needsRuntime, async () => {
  const source = structuredClone(contract);
  source.translations['en-US'].reports = { summary: reportCopy };
  const before = structuredClone(report);
  const rendered = renderReport(source);
  assert.ok(rendered.text.includes('Revenue'));
  assert.ok(rendered.text.includes('Net profit'));
  assert.ok(rendered.text.includes('Supplier debt'));
  const download = rendered.all.find(node => node.type === 'Button');
  await download.props.onClick();
  assert.ok(rendered.downloads[0].title.startsWith('Annual financial report'));
  assert.ok(rendered.downloads[0].fields.some(([label]) => label === 'Net profit'));
  assert.deepEqual(report, before, 'server values, keys, formulas and cached labels must stay unchanged');
});

test('missing report translations retain original business labels in English mode', needsRuntime, () => {
  const rendered = renderReport(contract);
  assert.ok(rendered.text.includes('الإيرادات'));
  assert.ok(rendered.text.includes('ديون الموردين'));
});

test('switching back to the declared locale retains its heading and report labels', needsRuntime, () => {
  const rendered = renderReport(contract, 'ar-SA');
  assert.equal(rendered.content(rendered.all.find(node => node.type === 'h1').props.children), view.title);
  assert.ok(rendered.text.includes('الإيرادات'));
});
