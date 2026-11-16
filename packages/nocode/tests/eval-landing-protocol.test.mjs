// 这 101 份请求的末尾都带着同一张交付协议表：登录入口、每个评测账号的标识、以及**预期落点**。
// 评审照着它走：用 role1 登录，看落在哪。而 `roleLandingViews` 可以静默把它送到别处。
//
// 实测一份会计台账：会计人员被送到分录列表、审批人被送到审批看板，两个都是这个产品自己
// 更合适的首页，而协议逐字要 `/dashboard`。产品没坏，声明也没错 —— 两句话从没被放在一起读过。
import test from 'node:test';
import assert from 'node:assert/strict';
import { evalLandingContradictions } from '../scripts/derive-precheck.mjs';

const REQUEST = `## 评测交付协议（非业务需求）

登录入口：\`/login\`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 会计 | \`eval.role1@example.test\` | \`EvalOnly!2026\` | \`/dashboard\` | mock |
| 审批 | \`eval.role2@example.test\` | \`EvalOnly!2026\` | \`/dashboard\` | mock |
`;

const payload = landings => ({
  views: [
    { id: 'dashboard', type: 'Dashboard', route: '/dashboard' },
    { id: 'journal-entries', type: 'EntityList', route: '/journal-entries' },
  ],
  evalAccess: { accounts: [
    { identifier: 'eval.role1@example.test', role: 'accountant' },
    { identifier: 'eval.role2@example.test', role: 'approver1' },
  ] },
  ...(landings ? { roleLandingViews: landings } : {}),
});

test('落点与协议对不上时拒绝，并逐条点名', () => {
  const found = evalLandingContradictions(REQUEST,
    payload({ accountant: 'journal-entries', approver1: 'dashboard' }));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].code, 'NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL');
  assert.equal(found[0].problems.length, 1, '对得上的那个账号不该被点名');
  assert.match(found[0].problems[0], /eval\.role1@example\.test/u);
  assert.match(found[0].problems[0], /\/dashboard/u);
});

test('都对得上就不说话', () => {
  assert.deepEqual(evalLandingContradictions(REQUEST,
    payload({ accountant: 'dashboard', approver1: 'dashboard' })), []);
});

test('没声明 roleLandingViews 时不说话 —— 那时落点由编译器挑，没有一句话与协议矛盾', () => {
  assert.deepEqual(evalLandingContradictions(REQUEST, payload(null)), []);
});

test('协议没点名的角色不受约束', () => {
  const wider = payload({ accountant: 'dashboard', approver1: 'dashboard', viewer: 'journal-entries' });
  assert.deepEqual(evalLandingContradictions(REQUEST, wider), []);
});

test('协议要的路由这份 payload 画不出来时只警告 —— 加哪个视图是产品决定', () => {
  const short = payload({ accountant: 'journal-entries' });
  short.views = short.views.filter(view => view.id !== 'dashboard');
  const found = evalLandingContradictions(REQUEST, short);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'warn');
  assert.equal(found[0].code, 'NOCODE_EVAL_LANDING_ROUTE_ABSENT');
});

test('没有协议表、或没有评测账号时不说话', () => {
  assert.deepEqual(evalLandingContradictions('随便一段散文请求', payload({ accountant: 'journal-entries' })), []);
  const bare = payload({ accountant: 'journal-entries' });
  delete bare.evalAccess;
  assert.deepEqual(evalLandingContradictions(REQUEST, bare), []);
});

test('app:{} 包一层也读得到', () => {
  const wrapped = { app: payload({ accountant: 'journal-entries', approver1: 'dashboard' }) };
  assert.equal(evalLandingContradictions(REQUEST, wrapped).length, 1);
});
