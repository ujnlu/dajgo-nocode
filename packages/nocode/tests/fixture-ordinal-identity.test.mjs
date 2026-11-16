import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureQualityProblems, ordinalIdentityPrefix } from '../scripts/fixture-quality.mjs';

// 序号占位命名 —— `identityFor` 的终态兜底落在标题列上。
//
// 十道题的验收几乎每一题都扣在 `d8.content.data.credible-presentation`，原话点名过
// 「类别1号/预算1号/家庭1号」。仓库里唯一会报占位命名的检查是 forge 的 `echoesLabel`，
// 而它比的是**字段**标签（`名称`），序号名却是由**实体**标签（`类别`）拼出来的 —— 结构上
// 永远不命中。这个文件钉住那条补上的判据，以及它**不**报的那些。

const WHAT = 'the identity column is a row-numbered placeholder';

test('生成器的四种兜底写法都认得出来，并且报出那个前缀', () => {
  assert.equal(ordinalIdentityPrefix(['类别1号', '类别2号', '类别3号']), '类别');
  assert.equal(ordinalIdentityPrefix(['预算1号', '预算2号']), '预算');
  assert.equal(ordinalIdentityPrefix(['Category No. 1', 'Category No. 2']), 'Category');
  assert.equal(ordinalIdentityPrefix(['类别条目1', '类别条目2']), '类别');
  assert.equal(ordinalIdentityPrefix(['Category Entry 1', 'Category Entry 2']), 'Category');
  // 顺序无所谓：判的是「整列凑成一个完整的 1..N」，不是它们排得整齐。
  assert.equal(ordinalIdentityPrefix(['家庭3号', '家庭1号', '家庭2号']), '家庭');
});

test('真实业务名一格都不报 —— 误报的代价是让人去改一列本来就对的名字', () => {
  for (const values of [
    ['张敏', '李强', '王芳'],
    // 门牌号、房号、机位：数字是业务事实，而且凑不成 1..N。
    ['302号', '305号', '309号'],
    ['Room 101', 'Room 102'],
    ['CP-0001', 'CP-0002'],
    ['一号线', '二号线'],
    // 前缀是空的 —— 那是编号列，不是占位名。
    ['1号', '2号'],
    // 序列有缺口，说明这些数字是它们自己的意思。
    ['门店1号', '门店3号'],
    // 一条记录看不出序列。
    ['类别1号'],
    // 只有一条像占位名，剩下的是真名字 —— 兜底是整列一起落的，落不出这种混合。
    ['类别1号', '熟食'],
    // 空值不参与：那是「没有值」，另一条检查的事。
    ['类别1号', ''],
  ]) {
    assert.equal(ordinalIdentityPrefix(values), null, `${JSON.stringify(values)} 不该报`);
  }
});

test('闸门上报出来，而且是报告不是阻断', async () => {
  const entities = [{
    entity: 'Category',
    identityField: 'name',
    mode: 'initial-data',
    records: [
      { name: '类别1号', memo: '常温' },
      { name: '类别2号', memo: '冷藏' },
      { name: '类别3号', memo: '冷冻' },
    ],
  }];
  const fields = new Map([['Category', [
    { name: 'name', label: '名称', type: 'text' },
    { name: 'memo', label: '备注', type: 'text' },
  ]]]);
  const { ran, problems } = await fixtureQualityProblems(entities, fields, { locale: 'zh-CN' });
  assert.equal(ran, true, 'forge 的规则模块得导得进来，否则这道闸门整体不跑');
  const found = problems.find(problem => problem.what === WHAT);
  assert.ok(found, '这一列必须被报出来');
  assert.equal(found.entity, 'Category');
  assert.match(found.detail, /类别1…类别3/u, '要把那一列长什么样印出来，不然读的人得自己去翻');
  assert.match(found.detail, /--review --split/u, '得给出修法');

  // 同一份计划，名字换成真的 —— 这条检查就该沉默。
  const named = [{
    ...entities[0],
    records: [
      { name: '生鲜', memo: '常温' },
      { name: '乳制品', memo: '冷藏' },
      { name: '速冻食品', memo: '冷冻' },
    ],
  }];
  const clean = await fixtureQualityProblems(named, fields, { locale: 'zh-CN' });
  assert.equal(clean.problems.filter(problem => problem.what === WHAT).length, 0);
});
