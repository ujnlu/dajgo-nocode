// 日期算术、`$now` 与比较运算符 —— 三件事,一个求值器。
//
// `formula-fields.ts` 已经是一个完整的递归下降求值器,只是窄:`numberOf()` 把
// `'1990-05-12'` 读成 NaN,`$now` 分得出词但取不到值,而比较运算符根本不在语法里。
// 于是「从出生日期算年龄」、「已逾期几天」、「是否超支」这三类需求在契约里表达不了。
import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { evaluateFormula, formulaValuesFor, withPinnedNow } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/formula-fields.ts')
);

// ——— 1)日期参与算术 ———————————————————————————————————————————————

test('两个日期相减,在声明了日期语义时得到天数而不是毫秒', () => {
  // 「入职到离职多少天」。作者用 `dateDiff` 声明这是日期算术。
  const fields = [{ name: 'tenureDays', formula: { op: 'dateDiff', left: 'leftAt', right: 'joinedAt' } }];
  const row = { joinedAt: '2020-03-01', leftAt: '2020-03-31' };
  assert.equal(formulaValuesFor(fields, row).tenureDays, 30);
});

test('从出生日期到今天的年龄', () => {
  // 这是任务里点名的那一条:现在得 `null`。
  const fields = [{ name: 'age', formula: 'dateDiff($now, birthDate) / 365.25' }];
  const born = new Date();
  born.setUTCFullYear(born.getUTCFullYear() - 30);
  const iso = born.toISOString().slice(0, 10);
  const age = formulaValuesFor(fields, { birthDate: iso }).age;
  assert.notEqual(age, null, '出生日期到今天的年龄不该是 null');
  assert.ok(Math.abs(age - 30) < 0.02, `年龄应约为 30,实际 ${age}`);
});

test('日期语义只在作者要它的时候生效,不污染无关算术', () => {
  // 关键的那一条:某一列恰好是日期,不该让 `budget / headcount` 静默变成天文数字。
  // 没有 `dateDiff` 包着,日期就还是「读不懂的数」= null。
  assert.equal(evaluateFormula('budget / headcount', { budget: '2020-03-01', headcount: 4 }), null);
  // 而普通数字列一字不变。
  assert.equal(evaluateFormula('budget / headcount', { budget: 10850, headcount: 57 }), 190.350877);
});

test('日期减法读不出日期时给 null,不抛', () => {
  assert.equal(evaluateFormula('dateDiff(a, b)', { a: 'not a date', b: '2020-01-01' }), null);
  assert.equal(evaluateFormula('dateDiff(a, b)', { b: '2020-01-01' }), null);
  assert.equal(evaluateFormula('dateDiff(a)', { a: '2020-01-01' }), null);
});

// ——— 2)`$now` ———————————————————————————————————————————————————

test('$now 是一个日期,能参与日期减法', () => {
  const overdue = evaluateFormula('dateDiff($now, dueDate)', { dueDate: '2020-01-01' });
  assert.notEqual(overdue, null, '$now 应当取到一个瞬时');
  assert.ok(overdue > 1000, `2020-01-01 至今应远超 1000 天,实际 ${overdue}`);
});

test('同一行里的多条 $now formula 是同一个瞬时', () => {
  // 一行上两列都问「现在」,两列必须一致 —— 否则「已逾期天数」和「距今天数」会互相矛盾。
  const fields = [
    { name: 'sinceA', formula: '$now - 0' },
    { name: 'sinceB', formula: '$now - 0' },
  ];
  const values = formulaValuesFor(fields, {});
  assert.equal(values.sinceA, values.sinceB);
});

test('withPinnedNow 让整趟读里每一行的 $now 相同,即使中间真的过了时间', () => {
  // 不靠「跑得快」来碰巧相等:两行之间真的耗过一个可观测的时间差(忙等,因为钉子只保证
  // 同步的一趟 —— 见 `withPinnedNow` 的文档)。没有钉住的话第二行必然更晚,于是同一张表里
  // 两行的「已逾期天数」在跨午夜时会差一天。
  const fields = [{ name: 'since', formula: '$now - 0' }];
  const spin = (ms) => { const until = Date.now() + ms; while (Date.now() < until); };
  const read = () => {
    const first = formulaValuesFor(fields, {}).since;
    spin(5);
    return [first, formulaValuesFor(fields, {}).since];
  };

  // 先证明缝是真的存在:不包起来时,两行拿到不同的「现在」。
  const [loose1, loose2] = read();
  assert.ok(loose2 > loose1, '未钉住时后一行本应看到更晚的瞬时');

  // 包起来之后,同一趟里两行完全相同。
  const [pinned1, pinned2] = withPinnedNow(read);
  assert.equal(pinned1, pinned2, '一趟读里 $now 应当只有一个值');
});

test('withPinnedNow 在读抛异常后也会解钉,不把陈旧的现在留给下一次读', () => {
  assert.throws(() => withPinnedNow(() => { throw new Error('boom'); }), /boom/);
  const before = formulaValuesFor([{ name: 'since', formula: '$now - 0' }], {}).since;
  assert.ok(before > 0 && Math.abs(Date.now() - before) < 5000, '解钉后 $now 应回到当下');
});

// ——— 3)比较运算符 —————————————————————————————————————————————————

test('比较运算符给出 1 / 0', () => {
  const row = { spent: 120, budget: 100 };
  assert.equal(evaluateFormula('spent > budget', row), 1);
  assert.equal(evaluateFormula('spent < budget', row), 0);
  assert.equal(evaluateFormula('spent >= budget', row), 1);
  assert.equal(evaluateFormula('spent <= budget', row), 0);
  assert.equal(evaluateFormula('spent == budget', row), 0);
  assert.equal(evaluateFormula('spent != budget', row), 1);
});

test('比较的优先级低于算术', () => {
  // `spent - budget > 0` 必须读成 `(spent - budget) > 0`,而不是 `spent - (budget > 0)`。
  assert.equal(evaluateFormula('spent - budget > 0', { spent: 120, budget: 100 }), 1);
  assert.equal(evaluateFormula('spent / months > 50', { spent: 120, months: 4 }), 0);
});

test('缺操作数的比较是 null,不是 0', () => {
  assert.equal(evaluateFormula('spent > budget', { spent: 120 }), null);
  assert.equal(evaluateFormula('spent >', { spent: 120 }), null);
  assert.equal(evaluateFormula('> budget', { budget: 100 }), null);
});

test('结构化写法的比较走同一个求值器', () => {
  const fields = [{ name: 'over', formula: { op: 'greaterThan', left: 'spent', right: 'budget' } }];
  assert.equal(formulaValuesFor(fields, { spent: 120, budget: 100 }).over, 1);
  assert.equal(formulaValuesFor(fields, { spent: 80, budget: 100 }).over, 0);
  assert.equal(formulaValuesFor(fields, { spent: 80 }).over, null);
});

// ——— 回归守门:现有四类行为必须字节不变 ——————————————————————————————

test('回归:budget / headcount、percentOf、除以零、读不懂', () => {
  assert.equal(evaluateFormula('budget / headcount', { budget: 10850, headcount: 57 }), 190.350877);
  assert.equal(
    formulaValuesFor([{ name: 'used', formula: { op: 'percentOf', left: 'spent', right: 'budget' } }],
      { spent: 25, budget: 200 }).used,
    12.5,
  );
  assert.equal(evaluateFormula('a / b', { a: 5, b: 0 }), null);
  assert.equal(evaluateFormula('a ~ b', { a: 5, b: 2 }), null);
  assert.equal(evaluateFormula('a +', { a: 5 }), null);
  assert.equal(evaluateFormula('', { a: 5 }), null);
  // 一元负号、括号、min/max 也在这条守门里。
  assert.equal(evaluateFormula('-(a - b) * 2', { a: 1, b: 4 }), 6);
  assert.equal(
    formulaValuesFor([{ name: 'available', formula: { op: 'max', left: 'paid - charged', right: 0 } }],
      { paid: 100, charged: 110 }).available,
    0,
  );
});
