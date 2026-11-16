// 一个这门生意拿不出来的数字，要被标出来，而不是和正常数字画成一样。
//
// 被报出来的那一页：库存首页忠实地印着「累计采购 88 / 已派出 116 / 剩余 -28」。-28 是源文件
// 自己的数，导入器带过来是对的，表格把它画出来也是对的；缺的是页面对它一句话都没说。验收把
// 这条记在 错误预防（1/4）名下，列出一页对一个不可能的值欠的东西：一个标记、来源说明、
// 需要盘点的提示、禁止进一步派出的保护。
//
// 这里只答第一条，而且只答第一条。来源说明是一个溯源面，「禁止进一步派出」是一条业务规则
// （归 `business-rules.ts`，那是编译器唯一不会重写的服务端文件），两者都不是渲染器可以替一个
// 产品决定的。标记是：一个数**物件**的列在任何行业里都不可能小于零，而一个读者看到 `-28` 和
// `88` 用同一种墨色，等于被告知这两件事是同一类事实。
import assert from 'node:assert/strict';
import test from 'node:test';
import { impossibleValue } from '../template-fragment/structures/numeric-anomaly.ts';
import { allPacks } from './paths.mjs';

const stock = { name: 'c36', label: '剩余库存小计', type: 'number' };

test('计数列上的负数被判为不可能', () => {
  assert.equal(impossibleValue(stock, -28), true);
  assert.equal(impossibleValue(stock, '-28'), true, '导入的值是字符串');
  assert.equal(impossibleValue(stock, '-1,200'), true, '带千分位的也是数');
  assert.equal(impossibleValue(stock, 88), false);
  assert.equal(impossibleValue(stock, 0), false, '零是可能的：卖光了');
});

// 钱可以是负的，而且理由是真的：退款、贷记、盈亏、差额。`currency` 列一概不看标签。
test('金额永远不判：退款和盈亏本来就是负的', () => {
  assert.equal(impossibleValue({ name: 'refund', label: '退款金额', type: 'currency' }, -50), false);
  assert.equal(impossibleValue({ name: 'diff', label: '差额', type: 'number' }, -50), false);
  assert.equal(impossibleValue({ name: 'pl', label: '盈亏', type: 'number' }, -50), false);
});

// 一列**算出来的差额**不是计数列，哪怕标签里带着 `库存`。词表只看得见字面，而
// 「高于最低库存」= `quantity - minQuantity` 的负数正是这一列存在的理由。
// 实测：LR Automação 库存物料页每一行低于安全线的都印成「-12（数据异常）」。
test('算出来的差额不判：formula 里有减法就不是计数', () => {
  const gap = { name: 'stockGap', label: '高于最低库存', type: 'number', formula: 'quantity - minQuantity' };
  assert.equal(impossibleValue(gap, -12), false);
  assert.equal(impossibleValue(gap, 70), false);
  const spec = { name: 'gap2', label: '库存缺口', type: 'number', formula: { op: 'subtract', left: 'a', right: 'b' } };
  assert.equal(impossibleValue(spec, -3), false);
  // 加法不是差额：两列件数相加仍然是件数，仍然要标。
  const sum = { name: 'total', label: '库存数量合计', type: 'number', formula: 'a + b' };
  assert.equal(impossibleValue(sum, -3), true);
  // 没有 formula 的存储列不受影响 —— 词表标定过的那 101 列走的是这条。
  assert.equal(impossibleValue({ name: 'left', label: '剩余库存', type: 'number' }, -1), true);
});

// 余额欠着的时候就是负的。`余额` 不在词表里，而 `剩余额度` 也不该通过——它数的不是物件。
test('余额与额度不算计数列', () => {
  assert.equal(impossibleValue({ name: 'bal', label: '账户余额', type: 'number' }, -50), false);
  assert.equal(impossibleValue({ name: 'quota', label: '剩余额度', type: 'number' }, -50), false);
  // 但 `剩余库存` 要通过——它经由 `库存` 命中，中文没有词边界、而且能自由复合。
  assert.equal(impossibleValue({ name: 'left', label: '剩余库存', type: 'number' }, -1), true);
});

// 拉丁字母那半边按整词匹配：`count` 不能命中 `discount`，`units` 不能命中 `unitsPrice`。
test('拉丁词按整词匹配，不吃掉 discount', () => {
  assert.equal(impossibleValue({ name: 'discount', label: 'discount', type: 'number' }, -1), false);
  assert.equal(impossibleValue({ name: 'unitPrice', label: 'unitsPrice', type: 'number' }, -1), false);
  assert.equal(impossibleValue({ name: 'stock', label: 'Stock', type: 'number' }, -1), true);
  assert.equal(impossibleValue({ name: 'qty', label: 'Quantity', type: 'number' }, -1), true);
});

test('缺值不是零，读不成数的不归它管', () => {
  for (const value of [null, undefined, '', '  ', '待补充']) {
    assert.equal(impossibleValue(stock, value), false, `${JSON.stringify(value)} 不该被判为负数`);
  }
  assert.equal(impossibleValue(null, -1), false);
});

// 语料标定，和这个仓库里其它判据同一种记法：词表命中哪些字段、它们是不是真的计数列。
// 规则本身只在**值为负**时才响，而生成的记录从来不是负的——所以这 101 列在语料能产出的
// 任何一页上都不改变任何东西，改变的只有导入进来的真实异常。
test('词表在 416 个包上只命中真正的计数列', async () => {
  const counted = [];
  const suspicious = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      for (const field of entity.fields ?? []) {
        if (!['number', 'integer'].includes(String(field.type ?? '').toLowerCase())) continue;
        // 值取 -1：只问「这一列会不会被这条规则管」，不问它现在有没有异常。
        if (!impossibleValue(field, -1)) continue;
        counted.push(`${entity.label ?? entity.name}·${field.label ?? field.name}`);
        // 一个数**钱**的列混进来就是误判——那是这条规则最贵的错法。
        if (/金额|价格|单价|总价|费用|余额|成本|收入|支出|price|amount|cost|fee|revenue/iu
          .test(`${field.label ?? ''} ${field.name}`)) {
          suspicious.push(`${entity.label ?? entity.name}·${field.label ?? field.name}`);
        }
      }
    }
  }
  assert.deepEqual(suspicious, [], '钱列不该进这条规则');
  assert.ok(counted.length > 60 && counted.length < 160,
    `语料里被这条规则覆盖的计数列有 ${counted.length} 个——数量级变了就重新读一遍它们`);
});
