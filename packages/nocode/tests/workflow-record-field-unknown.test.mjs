// 工作流的 `$record.<列>` 指向触发实体没有的那一列。
//
// forge 的两条判据都问不到这一格：`unwritableWorkflowRecords` 问「目标实体的必填列这一步给没给」
// ——键在，所以它闭嘴；`unresolvableWorkflowValues` 读的是 `{{ }}` 管道那一族，而这里是平写法。
// 替换解析成空串，于是键在、值没有，服务端在插入那一刻按必填拒绝。
//
// 实测一份 PT COMEX 交付：触发在 `BusinessCase` 上，写 `summarySnapshot: "$record.nextAction"`，
// 而 `nextAction` 是 `ImportOrder` 的列。载荷期全程沉默，`verify` 的 `product-tests` 打出
// `Notification.summarySnapshot is required`，为此付了一整趟 `redomain`。
import test from 'node:test';
import assert from 'node:assert/strict';
import { workflowRecordFieldsUnknown } from '../scripts/derive-precheck.mjs';

const entities = [
  { name: 'BusinessCase', label: '业务单', primaryField: 'caseNo', fields: [
    { name: 'caseNo', label: '单号', type: 'text', required: true },
    { name: 'blockerCount', label: '阻断数', type: 'number' }] },
  { name: 'ImportOrder', label: '订单', primaryField: 'orderNo', fields: [
    { name: 'orderNo', label: '订单号', type: 'text', required: true },
    { name: 'nextAction', label: '下一步', type: 'text' }] },
  { name: 'Notification', label: '通知', primaryField: 'title', fields: [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'summarySnapshot', label: '摘要快照', type: 'longText', required: true },
    { name: 'deepLink', label: '深链', type: 'text' }] },
];
const workflow = values => ({
  entities,
  workflows: [{
    id: 'wf', label: '新业务通知', enabled: true,
    trigger: { type: 'record_created', entity: 'BusinessCase', phase: 'after_save' },
    steps: [{ id: 's', type: 'create_record', entity: 'Notification', values }],
  }],
});

test('指向别的实体那一列的引用被点名，并说出它落在必填列上', () => {
  const rows = workflowRecordFieldsUnknown(workflow({
    title: '新的业务单', summarySnapshot: '$record.nextAction',
  }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reference, '$record.nextAction');
  assert.equal(rows[0].source, 'BusinessCase');
  assert.equal(rows[0].writes, 'Notification.summarySnapshot');
  // 必填那一半是 `verify` 的 product-tests 等下会打出来的红；可选的只是一列空白。
  assert.equal(rows[0].required, true);
});

test('落在可选列上的同一处引用照样点名，但不标成会拦住 verify', () => {
  const rows = workflowRecordFieldsUnknown(workflow({
    title: '新的业务单', summarySnapshot: '$record.caseNo', deepLink: '$record.nextAction',
  }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].writes, 'Notification.deepLink');
  assert.equal(rows[0].required, false);
});

test('触发实体真有的列、系统列、$user 与算术都不出声', () => {
  for (const values of [
    { title: '$record.caseNo', summarySnapshot: '$record.blockerCount' },
    // 每条记录都带的系统列 —— 声明里没有它们，不代表引用不到。
    { title: '$record.id', summarySnapshot: '$record.createdAt' },
    { title: '$user.id', summarySnapshot: '$record.caseNo' },
    // 一列、一个 `+`、一个字面量：这是文档允许的那一点算术。
    { title: '新的业务单', summarySnapshot: '$record.blockerCount + 1' },
  ]) {
    assert.deepEqual(workflowRecordFieldsUnknown(workflow(values)), [], JSON.stringify(values));
  }
});

// `update_record` 写的是触发实体自己，必填与否要按被写的那张表问。
test('update_record 按触发实体自己的必填列判定', () => {
  const rows = workflowRecordFieldsUnknown({
    entities,
    workflows: [{
      id: 'wf', label: '回填', enabled: true,
      trigger: { type: 'record_created', entity: 'BusinessCase', phase: 'after_save' },
      steps: [{ id: 's', type: 'update_record', values: { caseNo: '$record.nextAction' } }],
    }],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].writes, 'BusinessCase.caseNo');
  assert.equal(rows[0].required, true);
});

test('触发实体不在这份载荷里时不猜', () => {
  assert.deepEqual(workflowRecordFieldsUnknown({
    entities,
    workflows: [{
      id: 'wf', label: '外部', enabled: true,
      trigger: { type: 'record_created', entity: 'Unknown', phase: 'after_save' },
      steps: [{ id: 's', type: 'create_record', entity: 'Notification', values: { title: '$record.whatever' } }],
    }],
  }), []);
});
