import test from 'node:test';
import assert from 'node:assert/strict';
import { linkageGapFinding, linkageCoverage } from '../scripts/lib/linkage-coverage.mjs';

// 417 个出厂包的联动率 73.7%；≥6 实体且 <25% 的只有 2/85，`tob__smart-eldercare-platform`
// (8/78) 是其中之一，也正是被评分写成头一条扣分的那个产品。
const named = (name, fields = []) => ({ name, fields: [{ name: 'title', type: 'text' }, ...fields] });
const flat = { entities: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(name => named(name)) };

test('实体多而一条关系都没有时报出来', () => {
  const finding = linkageGapFinding(flat);
  assert.equal(finding?.code, 'NOCODE_LINKAGE_ABSENT');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.unlinked.length, 7);
});

test('小产品不报 —— 三张互不相干的表是可以的产品决定', () => {
  assert.equal(linkageGapFinding({ entities: [named('A'), named('B'), named('C')] }), null);
});

test('被指向的那一端也算有线，反向子面板画在这一端', () => {
  const linked = {
    entities: [named('Elder'), ...['Bed', 'CarePlan', 'Visit', 'Med', 'Incident'].map(name =>
      named(name, [{ name: 'elder', type: 'relation', relationEntity: 'Elder' }]))],
  };
  const coverage = linkageCoverage(linked);
  assert.equal(coverage.linked, 6);
  assert.equal(coverage.hub, 'Elder');
  assert.equal(linkageGapFinding(linked), null);
});

test('刚过 25% 就不再说话 —— 阈值是标定出来的，不是随手写的', () => {
  const entities = ['A', 'B'].map(name => named(name, [{ name: 'p', type: 'relation', relationEntity: 'Hub' }]));
  const payload = { entities: [named('Hub'), ...entities, named('X'), named('Y'), named('Z'), named('W')] };
  const coverage = linkageCoverage(payload);
  assert.equal(coverage.linked, 3); // Hub + A + B
  assert.ok(coverage.ratio >= 0.25);
  assert.equal(linkageGapFinding(payload), null);
});

test('顶层 relations 数组也算 —— 出厂包用的是这个形状', () => {
  const packShaped = {
    entities: ['A', 'B', 'C', 'D', 'E', 'F'].map(name => named(name)),
    relations: [{ from: 'A', to: 'B' }, { from: 'C', to: 'D' }, { from: 'E', to: 'F' }],
  };
  assert.equal(linkageGapFinding(packShaped), null);
});

test('请求里的「关联/汇总」只作佐证附上，不作触发条件', () => {
  const finding = linkageGapFinding(flat, '合同要关联老人档案。\n档案页汇总照护、服药、监测数据。');
  assert.equal(finding.asked.length, 2);
  assert.equal(linkageGapFinding(flat, '').asked, undefined);
});
