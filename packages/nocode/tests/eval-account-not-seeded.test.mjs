// 协议表点名的评测标识，登得进去吗。
//
// 评审是照请求末尾那张交付协议表逐个登进去的。而 `domain-plan.mjs` 的 `evalAccess()` 是白名单
// 投影：`accounts` 一行都不剩时，它编出一套**按角色命名**的默认账号加一个**随机口令**。于是
// 载荷不写 `evalAccess`、或者写成了别的标识，静态门全绿、verify / smoke / judge 也全绿（它们走
// persona 头，从不碰登录页），而协议表上的每一个标识在登录页都是 401。
//
// 实测一份交付因此拿了 D0=0.1 —— D0 是乘数，这一份的其余得分被乘掉九成：「协议指定的唯一评测
// 账号无法登录；即使用交付 README 的 owner 账号绕行，/bills、/reminders、/calendar 三个黄金
// 流程入口仍全部 404」。
//
// 和已有两道门都不重叠：
//   `NOCODE_EVAL_ACCESS_SHAPE`               写错形状被逐键重建时丢掉，只在 accounts 非空时可见
//   `NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL` 登进去了但落点不对
//   这一道                                    根本没写，或写成协议没点名的标识
import assert from 'node:assert/strict';
import test from 'node:test';

import { evalAccountsUnreachable } from '../scripts/derive-precheck.mjs';

const REQUEST = [
  '## 评测交付协议（非业务需求）',
  '',
  '登录入口：`/login`',
  '',
  '| 角色 | 登录标识 | 密码 | 预期落点 |',
  '|---|---|---|---|',
  '| 记账 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` |',
  '| 审批 | `eval.role2@example.test` | `EvalOnly!2026` | `/dashboard` |',
].join('\n');

const withAccounts = (...identifiers) => ({
  views: [{ id: 'dashboard', type: 'Dashboard', route: '/dashboard' }],
  evalAccess: {
    passcode: 'EvalOnly!2026',
    accounts: identifiers.map(identifier => ({ identifier, role: 'clerk' })),
  },
});

test('一个 evalAccess 都没写就拦下,并点名协议表上的每个标识', () => {
  const found = evalAccountsUnreachable(REQUEST, { views: [] });
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block', '登不进去时 D0 判死,而 D0 是乘数 —— 不能只是 warn');
  assert.equal(found[0].code, 'NOCODE_EVAL_ACCOUNT_NOT_SEEDED');
  assert.deepEqual(found[0].missing,
    ['eval.role1@example.test', 'eval.role2@example.test']);
  assert.match(found[0].detail, /随机口令/u, '要说清编译器会拿什么顶上,否则作者以为是自己漏配');
  assert.match(found[0].detail, /persona/u, 'verify / smoke / judge 全绿这件事必须写出来');
});

test('声明的标识和协议表对不上时,只点名对不上的那些', () => {
  const found = evalAccountsUnreachable(REQUEST,
    withAccounts('owner@example.test', 'eval.role2@example.test'));
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['eval.role1@example.test'],
    'role2 已经声明了,不该被点名');
  assert.match(found[0].detail, /owner@example\.test/u,
    '要把作者实际写的那个标识回读出来,他才看得出差在哪');
});

test('协议表上的都声明了就不说话,多声明的不算错', () => {
  assert.deepEqual(
    evalAccountsUnreachable(REQUEST,
      withAccounts('eval.role1@example.test', 'eval.role2@example.test', 'owner@example.test')),
    [],
  );
});

test('请求里没有协议表时一个字都不说', () => {
  // 实测 11 份请求里 3 份不带这张表。没有表就没有「协议要求」可违反 —— 这时候还开口就是墙纸。
  assert.deepEqual(evalAccountsUnreachable('随便做个进销存系统', { views: [] }), []);
  assert.deepEqual(evalAccountsUnreachable('', { views: [] }), []);
  assert.deepEqual(evalAccountsUnreachable(undefined, undefined), []);
});

test('标识两侧的空白不算差异', () => {
  assert.deepEqual(
    evalAccountsUnreachable(REQUEST,
      withAccounts(' eval.role1@example.test ', 'eval.role2@example.test')),
    [],
  );
});
