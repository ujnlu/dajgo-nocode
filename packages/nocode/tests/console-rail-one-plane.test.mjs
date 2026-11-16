// 一个店面加一个后台的产品,两个外壳画的是同一份导航。
//
// 权限上没错——运营者当然读得了公共页——而分组上是错的:管理侧栏于是把公共入口和管理入口一起
// 列出来,公共页眉反过来也一样。一份交付的纪念门户被验收记在信息架构上(0.50/15%):
// 「核心工作可发现，但公共导航拆成大量实体 CRUD 页面，管理侧栏又混入公共入口，角色范围与任务
// 分组需要用户猜测」。
//
// 判据不是新造的:`render-app.mjs` 早就按「默认角色读不读得到」算出 `consoleViews`,只是拿去
// 决定**哪些路由穿哪个外壳**,没拿去决定壳里列什么;`nav-fit.ts` 的 `audienceGroups` 用同一条
// 线给条目起「公开 / 管理」的标题。这条测试钉的是:那条线现在也用来过滤,而且两个外壳各占一
// 边、合起来正好是完整的一份。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('ViewNav 按「公开受众角色读不读得到」过滤,用的是分组那条线', async () => {
  const source = await readFile(
    await templateFile('client/src/business/ViewNav.tsx'), 'utf8');
  assert.match(source, /plane\?: 'open' \| 'restricted';/u, 'ViewNav 得收得下这个参数');
  // 同一个谓词。第二套判据会和标题漂移开——标题说「管理」而列表里躺着公开页,那比不过滤更糟。
  assert.match(source, /planeAudienceReaches\(entry\.view\) === \(plane === 'open'\)/u,
    '过滤要用 audienceGroups 起标题时用的同一个受众角色判据');
  // 顺序:先按层收窄,再起标题。反过来会给一个只剩一层的列表顶上两个标题里的一个。
  const filterAt = source.indexOf('planeAudienceReaches(entry.view) === (plane');
  const groupAt = source.indexOf('audienceGroups(onPlane');
  assert.ok(filterAt > 0 && groupAt > filterAt, '过滤必须在分组之前');
});

test('缺省不过滤 —— 单壳产品一个字都不变', async () => {
  const source = await readFile(
    await templateFile('client/src/business/ViewNav.tsx'), 'utf8');
  // 没传 `plane` 时那个条件恒真,整份可达名单原样进 `audienceGroups`。语料里绝大多数产品是
  // 单壳的,这条不该动它们。
  assert.match(source, /plane === undefined \|\|/u);
  assert.doesNotMatch(source, /plane = 'restricted'/u, 'plane 不能有默认值');
});

test('两个外壳各占一层,合起来是完整的一份', async () => {
  const render = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  // 只有双壳那一支传 —— 它是 `dualShell` 为真时才走的那一行。
  const dual = /\? `\$\{tocShell\([^)]*\)\}[\s\S]*?tobShell\(\{[^}]*\}\)\}`/u.exec(render)?.[0] ?? '';
  assert.ok(dual, '双壳那一支没读出来');
  assert.match(dual, /tocShell\(\{ plane: 'open', planeRole \}\)/u, '店面只平铺公开面');
  assert.match(dual, /plane: 'restricted'/u, '控制台只列管理面');
  assert.match(dual, /planeRole/u, '两边必须使用同一个公开受众角色');

  // 而单壳的那一支不传。`tobShell()` 和 `tocShell()` 各自还有不带 plane 的调用点。
  assert.match(render, /\$\{tobShell\(\)\}|tobShell\(\)/u, '单壳 ToB 仍然不传');
});

test('侧栏把层和公开受众角色转发下去,而不是自己再判一次', async () => {
  const source = await readFile(
    path.join(ROOT, 'template-fragment/structures/sidebar-nav.tsx'), 'utf8');
  assert.match(source, /export function SidebarNav\(\{ plane, planeRole \}/u);
  assert.match(source, /plane=\{plane\}/u);
  assert.match(source, /planeRole=\{planeRole\}/u);
  // 这个文件从来不重新推导「谁看得到什么」——它自己的头注释就是这么说的。
  assert.doesNotMatch(source, /reachableByDefaultRole|visibleViewIds/u,
    '侧栏不再derive一次可见性');
});

test('两个外壳都把另一层收进单一网关，而不混入平铺导航', async () => {
  const source = await readFile(
    await templateFile('client/src/business/ViewNav.tsx'), 'utf8');
  assert.match(source, /const otherPlane = plane !== undefined/u);
  assert.match(source, /const planeGateway = plane !== undefined && matchingOtherPlane\.length > 0/u);
  assert.match(source, /const rowCollapsed = collapse && !query && overflowing/u,
    '侧栏的跨层网关不能把本层纵向列表误当成折叠行');
  assert.match(source, /navSections\(\[\.\.\.matching\.slice\(shown\.length\), \.\.\.matchingOtherPlane\]\)/u);
  assert.match(source, /data-all-navigation-toggle="true"/u,
    '评测与用户都通过同一个明确控件展开完整可达导航');
});
