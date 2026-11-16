import test from 'node:test';
import assert from 'node:assert/strict';
import { computationGapFinding, computationCoverage } from '../scripts/lib/computation-coverage.mjs';

// 417 个出厂包里,有金额列的 290 个,声明过 derived/rollup/formula 的 1 个;声明过
// metrics/charts/axes 的 0 个。一份真实评分把这个缺口逐字写成两条扣分:「财务与评估只有
// 记录没有计算」「报表通用化:实际生成的是 状态分布(count) + 趋势(area,count)」。
const payload = {
  entities: [
    { name: 'Elder', fields: [{ name: 'name', type: 'text' }] },
    { name: 'Bill', fields: [{ name: 'amount', type: 'currency' }, { name: 'note', type: 'text' }] },
  ],
};

test('请求要试算而没有任何一处计算时报出来', () => {
  const finding = computationGapFinding('REQ-3.7.2 月费批量产生与试算表，支持批价。', payload);
  assert.equal(finding?.code, 'NOCODE_COMPUTATION_UNDECLARED');
  assert.equal(finding.severity, 'warn');
  // 建议要落到实体名上,「去声明一个 rollup」是句空话。
  assert.ok(finding.detail.includes('Bill'));
});

test('声明了 rollup 就不再说话', () => {
  const answered = {
    entities: [payload.entities[0], {
      name: 'Bill',
      fields: [{ name: 'amount', type: 'currency' },
        { name: 'total', type: 'currency', derived: true, rollup: { entity: 'BillLine', via: 'bill', aggregate: 'sum', field: 'amount' } }],
    }],
  };
  assert.equal(computationGapFinding('月费试算表', answered), null);
});

test('声明了 formula 也算已答', () => {
  const answered = {
    entities: [payload.entities[0], {
      name: 'Bill',
      fields: [{ name: 'amount', type: 'currency' },
        { name: 'remaining', type: 'currency', derived: true, formula: 'amount - paid' }],
    }],
  };
  assert.equal(computationGapFinding('欠款报表', answered), null);
});

test('指标卡声明在 regions 底下也算已答 —— 语料里多数视图不在顶层', () => {
  const answered = {
    ...payload,
    views: [{ id: 'home', regions: [{ views: [{ id: 'kpi', metrics: [{ entity: 'Bed', aggregate: 'count' }] }] }] }],
  };
  assert.equal(computationGapFinding('点名要入住率与费用类别汇总', answered), null);
});

// 键名是 `xField` / `yField`,不是 `axes.{x,y}` —— 第一版按 `axes` 找,写对了的声明反而不被
// 认作已答,而建议里给的还是那个不存在的键。
test('图表写了 xField/yField 口径也算已答', () => {
  const answered = { ...payload, views: [{ id: 'c', charts: [{ entity: 'Bill', xField: 'category', yField: 'amount', aggregate: 'sum' }] }] };
  assert.equal(computationGapFinding('费用类别汇总', answered), null);
});

test('建议里不能出现 `axes` 这个不存在的键', () => {
  const finding = computationGapFinding('月费试算表', payload);
  assert.ok(!finding.fix.includes('axes'), finding.fix);
  assert.ok(finding.fix.includes('xField'));
});

test('否定句与免责句不是需求', () => {
  assert.equal(computationGapFinding('本期不做工资计算与税额核算。', payload), null);
  assert.equal(computationGapFinding('以上利润说明仅为背景说明，不作为需求验收项。', payload), null);
});

test('没有任何可加的数值列时闭嘴 —— 不逼着去发明一列', () => {
  const textOnly = { entities: [{ name: 'Note', fields: [{ name: 'body', type: 'text' }] }] };
  assert.equal(computationGapFinding('要能自动计算得分', textOnly), null);
});

test('英文请求同样触发 —— 只认中文的家族正则在这个仓库里已经吃过一次亏', () => {
  const finding = computationGapFinding('The system must calculate the outstanding balance per resident.', payload);
  assert.equal(finding?.code, 'NOCODE_COMPUTATION_UNDECLARED');
});

test('coverage 把三个已答口径分开数,便于标定', () => {
  const c = computationCoverage('月费试算', payload);
  assert.deepEqual([c.computed, c.metricViews, c.axedCharts], [0, 0, 0]);
  assert.deepEqual(c.carriers, ['Bill']);
});
