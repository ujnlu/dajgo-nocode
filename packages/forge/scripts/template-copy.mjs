// 一句话被写在了五个实体上。
//
// 一份实验室控制台的验收在两条判据下记了同一件事:
//
//   「多数详情标题/说明采用 The full ... record 通用文案」(交互与反馈 0.50)
//   「多个实体使用相同 New/Import/Export、表格和 The full record 详情模板」(工艺与辨识度 0.50)
//
// 那不是一句难听的文案,是一个**产品没有被写出来**的证据:一个详情弹窗如果只能说「这是这条
// 记录的全部字段」,说明写它的人没有拿到任何关于这个业务的东西可说,于是二十个实体共用了同一
// 个模板 —— 而共用模板正是这件事唯一留下的痕迹。
//
// 判据不用词表。词表要么漏(下一份产品写的是「完整信息」),要么误伤(「保存」也是重复的)。
// 判的是**同一句人可读的话出现在几个页面上**:把插值抹成占位符之后,一模一样的一句话出现在
// 三个以上的实体页面里,而且它长得像一句话不像一个按钮标签。共享组件里的文案不会命中 ——
// 它只写了一遍,住在一个文件里。
//
// 报告,不拦。这里没有可以标定的语料(每一份产物的页面都是那一次写的),而一个拦得住交付的门
// 靠猜是不能上线的 —— `REQUEST_GAP` 那次就是这么学会的。它要做的是把一件作者自己看不见的事
// (没人会同时打开五个详情页)摆到眼前。

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { authoredFiles } from './inert-controls.mjs';

// 一句话,而不是一个标签。
//
// 「保存」「Cancel」「New」「Import」「Save changes」落在下面,而「The full patient record」
// 和「完整的患者记录信息」落在上面。按**可见分量**而不是码元:一句中文短句的字符数只有同义
// 英文的三分之一,按码元定一个门槛会让所有中文产品免检。
//
// 8 这个数没有语料可以标定 —— 每一份产物的页面都是那一次写的,没有一个可以拿来量的集合。所以
// 它被定在「三个词的描述性短语进得来,两个词的按钮标签进不来」这条线上,而这道检查是报告不是
// 门:定错了的代价是多一行字,不是拦下一次交付。
const SENTENCE_FLOOR = 8;
const CJK = /[㐀-鿿豈-﫿]/u;

// 带字母(或汉字)的那些 token。标点不是词。
//
// 这一条是对着本仓 98 个文件标定出来的:不加它,`) : (` 和 `0 && (` 各被报了一次 —— JSX 的
// 三元分隔符从 `>…<` 之间漏出来,三个「词」全是标点,分量算出来刚好过线。一句话至少有两个词,
// 而一个词至少有一个字母。
function words(text) {
  const tokens = text.trim().split(/\s+/u).filter(token => /[\p{L}\p{N}]/u.test(token));
  // 至少有一个两字符以上的词。全是单字符的那些是 `0 && (` 这类漏出来的代码片段,而
  // 「Find a patient」里的 `a` 是一个真的词,不该因为它只有一个字母就把整句话算短。
  return tokens.some(token => token.length >= 2) ? tokens : [];
}

function visibleWeight(text) {
  // 一个汉字承载的信息约等于一个英文词。按词计中文永远是 1,按字符计英文永远超标,所以两种
  // 分开数再取大的那个 —— 判的是「这是不是一句话」,而两种语言说同一句话的长度差三倍。
  if (CJK.test(text)) return text.replace(/[\s\p{P}]+/gu, '').length;
  const tokens = words(text);
  // 一个词的短语是标签,不是话。`Import`、`Export`、`New` 都在这里被挡住,而它们正是那份验收
  // 点名的「多个实体使用相同 New/Import/Export」—— 那一半是**结构**重复,不是文案重复,
  // 由重复出现在几页上单独说,不该混进这条里当成一句共用的话。
  if (tokens.length < 2) return 0;
  return Math.max(tokens.length * 3, text.replace(/[\s\p{P}]+/gu, '').length / 2);
}

/** 把插值抹成占位符:`The full ${label} record` 和 `The full ${name} record` 是同一句话。 */
export function normalizeCopy(text) {
  return text
    .replace(/\$\{[^}]*\}/gu, '{}')
    .replace(/\{[^}]*\}/gu, '{}')
    .replace(/\s+/gu, ' ')
    .trim();
}

// 不承载文案的属性。它们的值重复是对的:一个 `className="text-sm"` 出现在四十个文件里不是
// 缺陷,一个 `data-business-action="create"` 出现在每一页上是这套渲染器要求的。
//
// 按属性**名**排除,不按值的样子排除 —— 后者要认得出 tailwind 的类名长什么样,而那是一张会
// 过时的表。承载文案的属性(`title`、`placeholder`、`aria-label`、`label`)留着:它们是产品
// 说给人听的话,重复了同样算数。
const NON_COPY_ATTRIBUTE =
  /\b(?:className|class|data-[\w-]+|key|id|href|src|to|type|name|role|htmlFor|viewId|entity|field|action|method|target|rel|scope|value|from|path|icon)\s*=\s*(?:"[^"]*"|'[^']*'|\{[^{}]*\})/gu;

// 人可读的字符串字面量,以及 JSX 里裸着的文字。
const TEMPLATE_LITERAL = /`([^`\\$]*(?:\$\{[^}]*\}[^`\\$]*)*)`/gu;
const PLAIN_LITERAL = /(['"])((?:(?!\1)[^\\\n])*)\1/gu;
const JSX_TEXT = />([^<>{}]{4,})</gu;

// 一句人可读的话该有的样子。代码里的字符串大多不是:路径、类名、marker、导入说明符。
const NOT_PROSE = /^[\w$@./-]*$/u;
const LOOKS_LIKE_CODE = /[<>{}\\]|=>|::|^\s*[.#]/u;

export function humanCopyIn(source) {
  const found = new Set();
  const take = (text) => {
    const trimmed = String(text).trim();
    if (!trimmed) return;
    // 先抹插值再判「像不像代码」。反过来做的话 `The full ${label} record` 会因为自带一对
    // 花括号被当成代码扔掉 —— 而那句话正是这道检查存在的理由。
    const normalized = normalizeCopy(trimmed);
    const bare = normalized.replace(/\{\}/gu, ' ').replace(/\s+/gu, ' ').trim();
    // 抹掉插值之后什么都不剩的,是一个纯变量,不是一句话。
    if (bare.length < 4 || NOT_PROSE.test(bare) || LOOKS_LIKE_CODE.test(bare)) return;
    if (visibleWeight(bare) < SENTENCE_FLOOR) return;
    found.add(normalized);
  };
  // 注释里的句子不是产品说的话,属性名里的值大多也不是。
  const code = source
    .replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1')
    .replace(NON_COPY_ATTRIBUTE, ' ');
  for (const match of code.matchAll(TEMPLATE_LITERAL)) take(match[1]);
  for (const match of code.matchAll(PLAIN_LITERAL)) take(match[2]);
  for (const match of code.matchAll(JSX_TEXT)) take(match[1]);
  return found;
}

/**
 * 同一句话被写在了几个页面上。
 *
 * `files` 是 `[{file, source}]`。返回按覆盖面从大到小排的模板,只留三个页面以上的 ——
 * 两个页面共用一句话是复制粘贴,三个以上是这个产品在用一个模板代替它自己的话。
 */
export function repeatedCopy(files, { floor = 3 } = {}) {
  const pages = new Map();
  for (const { file, source } of files) {
    for (const copy of humanCopyIn(source)) {
      const held = pages.get(copy) ?? new Set();
      held.add(file);
      pages.set(copy, held);
    }
  }
  return [...pages.entries()]
    .filter(([, where]) => where.size >= floor)
    .map(([copy, where]) => ({ copy, pages: [...where].sort() }))
    .sort((left, right) => right.pages.length - left.pages.length || left.copy.localeCompare(right.copy));
}

// 报出去的那一份,按体量裁过。
//
// 工具结果常驻上下文,而重复的大块成本随轮数二次增长 —— 一份 12 条 × 9 页的完整清单量出来
// 1839 tokens,其中 1214 是那些反复出现的文件路径本身,占 66%。数字才是判据(「这句话铺了几页」),
// 路径只需要够定位:给个数,再给三条。同一份产物里第四条路径没有告诉读者任何新的东西。
function trimmed(entry) {
  return {
    copy: entry.copy.length > 120 ? `${entry.copy.slice(0, 117)}…` : entry.copy,
    pageCount: entry.pages.length,
    pages: entry.pages.slice(0, 3),
    ...(entry.pages.length > 3 ? { morePages: entry.pages.length - 3 } : {}),
  };
}

export async function templateCopyGate(appRoot) {
  const files = await authoredFiles(appRoot);
  if (files.length < 3) {
    return { gate: 'template-copy', status: 'skip', detail: 'fewer than three authored pages' };
  }
  const sources = [];
  for (const file of files) {
    sources.push({
      file: path.relative(appRoot, file),
      source: await readFile(file, 'utf8').catch(() => ''),
    });
  }
  const repeated = repeatedCopy(sources);
  if (repeated.length === 0) {
    return { gate: 'template-copy', status: 'pass', checked: files.length };
  }
  return {
    gate: 'template-copy',
    // 报告,不拦 —— 见文件抬头。
    status: 'report',
    checked: files.length,
    repeated: repeated.slice(0, 8).map(trimmed),
    ...(repeated.length > 8 ? { omitted: repeated.length - 8 } : {}),
    detail: `${repeated.length} sentence(s) are written on three or more of this product's `
      + `${files.length} pages, interpolations aside. The widest covers `
      + `${repeated[0].pages.length}: ${JSON.stringify(repeated[0].copy)}.`,
    reads: 'A detail surface that can only say "this is the whole record" is one nobody had '
      + 'anything about the business to write on. An acceptance review of a delivered lab '
      + 'console scored it twice — 「多数详情标题/说明采用 The full ... record 通用文案」 and '
      + '「多个实体使用相同…详情模板」 — and the shared template is the only trace it leaves.',
    decide: 'Read the list. A shared empty state or a shared error is fine and should stay '
      + 'shared — move it into one component rather than repeating it. A sentence that '
      + 'describes a *record* generically is the one to replace: say what this entity is for '
      + 'in this business, and what the reader does next with it. The contract already '
      + 'carries the material — `entityPresentation` names the shape its records want, and '
      + '`requestTerm` carries the request\'s own word for it.',
  };
}
