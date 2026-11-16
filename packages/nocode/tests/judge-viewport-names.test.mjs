// `nocode judge --viewports 390,1440` 从前一个视口都匹配不上,每一页都被跳过,而判决是 `ok`
// —— 一份没打开过浏览器的绿判决(见 absence-of-evidence-false-green)。两条钉住:
// 名字全不认识时在启动浏览器之前就 blocked 并报出合法名字;零页测量无论成因都是 blocked。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { judge, VIEWPORTS } from '../scripts/visual-judge.mjs';

test('像素宽度不是视口名:全不认识时 blocked,并说出合法的名字', async () => {
  const result = await judge('/nonexistent/run-root', { url: 'http://127.0.0.1:1', viewports: ['390', '1440'] });
  assert.equal(result.status, 'blocked');
  for (const name of Object.keys(VIEWPORTS)) assert.match(result.why, new RegExp(name));
  assert.deepEqual(result.unknownViewports, ['390', '1440']);
});

test('认识一部分就量那一部分,并把不认识的报在 coverage 里;零页测量算 blocked', async () => {
  const source = await readFile(fileURLToPath(new URL('../scripts/visual-judge.mjs', import.meta.url)), 'utf8');
  assert.match(source, /for \(const name of knownViewports\)/u, '循环只走认识的视口');
  assert.match(source, /expected: routes\.length \* knownViewports\.length/u, '分母是真的会量的视口数');
  assert.match(source, /unknownViewports\.length > 0 \? \{ unknownViewports \}/u, '不认识的名字要报出来');
  assert.match(source, /: entries\.length === 0 \? 'blocked' : 'ok'/u, '零页测量不挂在 skipped 上');
  assert.doesNotMatch(source, /skipped\.length > 0 && entries\.length === 0 \? 'blocked'/u);
});
