// The month a console's home page is *about*, drawn as the month it is.
//
// `month-scope.tsx` gave the page a window and the controls to move it. This is the other
// half of the same request, and the one the PRD stated most literally: the hotel operations
// document lists its home module's own output as `一, 二, 三, 四, 五, 六, 日` — the seven
// weekday headings — so the page it describes is a month of operations, not a dashboard
// with a date filter on it. An acceptance review scored the delivered home page 13/40 and
// put 「没有周一至周日结构」 in the same P0 as the month controls.
//
// It reads **every** scopable entity the View draws, not just its subject. That is the
// whole point of an operating calendar: 宴会订单 on the 12th, 服务任务 on the 12th and
// 预订订单 on the 14th are one day's work and one week's shape, and a grid over one entity
// is a schedule rather than an overview. `useRecordsAcross` is what makes it legal — a
// hook cannot be called once per element of a list whose length changes, which is why every
// other surface here reads `entities[0]` and stops.
//
// The same two refusals the scope makes, for the same reasons:
//
//   * **Only entities that declare a date field appear.** A 菜品 catalogue has no day it
//     belongs on, and placing it by `updatedAt` would put the whole menu on whichever day
//     somebody last edited it.
//   * **Nothing renders when no entity on the page has one.** A month grid with no month
//     in it is a large empty box asserting that nothing happened.
import { useState } from 'react';
import { readableEntityFields, usePermissionsFor, useRecordsAcross } from '@/business';
import type { DomainRecord } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { cn } from '@/lib/utils';
import { formatFieldValue, ScheduleCalendar } from '@/components/structures';
import { displayFieldOf } from './field-render';
import { dateOf, recordsInMonth } from './month-window';
import {
  CALENDAR_GRID_SHELL, CALENDAR_MIN_WIDTH, monthCaption, scopingFieldOf, useMonthScope,
  WEEKDAY_LABELS,
} from './month-scope';
import { pick } from './copy';
import { RecordDetailDialog } from './record-detail-dialog';
import { BODY_MUTED, FOCUS_RING, MICRO_LABEL, SURFACE, SURFACE_PAD, TITLE_CARD } from './design-system';

const COPY = {
  // 议程里那一列日号。只有数字,月份写在带子的标题上。
  day: (day: number) => pick({ in: `Hari ${day}`, zh: `${day} 日`, 'zh-TW': `${day} 日`, pt: `Dia ${day}`, ru: `${day}-е число`, en: `Day ${day}`, pl: `Dzień ${day}`, es: `Día ${day}`, de: `Tag ${day}`, it: `Giorno ${day}`, fr: `Jour ${day}`, ja: `${day} 日`, ar: `يوم ${day}`, ko: `${day}일`, tr: `${day}. gün` }),
  title: pick({ in: 'Kalender operasional',
    zh: '经营日历', 'zh-TW': '經營日歷', pt: 'Calendário operacional', ru: 'Рабочий календарь', en: 'Operating calendar', pl: 'Kalendarz operacyjny', fr: 'Calendrier d’exploitation', de: 'Betriebskalender', it: 'Calendario operativo', es: 'Calendario de operación', ja: '稼働カレンダー', ar: 'تقويم التشغيل',
    ko: '운영 캘린더', tr: 'Operasyon takvimi',
  }),
  // Says which month, and what is on it. The month is also on the bar at the top of the
  // page; repeating it here is deliberate, because the grid is tall enough that its own
  // heading is often the only thing on screen beside it.
  hint: (month: string, kinds: string) => pick({ in: `${month} · ${kinds}`,
    zh: `${month} · ${kinds}`, 'zh-TW': `${month} · ${kinds}`, pt: `${month} · ${kinds}`, ru: `${month} · ${kinds}`, en: `${month} · ${kinds}`, pl: `${month} · ${kinds}`, es: `${month} · ${kinds}`, de: `${month} · ${kinds}`, it: `${month} · ${kinds}`, fr: `${month} · ${kinds}`, ja: `${month} · ${kinds}`, ar: `${month} · ${kinds}`,
    ko: `${month} · ${kinds}`, tr: `${month} · ${kinds}`,
  }),
  label: (month: string) => pick({ in: `Kalender operasional ${month}`,
    zh: `${month}经营日历`, 'zh-TW': `${month}經營日歷`, pt: `Calendário operacional de ${month}`,
    ru: `Рабочий календарь: ${month}`, en: `${month} operating calendar`, pl: `Kalendarz operacyjny: ${month}`, es: `Calendario de operación de ${month}`, de: `Betriebskalender ${month}`, it: `Calendario operativo di ${month}`, fr: `Calendrier d’exploitation de ${month}`, ja: `${month} の稼働カレンダー`, ar: `تقويم تشغيل ${month}`, ko: `${month} 운영 캘린더`,
    tr: `${month} operasyon takvimi`,
  }),
  quiet: pick({ in: 'Tidak ada catatan yang jatuh pada hari mana pun di bulan ini.',
    zh: '这个月还没有记录落在任何一天上。', 'zh-TW': '這個月還沒有記錄落在任何一天上。',
    pt: 'Nenhum registro cai em nenhum dia deste mês.',
    ru: 'Ни одна запись не приходится на дни этого месяца.', en: 'No record falls on any day of this month.', pl: 'Żaden rekord nie przypada na żaden dzień tego miesiąca.', fr: 'Aucun enregistrement ne tombe un jour de ce mois.', de: 'Kein Datensatz fällt auf einen Tag dieses Monats.', it: 'Nessun record cade in un giorno di questo mese.', es: 'Ningún registro cae en ningún día de este mes.', ja: '今月のいずれの日にも該当するレコードはありません。', ar: 'لا يقع أي سجل في أي يوم من هذا الشهر.',
    ko: '이번 달의 어느 날짜에도 기록이 없습니다.',
    tr: 'Bu ayın hiçbir gününe kayıt düşmüyor.',
  }),
  // 收起时那一行:这个月有几条,展开就能看见它们落在哪几天。
  folded: (month: string, count: number) => pick({ in: `${month} · ${count} catatan`,
    zh: `${month} · ${count} 条记录`, 'zh-TW': `${month} · ${count} 條記錄`,
    pt: `${month} · ${count} registros`,
    ru: `${month} · записей: ${count}`, en: `${month} · ${count} records`, pl: `${month} · rekordów: ${count}`, es: `${month} · ${count} registros`, de: `${month} · ${count} Datensätze`, it: `${month} · ${count} record`, fr: `${month} · ${count} enregistrements`, ja: `${month} · ${count} 件`, ar: `${month} · ${count} سجلاً`,
    ko: `${month} · ${count}건`,
    tr: `${month} · ${count} kayıt`,
  }),
};

// See the comment at its use below for the arithmetic and the delivered page it comes from.
const LEGIBLE_ENTRIES_PER_DAY = 6;

// 一整月的网格值不值一屏 —— 判据是这个月**有多少条**要放上去。
//
// 网格是 6 行 × 7 列,桌面上实测约 600px,而它答的问题只有一个:这些事落在哪几天。十二条
// 订单铺在 42 个格子里,读者拿到的是三十个空格和一句它已经知道的话 —— 一份餐饮门店产物的
// 首页正是这个样子,而同样这批记录在页面下半段的实体卡上还要再出现一次。
//
// 30 是「差不多每天一条」:到了那个量,哪几天忙、哪几天空才是网格独有、别处读不出来的信息;
// 在那之下,网格照旧渲染(记录、标记、点开详情都在 DOM 里,一个不少),只是**默认收起**成
// 一行「2026年8月 · 12 条记录」,把那 600px 还给上面的读数与走势。读者点一下就能展开。
//
// 与上面那条上限是两头:`LEGIBLE_ENTRIES_PER_DAY` 管「太密了不画」,这条管「太稀了不摊开」。
const GRID_EARNS_ITS_SCREEN = 30;

const labelOf = (entity: string) =>
  CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;

/**
 * The month grid for one Dashboard, over every entity on it that has a date.
 *
 * Renders nothing when the page has no month (`useMonthScope()` is `null`) or when no
 * entity on it declares a date field — the same condition that decides whether the month
 * bar is drawn, so a page never gets one without the other.
 */
/**
 * 一天里的一条 —— 网格格子里和窄视口议程里画的是同一个东西。
 *
 * 它是按钮,不是一段文字。交到手上的那一版把每条画成 `truncate` 的 `<p>`:格子里印着
 * 「宴会销售机会 · 张…」,点不开,而被省略的那半截在这一页上没有第二个地方能读到 ——
 * 同一条记录在 `CalendarView` 的日历里早就是能点开详情的控件,只有仪表盘上这条带子不是。
 * 所以复用那边同一套写法:`data-record-detail-target` 标记、44px 触摸地板、共享圆角、
 * 共享焦点环;`title` 补上悬停能读到的全文,点开才是把整条记录都给出来。
 *
 * 不带 `data-action="select"`:那个标记是浏览器 QA 的 `UPDATE_ENTRY_SELECTOR` 头一项,
 * 带上它这颗按钮会被当成编辑入口点开一个只读对话框 —— 与适配器里那颗同一条理由。
 */
type DayEntry = {
  readonly id: string;
  readonly date: Date;
  readonly label: string;
  readonly entity: string;
  readonly record: DomainRecord;
};

function DayEntryButton(
  { entry, onOpen, className }: {
    readonly entry: DayEntry;
    readonly onOpen: (entry: DayEntry) => void;
    readonly className?: string;
  },
) {
  return (
    <button
      type="button"
      data-record-detail-target={entry.id}
      title={entry.label}
      onClick={() => onOpen(entry)}
      className={cn(
        'min-h-11 w-full min-w-0 truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-start',
        'text-foreground hover:bg-primary/20', FOCUS_RING, className,
      )}
    >
      {entry.label}
    </button>
  );
}

/**
 * 同一个月,排成一列。窄视口用这一份,不横拖。
 *
 * 只印有事的那几天 —— 一个月三十格里二十七格是空的,在一列里就是二十七行空白;
 * 网格里空格是有意义的(看得出这周闲),一列里不是。
 */
function MonthAgenda(
  { entries, label, onOpen }: {
    readonly entries: readonly DayEntry[];
    readonly label: string;
    readonly onOpen: (entry: DayEntry) => void;
  },
) {
  const byDay = new Map<number, DayEntry[]>();
  for (const entry of [...entries].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const day = entry.date.getDate();
    byDay.set(day, [...(byDay.get(day) ?? []), entry]);
  }
  if (byDay.size === 0) return null;
  return (
    <ol className="space-y-3 @3xl:hidden" aria-label={label} data-month-agenda={byDay.size}>
      {[...byDay.entries()].map(([day, items]) => (
        <li key={day} className="flex gap-3">
          <span className={cn(MICRO_LABEL, 'w-10 shrink-0 tabular-nums')}>{COPY.day(day)}</span>
          <ul className="min-w-0 flex-1 space-y-1">
            {items.map(entry => (
              // 网格藏起来(`@3xl` 以下)时这份议程就是读者看得见的记录,记录标记要落在它身上;
              // 两者按同一个容器断点互斥,所以不会在宽屏上把 id 数成两份。
              <li key={entry.id} data-record-id={entry.id}>
                <DayEntryButton entry={entry} onOpen={onOpen} className="text-sm" />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function MonthGridBand({ entities }: { entities: readonly string[] }) {
  const scope = useMonthScope();
  const permissions = usePermissionsFor(entities);
  // 打开的是哪一条,连它属于哪个实体一起记着:这条带子横跨整条经营链,而
  // `RecordDetailDialog` 问的是「哪个实体的哪条记录」—— 条目的 id 只答了后半个问题。
  // 在两处提前 return 之上,因为 hook 不能有条件地调用。
  const [viewing, setViewing] = useState<DayEntry | null>(null);
  // Computed before the hook and passed to it, not filtered after: `useRecordsAcross`
  // issues one query per name it is handed, and an entity with no date field has nothing
  // to put on a day. Asking for it would be a request per unusable entity per dashboard.
  // 读不到的那些也要在这里筛掉，理由和上面那句一样：这个 hook 按名字逐个发请求，而一个
  // 读不到的实体换回的是 403。这条带子横跨整条经营链，所以它是首页上最容易撞到别人权限
  // 边界的那一块 —— 实测普通用户打开 `/dashboard`，账号表在这里被问了一次，稳定 403。
  const dated = entities.filter(entity => permissions[entity]?.canRead
    && scopingFieldOf(entity, permissions[entity]?.readableFields ?? []));
  const byEntity = useRecordsAcross(dated);
  if (!scope || dated.length === 0) return null;

  const entries: DayEntry[] = dated.flatMap(entity => {
    const field = scopingFieldOf(entity, permissions[entity]?.readableFields ?? []);
    if (!field) return [];
    // A day cell has room for one string per record, and it has to say which record.
    const primary = displayFieldOf(entity,
      readableEntityFields(entity, permissions[entity]?.readableFields ?? []));
    const label = labelOf(entity);
    return recordsInMonth(byEntity[entity] ?? [], field.name, scope.month).flatMap(record => {
      const at = dateOf(record[field.name]);
      if (!at) return [];
      return [{
        // The record's own id. A composite `${entity}:${id}` was considered and rejected:
        // `ScheduleCalendar` stamps this onto `data-record-id`, which every audit reads as
        // a record's identity, and a synthetic one is a claim about a record that is not
        // there. Two entities colliding here would need two equal uuids.
        id: String(record.id),
        date: at,
        // Which chain, then which record. On a mixed grid the entity is the thing that
        // makes a day readable at a glance; the identity is what makes the chip a fact
        // rather than a tally.
        label: `${label} · ${formatFieldValue(record[primary?.name ?? 'id'], { type: primary?.type })}`,
        // 点开时要用的两样东西。原语只往回传 `CalendarRecord`(id/date/label),
        // 所以这一对留在条目上,由下面的 `byId` 在回调里取回来。
        entity,
        record,
      }];
    });
  });

  // Past this many records on one day, the grid stops being a calendar.
  //
  // A day cell shows chips stacked, and a chip is a 44px control now that it opens the
  // record it names, so half a dozen is the ~300px cell a dozen labels used to be and the
  // seven-row month is ~2,100px of page before anything else on it. The budget is that
  // height, not that count: it was twelve while an entry was a 20px line of text, and
  // leaving the number alone while the entry more than doubled would have kept the
  // sentence and dropped what it was promising. Measured on a delivered cost console whose
  // month held 2,225 expense rows — 74 on the busiest day — the calendar alone came to
  // 1,738px on a tablet and the page to 6,312px on a desktop, and the acceptance review made
  // it a P1: 「经营日历成为首页主角」, against a request whose own words were 「其他信息无需
  // 重点展示」. The band is an automatic addition, not a declared surface, so past the budget
  // it takes no room at all: the month bar, the tiles and the trend still answer the month,
  // and a wall of chips answers nothing a reader asked.
  //
  // Per busiest **day**, not per month, because that is what legibility is a property of. A
  // hotel with 300 bookings spread across the month keeps the grid the band was built for;
  // the same 300 all on one day would not be readable there either.
  const perDay = new Map<number, number>();
  for (const entry of entries) {
    const day = entry.date.getDate();
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const busiestDay = Math.max(0, ...perDay.values());
  if (busiestDay > LEGIBLE_ENTRIES_PER_DAY) return null;

  // 两个实体要撞在这里,得先撞出两个相同的 uuid —— 与条目用记录自己的 id 同一条理由。
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const kinds = dated.map(labelOf).join(' · ');
  const caption = monthCaption(scope.month);
  // 摊开还是收起 —— 判据是条数,不是读者点过什么(见 `GRID_EARNS_ITS_SCREEN`)。
  const worthAScreen = entries.length >= GRID_EARNS_ITS_SCREEN;
  return (
    /* `@container` 声明在自己身上,而不是靠仪表盘的那一个。
       `CALENDAR_GRID_SHELL` 是一条容器查询,它读最近的 `@container` 祖先;此前这条带子
       一个都没有,借的是 `dashboard-view.tsx` 的。那意味着把这条带子挪到任何别的页面,
       月格会在所有宽度下消失 —— 而 `hidden` 不报错,静态检查也不会说话。声明在这里之后,
       它问的还是同一个问题,只是问的是「这条带子里放得下 52rem 吗」,比问外面那层更准。 */
    <section
      className={cn('@container', SURFACE, SURFACE_PAD, 'space-y-3')}
      data-month-grid={caption}
    >
      <div>
        <h2 className={TITLE_CARD}>{COPY.title}</h2>
        {/* 收起的那一档不画这一句:`<summary>` 已经在下一行印着同一个月份和这个月的条数,
            两行叠在一起是同一句话说两遍 —— 而收起本来就是为了省这几行。 */}
        {worthAScreen && <p className={BODY_MUTED}>{COPY.hint(caption, kinds)}</p>}
      </div>
      {/* Outside the scroll container, for the reason `CalendarView` states: the grid is
          `min-w-[52rem]` and scrolls sideways on a phone, so a sentence placed inside it
          slides off the screen with the Thursdays. */}
      {entries.length === 0 && <p className={BODY_MUTED}>{COPY.quiet}</p>}
      <details open={worthAScreen || undefined}>
        {/* 收起时读者看到的就是这一行。`<summary>` 自带 `list-item` 的三角,是浏览器给的
            展开控件 —— 不是一个 `<button>`,所以它不需要 `*_ACTION`,但触摸地板和焦点环
            与这个仓库里其它每个可点的东西一样(同 `EntityCard` 里那条「未指定日期」)。 */}
        <summary
          className={cn('min-h-11 cursor-pointer rounded-md py-3 text-sm text-muted-foreground', FOCUS_RING)}
          data-month-grid-summary={caption}
        >
          {`${COPY.folded(caption, entries.length)} · ${kinds}`}
        </summary>
      {/* 七列网格是桌面的形态,不是手机的。
          `CALENDAR_MIN_WIDTH` 是 52rem,而手机可视区 332px —— 实测要横拖 500px 才能看完一周,
          整页高 4553px。验收把这一条判成 P2「移动端导航和日历过重」,并直接给了答案:
          「手机用议程列表替代七列日历」。
          议程读的是同一批 `entries`,所以两种形态不可能说出不同的月份。 */}
      <div className={CALENDAR_GRID_SHELL}>
        <div className={CALENDAR_MIN_WIDTH}>
          <ScheduleCalendar
            month={scope.month}
            records={entries}
            weekdayLabels={WEEKDAY_LABELS}
            label={COPY.label(caption)}
            /* 不传这个 prop 时,原语画的是一段 `truncate` 的文字:读不全,也点不开。 */
            renderRecord={record => {
              const entry = byId.get(record.id);
              return entry
                ? <DayEntryButton entry={entry} onOpen={setViewing} className="text-xs" />
                : null;
            }}
          />
        </div>
      </div>
      <MonthAgenda entries={entries} label={COPY.label(caption)} onOpen={setViewing} />
      </details>
      {/* 有记录时才挂载:这条带子的实体是变的,而对话框按实体读权限、字段和生命周期,
          空实体名会让它对着一个不存在的实体发问。开着的那条记录自带实体名,
          所以这里和其它面板一样,是同一个 `RecordDetailDialog`。 */}
      {viewing && (
        <RecordDetailDialog
          entity={viewing.entity}
          record={viewing.record}
          title={labelOf(viewing.entity)}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
