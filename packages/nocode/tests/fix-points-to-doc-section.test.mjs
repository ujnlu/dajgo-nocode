// 每条 finding 的 `fix` 末尾指向 `references/derive-payload.md` 的一个**真实存在**的节名。
//
// ## 为什么这件事需要一条测试,而不只是一次人工核对
//
// `fix` 的用处是让作者动得了手。一条门报出「补上 `rollup` 那个键」,而展开写法、语料标定、
// 以及「猜错了会怎样」全在文档的某一节里 —— 不指过去,作者要么自己搜,要么就照着一句话猜。
//
// 而指过去之后就有了一条**新的**断口:文档的标题是散文,它会被改。改标题的人看不到这批
// `fix` 字符串(它们在另一棵树的 `.mjs` 里),于是这批指引会**静默**变成死链 —— 门照样报,
// 那句话照样印出来,只是它指的那一节已经不叫那个名字了。没有任何一道现有的门读文档标题。
//
// 这正是本仓库反复翻船的那个形状的一个小号版本:一个语义(「这条 finding 该去看哪一节」)
// 分散在两个文件里,没有唯一的权威。这里的权威是**文档自己的标题行**,而这条测试是那个
// 权威被读回来的唯一位置。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(here, '..');
const DOC = path.join(SKILL, 'references/derive-payload.md');
const PRECHECK = path.join(SKILL, 'scripts/derive-precheck.mjs');

// 文档现有的全部节名,逐字。
async function sectionNames() {
  const text = await readFile(DOC, 'utf8');
  return text.split('\n')
    .filter(line => /^#+\s/u.test(line))
    .map(line => line.replace(/^#+\s+/u, '').trim());
}

// 一条 finding 的整段 `fix`:从 `fix:` 起,到下一个同级键或这个对象字面量收尾为止。
// `}`/`]`/`});` 必须算终止符,否则这个匹配会越过对象边界把下一条语句一起吃进来,
// 于是「引用在末尾吗」问的就不是同一段文本了。
// `\b` 只在词字符边界上成立,所以 `}` / `]` / `);` 这三个终止符必须和关键字那一组分开写 ——
// 混在一组里时 `\b` 让它们永不匹配,于是匹配越过对象边界继续往下吃。
const FIX_BLOCK = new RegExp(
  String.raw`^(\s*)fix: (.*?)(?=^\s*(?:(?:note|why|doNot|detail|severity|code|decide`
  + String.raw`|entities|pages|declarations|const|let|async|function|test|export)\b|[}\])]))`,
  'gmsu');

// 每个 `fix` 里被引用的节名。引用的形状是固定的一句,所以这里读的是那一句里的书名号。
const REFERENCE = /`references\/derive-payload\.md` 的「([^」]+)」/gu;

async function referencedSections() {
  const source = await readFile(PRECHECK, 'utf8');
  return [...source.matchAll(REFERENCE)].map(match => unescape(match[1]));
}

// 源码里的 `\'` 在运行时是一个 `'`。比的必须是**作者最终读到的那个字符串**,不是源码字节 ——
// 三个节名里带撇号(`A Dashboard's …`),照源码字节比会把这三条全判成死链。
function unescape(text) {
  return text.replace(/\\(['"\\])/gu, '$1');
}

test('每个 fix 引用的节名在文档里真的存在', async () => {
  const sections = new Set(await sectionNames());
  const referenced = await referencedSections();
  assert.ok(referenced.length > 0, '一条引用都没有,说明这批指引根本没接上');
  const dead = referenced.filter(name => !sections.has(name));
  assert.deepEqual(dead, [],
    '这些节名在 references/derive-payload.md 里不存在 —— 一条死链比没有链更糟:'
    + '门照样报,那句话照样印出来,只是它指的那一节已经不叫那个名字了。'
    + `文档现有的节名是:\n  ${[...sections].join('\n  ')}`);
});

test('每一条 finding 的 fix 都指了一节,一条不许漏', async () => {
  const source = await readFile(PRECHECK, 'utf8');
  // `fix:` 开头到下一个同级键为止,就是这一条 finding 的整段 fix。
  const blocks = [...source.matchAll(FIX_BLOCK)];
  assert.ok(blocks.length >= 18, `预期至少 18 条 fix,读到 ${blocks.length} 条`);
  const missing = blocks
    .filter(block => !block[2].includes('references/derive-payload.md'))
    .map(block => block[2].slice(0, 70).replace(/\s+/gu, ' '));
  assert.deepEqual(missing, [],
    '这些 fix 没有指向任何一节。找不到对应节的不许瞎指 —— 报出来,而不是指一个最像的');
});

test('引用是 fix 的最后一句,不是夹在中间的一句', async () => {
  // 作者读 `fix` 是为了动手,而「去哪一节看展开写法」是动手之后的下一步。夹在中间会把
  // 那一句该接的上下文切断 —— 尤其是几条 `fix` 以一个条件段收尾(拦路的那一类、
  // 通配角色那一类),引用必须接在条件段之后才真的在末尾。
  const source = await readFile(PRECHECK, 'utf8');
  const blocks = [...source.matchAll(
    FIX_BLOCK)];
  for (const block of blocks) {
    const body = block[2];
    if (!body.includes('references/derive-payload.md')) continue;
    const after = body.slice(body.lastIndexOf('references/derive-payload.md'));
    // 引用之后只允许剩下「」。'」加收尾的逗号/空白 —— 节名里可能带 `\'`,所以这里不限定
    // 书名号内的字符。
    assert.ok(/」。'\s*,?\s*$/u.test(after.trim().replace(/\\'/gu, "'")),
      `引用不在 fix 的末尾:${body.slice(0, 70).replace(/\s+/gu, ' ')}`);
  }
});

test('文档节名没有重名 —— 否则「跳到那一节」是两个位置', async () => {
  const names = await sectionNames();
  const seen = new Set();
  const duplicated = names.filter(name => (seen.has(name) ? true : (seen.add(name), false)));
  assert.deepEqual(duplicated, [], '重名的节让引用指向两个位置,作者跳过去看到的可能是另一节');
});
