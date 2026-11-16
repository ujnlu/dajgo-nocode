// 漏斗摘要里的数字要过同一个格式化器:一个按经度求和的分组会打出 `-193.60880000000003`,
// 17 位有效数字既读不懂,又在 320px 上把整页推得横向滚动。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const FILE = new URL('../template-fragment/structures/chart-view.tsx', import.meta.url);

test('the funnel step summary formats both counts through compactNumber', async () => {
  const source = await readFile(FILE, 'utf8');
  assert.match(source, /COPY\.funnelStep\(compactNumber\(stage\.reached\), Math\.round\(stage\.conversion \* 100\), compactNumber\(stage\.dropped\)\)/u);
  assert.match(source, /COPY\.reached\(compactNumber\(stage\.reached\)\)/u);
  assert.doesNotMatch(source, /COPY\.funnelStep\(stage\.reached/u, 'the raw number no longer reaches the copy');
});

test('the copy takes already-formatted strings, so a caller cannot pass a raw float by accident', async () => {
  const source = await readFile(FILE, 'utf8');
  assert.match(source, /funnelStep: \(reached: string, rate: number, dropped: string\)/u);
  assert.match(source, /reached: \(reached: string\)/u);
});
