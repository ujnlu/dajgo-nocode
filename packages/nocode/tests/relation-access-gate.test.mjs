// 契约那一侧的同一道门。判据共用，这里钉的是它读两份文件的方式：
// 授权读编译后的 `contract.ts`（`access: '*'`、`inherits` 和行级表达式都已经解析掉了），
// `subject` 读 `industry/final-app-definition.json` —— 契约投影不带这个键，
// 读不到它就只报不拦，因为一道判据缺了豁免条件还硬拦，拦掉的会是对的产品。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { relationAccessGate } from '../scripts/relation-access.mjs';
import { scratchDir } from './paths.mjs';

const CONTRACT = {
  name: '智慧医养平台',
  defaultRole: 'clinical_staff',
  entities: [{
    name: 'Staff',
    label: '医护人员',
    primaryField: 'name',
    fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
  }, {
    name: 'HealthAssessment',
    label: '健康评估',
    primaryField: 'assessmentNo',
    fields: [
      { name: 'assessmentNo', label: '评估号', type: 'text', required: true },
      { name: 'assessor', label: '评估人', type: 'relation', relationEntity: 'Staff', required: true },
    ],
  }],
  roles: [{
    id: 'clinical_staff',
    label: '医护人员',
    entityPermissions: {
      Staff: { read: false, create: false, update: false, delete: false },
      HealthAssessment: { read: true, create: true, update: true, delete: false },
    },
  }],
  views: [],
};

async function appRoot({ contract = CONTRACT, definition } = {}) {
  const root = await scratchDir('nocode-relgate-');
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await writeFile(path.join(root, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
  if (definition !== undefined) {
    await mkdir(path.join(root, 'industry'), { recursive: true });
    await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(definition));
  }
  return root;
}

const authored = roles => ({ app: { roles: { roles } } });

test('必填关系的目标读不到、角色能新建 —— fail，并逐条点名', async () => {
  const gate = await relationAccessGate(await appRoot({
    definition: authored({ clinical_staff: { entities: {} } }),
  }));
  assert.equal(gate.status, 'fail');
  assert.match(gate.problems.join('\n'), /clinical_staff 建 健康评估 时必须填「评估人」/u);
  assert.match(gate.problems.join('\n'), /医护人员 这个角色读不到/u);
});

test('读得到就是 pass', async () => {
  const contract = JSON.parse(JSON.stringify(CONTRACT));
  contract.roles[0].entityPermissions.Staff.read = true;
  const gate = await relationAccessGate(await appRoot({
    contract, definition: authored({ clinical_staff: { entities: {} } }),
  }));
  assert.equal(gate.status, 'pass');
});

test('契约里没有 subject，所以豁免读作者那一份 —— 绑定到本人时 pass', async () => {
  const gate = await relationAccessGate(await appRoot({
    definition: authored({ clinical_staff: { subject: { entity: 'Staff' }, entities: {} } }),
  }));
  assert.equal(gate.status, 'pass');
});

test('读不到 final-app-definition.json 时只报不拦', async () => {
  const gate = await relationAccessGate(await appRoot());
  assert.equal(gate.status, 'pass');
  assert.match(gate.detail, /只报不拦/u);
  assert.ok(gate.problems.length > 0, '不拦，但必须说出来');
});

test('读不出契约本身是 fail —— 一道没跑的门不能报绿', async () => {
  const root = await scratchDir('nocode-relgate-none-');
  const gate = await relationAccessGate(root);
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /读不出/u);
});
