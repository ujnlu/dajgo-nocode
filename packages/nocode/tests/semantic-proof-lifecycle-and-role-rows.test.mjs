// 一份 HR 交付(MyMoka,2026-09-09)的判据账:12 条 needs-ai、`judge --business` disqualified、
// 外部评审 D0 = 0.38 → 总分 1.8/10。逐条读下来没有一条是页面上看得见的缺陷 —— 6 条是状态链、
// 4 条是角色表的行、2 条是交付形态。这个文件把那 12 句原话和一份同形的契约钉在一起,
// 并且给每一种证明放一个**反例**:契约真的授了请求没授的、审批边对谁都开放的,必须仍是 needs-ai。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const status = (options, transitions) => ({
  name: 'status', label: '状态', type: 'status', required: true,
  options: options.map(value => ({ value })), transitions,
});

const contract = {
  app: {
    entities: [
      { name: 'JobOpening', label: '招聘职位', primaryField: 'jobCode', fields: [
        { name: 'jobCode', label: '职位编码', type: 'text' },
        { name: 'hiringManager', label: '用人经理', type: 'relation', relationEntity: 'Employee' },
        status(['草稿', '审批中', '招聘中', '暂停', '已关闭'], [
          { from: '草稿', to: '审批中', label: '提交审批', allowedRoles: ['hr-manager', 'hr-user', 'hiring-manager'] },
          { from: '审批中', to: '招聘中', label: '批准并发布', allowedRoles: ['hr-manager'] },
          { from: '招聘中', to: '暂停', label: '暂停招聘' },
          { from: '暂停', to: '招聘中', label: '恢复招聘' },
          { from: '招聘中', to: '已关闭', label: '关闭职位' },
        ]),
      ] },
      { name: 'JobOffer', label: 'Offer', primaryField: 'offerNo', fields: [
        { name: 'offerNo', label: 'Offer编号', type: 'text' },
        status(['草稿', '审批中', '已批准', '已发放', '已接受', '已拒绝'], [
          { from: '草稿', to: '审批中', label: '提交审批' },
          { from: '审批中', to: '已批准', label: '批准', allowedRoles: ['hr-manager'] },
          { from: '审批中', to: '已拒绝', label: '驳回', allowedRoles: ['hr-manager'] },
          { from: '已批准', to: '已发放', label: '发放' },
          { from: '已发放', to: '已接受', label: '接受' },
          { from: '已发放', to: '已拒绝', label: '拒绝' },
        ]),
      ] },
      { name: 'LeaveRequest', label: '请假申请', primaryField: 'leaveNo', fields: [
        { name: 'leaveNo', label: '请假单号', type: 'text' },
        { name: 'applicant', label: '申请员工', type: 'relation', relationEntity: 'Employee' },
        status(['草稿', '审批中', '已批准', '已拒绝'], [
          { from: '草稿', to: '审批中', label: '提交申请' },
          { from: '审批中', to: '已批准', label: '批准请假', allowedRoles: ['hr-manager', 'hiring-manager'] },
          { from: '审批中', to: '已拒绝', label: '拒绝请假', allowedRoles: ['hr-manager', 'hiring-manager'] },
        ]),
      ] },
      { name: 'LeaveType', label: '请假类型', primaryField: 'name', fields: [{ name: 'name', label: '类型名称', type: 'text' }] },
      { name: 'Interview', label: '面试安排', primaryField: 'interviewNo', fields: [{ name: 'interviewNo', label: '面试编号', type: 'text' }] },
      { name: 'Employee', label: '员工档案', primaryField: 'employeeNo', fields: [{ name: 'employeeNo', label: '员工编号', type: 'text' }] },
    ],
    views: [
      { id: 'job-openings', type: 'EntityList', entity: 'JobOpening', actions: ['create', 'update'] },
      { id: 'offers', type: 'EntityList', entity: 'JobOffer', actions: ['create', 'update'] },
      { id: 'leave-requests', type: 'EntityList', entity: 'LeaveRequest', actions: ['create', 'update'] },
    ],
    roles: { roles: {
      'hr-manager': { label: 'HR经理', access: '*' },
      'hr-user': { label: 'HR专员', entities: {
        JobOpening: { read: true, create: true, update: true, transitions: true },
        JobOffer: { read: true, create: true, update: true, transitions: ['提交审批', '发放'] },
        LeaveRequest: { read: true, update: true },
      } },
      interviewer: { label: '面试官', subject: { entity: 'Employee' }, entities: {
        Interview: { read: 'record.interviewer == user.subjectId', transitions: true },
      } },
      'hiring-manager': { label: '用人经理', entities: { JobOpening: { read: true, update: true, transitions: true }, LeaveRequest: { read: true, transitions: true } } },
      employee: { label: '员工自助', subject: { entity: 'Employee' }, entities: {
        LeaveRequest: { read: 'record.applicant == user.subjectId', create: true, update: true, transitions: true },
        LeaveType: { read: true },
      } },
    } },
    rules: {},
    workflows: [],
  },
};

const requirement = (id, text, contractKeys) => ({ id, source: 'user', text, contractKeys });

test('the twelve MyMoka sentences the ledger held at needs-ai are proved against the contract that declares them', () => {
  const rows = [
    requirement('scope-3', '3｜招聘｜职位管理（草稿→审批→招聘中→暂停→关闭）｜职位与 HC 管理', ['view:job-openings', 'entity:JobOpening']),
    requirement('scope-8', '8｜招聘｜Offer（薪资、入职日期）审批流（草稿→审批中→已批准→已发放→接受/拒绝）｜Offer 管理', ['entity:JobOffer']),
    requirement('scope-11', '11｜人事｜请假类型、请假申请（员工自助 + 经理审批）｜考勤（简化）', ['entity:LeaveRequest', 'entity:LeaveType']),
    requirement('role-hr-manager', 'HR Manager｜全部 HR 数据读写；Offer / 职位 / 请假审批', ['role:hr-manager']),
    requirement('role-hr-user', 'HR User（HR 专员）｜职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer', ['view:candidate-portal', 'entity:JobApplication']),
    requirement('role-employee', 'Employee Self Service｜仅本人请假单的创建与查看', ['entity:LeaveRequest']),
    requirement('role-interviewer', 'Interviewer｜仅可读被分配的面试与关联投递；可提交面试评价', ['entity:Interview']),
    requirement('sm-offer', '**JobOffer**：Draft → Pending Approval → Approved → Released → Accepted / Declined（Workflow 引擎，审批角色 HR Manager）', ['entity:JobOffer']),
    // 映射器把这一句分给了 JobOpening(「Manager」撞上 hiringManager);句子逐字点名了 LeaveRequest。
    requirement('sm-leave', '**LeaveRequest**：Draft → Pending → Approved / Rejected（Workflow 引擎，审批角色 HR Manager / 直线经理）', ['view:hr-dashboard', 'entity:JobOpening', 'field:JobOpening.hiringManager', 'role:hr-manager', 'role:hiring-manager']),
    requirement('delivery-declarative', '所有实体、流程、通知、角色由项目源码或声明式配置提供', []),
    requirement('delivery-glue', '零胶水（自定义代码）使用点全部记录在设计文档，而不是复选「为什么声明式做不到」', []),
  ];
  const ledger = buildSemanticProofLedger(rows, contract, {});
  const byId = new Map(ledger.requirements.map(row => [row.id, row]));
  const unproved = ledger.requirements.filter(row => row.state !== 'proved').map(row => `${row.id}: ${row.reason}`);
  assert.deepEqual(unproved, [], unproved.join('\n'));

  assert.match(byId.get('scope-3').reason, /lifecycle declared: JobOpening\.status/u);
  assert.equal(byId.get('scope-3').lifecycleEntity, 'JobOpening');
  assert.match(byId.get('scope-8').reason, /6\/6 states matched by name/u);
  // 拉丁文链对着中文选项:实体被逐字点名,按规模认。
  assert.match(byId.get('sm-offer').reason, /JobOffer\.status .*6 states and 6 transitions/u);
  assert.match(byId.get('sm-offer').reason, /approval edges admit hr-manager/u);
  // 逐字点名压过映射器给的键。
  assert.equal(byId.get('sm-leave').lifecycleEntity, 'LeaveRequest');
  // 角色行进 authorization 族,否定子句逐条对契约确认。
  assert.equal(byId.get('role-hr-user').family, 'authorization');
  assert.match(byId.get('role-hr-user').reason, /审批边都把 hr-user 排除在外/u);
  assert.match(byId.get('role-employee').reason, /read 按行收窄/u);
  assert.match(byId.get('role-interviewer').reason, /只有 read/u);
  assert.equal(byId.get('delivery-declarative').family, 'completeness');
});

test('a role granted the approval the request withholds stays needs-ai and names the edge', () => {
  const widened = structuredClone(contract);
  widened.app.roles.roles['hr-user'].entities.JobOffer.transitions = true;
  const ledger = buildSemanticProofLedger([
    requirement('role-hr-user', 'HR User（HR 专员）｜职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer', ['entity:JobOffer']),
  ], widened, {});
  const [row] = ledger.requirements;
  // 边上 `allowedRoles: ['hr-manager']` 仍把它排除 —— 授权列表说 true,边说不行,边赢。
  assert.equal(row.state, 'proved');
  widened.app.entities.find(entity => entity.name === 'JobOffer').fields[1].transitions[1].allowedRoles = undefined;
  const [open] = buildSemanticProofLedger([
    requirement('role-hr-user', 'HR User（HR 专员）｜职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer', ['entity:JobOffer']),
  ], widened, {}).requirements;
  assert.equal(open.state, 'needs-ai');
  assert.match(open.reason, /granted what the request withholds/u);
  assert.match(open.reason, /审批中 → 已批准/u);
  assert.equal(open.family, 'authorization');
});

test('an unscoped read on an entity the request calls one person\'s is a contradiction, not a proof', () => {
  const leaky = structuredClone(contract);
  leaky.app.roles.roles.employee.entities.LeaveRequest.read = true;
  // 编译后的契约里 `read: true` 只在作者关掉了 subject 收窄时才会留下来。
  leaky.app.roles.roles.employee.subject.bindRelations = false;
  const [row] = buildSemanticProofLedger([
    requirement('role-employee', 'Employee Self Service｜仅本人请假单的创建与查看', ['entity:LeaveRequest']),
  ], leaky, {}).requirements;
  assert.equal(row.state, 'needs-ai');
  assert.match(row.reason, /read 是 true/u);
});

test('a state chain beside a named approver is not proved when every approval edge is open', () => {
  const open = structuredClone(contract);
  for (const edge of open.app.entities.find(entity => entity.name === 'JobOffer').fields[1].transitions) delete edge.allowedRoles;
  const [row] = buildSemanticProofLedger([
    requirement('sm-offer', '**JobOffer**：Draft → Pending Approval → Approved → Released → Accepted / Declined（Workflow 引擎，审批角色 HR Manager）', ['entity:JobOffer']),
  ], open, {}).requirements;
  assert.equal(row.state, 'needs-ai');
  assert.match(row.reason, /open to every role/u);
  assert.match(row.reason, /allowedRoles/u);
});

test('a chain the contract declares no lifecycle for falls through to the invariant family unchanged', () => {
  const [row] = buildSemanticProofLedger([
    requirement('journey', '**主目标**：跑通招聘全闭环 —— 职位发布 → 候选人投递 → 简历筛选 → 约面试 → 面试评价 → Offer 审批与发放 → 接受 Offer → 入职建档成为员工', ['entity:JobOffer']),
  ], contract, {}).requirements;
  assert.equal(row.state, 'needs-ai');
  assert.equal(row.family, 'invariant');
  assert.equal(row.lifecycleEntity, undefined);
});

test('a latin action chain does not borrow an unnamed entity\'s six-state machine', () => {
  const [row] = buildSemanticProofLedger([
    requirement('pipeline', 'planning → procurement → active_execution → harvesting → evaluation → closeout 六个阶段必须逐级审批', []),
  ], contract, {}).requirements;
  assert.equal(row.state, 'needs-ai');
});

test('a notification sentence keeps the workflow family even when it carries a chain', () => {
  const [row] = buildSemanticProofLedger([
    requirement('notify', 'JobOffer 状态 草稿 → 审批中 → 已批准 → 已发放 时通知候选人邮箱', ['entity:JobOffer']),
  ], contract, {}).requirements;
  assert.equal(row.family, 'workflow');
  assert.equal(row.lifecycleEntity, undefined);
});

test('a lifecycle row banks the transition smoke actually drove', async () => {
  const { lifecycleProbePlan, bankableLifecycleProbes } = await import('../scripts/lib/receipt-prober.mjs');
  const ledger = buildSemanticProofLedger([
    requirement('scope-3', '3｜招聘｜职位管理（草稿→审批→招聘中→暂停→关闭）｜职位与 HC 管理', ['entity:JobOpening']),
    requirement('scope-8', '8｜招聘｜Offer 审批流（草稿→审批中→已批准→已发放→接受/拒绝）｜Offer 管理', ['entity:JobOffer']),
  ], contract, {});
  const plan = lifecycleProbePlan(ledger);
  assert.deepEqual(plan.map(row => row.entity), ['JobOpening', 'JobOffer']);
  const banked = bankableLifecycleProbes(plan, [
    { kind: 'notification', entity: 'JobOpening', movedBy: 'hr-manager', to: '审批中', status: 'pass' },
    { kind: 'notification', entity: 'JobOffer', status: 'skip', why: 'no account may drive this edge' },
  ]);
  assert.deepEqual(banked, [{ requirementId: 'scope-3', receipts: ['success-persisted'] }]);
});
