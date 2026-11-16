// 请求点名了一种从右往左写的界面语言，而产品声明的 locale 不是它。
//
// 文档方向从来没坏过：`main.tsx` 按 `CONTRACT.locale` 设 `documentElement.dir`，一份 `ar-SA`
// 的合同渲染出来就是 `dir="rtl"`（浏览器实测过）。它按**声明的语言**翻方向，不按标签里出现
// 过哪些文字——所以一个 `en-US` 的产品即使每个标签都带阿拉伯语，整份文档仍是 LTR。
//
// 翻过去之后有没有人跟着翻，是另一半，见本文件末尾那道门：一份 `ar-SA` 的实验室控制台交付
// 回来「整体乱七八糟」，因为组件是用物理方向类写的，文档翻了它们一个都没翻。
//
// 没有任何一道闸门会说话：合同自洽，`document-language` 门问的是「文档有没有按合同来」，
// 而这里合同本身就是 en-US。一份交付的实验室控制台因此被判「阿拉伯语缺少 RTL、lang 和真正的
// 语言切换」，无障碍与双语 4/8——而这个决定是在授权那一刻被静默做掉的。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { interfaceDirectionLoss } from '../scripts/derive-domain.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('an RTL interface language and an LTR locale is a loss this names', () => {
  // 转录里那一份：PRD §8 要阿拉伯语和英语双语界面，payload 声明 en-US。
  const loss = interfaceDirectionLoss('en-US', ['ar-SA', 'en-US']);
  assert.deepEqual(loss, { requested: ['ar-SA'], shipping: 'en-US' });

  // 产品本来就以那个方向出货时彻底安静——`main.tsx` 会把 dir 设成 rtl，没什么可说的。
  assert.equal(interfaceDirectionLoss('ar-SA', ['ar-SA', 'en-US']), null);
  // 请求没点名 RTL 语言，就没有方向可丢。中文和英文都是从左往右的。
  assert.equal(interfaceDirectionLoss('en-US', ['zh-CN', 'en-US']), null);
  assert.equal(interfaceDirectionLoss('zh-CN', []), null);
  // 地区后缀不参与判断：ar / ar-IQ / ar_SA 都是同一种语言。
  assert.deepEqual(interfaceDirectionLoss('en-US', ['ar'])?.requested, ['ar']);
  assert.deepEqual(interfaceDirectionLoss('en-US', ['ar_IQ'])?.requested, ['ar_IQ']);
  assert.equal(interfaceDirectionLoss('ar-IQ', ['ar-SA']), null);
  // 阿拉伯语不是唯一一种。
  assert.ok(interfaceDirectionLoss('en-US', ['he-IL']));
  assert.ok(interfaceDirectionLoss('en-US', ['fa-IR']));
  // 没有解析出 locale 时不出声：那是另一个缺陷（`document-language` 门在报），
  // 这一条报的是「声明成了别的方向」，得先有个声明。
  assert.equal(interfaceDirectionLoss(null, ['ar-SA']), null);
});

// 这份名单在仓库里有两份拼写，而且只能有两份一样的：`main.tsx` 编译进产物、真正决定 `dir`，
// derive 这一份只是提前预告它。改了一处而没改另一处，这条会红——预告一个不会发生的方向，
// 或者对一个真会翻的方向闭嘴，两种都比没有这条警告更糟。
test('the RTL language list matches the one that actually sets `dir`', async () => {
  const derive = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
  const main = await readFile(
    path.join(ROOT, 'templates/web-db-user/client/src/main.tsx'), 'utf8',
  );
  const pattern = /new Set\(\[(?:\s*'[a-z]{2}',?)+\s*\]\)/u;
  const listOf = (source) => {
    const found = source.match(/RTL_LANGUAGES = (new Set\(\[[^\]]*\]\))/u);
    assert.ok(found, '找不到 RTL_LANGUAGES');
    assert.match(found[1], pattern);
    return found[1].replace(/\s+/gu, '');
  };
  assert.equal(listOf(derive), listOf(main));
});

// 文档翻了方向，类名得跟着翻。
//
// 上面两条管的是「有没有声明成 RTL」，这条管的是「声明之后画对了没有」。一份交付的 `ar-SA`
// 控制台：图标和文字之间的空隙长在外侧（`mr-1.5` 在 RTL 下是外边），搜索图标钉在阅读末端
// （`left-3` + `pl-9`），窄视口钉住的操作列跑去压标识列（`right-0`），甘特条按物理 `left`
// 定位、坐标轴按 flex 逆排，于是每一条都落在错误的日期下。四个现象，一个成因。
//
// `components/ui/**` 不在范围内：那是 vendored 的 shadcn 原语，上游怎么写是上游的事，
// 本仓改了下次同步就没了。这里只钉本仓自己写的那几层。
const OWNED = ['business', 'components/structures',
  'components/DashboardLayout.tsx', 'components/DashboardLayoutSkeleton.tsx'];

const PHYSICAL = [
  [/^text-left$/u, 'text-start'], [/^text-right$/u, 'text-end'],
  [/^border-l(-.+)?$/u, 'border-s'], [/^border-r(-.+)?$/u, 'border-e'],
  [/^-?ml-/u, 'ms-'], [/^-?mr-/u, 'me-'], [/^-?pl-/u, 'ps-'], [/^-?pr-/u, 'pe-'],
  [/^-?left-/u, 'start-'], [/^-?right-/u, 'end-'],
];

// 只扫字符串字面量，注释跳过：本仓注释里满是 `a right-aligned money column` 这类散文，
// 按 token 扫会把它们全报成缺陷。
function offendingTokens(source) {
  const found = [];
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
        const base = raw.slice(raw.lastIndexOf(':') + 1).replace(/^['"`{}]+|['"`{}]+$/gu, '');
        const hit = base && PHYSICAL.find(([pattern]) => pattern.test(base));
        if (hit) found.push({ line: index + 1, base, want: hit[1] });
      }
    }
  });
  return found;
}

test('本仓自己写的组件用逻辑方向类，不用物理边', async () => {
  const { readdir } = await import('node:fs/promises');
  const base = path.join(ROOT, 'templates/web-db-user/client/src');
  const files = [];
  for (const entry of OWNED) {
    const full = path.join(base, entry);
    const walk = async dir => {
      for (const item of await readdir(dir, { withFileTypes: true })) {
        const next = path.join(dir, item.name);
        if (item.isDirectory()) await walk(next);
        else if (/\.tsx?$/u.test(item.name)) files.push(next);
      }
    };
    if (/\.tsx?$/u.test(entry)) files.push(full); else await walk(full);
  }
  const offenders = [];
  for (const file of files) {
    for (const { line, base: token, want } of offendingTokens(await readFile(file, 'utf8'))) {
      offenders.push(`${path.relative(base, file)}:${line} ${token} → ${want}…`);
    }
  }
  assert.deepEqual(offenders, [],
    `物理方向类在 dir="rtl" 下画到相反的一边：\n  ${offenders.join('\n  ')}`);
});

// 一份点名「阿拉伯语、法语、英语、西班牙语」四门的请求,默认 en-US、`translations` 里带着 ar-SA
// 的完整标签集:选阿拉伯语就是一页 RTL 的阿拉伯语产品(`main.tsx` 按选中的语言设 `dir`,
// `localized-contract.ts` 换整套标签)。这道门原来只看 `locale`,把它当成「英文控制台带阿拉伯语
// 尾巴」拒掉,且明说没有别的答案。
test('an RTL language carried as a full translation table is not a direction loss', () => {
  const table = { entities: { Habit: { label: 'عادة', fields: { name: 'العادة' } } } };
  assert.equal(interfaceDirectionLoss('en-US', ['en', 'fr', 'es', 'ar'], { 'ar-SA': table }), null);
  // An empty table is a key, not a language: the loss stands.
  assert.ok(interfaceDirectionLoss('en-US', ['en', 'ar'], { 'ar-SA': {} }));
  // A translation into some other language does not answer for the RTL one.
  assert.ok(interfaceDirectionLoss('en-US', ['en', 'ar'], { 'fr-FR': table }));
});

// 请求只说「多语言界面」没点名语言:`NOCODE_LANGUAGES_UNDECLARED` 让作者按目标市场把一组写进
// `languages`,译表里出现这一组就不是越界。请求点名了语言时,点名之外的译表照旧被拒。
test('translations for the languages the payload itself declares pass when the request names none', async () => {
  const { translationTable } = await import('../scripts/derive-domain.mjs');
  const table = { entities: { Booking: { label: 'Buchung' } } };
  const payload = { locale: 'zh-CN', languages: ['zh-CN', 'de-DE', 'en-US'], translations: { 'de-DE': table, 'en-US': table } };
  assert.deepEqual(Object.keys(translationTable(payload, [])), ['de-DE', 'en-US']);
  assert.throws(() => translationTable({ ...payload, translations: { 'fr-FR': table } }, ['de-DE']), /never names/u);
});
