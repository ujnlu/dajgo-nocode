// 第二个「计算」投影源，以及两个计算源之间正确的合并方式。
// 注意（2026-09-01）：`unfillableColumnProjection` 已不再接线 —— `open-shell.mjs` 不再合并它。
// 产品决定「列上去，内容为空就为空」把播种前的这条预测和播种后的两条同类规则一起停掉了，
// 完整理由写在 `open-shell.mjs` 的调用点。下面测的是这个函数本身仍然算得对，不是它仍在生效。
//
// `surfaceProjectionFor` 原本是 `{...provider计算, ...authored}`：计算一份、人写的压在上面。
// 缺的那半是——同一个「这列一行都渲染不出东西」的事实还有第二个成因：种子生成器对这个
// 字段的标签没有值。那半由 `fixtures` 算出，但它跑在 `scaffold` 之后，而 `openShell()`
// （唯一把投影烘进契约列的地方）在 `scaffold` 期间。所以那半从来没生效过。
//
// 两个计算源之间**不能**再用展开合并：一个视图若被两个成因同时收窄，后展开的那个会整个
// 盖掉前一个，于是 provider 脱敏掉的列会因为「生成器对它没意见」而回来。计算源之间取
// 「两边都保留的列」，authored 仍整体压在最上面——那一个才是产品决策。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { assetPaths } from '../scripts/lib/assets.mjs';

const load = async () => {
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'surface-projection.mjs'));
};

const app = {
  entities: [{
    name: 'Shift',
    primaryField: 'shiftName',
    fields: [
      { name: 'shiftName', label: '班次', type: 'text' },
      { name: 'lunch', label: '午市', type: 'text' },
      { name: 'dinner', label: '晚市', type: 'text' },
      { name: 'note', label: '备注', type: 'text' },
    ],
  }],
  views: [{ id: 'shifts', entity: 'Shift', columns: ['shiftName', 'lunch', 'dinner', 'note'] }],
};

test('填不动的列被拿掉，标识列永远留下', async () => {
  const { unfillableColumnProjection } = await load();
  const out = unfillableColumnProjection(app, [
    { entity: 'Shift', field: 'lunch' },
    { entity: 'Shift', field: 'dinner' },
    // 标识也在清单里——nocode 那一端不做这个判断，因为「哪一列是这一行的名字」是表面的
    // 属性。一个每行都没有名字的页面，比一个有破折号的页面更糟。
    { entity: 'Shift', field: 'shiftName' },
  ]);
  assert.deepEqual(out.surfaces.shifts.columns, ['shiftName', 'note']);
  assert.match(out.surfaces.shifts.reason, /no seeded record can carry lunch, dinner/u);
});

test('会把整个表面清空的收窄不做', async () => {
  const { unfillableColumnProjection } = await load();
  const bare = { ...app, views: [{ id: 'shifts', entity: 'Shift', columns: ['lunch'] }] };
  // 只剩一列且那列填不动：没有列的表格比一桌破折号更糟，和另一侧的地板一致。
  assert.equal(unfillableColumnProjection(bare, [{ entity: 'Shift', field: 'lunch' }]), null);
});

test('清单为空或缺失时不产生投影', async () => {
  const { unfillableColumnProjection } = await load();
  assert.equal(unfillableColumnProjection(app, []), null);
  assert.equal(unfillableColumnProjection(app, undefined), null);
});

test('两个计算源取交集，不是后者覆盖前者', async () => {
  const { mergeComputedProjections } = await load();
  const provider = { schemaVersion: 1, surfaces: { v: { columns: ['a', 'b', 'c'], reason: 'provider。' } } };
  const unfill = { schemaVersion: 1, surfaces: { v: { columns: ['a', 'c', 'd'], reason: '生成器。' } } };
  const merged = mergeComputedProjections(provider, unfill);
  // 展开合并会得到 ['a','c','d']——`b` 被 provider 脱敏掉了却又回来了，而 `d` 是生成器
  // 没意见的那一列。取交集才是「两个成因各自拿掉的并集」。
  assert.deepEqual(merged.surfaces.v.columns, ['a', 'c']);
  assert.match(merged.surfaces.v.reason, /provider。 生成器。/u);
});

test('只有一边点名的视图原样通过', async () => {
  const { mergeComputedProjections } = await load();
  const merged = mergeComputedProjections(
    { surfaces: { onlyA: { columns: ['x'], reason: 'a' } } },
    { surfaces: { onlyB: { columns: ['y'], reason: 'b' } } },
  );
  assert.deepEqual(Object.keys(merged.surfaces).sort(), ['onlyA', 'onlyB']);
});

test('交集为空时退回更窄的那一个，而不是清空表面', async () => {
  const { mergeComputedProjections } = await load();
  const merged = mergeComputedProjections(
    { surfaces: { v: { columns: ['a'], reason: 'a。' } } },
    { surfaces: { v: { columns: ['b', 'c'], reason: 'b。' } } },
  );
  assert.deepEqual(merged.surfaces.v.columns, ['a']);
});
