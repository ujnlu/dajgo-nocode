import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { tsxRuntimeTypeScript } from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const needsRuntime = ts ? {} : { skip: 'Set NOCODE_TSX_RUNTIME to an installed app to execute TSX relation behavior.' };
const source = name => readFileSync(new URL(`../template-fragment/structures/${name}`, import.meta.url), 'utf8');
const summary = source('dashboard-summary.tsx');
const jsx = (type, props) => ({ type, props: props ?? {} });
const text = node => Array.isArray(node) ? node.map(text).join('')
  : node == null || typeof node === 'boolean' ? ''
    : typeof node === 'object' ? text(node.props.children) : String(node);

// Execute the real RecentUpdates, RelationLabels and FieldValue. Substitute only
// hook/context and host boundaries; no copied label lookup or database reads.
function render({ target = 'Customer', values = ['row-new', 'Existing customer'], rows,
  answered = true, actorSubject = null, denied = false, failed = false } = {}) {
  rows ??= [{ id: 'row-new', name: 'New customer' }, { id: 'row-old', name: 'Existing customer' }];
  const relation = { name: 'subject', label: 'Subject', type: 'relation', relationEntity: target };
  const fields = [{ name: 'code', label: 'Code', type: 'text' }, relation];
  const targetFields = [{ name: 'name', label: 'Name', type: 'text' }];
  const contract = { locale: 'tr-TR', views: [], entities: [
    { name: 'Entry', primaryField: 'code', fields }, { name: target, primaryField: 'name', fields: targetFields },
  ], stateMachines: [] };
  const all = values.map((value, i) => ({ id: `entry-${i}`, code: `ENTRY-${i}`, subject: value, state: 'draft', updatedAt: i + 1 }));
  const targetsAsked = [];
  const actor = { subject: actorSubject, role: 'reader', loading: false, visibleViewIds: [] };
  const formatFieldValue = value => value == null || value === '' ? '—' : String(value);
  const externals = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: props => props.children },
    react: {
      createContext(value) { const context = { value }; context.Provider = { context }; return context; },
      useContext: context => context.value, useMemo: fn => fn(),
    },
    '@/business': {
      useActor: () => actor,
      entityFields: entity => entity === 'Entry' ? fields : targetFields,
      fieldContract: (entity, name) => (entity === 'Entry' ? fields : targetFields).find(field => field.name === name),
      useRelationLabelSources(targets) {
        targetsAsked.push(...targets);
        return { rows: { [target]: rows }, answered: answered === null ? {} : { [target]: answered } };
      },
    },
    // `field-render.tsx` 也从这个桶里取 `plainNumberField`(判「这一列是不是纯数字」)。
    // 关系列不是数字列 —— 桩成「不是」,而不是让它缺席后抛。
    '@/components/structures': { formatFieldValue, plainNumberField: () => false },
    './contract-i18n': { CONTRACT: contract },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    './design-system': { FOCUS_RING: '', UTILITY_FAMILY: '' },
    './copy': { pick: copy => copy.tr ?? copy.en },
    './field-alert': { fieldAlert: () => false },
    './record-image': {
      RecordThumb: () => assert.fail('Relations are not images'),
      // 关系不是图片,所以这条判据下没有任何一列该被判成图片列。桩成「永远不是」而不是
      // 空实现:后者让 `imageFieldOf(...)` 抛,把一条关于关系名的断言染成图片的问题。
      imageFieldOf: () => null, RecordVideo: () => null, NoPhoto: () => null,
    },
    // `field-render.tsx` 2026-09-06 起画外链胶囊,导入了品牌图标。图标是叶子,画什么与这条
    // 判据无关 —— 桩成名字即可。缺了它,整条断言死在 `Unexpected dependency: lucide-react`,
    // 而这些行为断言默认跳过,套件天天报绿。
    'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
  };
  const modules = new Map();
  function load(name) {
    if (Object.hasOwn(externals, name)) return externals[name];
    // `field-render.tsx` 的本地依赖,逐条列全 —— 这张表落后一个,整条断言就死在
    // `Unexpected dependency`。宁可多列几个纯函数模块,也不要一个静默的兜底。
    const files = { './field-render': 'field-render.tsx', './record-naming': 'record-naming.ts',
      './option-copy': 'option-copy.ts', './numeric-anomaly': 'numeric-anomaly.ts',
      './safe-href': 'safe-href.ts', './video-embed': 'video-embed.ts',
      './contact-locator': 'contact-locator.ts', './geometry-summary': 'geometry-summary.ts',
      './summary-capacity': 'summary-capacity.ts',
      // 2026-09-07 a347f699 起 `field-render.tsx` 画文档预览,多了这一条纯函数依赖;表落后一个,
      // 七条断言一起死在 `Unexpected dependency: ./document-preview`。
      './document-preview': 'document-preview.ts' };
    assert.ok(files[name], `Unexpected dependency: ${name}`);
    if (!modules.has(name)) modules.set(name, evaluate(source(files[name])));
    return modules.get(name);
  }
  function evaluate(code, bindings = {}) {
    const exports = {};
    const result = ts.transpileModule(code, { reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    vm.runInNewContext(result.outputText, { exports, require: load, ...bindings });
    return exports;
  }
  const fieldRender = load('./field-render');
  const updates = evaluate(summary.slice(summary.indexOf('export function RecentUpdates(')), {
    ...fieldRender, usePanelRecords: () => ({ records: all, fields, isPending: false, denied, failed, retry() {} }),
    useActor: () => actor, CONTRACT: contract, recordExitView: () => null,
    lifecycleOf: () => ({ field: 'state' }), optionLabel: () => 'Taslak',
    formatFieldValue, cn: externals['@/lib/utils'].cn, COPY: { updates: 'Son güncellemeler', updatesHint: 'hint' },
    SURFACE: '', SURFACE_PAD: '', TITLE_CARD: '', BODY_MUTED: '',
    relativeTime: value => `time-${value}`, LoadFailure: () => 'load failure',
  });
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (node == null || typeof node !== 'object') return node;
    if (node.type?.context) {
      const { context } = node.type;
      const old = context.value;
      context.value = node.props.value;
      const children = expand(node.props.children);
      context.value = old;
      return children;
    }
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  }
  const tree = expand(jsx(fieldRender.RelationLabels, { entities: ['Entry'],
    children: jsx(updates.RecentUpdates, { entity: 'Entry', viewId: 'dashboard' }) }));
  const contexts = [];
  function walk(node) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      if (node.props['data-record-context']) contexts.push(text(node));
      walk(node.props.children);
    }
  }
  walk(tree);
  return { text: text(tree), contexts, targetsAsked, all };
}

test('recent updates resolves a new row id beside an existing label without changing sort or state copy', needsRuntime, () => {
  const result = render();
  assert.deepEqual(result.contexts, ['· Existing customer · Taslak', '· New customer · Taslak']);
  assert.ok(result.text.indexOf('ENTRY-1') < result.text.indexOf('ENTRY-0'));
  assert.ok(result.text.includes('time-2'));
  assert.deepEqual(result.targetsAsked, ['Customer']);
  assert.equal(result.all[0].subject, 'row-new');
});

test('another relation target resolves both ids with duplicate display names', needsRuntime, () => {
  const result = render({ target: 'Workshop', values: ['workshop-a', 'workshop-b'], rows: [
    { id: 'workshop-a', name: 'Shared workshop' }, { id: 'workshop-b', name: 'Shared workshop' },
  ] });
  assert.deepEqual(result.contexts, ['· Shared workshop · Taslak', '· Shared workshop · Taslak']);
  assert.deepEqual(result.targetsAsked, ['Workshop']);
});

test('requested names that have not arrived do not flash stored references', needsRuntime, () => {
  const result = render({ rows: [], answered: false });
  assert.ok(!result.text.includes('row-new'));
  assert.ok(!result.text.includes('Existing customer'));
  assert.ok(result.text.includes('Taslak'));
});

test('settled empty label sources retain unresolved references (the shared denied/failed/missing-row boundary)', needsRuntime, () => {
  // The business hook deliberately exposes these cases identically to FieldValue:
  // no readable label rows and answered=true. This tests the consumer, not server auth.
  assert.ok(render({ values: ['unresolved-reference'], rows: [] }).text.includes('unresolved-reference'));
});

test('an unrequested target does not leave its reference permanently blank', needsRuntime, () => {
  assert.ok(render({ values: ['unrequested-reference'], rows: [], answered: null }).text.includes('unrequested-reference'));
});

test('RecentUpdates imports its field renderer from the existing shared resolver module', () => {
  assert.match(summary, /import\s*\{[^}]*\bFieldValue\b[^}]*\}\s*from '\.\/field-render'/u);
});

test('the current actor subject resolves without readable target rows', needsRuntime, () => {
  assert.ok(render({ values: ['self-row'], rows: [], actorSubject: {
    entity: 'Customer', id: 'self-row', label: 'Signed-in customer',
  } }).text.includes('Signed-in customer'));
});

test('empty relations do not create separators; denied or failed panels keep their existing branches', needsRuntime, () => {
  assert.deepEqual(render({ values: [''] }).contexts, ['· Taslak']);
  assert.equal(render({ denied: true }).text, '');
  assert.ok(render({ failed: true }).text.includes('load failure'));
});
