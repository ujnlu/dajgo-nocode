// 声明了 `effect.refuse` 的规则,服务端到底执不执行 —— 在这个探针之前没有任何阶段问过。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bankableInvariantProbes, counterexampleFor, invariantProbePlan, persistedEntities, runInvariantProbes,
} from '../scripts/lib/receipt-prober.mjs';

const persisted = new Set(['Incident']);

const incident = { name: 'Incident', fields: [
  { name: 'reportedAt', sourceType: 'datetime' },
  { name: 'refund', sourceType: 'currency' },
  { name: 'paid', sourceType: 'currency' },
  { name: 'note', sourceType: 'text' },
] };
const definition = { app: {
  entities: [incident],
  roles: { roles: { admin: { access: '*' }, reader: { entities: { Incident: { read: true } } } } },
  rules: { validation: {
    future: { type: 'validation', entity: 'Incident', effect: { refuse: 'record.reportedAt > $now' } },
    refund: { type: 'validation', entity: 'Incident', effect: { refuse: 'record.refund > record.paid' } },
    prose: { type: 'validation', entity: 'Incident', condition: '不许未来时间' },
    textual: { type: 'validation', entity: 'Incident', effect: { refuse: 'record.note > record.paid' } },
  } },
} };
const ledger = { requirements: [
  { id: 'i1', state: 'needs-ai', family: 'invariant', contractKeys: ['entity:Incident'] },
  { id: 'i2', state: 'proved', family: 'invariant', contractKeys: ['entity:Incident'] },
] };

test('反例从规则本身算出来，算不出来的一律不探', () => {
  const future = counterexampleFor(definition.app.rules.validation.future, incident);
  assert.ok(new Date(future.values.reportedAt).getTime() > Date.now());
  const refund = counterexampleFor(definition.app.rules.validation.refund, incident);
  assert.ok(refund.values.refund > refund.values.paid);
  assert.equal(counterexampleFor(definition.app.rules.validation.prose, incident), null);
  assert.equal(counterexampleFor(definition.app.rules.validation.textual, incident), null, '文本列不是数量');
  assert.equal(counterexampleFor({ effect: { refuse: 'record.missing > $now' } }, incident), null);
});

test('只拿被授予 create 的角色去撞，一条规则一次', () => {
  const plan = invariantProbePlan(ledger, definition);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].role, 'admin');
  assert.deepEqual(plan[0].requirementIds, ['i1']);
});

const credentials = { passcode: 'p', byRole: new Map([['admin', 'a@t']]) };
const reply = (status, body) => ({ status, text: async () => JSON.stringify(body) });
const session = { result: { data: { json: { session: 'jwt' } } } };
// 撞之前先绑,绑完还要核对 —— 一次不带凭证的写入答的是 `localDemoRole` 或者 401,而两者
// 都会被读成「这个身份写不了」,一句指向产品的话说的却是探针自己没带钥匙。
const stub = answer => async (address, init) => {
  if (address.includes('evalSignIn')) return reply(200, session);
  if (address.includes('manusDomain.actor')) {
    return reply(200, { result: { data: { json: {
      role: init?.headers?.authorization === 'Bearer jwt' ? 'admin' : 'visitor',
    } } } });
  }
  return answer();
};

test('400 才算数 —— 拒绝一次，回执一张', async () => {
  const rows = await runInvariantProbes(invariantProbePlan(ledger, definition), {
    url: 'http://x/', credentials,
    fetchImpl: stub(() => reply(400, { error: { json: { data: { code: 'BAD_REQUEST', httpStatus: 400 } } } })),
  });
  assert.deepEqual(rows[0].receipts, ['counterexample-refused']);
  assert.deepEqual(bankableInvariantProbes(rows, persisted),
    [{ requirementId: 'i1', receipts: ['counterexample-refused', 'success-persisted'] }]);
  assert.deepEqual(bankableInvariantProbes(rows, new Set()), [],
    '这一趟没有一条正常记录写进去,拒绝的那半张不足以证明不变量');
});

test('反验一：服务端收下了违规写入 —— 这是发现，不是证据', async () => {
  const rows = await runInvariantProbes(invariantProbePlan(ledger, definition), {
    url: 'http://x/', credentials,
    fetchImpl: stub(() => reply(200, { result: { data: { json: [{ id: 'new' }] } } })),
  });
  assert.equal(rows[0].accepted, true);
  assert.match(rows[0].why, /没有人执行它/u);
  assert.deepEqual(bankableInvariantProbes(rows, persisted), []);
});

test('反验二：403 与 500 都不是「规则在工作」', async () => {
  for (const [code, httpStatus] of [['FORBIDDEN', 403], ['INTERNAL_SERVER_ERROR', 500]]) {
    const rows = await runInvariantProbes(invariantProbePlan(ledger, definition), {
      url: 'http://x/', credentials,
      fetchImpl: stub(() => reply(httpStatus, { error: { json: { data: { code, httpStatus } } } })),
    });
    assert.deepEqual(rows[0].receipts, [], `${code} 不该入账`);
    assert.deepEqual(bankableInvariantProbes(rows, persisted), []);
  }
});

test('只有这一趟真的写进去又读回来的实体才算 success-persisted', () => {
  const persistedNow = persistedEntities([
    { kind: 'mutation', entity: 'Incident', status: 'pass' },
    { kind: 'mutation', entity: 'Employee', status: 'fail' },
    { kind: 'cross-context-persistence', entity: 'IncidentComment', status: 'pass' },
    { kind: 'signed-out', entity: 'AuditEntry', status: 'pass' },
    { kind: 'mutation', entity: 'Notification', status: 'skip' },
  ]);
  assert.deepEqual([...persistedNow].sort(), ['Incident', 'IncidentComment']);
});


test('绑不上就不撞 —— 报的是「没换到票」,不是「服务端不执行这条规则」', async () => {
  const posted = [];
  const rows = await runInvariantProbes(invariantProbePlan(ledger, definition), {
    url: 'http://x/',
    credentials: { passcode: 'p', byRole: new Map([['reader', 'r@t']]) },  // admin 没有账号
    fetchImpl: async (address) => {
      if (address.includes('manusDomain.create')) posted.push(address);
      return reply(200, { result: { data: { json: [{ id: 'new' }] } } });
    },
  });
  assert.deepEqual(rows[0].receipts, []);
  assert.equal(rows[0].accepted, undefined, '没撞过的规则不该被说成「服务端收下了违规写入」');
  assert.match(rows[0].why, /admin/u);
  assert.deepEqual(posted, [], '绑不上时一次写入都不发');
});
