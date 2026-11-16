// 请求写「结果需医生批准」,载荷把审批并进了交付边。
//
// 实测一份检验科交付(Pioneer):医生看板对未审批记录只有「交付结果」一个按钮,交付对话框用
// 文本框收「Approved by doctor」,审批时间恒为「—」;验收判成 D0 的 blocker,整份分数乘 0.5。
// 两条判据都只读 payload(和 `forge/user-prompt.md`),在 payload 还能改的这一刻说出来。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  approvalDeclared, approvalSentences, approvalStatedNotDeclared, approverCollectedAsText,
} from '../scripts/derive-precheck.mjs';

const request = `## 3. 功能需求
4. 结果管理：上传Word/PDF结果文件链接到患者就诊，状态从待处理→进行中→已完成→已交付，不同状态用不同颜色标识，结果需医生批准。当余额为零且结果已交付，可发送WhatsApp/邮件通知；余额未清则提示。所有编辑记录编辑者PIN和时间。
5. 供应商结算：按月汇总。
## 4. 角色
- 医生（如Dr. Ban）：负责审核和批准测试结果。`;

const lifecycle = transitions => ({
  name: 'LabOrder', label: '检验单', primaryField: 'orderNo',
  fields: [
    { name: 'orderNo', label: '单号', type: 'text', required: true },
    { name: 'approvedBy', label: 'Approved by doctor', type: 'text' },
    { name: 'doctor', label: '审批医生', type: 'relation', relationEntity: 'Staff' },
    { name: 'status', label: '状态', type: 'status',
      options: [{ value: '待处理', category: 'draft' }, { value: '进行中', category: 'active' },
        { value: '已完成', category: 'active' }, { value: '已交付', category: 'done' }],
      transitions },
  ],
});

// 那次交付的形状:审批并进交付边,`requireFields` 用文本列收审批人。
const shipped = () => ({
  entities: [lifecycle([
    { from: '待处理', to: '进行中', label: '开始检验' },
    { from: '进行中', to: '已完成', label: '录入结果' },
    { from: '已完成', to: '已交付', label: '交付结果', allowedRoles: ['doctor', 'admin'], requireFields: ['approvedBy'] },
  ])],
  roles: { doctor: { label: '医生' }, admin: { label: '管理员', access: '*' } },
});

test('请求说要医生批准、载荷没有一道审批:一条 warn,带上原句', () => {
  const findings = approvalStatedNotDeclared(request, shipped());
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'NOCODE_APPROVAL_STATED_NOT_DECLARED');
  assert.equal(findings[0].severity, 'warn');
  assert.ok(findings[0].sentences.some(s => s.includes('结果需医生批准')), findings[0].sentences.join('\n'));
  assert.match(findings[0].fix, /已完成 → 已批准/u);
  assert.match(findings[0].fix, /approverField/u);
  assert.match(findings[0].fix, /\{\{ \$now \}\}/u);
});

test('三种合法形状任一即算声明:审批规则、approval_gate、落在「已批准」上的边', () => {
  const withRule = shipped();
  withRule.rules = { approval: { 'doctor-signs': { type: 'approval', entity: 'LabOrder',
    effect: { approverRoles: ['doctor'], approverField: 'doctor', stateField: 'status', approvedState: '已批准' } } } };
  assert.equal(approvalDeclared(withRule), 'rules.approval');
  assert.deepEqual(approvalStatedNotDeclared(request, withRule), []);

  const withGate = shipped();
  withGate.workflows = [{ id: 'wf-approve', trigger: { type: 'record_command', entity: 'LabOrder', actionId: 'approve' },
    steps: [{ id: 'gate', type: 'approval_gate' }, { id: 'move', type: 'set_state', field: 'status', to: '已批准' }] }];
  assert.equal(approvalDeclared(withGate), 'workflow wf-approve');

  const withEdge = { entities: [lifecycle([
    { from: '已完成', to: '已批准', label: '医生批准', allowedRoles: ['doctor'] },
    { from: '已批准', to: '已交付', label: '交付结果', condition: { field: 'balance', operator: '==', value: 0 } },
  ])], roles: {} };
  withEdge.entities[0].fields[3].options.push({ value: '已批准', category: 'active' });
  assert.equal(approvalDeclared(withEdge), 'LabOrder.status = 已批准');
  assert.deepEqual(approvalStatedNotDeclared(request, withEdge), []);
});

test('送审的边不是审批边:「提交审批 → 审批中」仍然是没有审批', () => {
  const submitted = { entities: [lifecycle([
    { from: '已完成', to: '审批中', label: '提交审批' },
    { from: '审批中', to: '已交付', label: '交付结果' },
  ])], roles: {} };
  submitted.entities[0].fields[3].options.push({ value: '审批中', category: 'active' });
  assert.equal(approvalDeclared(submitted), null);
  assert.equal(approvalStatedNotDeclared(request, submitted).length, 1);
});

test('请求没提审批就不问;孤立的「审核」二字不算', () => {
  assert.deepEqual(approvalStatedNotDeclared('## 3. 功能\n订单结账后不得修改金额。\n内容审核由运营处理。', shipped()), []);
  assert.deepEqual(approvalSentences('资料审核页面可筛选。\n部署仅允许Docker。'), []);
  assert.deepEqual(approvalSentences('建 Offer → 审批 → 发放 → 接受 → 生成员工档案。').length, 1);
});

test('审批人被当文本框收:requireFields 里的 text 列叫 Approved by doctor', () => {
  const findings = approverCollectedAsText(shipped());
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'NOCODE_APPROVER_COLLECTED_AS_TEXT');
  assert.match(findings[0].problems[0], /LabOrder\.status → 已交付（交付结果）: requireFields 里的 `approvedBy`（Approved by doctor）是 text 列/u);
  assert.match(findings[0].fix, /\$user\.id/u);
  assert.match(findings[0].fix, /approverField/u);
});

test('关系列、或者不叫审批人的文本列,都不是这条', () => {
  const relation = shipped();
  relation.entities[0].fields[3].transitions[2].requireFields = ['doctor'];
  assert.deepEqual(approverCollectedAsText(relation), []);
  const note = shipped();
  note.entities[0].fields.push({ name: 'deliveryNote', label: '交付备注', type: 'text' });
  note.entities[0].fields[3].transitions[2].requireFields = ['deliveryNote'];
  assert.deepEqual(approverCollectedAsText(note), []);
});
