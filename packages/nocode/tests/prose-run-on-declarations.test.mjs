// §3 写成一段散文、每个对象一句：「设备（geraete）：名称、类型…。检验（pruefungen）：类型、周期…。」
// 原先整行只读出第一个对象，另外十一个塞在它的字段尾巴里，零提示；实测一份设备台账 14 丢 13。
// 拆句只在两句以上各自像对象声明时发生（带别名，或尾巴是清单），字段说明/规则/时间里的冒号不算。
import assert from 'node:assert/strict';
import test from 'node:test';
import { prdProseObjects } from '../scripts/prd-prose.mjs';

const wrap = body => `# 产品\n\n## 3. 核心对象与关系\n${body}\n\n## 4. 端到端核心流程\n略。\n`;

test('one sentence per object in a single paragraph reads every object', () => {
  const objects = prdProseObjects(wrap('设备（geraete）：名称、类型、库存号（自动生成）、安装时间点、状态等。检验（pruefungen）：类型、周期、状态、关联设备、到期日、报告等。维修（reparaturen）：订单号（自动生成）、是否计费。'));
  assert.deepEqual(objects.map(object => object.label), ['设备（geraete）', '检验（pruefungen）', '维修（reparaturen）']);
  assert.ok(objects[0].fields.includes('名称') && objects[1].fields.includes('周期'), JSON.stringify(objects));
});

test('field explanations, rules and a clock time are not objects', () => {
  const objects = prdProseObjects(wrap('核心视图VW_ORCAMENTO包含字段：DataLancamento, Empresa, Valor等。预算数据BalanceType=2。实体包括：Exercício（年度）、CentroCusto（成本中心）、Classe（分类）。规则：报价价格自动取；增值税默认10%。'));
  assert.deepEqual(objects.map(object => object.label).filter(label => /规则/u.test(label)), []);
  assert.ok(objects.some(object => /Exercício/u.test(object.label)), JSON.stringify(objects.map(object => object.label)));
  const shift = prdProseObjects(wrap('- 班次：定义包括编号和起止时间。初始班次为 1=08:00-16:30、4=08:00-17:30，且可随时修改。'));
  assert.deepEqual(shift.map(object => object.label), ['班次']);
});

test('主要实体 / 核心表 lead an enumeration like 核心对象包括', () => {
  const objects = prdProseObjects(wrap('主要实体：产品（名称、价格、组别）、报价（编号、状态、行折扣）、客户（名称、电话）。规则：折扣顺序固定。'));
  assert.deepEqual(objects.map(object => object.label), ['产品', '报价', '客户']);
  assert.deepEqual(objects[0].fields, ['名称', '价格', '组别']);
});
