// A View id spelled `supplier_payables` is the same View as one spelled
// `supplier-payables`.
//
// Until `normalizeViewIds` ran, it was not: `validateExtension` refused the first
// outright, and a recorded run lost three Views to one payload --
// `view id "result_edits" must be kebab-case`, `"supplier_payables"`,
// `"supplier_payments"` -- after every other normalization in `derive` had already
// succeeded on them. Every other id in the same payload was being slugged for the
// author: `normalizeContractEntries` runs an action's, a query's and a workflow's id
// through `asciiSlug`, and `assertQueryReferences` resolves a View's `query` reference
// through the same transform. The View's own id was the one identifier that got a
// refusal instead, and the cost was a whole authoring round trip for a payload that
// was right about everything the contract cares about.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { normalizeViewIds } from '../scripts/lib/contract-commands.mjs';
import { deriveDomain } from '../scripts/derive-domain.mjs';
import { validateExtension } from '../scripts/extend-contract.mjs';

function problemsOf(contract, payload) {
  try {
    validateExtension(contract, payload);
    return [];
  } catch (error) {
    return String(error.message).split('\n').map(line => line.replace(/^- /u, '').trim());
  }
}

test('underscored and capitalised View ids are renamed, and navigation moves with them', () => {
  const notes = [];
  const { views, navigation } = normalizeViewIds(
    [
      { id: 'result_edits', title: '结算调整', entity: 'Payable' },
      { id: 'SupplierPayables', title: '供应商应付', entity: 'Payable' },
      { id: 'supplier-payments', title: '供应商付款', entity: 'Supplier' },
    ],
    [
      { label: '结算调整', view: 'result_edits' },
      { label: '供应商应付', view: 'SupplierPayables' },
      { label: '供应商付款', view: 'supplier-payments' },
    ],
    notes,
  );

  assert.deepEqual(views.map(view => view.id), [
    'result-edits', 'supplierpayables', 'supplier-payments',
  ]);
  // The reference and the declaration have to move together: renaming only the View
  // trades `must be kebab-case` for `navigation points at view "result_edits", which
  // this payload does not declare`, which is the same round trip one step later.
  assert.deepEqual(navigation.map(entry => entry.view), [
    'result-edits', 'supplierpayables', 'supplier-payments',
  ]);
  // An id that was already kebab-case is untouched and unreported.
  assert.deepEqual(notes, ['result_edits=result-edits', 'SupplierPayables=supplierpayables']);
});

test('a renamed id never lands on one the payload already declares', () => {
  const { views } = normalizeViewIds(
    [{ id: 'supplier-payables' }, { id: 'supplier_payables' }],
    null,
    [],
  );
  assert.deepEqual(views.map(view => view.id), ['supplier-payables', 'supplier-payables-2']);
});

test('a View id no ascii can be made of is still refused, and told what to write', () => {
  const contract = { app: { entities: [{ name: 'Payable', fields: [] }], views: [] } };

  // Nothing to slug in the id, nothing to fall back on in the title: the id is a route
  // path and a generated filename, so this one cannot be rescued.
  const refused = problemsOf(contract, {
    views: [{ id: '供应商应付', type: 'EntityList', title: '供应商应付', entity: 'Payable' }],
  });
  assert.ok(refused.some(problem => /must be kebab-case/u.test(problem)), refused.join(' | '));
  assert.ok(
    refused.some(problem => /keep the words in `title`/u.test(problem)),
    'the refusal should say what to do instead, not only that the id is wrong',
  );

  // With an ascii title to slug, the refusal names the id to write.
  const suggested = problemsOf(contract, {
    views: [{ id: '供应商应付', type: 'EntityList', title: 'Supplier payables', entity: 'Payable' }],
  });
  assert.ok(
    suggested.some(problem => /Write "supplier-payables"/u.test(problem)),
    suggested.join(' | '),
  );
});

test('derive accepts the payload that lost three Views to this, and reports the renames', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-view-id-'));
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(
    path.join(root, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', languageSource: 'script' } } }),
  );

  const result = await deriveDomain(root, {
    name: '供应商结算',
    audience: 'tob',
    locale: 'zh-CN',
    entities: [
      {
        name: 'Payable',
        label: '应付账款',
        primaryField: 'code',
        fields: [
          { name: 'code', label: '单号', type: 'text', required: true },
          { name: 'amount', label: '金额', type: 'currency' },
        ],
      },
    ],
    views: [
      { id: 'result_edits', type: 'EntityList', title: '结算调整', entity: 'Payable' },
      { id: 'supplier_payables', type: 'EntityList', title: '供应商应付', entity: 'Payable' },
      { id: 'supplier_payments', type: 'EntityList', title: '供应商付款', entity: 'Payable' },
    ],
    navigation: [
      { label: '结算调整', view: 'result_edits' },
      { label: '供应商应付', view: 'supplier_payables' },
      { label: '供应商付款', view: 'supplier_payments' },
    ],
  }, { prompt: '做一个供应商结算后台' });

  assert.equal(result.counts.views, 3);
  assert.match(result.defaults.viewIds, /result_edits=result-edits/u);

  // The written pack is what scaffold reads, so the rename has to be in the file and
  // in both places the file names the View.
  const written = JSON.parse(await readFile(
    path.join(result.packDir, 'app-definition.json'), 'utf8',
  ));
  assert.deepEqual(
    written.app.views.map(view => view.id),
    ['result-edits', 'supplier-payables', 'supplier-payments'],
  );
  assert.deepEqual(
    written.app.navigation.map(entry => entry.view),
    ['result-edits', 'supplier-payables', 'supplier-payments'],
  );
});
