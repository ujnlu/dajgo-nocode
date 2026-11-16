// 退出登录要**可验证**,不是把浏览器里那串字符删掉就算。
//
// 一份交付被验收记成「补齐可见、可验证的退出登录流程」。当时产品里最像出口的控件是角色
// 切换器,而它换的是身份不是会话:按下去仍然登录着,只是换了个人。真正的问题在于就算当时
// 加一个「退出」按钮,它能做的也只有 `sessionStorage.removeItem` —— 而那串被删掉的字符
// 仍然是一张服务端认得的票,任何人把它贴回 `x-manus-test-persona` 就又进来了,12 小时内有效。
//
// 所以这个文件钉两件事,缺一件这条流程就是假的:服务端真的把票作废了(行为断言),以及
// 客户端**先**作废再解绑(顺序断言 —— 反过来就再也没有票可以送去作废了)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain';
const TEMPLATE = new URL('../packages/forge/templates/web-db-user/client/src/business/', import.meta.url);

test('作废之后,同一张票再也换不来身份', async () => {
  const { mintEvalSession, resolveEvalSession, revokeEvalSession, resetEvalSessions } =
    await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const stored = mintEvalSession({ id: 'persona-admin', role: 'admin' });
  assert.equal(resolveEvalSession(stored)?.role, 'admin', '前提:这张票本来是好使的');
  revokeEvalSession(stored);
  assert.equal(resolveEvalSession(stored), null,
    '退出之后重放同一张票,服务端必须答「查不到」——这就是「可验证」三个字的全部意思');
});

test('作废一张不存在的票不报错', async () => {
  const { revokeEvalSession, resetEvalSessions } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  // 没登录的人按退出,得到的应该是「你已经退出了」,不是一个错误。
  assert.doesNotThrow(() => revokeEvalSession('sess-nothing:admin'));
  assert.doesNotThrow(() => revokeEvalSession(''));
});

test('角色后缀改不动作废的目标', async () => {
  const { mintEvalSession, resolveEvalSession, revokeEvalSession, resetEvalSessions } =
    await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const stored = mintEvalSession({ id: 'persona-operator', role: 'operator' });
  // 和 `resolveEvalSession` 同一条规则:只认冒号前那一段。改后缀既换不来别的身份,
  // 也不该变成「作废了别人的票」。
  revokeEvalSession(`${stored.split(':')[0]}:admin`);
  assert.equal(resolveEvalSession(stored), null, '作废认的是票本身,不是后面那个角色名');
});

test('服务端开了这扇门,而它读的是请求头不是参数', async () => {
  const router = await readFile(new URL(`${ADAPTER}/router.ts`, import.meta.url), 'utf8');
  assert.match(router, /evalSignOut: publicProcedure\.mutation/u, '没有出去的那扇门');
  const body = router.slice(router.indexOf('evalSignOut:'), router.indexOf('contract: publicProcedure'));
  assert.match(body, /ctx\.req\.headers\['x-manus-test-persona'\]/u,
    '票据要从请求头读——让调用方指定作废哪一张,等于给了任何人一个把别人踢下线的接口');
  assert.doesNotMatch(body, /input/u, '这扇门不该收参数');
});

test('客户端先让服务端作废,再解绑本地', async () => {
  const actor = await readFile(new URL('actor.tsx', TEMPLATE), 'utf8');
  const body = actor.slice(actor.indexOf('const signOut = useCallback'), actor.indexOf('// Settled:'));
  assert.ok(body.length > 0, 'signOut 不见了');
  const revoke = body.indexOf('mutateAsync');
  const unbind = body.indexOf('bind(null');
  assert.ok(revoke > 0 && unbind > revoke,
    '顺序反了:先清本地就再也没有票可以送去作废,而它在服务端还活着 12 小时');
});

test('出口是可见的,并且和「切换账号」是两件事', async () => {
  const switcher = await readFile(new URL('RoleSwitcher.tsx', TEMPLATE), 'utf8');
  assert.match(switcher, /data-sign-out="true"/u, '没有可见的退出入口');
  assert.match(switcher, /data-switch-account="true"/u, '换个人进来那条路也还在');
  assert.match(switcher, /const SIGN_OUT: Readonly<Record<string, string>>/u,
    '出口的说法要跟着产品的语言走,不能只有英文');
});
