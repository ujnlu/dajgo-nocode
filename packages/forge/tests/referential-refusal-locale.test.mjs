// 引用完整性的拒绝也是说给读者听的一句话，所以它也要说这个产品的语言。
//
// 实测（Lawvia Pro 之后的一份 pt-BR 租赁台账）：删掉一个带 2 份合同、1 个活动和 2 份预算的
// 客户，服务端答 409 —— 判据是对的，句子是中文：「还有 5 条记录引用它（Contrato 2、Evento 1、
// Orçamento 2），先处理这些记录再删除」。`repository.ts` 里那一句是写死的字面量，而同一个仓库
// 里 26 句拒绝早就有一张按 `domainPlan.locale` 取的表（`upload-values.ts` 的 `REFUSALS`）。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { register } from 'node:module';

const ADAPTER = path.join(
  path.dirname(new URL(import.meta.url).pathname), '..', '..',
  'shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
let values;
test.before(async () => {
  register('./adapter-resolver.mjs', import.meta.url);
  values = await import(path.join(ADAPTER, 'upload-values.ts'));
});

test('the still-referenced refusal is spoken in the product’s own language', () => {
  const shape = { count: 5, detail: 'Contrato 2, Evento 1, Orçamento 2' };
  values.useRefusalLocale('pt-BR');
  const pt = values.refuse('record.stillReferenced', shape);
  assert.match(pt, /registro\(s\) que fazem referência/u);
  assert.match(pt, /Contrato 2, Evento 1, Orçamento 2/u, 'the referrer list is carried through');
  assert.match(pt, /\b5\b/u);
  assert.doesNotMatch(pt, /[一-鿿]/u, 'no Chinese on a Portuguese product');

  values.useRefusalLocale('tr-TR');
  assert.match(values.refuse('record.stillReferenced', shape), /kayıt kullanıyor/u);

  values.useRefusalLocale('en-US');
  assert.match(values.refuse('record.stillReferenced', shape), /still reference this one/u);

  // 中文产品拿到的仍然是原来那句话。
  values.useRefusalLocale('zh-CN');
  assert.match(values.refuse('record.stillReferenced', shape), /还有 5 条记录引用它/u);
});

test('repository.ts asks the table instead of carrying the sentence itself', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(path.join(ADAPTER, 'repository.ts'), 'utf8');
  assert.match(source, /refuse\('record\.stillReferenced'/u);
  assert.doesNotMatch(source, /条记录引用它`/u, 'the hardcoded Chinese literal is gone');
});
