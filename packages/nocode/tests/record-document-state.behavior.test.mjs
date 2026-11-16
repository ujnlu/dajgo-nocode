import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { tsxRuntimeTypeScript } from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const runtime = ts ? {} : { skip: 'Set NOCODE_TSX_RUNTIME to execute document state behavior.' };
const source = readFileSync(new URL('../template-fragment/structures/record-document-actions.tsx', import.meta.url), 'utf8');
const labels = ['Download PDF', 'Print and select printer'];
const documentData = title => ({ title, filename: title, fields: [['Visible field', title]], pageMm: [210, 297] });

// Execute the complete component and printDocument. Only hook scheduling, query
// responses, PDF encoding/download and browser-host effects are substituted.
function harness() {
  const slots = [], dependencies = [];
  let cursor, effectCursor, effects, changed;
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const h = {
    // `familyOption` 是这个勾选框的开关：`record-document-actions.tsx` 现在只在声明了它的
    // 版式上画「包含家庭成员」。这条判据测的就是切换记录时该勾选被清掉，所以夹具必须声明它 ——
    // 不声明的话找不到控件，报的是 `reading 'props'`，看起来像组件坏了。
    documents: ['Parcel', 'Shipment'].map(entity => ({ id: `${entity}-slip`, entity, label: `${entity} slip`, kind: 'receipt', familyOption: true })),
    downloads: [], archives: [], windows: [], calls: [],
    query: { data: undefined, isFetching: false, isError: false },
  };
  const externals = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], value => {
          const next = typeof value === 'function' ? value(slots[index]) : value;
          if (!Object.is(next, slots[index])) { slots[index] = next; changed = true; }
        }];
      },
      useEffect(effect, deps) {
        const index = effectCursor++;
        if (!dependencies[index] || deps.some((value, i) => !Object.is(value, dependencies[index][i]))) effects.push(effect);
        dependencies[index] = deps;
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/business': { useActor: () => ({ documents: h.documents }) },
    '@/lib/trpc': { trpc: { manusDomain: { document: { useQuery(input, options) {
      h.calls.push({ input, options }); return h.query;
    } } } } },
    './contract-i18n': { CONTRACT: { id: 'document-state-regression', locale: 'en' } },
    './copy': { pick: copy => copy.en },
    './record-pdf': { downloadRecordPdf: async input => { h.downloads.push(input); } },
    './record-pdfa': { archivalPdf: async input => {
      h.archives.push(input); if (h.waitForPrint) await h.waitForPrint;
      return new Uint8Array([1, 2, 3]);
    } },
  };
  for (const [name, members] of Object.entries({ button: ['Button'], input: ['Input'], label: ['Label'],
    dialog: ['Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription'] })) {
    externals[`@/components/ui/${name}`] = Object.fromEntries(members.map(member => [member, member]));
  }
  const exports = {};
  const compiled = ts.transpileModule(source, { reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } });
  assert.equal(compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error).length, 0);
  vm.runInNewContext(compiled.outputText, {
    exports, require: name => { assert.ok(Object.hasOwn(externals, name), `Unexpected dependency: ${name}`); return externals[name]; },
    localStorage: { getItem: () => null }, Blob, Uint8Array,
    URL: { createObjectURL: () => 'blob:document-test', revokeObjectURL() {} },
    window: { open() {
      const child = { location: {}, addEventListener() {}, close() {}, focus() {}, print() {} };
      h.windows.push(child); return child;
    }, setTimeout() {} },
  });
  h.render = (id = 'record-a', entity = 'Parcel') => {
    // Flush effect-triggered state updates before interacting, as a normal mounted
    // surface does. Closed dialog children are not user-visible controls.
    for (let count = 0; count < 10; count++) {
      cursor = 0; effectCursor = 0; effects = []; changed = false;
      const tree = exports.RecordDocumentActions({ entity, id, triggerLabel: 'Record PDF', fallback: jsx('button', { id: 'generic' }) });
      effects.forEach(effect => effect());
      if (!changed) return tree;
    }
    assert.fail('Document effects did not settle');
  };
  h.open = (id, entity) => {
    const tree = h.render(id, entity);
    const trigger = nodes(tree).find(node => node.type === 'Button' && !node.props.disabled);
    assert.ok(trigger); trigger.props.onClick(); return h.render(id, entity);
  };
  return h;
}

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...(tree.type === 'Dialog' && !tree.props.open ? [] : nodes(tree.props.children))];
}
function control(tree, label) {
  const found = nodes(tree).find(node => node.type === 'Button' && node.props.children === label);
  assert.ok(found, `Visible control missing: ${label}`); return found;
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('document loading and failed empty responses never expose generic export or start either export handler', runtime, async () => {
  for (const query of [{ data: undefined, isFetching: true, isError: false },
    { data: undefined, isFetching: false, isError: true }]) {
    const h = harness(); h.query = query; const tree = h.open();
    assert.ok(!nodes(tree).some(node => node.props.id === 'generic'));
    for (const label of labels) { const button = control(tree, label); assert.equal(button.props.disabled, true); button.props.onClick(); }
    await settle(); assert.equal(h.downloads.length, 0); assert.equal(h.archives.length, 0); assert.equal(h.windows.length, 0);
  }
});

test('failed refetch with retained data disables download and print and guards both handlers', runtime, async () => {
  const h = harness(); h.query = { data: documentData('Previous copy'), isFetching: false, isError: false }; h.open();
  h.query = { ...h.query, isError: true }; const tree = h.render();
  for (const label of labels) { const button = control(tree, label); assert.equal(button.props.disabled, true); button.props.onClick(); }
  await settle(); assert.equal(h.downloads.length, 0); assert.equal(h.archives.length, 0); assert.equal(h.windows.length, 0);
});

test('recovery after a refused refresh enables both exports using the fresh document', runtime, async () => {
  const h = harness(); h.query = { data: documentData('Previous copy'), isFetching: false, isError: true }; h.open();
  h.query = { data: documentData('Fresh copy'), isFetching: false, isError: false }; const tree = h.render();
  for (const label of labels) { const button = control(tree, label); assert.equal(button.props.disabled, false); button.props.onClick(); }
  await settle(); assert.equal(h.downloads[0].title, 'Fresh copy'); assert.equal(h.archives[0].title, 'Fresh copy');
  assert.equal(h.windows.length, 1); assert.equal(h.windows[0].location.href, 'blob:document-test');
});

for (const change of ['record', 'entity']) {
  test(`changing ${change} clears previous note and family selection before reopening`, runtime, async () => {
    const h = harness(); h.query = { data: documentData('Document A'), isFetching: false, isError: false };
    let tree = h.open();
    nodes(tree).find(node => node.props.id === 'document-footer').props.onChange({ target: { value: 'Record A private note' } });
    nodes(tree).find(node => node.props.type === 'checkbox').props.onChange({ target: { checked: true } });
    nodes(h.render()).find(node => node.type === 'Dialog').props.onOpenChange(false);
    const id = change === 'record' ? 'record-b' : 'record-a', entity = change === 'entity' ? 'Shipment' : 'Parcel';
    h.query = { data: documentData('Document B'), isFetching: false, isError: false };
    tree = h.render(id, entity); assert.equal(nodes(tree).find(node => node.type === 'Dialog').props.open, false);
    tree = h.open(id, entity);
    assert.equal(h.calls.at(-1).input.id, id); assert.equal(h.calls.at(-1).input.entity, entity);
    assert.equal(h.calls.at(-1).input.includeFamily, false); assert.equal(h.calls.at(-1).input.layoutId, `${entity}-slip`);
    assert.equal(nodes(tree).find(node => node.props.id === 'document-footer').props.value, '');
    control(tree, 'Download PDF').props.onClick(); await settle();
    assert.equal(h.downloads[0].title, 'Document B'); assert.ok(!JSON.stringify(h.downloads[0]).includes('Record A private note'));
  });
}

test('rerendering the same record preserves its custom note', runtime, async () => {
  const h = harness(); h.query = { data: documentData('Current document'), isFetching: false, isError: false };
  const tree = h.open(); nodes(tree).find(node => node.props.id === 'document-footer').props.onChange({ target: { value: 'Current record note' } });
  control(h.render(), 'Download PDF').props.onClick(); await settle();
  assert.ok(JSON.stringify(h.downloads[0]).includes('Current record note'));
});

test('an in-progress print disables both export controls until encoding settles', runtime, async () => {
  const h = harness(); h.query = { data: documentData('Print copy'), isFetching: false, isError: false };
  let release; h.waitForPrint = new Promise(resolve => { release = resolve; });
  control(h.open(), 'Print and select printer').props.onClick();
  const tree = h.render();
  for (const label of labels) { const button = control(tree, label); assert.equal(button.props.disabled, true); button.props.onClick(); }
  assert.equal(h.downloads.length, 0); assert.equal(h.archives.length, 1); assert.equal(h.windows.length, 1);
  release(); await settle();
  for (const label of labels) assert.equal(control(h.render(), label).props.disabled, false);
});
