import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile } from './paths.mjs';

// 「默认身份 role=frontdesk，所有列表都是空的；换成 persona-super_admin:super_admin 就全有数据」
// —— 一次交付评审的 P0，读的是一个每页都能打开、没有一页有内容的产品。
//
// 成因不在授权判定里，判定是对的：`record.tenantId == user.tenantId` 与
// `record.ownerId == user.id` 被逐行算过，只是没有一行为真。种子行的租户由数据决定
// （`TAITING-SH`），归属在 personas 打开时被认领成 `persona-<role>`，而没有身份提供方时
// 服务端发的是两个写死的字面量 `local-demo` / `local-demo-tenant` —— 与任何一行都不相等。
//
// 每一道静态门都是绿的：契约有角色、有授权、有种子行，页面也都路由到了。空是运行时的，
// 而且只在「不带 persona 头」这一种打开方式下出现，也就是评审真正会用的那一种。
//
// 三条断言分别钉住这条缝的三段：函数给不给得出种子身份、给不出时退回什么、以及 router
// 是不是真的把种子身份传了进去。第三条是必须的 —— 前两条在 router 继续单参调用时照样全绿。
const MODULE = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/actor-role.ts',
);
const { resolveLocalDemoActor } = await import(MODULE);

test('演示身份站在种子行的归属与租户上', () => {
  assert.deepEqual(
    resolveLocalDemoActor('frontdesk', { ownerId: 'persona-frontdesk', tenantId: 'TAITING-SH' }),
    { id: 'persona-frontdesk', role: 'frontdesk', tenantId: 'TAITING-SH' },
  );
});

test('产品不分租户、不按行归属时退回原来的字面量', () => {
  // 绝大多数产品两个值都没人比较，退回去不改变任何行为；`null` 与缺省要走同一条路。
  const expected = { id: 'local-demo', role: 'frontdesk', tenantId: 'local-demo-tenant' };
  assert.deepEqual(resolveLocalDemoActor('frontdesk'), expected);
  assert.deepEqual(resolveLocalDemoActor('frontdesk', { ownerId: null, tenantId: null }), expected);
});

test('router 把种子身份传进去，而不是只调一个参数', async () => {
  const source = await readFile(
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/router.ts'),
    'utf8',
  );
  const call = source.slice(source.indexOf('resolveLocalDemoActor(', source.indexOf('hasIdentityProvider')));
  assert.match(call, /demoDefaultOwners\.get\(/u, 'router 没有读种子归属');
  assert.match(call, /demoPersonaTenants\.get\(/u, 'router 没有读种子租户');
  assert.match(source, /demoDefaultOwners/u);
});

test('种子归属表由 demo-seed 在每次启动时按当次模式填', async () => {
  // personas 开着是 `persona-<role>`，关掉是种子自己的归属 —— 两种模式两个答案，所以它读的是
  // 刚刚执行过的那份计划。这条断言防的是把它挪回 seed-history 闸门里面（那样第二次启动就不填了）。
  const source = await readFile(
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/demo-seed.ts'),
    'utf8',
  );
  assert.match(source, /export const demoDefaultOwners = new Map<string, string>\(\);/u);
  const seeded = source.indexOf('const ownership = reconcilePersonaOwnership();');
  assert.ok(seeded > 0, 'demo-seed 没有留下这次启动的归属计划');
  assert.ok(
    source.indexOf('demoDefaultOwners.clear();') > seeded,
    '归属表要在计划执行之后才填',
  );
});
