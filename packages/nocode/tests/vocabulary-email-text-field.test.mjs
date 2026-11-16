// 五个实体的邮箱列共 60 格「待补充」上了一份 HR 交付的页面。列是 `text` —— 作者按
// `email-phone-seeds-stripped` 的教训避开了会被剥离的 `email` 类型 —— 而词表刻意没有邮箱家族。
import assert from 'node:assert/strict';
import test from 'node:test';
import { vocabularyValue } from '../scripts/value-vocabulary.mjs';

test('a text column labelled 邮箱 gets an identity-anchored address on a reserved domain', () => {
  assert.equal(vocabularyValue({ name: 'email', label: '邮箱', type: 'text', ownerEntity: 'Employee' }, 0, 'zh'), 'employee01@mail.test');
  assert.equal(vocabularyValue({ name: 'candidateEmail', label: '候选人邮箱', type: 'text' }, 11, 'zh'), 'candidate12@mail.test');
  assert.equal(vocabularyValue({ name: 'contactEmail', label: 'Contact e-mail', type: 'text' }, 2, 'en'), 'contact03@mail.test');
  // 十二条记录十二个地址,不重复。
  const values = new Set(Array.from({ length: 12 }, (_, index) => vocabularyValue({ name: 'email', label: '邮箱', type: 'text' }, index, 'zh')));
  assert.equal(values.size, 12);
});

test('an email-typed column is still left to the platform, which strips it', () => {
  assert.equal(vocabularyValue({ name: 'email', label: '邮箱', type: 'email' }, 0, 'zh'), undefined);
});

test('the address never uses the bootstrap fallback domain forge flags as a placeholder', () => {
  assert.doesNotMatch(vocabularyValue({ name: 'email', label: '邮箱', type: 'text' }, 0, 'zh'), /@example\.(?:com|invalid)$/u);
});
