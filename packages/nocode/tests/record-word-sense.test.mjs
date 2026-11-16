// 两个词在两种记录上是两个意思，字段自己答不上来，得由它挂在哪条记录上来答。
//
// 出处是一份交付后的宴会控制台的验收评审，「数据语义存在明显生成痕迹」这一条下面并列的
// 三个例子里的两个：客户档案的「单位」整列印成 件/次/箱，宴会经营分析的「生日宴」列印出
// 出生日期。两个都不是版式问题，是同一个形状——按字段标签查表，而标签在两种业务里指两样
// 东西——所以两条修法都是把「这条记录是什么」接进判断里。
import assert from 'node:assert/strict';
import test from 'node:test';

import { valueForField } from '../scripts/fixtures.mjs';
import { vocabularyValue } from '../scripts/value-vocabulary.mjs';

const on = (label, ownerLabel, extra = {}) => ({
  name: 'probe', label, ownerLabel, ownerEntity: '', language: 'zh', ...extra,
});

test('「单位」在客户档案里是工作单位，在菜品上才是计量单位', () => {
  // 菜品/库存那一读法一个字没改，这是回归臂：整张表原本只有这一条。
  assert.equal(vocabularyValue(on('单位', '菜品'), 0, 'zh'), '件');
  assert.equal(vocabularyValue(on('单位', '库存明细'), 0, 'zh'), '件');

  // 人的档案上它是雇主。交付的控制台整列印着 件/次/箱。
  for (const owner of ['客户档案', '会员档案', '客户资源分配', '销售业绩分析', '联系人']) {
    const value = vocabularyValue(on('单位', owner), 0, 'zh');
    assert.ok(!['件', '个', '套', '箱', '次', '份'].includes(value),
      `${owner}.单位 不该是计量单位，实得 ${value}`);
    assert.equal(value, '宏图科技');
  }

  // 复合写法不依赖记录：标签自己已经说清楚了，挂在哪条记录上都一样。
  for (const label of ['客户单位', '工作单位', '所属单位', '单位名称']) {
    assert.equal(vocabularyValue(on(label, '任意实体'), 0, 'zh'), '宏图科技');
  }

  // 没有 owner 的探针（`unfillable-fields` 这类只拿字段问的调用）不因此改判：
  // 带 scope 的那条不匹配，落到计量单位那条，也就是这次改动之前的行为。
  assert.equal(vocabularyValue({ name: 'unit', label: '单位' }, 0, 'zh'), '件');
});

test('生日宴是一场宴席，不是一个出生日期', () => {
  // `prd-payload` 已经拒了那一行声明的 `date`（NOT_A_MOMENT），这里守的是另一半：
  // 包也可以手写这个字段，而决定往里填什么的是这边。
  const birth = valueForField(on('生日', '客户档案', { type: 'date' }), 0, true, new Map(), '记录1号', 0);
  const banquet = valueForField(on('生日宴', '宴会经营分析', { type: 'date' }), 0, true, new Map(), '记录1号', 0);
  const year = value => Number(String(value).slice(0, 4));
  const thisYear = new Date().getFullYear();

  // 出生日期落在 24–60 年前，这条不动。
  assert.ok(year(birth) <= thisYear - 20, `生日应当是几十年前，实得 ${birth}`);
  // 「生日宴」不落进那条带里——它是一列宴席，不是一个人的生日。
  assert.ok(year(banquet) >= thisYear - 2, `生日宴不该落进出生日期带，实得 ${banquet}`);

  // 绿臂：真正关于生日的字段全都保留原来的带宽，排除的只是事件名词。
  for (const label of ['生日', '出生日期', '生日提醒', '生日月份']) {
    const value = valueForField(on(label, '客户档案', { type: 'date' }), 0, true, new Map(), '记录1号', 0);
    assert.ok(year(value) <= thisYear - 1, `${label} 仍属出生带，实得 ${value}`);
  }
});

// 第三个词义，来自一份交付后的 HR 控制台：「入职日期」曾经和「出生日期」共用一条正则，
// 于是员工花名册整列印着 1966–2002 年，而其中几行的状态是「待入职」。验收记为
// 「示例数据严重失真：1966–2002 年入职日期」。
test('入职日期是一段任期，不是一辈子', () => {
  const thisYear = new Date().getFullYear();
  const year = value => Number(String(value).slice(0, 4));
  for (const label of ['入职日期', '到岗日期', 'hireDate']) {
    for (let index = 0; index < 8; index += 1) {
      const value = valueForField(
        on(label, '员工档案', { type: 'date', name: 'hireDate' }), index, true, new Map(), '记录1号', 0,
      );
      assert.ok(year(value) <= thisYear,
        `${label} 不该落在未来，实得 ${value}`);
      assert.ok(year(value) >= thisYear - 12,
        `${label} 该是一段任期而不是出生带，实得 ${value}`);
    }
  }
  // 出生带这一条没被拿走：同一个人身上的两个日期仍然是两条带。
  const birth = valueForField(on('出生日期', '员工档案', { type: 'date' }), 0, true, new Map(), '记录1号', 0);
  assert.ok(year(birth) <= thisYear - 20, `出生日期仍应是几十年前，实得 ${birth}`);
});
