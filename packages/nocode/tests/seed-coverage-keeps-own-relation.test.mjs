// 关系覆盖链接不能改写记录自己已经写好的关系值。
//
// `fixturesByIdentity` 按标识串建索引;标识会重复的实体(`primaryFieldRepeats`,三条发票行都叫
// 「Tomate Italiano cx 20 kg」)只留最后一条。为第一行写的覆盖链接落到最后一行上,把它的 `nota`
// 改成第一行的发票 —— 实测订单 PED-0001「已发 850 / 缺口 −450」,而它只订了 400。
import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedFile } from './paths.mjs';

const field = (name, extra = {}) => ({ name, label: name, logicalType: 'text', sourceType: 'text', nullable: true, ...extra });
const plan = {
  entities: [
    { name: 'Nota', label: 'Nota', primaryField: 'numero', fields: [field('numero', { nullable: false })] },
    { name: 'Item', label: 'Item', primaryField: 'descricao', fields: [
      field('descricao', { nullable: false }),
      field('nota', { logicalType: 'relation', sourceType: 'relation', relation: 'Nota' }),
      field('quantidade', { logicalType: 'number', sourceType: 'number' }),
    ] },
  ],
  policies: [], workflows: [], actions: [], queries: [],
};
const fixturePlan = {
  schemaVersion: 1, mode: 'initial-data',
  entities: [
    { entity: 'Nota', identityField: 'numero', mode: 'initial-data', records: [{ numero: '001245' }, { numero: '000297' }] },
    { entity: 'Item', identityField: 'descricao', identityRepeats: true, mode: 'initial-data', records: [
      { descricao: 'Tomate Italiano cx 20 kg', nota: '001245', quantidade: 400 },
      { descricao: 'Tomate Italiano cx 20 kg', nota: '000297', quantidade: 450 },
    ] },
  ],
  relationships: [{ key: 'Item-nota-Nota', sourceEntity: 'Item', targetEntity: 'Nota', sourceField: 'nota',
    sourceRecordIdField: 'descricao', targetRecordIdField: 'numero',
    coverage: [{ sourceRecordId: 'Tomate Italiano cx 20 kg', targetRecordId: '001245' }] }],
};

test('标识重复时,覆盖链接不把第二条记录的 nota 改成第一条的发票', async () => {
  const module = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts'));
  const fixtures = module.buildDemoFixtures(plan, 0, fixturePlan);
  const items = fixtures.filter(row => row.entity === 'Item').map(row => row.data);
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(row => row.nota), ['001245', '000297'], 'each line keeps the invoice its own record names');
});

test('记录自己没写关系值时,覆盖链接照旧填上目标的标识', async () => {
  const module = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts'));
  const blank = JSON.parse(JSON.stringify(fixturePlan));
  delete blank.entities[1].records[0].nota;
  blank.entities[1].records.pop();
  const fixtures = module.buildDemoFixtures(plan, 0, blank);
  assert.equal(fixtures.find(row => row.entity === 'Item')?.data.nota, '001245');
});
