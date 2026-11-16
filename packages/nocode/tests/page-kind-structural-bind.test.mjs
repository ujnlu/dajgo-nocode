// 页面声明了自己的形状，域的结构回答了它是关于谁的——这条判据的标定，量在 417 个出厂包
// 自己写下的视图上。
//
// 起因是实测：`frappe-light-c-only-02` 的请求第 51 行明写「日历页面（/calendar/）」，草稿把它
// 放进 `pagesWithoutEntity` 一个视图都不发，于是交付出来的产品**没有 `/calendar` 这条路由**；
// 同一份请求的「账单页面（/bills/）」绑到了域里唯一带 `date` 列的实体，发出来是一张普通
// `EntityList`。一个请求点名的日历页面在产物里既没有页面也没有表面。
//
// 成因不是没读懂标题，而是读懂了之后把答案扔了：`prdProsePages` 早就用
// `surface-kind.mjs` 自己那张词表读出了 `kind: 'Calendar'`，而 `pageSurfaces` 在
// `entityForPage` 返回 null 的那一行就 continue 了，`page.kind` 一次都没被问过。
//
// 所以这里加的不是第 8 条正则。输入是**已经读出来的 kind** 加上域里字段的**类型**：
// 一个 `CalendarView` 要求它的主体有 `date` 列，一个 `KanbanBoard` 要求它的主体有带
// `transitions` 的 `status` 列。恰好一个实体满足就绑，多于一个就报 finding 不绑。
//
// 下面三条把这个标定钉住：精确率、否证（每一条只读结构的 tie-breaker 都是抛硬币）、
// 以及打乱名字后逐位不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { entityForDeclaredKind, pageSurfaces } from '../scripts/prd-draft.mjs';
import { readPack, sharedFile } from './paths.mjs';

const DATE = new Set(['date', 'daterange']);
const isDated = entity => (entity.fields ?? [])
  .some(field => DATE.has(String(field?.type ?? '').toLowerCase()));
const hasMachine = entity => (entity.fields ?? [])
  .some(field => String(field?.type ?? '').toLowerCase() === 'status'
    && (field.transitions ?? []).length > 0);

/** 出厂包自己写下的实体与视图。`app-definition.json` 的实体在 `d.app.entities`。 */
async function authoredPacks() {
  const root = await sharedFile('IndustryPacks');
  const definitions = [];
  for (const tier of ['tob', 'toc']) {
    const dir = path.join(root, tier);
    for (const name of await readdir(dir)) {
      const definition = await readPack(path.join(dir, name, 'app-definition.json'))
        .catch(() => null);
      if (!definition?.app) continue;
      definitions.push({
        pack: name,
        entities: definition.app.entities ?? [],
        views: definition.app.views ?? [],
      });
    }
  }
  // 读不出语料必须报红，不能变成一次空扫描——`paths.mjs` 里同一条规矩。
  assert.ok(definitions.length >= 300, `只读到 ${definitions.length} 个出厂包`);
  return definitions;
}

test('恰好一个候选时，这条判据和出厂包自己写的视图完全一致', async () => {
  const packs = await authoredPacks();
  const tally = {
    calendarFired: 0, calendarAgreed: 0, boardFired: 0, boardAgreed: 0,
  };
  for (const { entities, views } of packs) {
    const named = new Set(entities.map(entity => entity.name));
    for (const [rawType, predicate, fired, agreed] of [
      ['CalendarView', isDated, 'calendarFired', 'calendarAgreed'],
      ['KanbanBoard', hasMachine, 'boardFired', 'boardAgreed'],
    ]) {
      const authored = views.filter(view => String(view.type ?? '') === rawType
        && view.entity && named.has(view.entity));
      if (authored.length === 0) continue;
      const answer = entityForDeclaredKind(rawType, entities);
      if (!answer?.entity) continue;
      tally[fired] += 1;
      if (authored.every(view => view.entity === answer.entity.name)) tally[agreed] += 1;
    }
  }
  // 量出来的数。日历这一侧只在 1 个包上开口，看板在 50 个包上开口，两边都是 100%。
  // 覆盖率低不是缺陷——这条判据的价值在于开口时不会错，而不在于开口得多。
  assert.equal(tally.calendarFired, 1);
  assert.equal(tally.calendarAgreed, 1);
  assert.equal(tally.boardFired, 50);
  assert.equal(tally.boardAgreed, 50);
});

test('多于一个候选时，每一条只读结构的 tie-breaker 都是抛硬币——所以一条都不用', async () => {
  // 这条是**否证**。上面那条证明「恰好一个就绑」是对的，这条证明「不止一个就别猜」也是对的，
  // 而且是量过之后才拒绝的，不是先拒绝再找理由。答案键同样是出厂包自己写的 `view.entity`。
  const packs = await authoredPacks();
  const amountOf = entity => (entity.fields ?? [])
    .some(field => ['currency', 'decimal', 'number'].includes(String(field?.type ?? '').toLowerCase()));
  const dateCount = entity => (entity.fields ?? [])
    .filter(field => DATE.has(String(field?.type ?? '').toLowerCase())).length;
  const scored = {
    'carries an amount column': { unique: 0, correct: 0 },
    'has no state machine': { unique: 0, correct: 0 },
    'has the most date columns': { unique: 0, correct: 0 },
    'first in declaration order': { unique: 0, correct: 0 },
  };
  let ambiguous = 0;
  for (const { entities, views } of packs) {
    const named = new Set(entities.map(entity => entity.name));
    const dated = entities.filter(isDated);
    if (dated.length < 2) continue;
    for (const view of views) {
      if (String(view.type ?? '') !== 'CalendarView') continue;
      if (!view.entity || !named.has(view.entity)) continue;
      if (!dated.some(entity => entity.name === view.entity)) continue;
      ambiguous += 1;
      const pickOne = candidates => (candidates.length === 1 ? candidates[0] : null);
      const top = Math.max(...dated.map(dateCount));
      for (const [key, candidate] of [
        ['carries an amount column', pickOne(dated.filter(amountOf))],
        ['has no state machine', pickOne(dated.filter(entity => !hasMachine(entity)))],
        ['has the most date columns', pickOne(dated.filter(entity => dateCount(entity) === top))],
        ['first in declaration order', dated[0]],
      ]) {
        if (!candidate) continue;
        scored[key].unique += 1;
        if (candidate.name === view.entity) scored[key].correct += 1;
      }
    }
  }
  assert.equal(ambiguous, 86);
  // 没有一条到得了 50%，更不用说 95%。数字本身是标定，变了要重新量，不要照着调。
  for (const [signal, { unique, correct }] of Object.entries(scored)) {
    const accuracy = (100 * correct) / unique;
    assert.ok(
      accuracy < 50,
      `${signal}: ${correct}/${unique} = ${accuracy.toFixed(1)}% —— 这条 tie-breaker 现在`
      + '量出来过半了。先重新量一遍全部六条，再决定要不要接线，不要只因为这一条动了就接。',
    );
  }
});

test('把域里每个名字都打乱，findings 逐位不变', () => {
  // 只用源码断言「没有读名字」是可以被绕过的，行为断言不行。同一份请求、同一套结构、
  // 名字全部换成 `q7x`/`f0b`，两次的答案必须是同一个下标。
  const request = '## 7. 页面与信息架构\n'
    + '- 日历页面（/calendar/）：显示月度日历和日详情。\n'
    + '- 看板页面（/board/）：拖拽卡片。\n';
  const shaped = (names, labels) => [
    {
      name: names[0],
      label: labels[0],
      fields: [
        { name: 'a', label: labels[3], type: 'text' },
        { name: 'b', label: labels[4], type: 'date' },
      ],
    },
    {
      name: names[1],
      label: labels[1],
      fields: [
        { name: 'c', label: labels[5], type: 'text' },
        {
          name: 'd',
          label: labels[6],
          type: 'status',
          options: [{ value: 's1' }, { value: 's2' }],
          transitions: [{ from: 's1', to: 's2' }],
        },
      ],
    },
    { name: names[2], label: labels[2], fields: [{ name: 'e', label: labels[7], type: 'text' }] },
  ];
  const meaningful = pageSurfaces(request, shaped(
    ['Appointment', 'Order', 'Category'],
    ['预约', '订单', '分类', '备注', '预约日期', '标题', '订单状态', '名称'],
  ));
  const scrambled = pageSurfaces(request, shaped(
    ['q7x', 'f0b', 'z2k'],
    ['q7x', 'f0b', 'z2k', 'm9v', 'p1c', 'j4h', 'r8s', 'k3t'],
  ));
  const shape = ({ views, report }, names) => ({
    bound: views
      .filter(view => view.route)
      .map(view => `${view.route} ${view.type ?? 'EntityList'} #${names.indexOf(view.entity)}`),
    unbound: report.unbound.length,
    ambiguous: report.ambiguous.length,
  });
  assert.deepEqual(
    shape(scrambled, ['q7x', 'f0b', 'z2k']),
    shape(meaningful, ['Appointment', 'Order', 'Category']),
  );
  // 而且答案是对的，不是两边一样地错：日历落在带 date 的那个，看板落在带 transitions 的那个。
  assert.deepEqual(shape(scrambled, ['q7x', 'f0b', 'z2k']).bound, [
    '/calendar CalendarView #0', '/board KanbanBoard #1',
  ]);
});
