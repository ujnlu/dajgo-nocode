// 首页汇总带上，三件不同的事此前长得一模一样：这个实体真的没有记录、当前角色无权读它、
// 请求失败了。三条路都经过 `data ?? []`，都变成长度为 0 的数组，都被印成同一个 `0`。
//
// 服务端分不开这两件事，也不该由它分：`repository.list` 是逐行过 `allowed(...,'read')`
// 的，被拒的角色拿到的是 200 加一个空数组——和「真的没有」在响应上完全一致。能回答的只有
// `usePermissions(entity).canRead`。
//
// 出处是一份酒店运营台的验收评审：「无权限数据在汇总层被显示为 0」「详细卡片则直接消失」
// 「这会让管理者误以为『没有预约、没有客户』，而真实情况是『无权查看』」。同一份评审还记了
// 失败态那一半：「多个首页查询只处理 data/isPending，没有处理 error。请求失败后会继续渲染
// 为 0、空卡或直接隐藏」——即 renderer-backlog 第 5b 条点名留下的那一半。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const summary = () => readFile(
  path.join(ROOT, 'template-fragment/structures/dashboard-summary.tsx'), 'utf8',
);

// 组件体：从函数签名切到下一个顶层 `\n}` 为止。断言必须落在某一个面板里，否则四个面板中
// 有一个补上了、其余三个没补，整份文件里照样能匹配到每一个词。
function bodyOf(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `找不到 ${signature}`);
  const end = source.indexOf('\n}\n', start);
  assert.notEqual(end, -1, `${signature} 没有闭合`);
  return source.slice(start, end);
}

const PANELS = [
  ['StatTile', 'function StatTile({ entity }'],
  ['MetricTile', 'function MetricTile({ metric }'],
  ['TrendCard', 'export function TrendCard({ entity }'],
  ['RecentUpdates', 'export function RecentUpdates({ entity, viewId }'],
];

test('四个面板都改从 usePanelRecords 取数，没有一个还在裸读 data', async () => {
  const source = await summary();
  for (const [name, signature] of PANELS) {
    const body = bodyOf(source, signature);
    assert.match(body, /usePanelRecords\(/u, `${name} 没有走 usePanelRecords`);
    // 裸的 `useRecords(...)` 会把 canRead 和 isError 一起丢掉，正是这次要修的形状。
    assert.doesNotMatch(body, /=\s*useRecords\(/u, `${name} 还在直接调 useRecords`);
    assert.doesNotMatch(body, /data \?\? \[\]/u, `${name} 还在用 data ?? [] 抹平三种情况`);
  }
});

test('拒绝态只在 actor 查询落地之后成立，不在加载窗口里成立', async () => {
  const source = await summary();
  // 钉的是这个 hook，不是它的参数表。同伴给它加了第二个参数（`queryId?: string`，为了让
  // MetricTile 读声明的 query），断言里那个右括号就把整份构建挡住了——产品没坏，是断言
  // 冻住了签名文本而不是机制。本仓已经为这个形状记过五次账。
  const hook = bodyOf(source, 'function usePanelRecords(entity: string');
  // `usePermissions` 是默认拒绝的（它自己的注释讲了为什么）。少了 `!loading` 这一项，
  // 每次加载都会先闪一帧「无权查看」，而那个角色其实马上就会被授权——这类项少一个就
  // 恒真/恒假的守卫，是本仓「折叠式检查会丢掉符号和元数」记过的形状，所以钉死整条表达式。
  assert.match(hook, /denied: !loading && !permissions\.canRead,/u,
    'denied 必须同时要求 actor 已落地且 canRead 为假');
  // 被拒的读不发请求（`useRecords('')`），而 TanStack 的禁用查询 `isPending` 恒为真——
  // 于是普通员工首页 4/7 张卡永远是骨架条，`judge --url` 把整页记成 still-loading。
  // 加载中只在「actor 在飞行」或「允许读且查询在飞行」时成立；`loading ||` 那一项照旧钉死。
  assert.match(hook, /isPending: loading \|\| \(permissions\.canRead && query\.isPending\),/u,
    'actor 在飞行中时整个面板算加载中；被拒的读不能永远 pending');
  // 失败和重试都要从同一个查询上取，重试若接到别的查询上就是个死按钮。
  assert.match(hook, /failed: query\.isError,/u);
  assert.match(hook, /retry: query\.refetch,/u);
});

test('两个印数字的瓦片，在无权和失败时印的都不是数字', async () => {
  const source = await summary();
  for (const [name, signature] of [PANELS[0], PANELS[1]]) {
    const body = bodyOf(source, signature);
    // 三分支的顺序就是语义：加载 → 无权 → 失败 → 数字。
    const pending = body.indexOf('isPending ? (');
    const denied = body.indexOf('denied ? (');
    const failed = body.indexOf('failed ? (');
    const figure = body.indexOf('FIGURE_LEAD');
    for (const [label, at] of [['isPending', pending], ['denied', denied], ['failed', failed]]) {
      assert.ok(at > -1, `${name} 缺 ${label} 分支`);
    }
    assert.ok(pending < denied && denied < failed && failed < figure,
      `${name} 的分支顺序不对：数字必须是最后一个出口`);
    // 拒绝态要带上和 ReadGate 同一个标记，浏览器 QA 才认得出这是权限而不是空数据。
    assert.match(body, /data-read-denied=\{/u, `${name} 的拒绝态没有可被门看见的标记`);
    assert.match(body, /<LoadFailure compact onRetry=\{retry\} \/>/u,
      `${name} 的失败态没有接上重试`);
  }
});

test('两张会自行消失的卡，失败分支排在「空就返回 null」之前', async () => {
  const source = await summary();
  for (const [name, signature] of [PANELS[2], PANELS[3]]) {
    const body = bodyOf(source, signature);
    const failed = body.indexOf('if (failed) {');
    const vanish = body.search(/if \(!isPending && (?:!buckets|recent\.length === 0)\) return null;/u);
    assert.ok(failed > -1, `${name} 没有失败分支`);
    assert.ok(vanish > -1, `${name} 的空态返回没找到`);
    // 这一条就是这次的真正机制：请求失败 → records 为空 → buckets 为 null / recent 为空
    // → 走到下面那句 return null，卡片凭空消失，页面读起来像「本来就没有这张卡」。把失败
    // 分支排在后面，等于什么都没修，而且四个断言照样全绿。
    assert.ok(failed < vanish,
      `${name} 的失败分支排在空态返回之后，等于没修——失败仍会让整张卡消失`);
    assert.match(body, /if \(denied\) return null;/u, `${name} 没有显式的拒绝分支`);
    assert.match(body, /<LoadFailure compact onRetry=\{retry\} \/>/u,
      `${name} 的失败态没有接上重试`);
  }
});

test('汇总瓦片说出自己的口径和新鲜度，两者都从记录里读，不是编的', async () => {
  const source = await summary();
  const body = bodyOf(source, 'function StatTile({ entity }');
  // 实体标签对「计数」和「求和」同样成立，所以此前屏幕上没有任何东西说清这个数字是怎么
  // 算出来的。`measureAggregate` 一直在按实体做这个判断，只是从来没说出口。
  assert.match(body, /const aggregate = measure \? measureAggregate\(measure, fields, records\) : null;/u);
  // 口径词按 `aggregate` 取键。二选一的三元在第三种口径（评分的均值）出现之后只能把它读成
  // 其中一个，而且是静悄悄地读错——「星级评分 · 合计 5」正是这样印出来的。
  assert.match(body, /COPY\[aggregate \?\? 'sum'\]/u,
    '口径词必须由 measureAggregate 的结果取键，不能写死也不能二选一');
  for (const key of ['sum', 'range', 'average']) {
    assert.match(source, new RegExp(`\\n  ${key}: pick\\(`, 'u'), `COPY 缺 ${key}，取键会取出 undefined`);
  }
  // 新鲜度取自记录自带的 updatedAt——和 RecentUpdates 排序用的是同一个字段。没有记录时
  // 不出这一行，而不是印一个「更新于 1970」。
  assert.match(body, /Math\.max\(latest, Number\(record\.updatedAt \?\? 0\)\)/u);
  assert.match(body, /\{lastTouched > 0 && \(/u, '没有记录时不应该有新鲜度这一行');
});

test('新增文案四种语系齐全，且沿用 pick 而不是二选一三元', async () => {
  const source = await summary();
  const copy = source.slice(source.indexOf('const COPY = {'), source.indexOf('\n};'));
  for (const key of ['denied:', 'sum:', 'range:', 'freshness:']) {
    assert.ok(copy.includes(key), `COPY 缺 ${key}`);
  }
  const denied = copy.slice(copy.indexOf('denied: pick({'), copy.indexOf('sum: pick('));
  for (const lang of ['zh:', 'pt:', 'en:', 'ko:', 'tr:']) {
    assert.ok(denied.includes(lang), `拒绝文案缺 ${lang}`);
  }
});

test('首页的实体卡失败时画失败态，而不是「这个实体没有记录」', async () => {
  // 汇总带和实体卡是同一个首页的上下两半，评审两条 P1 各命中一半。卡片这一半此前也是
  // `data ?? []`：请求失败 → 空数组 → 走到 `records.length === 0` 那一支 → 画 EmptyState，
  // 于是产品替业务说了一句「这里没有记录」，而实际发生的是网络。
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8',
  );
  const start = source.indexOf('function EntityCard(');
  assert.notEqual(start, -1);
  const body = source.slice(start, source.indexOf('\n}\n', start));
  assert.match(body, /isError: failed, refetch: retry/u, '没有从查询上取失败与重试');
  assert.doesNotMatch(body, /const records = data \?\? \[\];/u, '还在裸用 data ?? []');
  const failed = body.indexOf('failed ? (');
  const empty = body.indexOf('records.length === 0 ? (');
  assert.ok(failed > -1, '缺失败分支');
  assert.ok(empty > -1, '空态分支不见了');
  // 顺序即语义，和 TrendCard / RecentUpdates 同一条：排在空态之后等于没修。
  assert.ok(failed < empty, '失败分支必须排在空态之前，否则失败仍会读成「没有记录」');
  assert.match(body, /<LoadFailure compact onRetry=\{retry\} \/>/u);
});
