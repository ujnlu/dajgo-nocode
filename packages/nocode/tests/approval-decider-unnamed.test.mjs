// 审批那条边在，但没有任何人被指定去批 —— 于是提交的人自己就能批。
//
// 判词是 pt-comex 的 `core.approval-role-bypass`，和另外三条门禁绕过一起把 D0 打到 0.1（乘数，
// 那一份 final 只剩 0.225）：「以 报价人员 登录时，QV-0013 上那个可见的『老板资料复核通过』动作
// 返回 HTTP 200；SQLite 审计记录 actor_id=persona-quote」。步骤名里就写着「老板」，而那份契约一个
// 字都没说只有老板能走。
//
// 兄弟那条 `NOCODE_APPROVAL_STATED_NOT_DECLARED` 判的是「审批整个没做」，只要状态机里出现一个
// 「已批准」它就闭嘴 —— 空着执行者的审批正是从那个缺口溜过去的。
import assert from 'node:assert/strict';
import test from 'node:test';

import { approvalDeciderUnnamed } from '../scripts/derive-precheck.mjs';

const REQUEST = '报价必须经老板资料复核通过后，才能转为正式订单。';

const payloadWith = (edge, extra = {}) => ({
  name: 'Comex',
  entities: [{
    name: 'Quote',
    primaryField: 'code',
    fields: [
      { name: 'code', type: 'text' },
      {
        name: 'status',
        type: 'status',
        options: ['待复核', '已复核'],
        transitions: [{ from: '待复核', to: '已复核', label: '老板资料复核通过', ...edge }],
      },
    ],
  }],
  roles: { defaultRole: 'quote', roles: { quote: { access: '*' }, owner: { access: '*' } } },
  ...extra,
});

test('审批边一个字没说谁来批时拦下', () => {
  const found = approvalDeciderUnnamed(REQUEST, payloadWith({}));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block', 'D0 是乘数,拦住比事后报告值钱');
  assert.equal(found[0].code, 'NOCODE_APPROVAL_DECIDER_UNNAMED');
  assert.deepEqual(found[0].edges, ['Quote.status → 已复核']);
});

test('四种写法任一种成立就闭嘴', () => {
  const silent = [
    ['边上的 allowedRoles', payloadWith({ allowedRoles: ['owner'] })],
    ['边上的 roles（旧拼法,运行时也读）', payloadWith({ roles: ['owner'] })],
    ['ownerOnly', payloadWith({ ownerOnly: true })],
    ['rules.approval 的 approverRoles', payloadWith({}, {
      rules: [{ type: 'approval', entity: 'Quote', effect: { approverRoles: ['owner'] } }],
    })],
    ['rules.approval 的 approverField（指定某一个人）', payloadWith({}, {
      rules: [{ type: 'approval', entity: 'Quote', effect: { approverField: 'reviewer' } }],
    })],
    ['工作流的 approval_gate 点名角色', payloadWith({}, {
      workflows: [{ id: 'w', steps: [{ type: 'approval_gate', approverRoles: ['owner'] }] }],
    })],
    ['角色那一侧被单独授了 transitions', payloadWith({}, {
      roles: { defaultRole: 'quote', roles: { quote: { access: '*' }, owner: { transitions: ['approve'] } } },
    })],
  ];
  for (const [why, payload] of silent) {
    assert.deepEqual(approvalDeciderUnnamed(REQUEST, payload), [], why);
  }
});

test('空数组和空串不算说了 —— 服务端写明空的 approverRoles 放行任何人', () => {
  for (const payload of [
    payloadWith({ allowedRoles: [] }),
    payloadWith({ allowedRoles: [''] }),
    payloadWith({ ownerOnly: false }),
    payloadWith({}, { rules: [{ type: 'approval', effect: { approverRoles: [] } }] }),
    payloadWith({}, { rules: [{ type: 'approval', effect: { approverField: '' } }] }),
  ]) {
    assert.equal(approvalDeciderUnnamed(REQUEST, payload).length, 1);
  }
});

test('只要有一条审批边说清了,就不再报整份 —— 这一条判的是「一条都没有」', () => {
  const payload = payloadWith({});
  payload.entities[0].fields[1].transitions.push({
    from: '已复核', to: '已批准', label: '老板批准', allowedRoles: ['owner'],
  });
  assert.deepEqual(
    approvalDeciderUnnamed(REQUEST, payload),
    [],
    '作者已经在用这个词了,剩下那条是漏写而不是不知道 —— 留给它兄弟和评审',
  );
});

test('请求没提审批时一个字都不说 —— 收窄全在请求那一侧', () => {
  // 417 个出厂包里 116 包有审批决定步骤、115 包没指定审批人。只看载荷就是 27.8% 的墙纸。
  for (const request of ['做一个报价管理系统。', '', undefined]) {
    assert.deepEqual(approvalDeciderUnnamed(request, payloadWith({})), []);
  }
});

test('载荷里根本没有审批状态时让兄弟那条去报,不重复说同一件事', () => {
  const payload = payloadWith({});
  payload.entities[0].fields[1].options = ['草稿', '已发送'];
  payload.entities[0].fields[1].transitions = [{ from: '草稿', to: '已发送', label: '发送' }];
  assert.deepEqual(approvalDeciderUnnamed(REQUEST, payload), []);
});

test('「待审批」这类送审状态不是签字,不算审批决定边', () => {
  const payload = payloadWith({});
  payload.entities[0].fields[1].options = ['草稿', '待复核'];
  payload.entities[0].fields[1].transitions = [{ from: '草稿', to: '待复核', label: '提交复核' }];
  assert.deepEqual(approvalDeciderUnnamed(REQUEST, payload), []);
});

test('形状缺失时不炸', () => {
  for (const payload of [undefined, null, {}, { entities: 'x' }, { entities: [null] }]) {
    assert.deepEqual(approvalDeciderUnnamed(REQUEST, payload), []);
  }
});
