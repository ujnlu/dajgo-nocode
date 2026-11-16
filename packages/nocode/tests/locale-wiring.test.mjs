// 文档语言的期望取自合同，不取自被测物自己。
//
// 一个从 `<html lang>` 读期望、再拿 `<html lang>` 去比的检查恒为真。所以这里每个用例
// 的期望都写在 contract.ts 里，被检查的是 main.tsx 真的有没有把它接到 document 上。
//
// 用的是**真实模板文件**而不是手写的假 main.tsx：这条门判定的是模板当前的接线形态，
// 手写一份假的只能证明正则匹配了我自己写的那几个字，模板一改就悄悄失真。
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { localeWiringGate } from '../scripts/verify.mjs';
import { scratchDir, templateFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TEMPLATE = await templateFile('client');

async function app(locale, editMain = source => source) {
  const dir = await scratchDir('nocode-locale-');
  await mkdir(path.join(dir, 'client/src'), { recursive: true });
  await cp(path.join(TEMPLATE, 'index.html'), path.join(dir, 'client/index.html'), { recursive: true });
  const main = await readFile(path.join(TEMPLATE, 'src/main.tsx'), 'utf8');
  await writeFile(path.join(dir, 'client/src/main.tsx'), editMain(main));
  await writeFile(
    path.join(dir, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = {\n  "locale": ${JSON.stringify(locale)}\n} as const;\n`,
  );
  return dir;
}

test('原样的模板接线是绿的', async () => {
  // 绿臂必须存在。只有红臂的门，分不清"抓到了"和"永远在抓"。
  const dir = await app('zh-CN');
  const gate = await localeWiringGate(dir);
  assert.equal(gate.status, 'pass', gate.detail);
  assert.match(gate.detail, /zh-CN/u, '合同里的值要出现在结论里，不然读的人无从复核');
  await rm(dir, { recursive: true, force: true });
});

test('lang 的右值被换成字面量就红——哪怕 CONTRACT.locale 还在文件里别处出现', async () => {
  // 这一条是实测抓出来的：第一版判定是两个独立存在性判断相与，改成字面量之后
  // 两项依然都为真，门照报 pass。存活下来的词项不是守卫。
  const dir = await app('zh-CN', source =>
    source.replace('document.documentElement.lang = resolvedLocale;', 'document.documentElement.lang = "en";'));
  assert.match(await readFile(path.join(dir, 'client/src/main.tsx'), 'utf8'), /CONTRACT\.locale/u,
    '前提：CONTRACT.locale 仍然出现在文件里，否则这条测试测的不是它想测的东西');
  assert.equal((await localeWiringGate(dir)).status, 'fail');
  await rm(dir, { recursive: true, force: true });
});

test('dir 被写死成 ltr 也红：RTL 整体以 LTR 出货正是真实发生过的那个缺陷', async () => {
  const dir = await app('ar-SA', source =>
    source.replace(/document\.documentElement\.dir = [^;]+;/u, 'document.documentElement.dir = "ltr";'));
  assert.equal((await localeWiringGate(dir)).status, 'fail');
  await rm(dir, { recursive: true, force: true });
});

test('合同没有 locale 时红，并说清后果是沿用 index.html 的字面量', async () => {
  const dir = await app(null);
  const gate = await localeWiringGate(dir);
  assert.equal(gate.status, 'fail');
  assert.match(gate.problems.join(' '), /index\.html/u);
  await rm(dir, { recursive: true, force: true });
});

test('文件读不到报成"检查未执行"，不报成"接线缺失"', async () => {
  // 两者要修的东西完全不同，合并成一句话就又回到了「检查没跑起来被读成产品结论」。
  const dir = await scratchDir('nocode-locale-empty-');
  await writeFile(path.join(dir, 'stray.txt'), '');
  const gate = await localeWiringGate(dir);
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /无从核对|没能执行/u);
  await rm(dir, { recursive: true, force: true });
});
