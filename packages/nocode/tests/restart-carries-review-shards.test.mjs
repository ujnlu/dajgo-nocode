// redomain 要把 industry/fixture-review/ 的分片一起搬回来；手写载荷被剪的视图要在同一次
// scaffold 里要回来。两条都是 2026-09-07 Masader 转录里各花过几分钟的重复劳动。
import test from 'node:test';
import assert from 'node:assert/strict';
import { authoredPrunedEntities, restoreReviewShards, REVIEW_SHARDS } from '../scripts/scaffold.mjs';

test('审校分片按文件搬回，坏 JSON 跳过，空目录返回 null', async () => {
  const written = [];
  const files = { [`${REVIEW_SHARDS}/Donor.json`]: '{"entity":"Donor","records":[]}', [`${REVIEW_SHARDS}/Broken.json`]: '{oops' };
  const result = await restoreReviewShards('/tmp/app', '/tmp/gone', {
    list: Object.keys(files),
    readSource: async relative => files[relative] ?? null,
    writeTarget: async (relative, contents) => written.push([relative, contents]),
  });
  assert.deepEqual(written.map(([relative]) => relative), [`${REVIEW_SHARDS}/Donor.json`]);
  assert.deepEqual(result.shards, ['Donor']);
  assert.match(result.carried, /--apply --reviewed/u);
  assert.equal(await restoreReviewShards('/tmp/app', '/tmp/gone', { list: [], readSource: async () => null }), null);
});

test('被剪视图映射回载荷实体，只认载荷自己声明的视图', () => {
  const definition = { app: { views: [
    { id: 'tenants', entity: 'Tenant' }, { id: 'storefront', entity: 'Product' },
    { id: 'products', entity: 'Product' }, { id: 'dashboard', entities: ['Donation', 'Donor'] },
    { id: 'donors', entity: 'Donor' },
  ] } };
  assert.deepEqual(
    authoredPrunedEntities(['tenants', 'storefront', 'products', 'payment-submission-form'], definition),
    ['Tenant', 'Product'],
    '不在载荷里的 payment-submission-form 不映射；同一实体的两个视图只记一次',
  );
  assert.deepEqual(authoredPrunedEntities([], definition), []);
});
