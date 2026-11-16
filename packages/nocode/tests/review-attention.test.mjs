// 审校的范围是「被点名的问题」，不是「每一个实体」。
//
// 一次实测的智慧养老交付：81 个实体，`--review --split` 写 81 个分片，指引说「一片一个
// agent」，模型照做 —— 24 分钟，全是逐格改 JSON；命令本身 18 秒。被报出来的问题只点名了
// 3 个实体，其中最大的一条（「记录不说产品的语言」）还是假的：`CP-0001` 这种编号被当成
// 了外文。这里钉住两半：编号不算外文；审校名单 = 问题点名的实体，按计划顺序。
import assert from 'node:assert/strict';
import test from 'node:test';

import { CODE_SHAPED, fixtureQualityProblems, seedLanguageMismatch } from '../scripts/fixture-quality.mjs';
import { reviewAttention } from '../scripts/fixtures.mjs';

const CARE_PLAN_FIELDS = [
  { name: 'planNo', label: '计划号', type: 'text', required: true },
  { name: 'planType', label: '计划类型', type: 'select', options: ['日常照护', '康复训练'] },
  { name: 'owner', label: '责任护士', type: 'user' },
  { name: 'tenant', label: '机构', type: 'text', required: true },
];

const carePlans = Array.from({ length: 12 }, (_, index) => ({
  planNo: `CP-${String(index + 1).padStart(4, '0')}`,
  planType: index % 2 ? '康复训练' : '日常照护',
  owner: ['陈伟', '李娜', '赵敏'][index % 3],
  tenant: index % 2 ? 'T-2075' : 'T-1042',
}));

test('identifier columns are not foreign text: a zh-CN product whose only text columns are codes passes', () => {
  // 12 records × 2 code columns = 24 cells with Latin letters and no Han — the exact
  // shape that reported CarePlan (0/24) on the eldercare console.
  const fields = new Map([['CarePlan', CARE_PLAN_FIELDS]]);
  const found = seedLanguageMismatch([{ entity: 'CarePlan', mode: 'initial-data', records: carePlans }], fields, 'zh-CN');
  assert.equal(found, null);
});

test('the code shape is uppercase ASCII with at least one digit; a lowercase letter is still prose', () => {
  for (const code of ['CP-0001', 'T-1042', 'MRZH-20260907-001', '40GP', 'Q-A-012', 'MRK8891023', 'SKU 12', 'A-01']) {
    assert.ok(CODE_SHAPED.test(code), `${code} should read as an identifier`);
  }
  for (const prose of ['Ricardo Alves', 'v3.1', 'LR-0001-v1', 'Poppins', 'PAID', 'Móveis Aurora Ltda', '3号楼']) {
    assert.ok(!CODE_SHAPED.test(prose), `${prose} should not read as an identifier`);
  }
});

test('a real mismatch still fires, and names every offending entity on the problem', async () => {
  const fields = new Map([
    ['Customer', [{ name: 'name', type: 'text' }, { name: 'code', type: 'text' }]],
    ['Supplier', [{ name: 'name', type: 'text' }]],
    ['CarePlan', CARE_PLAN_FIELDS],
  ]);
  const latin = ['Móveis Aurora Ltda', 'TecnoLar Comércio SA', 'Ricardo Alves', 'Casa & Cozinha Import'];
  const plan = [
    { entity: 'Customer', mode: 'initial-data', records: latin.map((name, i) => ({ name, code: `CU-${i}` })) },
    { entity: 'Supplier', mode: 'initial-data', records: latin.map(name => ({ name })) },
    { entity: 'CarePlan', mode: 'initial-data', records: carePlans },
  ];
  const { problems } = await fixtureQualityProblems(plan, fields, { locale: 'zh-CN' });
  const language = problems.filter(problem => /language this product speaks/u.test(problem.what));
  assert.equal(language.length, 1);
  assert.deepEqual(language[0].entities, ['Customer', 'Supplier']);
  // A language the generator holds a table for is not told "the generator cannot write
  // this language"; it is told which entities to write, and that codes are not counted.
  assert.match(language[0].detail, /holds a `zh` vocabulary/u);
  assert.match(language[0].detail, /Identifier columns/u);
  assert.doesNotMatch(language[0].detail, /for every other language/u);
});

test('reviewAttention lists exactly the entities problems name, in plan order, with their problems', () => {
  const entities = [{ entity: 'Resident' }, { entity: 'Bed' }, { entity: 'CarePlan' }, { entity: 'Capability312' }];
  const problems = [
    { entity: 'Capability312', what: 'one value copied into two fields', detail: '`notes` and `role`' },
    { entity: 'Bed', what: 'value is the unresolved placeholder, and renders verbatim', detail: '5 cells' },
    { entity: 'Capability312', what: 'one value copied into two fields', detail: '`recordNo` and `region`' },
    { entity: 'Bed', entities: ['Bed', 'CarePlan'], what: 'seed values are not in the language this product speaks' },
  ];
  assert.deepEqual(reviewAttention(problems, entities), [
    { entity: 'Bed', problems: ['value is the unresolved placeholder, and renders verbatim', 'seed values are not in the language this product speaks'] },
    { entity: 'CarePlan', problems: ['seed values are not in the language this product speaks'] },
    { entity: 'Capability312', problems: ['one value copied into two fields'] },
  ]);
  assert.deepEqual(reviewAttention([], entities), []);
  // An entity a problem names that the plan no longer carries is still listed, last.
  assert.deepEqual(reviewAttention([{ entity: 'Ghost', what: 'x' }], entities), [{ entity: 'Ghost', problems: ['x'] }]);
});
