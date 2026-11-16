import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 谁登录进来、他是什么角色，两件事都存在 `users` 这一行里，而两个数据库适配器对
// 「调用方没送来的列该怎么办」给了相反的答案。MySQL 版（`templates/web-db-user/server/db.ts`）
// 是「undefined 就不碰」；local-sqlite 版 —— nocode 生成的每个应用都用它 —— 曾经把每一列
// 无条件写成 `excluded.<列>`。而 `authenticateRequest` 在每个已登录请求末尾都调一次
// `upsertUser({ openId, lastSignedIn })` 只为盖时间戳，于是登录那一刻写进去的
// name/email/loginMethod 在下一个请求全成 NULL，role 被 `?? 'user'` 重置。
//
// 读出来还有第二道：`getUserByOpenId` 曾经 `row.role === 'admin' ? 'admin' : 'user'`，
// 把契约角色夹回两个平台值 —— 而 `resolveActorRole` 本来就支持契约角色直通。
// 两处都修了，这里跑的是真的 SQL 和真的 `resolveActorRole`，不是读源码。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server');

// 出货源码带路径别名与无扩展名的相对导入，按仓库既有做法（见 `state-machine-selection.test.mjs`）
// 拷到临时目录、补上扩展名再跑同一个函数。
async function loadAdapter() {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-identity-'));
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  await mkdir(path.join(root, 'manus-domain'), { recursive: true });
  // `database.ts` 是按 `DATABASE_PROVIDER` 选后端的门面；`sql-dialect.ts`(方言翻译)与
  // `sql-bridge.ts`(异步驱动的同步桥)是它的静态依赖。这里跑的是默认的 local-sqlite,
  // 那两个文件里没有一行会执行 —— 但 import 要解析得开,所以一起拷。
  for (const name of ['database.ts', 'sql-dialect.ts', 'sql-bridge.ts', 'mysql-schema.ts', 'actor-role.ts']) {
    await copyFile(path.join(ADAPTER, 'manus-domain', name), path.join(root, 'manus-domain', name));
  }
  const text = await readFile(path.join(ADAPTER, 'db.ts'), 'utf8');
  await writeFile(path.join(root, 'db.ts'), text.replace("from './manus-domain/database'", "from './manus-domain/database.ts'"));
  // 库落在临时目录里，且 `database.ts` 在 VITEST 下开 `:memory:` —— 跑测试不写仓库。
  process.env.VITEST = '1';
  process.env.APP_DATA_DIR = path.join(root, '.data');
  const db = await import(path.join(root, 'db.ts'));
  const actorRole = await import(path.join(root, 'manus-domain/actor-role.ts'));
  return { db, actorRole };
}

const { db, actorRole } = await loadAdapter();

// 每个用例一个 openId：这张表是进程内共用的一个 `:memory:` 库。
const signIn = async (openId, extra = {}) => db.upsertUser({
  openId, name: '王教练', email: 'coach@example.com', loginMethod: 'feishu',
  lastSignedIn: new Date(), ...extra,
});
// `sdk.authenticateRequest` 末尾那一次调用，逐字。
const touch = openId => db.upsertUser({ openId, lastSignedIn: new Date() });

test('一次普通请求不会抹掉登录时写入的身份字段', async () => {
  await signIn('feishu:ou_touch');
  await touch('feishu:ou_touch');
  const user = await db.getUserByOpenId('feishu:ou_touch');
  assert.equal(user.name, '王教练', '姓名活过了盖时间戳的那次 upsert');
  assert.equal(user.email, 'coach@example.com');
  assert.equal(user.loginMethod, 'feishu');
});

test('分配好的角色活过每一个后续请求', async () => {
  await signIn('feishu:ou_role', { role: 'coach' });
  await touch('feishu:ou_role');
  await touch('feishu:ou_role');
  assert.equal((await db.getUserByOpenId('feishu:ou_role')).role, 'coach');
});

// 断言的是机制而不是它这一次的输出：契约角色要能一路走到 actor。读回来的值原样喂给
// `resolveActorRole`，它命中声明表就直通 —— 夹取回来的话这里会拿到 defaultRole。
test('契约角色一路走到 actor，而不是在读取时被夹成两个平台值', async () => {
  await signIn('feishu:ou_actor', { role: 'store_manager' });
  const user = await db.getUserByOpenId('feishu:ou_actor');
  const declared = ['store_manager', 'coach', 'member'];
  assert.equal(
    actorRole.resolveActorRole(user.role, declared, 'member', 'store_manager'),
    'store_manager',
    '登录承载的角色就是 actor 的角色',
  );
});

test('平台义没有变：admin 仍然映射到契约的管理员角色，未知值仍然落到 defaultRole', async () => {
  await signIn('feishu:ou_admin', { role: 'admin' });
  const declared = ['owner', 'member'];
  assert.equal(actorRole.resolveActorRole((await db.getUserByOpenId('feishu:ou_admin')).role, declared, 'member', 'owner'), 'owner');
  await signIn('feishu:ou_plain');
  assert.equal((await db.getUserByOpenId('feishu:ou_plain')).role, 'user', '没送 role 的新行仍然是 user');
  assert.equal(actorRole.resolveActorRole('user', declared, 'member', 'owner'), 'member');
});

test('OWNER_OPEN_ID 提权，且只在这一行第一次插入时评一次', async () => {
  process.env.OWNER_OPEN_ID = 'feishu:ou_owner';
  await signIn('feishu:ou_owner');
  assert.equal((await db.getUserByOpenId('feishu:ou_owner')).role, 'admin');
  // 之后把 owner 降成一个普通契约角色，再来一次登录和一次请求：提权是一次性的授予，
  // 不是每次 upsert 复评的判断 —— 复评的话下面这两次会把它顶回 admin。
  await signIn('feishu:ou_owner', { role: 'coach' });
  await touch('feishu:ou_owner');
  assert.equal((await db.getUserByOpenId('feishu:ou_owner')).role, 'coach');
  delete process.env.OWNER_OPEN_ID;
});

test('显式送来的 role 仍然覆盖 —— 修的是「不碰没送来的列」，不是「永不更新」', async () => {
  await signIn('feishu:ou_promote', { role: 'member' });
  await signIn('feishu:ou_promote', { role: 'store_manager' });
  assert.equal((await db.getUserByOpenId('feishu:ou_promote')).role, 'store_manager');
});
