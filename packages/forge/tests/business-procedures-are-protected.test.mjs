import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const router = await readFile(path.join(
  ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts',
), 'utf8');

// 「`server/manus-domain/router.ts` 将 actor/list/get/create/update/transition/action/remove
// 全部声明为 publicProcedure」—— 一份行政合同产品的验收逐字读了这个文件,判据是
// 「所有业务读写过程改为受保护过程;匿名请求应返回 401/403」。
//
// 写那一半授权层早就拒了。缺的是读:`list` 对一个查不到 policy 的角色返回 **200 加一个空数组**,
// 而「200 加空」和「这里什么都没有」在客户端看来一模一样。
//
// 实测(一台 `MANUS_TEST_PERSONAS` 未设的服务端上):无会话 list / get / create / remove 全部
// 401,无会话 actor 和 contract 仍是 200,口令登录后 list 回到 200 并读出 3 行。
const BUSINESS = ['list', 'query', 'get', 'history', 'create', 'update', 'transition', 'action', 'remove'];
// 门本身、出门、以及画那扇门要用的元数据。挡住它们,产品连登录页都渲染不出来。
const DOOR = ['actor', 'evalSignIn', 'evalSignOut', 'contract'];

test('每一个业务读写过程都是受保护的', () => {
  for (const name of BUSINESS) {
    assert.match(router, new RegExp(`\\n  ${name}: businessProcedure`, 'u'),
      `${name} 仍然是 publicProcedure —— 匿名请求会拿到 200`);
  }
});

test('门和元数据仍然是公开的', () => {
  for (const name of DOOR) {
    assert.match(router, new RegExp(`\\n  ${name}: publicProcedure`, 'u'),
      `${name} 被挡住了 —— 没登录的人会连登录页都画不出来`);
  }
});

test('受保护的判据是未认证,不是缺少 OAuth 用户', () => {
  const guard = router.slice(router.indexOf('const businessProcedure'));
  const body = guard.slice(0, guard.indexOf('\n});'));
  assert.match(body, /=== ANONYMOUS_ROLE/u, '判据是 actorFor 解出来的身份');
  assert.match(body, /code: 'UNAUTHORIZED'/u, '验收要的是 401/403');
  // `_core/trpc.ts` 的 `protectedProcedure` 要求 `ctx.user`(OAuth),用它会把每个演示部署整个
  // 挡死 —— 那些产品的门是票据,不是 OAuth。
  assert.doesNotMatch(body, /ctx\.user/u, '这道门不是 OAuth 那道门');
});
