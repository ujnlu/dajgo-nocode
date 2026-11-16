// 一次被产品自己的规则拒掉的写，不是一条应用错误。
//
// `main.tsx` 的查询缓存订阅里有两条论证过的降级：没有会话时的 401、契约说了的拒绝，都打成
// `console.warn` 而不是 `console.error`，理由写在注释里 ——「每一次未登录访问受保护页和每一次
// 登出都会在控制台留一条红，评审按阻断性控制台错误记」。
//
// **变更缓存订阅里一条都没有**，两段代码隔十几行。于是「删一条被引用的记录」这种正确的 409
// 拒绝、「提交一张缺必填的表单」这种正确的 400 拒绝，每一次都在控制台留红。实测：渲染器门上
// 一个冷链产品，三条 finding 出自同一次正确的引用完整性拒绝。
//
// 收窄是刻意的：`FORBIDDEN` 不降级。一个角色点得到、服务端却拒绝的写，说明控件本就不该出现在
// 它面前（控件该缺席而不是被拒绝），那是缺陷，要留在 error 里。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(
  path.join(root, 'packages/forge/templates/web-db-user/client/src/main.tsx'), 'utf8');

const mutationBlock = source.slice(source.indexOf('getMutationCache().subscribe'));

test('规则拒绝在变更侧降级为 warn，与查询侧同一条口径', () => {
  assert.match(mutationBlock, /if \(isRuleRefusal\(error\)\) \{/u);
  assert.match(mutationBlock, /console\.warn\("\[API Mutation\] refused by a rule"/u);
  assert.match(mutationBlock, /console\.warn\("\[API Mutation\] signed out/u);
  // 降级之后必须 return —— 否则同一条既 warn 又 error，控制台的红一条不少。
  const refusalBranch = mutationBlock.slice(mutationBlock.indexOf('if (isRuleRefusal(error))'));
  assert.match(refusalBranch.slice(0, 300), /return;/u);
});

test('别的失败照旧是 error，这条降级没有把出口堵死', () => {
  assert.match(mutationBlock, /console\.error\("\[API Mutation Error\]", error\)/u,
    '5xx 与任何未归类的失败仍要是 error');
});

test('FORBIDDEN 不在降级名单里 —— 那是控件不该出现，不是规则在工作', () => {
  const set = /const RULE_REFUSAL_CODES = new Set\(\[([^\]]*)\]\)/u.exec(source);
  assert.ok(set, '找不到规则拒绝的状态集合');
  const codes = [...set[1].matchAll(/'([A-Z_]+)'/gu)].map(match => match[1]).sort();
  assert.deepEqual(codes, ['BAD_REQUEST', 'CONFLICT']);
  // 与查询侧那张更宽的表区分开：两张表故意不同，不许有人把它们合并。
  assert.match(source, /const REFUSAL_CODES = new Set\(\[[^\]]*'FORBIDDEN'/u);
  assert.ok(!/const RULE_REFUSAL_CODES = REFUSAL_CODES/u.test(source),
    '两张表是两个决定，不能互相赋值');
});
