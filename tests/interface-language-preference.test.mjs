// 请求点名两种界面语言时，产品说的是哪一种。
//
// 一份产品一个 `locale`，而它决定书写方向、月份名、数字系统和货币格式（`main.tsx` 按它设
// `documentElement.dir`）。所以「支持阿拉伯语和英语双语界面」必须落到其中一种上，而这个位置
// 以前取的是 `namedLanguages` 的返回顺序 —— 那是 `NAMED_LANGUAGE_ALIASES` 的下标：ar-SA 在
// 第三行、en-US 在最后一行，和请求里谁在前无关，也和读者是谁无关。
//
// 同一份伊拉克实验室 PRD 交付过两台控制台：一台右左结构，一台左右结构。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  namedLanguages, preferredInterfaceLanguage,
} from '../packages/shared/scripts/generation-locale.mjs';

const PRD = '系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）。';

test('English never outranks the other language a request names for its interface', () => {
  const named = namedLanguages(PRD, { interfaceOnly: true });
  assert.deepEqual([...named].sort(), ['ar-SA', 'en-US'], '前提：两种都被点名');
  assert.equal(preferredInterfaceLanguage(named), 'ar-SA');
  // 顺序无关：英语写在前面也一样，它是这一族请求里的第二种写法，不是产品自己的语言。
  assert.equal(preferredInterfaceLanguage(['en-US', 'ar-SA']), 'ar-SA');
  assert.equal(preferredInterfaceLanguage(['en-US', 'ja-JP']), 'ja-JP');
});

test('one named language is that language, and none is no answer at all', () => {
  assert.equal(preferredInterfaceLanguage(['en-US']), 'en-US', '只点名英语时就是英语');
  assert.equal(preferredInterfaceLanguage(['en-GB']), 'en-GB');
  assert.equal(preferredInterfaceLanguage([]), undefined, '没点名就不声明，让 brief 自己解析');
  assert.equal(preferredInterfaceLanguage(), undefined);
});
