// 「Lavador 和 Dueño 需通过 PIN 访问」是一扇门,不是一个实体的读授权:读探针凑不出它,
// 而 evalSignIn 对错口令真的答 401。门探针用同一个账号换两次票:对的放行,错的拒绝。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bankableProbes, doorProbePlan, runDoorProbes } from '../scripts/lib/receipt-prober.mjs';

const ledger = { requirements: [
  { id: 'r-pin', state: 'needs-ai', family: 'authorization', contractKeys: ['auth:primary', 'role:lavador'],
    text: '**权限**：Lavador 和 Dueño 需通过 PIN 访问；客户无需 PIN' },
  { id: 'r-field', state: 'needs-ai', family: 'authorization', contractKeys: ['entity:Vehicle'],
    text: '保安只能改临时备注' },
  { id: 'r-proved', state: 'proved', family: 'authorization', contractKeys: ['auth:primary'], text: '需通过密码登录' },
] };
const credentials = { passcode: 'EvalOnly!2026', byRole: new Map([['dueno', 'eval.role1@example.test']]), passcodeByRole: new Map([['dueno', 'EvalOnly!2026']]) };
const fetchFor = behaviour => async (address, init) => {
  const body = JSON.parse(init.body).json;
  const kind = behaviour(body);
  if (kind === 'allowed') return { status: 200, text: async () => JSON.stringify({ result: { data: { json: { session: 'tok', role: 'dueno' } } } }) };
  if (kind === 'denied') return { status: 401, text: async () => JSON.stringify({ error: { json: { message: 'no', code: -32001, data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }) };
  if (kind === 'crash') return { status: 500, text: async () => 'boom' };
  throw new Error('ECONNREFUSED');
};

test('只有带 auth:primary 且说到口令/登录的 needs-ai 授权句进门探针', () => {
  assert.deepEqual(doorProbePlan(ledger), [{ kind: 'door', requirementIds: ['r-pin'] }]);
  assert.deepEqual(doorProbePlan({ requirements: [] }), []);
});

test('对的口令换到票、错的被 401 —— 两张回执都在,才入账', async () => {
  const rows = await runDoorProbes(doorProbePlan(ledger), {
    url: 'http://x', credentials, fetchImpl: fetchFor(body => body.passcode === 'EvalOnly!2026' ? 'allowed' : 'denied'),
  });
  assert.deepEqual([...rows[0].receipts].sort(), ['allowed', 'denied']);
  assert.deepEqual(bankableProbes(rows), [{ requirementId: 'r-pin', receipts: rows[0].receipts }]);
});

test('反验:错口令也放行是泄漏,一条都不写', async () => {
  const rows = await runDoorProbes(doorProbePlan(ledger), { url: 'http://x', credentials, fetchImpl: fetchFor(() => 'allowed') });
  assert.equal(rows[0].leak, true);
  assert.deepEqual(bankableProbes(rows), []);
});

test('反验:500 与网络不通都不是拒绝', async () => {
  for (const behaviour of [body => (body.passcode === 'EvalOnly!2026' ? 'allowed' : 'crash'), () => 'down']) {
    const rows = await runDoorProbes(doorProbePlan(ledger), { url: 'http://x', credentials, fetchImpl: fetchFor(behaviour) });
    assert.deepEqual(bankableProbes(rows), [], rows[0].why);
  }
});

test('没有评测账号时不探,也不假装探过', async () => {
  const rows = await runDoorProbes(doorProbePlan(ledger), { url: 'http://x', credentials: null, fetchImpl: fetchFor(() => 'allowed') });
  assert.deepEqual(rows[0].receipts, []);
  assert.deepEqual(bankableProbes(rows), []);
});
