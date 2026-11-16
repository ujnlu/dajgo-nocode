import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { segmentsOf } from '../scripts/derive-domain.mjs';

// `domainEcho` 是一个纯子串比较，所以它对 Unicode 的**形式**敏感，而不只对文字敏感。
//
// 带 hamza 的阿拉伯字母（أ إ آ ئ）在 NFD 下分解成基字母加组合符：`أفراد العائلة` NFC 是
// 13 个码点、NFD 是 15 个，两串互不包含。请求文本常常是从 PDF 或网页粘来的、payload 是
// 模型现写的，两边落在不同形式上完全正常——那时这个门会把一份完全正确的 payload 判成
// 「为另一个产品写的」，而它给出的修复路径是去改标签，也就是为了过门把产品做坏
// （这正是这个门自己的注释反复警告的那件事）。

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');

test('the Arabic labels that motivated this really are form-sensitive', () => {
  // 不是所有阿拉伯语都受影响，所以这条先证明前提成立：受影响的恰好是带 hamza 的那些。
  const sensitive = 'أفراد العائلة';
  assert.notEqual(sensitive.normalize('NFC'), sensitive.normalize('NFD'));
  assert.ok(!sensitive.normalize('NFC').includes(sensitive.normalize('NFD')),
    '两种形式互不包含 —— 这就是子串匹配会漏掉的原因');
  // 而这些不带 hamza 的两种形式相同：规范化解释不了它们的失配，别把它当万能解释。
  for (const plain of ['المرضى', 'الموردون', 'دليل الفحوصات']) {
    assert.equal(plain.normalize('NFC'), plain.normalize('NFD'));
  }
});

test('the gate folds both sides to NFC before comparing', () => {
  assert.match(source, /normalize\('NFC'\)\.toLowerCase\(\)/u,
    'fold() 不见了 —— 两边不再规范化，带组合符的标签会再次假阴性');
  assert.match(source, /const haystack = fold\(text\);/u, '请求文本这一侧没有规范化');
  assert.match(source, /haystack\.includes\(fold\(word\)\)/u, '标签这一侧没有规范化');
});

test('splitting a bilingual label still works on the separators that pair two names', () => {
  // 这次粘回来的那批标签用的是中间点，不是斜杠 —— 分隔符表里两个都要在。
  assert.deepEqual(segmentsOf('Patients · المرضى'), ['Patients', 'المرضى']);
  assert.deepEqual(segmentsOf('患者 / المريض'), ['患者', 'المريض']);
  // 单个名字不能被拆散：空格和连字符不是分隔符。
  assert.deepEqual(segmentsOf('Purchase Order'), ['Purchase Order']);
  assert.deepEqual(segmentsOf('e-commerce'), ['e-commerce']);
});
