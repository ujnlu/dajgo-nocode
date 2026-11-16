// What a request asked for and the pack cannot hold, run rather than read.
//
// `request-coverage.mjs` decides which words of a prompt the chosen pack answers. Whatever
// it drops is invisible from then on: `brief` reports `REQUEST_GAP` from what is left over,
// `coverage.ratio` is computed from the same two lists, and `packages/nocode/scripts/
// request-gap.mjs` carries only that forward into `scaffold`. A term this file loses is not
// reported as missing -- it is reported as nothing at all, which reads as agreement.
//
// It shipped with no tests. Four defects lived in it, all one shape: a rule written for
// Chinese and applied to Latin, or the reverse. Each is pinned below against the case that
// exposed it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { coverage, requestTerms } from '../packages/forge/scripts/request-coverage.mjs';

// A pack that exports nothing, holds no documents, and mentions no format anywhere.
const SALES = {
  entities: [{ name: 'Sale', label: '销售单', fields: [{ name: 'price', label: '金额' }] }],
  views: [{ id: 'list', title: '销售列表' }],
  roles: [],
  actions: [],
};

test('a Latin term is not covered by two letters of unrelated vocabulary', () => {
  // The delivered case. A Siemens-dealer PRD demanded `导出为 Excel 和 PDF`; the product
  // shipped a CSV download and `REQUEST_GAP` named neither format, so nobody was told a
  // substitution had happened. `Excel` was not missing from the report because it was
  // uncovered -- it was reported as *covered*, because the two-letter sub-run `ce` appears
  // inside `price`. Sub-runs are a Chinese compound rule; two Latin letters hit anything.
  const { covered, unmapped } = coverage('销售列表必须支持导出为 Excel', SALES);
  assert.ok(unmapped.includes('Excel'), 'nothing in this pack exports anything, so the format has to be reported');
  assert.ok(!covered.includes('Excel'), 'and it must not be counted as answered');
  // Asserted term by term rather than as the whole list: `销售列表` really is this pack's
  // view title, so a bare `covered === []` would be pinning an unrelated true coverage.
  assert.ok(covered.includes('销售列表必须'), 'the coverage that is real is left alone');
});

test('the Chinese compound rule that sub-runs exist for still works', () => {
  // The half that must survive. Removing sub-run matching outright would also pass the test
  // above and would break what the rule is actually for: `病虫害观察` is covered by a
  // `PestObservation` whose label is exactly that, and `农机设备台账` is not covered by `农场`.
  const pests = { entities: [{ name: 'PestObservation', label: '病虫害观察', fields: [] }], views: [], roles: [], actions: [] };
  assert.deepEqual(coverage('病虫害观察记录', pests).covered, ['病虫害观察']);
  const farm = { entities: [{ name: 'Farm', label: '农场', fields: [] }], views: [], roles: [], actions: [] };
  assert.deepEqual(coverage('农机设备台账', farm).unmapped, ['农机设备台账']);
});

test('a three-letter all-caps acronym is a term, and an ordinary short word is not', () => {
  // The general Latin rule needs four letters, and the words a request uses to name a
  // deliverable format are three. `PDF` was dropped before coverage ever saw it.
  assert.deepEqual(requestTerms('导出为 Excel 和 PDF 两种格式'), ['Excel', 'PDF', '两种格式']);
  assert.ok(requestTerms('report to CSV and XLS').includes('CSV'));
  // And the bound that keeps it from admitting every three-letter word: all-caps, exactly
  // three, so `and`/`the`/`for` stay out while `PDFs` and `HTTP` fall through to the
  // general rule and are matched whole rather than clipped to three.
  const ordinary = requestTerms('and the app for you');
  for (const noise of ['and', 'the', 'for', 'you']) {
    assert.ok(!ordinary.includes(noise), `${noise} is not a domain term`);
  }
  assert.ok(requestTerms('export PDFs over HTTP').includes('PDFs'));
  assert.ok(requestTerms('export PDFs over HTTP').includes('HTTP'));
});

test('a Chinese phrase too long to be a noun yields nothing, never a cut word', () => {
  // `{2,8}` is greedy and `matchAll` resumes after what it took, so a nine-character
  // unsplit phrase handed back its first eight characters as a "term". The delivered
  // report told its author that `交付前一周自动提` was a term of their request. They had
  // written `交付前一周自动提醒`.
  const terms = requestTerms('交付前一周自动提醒');
  assert.deepEqual(terms, [], 'an unsplit phrase is dropped, which is the rule this file already states');
  for (const term of requestTerms('西门子代理商销售跟踪系统')) {
    assert.ok(!'西门子代理商销售跟踪系统'.startsWith(term) || term.length < 8 || term === '西门子代理商销售跟踪系统',
      'no term may be a prefix cut at the window boundary');
  }
  // The half that must survive: dropping the whole run instead of the cut window would
  // also satisfy the assertion above and would throw away a real noun. `跟踪系统` is
  // matched on its own pass, with nothing but the end of the string behind it.
  assert.deepEqual(requestTerms('西门子代理商销售跟踪系统'), ['跟踪系统']);
});

test('an English request keeps the domain nouns its coverage ratio is computed from', () => {
  // Eight characters is a long Chinese phrase and an ordinary English word, and one cap
  // served both. Measured on this prompt: the old rule reached coverage with exactly one
  // term of five, so an English request's `coverage.ratio` -- which `brief` reads to decide
  // whether the pack under-covers at all -- was computed from almost nothing.
  const prompt = 'A warehouse inventory system with a dashboard, scheduling, and supplier management.';
  const terms = requestTerms(prompt);
  for (const noun of ['warehouse', 'inventory', 'dashboard', 'scheduling', 'supplier']) {
    assert.ok(terms.includes(noun), `${noun} must reach coverage`);
  }
  // And they are answered rather than merely counted: against a pack that really holds
  // them, the request reports no gap at all. More terms extracted must not mean more noise.
  const warehouse = {
    entities: [
      { name: 'Warehouse', label: 'Warehouse', fields: [{ name: 'supplier', label: 'Supplier' }] },
      { name: 'InventoryItem', label: 'Inventory item', fields: [] },
    ],
    views: [{ id: 'dashboard', title: 'Dashboard' }, { id: 'schedule', title: 'Scheduling' }],
    roles: [],
    actions: [],
  };
  assert.deepEqual(coverage(prompt, warehouse).unmapped, [], 'a pack that holds them reports no gap');
  // `management` stays out on its own merit -- it is in GENERIC, not a casualty of length.
  assert.ok(!terms.includes('management'));
});
