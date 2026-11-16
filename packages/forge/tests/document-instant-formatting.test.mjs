import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecordDocument }
  from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/document-model.ts';

const spec = {
  id: 'proposal-document', entity: 'Proposal', label: '投标提案书', kind: 'receipt',
  fields: [{ label: '提案编号', field: 'proposalNo' }, { label: '起草日期', field: 'draftedDate' },
    { label: '报价金额', field: 'quotedValue', currency: 'BRL' }],
  summary: [{ label: '定稿时间', field: 'finalizedAt' }],
};
const plan = {
  entities: [{
    name: 'Proposal', primaryField: 'proposalNo',
    fields: [{ name: 'proposalNo', sourceType: 'text' }, { name: 'finalizedAt', sourceType: 'datetime' },
      { name: 'draftedDate', sourceType: 'date' }, { name: 'quotedValue', sourceType: 'currency' }],
  }],
};
const record = { id: 'p1', proposalNo: 'PD-0001', draftedDate: '2026-09-05',
  finalizedAt: '2026-09-08T10:20:00.000Z', quotedValue: 1795000 };
const reader = { get: () => record, list: () => [record] };

// 一份打印出去交给对方的文件上,`2026-09-08T10:20:00.000Z` 不是一个日期,是一个存储格式。
// 屏幕上同一列走 `FieldValue` 印的是「2026/9/8 10:20」——纸这一份才是带出门的那份。
test('an instant prints as a time somebody can read, not as its storage format', () => {
  const document = buildRecordDocument(plan, spec, 'p1', reader);
  const rows = Object.fromEntries(document.fields);
  assert.equal(rows['定稿时间'], '2026-09-08 10:20');
});

// 日期列本来就没有时区,不许被改写成别的天;金额与文本一个字都不许动。
test('a plain date, a currency and a plain string are untouched', () => {
  const document = buildRecordDocument(plan, spec, 'p1', reader);
  const rows = Object.fromEntries(document.fields);
  assert.equal(rows['起草日期'], '2026-09-05');
  assert.equal(rows['提案编号'], 'PD-0001');
  assert.equal(rows['报价金额'], '1795000.00 BRL');
});
