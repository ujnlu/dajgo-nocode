// 「示例数据严重失真：1966–2002 年入职日期、110–161 的面试评分、待入职员工却已有历史入离职
// 日期」 —— 一份交付后的 HR 控制台的验收评审，与 `部门1号`、`QA-Department-*` 并列在
// 「AI 生成痕迹：明显」下面。
//
// 三条各有各的成因，而且都不是版式问题：
//  * 入职日期和出生日期共用一条正则，于是拿到了 24–60 年前那条带；
//  * `professionalScore` 这类字段名是一个词，`\bscore\b` 的词边界读不到它，于是落到没有
//    上界的 `10 * (index + 1)` 阶梯；
//  * 播种把状态轮着发、然后把每一行的每个字段都填满，于是「离职日期」盖在了「待入职」上。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  numericScale, terminalStates, valueForField, withheldUntilTerminal,
} from '../scripts/fixtures.mjs';

const EMPLOYEE_STATE = {
  name: 'status',
  type: 'status',
  options: [{ value: '待入职' }, { value: '试用' }, { value: '正式' }, { value: '离职' }],
  transitions: [
    { from: ['待入职'], to: '试用' },
    { from: ['试用'], to: '正式' },
    { from: ['正式'], to: '离职' },
  ],
};

test('终态才有终态时刻：待入职的员工没有离职日期', () => {
  const terminal = terminalStates(EMPLOYEE_STATE);
  assert.deepEqual([...terminal], ['离职']);
  const leaving = { name: 'terminationDate', label: '离职日期', type: 'date' };
  for (const state of ['待入职', '试用', '正式']) {
    assert.equal(withheldUntilTerminal(leaving, state, terminal), true, `${state} 不该有离职日期`);
  }
  assert.equal(withheldUntilTerminal(leaving, '离职', terminal), false, '离职这一行要有');
});

test('两种看起来像终态、其实不是的列，一个都不扣', () => {
  const terminal = terminalStates(EMPLOYEE_STATE);
  // 结束日期是一段区间的另一端——预算、冲刺、活动从立项那天起就带着它。语料里 13 个候选
  // 字段有 6 个是这一种。
  assert.equal(withheldUntilTerminal({ name: 'endDate', label: '结束日期', type: 'date' }, '试用', terminal), false);
  // 计划关闭是计划出来的，不是生命周期产出的。
  assert.equal(withheldUntilTerminal({ name: 'closeDate', label: '计划关闭', type: 'date' }, '试用', terminal), false);
  // 必填的那种照填——扣掉换来的是 `--apply` 失败，不是更干净的数据。
  assert.equal(
    withheldUntilTerminal({ name: 'terminationDate', label: '离职日期', type: 'date', required: true }, '试用', terminal),
    false,
  );
});

test('每个状态都走得出去的机器没有终点，这条规则就不适用', () => {
  const cyclic = {
    name: 'status',
    options: [{ value: '空闲' }, { value: '占用' }],
    transitions: [{ from: ['空闲'], to: '占用' }, { from: ['占用'], to: '空闲' }],
  };
  assert.deepEqual([...terminalStates(cyclic)], []);
  assert.equal(
    withheldUntilTerminal({ name: 'closedAt', label: '关闭时间', type: 'datetime' }, '空闲', terminalStates(cyclic)),
    false,
  );
});

test('驼峰命名的分值列有上界，天数列是一个小整数', () => {
  // 交付的那四列：专业能力/沟通能力/文化匹配/学习能力，标签里没有「评分」两个字，
  // 名字里的 Score 又跨不过词边界。
  for (const name of ['professionalScore', 'communicationScore', 'healthScore', 'fitScore']) {
    const scale = numericScale({ name, label: '能力', type: 'number' });
    assert.ok(scale, `${name} 应当有量程`);
    assert.ok(scale.max <= 100, `${name} 的上界 ${scale.max} 仍然放得下 161`);
  }
  const days = numericScale({ name: 'days', label: '请假天数', type: 'number' });
  assert.ok(days.max <= 30, `请假天数上界 ${days.max} 仍然排得出 160 天`);
  // 分钟计的时长照旧走通用阶梯：10 到 160 分钟都是真实的时长。
  assert.equal(numericScale({ name: 'durationMinutes', label: '时长（分钟）', type: 'number' }), null);
  // 已经声明了范围的、五星制的、百分比的，一条都没被抢走。
  assert.deepEqual(
    numericScale({ name: 'rating', label: '评分', type: 'number' }),
    { min: 1, max: 5, unit: 1, rungs: 5, step: 7 },
  );
});

test('入职日期是一段任期', () => {
  const thisYear = new Date().getFullYear();
  for (let index = 0; index < 12; index += 1) {
    const value = valueForField(
      { name: 'hireDate', label: '入职日期', type: 'date', ownerEntity: 'Employee', ownerLabel: '员工', language: 'zh' },
      index, true, new Map(), '员工1号', 0,
    );
    const year = Number(String(value).slice(0, 4));
    assert.ok(year >= thisYear - 12 && year <= thisYear, `入职日期 ${value} 不在任期带里`);
  }
});
