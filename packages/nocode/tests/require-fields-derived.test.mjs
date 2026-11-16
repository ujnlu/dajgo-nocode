// 派生列是读时算出来的、从不入库，而生命周期的必填检查读的是记录**存下来的**样子 ——
// 于是 `requireFields` 指着一个 rollup 的那条边永远走不过去，无论页面上显示着多大的数字。
//
// 实测一份土耳其 CRM：`onaylandi` 边要求 `lineTotal`（rollup，页面写着 ₺7.360,00），点
// 「Onayla」回来 `Transition required field is missing: lineTotal` —— 状态不动、合同不开、
// 借方不记，而每道静态门都是绿的。
import test from 'node:test';
import assert from 'node:assert/strict';
import { unsatisfiableRequireFields } from '../scripts/derive-precheck.mjs';

const payload = (required, extra = {}) => ({
  entities: [{ name: 'Quote', fields: [
    { name: 'customer', type: 'relation' },
    { name: 'quoteDate', type: 'date' },
    { name: 'lineTotal', type: 'currency', derived: true,
      rollup: { entity: 'QuoteItem', via: 'quote', aggregate: 'sum', field: 'lineNet' } },
    { name: 'netTotal', type: 'currency', formula: 'lineTotal - 1' },
    { name: 'ownerName', type: 'text', lookupField: { entity: 'Customer', via: 'customer', field: 'name' } },
    { name: 'status', type: 'status', transitions: [
      { from: ['taslak'], to: 'onaylandi', requireFields: required, ...extra },
    ] },
  ] }],
});

test('rollup 列被拒，并点名是哪条边的哪一列', () => {
  const found = unsatisfiableRequireFields(payload(['customer', 'lineTotal']));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].code, 'NOCODE_REQUIRE_FIELDS_DERIVED');
  assert.equal(found[0].problems.length, 1, '存进库的那一列不该被点名');
  assert.match(found[0].problems[0], /lineTotal/u);
  assert.match(found[0].problems[0], /onaylandi/u);
});

test('formula 与 lookupField 也是派生列', () => {
  assert.equal(unsatisfiableRequireFields(payload(['netTotal'])).length, 1);
  assert.equal(unsatisfiableRequireFields(payload(['ownerName'])).length, 1);
  assert.equal(unsatisfiableRequireFields(payload(['netTotal', 'ownerName']))[0].problems.length, 2);
});

test('只守存进库的列就不说话', () => {
  assert.deepEqual(unsatisfiableRequireFields(payload(['customer', 'quoteDate'])), []);
  assert.deepEqual(unsatisfiableRequireFields(payload([])), []);
});

test('没有派生列的实体一趟都不走', () => {
  const plain = { entities: [{ name: 'Task', fields: [
    { name: 'title', type: 'text' },
    { name: 'state', type: 'status', transitions: [{ from: ['a'], to: 'b', requireFields: ['title'] }] },
  ] }] };
  assert.deepEqual(unsatisfiableRequireFields(plain), []);
});

test('app:{} 包一层也读得到', () => {
  assert.equal(unsatisfiableRequireFields({ app: payload(['lineTotal']) }).length, 1);
});
