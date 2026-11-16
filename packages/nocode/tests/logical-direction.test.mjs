// 阿拉伯语控制台交付回来是「整体乱七八糟」：时间线的条全部落在错误的日期下，图标和文字之间
// 的空隙长在外侧，搜索图标钉在阅读末端，窄视口钉住的操作列压住了标识列。
//
// 一个成因，不是四个。渲染器整片是用**物理**方向类写的（`mr-1.5` / `pl-9` / `text-left` /
// `right-0` / `border-l`），而 `main.tsx` 会按 `CONTRACT.locale` 把 `documentElement.dir`
// 设成 `rtl`。物理边不跟着阅读方向走：文档翻过去了，这些类一个都没翻。
//
// 静态可判，所以在这里判，而不是等浏览器 QA——那一趟只报「某页留白 69%」这类现象，报不出
// 「这一页每个间距都长在了外侧」。修的时候一次换掉 64 处；这道门管的是不再回流。
//
// 只在字符串字面量里扫，注释跳过：本仓注释里满是 `a right-aligned money column` 这类散文，
// 按 token 改写会把它们改成胡话，按 token 扫描会把它们报成缺陷。
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FRAGMENT = path.join(ROOT, 'template-fragment');

// 物理 → 逻辑。左边这些在 `dir="rtl"` 下画到相反的一边，右边这些不会。
const PHYSICAL = [
  [/^text-left$/u, 'text-start'],
  [/^text-right$/u, 'text-end'],
  [/^border-l(-.+)?$/u, 'border-s'],
  [/^border-r(-.+)?$/u, 'border-e'],
  [/^-?ml-/u, 'ms-'],
  [/^-?mr-/u, 'me-'],
  [/^-?pl-/u, 'ps-'],
  [/^-?pr-/u, 'pe-'],
  [/^-?left-/u, 'start-'],
  [/^-?right-/u, 'end-'],
];

// 有意保留物理边的地方写在这里，连理由一起写。空集是当前状态，不是一个愿望：
// 2026-09-02 一次性换完之后，template-fragment 下一处都没有。
const DELIBERATE = new Set();

async function sources(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sources(full));
    else if (/\.tsx?$/u.test(entry.name)) found.push(full);
  }
  return found;
}

// 行内的字符串字面量，且这一行不是注释。块注释按 `/*` 开头、`*/` 结尾跟踪；JSX 的
// `{/* ... */}` 也走同一条路。
function classTokens(source) {
  const tokens = [];
  let block = false;
  source.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (block) { if (trimmed.includes('*/')) block = false; return; }
    if (trimmed.startsWith('/*') || trimmed.startsWith('{/*')) {
      if (!trimmed.includes('*/')) block = true;
      return;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    for (const literal of line.match(/'[^']*'|"[^"]*"|`[^`]*`/gu) ?? []) {
      for (const raw of literal.slice(1, -1).split(/\s+/u)) {
        // 变体前缀（`sm:` / `max-md:` / `group-hover:`）不参与判断，剥到最后一个冒号之后。
        const base = raw.slice(raw.lastIndexOf(':') + 1).replace(/^['"`{}]+|['"`{}]+$/gu, '');
        if (base) tokens.push({ base, line: index + 1 });
      }
    }
  });
  return tokens;
}

test('渲染器不用物理方向类写布局——产品会以 dir="rtl" 交付', async () => {
  const offenders = [];
  for (const file of await sources(FRAGMENT)) {
    for (const { base, line } of classTokens(await readFile(file, 'utf8'))) {
      const hit = PHYSICAL.find(([pattern]) => pattern.test(base));
      const where = `${path.relative(ROOT, file)}:${line}`;
      if (hit && !DELIBERATE.has(where)) offenders.push(`${where} ${base} → ${hit[1]}…`);
    }
  }
  assert.deepEqual(offenders, [],
    `物理方向类在 dir="rtl" 下画到相反的一边：\n  ${offenders.join('\n  ')}`);
});

// 内联样式走同一条规矩，而且这一条是甘特条真正踩到的：算术是对的，属性是物理的。
test('内联定位也用逻辑属性', async () => {
  const offenders = [];
  for (const file of await sources(FRAGMENT)) {
    const source = await readFile(file, 'utf8');
    for (const property of ['left', 'right', 'marginLeft', 'marginRight',
      'paddingLeft', 'paddingRight', 'borderLeft', 'borderRight', 'textAlign']) {
      if (new RegExp(`\\b${property}:\\s*\`|\\b${property}:\\s*'`, 'u').test(source)) {
        offenders.push(`${path.relative(ROOT, file)} ${property}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `内联物理属性：${offenders.join(', ')}`);
});
