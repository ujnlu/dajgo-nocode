import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { alienLabelScript } from '../scripts/derive-domain.mjs';

// 交付出去的那份控制台，在一个 `en-US` 产品里把表名印成了
// `测试订单 · Ordered tests · الفحوصات المطلوبة` —— 中文是为了过回声门前置上去的，每一道
// 下游闸门都是绿的，用户收到的第一句反馈是「还是有中文啊」。这道门量的就是这一类：产品自己
// 声明的语言之外的一种文字，少数派地掺在标签里。

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 转录里那份 payload 被改坏之后的样子：请求点名了阿拉伯语和英语，locale 是 en-US，
// 而每个标签前面多了一个请求自己的中文词。
const contaminated = {
  locale: 'en-US',
  entities: [
    { name: 'Patient', label: '患者 · Patients · المرضى', fields: [{ name: 'patientId', label: 'PMP ID · رقم المريض', type: 'text' }] },
    { name: 'OrderedTest', label: '测试订单 · Ordered tests · الفحوصات المطلوبة', fields: [{ name: 'orderNumber', label: 'Order number · رقم الطلب', type: 'text' }] },
    { name: 'Payment', label: '支付 · Payments · المدفوعات', fields: [{ name: 'receiptNumber', label: 'Receipt number · رقم الوصل', type: 'text' }] },
    { name: 'LabResult', label: '结果 · Lab results · نتائج المختبر', fields: [{ name: 'resultValue', label: 'Result value · قيمة النتيجة', type: 'longText' }] },
    { name: 'Supplier', label: '供应商 · Suppliers · الموردون', fields: [{ name: 'supplierName', label: 'Supplier name · اسم المورد', type: 'text' }] },
  ],
};
const clean = {
  ...contaminated,
  entities: contaminated.entities.map(entity => ({
    ...entity,
    label: entity.label.split(' · ').slice(1).join(' · '),
  })),
};

test('the Chinese prefixed onto an English/Arabic product is refused, and named', () => {
  const alien = alienLabelScript(contaminated, ['ar-SA', 'en-US']);
  assert.ok(alien, '这正是交付出去的那一版');
  assert.equal(alien.script, 'Han');
  assert.equal(alien.labels.length, 5);
  assert.ok(alien.labels.includes('测试订单 · Ordered tests · الفحوصات المطلوبة'));
  // 少数派，不是主导 —— 这个数是「掺进来的」和「整份写错了」之间的分界。
  assert.ok(alien.share < 0.3, `Han 占 ${alien.share}`);
});

test('the same payload with the prefixes off passes', () => {
  assert.equal(alienLabelScript(clean, ['ar-SA', 'en-US']), null);
});

test('a language the request names is not alien, whichever half declares it', () => {
  // 阿拉伯语只在请求里点名、locale 是 en-US —— 双语产品的正常形状，不能被拒。
  assert.equal(alienLabelScript(clean, ['ar-SA']), null);
  // 反过来：locale 声明了阿拉伯语，请求什么都没点名。
  assert.equal(alienLabelScript({ ...clean, locale: 'ar-SA' }, []), null);
  // 而中文在两边都没有出现过。
  assert.ok(alienLabelScript(contaminated, ['ar-SA']));
});

test('a product simply written in one language is not this defect', () => {
  // 整份标签都是中文而 locale 写成 en-US，是 locale 写错了，不是标签被掺了 —— 另一句话、
  // 另一道门。这里放过，是为了让这道门的那句话永远是对的。
  const chinese = {
    locale: 'en-US',
    entities: [
      { name: 'Patient', label: '患者', fields: [{ name: 'name', label: '姓名', type: 'text' }, { name: 'visit', label: '就诊日期', type: 'date' }] },
      { name: 'Payment', label: '支付', fields: [{ name: 'amount', label: '支付金额', type: 'currency' }, { name: 'receipt', label: '收据编号', type: 'text' }] },
      { name: 'Supplier', label: '供应商', fields: [{ name: 'debt', label: '未付余额', type: 'currency' }, { name: 'paid', label: '已付金额', type: 'currency' }] },
    ],
  };
  assert.equal(alienLabelScript(chinese, []), null);
});

test('one stray label is not enough to refuse a whole payload', () => {
  const one = {
    ...clean,
    entities: clean.entities.map((entity, index) => (index === 0
      ? { ...entity, label: `患者 · ${entity.label}` }
      : entity)),
  };
  assert.equal(alienLabelScript(one, ['ar-SA', 'en-US']), null, '一个借词不该退回整份 payload');
});

// 标定：416 个已发布的 pack，一个都不许被这道门拒。它们是这个仓库里仅有的、确知写对了的
// 产品，而这道门的整个论据就是「产品声明的语言之外的文字」在它们身上从不出现。
test('none of the 416 shipped packs trips it', async () => {
  const dir = path.join(ROOT, 'precomputed/packs');
  const files = await readdir(dir);
  assert.ok(files.length >= 400, `语料只剩 ${files.length} 个 pack`);
  const tripped = [];
  for (const file of files) {
    const pack = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    // pack 不声明 locale，所以按它自己标签的文字给它一个：一个写对了的产品，声明的就是
    // 它自己写的那种语言。这道门问的从来不是「哪种语言」，而是「有没有第二种」。
    const labels = (pack.entities ?? []).flatMap(entity => [entity.label ?? '',
      ...(entity.fields ?? []).map(field => field.label ?? '')]).join(' ');
    const locale = /\p{Script=Han}/u.test(labels) ? 'zh-CN' : 'en-US';
    const alien = alienLabelScript({ locale, entities: pack.entities ?? [] }, []);
    if (alien) tripped.push(`${pack.pack}: ${alien.script} ${alien.labels.slice(0, 2).join(', ')}`);
  }
  assert.deepEqual(tripped, [], '语料上零误报是这道门被允许成为拒绝而不是警告的理由');
});
