// 图例上那个名字,是这一行的身份,不是它的装饰。
//
// 两处都写成 `truncate`,而窄视口下被省略掉的正是身份 —— 一份交付的控制台被验收记成
// 「图表图例截断」，证据是 390px 的管理页「移动图例出现省略」。份额看得见，是谁的份额看不见。
//
// 这个仓库已经判过同一条:`month-scope` 那条把日历格里的条目画成 `truncate` 的 `<p>`，
// 交付出去印着「宴会销售机会 · 张…」。所以这里钉的是规则，不是这一次的字符串。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 每一处都带上它旁边那个 `shrink-0` 的数字 —— 那才是标签宽度不够的原因,也是「换行」而不是
// 「给它更多空间」才是答案的原因。
const LEGENDS = [
  ['dashboard-summary.tsx', 'row.field.label ?? row.field.name'],
  ['chart-view.tsx', 'stage.label'],
];

for (const [file, expression] of LEGENDS) {
  test(`${file} 的图例名换行,不省略`, async () => {
    const source = await structure(file);
    const line = source
      .split('\n')
      .find(candidate => candidate.includes(expression) && candidate.includes('<span'));
    assert.ok(line, `${file} 里找不到画 ${expression} 的那一行`);
    assert.doesNotMatch(
      line,
      /\btruncate\b/u,
      '省略号吃掉的是这一行的身份 —— 读者看得见份额,看不见是谁的份额',
    );
    assert.match(line, /\bbreak-words\b/u, '长名字应当折行');
    // `truncate` 走了,`min-w-0` 得留着:没有它这个 flex 项收不到内容宽度以下,长名字会把
    // 旁边那个数字挤出容器,那是拿一个溢出换掉一个省略号。
    assert.match(line, /\bmin-w-0\b/u);
  });
}
