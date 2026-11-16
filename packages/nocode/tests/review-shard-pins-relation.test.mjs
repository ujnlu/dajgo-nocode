// 审校分片里作者写下的关系值,只要点得中目标分片审校后的某条身份,就按作者的来;
// 点不中的照旧按位置沿用计划里的配对。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeReviewShards } from '../scripts/fixtures.mjs';

const contract = { entities: [
  { name: 'Restaurant', fields: [{ name: 'name', type: 'text' }] },
  { name: 'MealRecord', fields: [{ name: 'title', type: 'text' }, { name: 'restaurant', type: 'relation', relationEntity: 'Restaurant' }] },
] };
const plan = { fixtures: { entities: [
  { entity: 'Restaurant', identityField: 'name', records: [{ name: '식당 No. 1' }, { name: '식당 No. 2' }] },
  { entity: 'MealRecord', identityField: 'title', records: [
    { title: '기록 No. 1', restaurant: '식당 No. 1' }, { title: '기록 No. 2', restaurant: '식당 No. 2' } ] },
] } };

test('作者写下的关系值命中审校后的目标身份 → 按作者的;写错的 → 按位置配对并随改名重连', () => {
  const shards = [
    { entity: 'Restaurant', records: [{ name: '명동 손칼국수' }, { name: '카페 온화' }] },
    { entity: 'MealRecord', records: [
      { title: '커피', restaurant: '카페 온화' },       // 与位置配对(식당 No. 1 → 명동)相反,作者点名了 카페
      { title: '국수', restaurant: '없는 식당' } ] },   // 点不中 → 沿用 식당 No. 2 → 改名后 카페 온화
  ];
  const { merged, problems, renamed } = mergeReviewShards(plan, shards, contract);
  assert.deepEqual(problems, []);
  assert.equal(renamed, 4, "两张分片各改了两条身份");
  const meals = merged.fixtures.entities.find(e => e.entity === 'MealRecord').records;
  assert.equal(meals[0].restaurant, '카페 온화');
  assert.equal(meals[1].restaurant, '카페 온화');
});

test('分片没写关系值时行为不变:按位置沿用并随改名重连', () => {
  const shards = [
    { entity: 'Restaurant', records: [{ name: '명동 손칼국수' }, { name: '카페 온화' }] },
    { entity: 'MealRecord', records: [{ title: '국수' }, { title: '커피' }] },
  ];
  const { merged } = mergeReviewShards(plan, shards, contract);
  const meals = merged.fixtures.entities.find(e => e.entity === 'MealRecord').records;
  assert.deepEqual(meals.map(m => m.restaurant), ['명동 손칼국수', '카페 온화']);
});
