// 演示身份是服务端签发的,不是客户端断言的。
//
// 这条性质此前不成立,而它不成立的样子在一份交付上被验收判成了 blocker:「从保安会话把
// `role` 改成 `admin` 刷新,CSV 导入、车辆登记、编辑、删除全部出现,不需要任何凭据」。当时
// 登录页、口令和四个预置账号都在,而且都是真的 —— `evalSignIn` 确实在服务端对口令。问题
// 在于它对完之后**回给客户端的是一个角色名**,客户端把它写进 sessionStorage,服务端再从头里
// 把这个角色名读回来照办。于是这道口令验的是礼貌:同一个字符串不登录也写得出来。
//
// 这个文件钉住的是修法本身 —— 服务端发一张只有它认得的票,浏览器里改那张票换不来任何身份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain';

test('a minted ticket resolves to the identity the server decided', async () => {
  const { mintEvalSession, resolveEvalSession, resetEvalSessions } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const stored = mintEvalSession({ id: 'persona-guard', role: 'guard' });
  const resolved = resolveEvalSession(stored);
  assert.deepEqual(resolved, { id: 'persona-guard', role: 'guard' });
});

test('rewriting the role half of a stored ticket does not change the identity', async () => {
  const { mintEvalSession, resolveEvalSession, resetEvalSessions } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const stored = mintEvalSession({ id: 'persona-guard', role: 'guard' });
  // 评审做的正是这一步:把浏览器里存的身份改成管理员再刷新。
  const tampered = `${stored.split(':')[0]}:admin`;
  assert.notEqual(tampered, stored, 'the fixture has to actually differ from what was minted');
  assert.equal(resolveEvalSession(tampered)?.role, 'guard',
    'the role after the colon is a paint hint; the server must read the ticket, not the claim');
});

test('a ticket the server never minted is nobody', async () => {
  const { resolveEvalSession, resetEvalSessions } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  assert.equal(resolveEvalSession('sess-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:admin'), null);
  // 老式的客户端自拼身份串,同样不是票 —— 它有没有人认,由 `router.ts` 另外判断。
  assert.equal(resolveEvalSession('persona-admin:admin'), null);
  assert.equal(resolveEvalSession('qa-admin:admin:demo'), null);
});

test('two mints never collide, and the ticket is not derived from the role', async () => {
  const { mintEvalSession, resetEvalSessions } = await import(`${ADAPTER}/eval-session.ts`);
  resetEvalSessions();
  const seen = new Set();
  for (let index = 0; index < 200; index += 1) {
    seen.add(mintEvalSession({ id: 'persona-admin', role: 'admin' }).split(':')[0]);
  }
  assert.equal(seen.size, 200, 'a guessable ticket is not a ticket');
});

// 门关上的那一半 —— 判据本身已经有自己的行为测试(`packages/forge/tests/no-free-role-escalation.test.mjs`
// 用真实编译出来的契约跑 `personaAllowedBy`),这里不再合成一份更弱的重复。
//
// 这条断言原本钉的是 `router.ts` 里那一行的写法(`const persona = ... !evalAccess`),而那个判断
// 后来被换掉了 —— 换成按**角色**判而不是按「有没有门」判,因为全有全无的那一档里,没有门的产品
// 把每个声明过的角色都发给任何一个写得出它名字的请求。换法是对的,断言是坏的:它读的是实现的
// 拼写。留在这里的是那份行为测试**没有**覆盖的那一半 —— 调用点。
// 而 `router.ts` 那一支必须真的去问它 —— 判据再对，不被调用也挡不住任何人。
test('the persona branch admits nobody without consulting that rule', async () => {
  const source = await readFile(new URL(`${ADAPTER}/router.ts`, import.meta.url), 'utf8');
  assert.match(source, /resolveTestPersona/u, 'the legacy persona parse has to still be there');
  // 每一行把 persona 交出去的返回,都要在同一行上过那个判据。按行读而不是按括号配对:
  // `[^)]*` 在 `personaAllowed(persona.role)` 的第一个右括号上就停了,于是一条真的守卫被读成
  // 「一条都没有」,断言反而绿不了 —— 一个只会误红的检查和一个只会误绿的检查同样没用。
  const admits = source.split('\n')
    .filter(line => /\breturn\b/u.test(line) && /\bpersona\b/u.test(line));
  assert.ok(admits.length > 0, 'the persona branch has to admit somewhere to be checked');
  for (const admit of admits) {
    // 跟随调用,不钉名字 —— 这个文件里另外两条断言刚因为钉名字红过。要求的是:放行以一个
    // 按**角色**判的调用为条件,而那个函数落到门的判据上。改名跟得着,去掉守卫会红。
    const guard = /if \(persona && (\w+)\(persona\.role\)\)/u.exec(admit);
    assert.ok(guard,
      `a persona admitted without a per-role rule is a role anyone can type: ${admit.trim()}`);
    const body = new RegExp(`function ${guard[1]}\\([\\s\\S]*?\\n\\}`, 'u').exec(source);
    assert.ok(body, `${guard[1]} has to be defined here for the rule to be followed`);
    assert.match(body[0], /personaAllowedBy\(|gatedRoles/u,
      `${guard[1]} must decide from the door, not from something else`);
  }
});

test('evalSignIn hands back a minted session rather than a role name', async () => {
  const source = await readFile(
    new URL(`${ADAPTER}/router.ts`, import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('evalSignIn: publicProcedure'));
  const returned = body.slice(0, body.indexOf('contract: publicProcedure'));
  assert.match(returned, /mintEvalSession\(/u,
    'the passcode is only load-bearing if what it hands back is unforgeable');
});
