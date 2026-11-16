import test from 'node:test';
import assert from 'node:assert/strict';
import { prdAccessRoles, prdEvalAccess, prdEvalLoginPath } from '../scripts/prd-prose.mjs';

// 访问契约的第二种写法:`- key: value`,而读的人只认 `|row|`。
//
// 这是同一条缺陷的第**五**次。前四次的记录在 `scaffold.mjs` 的 `declareEvalAccess` 注释里:
// 表读对了、转换只有一份、账号绑到契约声明的角色、入口地址也带上了 —— 四次修的都是**表格
// 那一支**。而一份请求可以不写表:
//
//   ## 评测访问契约
//
//   - access_mode: authenticated
//   - login_entry: /login
//   - role: 指定评测人员
//   - login_identifier: eval.admin@example.test
//   - password: EvalOnly!2026
//   - expected_landing: /dashboard
//
// 同一份契约的同样三件事(标识、口令、落点),换成了逐键一行。`CONTRACT_ROW` 要求整行以
// `|` 开头结尾,所以这一支一行都读不到:`prdAccessRoles` 返回 `[]`,`prdEvalAccess` 返回
// `null`,`declareEvalAccess` 无话可说,`domain-plan.mjs` 走合成分支,发出的是
// `identifier = <角色 id>` 加一个契约摘要派生的口令。于是审阅者照着请求打
// `eval.admin@…` / `EvalOnly!2026`,拿到的是拒绝 —— 门是好的,它答的是一把没人拿到的钥匙。
// 这正是 `declareEvalAccess` 注释里那份纪念馆交付的原话,只是那次的请求写的是表。
//
// 两条边界,这份测试同时钉住:
//
//   1. **表仍然是权威的。** `prd-eval-delivery-protocol-heading.test.mjs` 第 69–76 行记着
//      一次差点犯下的错:那份请求的 §9 里有一份**已被取代**的账号清单
//      (`- 管理员账号：legacy.admin@…`),把读法从「行」放宽成「逐行」会读到它,交付一扇
//      没人打得开的门。所以这一支只在表**一个账号都没读出来**时才开口。
//   2. **只认写下来的键名。** 判据是 `login_identifier` / `password` / `role` /
//      `expected_landing` 这几个 ascii 键,不是「一行里有个 @」。那份被取代的清单写的是
//      `管理员账号：`,它不在键表里,所以第 1 条之外还有第二道锁。

const KEY_VALUE = `# 内部管理台

## 评测访问契约

- access_mode: authenticated
- login_entry: /login
- role: 指定评测人员
- login_identifier: eval.admin@example.test
- password: EvalOnly!2026
- expected_landing: /dashboard（首页工作台）
- demo_data: 仅包含用于验收的 mock 数据
`;

// 表和被取代的清单同时在场 —— 边界 1 的形状。
const TABLE_WINS = `# 数字纪念馆

## 9. 验收场景与评测入口

**评测专用测试账号**（仅用于评测交付）
- 管理员账号：legacy.admin@example.com
- 密码：LegacyOnly!1999

## 评测交付协议（非业务需求）

登录入口：\`/admin/login\`

| 角色 | 登录标识 | 密码 | 预期落点 |
|---|---|---|---|
| 管理员 | \`eval.admin@memorial.example.test\` | \`EvalOnly!2026\` | \`管理仪表盘\` |
`;

// 只有被取代的中文清单,没有表也没有 ascii 键 —— 边界 2 的形状。
const CHINESE_LIST_ONLY = `# 数字纪念馆

## 评测访问契约

**评测专用测试账号**
- 管理员账号：legacy.admin@example.com
- 密码：LegacyOnly!1999
`;

test('逐键一行的访问契约被读出来 —— 标识、口令、落点三件事都在', () => {
  const roles = prdAccessRoles(KEY_VALUE);
  assert.equal(
    roles.length, 1,
    `逐键写法读到 ${roles.length} 个账号;读不到就意味着门被合成,请求印的凭据被拒`,
  );
  const [role] = roles;
  assert.equal(role.identifier, 'eval.admin@example.test');
  assert.equal(role.passcode, 'EvalOnly!2026', '口令是服务端要比的那一项');
  assert.ok(role.landing, '落点是这个角色必须打开的那一页');
  // `eval.` 前缀去掉后的本地部分就是角色 id,与表格分支同一条规则。
  assert.equal(role.id, 'admin');
});

test('逐键写法一路走到 prdEvalAccess —— 转换仍然只有一份', () => {
  const door = prdEvalAccess(KEY_VALUE);
  assert.ok(door, 'prdEvalAccess 返回 null,合成分支会发出另一把钥匙');
  assert.equal(door.passcode, 'EvalOnly!2026');
  assert.deepEqual(door.accounts, [{ identifier: 'eval.admin@example.test', role: 'admin' }]);
  assert.equal(door.loginPath, '/login', '门要装在请求给出的那个地址上');
});

test('`login_entry:` 也是登录入口的一种拼法', () => {
  assert.equal(prdEvalLoginPath(KEY_VALUE), '/login');
});

test('边界 1:表在场时表是权威的,不许读到被取代的那份清单', () => {
  const roles = prdAccessRoles(TABLE_WINS);
  assert.equal(roles.length, 1);
  assert.equal(roles[0].identifier, 'eval.admin@memorial.example.test');
  assert.ok(
    !roles.some(role => role.identifier.startsWith('legacy.')),
    '读到了 §9 里被取代的清单 —— 那是一扇没人打得开的门',
  );
});

test('边界 2:没有表也没有 ascii 键时,一份中文清单不算声明', () => {
  assert.deepEqual(prdAccessRoles(CHINESE_LIST_ONLY), []);
  assert.equal(prdEvalAccess(CHINESE_LIST_ONLY), null);
});
