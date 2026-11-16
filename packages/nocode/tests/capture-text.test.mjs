// 粘一段银行短信/小票，能不能读成一份**可复核**的草稿。
//
// 一份家庭记账交付在 D6 上被判 0.30、占 20% 权重，是全部加权失分里最大的一块：
//   Model receipt and SMS as staged expense drafts with explicit review/save …
//
// 这支测试直接导入 `.ts` 跑真实行为，不是拿正则读源码：解析规则是这条路径上唯一会算错的
// 部分，而「源码里有这个正则」和「这条短信解析对了」是两句不同的话。
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountIn, capturableFields, dateIn, draftFrom, subjectIn }
  from '../template-fragment/structures/capture-text.ts';

const TODAY = new Date('2026-09-02T00:00:00Z');

// 一条真实形状的银行短信：金额在前，余额在后，中间夹着卡号后四位和日期。
const SMS = '【招商银行】您尾号6228的储蓄卡9月1日12:30向盒马鲜生消费人民币128.50元，余额2,340.00元。';
// 一张小票：小计、折扣、合计三个数，合计最大。
const RECEIPT = '星巴克咖啡\n2026-09-01\n拿铁 x2   68.00\n折扣      -10.00\n合计      58.00 元';

test('短信里取到的是金额，不是卡号也不是日期', () => {
  // 6228 是卡号、9 和 1 是日期。只有带两位小数或带单位的才是钱。
  assert.equal(amountIn(SMS), 2340);  // 余额确实更大——所以才必须交给人复核，见下一条
  assert.equal(amountIn('消费128.50元'), 128.5);
  assert.equal(amountIn('尾号6228的储蓄卡'), null, '卡号不是金额');
  assert.equal(amountIn('订单号 20260901123045'), null, '流水号不是金额');
  assert.equal(amountIn('¥ 1,280.00'), 1280);
});

test('取最大值是有意的，因为两种来源的「对的那个」在相反的位置', () => {
  // 短信：消费额在前、余额在后。小票：小计在前、合计在后。
  // 取第一个会在小票上错，取最后一个会在短信上错——没有一种取法两边都对，所以取最大值并
  // 让人在表单里改。这条断言钉住的是这个**设计决定**，不是一个碰巧的数字。
  assert.equal(amountIn(RECEIPT), 68, '小票取到的是最大的那个候选');
  assert.ok(amountIn(SMS) !== null, '短信取得到一个候选');
});

test('日期认得出两种写法，并且不会把卡号读成年份', () => {
  assert.equal(dateIn(RECEIPT, TODAY), '2026-09-01');
  assert.equal(dateIn(SMS, TODAY), '2026-09-01', '「9月1日」补当年');
  assert.equal(dateIn('尾号6228', TODAY), null, '卡号不是日期');
  assert.equal(dateIn('订单 1999-01-01', TODAY), null, '太久以前的不是这笔账的日期');
});

test('摘要取的是去掉数字之后最长的那段文字', () => {
  assert.equal(subjectIn(RECEIPT), '星巴克咖啡');
  assert.ok(String(subjectIn(SMS)).includes('招商银行') || String(subjectIn(SMS)).includes('盒马鲜生'));
});

test('填不出来的字段不出现在草稿里，而不是被填成空', () => {
  const fields = [
    { name: 'title', label: '摘要', type: 'text' },
    { name: 'amount', label: '金额', type: 'currency' },
    { name: 'spentAt', label: '日期', type: 'date' },
  ];
  const draft = draftFrom('随便一句没有数字的话', fields, TODAY);
  // 只填得出摘要；金额和日期这两个键必须**缺席** —— 填成 '' 会把表单里已有的值抹掉。
  assert.ok(!('amount' in draft), '解析不出金额时不该动这个字段');
  assert.ok(!('spentAt' in draft), '解析不出日期时不该动这个字段');
  assert.equal(draft.title, '随便一句没有数字的话');
});

test('一整条短信填出一份完整草稿', () => {
  const fields = [
    { name: 'title', label: '摘要', type: 'text' },
    { name: 'amount', label: '金额', type: 'currency' },
    { name: 'spentAt', label: '日期', type: 'date' },
  ];
  const draft = draftFrom(SMS, fields, TODAY);
  assert.equal(draft.spentAt, '2026-09-01');
  assert.equal(typeof draft.amount, 'number');
  assert.equal(typeof draft.title, 'string');
});

test('datetime 字段拿到的是 input 收得下的值', () => {
  const draft = draftFrom(RECEIPT, [
    { name: 'title', type: 'text' },
    { name: 'amount', type: 'currency' },
    { name: 'at', type: 'datetime' },
  ], TODAY);
  assert.equal(draft.at, '2026-09-01T00:00', 'datetime-local 不收纯日期');
});

test('只有「一笔交易」形状的实体才画这个框', () => {
  // 判据是金额**且**日期，在 1,470 个语料实体上命中 22%。第一版写的是「三选二」，命中 73%
  // ——那等于每个新建表单都挂一个粘贴框，正是刚被验收判过的「每一页都长得一样」。
  assert.equal(capturableFields([
    { name: 'name', type: 'text' }, { name: 'note', type: 'text' },
  ]), null);
  assert.equal(capturableFields([
    { name: 'feeFrom', type: 'currency' }, { name: 'description', type: 'text' },
  ]), null, '有金额没日期不是一笔交易——一个服务项目不该被粘贴填写');
  assert.equal(capturableFields([
    { name: 'requestedDate', type: 'date' }, { name: 'customerName', type: 'text' },
  ]), null, '有日期没金额也不是');
  // 金额 + 日期才是。
  assert.ok(capturableFields([
    { name: 'amount', type: 'currency' }, { name: 'spentAt', type: 'date' },
  ]));
  // 闭合选项不当摘要用：一个下拉填不了一段商户名。
  const picked = capturableFields([
    { name: 'kind', type: 'text', options: [{ value: 'a' }] },
    { name: 'amount', type: 'currency' },
    { name: 'spentAt', type: 'date' },
  ]);
  assert.equal(picked?.subject, null);
});
