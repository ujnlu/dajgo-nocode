// 数值字段在三层必须是同一种东西：契约类型、浏览器控件、QA 填充值。
//
// 真实咖啡应用把 `sourceType: money` 投影成了 `type: money`。服务端按 decimal 校验，
// 表单的 NUMERIC 集合却没有 money，于是它画文本框、把 "QA-...-amount" 当字符串提交，
// 得到「金额需要一个数字」。这不是 amount/price 字段名特例；rating、duration 等服务端
// 数值别名如果漏掉，走的是同一条坏路径。

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sharedFile, templateFile } from './paths.mjs';

const NUMERIC_TYPES = [
  // Exactly the aliases `domain-plan.mjs` compiles to number/integer/decimal.
  // `price` and `amount` are common *field names*, not accepted field types; including
  // them here would make this repair wider than the schema that justifies it.
  'number', 'integer', 'decimal', 'float', 'currency', 'money',
  'percent', 'rating', 'duration',
];

test('表单把所有服务端数值别名都画成 number，并以 Number 回传', async () => {
  const source = await readFile(
    await templateFile('client/src/components/structures/entity-form.tsx'),
    'utf8',
  );
  const declaration = source.match(/const NUMERIC = new Set\(\[([\s\S]*?)\]\);/u)?.[1] ?? '';
  for (const type of NUMERIC_TYPES) {
    assert.match(declaration, new RegExp(`['\"]${type}['\"]`, 'u'), `${type} 不在表单数值集合`);
  }
  assert.match(source, /if \(NUMERIC\.has\(type\)\) return 'number';/u);
  assert.match(source, /NUMERIC\.has\(type\) && event\.target\.value !== ''[\s\S]{0,100}Number\(event\.target\.value\)/u);
});

test('QA 对同一组数值别名只填写合法数字，文本字段仍保留可辨识 sentinel', async () => {
  const { mutationFieldValue } = await import(
    await sharedFile('scripts', 'browser-qa-collector.mjs'),
  );
  for (const fieldType of NUMERIC_TYPES) {
    assert.equal(mutationFieldValue({
      fieldName: 'measure', primaryField: 'title', fieldType, sentinel: 'QA-Record-1',
    }), '2', `${fieldType} 得到的不是合法数字`);
  }
  assert.equal(mutationFieldValue({
    fieldName: 'note', primaryField: 'title', fieldType: 'text', sentinel: 'QA-Record-1',
  }), 'QA-Record-1-note');
});
