// `--apply --reviewed` 的两条误拒,都在一份允许重复车牌的安保台账上实测撞到:
//   1. `multiSelect` 存的是数组,种子器自己就这么写,审校原样交回却被整个 `String()` 后去闭集里找;
//   2. `primaryFieldRepeats` 的实体一旦被别的实体的关系指着,重复就一律拒绝——哪怕种子里没有
//      一条关系值指向重复的那个标识。
// 判据:数组逐项查;重复只在**真的被引用**时才歧义。
import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewProblems } from '../scripts/fixtures.mjs';

const contract = {
  entities: [
    { name: 'Vehicle', fields: [
      { name: 'plateNo', label: '차량 번호', type: 'text', required: true },
      { name: 'category', label: '우선 분류', type: 'select', options: [{ value: 'A' }, { value: 'B' }] },
      { name: 'categories', label: '해당 분류 전체', type: 'multiSelect', options: [{ value: 'A' }, { value: 'B' }] },
    ] },
    { name: 'SearchLog', fields: [
      { name: 'keyword', label: '검색어', type: 'text', required: true },
      { name: 'vehicle', label: '일치 차량', type: 'relation', relationEntity: 'Vehicle' },
    ] },
  ],
};
const request = {
  entities: [
    { entity: 'Vehicle', identityField: 'plateNo', identityRepeats: true, expectedStates: [], mode: 'initial-data' },
    { entity: 'SearchLog', identityField: 'keyword', identityRepeats: true, expectedStates: [], mode: 'initial-data' },
  ],
};
const reviewed = (vehicles, logs) => ({ fixtures: { entities: [
  { entity: 'Vehicle', identityField: 'plateNo', records: vehicles },
  { entity: 'SearchLog', identityField: 'keyword', records: logs },
] } });

test('a multiSelect array whose every item is a declared option passes; one stray item is named', () => {
  const ok = reviewProblems(reviewed(
    [{ plateNo: 'X1', category: 'A', categories: ['A', 'B'] }],
    [{ keyword: 'k' }],
  ), request, contract);
  assert.deepEqual(ok.filter(p => /declared options/.test(p)), []);
  const bad = reviewProblems(reviewed(
    [{ plateNo: 'X1', category: 'A', categories: ['A', 'C'] }],
    [{ keyword: 'k' }],
  ), request, contract);
  assert.equal(bad.filter(p => /categories is \["A","C"\], which is not one of its declared options/.test(p)).length, 1);
});

test('an array on a single-value closed set is refused as an array, not waved through as its String()', () => {
  // `[['A']]` 经 `String()` 成 'A' 恰好在集合里 —— 一个 select 列会存进一个数组而没人出声。
  const bad = reviewProblems(reviewed(
    [{ plateNo: 'X1', category: ['A'], categories: ['A'] }],
    [{ keyword: 'k' }],
  ), request, contract);
  assert.equal(bad.filter(p => /category is \["A"\], an array on a single-value field/.test(p)).length, 1);
});

test('a repeated identity on a primaryFieldRepeats entity passes while no seeded relation points at it', () => {
  const problems = reviewProblems(reviewed(
    [{ plateNo: '45나7890', category: 'A' }, { plateNo: '45나7890', category: 'B' }, { plateNo: '12가3456', category: 'A' }],
    [{ keyword: '3456', vehicle: '12가3456' }],
  ), request, contract);
  assert.deepEqual(problems.filter(p => /repeats the identity/.test(p)), []);
});

test('the same repeat is refused, naming the reference, once a seeded relation points at the shared identity', () => {
  const problems = reviewProblems(reviewed(
    [{ plateNo: '45나7890', category: 'A' }, { plateNo: '45나7890', category: 'B' }],
    [{ keyword: '7890', vehicle: '45나7890' }],
  ), request, contract);
  const hit = problems.filter(p => /repeats the identity "45나7890"/.test(p));
  assert.equal(hit.length, 1);
  assert.match(hit[0], /a seeded record references "45나7890"/);
});

test('without primaryFieldRepeats a repeat is still a defect', () => {
  const noRepeats = { entities: request.entities.map(e => ({ ...e, identityRepeats: false })) };
  const problems = reviewProblems(reviewed(
    [{ plateNo: 'X1', category: 'A' }, { plateNo: 'X1', category: 'B' }],
    [{ keyword: 'k' }],
  ), noRepeats, contract);
  assert.equal(problems.filter(p => /two records sharing one is a defect/.test(p)).length, 1);
});
