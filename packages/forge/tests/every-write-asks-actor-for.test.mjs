import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const router = await readFile(path.join(
  ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts',
), 'utf8');

// 「点击"提交法务审核"后 POST transition 返回 200,合同由业务方提交进入法务审核」—— 一份
// 行政合同产品的验收 blocker,和它同一条证据里还写着 `evalSignIn.required=true`。
//
// 门挡不挡人由 `actorFor` 一处决定,所以每一个写入口都必须从它那里拿身份。一个直接读
// `ctx.user`、或者自己拼一个 actor 的 procedure,就是一条绕过门的路 —— 而它不会有任何报错,
// 只会安静地返回 200,这正是那条验收记下来的东西。
//
// 授权那一层的实测记录在这里(在一个装好的产品里对真函数跑的,不是读源码):
// `recordTransitionAllowed` 和 `recordActionAllowed` 对 `__unauthenticated__` 都返回 false,
// 而同一份 plan 下对照角色(`access: '*'`)都返回 true —— 两臂确实不同,不是两边都假的绿。
test('每一个写入口都从 actorFor 拿身份', () => {
  const writes = ['create', 'update', 'transition', 'action', 'remove'];
  const body = router.slice(router.indexOf('export const manusDomainRouter'));
  for (const name of writes) {
    // 两种声明都认:写入口后来改成了 `businessProcedure`(未认证直接 401)。钉的是「身份从
    // actorFor 来」,不是它挂在哪个 procedure 上。
    const start = body.search(new RegExp(`\\n  ${name}: (?:public|business)Procedure`, 'u'));
    assert.notEqual(start, -1, `${name} 这个写入口不见了`);
    // 到下一个 procedure 为止。
    const rest = body.slice(start + 1);
    const nextAt = rest.search(/\n {2}[a-zA-Z]+: (?:public|business)Procedure/u);
    const procedure = nextAt === -1 ? rest : rest.slice(0, nextAt);
    assert.match(procedure, /actorFor\(ctx\)/u, `${name} 没有走 actorFor —— 那是一条绕过门的路`);
  }
});

test('没有哪个写入口自己拼一个身份', () => {
  const body = router.slice(router.indexOf('export const manusDomainRouter'));
  // `actorFor` 之外唯一该出现的身份是种子写入用的那个,而它不在这个 router 里。
  assert.doesNotMatch(body, /\{ id: ctx\.user/u, 'procedure 里不该自己组装 actor');
  assert.doesNotMatch(body, /role: domainPlan\.authorization/u,
    'procedure 里不该自己读默认角色 —— 那个判断只属于 actorFor');
});
