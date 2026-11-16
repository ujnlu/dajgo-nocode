// 条件必填那一类不变量:「A 是这个值的时候,B 不能是空的」。
//
// 编译器从前只按 `||` 拆表达式,然后要求每一段都匹配单比较的正则。一个带 `&&` 的
// `refuse` 因此**一段都不匹配**,被 `continue` 掉,而且不留任何痕迹 —— 契约里写着、
// brief 里印着、编译过得去,而运行时零代码。一份交付因此把
// `record.cancelReason == "其他" && record.cancelNote == ""` 当成执行得了的,实测取消原因
// 选「其他」、说明留空,HTTP 200 存进去了。
//
// 这个文件自己的头注释写的正是这件事的反面:「一个执行不了的句子被当成执行得了的,比它压根
// 不存在更糟」。所以两条一起要:合取要能编译,编译不了的要**说出来**。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'record-invariants.ts')).href);

const plan = policies => ({ policies });
const rule = (refuse, message = '说不通') => ({
  kind: 'rule',
  id: 'validation.conditional',
  definition: { type: 'validation', entity: 'Sale', effect: { refuse, message } },
});
const SALE = { name: 'Sale', fields: [] };

const CONDITIONAL = 'record.cancelReason == "其他" && record.cancelNote == ""';

test('带 && 的不变量编译得出来,不再被静默丢掉', () => {
  const compiled = rules.recordInvariantsOf(plan([rule(CONDITIONAL)]));
  assert.equal(compiled.length, 1, '合取被丢掉了');
  assert.equal(compiled[0].refuse, CONDITIONAL);
});

test('条件必填:两个条件同时成立才拒,任一不成立就放行', () => {
  const problem = record => rules.recordInvariantProblem(plan([rule(CONDITIONAL, '取消原因选择“其他”时必须填写说明')]), SALE, record);
  // 选了「其他」而说明是空的 —— 这才是要拒的那一种。
  assert.equal(problem({ cancelReason: '其他', cancelNote: '' }), '取消原因选择“其他”时必须填写说明');
  // 说明填了,放行。
  assert.equal(problem({ cancelReason: '其他', cancelNote: '客户改主意' }), null);
  // 原因不是「其他」,说明空着也放行 —— 条件必填的「条件」就是这一半。
  assert.equal(problem({ cancelReason: '价格太高', cancelNote: '' }), null);
});

test('&& 比 || 紧 —— 混着写时按标准优先级读', () => {
  // `A || B && C` 是 `A || (B && C)`,不是 `(A || B) && C`。挑错一个,同一句话在两种读法下
  // 给相反的答案,而作者按哪一种写完全看不出来。
  const expr = 'record.amount < 0 || record.status == "作废" && record.reason == ""';
  assert.equal(rules.refuses(expr, { amount: -1, status: '正常', reason: '有' }), true, '左边单独成立');
  assert.equal(rules.refuses(expr, { amount: 5, status: '作废', reason: '' }), true, '右边合取成立');
  assert.equal(rules.refuses(expr, { amount: 5, status: '作废', reason: '有' }), false, '合取只成立一半');
  assert.equal(rules.refuses(expr, { amount: 5, status: '正常', reason: '' }), false, '两边都不成立');
});

test('比不出来的合取不拒 —— 部分更新只送来一半时不该被拦下', () => {
  const problem = record => rules.recordInvariantProblem(plan([rule(CONDITIONAL)]), SALE, record);
  // 一次只改别的列的更新里,这两列一个都没有。
  assert.equal(problem({ note: '改了备注' }), null);
  // 只有条件那一半,被比的那一半取不到值。
  assert.equal(problem({ cancelReason: '其他' }), null);
});

test('编译不了的 refuse 要能被点出来,不是静默消失', () => {
  // 这是这条修复的另一半。一条声明得出、编译过得去、运行时零读者的规则,和一条根本没写的
  // 规则在外面看起来一模一样 —— 而前者印在 brief 上,读的人以为它在跑。
  assert.equal(typeof rules.uncompilableInvariantsOf, 'function',
    '编译不了的那些必须有一个可读的出口');
  const prose = {
    kind: 'rule',
    id: 'validation.prose',
    definition: {
      type: 'validation',
      entity: 'Sale',
      effect: { refuse: '支付总额必须和销售金额对得上', message: '对不上' },
    },
  };
  const reported = rules.uncompilableInvariantsOf(plan([prose]));
  assert.equal(reported.length, 1);
  assert.equal(reported[0].entity, 'Sale');
  assert.equal(reported[0].refuse, '支付总额必须和销售金额对得上');
  // 能编译的那些不该出现在这张单子上,否则这张单子每次都是满的,没人会读第二遍。
  assert.deepEqual(rules.uncompilableInvariantsOf(plan([rule(CONDITIONAL)])), []);
  // 而 `effect.total` / `effect.unique` / `effect.related` 那几类有自己的编译器,
  // 不写 `refuse` 单比较不等于写坏了。
  const total = {
    kind: 'rule',
    id: 'validation.total',
    definition: {
      type: 'validation',
      entity: 'Payment',
      effect: {
        total: { via: 'sale', field: 'amount', aggregate: 'sum' },
        refuse: '> parent.totalAmount',
        message: '超了',
      },
    },
  };
  assert.deepEqual(rules.uncompilableInvariantsOf(plan([total])), []);
});
