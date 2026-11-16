import test from 'node:test';
import assert from 'node:assert/strict';
import { projectContract } from '../scripts/open-shell.mjs';

// `queryScope` 自述只读「单字段等值」,复杂谓词应当什么都不给。而 `record.status == "A" || record.status == "B"`
// 的右侧以引号开头结尾,旧的非贪婪匹配把中间整段当成一个值,新建表单于是预填出
// 「待老板资料复核" || record.status == "待老板正式审批」这样一个不存在的状态。
const base = {
  app: {
    entities: [{ name: 'Quote', label: '报价', primaryField: 'quoteNo', fields: [
      { name: 'quoteNo', label: '报价号', type: 'text' },
      { name: 'status', label: '状态', type: 'status', options: [{ value: '草稿' }, { value: '待审批' }] },
    ] }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    navigation: [{ label: '报价', view: 'quotes' }],
  },
};
const contractWith = (where, viewExtra = {}) => projectContract({
  ...base,
  app: {
    ...base.app,
    queries: [{ id: 'q', label: '待处理', source: 'Quote', where }],
    views: [{ id: 'quotes', type: 'EntityList', title: '报价', entity: 'Quote', query: 'q', columns: ['quoteNo', 'status'], ...viewExtra }],
  },
});
const scopeOf = contract => (contract.app ?? contract).views.find(view => view.id === "quotes")?.queryScope;

test('单字段等值仍然预填', () => {
  assert.deepEqual(scopeOf(contractWith('record.status == "待审批"')), { field: 'status', value: '待审批' });
});

test('两个取值的析取不预填任何东西', () => {
  assert.equal(scopeOf(contractWith('record.status == "草稿" || record.status == "待审批"')), undefined);
});
