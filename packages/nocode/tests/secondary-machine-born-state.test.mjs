// 建单时每一台状态机都预填出生态,不只是视图点名的那一台。
//
// 实测一份处方台:Order 的 `status` 是生命周期,`paymentStatus` 是第二台;建单被
// 「Bitte zuerst Zahlungsstatus wählen.」拦住,而它唯一诚实的答案就是没有任何迁移到达的
// `zahlung offen`。两个建单面(弹窗与独立建单页)都要接,漏一个就是「helper 只接了 2/7」的翻版。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = (name) => readFile(path.join(ROOT, 'template-fragment', 'structures', name), 'utf8');

test('form-sections exports bornStatesOf and createFormFieldsFor drops a list of fields', async () => {
  const source = await structure('form-sections.ts');
  assert.match(source, /export function bornStatesOf\(/u);
  assert.match(source, /if \(machine\.entity !== entity \|\| !machine\.lifecycle/u, '只有带迁移的机器算数');
  assert.match(source, /lifecycleField\?: string \| readonly string\[\] \| null/u);
});

for (const name of ['record-form-dialog.tsx', 'entity-view-adapters.tsx']) {
  test(`${name} seeds every machine's born state and drops those fields from the create form`, async () => {
    const source = await structure(name);
    assert.match(source, /bornStatesOf\(CONTRACT\.stateMachines, entity\)/u);
    assert.match(source, /\.\.\.born,\n\s*\.\.\.\(lifecycle && opening !== null/u, '出生态先铺,视图点名的那一台最后盖');
    const drops = source.match(/createFormFieldsFor\([^,]+, \[\.\.\.\(lifecycle \? \[lifecycle\.field\] : \[\]\), \.\.\.Object\.keys\(born\)\]/gu) ?? [];
    assert.ok(drops.length >= 2, `${name}: 建单字段筛选与 seed 两处都要把出生态字段拿掉,找到 ${drops.length} 处`);
  });
}
