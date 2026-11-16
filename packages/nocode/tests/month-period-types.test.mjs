import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as monthWindow from '../template-fragment/structures/month-window.ts';
import { tsxRuntimeTypeScript } from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const runtime = ts ? {} : { skip: 'NOT VERIFIED: set NOCODE_TSX_RUNTIME to execute actual timeline selection.' };

// Execute the full source module. Only React and unrelated presentation imports are
// replaced; timeline selection and all month arithmetic are the production functions.
function timeline(fields, kind = 'entity') {
  const entity = { name: 'Entries', kind, fields };
  const externals = {
    react: { createContext: () => ({}), useContext() {}, useState() {} },
    'react/jsx-runtime': {}, 'lucide-react': {},
    '@/business': { entityFields: () => fields, readableEntityFields: () => fields },
    './contract-i18n': { CONTRACT: { entities: [entity], locale: 'en' } },
    '@/lib/utils': {}, './copy': { pick: copy => copy.en }, './design-system': {},
    './field-render': { isDateField: type => ['date', 'datetime', 'timestamp'].includes(type) },
    './month-window': monthWindow,
  };
  const source = readFileSync(new URL('../template-fragment/structures/month-scope.tsx', import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${output}\n})`)(name => {
    assert.ok(name in externals, name); return externals[name];
  }, module, module.exports);
  return module.exports;
}

test('numbers and numeric objects are not month literals, even when their decimal part is 01–12', () => {
  for (const value of [2041.01, 2899.12, 3318.08, { toString: () => '2041-01' }]) {
    assert.equal(monthWindow.periodOf(value), null);
    assert.equal(monthWindow.isPeriodColumn([{ value }, { value }], 'value'), false);
  }
});

test('typed numeric and non-text columns never acquire a timeline from date-shaped values', runtime, () => {
  for (const type of ['currency', 'money', 'price', 'amount', 'number', 'integer', 'decimal',
    'rating', 'duration', 'percent', 'autonumber', 'phone', 'relation', 'email', 'url', 'status', 'boolean']) {
    for (const value of [2041.01, '2041.01', '2041-01']) {
      const h = timeline([{ name: 'value', label: 'Value', type }]);
      const rows = [{ id: 'a', value }, { id: 'b', value }];
      assert.equal(h.timelineFieldOf('Entries', rows), undefined, `${type}/${value}`);
      const scoped = h.scopeToMonth('Entries', rows, { month: new Date(2030, 8, 1) });
      assert.equal(scoped.scoped, false);
      assert.equal(scoped.records, rows);
      assert.equal(h.emptyMonthNote('Entries', rows, scoped.scoped, rows.length, { month: new Date(2030, 8, 1) }), null);
    }
  }
});

test('text month ledgers including dotted and identity-joined imports keep their timeline', runtime, () => {
  for (const type of ['text', 'longText', 'textarea', 'string', 'enum', 'select', undefined]) {
    const field = { name: 'period', label: 'Period', type };
    const h = timeline([{ name: 'amount', label: 'Amount', type: 'currency' }, field]);
    const rows = [{ id: 'a', amount: '2899.12', period: '2041 · 1' },
      { id: 'b', amount: '2899.12', period: '2041.02' }, { id: 'c', period: '' }];
    assert.equal(h.timelineFieldOf('Entries', rows), field);
    const scoped = h.scopeToMonth('Entries', rows, { month: new Date(2041, 0, 1) });
    assert.equal(scoped.scoped, true);
    assert.deepEqual(scoped.records.map(row => row.id), ['a']);
  }
});

test('relation labels are not implicit months even when rendered as text', runtime, () => {
  const h = timeline([{ name: 'subject', label: 'Subject', type: 'text', relationEntity: 'Other' }]);
  assert.equal(h.timelineFieldOf('Entries', [{ subject: '2041-01' }]), undefined);
});

test('declared dates retain precedence; settings and unscopeable catalogues remain all-time', runtime, () => {
  const date = { name: 'day', label: 'Day', type: 'date' };
  const period = { name: 'period', label: 'Period', type: 'text' };
  const rows = [{ day: '2041-01-05', period: '2041-02' }];
  assert.equal(timeline([period, date]).timelineFieldOf('Entries', rows), date);
  assert.equal(timeline([period, date], 'settings-aggregate').timelineFieldOf('Entries', rows), undefined);
  assert.equal(timeline([{ name: 'name', type: 'text' }]).timelineFieldOf('Entries', [{ name: 'Harbor' }]), undefined);
});
