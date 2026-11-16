// The month a console's home page is about, and the controls that change it.
//
// Every panel in this renderer summed *every* record it could read. A hotel operations
// PRD asked its home page for 返回本月, 1–12 月切换, a 周一至周日 grid and 「所有 KPI、
// 异常和订单数据共享同一月份范围」; the delivered page had no time model at all, and an
// acceptance review scored the home page 13/40 with that as its P0. The figures were not
// wrong — 「本月营收」 was never claimed — they were unqualified, which is worse on a page
// somebody runs a business off: a total with no window cannot be compared to last month,
// to a target, or to itself yesterday.
//
// Two rules decide everything here, and both are refusals:
//
//   1. **Only an entity that declares a date field is scoped.** The same hard gate
//      `bucketsFor` already applies to the trend, for the same reason: falling back to a
//      row's own `createdAt`/`updatedAt` invents a business date out of a write
//      timestamp. A 菜品 catalogue has no month — scoping it by when somebody last edited
//      the menu would empty it in every month nobody did — so it renders unscoped and the
//      tile *says* 全部 beside its label. A page where some panels are a month and others
//      are all-time is honest; one where they silently differ is not.
//   2. **The page opens on a month that has something in it.** This month if the View's
//      own subject has a record in it — that is the question a console is opened to
//      answer — otherwise the busiest month, ties going to the earliest so the choice does
//      not depend on iteration order. `CalendarView` reached this rule first and its
//      `useMemo` is now this file's `openingMonth`, so a schedule and a dashboard cannot
//      drift apart on it.
//
// 返回本月 is **absent** on the current month, not disabled. Rendering it disabled was the
// first cut and it took three pages out of the browser audit entirely: `CONTROL_BASE`
// carries `disabled:pointer-events-none`, Playwright's `locator.click()` waits for
// actionability, and a control that can never receive a pointer event times out at 5s —
// `delivery-schedule / visit-schedule / sales-dashboard could not be audited`. A dead
// control is worse than an absent one for a reader too; the arrows never disappear, so
// the way back to this month is always one click away whichever month you are on.
import {
  createContext, useContext, useState, type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { entityFields, readableEntityFields, usePermissionsFor, useRecords } from '@/business';
import type { DomainRecord } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { cn } from '@/lib/utils';
import { isDateField, type DeclaredField } from './field-render';
import {
  dateOf, emptyMonthDetail, isCurrentMonth, isPeriodColumn, openingMonth, recordDateField,
  recordsInMonth, recordsWithoutDate,
  shiftMonth,
  startOfMonth,
} from './month-window';
import { pick } from './copy';
import { ICON_ACTION, MICRO_LABEL, SECONDARY_ACTION } from './design-system';

const COPY = {
  previous: pick({ in: 'Bulan sebelumnya',
    zh: '上一月', 'zh-TW': '上一月', pt: 'Mês anterior', ru: 'Предыдущий месяц', en: 'Previous month', pl: 'Poprzedni miesiąc', fr: 'Mois précédent', de: 'Voriger Monat', it: 'Mese precedente', es: 'Mes anterior', ja: '前の月', ar: 'الشهر السابق', ko: '이전 달', tr: 'Önceki ay',
  }),
  next: pick({ in: 'Bulan berikutnya',
    zh: '下一月', 'zh-TW': '下一月', pt: 'Próximo mês', ru: 'Следующий месяц', en: 'Next month', pl: 'Następny miesiąc', fr: 'Mois suivant', de: 'Nächster Monat', it: 'Mese successivo', es: 'Mes siguiente', ja: '次の月', ar: 'الشهر التالي', ko: '다음 달', tr: 'Sonraki ay',
  }),
  thisMonth: pick({ in: 'Kembali ke bulan ini',
    zh: '返回本月', 'zh-TW': '返回本月', pt: 'Voltar a este mês', ru: 'К текущему месяцу', en: 'Back to this month', pl: 'Wróć do tego miesiąca', fr: 'Revenir à ce mois', de: 'Zurück zu diesem Monat', it: 'Torna a questo mese', es: 'Volver a este mes', ja: '今月に戻る', ar: 'العودة إلى هذا الشهر', ko: '이번 달로',
    tr: 'Bu aya dön',
  }),
  emptyThisMonth: (total: number) => pick({ in: `Tidak ada bulan ini; ${total} seluruhnya`,
    zh: `本月没有,全部共 ${total} 条`, 'zh-TW': `本月沒有,全部共 ${total} 條`, pt: `Nada neste mês; ${total} no total`,
    ru: `В этом месяце нет; всего ${total}`, en: `None this month; ${total} in total`, pl: `Brak w tym miesiącu; łącznie ${total}`, es: `Ninguno este mes; ${total} en total`, de: `Keine in diesem Monat; ${total} insgesamt`, it: `Nessuno questo mese; ${total} in totale`, fr: `Aucun ce mois-ci ; ${total} au total`, ja: `今月は0件；合計 ${total} 件`, ar: `لا شيء هذا الشهر؛ ${total} إجمالاً`, ko: `이번 달 없음, 전체 ${total}건`,
    tr: `Bu ay yok; toplam ${total}`,
  }),
  emptyThisMonthAt: (total: number, month: string) => pick({ in: `Tidak ada bulan ini; ${total} seluruhnya, sebagian besar di ${month}`,
    zh: `本月没有,全部共 ${total} 条,最多的一个月是 ${month}`, 'zh-TW': `本月沒有,全部共 ${total} 條,最多的一個月是 ${month}`,
    pt: `Nada neste mês; ${total} no total, a maioria em ${month}`,
    ru: `В этом месяце нет; всего ${total}, больше всего в ${month}`, en: `None this month; ${total} in total, most of them in ${month}`, pl: `Brak w tym miesiącu; łącznie ${total}, najwięcej w ${month}`, es: `Ninguno este mes; ${total} en total, la mayoría en ${month}`, de: `Keine in diesem Monat; ${total} insgesamt, die meisten im ${month}`, it: `Nessuno questo mese; ${total} in totale, la maggior parte in ${month}`, fr: `Aucun ce mois-ci ; ${total} au total, la plupart en ${month}`, ja: `今月は0件；合計 ${total} 件、その多くは ${month}`, ar: `لا شيء هذا الشهر؛ ${total} إجمالاً، معظمها في ${month}`,
    ko: `이번 달 없음, 전체 ${total}건, 가장 많은 달은 ${month}`,
    tr: `Bu ay yok; toplam ${total}, en çok ${month}`,
  }),
  // What a tile says when the month on the bar does not apply to it. Not a warning: an
  // entity with no date field genuinely has no month, and 全部 is the true window.
  // 与 `dashboard-view.tsx` 卡片上那个 `<details data-undated-entity>` 的措辞**逐字相同**。
  // 两个面画的是同一批记录,说法不一样会被读成两件事。
  undatedLabel: pick({ in: 'Tanggal tidak ditentukan',
    ru: 'Дата не указана', en: 'Date not specified', pl: 'Data nieokreślona', zh: '未指定日期', ko: '날짜 미지정', 'zh-TW': '未指定日期', ja: '日付未指定', es: 'Fecha no especificada', pt: 'Data não especificada', it: 'Data non specificata', tr: 'Tarih belirtilmedi', de: 'Datum nicht angegeben', fr: 'Date non précisée', ar: 'لم يُحدَّد التاريخ',
  }),
  allTime: pick({ in: 'Sepanjang waktu', zh: '全部', 'zh-TW': '全部', pt: 'Todo o período', ru: 'За всё время', en: 'All time', pl: 'Cały okres', fr: 'Toute la période', de: 'Gesamter Zeitraum', it: 'Tutto il periodo', es: 'Todo el periodo', ja: '全期間', ar: 'كل الفترات', ko: '전체 기간', tr: 'Tüm zamanlar' }),
  // The bar's own accessible name. A group of three controls that changes what every
  // figure on the page counts needs to say so once.
  scope: pick({ in: 'Bulan pelaporan',
    zh: '统计月份', 'zh-TW': '統計月份', pt: 'Mês das estatísticas', ru: 'Отчётный месяц', en: 'Reporting month', pl: 'Miesiąc raportowy', fr: 'Mois de référence', de: 'Berichtsmonat', it: 'Mese di riferimento', es: 'Mes del informe', ja: '対象月', ar: 'شهر التقرير', ko: '집계 월',
    tr: 'Raporlama ayı',
  }),
};

// The month grid's chrome, shared by `CalendarView` and the dashboard's own month band so
// the two cannot drift. `schedule-calendar.tsx` is forge's file and is shared with every
// hand-authored page, so it defaults its weekday row to Chinese characters whatever the
// app's locale is; this renderer is the one that knows the contract's locale, so it passes
// them. Monday-first, matching `weekStartsOn`'s own default.
export const WEEKDAY_LABELS = [
  pick({ in: 'Sen', zh: '一', 'zh-TW': '一', pt: 'Seg', ru: 'Пн', en: 'Mon', pl: 'Pn', fr: 'Lun', de: 'Mo', it: 'Lun', es: 'Lun', ja: '月', ar: 'الاثنين', ko: '월', tr: 'Pzt' }),
  pick({ in: 'Sel', zh: '二', 'zh-TW': '二', pt: 'Ter', ru: 'Вт', en: 'Tue', pl: 'Wt', fr: 'Mar', de: 'Di', it: 'Mar', es: 'Mar', ja: '火', ar: 'الثلاثاء', ko: '화', tr: 'Sal' }),
  pick({ in: 'Rab', zh: '三', 'zh-TW': '三', pt: 'Qua', ru: 'Ср', en: 'Wed', pl: 'Śr', fr: 'Mer', de: 'Mi', it: 'Mer', es: 'Mié', ja: '水', ar: 'الأربعاء', ko: '수', tr: 'Çar' }),
  pick({ in: 'Kam', zh: '四', 'zh-TW': '四', pt: 'Qui', ru: 'Чт', en: 'Thu', pl: 'Cz', fr: 'Jeu', de: 'Do', it: 'Gio', es: 'Jue', ja: '木', ar: 'الخميس', ko: '목', tr: 'Per' }),
  pick({ in: 'Jum', zh: '五', 'zh-TW': '五', pt: 'Sex', ru: 'Пт', en: 'Fri', pl: 'Pt', fr: 'Ven', de: 'Fr', it: 'Ven', es: 'Vie', ja: '金', ar: 'الجمعة', ko: '금', tr: 'Cum' }),
  pick({ in: 'Sab', zh: '六', 'zh-TW': '六', pt: 'Sáb', ru: 'Сб', en: 'Sat', pl: 'So', fr: 'Sam', de: 'Sa', it: 'Sab', es: 'Sáb', ja: '土', ar: 'السبت', ko: '토', tr: 'Cmt' }),
  pick({ in: 'Min', zh: '日', 'zh-TW': '日', pt: 'Dom', ru: 'Вс', en: 'Sun', pl: 'Nd', fr: 'Dim', de: 'So', it: 'Dom', es: 'Dom', ja: '日', ar: 'الأحد', ko: '일', tr: 'Paz' }),
];

// Seven columns do not compress. At 390px each day had 47px — a number and a clipped chip
// — so this is the width the grid insists on having.
export const CALENDAR_MIN_WIDTH = 'min-w-[52rem]';

// 放不下这个宽度的地方,就不画月格 —— 画议程。
//
// 这一行合并了两个此前互相矛盾的决定。同一个月格有两个调用点,各自单独想过这件事:
//
//   `CalendarView`（整页）      窄了就横向滚动。当时的对照组是「网格根本没有滚动容器,
//                              页面上没有任何办法够到这一周剩下的几天」,加一个容器
//                              自然是改善 —— 但那时这个页面还没有 `RecordAgenda`。
//   `MonthGridBand`（仪表盘带） 手机换议程。理由是一次直接对比:可视区 332px,实测要
//                              横拖 500px 才看得完一周,整页高 4553px;验收判 P2
//                              「移动端导航和日历过重」并直接给了答案「手机用议程
//                              列表替代七列日历」。
//
// 两边谁都不知道对方存在,于是同一个产品在两个页面上对同一个问题给出相反的答案。统一到
// 议程,因为反方那条是在更差的基线上判的:今天两个调用点都无条件渲染议程,「够不着」
// 早已由议程解决,横向滚动的网格是净多余 —— 手机上同时画着一个只看得见 3/7 列的网格,
// 和它底下那份读得动的列表。第三次评测又记了一遍:「避免用整行无限加高与宽达 832px 的
// 固定月格解决密度问题」。
//
// 容器查询而不是媒体断点,这是「同一条规则」的关键。`md:` 量的是视口,可两个调用点外面
// 的壳子不一样宽 —— 整页视图要减掉 16rem 侧栏和内边距,仪表盘带还要再减一层面板。同一个
// 视口宽度下两边剩余的地方能差好几百像素,写同一个断点也不是同一条规则。`@3xl`(48rem)
// 量的是**这个容器自己**有多宽,于是两处问的是同一个问题:这里放得下 52rem 吗。
//
// 用它的地方必须有一个 `@container` 祖先。没有的话容器查询在任何宽度都不匹配,月格会
// 彻底消失而不是回退 —— 这是这条常量唯一会咬人的方式,`calendar-one-rule` 那条测试盯的
// 就是它。
export const CALENDAR_GRID_SHELL = 'hidden overflow-x-auto @3xl:block';

/** The month, as words, in the product's own language. */
export const monthCaption = (month: Date) => month.toLocaleDateString(
  CONTRACT.locale || undefined, { year: 'numeric', month: 'long' },
);

// Re-exported so a caller needs one import rather than two, and so `month-window.ts`
// stays the single definition. The arithmetic lives there because it can be run by
// `node --test` without a build; everything below this line needs React or the contract.
export { openingMonth, isCurrentMonth } from './month-window';

/**
 * The field a month filters an entity on: its first declared date field, or none.
 *
 * The same lookup `TrendCard` makes, deliberately — the panel that plots an entity over
 * time and the bar that scopes it have to agree about which column *is* its time, or the
 * trend draws a month the tiles did not count.
 *
 * **A settings aggregate has no timeline.** Its first date field is an attribute of the
 * thing, not when the thing exists: 桌台与区域 declares 锁定日期, and a page whose month sat
 * in September filtered all five tables out and drew 「共 0 条」 while the same rows showed
 * on a page whose month sat in August. Configuration does not happen in a month — it is
 * simply there — so the month does not reach it. `read-model` keeps its scope: a report
 * *is* a reading of a period.
 */
export function scopingFieldOf(
  entity: string, readableFields: true | readonly string[] = true,
): DeclaredField | undefined {
  const declared = CONTRACT.entities.find(candidate => candidate.name === entity);
  if (declared?.kind === 'settings-aggregate') return undefined;
  const dates = readableEntityFields(entity, readableFields).filter(field => isDateField(field.type));
  // 判据在 `month-window.ts` 里,和这一页其余日期算术同一个文件 —— 那边是纯 .ts,跑得了
  // `node --test`,这边跑不了。为什么只降出生日期、以及它在语料上的影响面,都写在那里。
  return recordDateField(dates);
}

export type MonthScope = {
  readonly month: Date;
  readonly setMonth: (month: Date) => void;
};

// `null` rather than a default month: a page with no scope and a page scoped to now are
// different products, and every consumer below branches on which one it is in. A default
// would make "this page has no time model" unrepresentable, which is the majority of the
// 416 packs.
const MonthScopeContext = createContext<MonthScope | null>(null);

/** The month this page is scoped to, or `null` on a page that has no month. */
export function useMonthScope(): MonthScope | null {
  return useContext(MonthScopeContext);
}

/**
 * Records this month, and whether the month applied at all.
 *
 * `scoped: false` is not a failure — it is an entity with no date field, and the caller
 * is expected to say 全部 rather than to pretend the figure is this month's.
 */
/**
 * The column the month filters this entity on: its declared date field, or — when it has
 * none — a column whose *values* are months.
 *
 * The second clause is the one a derived domain needs. `scopingFieldOf` above asks the
 * contract for a `date`, and a 月份 column holding `2026-01` is honestly `text`, so an
 * entity organised entirely by month had no timeline at all: its tile read 全部 while the
 * ledger beside it moved with the bar, and the page a reader runs a business off showed two
 * windows at once. Read text values rather than field names, but respect declared types:
 * numeric strings, phone numbers and relation labels must not invent a timeline.
 *
 * A settings aggregate still has none, by the same refusal `scopingFieldOf` makes: the
 * check below runs only when that function has already declined to answer for a reason
 * other than "no date column", and it returns `undefined` for configuration outright.
 */
export function timelineFieldOf(
  entity: string, records: readonly DomainRecord[],
): DeclaredField | undefined {
  const declared = scopingFieldOf(entity);
  if (declared && (records.length === 0
    || records.some(record => Object.prototype.hasOwnProperty.call(record, declared.name)))) {
    return declared;
  }
  if (CONTRACT.entities.find(candidate => candidate.name === entity)?.kind === 'settings-aggregate') {
    return undefined;
  }
  return entityFields(entity).find(field => !field.relationEntity
    && PERIOD_TEXT_TYPES.has((field.type ?? '').toLowerCase())
    && isPeriodColumn(records, field.name));
}

// Missing types use the renderer's ordinary text fallback. Declared dates are handled
// above; other semantic field types must not become periods by their string shape.
const PERIOD_TEXT_TYPES = new Set(['', 'text', 'longtext', 'textarea', 'string', 'enum', 'select']);

export function scopeToMonth(
  entity: string, records: readonly DomainRecord[], scope: MonthScope | null,
): { records: readonly DomainRecord[]; scoped: boolean } {
  if (!scope) return { records, scoped: false };
  const field = timelineFieldOf(entity, records);
  if (!field) return { records, scoped: false };
  return { records: recordsInMonth(records, field.name, scope.month), scoped: true };
}

/**
 * `· 全部` for a panel the page's month does not reach, and nothing otherwise.
 *
 * Only when a scope exists: on a page with no month at all, marking every tile 全部 is
 * noise about a distinction the page does not make.
 */
export function windowSuffix(scoped: boolean, scope: MonthScope | null): string {
  return scope && !scoped ? ` · ${COPY.allTime}` : '';
}

/**
 * 「这个月没有」和「一条都没有」是两件事,而一张写着 `0` 的卡把它们说成同一件。
 *
 * 一份交付的 HR 控制台首页在 2026 年 8 月同时显示「面试 0」「Offer 0」和一块写着
 * 「面试中 3 / Offer 阶段 2 / 已录用 2」的 Pipeline —— 两个数都是对的:面试是排程类实体,
 * 种子有意把它排到未来的月份(见 `scheduled-entity-date-band`),而 Pipeline 不按月过滤。
 * 验收把这一对判成 6/15,理由是「当前月指标和 Pipeline 状态相互冲突」,以及 HR 经理
 * 「会误判近期没有面试和 Offer,而下个月实际存在 24 场面试和 4 个 Offer」。
 *
 * 开局月份换一个也解决不了:它由整页决定(`openingMonth`),而这一页横跨五个实体,
 * 任何一个月都会有实体是空的。能解决的是**把 0 的成因写在 0 旁边**,并指出行在哪个月 ——
 * 三个事实全都是这一页已经拿在手里的记录算出来的,不需要任何新声明。
 *
 * 返回 `null` = 没什么可补充的:没有月份范围、这个实体本就不按月、或者它真的一条都没有。
 */
// 一条日期为空的记录不在任何一个月里,而月份切换器到不了「没有月份」。
//
// `emptyMonthNote` 只在瓦片读到 **0** 时说话,于是「7 条里有 6 条没有日期」这一档从不开口:
// 瓦片印 1、标着「本月」,而旁边的列表有 7 行,读者既没有信号也没有路径。卡片那一面早就有
// 一个 `<details data-undated-entity>` 把这些行列出来 —— 写好了,只接了一个面。
//
// 实测:一份设备台账的 `Reparatur` 唯一的日期列是 `startedAt`,只有开工过的工单才有值,
// 首页「未完成维修工单」于是印 4 而实际 7,验收记为「首屏数字与列表矛盾」。同一形状在另一份
// 教练台上又出现一次。这不是「窗口开错了」——窗口是对的,是**没有窗口的那些行没人提**。
//
// 与 `emptyMonthNote` 互补而不是替代:那条答「这个月为什么是 0」,这条答「有几行不属于任何
// 月」。0 条时两条都可能出现,各说各的一半。
export function undatedNote(
  entity: string,
  all: readonly DomainRecord[],
  scoped: boolean,
  scope: MonthScope | null,
): string | null {
  if (!scope || !scoped || all.length === 0) return null;
  const field = timelineFieldOf(entity, all);
  if (!field) return null;
  const undated = recordsWithoutDate(all, field.name).length;
  return undated === 0 ? null : `${COPY.undatedLabel} · ${undated}`;
}

export function emptyMonthNote(
  entity: string,
  all: readonly DomainRecord[],
  scoped: boolean,
  visible: number,
  scope: MonthScope | null,
): string | null {
  if (!scope || !scoped || visible > 0 || all.length === 0) return null;
  const field = timelineFieldOf(entity, all);
  if (!field) return null;
  // 算术在 `month-window.ts` 里,和 `openingMonth` 同一个文件、同一批日期 —— 卡片说的
  // 「最多的一个月」与月份切换器会停在的那个月因此不可能对不上,而且那边是纯 .ts,跑得了测试。
  const detail = emptyMonthDetail(all.map(record => dateOf(record[field.name])));
  if (!detail) return null;
  // `⁦…⁩` (LRI/PDI): `detail.month` is always Gregorian digits and a hyphen ("2026-09"),
  // and `emptyThisMonthAt` splices it into a full sentence — for `ar` that sentence is
  // RTL. Unpaired, the hyphen is a weak separator whose direction follows its neighbours,
  // so the bidi algorithm can print "2026-09" as "09-2026": every digit is correct and
  // the reading order is not. The isolate pins this token's own direction wherever it
  // lands; it is invisible and a no-op in every LTR locale.
  return detail.month
    ? COPY.emptyThisMonthAt(detail.total, `⁦${detail.month}⁩`)
    : COPY.emptyThisMonth(detail.total);
}

/**
 * The three controls and the caption. Pure — it holds no state and reads no context, so
 * `CalendarView` drives its own grid with the same component the dashboard bar uses.
 */
export function MonthStepper(
  { month, onChange, className }:
    { month: Date; onChange: (month: Date) => void; className?: string },
) {
  const current = isCurrentMonth(month);
  return (
    // `role="group"` with a name, because three controls that decide what every figure on
    // the page counts are one control, not three unrelated buttons in a row.
    <div
      role="group"
      aria-label={COPY.scope}
      data-month-scope={monthCaption(month)}
      className={cn('flex flex-wrap items-center gap-1', className)}
    >
      <button
        type="button"
        aria-label={COPY.previous}
        title={COPY.previous}
        onClick={() => onChange(shiftMonth(month, -1))}
        className={ICON_ACTION}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      {/* A statement, not a control: the caption is a date, so it cannot read as a command
          to the inert check the way a bare verb would. `tabular-nums` keeps the row from
          reflowing by a pixel as the year's digits change under the arrows.

          `data-temporal-period` declares what this element already is — the period the
          surface is currently showing — and it is load-bearing rather than decorative.
          The browser pass reads the period from `[data-temporal-period],
          [data-current-period], time, [aria-current="date"]` inside the control's own
          region, and with no caption marked it fell through to the `<time>` elements on
          the tiles: it read 「更新于 此刻」 as this page's current period, which of course
          does not change when the month does, and reported
          `temporal-control:上一月:period-did-not-change`. The freshness stamps are not the
          period; this is. */}
      <p
        data-temporal-period={monthCaption(month)}
        className={cn(MICRO_LABEL, 'min-w-[7rem] text-center tabular-nums')}
      >
        {monthCaption(month)}
      </p>
      <button
        type="button"
        aria-label={COPY.next}
        title={COPY.next}
        onClick={() => onChange(shiftMonth(month, 1))}
        className={ICON_ACTION}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
      {/* Absent, not disabled, on the current month — see the file header for the three
          pages a disabled one cost. */}
      {!current && (
        <button
          type="button"
          onClick={() => onChange(startOfMonth(new Date()))}
          className={cn(SECONDARY_ACTION, 'ms-1')}
        >
          {COPY.thisMonth}
        </button>
      )}
    </div>
  );
}

/**
 * The scope for one page.
 *
 * The anchor decides only which month the page *opens* on. One entity rather than all of
 * them is what makes this legal — a hook cannot be called once per element of a list whose
 * length changes — and the first scopable one is the honest choice: it is the only entity
 * on the page whose own dates can say which month has anything in it.
 *
 * Renders nothing itself. `MonthScopeBar` is the visible half, so a View can put the
 * controls where its own header wants them.
 */
export function MonthScopeProvider(
  { entities, children }: { entities: readonly string[]; children: ReactNode },
) {
  // The anchor is the first entity on this page that *has* a month, not simply the first
  // entity. Both halves matter: a page whose subject declares no date field but whose
  // other panels do still has a month worth steering, and a page where **nothing** does
  // must not draw a control that filters nothing — which is what the first cut did, and
  // what the browser pass reported as `上一月:result-did-not-change`.
  const permissions = usePermissionsFor(entities);
  const anchor = entities.find(entity =>
    scopingFieldOf(entity, permissions[entity]?.readableFields ?? [])) ?? '';
  const { data } = useRecords(anchor);
  const field = scopingFieldOf(anchor, permissions[anchor]?.readableFields ?? []);
  const [chosen, setChosen] = useState<Date | null>(null);
  // Derived until the reader picks, never an effect: the opening month depends on records
  // that arrive after the first render, and `useState(openingMonth(...))` would freeze the
  // answer computed from the empty array. Once `chosen` is set it wins for good — a page
  // that re-derived its month when a query refetched would move under the reader.
  const month = chosen ?? openingMonth(
    field ? (data ?? []).map(record => dateOf(record[field.name])) : [],
  );
  // No date field anywhere on the subject means no month to steer. The page renders with
  // no scope at all rather than with a bar that filters nothing, and every tile then
  // stays silent about its window instead of saying 全部 on all of them.
  if (!field) return <>{children}</>;
  return (
    <MonthScopeContext.Provider value={{ month, setMonth: setChosen }}>
      {children}
    </MonthScopeContext.Provider>
  );
}

/** The controls, on a page that has a month. Absent on a page that does not. */
export function MonthScopeBar({ className }: { className?: string }) {
  const scope = useMonthScope();
  if (!scope) return null;
  return <MonthStepper month={scope.month} onChange={scope.setMonth} className={className} />;
}
