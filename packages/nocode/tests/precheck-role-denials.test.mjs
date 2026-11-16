// 请求的角色表说「不可审批 Offer」,payload 给了 hr-user 的 JobOffer `transitions: true`。
// scaffold 之后 `semantic-proof` 会把这一行判成 needs-ai,而 AI 修复轮对授权族无话可答;
// 在 payload 还能改的这一刻说出来。
import assert from 'node:assert/strict';
import test from 'node:test';
import { roleDenialsContradicted } from '../scripts/derive-precheck.mjs';

const request = `## 4. 角色与权限
| 角色 | 权限要点 |
|------|---------|
| HR Manager | 全部 HR 数据读写；Offer / 职位 / 请假审批 |
| HR User（HR 专员） | 职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer |
| Interviewer | 仅可读被分配的面试与关联投递；可提交面试评价 |
| Employee Self Service | 仅本人请假单的创建与查看 |`;

const payload = () => ({
  entities: [
    { name: 'JobOffer', label: 'Offer', fields: [{ name: 'status', type: 'status',
      options: [{ value: '草稿' }, { value: '审批中' }, { value: '已批准' }],
      transitions: [{ from: '草稿', to: '审批中', label: '提交审批' }, { from: '审批中', to: '已批准', label: '批准' }] }] },
    { name: 'Interview', label: '面试安排', fields: [] },
    { name: 'LeaveRequest', label: '请假申请', fields: [] },
    { name: 'LeaveType', label: '请假类型', fields: [] },
  ],
  roles: {
    'hr-manager': { label: 'HR经理', access: '*' },
    'hr-user': { label: 'HR专员', entities: { JobOffer: { read: true, create: true, update: true, transitions: true } } },
    interviewer: { label: '面试官', entities: { Interview: { read: true, update: true } } },
    employee: { label: '员工自助', entities: { LeaveRequest: { read: true, create: true } } },
  },
});

test('every withheld verb the payload grants is named with its role, clause and edge', () => {
  const rows = roleDenialsContradicted(request, payload());
  assert.deepEqual(rows.map(row => [row.roleId, row.verb, row.entity]), [
    ['hr-user', 'approve', 'JobOffer'],
    ['interviewer', 'read-only', 'Interview'],
    ['employee', 'own-only', 'LeaveRequest'],
  ]);
  assert.match(rows[0].edges.join(' '), /审批中 → 已批准/u);
  assert.doesNotMatch(rows[0].edges.join(' '), /提交审批/u, '送审的边不是审批边');
});

test('a payload that honours the table produces no finding', () => {
  const honest = payload();
  honest.entities[0].fields[0].transitions[1].allowedRoles = ['hr-manager'];
  honest.roles.interviewer.entities.Interview = { read: 'record.interviewer == user.subjectId' };
  honest.roles.employee.entities.LeaveRequest = { read: 'record.applicant == user.subjectId', create: true };
  assert.deepEqual(roleDenialsContradicted(request, honest), []);
});

test('a read the compiler will narrow through the role\'s subject is not a contradiction', () => {
  const narrowed = payload();
  narrowed.entities[2].fields = [{ name: 'applicant', label: '申请员工', type: 'relation', relationEntity: 'Employee' }];
  narrowed.entities.push({ name: 'Employee', label: '员工档案', fields: [] });
  narrowed.roles.employee.subject = { entity: 'Employee' };
  const rows = roleDenialsContradicted(request, narrowed);
  assert.ok(!rows.some(row => row.roleId === 'employee'), JSON.stringify(rows));
});
