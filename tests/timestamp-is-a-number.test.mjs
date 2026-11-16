// 这套栈里的时间戳是一个数字，而校验器不知道。
//
// `createdTime` / `updatedTime` 列由服务端写成毫秒数 —— 在一个生成出来的产品上实测到的是
// `createdAt = 1788357503603`，`typeof number`。而 `fieldValueProblem` 判日期用的是
// `Date.parse(String(value))`，对一个数字字符串是 `NaN`。
//
// 于是**一个带服务端时间戳列的实体，能创建但永远改不了**：创建时服务端盖上那个数字，下一次
// update 走到校验器，它自己盖的值被自己判成「需要一个日期」，每次编辑都是 400。`AuditLog`
// 在每个产品里都有这样一列。
//
// 抓到它的是产物自带的 `domain.behaviour.test.ts` —— 在那之前没有人完整跑过生成出来的那套
// 测试。修完之后同一个产物：6 个文件 14 条全过（之前 1 红）。
//
// 断言读源码而不是导入：`field-values.ts` 的兄弟导入是无后缀的（打包器的写法），`node --test`
// 的 ESM 解析器认不了。所以这里钉的是那条分支本身，运行时证据在上面那一段。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/field-values.ts',
    import.meta.url), 'utf8');
const dateBranch = source.slice(source.indexOf('if (DATE_TYPES.has(type))'));
const body = dateBranch.slice(0, dateBranch.indexOf('\n  }'));

test('日期列先认数字时间戳，再认文本日期', () => {
  assert.match(body, /typeof value === 'number'/u,
    '一个毫秒数是这套栈自己的时间戳存法，判据必须先认它');
  // 比的是那一行调用，不是 `Date.parse` 这五个字：上面那段注释里也写着它，而按字面找会先命中
  // 注释 —— 一条被自己的注释推翻的断言。
  assert.ok(body.indexOf("typeof value === 'number'") < body.indexOf('Date.parse(String(value))'),
    '数字那一支要在 Date.parse 之前 —— 顺序反了就还是 NaN');
});

test('「是个数字」不等于「是个时间戳」', () => {
  assert.match(body, /Number\.isFinite\(value\)/u,
    'NaN 和 Infinity 也是 number，放行它们等于把这道校验拆了');
});

test('文本日期那一半没有被换掉', () => {
  assert.match(body, /Date\.parse\(String\(value\)\)/u, '文本日期仍然走 Date.parse');
});

test('time 列不被这条改动碰到', () => {
  // `time` 存的是一天里的时刻，一个毫秒数不是 14:30 —— 它的分支在数字分支之前就返回了。
  assert.ok(body.indexOf("type === 'time'") < body.indexOf("typeof value === 'number'"),
    'time 要在数字分支之前答完，否则一个毫秒数会被当成合法时刻');
});

test('空值仍然是空值，不是错误', () => {
  assert.match(source, /if \(value === null \|\| value === undefined \|\| value === ''\) return null;/u,
    '一个可空列的空值是它正常的状态');
});
