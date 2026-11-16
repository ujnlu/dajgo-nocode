// `smoke` 调了三个不存在的函数,于是回执恒为 0。这里把那三个函数钉住,
// 包括它们**证不出来**的那几种情况 —— 一个恒为真的探针只是把 disqualified 换成假绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizationProbePlan, bankableProbes, readGrantKind, runAuthorizationProbes,
} from '../scripts/lib/receipt-prober.mjs';

const definition = { app: { roles: { defaultRole: 'reporter', roles: {
  admin: { label: 'A', access: '*' },
  security: { label: 'S', entities: { Incident: { read: true }, AuditEntry: { read: true } } },
  assignee: { label: 'G', entities: { Incident: { read: 'record.assignee == user.subjectId' } } },
} } } };

const ledger = { requirements: [
  { id: 'r1', state: 'needs-ai', family: 'authorization', contractKeys: ['view:x', 'entity:Incident'] },
  { id: 'r2', state: 'needs-ai', family: 'authorization', contractKeys: ['entity:Incident'] },
  { id: 'r3', state: 'needs-ai', family: 'workflow', contractKeys: ['entity:Incident'] },
  { id: 'r4', state: 'proved', family: 'authorization', contractKeys: ['entity:AuditEntry'] },
  { id: 'r5', state: 'needs-ai', family: 'authorization', contractKeys: ['entity:AuditEntry'] },
] };

test('read 授权归三档 —— 按行限定既不是开也不是无', () => {
  const roles = definition.app.roles.roles;
  assert.equal(readGrantKind(roles.admin, 'Incident'), 'open');
  assert.equal(readGrantKind(roles.security, 'Incident'), 'open');
  assert.equal(readGrantKind(roles.assignee, 'Incident'), 'scoped');
  assert.equal(readGrantKind(roles.assignee, 'AuditEntry'), 'absent');
});

test('只探 needs-ai 的 authorization，一个实体一次，多条需求共用', () => {
  const plan = authorizationProbePlan(ledger, definition, { totalDoor: true });
  assert.deepEqual(plan.map(row => row.entity), ['Incident', 'AuditEntry']);
  assert.deepEqual(plan[0].requirementIds, ['r1', 'r2']);   // r3 是 workflow，不在这一族
  assert.deepEqual(plan[1].requirementIds, ['r5']);          // r4 已 proved，不再证
  assert.equal(plan[0].granted, 'admin');
  assert.equal(plan[0].refused, null);                       // 没有角色被拒 Incident
  assert.equal(plan[0].anonymous, true);
  assert.equal(plan[1].refused, 'assignee');                 // AuditEntry 上它一条授权都没有
  assert.equal(plan[1].anonymous, false);
});

test('没有整体门时，凑不出被拒一方的实体不进计划', () => {
  const plan = authorizationProbePlan(ledger, definition, { totalDoor: false });
  assert.deepEqual(plan.map(row => row.entity), ['AuditEntry']);
});

// --- 跑起来 ---------------------------------------------------------------
const credentials = { passcode: 'p', byRole: new Map([['admin', 'a@t'], ['assignee', 'g@t']]) };
const ok = rows => ({ text: async () => JSON.stringify({ result: { data: { json: rows } } }) });
const denied = () => ({ text: async () => JSON.stringify({ error: { json: { data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }) });
const ROLE_OF = new Map([['a@t', 'admin'], ['g@t', 'assignee']]);
const json = payload => ({ text: async () => JSON.stringify({ result: { data: { json: payload } } }) });

// 一台会说「这个请求是谁」的服务器。
//
// 从前这个 stub 对每一个非登录地址都答同一件事,于是「被授权的一方」和「被拒的一方」在
// 测试里也从来没有真的分开过 —— 而产品上正是这一点出的事:换不到票的那一臂退回成一个
// 不带凭证的请求,答复照旧,泄漏却被记在一个从未发出过请求的角色名下。
function stub(answer) {
  const calls = [];
  return { calls, impl: async (address, init) => {
    calls.push({ address, token: init?.headers?.authorization ?? null,
      persona: init?.headers?.['x-manus-test-persona'] ?? null });
    if (address.includes('evalSignIn')) {
      const identifier = JSON.parse(init.body).json.identifier;
      return json({ role: ROLE_OF.get(identifier) ?? null, session: `jwt-${identifier}` });
    }
    if (address.includes('manusDomain.actor')) {
      const ticket = String(init?.headers?.authorization ?? '').replace('Bearer jwt-', '');
      const persona = String(init?.headers?.['x-manus-test-persona'] ?? '').split(':')[1] ?? '';
      return json({ role: ROLE_OF.get(ticket) ?? persona ?? null });
    }
    return answer(address, init);
  } };
}

test('被授权的读到行、被拒的答 401 —— 两张回执都在，才写台账', async () => {
  const { impl, calls } = stub((_, init) => (init?.headers?.authorization ? ok([{ id: 1 }, { id: 2 }]) : denied()));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: null, anonymous: true, requirementIds: ['r1', 'r2'] }],
    { url: 'http://127.0.0.1:1/', credentials, fetchImpl: impl },
  );
  assert.deepEqual(rows[0].receipts, ['allowed', 'denied']);
  assert.equal(rows[0].leak, undefined);
  assert.deepEqual(bankableProbes(rows), [
    { requirementId: 'r1', receipts: ['allowed', 'denied'] },
    { requirementId: 'r2', receipts: ['allowed', 'denied'] },
  ]);
  assert.ok(calls.some(call => call.token === 'Bearer jwt-a@t'), '换到票才读');
  assert.ok(calls.some(call => call.token === null), '匿名那一次不带票');
});

test('反验一：两次都 allowed —— 一个没实现授权的产品，一条都不许写', async () => {
  const { impl } = stub(() => ok([{ id: 1 }]));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: 'assignee', anonymous: false, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials, fetchImpl: impl },
  );
  assert.equal(rows[0].leak, true);
  assert.match(rows[0].why, /assignee/u);
  assert.deepEqual(bankableProbes(rows), []);
});

test('反验二：500 不是拒绝 —— 崩掉的服务端不证明授权在工作', async () => {
  const crash = () => ({ text: async () => JSON.stringify({ error: { json: { data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 } } } }) });
  const { impl } = stub((_, init) => (init?.headers?.authorization ? ok([{ id: 1 }]) : crash()));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: null, anonymous: true, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials, fetchImpl: impl },
  );
  assert.deepEqual(rows[0].receipts, ['allowed']);
  assert.deepEqual(bankableProbes(rows), []);
  assert.match(rows[0].why, /401\/403/u);
});

test('反验三：网络不通不是回执', async () => {
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: null, anonymous: true, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials, fetchImpl: async () => { throw new Error('ECONNREFUSED'); } },
  );
  assert.deepEqual(rows[0].receipts, []);
  assert.deepEqual(bankableProbes(rows), []);
});


// —— 绑不上的一臂不发请求 ————————————————————————————————————————————————
//
// 实测在一份 HRMS 上:smoke 报 `Employee: interviewer 读到了 1 行,而契约没有授予它 read`,
// 而 `interviewer` 从头到尾没有发出过一次请求 —— 它换不到票,那一臂于是退回成一个不带凭证的
// 请求,而那种请求在一扇 `elevated` 的门后面拿到的是 `localDemoRole` 的权限(`router.ts` 的
// `actorFor` 最后一支),照旧读得到行。一条指向角色的泄漏,量的是另一个身份。
test('被拒的一方绑不上 —— 不报泄漏,也不入账,而是说出它绑不上', async () => {
  const { impl, calls } = stub(() => ok([{ id: 1 }]));   // 不带凭证的读照旧答行,和那份 HRMS 一样
  const rows = await runAuthorizationProbes(
    [{ entity: 'Employee', granted: 'admin', refused: 'interviewer', anonymous: false, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials, fetchImpl: impl },
  );
  assert.equal(rows[0].leak, undefined, '从未发出过请求的角色不该被指为泄漏');
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /interviewer/u);
  assert.match(rows[0].why, /没有账号/u);
  assert.deepEqual(bankableProbes(rows), []);
  assert.ok(!calls.some(call => call.address.includes('manusDomain.list')),
    '一臂绑不上时,两臂都不发 —— 发了也只是拿另一个身份的答复');
});

test('被授权的一方绑不上 —— 同样不入账:`denied` 那半张会被记在没登录过的角色名下', async () => {
  const { impl } = stub((_, init) => (init?.headers?.authorization ? ok([{ id: 1 }]) : denied()));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Employee', granted: 'auditor', refused: null, anonymous: true, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials, fetchImpl: impl },
  );
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /auditor/u);
  assert.deepEqual(bankableProbes(rows), []);
});

test('服务端把请求读成别人 —— 换到了票也不算绑上', async () => {
  const { impl } = stub(() => ok([{ id: 1 }]));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: 'assignee', anonymous: false, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials,
      fetchImpl: async (address, init) => (address.includes('manusDomain.actor')
        ? { text: async () => JSON.stringify({ result: { data: { json: { role: 'visitor' } } } }) }
        : impl(address, init)) },
  );
  assert.deepEqual(rows[0].receipts, []);
  assert.match(rows[0].why, /visitor/u);
});

// 没有账号表的构建:服务端认老式 persona 头(`preview` 是 `npm run dev`,
// `MANUS_TEST_PERSONAS=1`),而这一支从前什么都不带 —— 两臂因此是同一个身份,
// 一个真的实现了授权的产品在这里也证不出来。
test('没有 evalAccess 时走 persona 头,两臂才真的是两个身份', async () => {
  const { impl, calls } = stub((_, init) => (String(init?.headers?.['x-manus-test-persona'] ?? '').includes('admin')
    ? ok([{ id: 1 }]) : denied()));
  const rows = await runAuthorizationProbes(
    [{ entity: 'Incident', granted: 'admin', refused: 'assignee', anonymous: false, requirementIds: ['r1'] }],
    { url: 'http://x/', credentials: null, fetchImpl: impl },
  );
  assert.deepEqual(rows[0].receipts, ['allowed', 'denied']);
  assert.deepEqual(bankableProbes(rows), [{ requirementId: 'r1', receipts: ['allowed', 'denied'] }]);
  assert.ok(calls.some(call => call.persona === 'persona-assignee:assignee'), '被拒的一臂也带了自己的身份');
});

// 计划这一头的同一件事:一个没有评测账号的角色发不出请求,而同一个实体上往往有第二个
// 同档的角色,它在协议表里有一行。
test('挑角色时,能登录的排前面', () => {
  const plan = authorizationProbePlan(ledger, definition, { totalDoor: true,
    credentials: { byRole: new Map([['security', 's@t'], ['assignee', 'g@t']]) } });
  assert.equal(plan[0].granted, 'security', 'admin 没有账号,而 security 有,两者对 Incident 都是 open');
});
