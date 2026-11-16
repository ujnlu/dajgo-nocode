// 三十条扁平导航是一份功能清单，不是一个工作模型。
//
// 「30 项导航是功能清单，不是工作模型」「桌面端约 13 项入口初始不可见」——养老控制台的验收
// 评审。`navigation-shape.mjs` 点名了大导航欠读者的三样东西：搜索框、覆盖计数、分组的目的地；
// 渲染器不问就给了前两样，第三样只有 payload 能给，而 `group` 这个键此前在 `payload-help` 的
// navigation 一行里根本没写——编译器收、渲染器画、唯一会读的那份文档不提。
import assert from 'node:assert/strict';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const entities = [{ name: 'E', label: '记录', fields: [] }];
const views = count => Array.from({ length: count }, (_, index) =>
  ({ id: `v${index}`, entity: 'E', type: 'EntityList' }));
const fired = async payload => (await derivePrecheck('/nonexistent-root', JSON.stringify(payload)))
  .find(entry => entry.code === 'NOCODE_NAVIGATION_UNGROUPED') ?? null;

test('十二条以上、一条分组都没有，会被点名', async () => {
  const declared = views(30);
  const finding = await fired({
    entities,
    views: declared,
    navigation: declared.map(view => ({ label: view.id, view: view.id })),
  });
  assert.ok(finding, '30 条扁平导航必须报');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.counts.destinations, 30);
  assert.match(finding.fix, /"group"/u, '修法要说出这个键的名字');
});

test('部分分组也算答过了', async () => {
  // 没分组的条目按声明顺序留在原地，所以答一半是有效答案——不该继续催。
  const declared = views(30);
  const finding = await fired({
    entities,
    views: declared,
    navigation: declared.map((view, index) =>
      ({ label: view.id, view: view.id, ...(index < 5 ? { group: '总览与告警' } : {}) })),
  });
  assert.equal(finding, null);
});

test('省略 navigation 时按视图数算，不按声明数', async () => {
  // `navigation` 省略或写短，每个 View 最后都会拿到一个条目：读者面对的是 30，payload 上写的
  // 可能是 14。那次运行声明了 14 条，交付的导航是 30 条。
  const finding = await fired({ entities, views: views(30) });
  assert.ok(finding, '一条 navigation 都没声明也要报');
  assert.equal(finding.counts.declaredEntries, 0);
  assert.equal(finding.counts.views, 30);
});

test('十二条以内不出声', async () => {
  const declared = views(12);
  assert.equal(await fired({
    entities,
    views: declared,
    navigation: declared.map(view => ({ label: view.id, view: view.id })),
  }), null);
});
