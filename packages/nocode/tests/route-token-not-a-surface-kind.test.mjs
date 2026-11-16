// 一条 URL 路径不是一种页面形态。
//
// 这批评测请求每一份都带一张「评测交付协议」表，里面写着 `登录入口：/login` 和一行
// `| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |`，预期落点那一格是 `/dashboard`。
// 那是一个**地址**：评审打开它就行，至于地址上摆的是列表还是汇总卡片，协议一个字没说，
// 而且表头自己写着「非业务需求」。
//
// `surfaceKindsNamed` 却按 `\bdashboard\b` 在整段文本上匹配，于是把这行地址读成了
// 「这个产品必须有一张 Dashboard 形态的页面」。而 `verify` 的 surface-kind 是**阻断**级门，
// 它给的唯一出路是 `extend` 一张 Dashboard 视图 —— 一个 §7 明说首页就是产品列表的产品，
// 为了过门去加一张没人要的汇总页。
//
// 语料标定（temp/justice 的 101 份请求，只看题面那一段）：Dashboard 词表命中 94 份，
// 其中 **59** 份在去掉 URL 路径之后不再命中 —— 那 59 份里 dashboard 只作为地址出现过。
// 剩下 35 份仍然命中（它们真的写了仪表盘 / 概览页 / dashboard 这个词），7 份从头没提。
import assert from 'node:assert/strict';
import test from 'node:test';
import { surfaceKindsNamed, withoutRoutePaths } from '../scripts/surface-kind.mjs';

test('评测协议表里的路由格不点名任何页面形态', () => {
  assert.deepEqual(
    surfaceKindsNamed('| 评测用户 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` | 预置 mock 数据 |'),
    [],
    '预期落点是地址，不是要一张 Dashboard',
  );
  assert.deepEqual(surfaceKindsNamed('登录入口：`/login`'), []);
  assert.deepEqual(surfaceKindsNamed('访问 https://demo.example.test/dashboard 即可'), []);
});

test('真写了这个词的仍然点名 —— 这条修补不许让门失声', () => {
  assert.deepEqual(surfaceKindsNamed('首页需要一个仪表盘概览'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('The dashboard shows totals'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('任务看板需要状态流转'), ['Board']);
  // 地址和词同时出现时，词说了算。
  assert.deepEqual(surfaceKindsNamed('打开 `/dashboard` 看仪表盘'), ['Dashboard']);
});

test('中文里的斜杠不是路径 —— 「开启/关闭」不能被吃掉', () => {
  assert.equal(withoutRoutePaths('销售状态（开启/关闭）'), '销售状态（开启/关闭）');
  // 而 ASCII 路径要被吃干净，包括反引号包着的那种：`\b` 在反引号和 `/` 之间不存在，
  // 用它写这条正则会一次都不命中。
  assert.equal(withoutRoutePaths('落点 `/dashboard` 处').includes('dashboard'), false);
  assert.equal(withoutRoutePaths('/products/:id 详情').includes('products'), false);
});
