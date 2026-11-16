import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { repoFile } from './paths.mjs';

// U6：`open-shell.mjs` 把声明的 aggregate 归一化成瓦片印在数字底下的那句口径小字。
// 归一化写成一条三元链，只接住了 `count` 和 `avg`/`average`，其余一律 `: 'sum'` 兜底
// —— 于是一条声明为 `max` 的 measure，服务端按最大值算，瓦片底下印「合计」。
//
// 数字是对的，标签是错的，所以没有任何一条数值断言能抓到它：读者看到「合计 ¥217,899」
// 并按合计去理解那个数，而它其实是某一行的最大值。这比数字错更难发现。
//
// 这里守两条，第二条才是根因：
// 1. `max`/`min` 不许被归一化成 `sum`（口径不许说谎）。
// 2. **未知**的 aggregate 不许静默落进 `sum`。兜底本身就是缺陷来源 —— 任何以后新增的
//    aggregate 都会自动继承「默默印成合计」这个行为，而不是在生成期响亮地报错。
const SHELL = 'new-sKills/scripts/open-shell.mjs';

const stripComments = source => source
  .replace(/\/\*[\s\S]*?\*\//gu, ' ')
  .replace(/^\s*\/\/.*$/gmu, ' ');

const loadShell = async () => stripComments(await readFile(await repoFile(SHELL), 'utf8'));

// 把归一化那一段单独切出来：从 `declaredMetricMeasure` 的函数头到它的收尾，
// 这样别处出现的 `'sum'` 字面量不会污染断言。
const normalizerBody = source => {
  const start = source.indexOf('function declaredMetricMeasure');
  assert.ok(start >= 0, `${SHELL} 里找不到 declaredMetricMeasure —— 这条断言要跟着改`);
  const rest = source.slice(start);
  const end = rest.indexOf('\n}');
  assert.ok(end > 0, 'declaredMetricMeasure 的函数体没有收尾？');
  return rest.slice(0, end);
};

test('声明的 max/min 不被归一化成 sum —— 口径小字不许印「合计」', async () => {
  const body = normalizerBody(await loadShell());
  // 归一化必须认识 max 和 min。不认识它们、又有 `: 'sum'` 兜底，就是「印合计、算最大值」。
  for (const aggregate of ['max', 'min']) {
    assert.match(body, new RegExp(`'${aggregate}'`, 'u'),
      `归一化没有认识 '${aggregate}'，它会落进 sum 兜底 —— 瓦片印「合计」而服务端算的是${aggregate}`);
  }
});

test('未知 aggregate 响亮报错，而不是默默印成「合计」', async () => {
  const body = normalizerBody(await loadShell());
  // 根因断言：这段归一化不许再以一个无条件的 `sum` 字面量收尾。
  // 无条件兜底意味着「凡是我不认识的，就说它是合计」——它对每一个未来新增的
  // aggregate 都成立，所以补分支只治了 max/min 这一次，治不了这个机制。
  assert.doesNotMatch(body, /:\s*'sum'\s*,/u,
    '归一化仍以 `: \'sum\'` 兜底 —— 任何未知 aggregate 都会被静默印成「合计」');
  // 必须有一条明确的失败路径。未知的口径是生成期就该炸掉的声明错误，
  // 不是运行期糊一个词给读者看。
  assert.match(body, /throw new Error/u,
    '未知 aggregate 没有 throw —— 它应该在生成期响亮报错，而不是默默印成「合计」');
});

test('报错信息带上那个认不出来的词，不是一句空话', async () => {
  const body = normalizerBody(await loadShell());
  const thrown = body.slice(body.indexOf('throw new Error'));
  // 报错要能让作者立刻知道是哪个声明坏了：把那个 aggregate 原样带出来。
  assert.match(thrown, /\$\{|aggregate/u,
    'throw 的消息里没有带上那个 aggregate 的值 —— 作者读不出是哪条声明写错了');
});
