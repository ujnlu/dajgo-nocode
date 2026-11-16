// 首屏第一块:今天该我处理什么。判据与理由见 `action-queue.ts`。
//
// 三条刻意的选择,都是第一版没做对、被指出来的:
//
//   1. **不跟随页面的月份范围。** 一条上个月就停在「待审批」的职位,这个月照样欠着 ——
//      把待办按月切掉,恰好把这一块存在的理由切掉了。所以这里不走 `usePanelRecords`。
//   2. **不只看这一页声明的实体。** 第一版读 `view.entities`,而那份 HR 首页的五个实体里
//      没有 `Notification` 也没有 `LeaveRequest` —— 于是「待发送/失败的通知」和
//      「待审批的请假」照样不在首页,而验收「通知触达」那条问的正是它。凡是声明了生命周期、
//      且当前角色读得到的实体,都该在这里。
//   3. **每一格都点得进去。** 「看得到」不等于「处理得了」:验收的原话是「当前首页无法直接
//      处理上述任何事项」。每个实体挂一个出口,去它自己的列表页。
//
// 一次 `useRecordsAcross` 取完,不在循环里调 hook —— 与 `MonthGridBand` 同一个理由,
// 也是同一个 hook。
import {
  readableEntityFields, navigationRolesFor, useActor, usePermissions, usePermissionsFor,
  useRecordsAcross, viewReachableBy, ViewLink,
} from '@/business';
import { CONTRACT } from './contract-i18n';
import { CANONICAL_KIND } from '@/view-renderer/view-registry';
import { cn } from '@/lib/utils';
import { dueDateFieldOf, incompleteRows, pendingQueues } from './action-queue';
import { distributionKey } from './chart-series';
import { isDateField } from './field-render';
import { StatusChip } from './status-tone';
import { lifecycleOf } from './record-detail-dialog';
import { recordExitView } from './view-destinations';
import { pick } from './copy';
import { BODY_MUTED, MICRO_LABEL, SURFACE, SURFACE_PAD, TITLE_CARD } from './design-system';

const COPY = {
  title: pick({ in: 'Pekerjaan terbuka dan risiko',
    zh: '待办与风险', 'zh-TW': '待辦與風險', pt: 'Pendências e riscos', ru: 'Открытые задачи и риски', en: 'Open work and risks', pl: 'Otwarte sprawy i ryzyka', fr: 'Travaux en cours et risques', de: 'Offene Vorgänge und Risiken', it: 'Lavoro aperto e rischi', es: 'Trabajo abierto y riesgos', ja: '未完了の作業とリスク', ar: 'العمل المفتوح والمخاطر',
    ko: '해야 할 일과 위험', tr: 'Bekleyen işler ve riskler',
  }),
  hint: pick({ in: 'Catatan yang berhenti di tengah siklus hidup; tidak disaring oleh bulan di atas',
    zh: '停在中间状态的记录,不随上方月份筛选', 'zh-TW': '停在中間狀態的記錄,不隨上方月份篩選',
    pt: 'Registros parados em estados intermediários; não seguem o mês acima',
    ru: 'Записи, застрявшие в промежуточном состоянии; фильтр по месяцу к ним не применяется', en: 'Records sitting in a mid-lifecycle state; not filtered by the month above', pl: 'Rekordy w stanie pośrednim; nie są filtrowane według miesiąca powyżej', fr: 'Enregistrements au milieu de leur cycle de vie ; non filtrés par le mois ci-dessus', de: 'Datensätze mitten im Lebenszyklus; nicht nach dem Monat oben gefiltert', it: 'Record a metà del loro ciclo di vita; non filtrati per il mese sopra', es: 'Registros en un estado intermedio de su ciclo; no filtrados por el mes de arriba', ja: 'ライフサイクルの途中にあるレコード（上の月では絞り込まれません）', ar: 'سجلات في منتصف دورة حياتها، غير مفلترة بالشهر أعلاه',
    ko: '중간 상태에 머문 레코드 — 위의 월 필터를 따르지 않습니다',
    tr: 'Ara durumda bekleyen kayıtlar; yukarıdaki ay filtresine tabi değildir',
  }),
  overdue: (count: number) => pick({ in: `${count} terlambat`,
    zh: `${count} 条已逾期`, 'zh-TW': `${count} 條已逾期`, pt: `${count} atrasado(s)`, ru: `${count} просрочено`, en: `${count} overdue`, pl: `${count} po terminie`, es: `${count} vencidos`, de: `${count} überfällig`, it: `${count} in ritardo`, fr: `${count} en retard`, ja: `${count} 件が期限超過`, ar: `${count} متأخر`,
    ko: `${count}건 기한 초과`, tr: `${count} gecikmiş`,
  }),
  open: pick({ in: 'Buka', zh: '去处理', 'zh-TW': '去處理', pt: 'Abrir', ru: 'Открыть', en: 'Open', pl: 'Otwórz', fr: 'Ouvert', de: 'Offen', it: 'Aperto', es: 'Abierto', ja: '未処理', ar: 'مفتوح', ko: '처리하러 가기', tr: 'Aç' }),
  incomplete: (count: number, label: string) => pick({ in: `${count} tanpa “${label}”`,
    zh: `${count} 条缺少「${label}」`, 'zh-TW': `${count} 條缺少「${label}」`, pt: `${count} sem "${label}"`,
    ru: `${count} без «${label}»`, en: `${count} missing “${label}”`, pl: `${count} bez „${label}”`, es: `${count} sin «${label}»`, de: `${count} ohne „${label}“`, it: `${count} senza «${label}»`, fr: `${count} sans « ${label} »`, ja: `${count} 件に「${label}」がありません`, ar: `${count} بلا «${label}»`, ko: `${count}건 "${label}" 누락`,
    tr: `${count} kayıtta "${label}" eksik`,
  }),
};

// 判逾期的日期列。判据在 `action-queue.ts` 里 —— 那是纯 .ts,跑得了 `node --test`,而这里
// 跑不了;两处各写一遍词表,就会有一天只改对一处。为什么是期限而不是「第一个日期字段」,
// 连同它的语料标定,都在那个文件的 `isDueDate` 上。
function dueFieldOf(fields: readonly { name: string; type: string }[]): string | null {
  return dueDateFieldOf(fields, isDateField);
}

// 这排芯片还剩下什么可说。
//
// 分布已经在这一页别处画过时,一格「待接单 3」是那张环图上同一片扇形的第二遍;剩下的
// 是它上面**没有**的那半 —— 逾期。别处没画过时照旧全给。上限四格不变。
function queueRows(
  machine: {
    field: string;
    states: readonly string[];
    transitions: readonly { from: readonly string[] }[];
  },
  fields: readonly { name: string; type: string }[],
  records: readonly Record<string, unknown>[],
  countsDrawnElsewhere: boolean,
) {
  const rows = pendingQueues(machine, records, dueFieldOf(fields), Date.now());
  return (countsDrawnElsewhere ? rows.filter(row => row.overdue > 0) : rows).slice(0, 4);
}

function drawnElsewhere(
  drawn: ReadonlySet<string> | undefined, entity: string, field: string,
): boolean {
  return Boolean(field) && Boolean(drawn?.has(distributionKey(entity, field)));
}

function EntityQueue(
  { entity, records, viewId, countsDrawnElsewhere }:
  {
    entity: string; records: readonly Record<string, unknown>[]; viewId: string;
    // 这一页别处已经把这个实体的状态分布画出来了(声明的环图,或者 `LifecycleBreakdown`)。
    // 那时这排芯片是同一份数字的第二遍 —— 剩下要说的只有风险:逾期。判据由页面算,
    // 见 `distributionsDrawnBy`。
    countsDrawnElsewhere: boolean;
  },
) {
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const { role, loading, visibleViewIds } = useActor();
  // 实体点名了哪台机器是生命周期就用哪台;`lifecycleOf` 与详情步进条、列表芯片同一读法。
  const machine = lifecycleOf(entity);
  if (!machine || !permissions.canRead) return null;
  const rows = queueRows(machine, fields, records, countsDrawnElsewhere);
  const incomplete = incompleteRows(fields, records);
  if (rows.length === 0 && incomplete.length === 0) return null;
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  // 同 `RecentUpdates`:`loading` 期间不给出口 —— 那时 `useActor` 报的还是契约的默认角色,
  // 照它给链接就是把一个角色送去它会被拒的页面。
  const exit = loading ? null : recordExitView(CONTRACT.views, {
    entity,
    currentViewId: viewId,
    kindOf: candidate => CANONICAL_KIND[candidate],
    reaches: candidate => viewReachableBy(candidate, role, navigationRolesFor(candidate), visibleViewIds),
  });
  return (
    <div className="space-y-2" data-action-queue={entity}>
      <div className="flex items-baseline justify-between gap-2">
        <p className={MICRO_LABEL}>{label}</p>
        {exit && (
          // `to`,不是 `viewId`;`recordExitView` 返回的是那个 View 本身,不是它的 id ——
          // 两处都是一次真实 scaffold 的 typecheck 抓到的,与 `RecentUpdates` 用法保持一致。
          <ViewLink
            to={exit.id}
            className="inline-flex min-h-11 items-center text-xs text-primary underline-offset-4 hover:underline"
          >
            {COPY.open}
          </ViewLink>
        )}
      </div>
      <ul className="flex flex-wrap gap-2">
        {rows.map(row => (
          <li key={row.state} className="inline-flex items-center gap-2">
            <StatusChip
              state={row.state}
              states={machine.states}
              entity={entity}
              field={machine.field}
              count={row.count}
            />
            {row.overdue > 0 && (
              <span className="text-destructive text-xs" data-overdue={entity}>
                {COPY.overdue(row.overdue)}
              </span>
            )}
          </li>
        ))}
      </ul>
      {/* 数据完整性:字段上写着必填,行上是空的。契约自己说得出口的那一半,见 `incompleteRows`。 */}
      {incomplete.length > 0 && (
        <ul className="flex flex-wrap gap-2" data-integrity={entity}>
          {incomplete.slice(0, 2).map(row => (
            <li key={row.field} className="text-destructive text-xs">
              {COPY.incomplete(row.count, row.label)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 首屏第一块。整块在没有任何生命周期实体时不渲染 —— 一个目录型产品没有「在办」可言,
 * 给它扣一块空面板比不给更糟。
 *
 * 这一页声明的实体排在前面(它们是这一页的主题),其余的跟在后面。取数一次到位。
 */
export function ActionQueue(
  { entities, viewId, distributionsDrawn }:
  { entities: readonly string[]; viewId: string; distributionsDrawn?: ReadonlySet<string> },
) {
  const { loading } = useActor();
  const lifecycled = CONTRACT.stateMachines
    .filter(machine => machine.lifecycle)
    .map(machine => machine.entity);
  const ordered = [...new Set([...entities.filter(entity => lifecycled.includes(entity)), ...lifecycled])];
  const records = useRecordsAcross(ordered);
  // 一次拿完这一批的授权,不在循环里调 hook —— 与 `MonthGridBand` 同一条。
  // 这一批要在**画标题之前**知道自己还剩不剩内容:每个 `EntityQueue` 都能自己返回 null,
  // 而带子的标题不在它们里面,于是「待办与风险」曾经能以一个只有标题、底下什么都没有的
  // 空壳出现 —— 去重之后这不是假设,那正是所有芯片都被别处画掉时的样子。
  const grants = usePermissionsFor(ordered);
  const shown = ordered.filter(entity => {
    const machine = lifecycleOf(entity);
    if (!machine || !grants[entity]?.canRead) return false;
    const fields = readableEntityFields(entity, grants[entity]?.readableFields ?? []);
    const rows = records[entity] ?? [];
    return queueRows(machine, fields, rows, drawnElsewhere(distributionsDrawn, entity, machine.field)).length > 0
      || incompleteRows(fields, rows).length > 0;
  });
  if (loading || shown.length === 0) return null;
  return (
    <section className={cn(SURFACE, SURFACE_PAD, 'space-y-4')} data-action-queue-band={viewId}>
      <div>
        <h2 className={TITLE_CARD}>{COPY.title}</h2>
        <p className={BODY_MUTED}>{COPY.hint}</p>
      </div>
      <div className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
        {shown.map(entity => (
          <EntityQueue
            key={entity}
            entity={entity}
            records={records[entity] ?? []}
            viewId={viewId}
            countsDrawnElsewhere={drawnElsewhere(
              distributionsDrawn, entity, lifecycleOf(entity)?.field ?? '',
            )}
          />
        ))}
      </div>
    </section>
  );
}
