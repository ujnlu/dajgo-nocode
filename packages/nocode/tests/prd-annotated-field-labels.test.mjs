import test from 'node:test';
import assert from 'node:assert/strict';
import { statedFields, isFieldLabel } from '../scripts/prd-prose.mjs';

test('short field labels keep long parenthetical format documentation', () => {
  for (const label of ['患者ID（PMP+日期+唯一编号）', '订单号（地区代码+年月日+六位序列号）', '资产码 (region + acquisition date + sequence)']) {
    assert.equal(isFieldLabel(label), true, label);
    assert.ok(statedFields(`名称、${label}、登记日期`).includes(label));
  }
});

test('annotations do not turn a clause or an overlong label into a field', () => {
  assert.equal(isFieldLabel('必须使用不可变编号（地区+序列号）'), false);
  assert.equal(isFieldLabel('这是一句远远超过字段名长度限制的描述（说明）'), false);
  assert.equal(isFieldLabel('姓名（英文）', new Set(['姓名'])), false);
});
