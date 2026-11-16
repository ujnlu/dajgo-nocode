import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

import { prdAccessRoles, prdEvalAccess } from '../scripts/prd-prose.mjs';
import { appTsx } from '../scripts/render-app.mjs';
import { declareEvalAccess } from '../scripts/scaffold.mjs';
import { scratchDir } from './paths.mjs';

// 冻结请求逐字印着评测账号,产品却只认合成凭据。
//
// `prdAccessRoles` 读对了那张表(见 prd-eval-delivery-protocol-heading.test.mjs),而它唯一的
// 生产消费者在 `prd-payload --draft` 那条分支上。一份 `brief` 命中行业 pack 的交付走的是
// `brief → scaffold` 主线,从不经过那条分支,于是交付契约的 `app.evalAccess` 是 null,
// `domain-plan.mjs` 的 `evalAccess()` 落到合成分支:identifier = 角色 id、口令是契约摘要的函数。
// 实测结果是冻结凭据在 API 层拿 `UNAUTHORIZED`、在 UI 层看到「这个登录标识和口令不匹配任何
// 评测账号」,而能登进去的是一串没人被告知过的合成串。
//
// 三条断言,一条一个缺口:
//   1. 读侧到写侧的那一次形状转换有且只有一份(`prdEvalAccess`),两条分支共用。
//   2. 主线在把交付契约交给渲染之前,把请求声明的那扇门写进 `app.evalAccess`。
//   3. 请求没有声明时一个字都不写 —— 合成那条路必须原样保留。
//
// 全部从声明推导:下面的请求文本是这一族 PRD 的**形状**,断言读的是它自己写下的标识、口令和
// 入口,没有任何一个账号、行业名或路径字面量进到实现里。
const DECLARED = `# 数字纪念馆

## 3. 核心对象与关系
逝者：姓名、生辰、简介

## 评测交付协议（非业务需求）
以下账号仅用于确定性评测。

登录入口：\`/admin/login\`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 管理员 | \`eval.admin@memorial.example.test\` | \`EvalOnly!2026\` | \`纪念馆管理仪表盘\` | 逝者、照片 |
`;

const SILENT = `# 社区菜园

## 3. 核心对象与关系
菜畦：编号、面积、认养人

## 5. 角色与访问
- 管理员：维护菜畦与认养记录。
`;

/** 一个刚 scaffold 完的应用根:交付契约在盘上,门还没人声明。 */
async function appRootWith(contract, request) {
  const root = await scratchDir('nocode-mainline-door-');
  const appRoot = path.join(root, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  // `recompileFromContract` 重写的那几个文件的落点 —— 一次真的 scaffold 之后它们都在。
  for (const dir of ['server/manus-domain', 'client/src', 'client/src/pages/views']) {
    await mkdir(path.join(appRoot, dir), { recursive: true });
  }
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  await writeFile(
    path.join(appRoot, 'industry/final-app-definition.json'),
    `${JSON.stringify(contract, null, 2)}\n`,
  );
  return { root, appRoot };
}

const packContract = () => ({
  audience: 'toc',
  app: {
    name: '数字纪念馆',
    locale: 'zh-CN',
    roles: { defaultRole: 'visitor', roles: { visitor: { label: '访客' }, admin: { label: '管理员' } } },
    entities: [{ name: 'MemorialDeceased', label: '逝者', fields: [{ name: 'fullName', label: '姓名', type: 'text' }] }],
    views: [{ id: 'home', path: '/home', title: '首页' }],
  },
});

test('the declared-door reader is one function, and both branches read it', () => {
  const door = prdEvalAccess(DECLARED);
  assert.ok(door, 'the request states an access table, so there is a door to declare');
  const [role] = prdAccessRoles(DECLARED);
  assert.equal(door.passcode, role.passcode, 'the passcode is the one the table prints');
  assert.deepEqual(
    door.accounts,
    [{ identifier: role.identifier, role: role.id }],
    'one account per row, in the shape `domain-plan.mjs`\'s author branch accepts',
  );
  assert.ok(
    door.loginPath && door.loginPath.startsWith('/'),
    'the entry the request names has to survive the read, or the door is at an address '
    + 'nobody was given',
  );
});

test('a request that declares no access table declares no door', () => {
  assert.equal(
    prdEvalAccess(SILENT), null,
    'a product nobody wrote credentials for must keep the synthesized door — this is the '
    + 'backward-compatible half',
  );
});

test('the mainline writes the declared door onto the delivery contract', async () => {
  const { root, appRoot } = await appRootWith(packContract(), DECLARED);
  const report = await declareEvalAccess(root, appRoot);
  assert.ok(report, 'the request declares a door, so the mainline has something to report');
  assert.equal(report.status, 'ok', JSON.stringify(report));

  const written = JSON.parse(
    await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'),
  );
  const door = written.app.evalAccess;
  const [role] = prdAccessRoles(DECLARED);
  assert.ok(
    door,
    'app.evalAccess is still absent, so `domain-plan.mjs` will synthesize `identifier = '
    + 'role id` and the credentials the request printed will be refused',
  );
  assert.equal(door.passcode, role.passcode);
  assert.deepEqual(door.accounts, [{ identifier: role.identifier, role: role.id }]);
  assert.equal(door.loginPath, report.loginPath);
});

test('an account naming a role the contract does not declare is not written', async () => {
  const contract = packContract();
  contract.app.roles = { defaultRole: 'visitor', roles: { visitor: { label: '访客' } } };
  const { root, appRoot } = await appRootWith(contract, DECLARED);
  const report = await declareEvalAccess(root, appRoot);
  const written = JSON.parse(
    await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'),
  );
  assert.equal(
    written.app.evalAccess, undefined,
    'an identifier bound to a role nobody declares is a door onto nothing — '
    + '`domain-plan.mjs` filters it out and the product would ship a door with no accounts',
  );
  assert.equal(report?.status, 'unmatched-roles', JSON.stringify(report));
});

test('a request with no access table leaves the contract byte-for-byte alone', async () => {
  const { root, appRoot } = await appRootWith(packContract(), SILENT);
  const before = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8');
  const report = await declareEvalAccess(root, appRoot);
  assert.equal(report, null, 'nothing declared, nothing said');
  assert.equal(
    await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'),
    before,
    'the synthesized-door path must be untouched for every product that states no accounts',
  );
});

test('a contract that already carries a door is left to its author', async () => {
  const contract = packContract();
  contract.app.evalAccess = { passcode: 'authored', accounts: [{ identifier: 'someone', role: 'admin' }] };
  const { root, appRoot } = await appRootWith(contract, DECLARED);
  const before = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8');
  const report = await declareEvalAccess(root, appRoot);
  assert.equal(
    await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'),
    before,
    'the draft branch writes `evalAccess` into the payload itself; overwriting it here '
    + 'would be the same semantics implemented twice and fighting itself',
  );
  assert.equal(report?.status, 'already-declared', JSON.stringify(report));
});

// 入口路径:不能只是 `/sign-in` 能用。
//
// `isSignInPath` 认三种拼法(`/sign-in`、`/login`、`/log-in`)加上**页面路由自己的命名空间**
// 前缀 —— 一个 `/office/overview` 的控制台因此答得出 `/office/login`。而这一族请求把入口写成
// `登录入口：/admin/login`,产品没有任何一页在 `/admin/` 下面,于是那条前缀不在命名空间集合里,
// 分支落到 Shell,门在一个没人被告知的地址上。
//
// 修的是命名空间的来源:契约声明的入口路径也算一个命名空间。断言读的是契约自己写下的那条路径,
// 不含任何字面量。
function signInPredicate(contract) {
  const rendered = appTsx(contract, 'toc');
  const source = rendered.slice(
    rendered.indexOf('const SIGN_IN_PATHS'), rendered.indexOf('function signInDestination'),
  );
  const context = vm.createContext({});
  vm.runInContext(stripTypeScriptTypes(source), context);
  return context.isSignInPath;
}

test('the entry the request names is a path the door answers', () => {
  const door = prdEvalAccess(DECLARED);
  const declared = door.loginPath;
  const namespace = declared.slice(0, declared.lastIndexOf('/'));

  const withoutDoor = signInPredicate({
    app: { name: 'X', locale: 'zh-CN' }, views: [{ id: 'home', route: '/home' }],
  });
  assert.equal(
    withoutDoor(declared), false,
    'nothing declared the entry, so this path is not a door — that is the state this fix '
    + 'starts from and the control for the assertion below',
  );

  const withDoor = signInPredicate({
    app: { name: 'X', locale: 'zh-CN', evalAccess: { loginPath: declared } },
    views: [{ id: 'home', route: '/home' }],
  });
  assert.equal(
    withDoor(declared), true,
    `the contract declares \`${declared}\` as its entry and the door must answer there`,
  );
  assert.equal(
    withDoor(`${namespace}/sign-in`), true,
    'the declared namespace answers every spelling of the door, the same way a declared '
    + 'route namespace already does',
  );
  assert.equal(
    withDoor(`${namespace}/anything-else`), false,
    'declaring an entry opens a door, not a namespace of doors',
  );
  assert.equal(withDoor('/sign-in'), true, 'the canonical spelling never stops working');
});
