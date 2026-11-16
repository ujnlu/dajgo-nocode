// 产品说阿拉伯语，而它的记录说英文。
//
// 播种器对没有词表的语言是故意不写值的（`vocabularyLanguage()` 只认 zh 和 en），理由是
// 「一个产品不说的语言里的值，读起来再像也是错的」。那条推理成立，它留下的洞是：之后没有
// 任何一处要求有人把这些值写出来。于是外壳、标签、方向全是阿拉伯语的控制台，可以带着满屏
// 拉丁字母的行交付，每一道门都是绿的。
import assert from 'node:assert/strict';
import test from 'node:test';

import { seedLanguageMismatch } from '../scripts/fixture-quality.mjs';

const fields = new Map([['Patient', [
  { name: 'name', type: 'text' },
  { name: 'note', type: 'longText' },
  { name: 'code', type: 'text' },
  { name: 'visitDate', type: 'date' },
]]]);

const patients = records => [{ entity: 'Patient', mode: 'initial-data', records }];

test('an Arabic product whose rows are English is named', () => {
  const found = seedLanguageMismatch(patients([
    { name: 'Mariam Saleh', note: 'Paid in full at reception', code: 'PMP-001' },
    { name: 'Ibrahim Aziz', note: 'Partial payment', code: 'PMP-002' },
  ]), fields, 'ar-SA');
  assert.equal(found?.script, 'Arabic');
  assert.deepEqual(found.entities.map(row => row.entity), ['Patient']);
});

test('rows written in the product’s own language pass', () => {
  assert.equal(seedLanguageMismatch(patients([
    { name: 'مريم صالح', note: 'دُفع بالكامل عند الاستقبال', code: 'PMP-001' },
    { name: 'إبراهيم عزيز', note: 'دفعة جزئية', code: 'PMP-002' },
  ]), fields, 'ar-SA'), null);
});

test('a Latin-script product has nothing to answer here', () => {
  // 播种器的英文词表就是这些产品自己的语言，所以这条检查对它们不出声。
  const english = patients([
    { name: 'Mariam Saleh', note: 'Paid in full', code: 'A1' },
    { name: 'Ibrahim Aziz', note: 'Partial', code: 'A2' },
  ]);
  assert.equal(seedLanguageMismatch(english, fields, 'en-US'), null);
  assert.equal(seedLanguageMismatch(english, fields, 'pt-BR'), null);
  assert.equal(seedLanguageMismatch(english, fields, null), null);
});

test('codes and dates do not count either way', () => {
  // 编号和日期在任何语言里都长这样：拿它们当「不是本地语言」的证据，就会把每个产品都判红。
  assert.equal(seedLanguageMismatch(patients([
    { code: 'PMP-20260821-001', visitDate: '2026-08-21' },
    { code: 'PMP-20260820-002', visitDate: '2026-08-20' },
  ]), fields, 'ja-JP'), null);
});
