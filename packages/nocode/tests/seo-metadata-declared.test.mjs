// 请求逐字写下的页面标题与 meta 描述，要能从载荷走到 index.html。
//
// 在这条通路存在之前，唯一的办法是手工改 client/index.html，而下一次 `scaffold` 会把它扔掉
// ——本轮实测：为一份餐厅官网补 title/description/keywords，三次 redomain 各丢一次，最后只能
// 写一个 restore 脚本反复贴回去。101 份语料里有 5 份逐字规定了这几行并靠读页面源码验收。
//
// 反面同样要钉住：没有声明 `seo` 的产品一个字都不能变。app 定义自带的 `description` 和
// `keywords` 是包匹配器的字段（「Domain authored from the request: X」和一串实体名），把它们
// 当兜底印进 <meta> 比不印更糟。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { forgeFile, sharedFile } from './paths.mjs';

const CREATE_APP = await sharedFile('scripts', 'create-vite-app.mjs');

test('声明的 seo 三个字段各自独立写出，未声明的不写', async () => {
  const source = await readFile(CREATE_APP, 'utf8');
  // 标题走 {{project_title}} 的同一个替换位，所以模板不必改。
  assert.match(source, /'\{\{project_title\}\}', escapeHtmlText\(seo\.title \?\? projectTitle\)/u);
  // 描述与关键词各自可缺席。
  assert.match(source, /description \? `\s*<meta name="description"/u);
  assert.match(source, /keywords \? `\s*<meta name="keywords"/u);
  // 值都过转义。
  assert.match(source, /content="\$\{escapeHtmlText\(description\)\}"/u);
  assert.match(source, /content="\$\{escapeHtmlText\(keywords\)\}"/u);
});

test('没有 seo 时 index.html 一个字节都不动', async () => {
  const source = await readFile(CREATE_APP, 'utf8');
  assert.match(source, /if \(!seo \|\| typeof seo !== 'object'\) return \{ title: null, tags: '' \};/u);
  assert.match(source, /seo\.tags === '' \? titled :/u);
  // 不许从 appDefinition.description / keywords 兜底 —— 那是包匹配器的字段。
  const helper = source.slice(source.indexOf('function seoHead('), source.indexOf('function escapeHtmlText('));
  assert.doesNotMatch(helper, /appDefinition\?\.description/u);
  assert.doesNotMatch(helper, /appDefinition\?\.keywords/u);
});

test('keywords 收数组也收字符串', async () => {
  const source = await readFile(CREATE_APP, 'utf8');
  assert.match(source, /const list = value => \(Array\.isArray\(value\)/u);
  assert.match(source, /\.filter\(entry => typeof entry === 'string'\)\.join\(', '\)/u);
});

test('载荷里的 seo 被 derive 和投影各带一程', async () => {
  const derive = await readFile(await forgeFile('scripts', 'derive-domain.mjs'), 'utf8');
  assert.match(derive, /\.\.\.\(payload\.seo && typeof payload\.seo === 'object' \? \{ seo: payload\.seo \} : \{\}\)/u);
  // 刻意**不**进客户端契约：`AppContract` 是一份有类型的字面量，多一个键就是
  // `contract.ts(26,3): TS2353`，生成出来的 app 自己编译不过。这几行只服务文档 <head>，
  // 消费方是 create-vite-app 读的 app 定义，不是浏览器里的 CONTRACT。
  const shell = await readFile(await forgeFile('scripts', 'open-shell.mjs'), 'utf8');
  assert.doesNotMatch(shell, /\{ seo: app\.seo \}/u);
  const help = await readFile(await forgeFile('scripts', 'payload-help.mjs'), 'utf8');
  assert.match(help, /seo: '\{ title\?, description\?, keywords\?/u);
});
