// 日历「今天」的日期数字不能靠主色承担记号:主色印在主色 6% 的底上是 4.43:1,judge --url 在每个视口
// 各记一条 major(支付平台的支付日历页 95/100)。数字用前景色,「今天」用主色下划线。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const CSS = new URL('../template-fragment/structures/temporal-calendar.css', import.meta.url);

test('today\'s day number keeps the foreground colour and marks itself with an underline', async () => {
  const css = await readFile(CSS, 'utf8');
  const rule = css.match(/\.temporal-day\[data-today=true\] \.temporal-day-number\{([^}]*)\}/u)?.[1] ?? '';
  assert.ok(rule, 'today rule missing');
  assert.match(rule, /color:var\(--foreground\)/u, '数字回到前景色');
  assert.match(rule, /text-decoration-color:var\(--primary\)/u, '记号改由下划线承担');
  assert.doesNotMatch(rule, /color:var\(--primary\)(?!.*decoration)/u);
});
