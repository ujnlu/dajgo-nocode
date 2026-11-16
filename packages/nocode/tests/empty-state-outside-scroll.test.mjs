// 「这里为什么是空的」这句话，被它要解释的那块空屏挡住了。
//
// 空态原本画在 `<td colSpan={span}>` 里。单元格的宽度是**表格**的宽度，不是**屏幕**的宽度，
// 而 `Empty` 是 `items-center justify-center` 包着一个 `max-w-sm` 的头部——两件事凑在一起，
// 就是一句居中在表格中线上的话。
//
// 一份 390px 手机端评审量到：七列表格 892px，容器 356px；`scrollLeft` 为 0 时，那句
// 「暂无记录」落在 x≈254–638，读者看见的是一个空框，必须横向划一段才能读到解释。整个渲染器
// 里唯一一句以「解释空屏」为职责的文案，恰好被空屏藏了起来。
//
// 修法不是给它加对齐类——单元格还是 892px 宽，怎么对齐都在表格的坐标系里。滚动容器的**兄弟**
// 才在视口的坐标系里。所以这里钉的是**嵌套关系**，不是某个 class：表头继续横向滚动（表格有哪
// 些列，空的时候一样值得读），空态和失败态不跟着滚。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(
  path.join(ROOT, 'template-fragment/structures/record-table.tsx'), 'utf8',
);

// 只追踪决定滚动归属的容器。移除注释，避免把设计说明里的 JSX 当成活节点；
// 用配对后的祖先关系检查，而非 EmptyState 恰好出现在 </Table> 后面的字符下标。
function containersOf(text) {
  const body = text.slice(text.indexOf('export function RecordTable('))
    .replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  const stack = [];
  const nodes = [];
  for (const match of body.matchAll(/<(\/?)(div|Table|TableHeader|EmptyState|LoadFailure)\b[^>]*>/gu)) {
    const [, closing, tag] = match;
    if (closing) {
      assert.equal(stack.pop()?.tag, tag, `容器未配对: ${match[0]}`);
      continue;
    }
    const node = { tag, opening: match[0], ancestors: [...stack], parent: stack.at(-1) };
    nodes.push(node);
    if (!match[0].endsWith('/>')) stack.push(node);
  }
  assert.equal(stack.length, 0, '容器扫描必须完整，不能把未检查当成通过');
  return nodes;
}
const nodes = containersOf(source);
const scrollers = nodes.filter(node => node.tag === 'div' && /overflow-x-auto/u.test(node.opening));

test('空态与失败态是横向滚动容器的兄弟，不是它里面的单元格', () => {
  assert.equal(scrollers.length, 1, '必须定位到实际滚动容器');
  const [scroller] = scrollers;
  for (const tag of ['EmptyState', 'LoadFailure']) {
    const states = nodes.filter(node => node.tag === tag);
    assert.equal(states.length, 1, `${tag} 必须有且只有一个真实出口`);
    for (const state of states) {
      assert.equal(state.parent, scroller.parent, `${tag} 必须与滚动容器同级`);
      assert.ok(!state.ancestors.some(node => node.tag === 'Table' || scrollers.includes(node)),
        `${tag} 不能位于表格或滚动容器内，即使它在 </Table> 后面`);
    }
  }
  // 查询中不冒出空态，失败与空态互斥，并且重试、筛选文案及新建提示仍接到出口。
  const body = source.replace(/\/\*[\s\S]*?\*\//gu, '');
  assert.match(body, /!isPending\s*&&\s*records\.length === 0\s*&&\s*\(\s*failed\s*\?\s*<LoadFailure/u);
  assert.match(nodes.find(node => node.tag === 'LoadFailure').opening, /onRetry=\{onRetry\}/u);
  const empty = nodes.find(node => node.tag === 'EmptyState').opening;
  assert.match(empty, /reason=\{filtered \? 'filtered' : 'empty'\}/u);
  assert.match(empty, /actionLabel=\{canCreate && !filtered \? copy\.create : undefined\}/u);
});

test('表头留在滚动容器里：空表也要保留它的列结构', () => {
  assert.equal(scrollers.length, 1);
  const tables = nodes.filter(node => node.tag === 'Table');
  assert.equal(tables.length, 1);
  assert.equal(tables[0].parent, scrollers[0]);
  const headers = nodes.filter(node => node.tag === 'TableHeader');
  assert.equal(headers.length, 1);
  assert.equal(headers[0].parent, tables[0]);
  // 表格自身无 records.length 条件；空态分支只控制外面的消息。
  // 中间允许一段 JSX 注释。这条正则重述的是上面那句 `tables[0].parent === scrollers[0]`
  // ——「表格是滚动容器的直接孩子」由 AST 那句管着,而这句原本连「中间一个字符都不能有」
  // 一起钉住了,于是在容器和表格之间写一行解释就把它判红。
  assert.match(source, /<div\b[^>]*data-responsive-table[^>]*>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<Table\b/u);
});
