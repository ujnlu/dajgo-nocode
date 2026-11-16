// 声明了却永远不会被下载的字族，要在 derive 就说出来。
//
// `compileFontStack` 只要求「有逗号 + 有通用兜底」，所以 `Nunito, Segoe UI, sans-serif` 编译通过；
// 而 `compileFontLinks` 只给 `GOOGLE_FONT_FAMILIES`（53 个，人工挑的）发 `<link>`，Nunito 不在里面。
// 于是 `--business-font-body` 里写着一个浏览器从没拿到的字族，页面渲染成栈里的下一个，主题门全绿。
// 实测（餐厅官网）：链接块里只有 Playfair Display，正文是系统无衬线；隔壁的 `Nunito Sans` 在名单里，
// 这正是它安静的原因。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const PRECHECK = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../scripts/derive-precheck.mjs');

test('名单外的字族发 warn，且指名道姓给出替代', async () => {
  const source = await readFile(PRECHECK, 'utf8');
  assert.match(source, /code: 'NOCODE_FONT_FAMILY_NOT_FETCHED'/u);
  assert.match(source, /severity: 'warn'/u);
  // 名单从 compile-theme 现读，不在这里抄一份 —— 抄一份就会和它漂移开。
  assert.match(source, /GOOGLE_FONT_FAMILIES = new Set\(/u);
  assert.doesNotMatch(source.slice(source.indexOf('async function unfetchedFontFamilies')),
    /'Playfair Display'|'Inter'/u);
});

test('只看栈里的第一个 —— 后面的本来就是兜底', async () => {
  const source = await readFile(PRECHECK, 'utf8');
  const fn = source.slice(source.indexOf('async function unfetchedFontFamilies'),
    source.indexOf('async function workflowDefects'));
  assert.match(fn, /stack\.split\(','\)\[0\]/u);
  // 以通用关键字开头是「就要系统字体」，不是缺陷。
  assert.match(fn, /sans-serif\|serif\|monospace\|system-ui/u);
});

test('名单是从 compile-theme 现读的,而且不是空的 —— 这条检查有意义的前提', async () => {
  // 不钉具体字族:名单会长(本轮 rebase 前 53 个、之后 90 个,Nunito 就是那次被补进去的)。
  // 要钉的是「名单存在且这条检查读得到它」,以及「名单外的名字确实读不出来」。
  const source = await readFile(await sharedFile('scripts', 'compile-theme.mjs'), 'utf8');
  const at = source.indexOf('GOOGLE_FONT_FAMILIES = new Set(');
  assert.ok(at > 0, '名单的声明还在,检查靠它的字面量定位');
  const names = [...source.slice(at, source.indexOf(']);', at)).matchAll(/"([^"]+)"/gu)].map(m => m[1]);
  assert.ok(names.length > 40, `名单还在,读到 ${names.length} 个`);
  assert.ok(!names.includes('Totally Not A Google Font'),
    '名单不是「什么都认」——否则这条警告永远不会响');
});

test('编译不过时仍旧只报那一条错，不叠加字体警告', async () => {
  const source = await readFile(PRECHECK, 'utf8');
  // 成功分支才调用它；catch 分支返回的还是 UNCOMPILABLE 那一条。
  assert.match(source, /return await unfetchedFontFamilies\(payload\);\n  \} catch \(error\) \{/u);
});
