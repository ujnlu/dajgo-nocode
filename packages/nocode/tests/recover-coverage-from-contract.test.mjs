// 覆盖链接以契约为准：计划里缺的关系（scaffold 时一端被剪）按 forge 的键拼法补出来，
// 链接从记录里读，全部写上。实测（2026-09-07 Masader）缺这一步 `--apply --reviewed` 连报 4 次。
import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverRelationshipCoverage } from '../scripts/fixtures.mjs';

const contract = { entities: [
  { name: 'Tenant', fields: [{ name: 'name', type: 'text' }] },
  { name: 'Donor', fields: [{ name: 'name', type: 'text' }, { name: 'charity', type: 'relation', relationEntity: 'Tenant' }] },
  { name: 'Donation', fields: [
    { name: 'reference', type: 'text' },
    { name: 'donor', type: 'relation', relationEntity: 'Donor' },
    { name: 'charity', type: 'relation', relationEntity: 'Tenant' },
  ] },
] };
const plan = { fixtures: {
  entities: [
    { entity: 'Tenant', identityField: 'name', records: [{ name: '光明' }, { name: '希望' }] },
    { entity: 'Donor', identityField: 'name', records: [{ name: '甲', charity: '光明' }, { name: '乙', charity: '希望' }] },
    { entity: 'Donation', identityField: 'reference', records: [{ reference: 'D1', donor: '甲', charity: '光明' }] },
  ],
  relationships: [{ key: 'Donation-donor-Donor', sourceEntity: 'Donation', targetEntity: 'Donor', sourceField: 'donor', coverage: [] }],
} };

test('计划里缺的关系按契约补出来，键与 forge relationshipKeys 一致，链接全部写上', () => {
  const out = recoverRelationshipCoverage(plan, contract);
  assert.deepEqual(out.map(relation => relation.key), ['Donation-donor-Donor', 'Donor-charity-Tenant', 'Donation-charity-Tenant']);
  assert.deepEqual(out.find(relation => relation.key === 'Donor-charity-Tenant').coverage,
    [{ sourceRecordId: '甲', targetRecordId: '光明' }, { sourceRecordId: '乙', targetRecordId: '希望' }]);
  assert.deepEqual(out[0].coverage, [{ sourceRecordId: 'D1', targetRecordId: '甲' }]);
});

test('没有契约时行为不变：只给计划里已有的关系补链接', () => {
  const out = recoverRelationshipCoverage(plan);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].coverage, [{ sourceRecordId: 'D1', targetRecordId: '甲' }]);
});
