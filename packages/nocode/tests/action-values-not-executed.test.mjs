// 动作级 values 没有执行者:编译通过、按钮画出来、按下去 200 而记录不变。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck, actionValuesNothingExecutes } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-actionvalues-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '库存支持增减操作。');
  return dir;
}
const base = { name: '库存', entities: [{ name: 'Product', label: '商品', primaryField: 'name', fields: [
  { name: 'name', label: '名称', type: 'text', required: true }, { name: 'stock', label: '库存', type: 'number' } ] }] };

test('动作本身带 values 被拒,并指向 workflow 步骤写法', async () => {
  const payload = { ...base, actions: [{ id: 'restock', label: '+1', entity: 'Product', type: 'update_record', values: { stock: '$record.stock + 1' } }] };
  const found = (await derivePrecheck(await root(), JSON.stringify(payload))).find(row => row.code === 'NOCODE_ACTION_VALUES_NOT_EXECUTED');
  assert.ok(found, 'reported');
  assert.equal(found.severity, 'block');
  assert.deepEqual(found.actions, [{ id: 'restock', entity: 'Product', type: 'update_record', values: ['stock'] }]);
  assert.match(found.fix, /run_workflow/u);
});

test('run_workflow 动作与不带 values 的动作不报', () => {
  assert.deepEqual(actionValuesNothingExecutes({ actions: [
    { id: 'a', type: 'run_workflow', workflowId: 'wf', values: { x: 1 } },
    { id: 'b', type: 'update_record' },
    { id: 'c', type: 'create_record', values: null } ] }), []);
});
