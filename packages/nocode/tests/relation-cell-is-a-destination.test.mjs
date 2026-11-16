// 一条关系的名字同时是一个去处。
//
// 两份交付被分别判了 `notifications.actionable-event-link-missing` 和
// `notification.sale-jump-missing`，判词一模一样：通知详情只有打印和关闭，没有可见的事件/销售
// 详情跳转。而那条通知的关系列**就在详情面上**，只是被读成了一行字 —— 一条通知的全部意义是
// 「去看那件事」，把去处印成名字，读者只能自己回列表页翻。
//
// 判据全在契约里（目标实体有没有一个这个角色到得了的记录落点），所以没有新键要声明、也没有
// 一行是为某个产品写的。这一族测试钉住那个判据、它两条「宁可不画」的边界，以及两个详情面都
// 接上了同一个 helper —— 只接一个的时候，从列表点开一条通知看得见跳转、直接打开它的详情页
// 看不见，同一份数据两条路两个答案。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const F = '../template-fragment/structures/';
const { relationJumpBase } = await import(`${F}view-destinations.ts`);
const read = async name => readFile(new URL(`${F}${name}`, import.meta.url), 'utf8');

const detail = (id, path, extra = {}) => ({ id, path, entities: [id.replace('-detail', '')], ...extra });
const kinds = map => id => map[id];
const everything = () => true;

test('目标实体有一个到得了的记录落点时，给出那个前缀', () => {
  const views = [detail('Event-detail', '/events')];
  const base = relationJumpBase(views, {
    entity: 'Event',
    kindOf: kinds({ 'Event-detail': 'Detail' }),
    reaches: everything,
  });
  // 前缀，不含记录段：调用点拼的是 `${base}/${encodeURIComponent(id)}`，和
  // `record-search.tsx` 里那一行同一个写法。
  assert.equal(base, '/events');
});

test('这个角色到不了那个落点就不画', () => {
  // 画一个点进去被拒的链接，等于把一次拒绝伪装成一次导航失误。
  const views = [detail('Event-detail', '/events')];
  assert.equal(relationJumpBase(views, {
    entity: 'Event',
    kindOf: kinds({ 'Event-detail': 'Detail' }),
    reaches: () => false,
  }), null);
});

test('只落到列表页的出口不算 —— 那去不到那一条记录', () => {
  // 一个写着人名却打开整张表的链接是在骗读者：他点的是「这一条」。
  const views = [{ id: 'Event-list', path: '/events', entities: ['Event'] }];
  assert.equal(relationJumpBase(views, {
    entity: 'Event',
    kindOf: kinds({ 'Event-list': 'List' }),
    reaches: everything,
  }), null);
});

test('目标 View 声明了 routeParam 就不画', () => {
  // 关系列存的可能是行 id，也可能是目标的标识串（种子写标识串，表单的 Select 写行 id）。
  // 没有 routeParam 时详情页第三层兜底把整行的字符串值都比一遍，两种都解析得出来；一旦声明了
  // routeParam，只比那一列 —— 存的是标识串就是一个 404，而一个点进去 404 的链接比一行不能点
  // 的名字更糟。
  const views = [detail('Memorial-detail', '/memorial', { routeParam: 'slug' })];
  assert.equal(relationJumpBase(views, {
    entity: 'Memorial',
    kindOf: kinds({ 'Memorial-detail': 'Detail' }),
    reaches: everything,
  }), null);
  // 空串的 routeParam 不算声明 —— 和 `entity-detail-view.tsx` 自己那一行的判据一致。
  const loose = [detail('Memorial-detail', '/memorial', { routeParam: '' })];
  assert.equal(relationJumpBase(loose, {
    entity: 'Memorial',
    kindOf: kinds({ 'Memorial-detail': 'Detail' }),
    reaches: everything,
  }), '/memorial');
});

test('没有落点的实体返回 null，而不是一个拼到根上的地址', () => {
  assert.equal(relationJumpBase([], {
    entity: 'Event',
    kindOf: () => undefined,
    reaches: everything,
  }), null);
});

test('两个详情面都接上了同一个 helper', async () => {
  const surfaces = ['record-detail-dialog.tsx', 'entity-detail-view.tsx'];
  for (const surface of surfaces) {
    const source = await read(surface);
    assert.match(source, /relationJumpBase\(CONTRACT\.views, \{/u,
      `${surface} 没有接上那个判据 —— 两条路两个答案就是原来那个缺陷`);
    assert.match(source, /data-relation-jump=\{field\.relationEntity\}/u,
      `${surface} 要留下一个验收认得出的标记`);
    // 名字还在路上时那一格是空的（`FieldValue` 的 `awaitingName`）。空锚点点不着也读不出，
    // 而它照样占一个 tab 停靠点。
    assert.match(source, /resolveRelation\(field, value\) \?\? ''\)\.trim\(\)/u,
      `${surface} 要在名字解析出来之后才包`);
    // 包在 FieldValue 外面，不是改 FieldValue：后者也画表格的每一格，而一行本身就是可点的，
    // 格子里再套一个锚点是两个嵌套的可点区域。
    assert.ok(!/relationJump/u.test(await read('field-render.tsx')),
      'FieldValue 不该认得这件事 —— 表格的一行不能让格子抢走点击');
  }
});
