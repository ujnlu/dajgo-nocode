// 照着 shape 那一行写出来的 `derived: {…}` 对象，编译器一个读者都没有。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-derived-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '销售系统，需要按 16% 计算税额。');
  return dir;
}
const find = f => f.find(row => row.code === 'NOCODE_DERIVED_OBJECT_UNREAD');

test('对象写法被拦住，并说清该写哪个键', async () => {
  const payload = { name: 'POS', entities: [{ name: 'Venta', label: 'Ventas', primaryField: 'folio', fields: [
    { name: 'folio', label: 'Folio', type: 'text', required: true },
    { name: 'subtotal', label: 'Subtotal', type: 'currency', required: true },
    { name: 'iva', label: 'IVA', type: 'currency', derived: { type: 'formula', formula: 'subtotal * 0.16' } },
    { name: 'lineas', label: 'Líneas', type: 'number',
      derived: { type: 'rollup', entity: 'Linea', via: 'venta', field: 'importe', aggregate: 'sum' } },
  ] }] };
  const finding = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding, '必须报出来');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.fields.map(row => row.field), ['iva', 'lineas']);
  assert.deepEqual(finding.fields[0].rewrite, { formula: 'subtotal * 0.16' });
  assert.equal(finding.fields[1].rewrite.rollup.via, 'venta');
});

test('编译器真的读的那三种写法一个都不报', async () => {
  const payload = { name: 'POS', entities: [{ name: 'Venta', label: 'Ventas', primaryField: 'folio', fields: [
    { name: 'folio', label: 'Folio', type: 'text', required: true },
    { name: 'iva', label: 'IVA', type: 'currency', formula: 'subtotal * 0.16' },
    { name: 'lineas', label: 'Líneas', type: 'number',
      rollup: { entity: 'Linea', via: 'venta', field: 'importe', aggregate: 'sum' } },
    { name: 'creado', label: 'Creado', type: 'datetime', derived: true },
  ] }] };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});
