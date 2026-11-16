// 一张排班日历印了 12 个字面的 `NaN`。
//
// `schedule.amountField` 指到 `startAt`(`datetime`)上,`Number('2026-09-07T09:00:00Z')`
// 是 NaN,而 `formatFieldValue(NaN, {type:'datetime'})` 落进 date 分支「解析不出就
// `String(value)`」,于是每一格印出 `NaN`(commit ba0babfc)。typecheck / build / 契约门 /
// smoke 全绿,只有 `judge --url` 说话:blocker,100 -> 75。
//
// 那一次修的是日历那一处(数不出来的列不进「量」那一档)。这里钉的是最后一道:上游任何一个
// 算坏的数走到这个格式化器,都不该以「NaN」的形式变成屏幕上的内容 —— `—` 看得出是缺,
// `NaN` 看起来像一个结果。
//
// 读源码而不是跑函数,和这个目录里另外四份 `record-fields` 的测试同一条理由:这个文件是
// `.tsx` 且 import 了 `@/contract`,node 直接导入不了。谓词本身能单独求值,所以第二条测试
// 把它重建出来对真实取值跑一遍 —— 与 `datetime-digit-string-is-an-epoch.test.mjs` 同一招。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = '../templates/web-db-user/client/src/components/structures/record-fields.tsx';
const source = readFileSync(path.join(here, FILE), 'utf8');
// 注释先剥掉:`NaN` 在解释它的注释里出现得比在实现里多,不剥就会拿注释当实现。
const code = source.replace(/\/\*[\s\S]*?\*\//gu, ' ').replace(/^\s*\/\/.*$/gmu, ' ');

test('非有限数在最前面的空值判断旁边就被接住,和空是同一格', () => {
  const guard = /if \(value === null \|\| value === undefined \|\| value === ''\) return emptyValue;\s*if \(typeof value === 'number' && !Number\.isFinite\(value\)\) return emptyValue;/u;
  assert.match(code, guard,
    'NaN / ±Infinity 必须紧挨着空值判断返回 emptyValue —— 放在后面就会先被某一条分支的 '
    + '`String(value)` 印出来');
});

test('date/datetime 的兜底原样印出,但不原样印 NaN', () => {
  const branch = /if \(normalized === 'date' \|\| normalized === 'datetime'[\s\S]*?\n  \}/u.exec(code)?.[0] ?? '';
  assert.ok(branch, 'the date branch no longer exists to check');
  assert.match(branch, /const text = String\(value\);\s*return text === 'NaN' \|\| text === 'Infinity' \|\| text === '-Infinity' \? emptyValue : text;/u,
    '被中间某一层 String() 强转过的 NaN 走的是这条兜底,它不能把 NaN 交出去');
  // 旧写法回来就是 NaN 回来。
  assert.doesNotMatch(branch, /if \(Number\.isNaN\(parsed\.getTime\(\)\)\) return String\(value\);/u,
    '无条件 String(value) 的兜底正是印出 12 个 NaN 的那一行');
});

test('这道守卫只吃非有限数,别的取值一个都不碰', () => {
  // 判据是源码里那一条谓词本身,重建出来求值 —— 它是纯的,不需要 CONTRACT。
  assert.ok(/typeof value === 'number' && !Number\.isFinite\(value\)/u.test(code),
    '谓词的拼法变了,下面这一组求值就不再是在测实现');
  const caught = value => typeof value === 'number' && !Number.isFinite(value);
  for (const value of [NaN, Infinity, -Infinity, Number('2026-09-07T09:00:00Z'), 0 / 0, 1 / 0]) {
    assert.equal(caught(value), true, `${String(value)} 印不出来,应该读作空`);
  }
  // 0 是一个真的数(一条「今日 0 单」是真话),-0、极小值、负数同理;字符串与日期各有自己的
  // 分支,这道守卫不该把它们抢走。
  for (const value of [0, -0, 1, -12.5, 1e-9, Number.MAX_SAFE_INTEGER, '', 'NaN', '2026', null,
    undefined, false, new Date('nope'), [], {}]) {
    assert.equal(caught(value), false, `${String(value)} 不该被这道守卫接住`);
  }
});

test('日期/数值/货币那几条实测换来的分支一条都没动', () => {
  // 这个函数里的分支几乎每一条背后都有一次交付的验收记录(见文件里的注释)。这道守卫是
  // **加**在最前面的一行,它不该顺手改掉任何一条。
  for (const [what, pattern] of [
    ['12-14 位数字串读作 epoch', /\/\^\\d\{12,14\}\$\/u\.test\(value\.trim\(\)\)/u],
    ['数字 epoch 的年份下界', /Number\.isFinite\(value\) && Math\.abs\(value\) >= 10000/u],
    ['dateRange 的区间形状', /\^\\d\{4\}-\\d\{2\}-\\d\{2\}\\\/\\d\{4\}-\\d\{2\}-\\d\{2\}\$/u],
    ['datetime 去掉秒', /dateTimeFormat\(locale\)\.format\(parsed\)/u],
    ['persona- 读成角色标签', /value\.startsWith\('persona-'\)/u],
    ['数值分支不发明 ¥NaN', /if \(!Number\.isFinite\(numeric\)\) return String\(value\);/u],
    ['percent 的单位', /maximumFractionDigits: 1 \}\)\.format\(numeric\)\}%/u],
    ['货币三档', /settings\.currency \?\? contractCurrency\(locale\)/u],
  ]) {
    assert.match(code, pattern, `${what} 这一条不见了 —— 兜底不该动它`);
  }
});
