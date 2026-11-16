// The stage that reads the user's attachment.
//
// Its whole reason to exist is a split: the model sees shape, the compiler reads rows.
// So the tests are about the split holding — that no row reaches the model, that no
// column is dropped without someone saying so, and that a mapping which would produce
// an invalid fixture plan is rejected before any row is written.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { applyIngest, ingestRequest } from '../packages/forge/scripts/ingest.mjs';
import {
  mappedIdentity,
  mappedValue,
  rowsAsObjects,
  summarizeTabularInput,
} from '../packages/shared/scripts/tabular-data-pipeline.mjs';

const CONTRACT = {
  app: {
    entities: [{
      name: 'ExpenseRecord',
      label: '费用记录',
      stateField: 'status',
      fields: [
        { name: 'itemName', type: 'text' },
        { name: 'month', type: 'text' },
        { name: 'category', type: 'text' },
        { name: 'unitPrice', type: 'currency' },
        { name: 'expenseDate', type: 'date' },
        { name: 'department', type: 'text' },
        { name: 'status', type: 'status', options: ['已验收', '待验收'] },
      ],
    }],
    views: [{ id: 'expenses', entity: 'ExpenseRecord' }],
    relationships: [],
  },
};

const LEDGER = [
  '购买日期,月份,分类,单价,是否验收,备注',
  '2025-06-16,2025-6,A4打印纸,82,是,',
  '2025-07-16,2025-7,A4打印纸,84,否,',
  '2025-06-16,2025-6,气泡水,3.6,是,',
  '2025-08-16,2025-8,气泡水,3.8,否,',
].join('\n');

async function workspace(mapping) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-ingest-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  const input = path.join(root, 'attachment');
  await mkdir(input, { recursive: true });
  await writeFile(path.join(input, 'ledger.csv'), LEDGER);
  await writeFile(path.join(input, 'notes.xlsx'), 'binary');
  const request = await ingestRequest(root, input);
  if (mapping) {
    await writeFile(path.join(root, 'industry/data-mapping.json'), JSON.stringify(mapping));
  }
  return { root, request };
}

const FIELD_MAP = {
  购买日期: 'expenseDate', 月份: 'month', 分类: 'category', 单价: 'unitPrice', 是否验收: 'status', 备注: null,
};

test('the profile carries shape and bounded samples, never the row count', async () => {
  const { request } = await workspace();

  assert.equal(request.status, 'mapping-required');
  assert.deepEqual(request.read, { files: 1, rows: 4 });

  const file = request.files[0];
  assert.equal(file.rows, 4);
  // Three by default, and never more than the summarizer's bound however many rows exist.
  assert.ok(file.samples.length <= 3, `bounded samples, got ${file.samples.length}`);
  // `columnDigests`, not `columns`: the request carries the digest *strings*
  // `fileDigest` formats, and `file.columns` is the summarizer's structured column list
  // that stays on the compiler's side of the split this file is about. The rename landed
  // with the brief-time column read; this assertion did not follow it and read
  // `undefined.join`.
  assert.match(file.columnDigests.join('\n'), /单价 number 4\/4/u);
  // The columns whose values never repeat, said before a mapping is written against them.
  // The same date repeats across rows; the price does not.
  assert.deepEqual(file.uniqueColumns, ['单价']);

  // A file the summarizer does not read is named rather than skipped: a profile that
  // lists one file reads exactly like an attachment that held one.
  assert.match(request.NOT_READ, /notes\.xlsx/u);
});

test('a date is not redacted as a phone number', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-redact-'));
  await writeFile(path.join(root, 'ledger.csv'), LEDGER);
  const summary = await summarizeTabularInput({ inputRoot: root });

  // 2025-06-16 is digits and dashes and ten characters long. It used to come back
  // [REDACTED], which hid the one thing a mapping author reads a sample row for.
  assert.equal(summary.files[0].samples[0].购买日期, '2025-06-16');
  await rm(root, { recursive: true, force: true });
});

test('a column nobody mentioned is refused; a column mapped to null is not', async () => {
  const forgotten = { schemaVersion: 1, sources: [{
    path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: ['购买日期'],
    fieldMap: { ...FIELD_MAP, 备注: undefined },
  }] };
  delete forgotten.sources[0].fieldMap.备注;
  const { root } = await workspace(forgotten);

  const refused = await applyIngest(root);
  assert.equal(refused.status, 'blocked');
  // Under `rows`, not in `detail`: `applyIngest` reports everything decidable from the
  // same files in one pass now, so `detail` counts the findings and the findings
  // themselves are grouped by what they are about. The fact asserted is unchanged --
  // the unmapped column is named, and named as a `fieldMap` omission.
  assert.match(refused.rows.join('\n'), /source column\(s\) are not in `fieldMap`: 备注/u);
  await rm(root, { recursive: true, force: true });
});

test('a mapping the fixture plan would reject is caught before any row is written', async () => {
  const { root } = await workspace({ schemaVersion: 1, sources: [{
    path: 'ledger.csv', entity: 'ExpenseRecord',
    // The item name alone: the same item is bought in June and again in July.
    identityColumns: ['分类'],
    constants: { department: '行政部' },
    valueMap: { status: { 是: '已验收', 否: '待验收' } },
    fieldMap: FIELD_MAP,
  }] });

  const blocked = await applyIngest(root);
  assert.equal(blocked.status, 'blocked');
  assert.match(blocked.plan.join('\n'), /repeat a value of itemName/u);
  assert.match(blocked.fix, /Nothing was written/u);
  // And nothing was: the plan is only written once the mapping produces a valid one.
  assert.equal(await readFile(path.join(root, 'industry/fixture-plan.json'), 'utf8').catch(() => null), null);
  await rm(root, { recursive: true, force: true });
});

test('a declared state the data never carries blocks rather than getting invented', async () => {
  const { root } = await workspace({ schemaVersion: 1, sources: [{
    path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: ['月份', '分类'],
    constants: { department: '行政部', status: '已验收' },
    fieldMap: { ...FIELD_MAP, 是否验收: null },
  }] });

  const blocked = await applyIngest(root);
  assert.equal(blocked.status, 'blocked');
  assert.match(blocked.plan.join('\n'), /no status of 待验收/u);
  // The remedies are the three that exist. Inventing a record is not among them --
  // that is the failure this stage was built to end.
  assert.match(blocked.plan.join('\n'), /valueMap/u);
  assert.doesNotMatch(blocked.plan.join('\n'), /invent/u);
  await rm(root, { recursive: true, force: true });
});

test('every row reaches the plan verbatim, and the count is proved', async () => {
  const { root } = await workspace({ schemaVersion: 1, sources: [{
    path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: ['月份', '分类'], identityJoin: ' · ',
    constants: { department: '行政部' },
    valueMap: { status: { 是: '已验收', 否: '待验收' } },
    fieldMap: FIELD_MAP,
  }] });

  const result = await applyIngest(root);
  assert.equal(result.status, 'imported');
  assert.equal(result.verified.status, 'passed');
  assert.equal(result.rows, 4);
  assert.match(result.contextCost, /^0 rows\./u);

  const plan = JSON.parse(await readFile(path.join(root, 'industry/fixture-plan.json'), 'utf8'));
  const entry = plan.entities.find(item => item.entity === 'ExpenseRecord');
  assert.equal(entry.mode, 'initial-data');
  assert.equal(entry.records.length, 4);

  // Verbatim: the ledger's own numbers, not a rounded or re-typed version of them.
  const first = entry.records[0];
  assert.equal(first.unitPrice, '82');
  assert.equal(first.expenseDate, '2025-06-16');
  assert.equal(first.category, 'A4打印纸');
  assert.equal(first.status, '已验收');
  assert.equal(first.department, '行政部');
  assert.equal(first.itemName, '2025-6 · A4打印纸');
  // The column mapped to null is absent rather than empty.
  assert.ok(!Object.hasOwn(first, '备注'));
  await rm(root, { recursive: true, force: true });
});

test('identity and value translation are separable and stated', () => {
  const source = { identityColumns: ['月份', '分类'], identityJoin: ' · ' };
  assert.equal(mappedIdentity({ 月份: '2025-6', 分类: 'A4打印纸' }, source), '2025-6 · A4打印纸');
  // A row missing part of its identity has no identity, rather than a half of one.
  assert.equal(mappedIdentity({ 月份: '', 分类: 'A4打印纸' }, source), '');
  assert.equal(mappedIdentity({ 名称: 'x' }, { idColumn: '名称' }), 'x');

  const mapping = { valueMap: { status: { 是: '已验收' } } };
  assert.equal(mappedValue(mapping, 'status', '是'), '已验收');
  // A corrections table, not an allow-list: an unlisted value passes through rather
  // than being blanked, because blanking it would lose real data.
  assert.equal(mappedValue(mapping, 'status', '已付款'), '已付款');
  assert.equal(mappedValue({}, 'status', '是'), '是');
});

// The header row of a real export is not a set of keys. These three shapes are in every
// archive a Chinese-language user attaches, and each one used to end the same way: the
// operator rewrote all 24 source CSVs by hand to rename the columns, which invalidated the
// import receipt, which forced a re-profile, which re-keyed the whole mapping.

test('two columns sharing a name are two columns, not one', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-dupe-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  const input = path.join(root, 'attachment');
  await mkdir(input, { recursive: true });
  // A roster with 入职日期 twice, which is what `equipment-roster.csv` actually holds.
  await writeFile(path.join(input, 'ledger.csv'), [
    '购买日期,月份,分类,单价,是否验收,备注,备注',
    '2025-06-16,2025-6,A4打印纸,82,是,首次,补充',
    '2025-07-16,2025-7,气泡水,3.6,否,再购,替换',
  ].join('\n'));
  await ingestRequest(root, input);

  // The behaviour this replaces, pinned so the test carries its own before-and-after:
  // read under the raw header row, the second column overwrites the first and the first
  // column's value is unreachable from every row.
  assert.deepEqual(rowsAsObjects(['备注', '备注'], [['首次', '补充']]), [{ 备注: '补充' }]);

  const summary = await summarizeTabularInput({ inputRoot: input });
  const names = summary.files[0].columns.map(column => column.name);
  assert.deepEqual(names.slice(-2), ['备注', '备注_2'], 'the repeat is addressable under its own name');
  assert.deepEqual(summary.files[0].renamedColumns, [{ from: '备注', to: '备注_2' }]);

  await writeFile(path.join(root, 'industry/data-mapping.json'), JSON.stringify({
    schemaVersion: 1,
    sources: [{
      path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: ['月份'],
      valueMap: { status: { 是: '已验收', 否: '待验收' } },
      fieldMap: { ...FIELD_MAP, 备注: 'itemName', 备注_2: 'department' },
    }],
  }));

  const result = await applyIngest(root);
  assert.equal(result.status, 'imported', JSON.stringify(result));
  const plan = JSON.parse(await readFile(path.join(root, 'industry/fixture-plan.json'), 'utf8'));
  const record = plan.entities.find(item => item.entity === 'ExpenseRecord').records[0];
  // The whole point. `Object.fromEntries` kept the last pair, so the first 备注 column's
  // value used to be gone from every row — and no gate could see it, because the
  // unmapped-column guard is satisfied by either copy answering to the shared name.
  assert.equal(record.itemName, '首次');
  assert.equal(record.department, '补充');
  await rm(root, { recursive: true, force: true });
});

test('unnamed columns are addressable rather than inexpressible', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-blank-'));
  await writeFile(path.join(root, 'ledger.csv'), [
    '购买日期,,,月份',
    '2025-06-16,3.62,150,2025-6',
  ].join('\n'));

  const summary = await summarizeTabularInput({ inputRoot: root });
  const names = summary.files[0].columns.map(column => column.name);
  // Two blank headers are one JSON key, so no legal `fieldMap` imports both. Named by
  // position, the author can write an answer at all.
  assert.deepEqual(names, ['购买日期', 'unnamed_1', 'unnamed_2', '月份']);
  assert.equal(summary.files[0].samples[0].unnamed_1, '3.62');
  assert.equal(summary.files[0].samples[0].unnamed_2, '150');
  await rm(root, { recursive: true, force: true });
});

test('a mapping written against the raw header keeps importing', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-alias-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  const input = path.join(root, 'attachment');
  await mkdir(input, { recursive: true });
  // Excel's own leading space, which the profile used to print and the mapping had to carry.
  await writeFile(path.join(input, 'ledger.csv'), [
    ' 购买日期,月份,分类,单价,是否验收,备注',
    '2025-06-16,2025-6,A4打印纸,82,是,',
    '2025-07-16,2025-7,气泡水,3.6,否,',
  ].join('\n'));
  await ingestRequest(root, input);
  await writeFile(path.join(root, 'industry/data-mapping.json'), JSON.stringify({
    schemaVersion: 1,
    sources: [{
      path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: [' 购买日期'],
      valueMap: { status: { 是: '已验收', 否: '待验收' } },
      fieldMap: { ' 购买日期': 'expenseDate', 月份: 'month', 分类: 'category', 单价: 'unitPrice', 是否验收: 'status', 备注: null },
    }],
  }));

  // The mapping on disk names the column the way the old profile printed it. Trimming the
  // header is a fix for the next mapping and must not be a refusal for the ones in flight.
  const result = await applyIngest(root);
  assert.equal(result.status, 'imported', JSON.stringify(result));
  await rm(root, { recursive: true, force: true });
});

test('an identity refusal names the empty column and never says to widen', async () => {
  const { root } = await workspace({ schemaVersion: 1, sources: [{
    path: 'ledger.csv', entity: 'ExpenseRecord', identityColumns: ['月份', '备注'],
    fieldMap: FIELD_MAP,
  }] });

  const refused = await applyIngest(root);
  assert.equal(refused.status, 'blocked');
  const report = JSON.stringify(refused);
  // 备注 is empty on every row of the ledger, and it is the reason none of them has an
  // identity. Saying which column that is, is the whole difference between one round trip
  // and three.
  assert.match(report, /备注 is empty on those rows/u);
  assert.match(report, /needs every column it names to be filled/u);
  // The join is an AND, so每 added column can only remove rows from the set that qualifies.
  // A measured run followed the old advice from 23 of 33 blank rows to 33 of 33.
  assert.doesNotMatch(report, /Widen `identityColumns`/u);
  await rm(root, { recursive: true, force: true });
});
