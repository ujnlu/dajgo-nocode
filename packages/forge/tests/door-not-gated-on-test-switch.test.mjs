import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const router = await readFile(path.join(
  ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts',
), 'utf8');
const actorFor = router.slice(router.indexOf('function actorFor('), router.indexOf('\nconst entityInput'));

// 「全新无会话浏览器可直接进入核心账单页、读取全部数据并执行写操作,评测登录未形成访问控制
// 边界」—— 一份账单产品的验收,唯一的 blocker,复现路径 `http://127.0.0.1:3000/bills`。
//
// 3000 是这个模板的默认端口,而 `npm start` 不设 `MANUS_TEST_PERSONAS`。门在、登录页在、口令
// 校验在、票据也在 —— 只有**强制**那一步被那个环境变量关掉了。这一组钉的就是它不再被关掉。
//
// 环境变量的真实行为在这个进程里测不了(`domainPlan` 在模块加载时就定了),所以钉的是机制的
// 位置。实测记录在这里:一台 `MANUS_TEST_PERSONAS` 未设的服务端上,无会话 `actor` 返回
// `__unauthenticated__` / `signedIn:false` / 四个动词全 false,无会话 `create` 得到 403
// FORBIDDEN,口令登录换回票据后同一个请求拿到 admin 和 canDelete,而把票据的角色后缀改成
// `admin` 仍然是未认证。

test('票据的解析不在测试开关里面', () => {
  const ticketLine = actorFor.indexOf('resolveEvalSession(value');
  assert.notEqual(ticketLine, -1, '票据仍然要被解析');
  const switchBlock = actorFor.indexOf("process.env.MANUS_TEST_PERSONAS === '1'");
  // 开关如果还在,它必须出现在票据**之后** —— 也就是它只管着下面那条老式 persona 串。
  assert.ok(
    switchBlock === -1 || switchBlock > ticketLine,
    '票据是服务端自己签发并登记的,客户端拼不出来;把它关在防伪造的开关里,等于让唯一一把真钥匙只在开发模式下能用',
  );
});

test('门的强制不看测试开关', () => {
  const gate = actorFor.match(/if \((.+?)\) return \{ id: 'anonymous', role: ANONYMOUS_ROLE \};/u);
  assert.ok(gate, '未进门就没有权限,这一支必须还在');
  assert.doesNotMatch(gate[1], /MANUS_TEST_PERSONAS/u,
    '一个环境变量不该决定产品声明出来的门挡不挡人');
  // 门的判断后来从 `doorDeclared()`(全有全无)细化成 `doorScope()`(按角色 —— 一个 ToC 产品
  // 对陌生人开门、对操作员关门)。钉的性质一个字没变:它读的是门,不是那个环境变量。
  assert.match(gate[1], /door[A-Za-z]*\(\)/u, '读的仍然是门自己的判断');
});

test('客户端自己拼的身份串仍然被开关管着', () => {
  // 这一半没有变,也不该变:那个串是浏览器里改得出来的,而开关正是为它存在的。
  const persona = actorFor.match(/const persona = ([\s\S]*?);\n/u);
  assert.ok(persona, '老式 persona 串的解析仍然在');
  assert.match(persona[1], /MANUS_TEST_PERSONAS === '1'/u, '客户端断言的身份必须继续受开关约束');
  // 「有门的产品一概不认它」后来细化成按角色判(`personaAllowed`):一个对陌生人开着门的 ToC
  // 产品,它的公开角色仍然可以用身份选择器,门后的角色不行。判据从一个布尔变成一个谓词,
  // 钉的东西不变 —— 客户端拼得出来的串换不来门后的身份。
  const applied = actorFor.slice(actorFor.indexOf('const persona = '));
  assert.match(applied, /personaAllowed\(|!doorDeclared\(\)/u,
    '门后的角色一概不认它');
});
