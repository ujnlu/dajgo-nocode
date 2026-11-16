// 声明了 `schedule` 的日历面从来没有删除入口。
//
// `ViewRenderer` 在 `view.schedule && kind === 'Calendar'` 上挂的是 `TemporalCalendarView`,
// 而这个面把它那份 `RecordAgenda` 的 `onRemove` 写死成 `null`。同族的另外三个面
// —— `BoardView`、`TimelineView`、`entity-view-adapters` 里的 `CalendarView`
// —— 都在各自的注释里写过「delete 是第三个动词,也是最后一个到的」并接上了它;
// 只有这一个被漏了,而它恰好是真日历。
//
// 实测(ru-RU 周计划,`nocode smoke --url`):
//   before → fail  delete/planner/admin  control-absent
//            「the contract grants admin delete on Event and planner draws it,
//              but no such control is on the page, which is showing 16 record(s)」
//   after  → pass  delete/planner/admin
//            「a delete control was pressed and the record left the page」
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structures = path.join(ROOT, 'template-fragment/structures');
const temporal = await readFile(path.join(structures, 'temporal-calendar-view.tsx'), 'utf8');
const adapters = await readFile(path.join(structures, 'entity-view-adapters.tsx'), 'utf8');
const list = await readFile(path.join(structures, 'entity-list-view.tsx'), 'utf8');

test('the schedule calendar hands its agenda a delete, gated exactly like its own create', () => {
  // 判据钉在「有一个非 null 的 onRemove,而且它的门与这个面的 create 门同形」上,
  // 不钉在整行的字面量上:换个写法仍然要满足这两条。
  assert.doesNotMatch(
    temporal, /onRemove=\{null\}/u,
    'TemporalCalendarView 又把删除写死成 null 了 —— 这一屏就再没有删除入口',
  );
  assert.match(temporal, /onRemove=\{permission\.canDelete&&viewAllows\(view,'delete'\)\?/u);
  // create 用的是同一对门。两处不一致就是「能建不能删」那种半个产品。
  assert.match(temporal, /permission\.canCreate&&viewAllows\(view,'create'\)/u);
});

test('删除的确认与逐行授权仍然只有一份 —— 由 RecordAgenda 承担,不在这个面里重写', () => {
  // `RecordAgenda` 自己做 `recordCan(record,'delete')` 和 `requestConfirm`,
  // 所以这个调用点只传一个 remove;在这里再写一次确认弹窗就是第二份口径。
  const agenda = temporal.slice(temporal.indexOf('<RecordAgenda'));
  assert.doesNotMatch(agenda.slice(0, 1200), /requestConfirm/u);
});

test('四个画 RecordAgenda 的面现在都接了 onRemove —— 漏接一个就是漏一个删除入口', () => {
  const wired = [temporal, adapters, list]
    .join('\n')
    .match(/onRemove=\{/gu) ?? [];
  // temporal ×1、adapters ×2(Calendar 适配器与 Timeline)、list ×1
  assert.equal(wired.length, 4);
});
