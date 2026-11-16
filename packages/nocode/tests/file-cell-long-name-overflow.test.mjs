// 一个长附件名把整页推横 —— 416px 内容装进 390px 视口。
//
// 复现来自 `internal-admin-system-base` 的 R8/R9 两轮：`judge --url` 报
//
//   blocker | contract-version | mobile | overflow
//     page scrolls sideways: 416px of content in a 390px window
//     widest: div "合同归档_V1.1_业务方提交.pdf编辑删除"
//
// 那个最宽节点的名字就是病历：**文件名 + 编辑 + 删除 拼在同一行**，没有一个环节说得出
// 「这一行到这里为止」。文件名那一段来自 `field-render.tsx` 的 file 分支,它画的是一个
// `inline-flex` 锚点 —— `inline-flex` 是 `flex: 0 0 auto` 的近亲:它按 max-content 定宽,
// 而 max-content 由数据决定,不由视口决定。旁边的两个操作按钮各自 `shrink-0`
// (`CONTROL_BASE` 里就写着) 且 `whitespace-nowrap`,于是三段全都不肯让 —— 谁都不缩、
// 谁都不折,行宽等于三段之和,超出多少就横滚多少。
//
// 这条缺陷**时隐时现**,而且不是产品时好时坏:默认造数把附件名写成 `合同版本1号.txt`(短),
// 三段之和塞得进 390,于是两轮都看不见;`fixtures --review` 按真实交付物造数
// (`合同归档_V1.1_业务方提交.pdf`)之后它立刻逐字复现。所以这里的断言**必须带着一个
// 接近真实上限的长名字去量**,而不是量默认造数那个短名字 —— 用短名字量,这个测试自己
// 就会变成掩盖它的那层造数。
//
// 量的是宽度,不是 className。钉 className 的测试会在下一次 tailwind-merge 顺序变化时
// 假绿或假红,而「装不装得下 390」是这条 blocker 的原话。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

// 复现现场的那条真实附件名(R9 T8 的最宽节点),以及它在 390 视口下的实测数字。
const REVIEWED_NAME = '合同归档_V1.1_业务方提交.pdf';
// 同一批交付物里更靠上限的那一头。`fileNameOf` 的上界不是「造数写多长」,而是
// **文件系统允许多长**(255 字节),而附件名的来路是用户上传的文件本身 —— 一份走完
// 四节点会签的合同,归档时带上会签方、版次与日期是常态:
const LONG_NAME = '总部办公楼租赁合同_2026年度续签_法务部会签_业务方提交_V1.1_final.pdf';
const VIEWPORT = 390;

// 单行文本的排版宽度,按 `text-sm`(14px / line-height 20px)算:CJK 一字一个全角
// (14px),拉丁字母与标点按 UI 字体的实测均宽 7.8px。这套算术不是像素级字体度量,而是
// 一个**保守下界**:真实浏览器在 390px 下把整行量到 416px,同一份内容按这里算是 ~342px
// (还没算堆叠行的字段标签与容器内边距)。所以「连这个下界都装不下 390」⇒ 浏览器里
// 必然溢出;反过来,这个下界装得下并不自动等于浏览器装得下,所以下面还有两条结构断言。
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/u;
const LATIN_EM = 7.8;
function inkWidth(text, em = 14) {
  let total = 0;
  for (const ch of text) total += CJK.test(ch) ? em : LATIN_EM;
  return total;
}

// 一行里那三段,按 `record-table.tsx` 的堆叠行(`STACK_CELL` 是 flex 行)与
// `record-cards.tsx` 的操作组实际画法算:
//   编辑 —— `SECONDARY_ACTION`,有边框(2)、`px-3`(24)、`Pencil` 图标(14)+`me-1.5`(6);
//   删除 —— `QUIET_DESTRUCTIVE`,无边框无横内边距,图标(14)+间距(6);
// 两者都在 `CONTROL_BASE` 里带着 `shrink-0 whitespace-nowrap` —— 既不收缩也不折行,
// 所以它们占的宽度是这一行的**固定开销**,长文件名只能从剩下的额度里取。
// 行内 gap 取 `INLINE_GAP` 的下界 `max(0.5rem, …)` = 8px。
const EDIT_CHROME = 2 + 24 + 14 + 6;
const DELETE_CHROME = 14 + 6;
const GAP = 8;
// 承载这一行的那个面(`SURFACE` + `SURFACE_PAD`,或堆叠行的单元格内边距):左右各 12px
// 内边距 + 1px 边框。这一段是**视口里给不出去的**额度 —— 报告里那个最宽节点是一个 `div`,
// 它的宽度里就含着它自己的内边距。
const SURFACE_CHROME = (12 + 1) * 2;
const ACTIONS_WIDTH = inkWidth('编辑') + EDIT_CHROME + inkWidth('删除') + DELETE_CHROME
  + GAP * 2 + SURFACE_CHROME;
function rowWidth(fileNameWidth) {
  return fileNameWidth + ACTIONS_WIDTH;
}

// file 分支画出来的那个锚点。抓的是它自己的 className,因为「这一段有没有上界」
// 就写在那里。
function fileAnchorClasses(source) {
  const branch = source.slice(source.indexOf('if (href !== null) {'));
  const anchor = branch.slice(0, branch.indexOf('</a>'));
  const className = /className=\{cn\(([\s\S]*?)\n\s*\)\}/u.exec(anchor);
  assert.ok(className, 'file/link 分支的锚点必须仍然有 className');
  return className[1];
}

// 这一段在 390 下能占多宽:声明了上界就按上界,没有就按 max-content(= 整条名字的墨宽)。
// 截断出口可以在锚点自己身上,也可以在它内部承载词干的那一段上(扩展名要单独留住时,
// `truncate` 就必须落在词干那一段而不是锚点上),两处都算数。
function fileNameBudget(classes, name, source) {
  const cap = /max-w-\[(\d+(?:\.\d+)?)rem\]/u.exec(classes);
  const branch = source.slice(source.indexOf('if (href !== null) {'));
  const anchorBody = branch.slice(0, branch.indexOf('</a>'));
  const clipped = /\btruncate\b/u.test(classes) || /\boverflow-hidden\b/u.test(classes)
    || /className="[^"]*\btruncate\b/u.test(anchorBody);
  if (cap && clipped) return Number(cap[1]) * 16;
  if (clipped && /\bmin-w-0\b/u.test(classes)) return VIEWPORT;
  return inkWidth(name);
}

test('长附件名与行内操作按钮同处一行时装得进 390px 视口', async () => {
  const source = await structure('field-render.tsx');
  const classes = fileAnchorClasses(source);
  // 两条名字都要装得下:一条是复现现场那个最宽节点,一条是同族更靠上限的真实归档名。
  // 后者才是这条断言的重点 —— 缺陷的本质不是「某一个名字太长」,而是**这一段没有上界**,
  // 于是行宽由数据决定。名字越长溢出越多,而名字的长度渲染器管不着。
  for (const name of [REVIEWED_NAME, LONG_NAME]) {
    const total = rowWidth(fileNameBudget(classes, name, source));
    assert.ok(
      total <= VIEWPORT,
      `「${name}编辑删除」一行按保守下界算就要 ${Math.round(total)}px，`
      + `装不进 ${VIEWPORT}px 视口 —— file 分支的锚点没有给自己的宽度立上界：${classes.trim()}`,
    );
  }
});

test('file 分支的上界是可截断的上界，不是单靠 max-content', async () => {
  // 只加 `max-w-*` 不加截断,溢出会从「推横整页」变成「盖住隔壁一列」;
  // 只加截断不加 `min-w-0`,在 flex 行里 `inline-flex` 的自动最小宽度会把截断顶掉。
  const source = await structure('field-render.tsx');
  const classes = fileAnchorClasses(source);
  const branch = source.slice(source.indexOf('if (href !== null) {'));
  const anchorBody = branch.slice(0, branch.indexOf('</a>'));
  assert.match(classes, /\bmin-w-0\b/u, 'flex 行里的 inline 段落需要 min-w-0 才收缩得动');
  assert.match(classes, /\bmax-w-\[/u, '没有 max-w 上界,表格单元格里没人给它压力,列会直接长出去');
  assert.ok(
    /\btruncate\b/u.test(classes) || /className="[^"]*\btruncate\b/u.test(anchorBody),
    '收缩之后还需要一个截断出口',
  );
});

test('截断之后文件名仍然认得出是哪一个文件', async () => {
  // 这一条守的是**可用性**,不是布局:把名字截成看不出区别,和把整页推横一样交不了差。
  // 同一批合同附件里,几个名字的区别在**尾部**(`_V1.1_业务方提交` / `_V2.0_法务退回`),
  // 所以截断的那一头必须留住悬停/读屏能拿到全名的出口。
  const source = await structure('field-render.tsx');
  const branch = source.slice(source.indexOf('if (href !== null) {'));
  const anchor = branch.slice(0, branch.indexOf('</a>'));
  assert.match(anchor, /\btitle=\{/u, '截断的文件名必须留一个 title,否则读者认不出是哪一份');
  // 扩展名不许跟着词干一起被吃掉:它是尾巴里唯一长度可预期、且对读者恒有意义的一段。
  // 浏览器实测(390px / 14rem):`truncate` 落在锚点上时,两条真实归档名双双截成
  // 「总部办公楼租赁合同_2026年度续」—— 连是不是同一个文件都看不出来;把扩展名拆成自己
  // 那一段之后,两条都还印着 `.pdf`。
  assert.match(anchor, /\bshrink-0\b/u, '扩展名那一段必须 shrink-0,否则它跟着词干一起被压掉');
  assert.match(source, /export function fileNameParts\b/u, '词干/扩展名的切分要是一个可测的函数');
});

// 切分本身,直接调函数 —— 不看源码文本。
// 从 tsx 里把这个纯函数取出来跑:它不依赖 React,也不依赖任何 import。
async function loadFileNameParts() {
  const source = await structure('field-render.tsx');
  const start = source.indexOf('export function fileNameParts');
  assert.ok(start > 0, '必须找到 fileNameParts');
  const body = source.slice(start, source.indexOf('\n}', start) + 2)
    .replace('export function', 'function')
    .replace(/: readonly \[string, string\]/u, '')
    .replace(/: string/gu, '');
  // eslint-disable-next-line no-new-func
  return new Function(`${body}; return fileNameParts;`)();
}

test('词干与扩展名的切分对真实名字与边界形状都成立', async () => {
  const parts = await loadFileNameParts();
  // 常态:扩展名留住,词干让位。
  assert.deepEqual(parts('合同归档_V1.1_业务方提交.pdf'), ['合同归档_V1.1_业务方提交', '.pdf']);
  // 多段扩展:留住最后一段,`.tar` 跟着词干走 —— 它仍然读得出是个归档包。
  assert.deepEqual(parts('归档.tar.gz'), ['归档.tar', '.gz']);
  // 没有扩展名:整条都是词干,渲染回退成修改前的样子(一段 truncate),不多画一个空 span。
  assert.deepEqual(parts('no-extension-at-all'), ['no-extension-at-all', '']);
  // 点号在头上的隐藏文件不是「空词干 + 扩展名」。
  assert.deepEqual(parts('.gitignore'), ['.gitignore', '']);
  // 点号后面不像扩展名(太长/带空格)时不切,否则会把句子中间的词切下来当类型。
  assert.deepEqual(parts('会议纪要.2026年第三季度行政例会'), ['会议纪要.2026年第三季度行政例会', '']);
  assert.deepEqual(parts('报表.第 3 版'), ['报表.第 3 版', '']);
  // 空字符串不炸。
  assert.deepEqual(parts(''), ['', '']);
});
