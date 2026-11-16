// 长名字被从尾部省略,而尾部正是身份 —— 两行看起来一模一样。
//
// 判词来自两份评测:
//
//   D2.2 | frappe-light-c-only-02
//     核心列表在 1280 与 320 两档均可用,但多个长名称被省略到难以区分末尾编号,影响直接辨认
//   D2.2 | light-web-b-plus-c-03
//     320px 搜索卡片的长姓名与最右操作有局部裁切
//
// 病灶是 `field-render.tsx` 里那条兜底 span 加上 `TEXT_CELL_CLASS` 的 `truncate`:CSS 的
// `text-overflow: ellipsis` 从**末尾**切,而「设备-东京仓库-区域A-编号00123」和「…00124」
// 的差别整个住在末尾。省略之后两行都是「设备-东京仓库-区域A-编…」,读者失去的正是他要找的
// 那一台。
//
// 同一个文件已经为同一件事修过两次,两次都只修了一种:URL 的 slug、文件名的扩展名。文件名
// 那次的解法是 `fileNameParts` —— 词干进一个会截断的 span、扩展名进一个 `shrink-0` 的
// span,省略号落在中间。`identifyingTail` 是把这个机制搬到普通文本列上,不是新发明一套。
//
// 为什么不用 JS 量宽度再截:量宽度要一次 `getBoundingClientRect()`,而列宽随视口变,量完还得
// 跟着变 —— 纯 CSS 的两段式在 1280 和 320 两档都自动成立,且渲染路径上零新增计算。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const FRAGMENT = path.join(HERE, '..', 'template-fragment', 'structures');

const structure = name => readFile(path.join(FRAGMENT, name), 'utf8');

test('切分是一个可测的导出函数,不是埋在 JSX 里的一段三元', async () => {
  const source = await structure('field-render.tsx');
  assert.match(source, /export function identifyingTail\b/u);
});

// 直接把纯函数从 tsx 里取出来跑 —— 它不依赖 React,也不依赖任何 import。
// 这条路子跟 `file-cell-long-name-overflow.test.mjs` 取 `fileNameParts` 是同一条。
async function loadIdentifyingTail() {
  const source = await structure('field-render.tsx');
  const start = source.indexOf('export function identifyingTail');
  assert.ok(start > 0, '必须找到 identifyingTail');
  const body = source.slice(start, source.indexOf('\n}', start) + 2)
    .replace('export function', 'function')
    .replace(/: readonly \[string, string\]/u, '')
    .replace(/: string/gu, '');
  // eslint-disable-next-line no-new-func
  return new Function(`${body}; return identifyingTail;`)();
}

test('带编号的长名字保住尾巴,而两行的差别正在尾巴上', async () => {
  const split = await loadIdentifyingTail();
  const [headA, tailA] = split('设备-东京仓库-区域A-编号00123');
  const [headB, tailB] = split('设备-东京仓库-区域A-编号00124');
  assert.equal(tailA, '编号00123');
  assert.equal(tailB, '编号00124');
  assert.equal(headA, headB, '两行的头本来就一样,所以省略头是安全的');
  assert.notEqual(tailA, tailB, '差别必须落在被钉住的那一段上,否则这条修复没有意义');
});

test('真实交付里的几种写法都切在该切的地方', async () => {
  const split = await loadIdentifyingTail();
  const table = [
    ['Ahmet Yılmaz Müşteri Kaydı 4821', '4821'],
    ['INV-2026-000418', '000418'],
    ['주문-서울-2026-0418', '0418'],
    ['報告書（2026年度）第12号', '第12号'],
  ];
  for (const [value, tail] of table) {
    assert.equal(split(value)[1], tail, `${value} 的尾巴该是 ${tail}`);
  }
});

test('没有可保的尾巴就不切 —— 切了只会让短格子多一个不肯缩的词', async () => {
  const split = await loadIdentifyingTail();
  for (const value of [
    'Ahmet Yılmaz',                    // 短,本来就不会被省略
    'Kuzey Bölge Satış Temsilcisi',    // 长,但尾部没有编号,省略末尾不损失身份
    'Very Long Product Name Without Any Number',
    '12345678901234567890',            // 整格就是一个编号,钉住它等于不截断
  ]) {
    assert.equal(split(value)[1], '', `${value} 不该被切`);
    assert.equal(split(value)[0], value, '不切的时候要原样返回');
  }
});

test('尾巴用 shrink-0、头用 truncate —— 省略号必须落在中间', async () => {
  const source = await structure('field-render.tsx');
  const at = source.indexOf('const [head, tail] =');
  assert.ok(at > 0, '兜底分支里要有这次切分');
  const branch = source.slice(at, source.indexOf('\n}', at));
  assert.match(branch, /<span className="truncate">\{head\}<\/span>/u,
    '头要能截断,否则整格被尾巴顶宽,又回到横滚那条老缺陷');
  assert.match(branch, /<span className="shrink-0">\{tail\}<\/span>/u,
    '尾巴不能缩,否则它照旧会被省略掉');
  assert.match(branch, /min-w-0/u,
    'flex 子项默认 min-width:auto,不写 min-w-0 的话里面的 truncate 不会生效');
  assert.match(branch, /max-w-full/u, '不能越过父级 `max-w-[18rem]` 那道总宽');
});

test('数字列不参与切分:被省略的数字不是更短的数字,是一个错的数字', async () => {
  const source = await structure('field-render.tsx');
  const at = source.indexOf('const [head, tail] =');
  const line = source.slice(at, source.indexOf('\n', at));
  assert.match(line, /plainNumberField\(field\)\s*\?\s*\[text, ''\]/u,
    '纯数字列要在切分之前就被挡住');
});

// ── 首屏之下的次要卡片要比主卡短,层级由行数说出来 ─────────────────────────────────
//
//   D2.1 | internal-admin-system-ba
//     核心费用与人数指标位于首屏顶部,但下方待办风险、经营日历和多组通用面板占据大量篇幅,
//     重点层级被明显稀释
//   D2.1 | internal-admin-system-he
//     工作台下半部三个长列表使次要信息在移动端占据很长滚动距离
//
// 以前主卡 10 行、次卡 8 行 —— 三张次卡 24 行次要内容压在读数之下,而「谁重要」在行数上看不出来。
test('工作台的次要卡片比主卡短', async () => {
  const source = await structure('dashboard-view.tsx');
  assert.match(source, /const perSecondaryCard = Math\.min\(perCard, 5\);/u,
    '5 要复用 `density === "compact"` 定过的那个数,不是另挑一个');
  // 主卡那一半此前逐字钉着 `perCard + 2`。那 `+2` 是「一条记录占两行」时代的形状:名字一行、
  // 标签-值一行,十行两行制。记录行改成一行一条之后,`perCard` 自己就是主卡的行数(6),再加二
  // 等于把刚省下来的高度还回去。钉的应该是这条规则本身 —— 主卡比次卡长,而次卡是那个 5。
  const limits = [...source.matchAll(/limit=\{index === 0 \? ([\w+ ]+) : (\w+)\}/gu)]
    .map(match => ({ primary: match[1].trim(), secondary: match[2] }));
  assert.ok(limits.length >= 2, '声明 sections 的分支和兜底分支都要按这个上限画');
  for (const { primary, secondary } of limits) {
    assert.equal(secondary, 'perSecondaryCard',
      '次卡不能再跟主卡一样长,否则首屏读数的重点又被抹平');
    assert.match(primary, /^perCard( \+ \d+)?$/u, '主卡的行数从同一个 `perCard` 出发');
  }
  // 而 `perCard` 本身要小于「一屏读得完」的那个数:一行一条之后 8 行是 8 行,不再是 16 行,
  // 但一张摘要卡仍然不是列表页。
  const perCard = /const perCard = composition\.density === 'compact' \? (\d+) : (\d+);/u.exec(source);
  assert.ok(perCard, 'perCard 不再是一个能读出来的上限');
  assert.ok(Number(perCard[2]) <= 8, `主卡 ${perCard[2]} 行已经不是摘要`);
  assert.ok(Number(perCard[1]) <= Number(perCard[2]), 'compact 那一档不该比默认档更长');
});
