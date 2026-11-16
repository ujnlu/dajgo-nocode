import { useScopedRecordFilters } from './record-filter-controls';
// The orientation band a ToB home page opens with: what the numbers are, where they are
// going, and what moved last.
//
// `DashboardView` drew one card per entity and nothing above them, so a console's home
// page answered exactly one question — "how many of each of these exist" — and answered
// it in the same shape for all 416 packs. The three panels here answer the three a person
// actually opens a console for, and each one is refused rather than faked when the
// contract cannot feed it:
//
//   tiles    the headline figure per entity: the sum of its money column where it
//            declares one, its record count where it does not. Counts work for every
//            pack; **292 of 416 (70%)** declare a numeric field somewhere, so the money
//            headline is the majority case rather than the exception.
//   trend    the same measure over time, and only over a *declared* date field —
//            **290 of 416 (70%)**. Falling back to the row's own `createdAt` was
//            considered and is gated hard (see `bucketsFor`): a seeded product writes
//            every row in the same second, so that fallback draws one bar and calls it a
//            trend.
//   updates  the records that moved most recently. Every record carries `updatedAt` from
//            the repository, so this one needs nothing from the contract at all.
//
// What is deliberately **not** here: the actor. A feed reading "Elif Kaya added BTA-310"
// is the shape this panel is imitating, and the runtime cannot support it — `manus_audit`
// is written on every mutation (`repository.ts`) and has no read path, so a name beside a
// row would be invented. The panel says what changed and when, and says nothing about who.
import {
  readableEntityFields, navigationRolesFor, optionLabel, stateLabel, useActor, useDeclaredQuery,
  usePermissions, useRecords, viewReachableBy, ViewLink,
} from '@/business';
import type { AppContract, DomainRecord, ViewContract } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { CANONICAL_KIND } from '@/view-renderer/view-registry';
import {
  ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from '@/components/ui/chart';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { cn } from '@/lib/utils';
import { formatFieldValue } from '@/components/structures';
import { displayFieldOf, FieldValue, isDateField, type DeclaredField } from './field-render';
import { entityIcon } from './icons';
import { LoadFailure } from './load-failure';
import { LoadingLines } from './loading-state';
import {
  compositionOf, headlineMeasureOf, measureAggregate, measureAverage, measureRange, measureTotal,
} from './measure-additivity';
import { emptyMonthNote, scopeToMonth, timelineFieldOf, undatedNote, useMonthScope, windowSuffix } from './month-scope';
import { isPeriodColumn, queryNarrowsLifecycle } from './month-window';
import { StatusChip } from './status-tone';
import { chartAccessibleText, compactNumberFor, trendSeries } from './trend-series';
import { recordExitView } from './view-destinations';
import { pick } from './copy';
import {
  BODY_MUTED, FIGURE_LEAD, MICRO_LABEL, SURFACE, SURFACE_PAD, TITLE_CARD,
} from './design-system';

const COPY = {
  records: (total: number) => (pick({ in: `${total} catatan`, zh: `共 ${total} 条`, 'zh-TW': `共 ${total} 條`, pt: `${total} registro${total === 1 ? '' : 's'}`, ru: `записей: ${total}`, en: `${total} record${total === 1 ? '' : 's'}`, pl: `${total} ${total === 1 ? 'rekord' : 'rekordów'}`, es: `${total} registros`, de: `${total} Datensätze`, it: `${total} record`, fr: `${total} enregistrement${total === 1 ? '' : 's'}`, ja: `${total} 件`, ar: `${total} سجل`, ko: `총 ${total}건`, tr: `${total} kayıt` })),
  trend: pick({ in: 'Tren', zh: '走势', 'zh-TW': '走勢', pt: 'Tendência', ru: 'Динамика', en: 'Trend', pl: 'Trend', fr: 'Tendance', de: 'Verlauf', it: 'Andamento', es: 'Tendencia', ja: '推移', ar: 'الاتجاه', ko: '추이', tr: 'Eğilim' }),
  breakdown: pick({ in: 'Menurut status', zh: '状态分布', 'zh-TW': '狀態分佈', pt: 'Distribuição por estado', ru: 'По состоянию', en: 'By state', pl: 'Według stanu', fr: 'Par état', de: 'Nach Status', it: 'Per stato', es: 'Por estado', ja: '状態別', ar: 'بحسب الحالة', ko: '상태 분포', tr: 'Duruma göre' }),
  updates: pick({ in: 'Pembaruan terbaru', zh: '最近更新', 'zh-TW': '最近更新', pt: 'Atualizações recentes', ru: 'Последние изменения', en: 'Recent updates', pl: 'Ostatnie zmiany', fr: 'Mises à jour récentes', de: 'Letzte Aktualisierungen', it: 'Aggiornamenti recenti', es: 'Actualizaciones recientes', ja: '最近の更新', ar: 'آخر التحديثات', ko: '최근 업데이트', tr: 'Son güncellemeler' }),
  updatesHint: pick({ in: 'Diurutkan menurut waktu pembaruan masing-masing catatan', zh: '按记录自身的更新时间排列', 'zh-TW': '按記錄自身的更新時間排列', pt: 'Ordenado pela data de atualização de cada registro', ru: 'Отсортировано по времени изменения каждой записи', en: 'Ordered by each record’s own updated time', pl: 'Uporządkowane według czasu ostatniej zmiany każdego rekordu', fr: 'Triés par date de mise à jour de chaque enregistrement', de: 'Sortiert nach dem Änderungszeitpunkt jedes Datensatzes', it: 'Ordinati per data di aggiornamento di ciascun record', es: 'Ordenado por la fecha de actualización de cada registro', ja: '各レコードの更新日時順', ar: 'مرتّبة بحسب وقت تحديث كل سجل', ko: '각 레코드의 수정 시각순', tr: 'Her kaydın kendi güncellenme zamanına göre sıralı' }),
  noTrend: pick({ in: 'Entitas ini tidak mendeklarasikan bidang tanggal untuk membentuk linimasa.', zh: '这个实体没有可用于排布时间轴的日期字段。', 'zh-TW': '這個實體沒有可用於排佈時間軸的日期字段。', pt: 'Esta entidade não declara nenhum campo de data para montar uma linha do tempo.', ru: 'У этой сущности нет поля даты, по которому можно построить ленту времени.', en: 'This entity declares no date field to lay a timeline on.', pl: 'Ta encja nie deklaruje pola daty, na którym można ułożyć oś czasu.', fr: 'Cette entité ne déclare aucun champ date sur lequel bâtir une frise chronologique.', de: 'Diese Entität hat kein Datumsfeld, auf dem sich eine Zeitleiste aufbauen ließe.', it: 'Questa entità non dichiara alcun campo data su cui costruire una linea temporale.', es: 'Esta entidad no declara ningún campo de fecha sobre el que trazar una línea de tiempo.', ja: 'このエンティティにはタイムラインを引く日付項目がありません。', ar: 'لا يعلن هذا الكيان أي حقل تاريخ لبناء خط زمني عليه.', ko: '이 항목에는 타임라인을 구성할 날짜 필드가 없습니다.', tr: 'Bu kayıt türü, zaman çizelgesi için tarih alanı tanımlamıyor.' }),
  // The chart's own axis label. No `tr` yet, which `pick` resolves to the English arm --
  // see copy.ts: a table that covers half this file's keys is useful and safe.
  count: pick({ in: 'Catatan', zh: '记录数', 'zh-TW': '記錄數', pt: 'Registros', ru: 'Записи', en: 'Records', pl: 'Rekordy', tr: 'Kayıtlar', fr: 'Enregistrements', de: 'Datensätze', it: 'Record', es: 'Registros', ja: 'レコード', ar: 'السجلات', ko: '레코드 수' }),
  // 「无权查看」 and 「这里没有记录」 are opposite facts about the same blank tile, and the
  // response cannot tell them apart: `repository.list` filters a denied read row by row and
  // answers 200 with `[]`, so a panel reading `data ?? []` prints `0` — a figure, and one an
  // operator acts on. Only `usePermissions(entity).canRead` knows which it is. An acceptance
  // review of a hotel console scored exactly this: 「无权限数据在汇总层被显示为 0」, and the
  // manager reads it as 「没有预约、没有客户」.
  //
  // Sentence-shaped rather than a bare 「无权查看」, for the reason `StatusChip` below keeps
  // its count inside its own element: a short leaf whose text is a verb reads as a control.
  denied: pick({ in: 'Peran Anda tidak memiliki akses',
    zh: '当前角色无权查看', 'zh-TW': '當前角色無權查看', pt: 'Este perfil não tem acesso', ru: 'У вашей роли нет доступа', en: 'Your role has no access', pl: 'Twoja rola nie ma dostępu', fr: 'Votre rôle n’a pas accès', de: 'Ihre Rolle hat keinen Zugriff', it: 'Il tuo ruolo non ha accesso', es: 'Tu rol no tiene acceso', ja: 'この権限では閲覧できません', ar: 'لا يملك دورك صلاحية الوصول',
    ko: '현재 역할에는 열람 권한이 없습니다', tr: 'Bu rolün erişim izni yok',
  }),
  // The formula, in one word. The tile prints an entity label over a figure, and that label
  // is equally true of a count and of a sum — so nothing on screen said which arithmetic
  // produced the number. `measureAggregate` has decided this per entity all along; it was
  // simply never said out loud. Reported as 「指标口径不可见」 / 「缺少公式」.
  sum: pick({ in: 'Total', zh: '合计', 'zh-TW': '合計', pt: 'Total', ru: 'Итого', en: 'Total', pl: 'Suma', fr: 'Total', de: 'Gesamt', it: 'Totale', es: 'Total', ja: '合計', ar: 'الإجمالي', ko: '합계', tr: 'Toplam' }),
  // 两个总数放在一页上，而它们不相等。见 `CompositionCard` 的 `disagreement`。
  disagrees: (declared: string) => pick({ in: `berbeda dari kolom total (${declared})`,
    zh: `与总计列（${declared}）不一致`, 'zh-TW': `與總計列（${declared}）不一致`,
    pt: `difere da coluna de total (${declared})`,
    ru: `расходится с итоговой колонкой (${declared})`,
    en: `differs from the total column (${declared})`, pl: `różni się od kolumny sumy (${declared})`, es: `difiere de la columna de total (${declared})`, de: `weicht von der Summenspalte ab (${declared})`, it: `non coincide con la colonna del totale (${declared})`, fr: `diffère de la colonne de total (${declared})`, ja: `合計列（${declared}）と一致しません`, ar: `يختلف عن عمود الإجمالي (${declared})`,
    ko: `합계 열(${declared})과 다릅니다`,
    tr: `toplam sütunundan farklı (${declared})`,
  }),
  disagreesWhy: pick({ in: 'Bagian-bagiannya tidak menjumlah ke kolom total entitas ini. Entah total itu mencakup kategori yang tidak punya kolom sendiri, atau data sumber tidak konsisten dengan dirinya. Persentase dihitung atas bagian-bagian tersebut.',
    zh: '分项之和与这个实体自己的总计列不相等。两种可能：总计里含有没有分项列的类目，或者源数据本身对不上。构成占比按分项之和计算。', 'zh-TW': '分項之和與這個實體自己的總計列不相等。兩種可能：總計裡含有沒有分項列的類目，或者源數據本身對不上。構成占比按分項之和計算。',
    pt: 'A soma das partes difere da coluna de total desta entidade. Ou o total inclui categorias sem coluna própria, ou os dados de origem não fecham. As proporções usam a soma das partes.',
    ru: 'Части не складываются в итоговую колонку этой сущности. Либо итог включает категорию, у которой нет собственной колонки, либо исходные данные противоречат сами себе. Доли посчитаны по частям.', en: 'The parts do not add up to this entity’s own total column. Either the total covers a category with no column of its own, or the source data does not agree with itself. The shares are computed over the parts.', pl: 'Części nie sumują się do własnej kolumny sumy tej encji. Albo suma obejmuje kategorię bez własnej kolumny, albo dane źródłowe są ze sobą niezgodne. Udziały są liczone względem części.', fr: 'Les parties ne correspondent pas à la colonne de total de cette entité. Soit le total inclut une catégorie sans colonne propre, soit les données source ne sont pas cohérentes. Les parts sont calculées sur les parties.', de: 'Die Teile ergeben nicht die Summenspalte dieser Entität. Entweder enthält die Summe eine Kategorie ohne eigene Spalte, oder die Quelldaten sind in sich nicht stimmig. Die Anteile werden über die Teile berechnet.', it: 'Le parti non corrispondono alla colonna del totale di questa entità. O il totale include una categoria senza colonna propria, o i dati di origine non sono coerenti. Le quote sono calcolate sulle parti.', es: 'Las partes no suman la columna de total de esta entidad. O el total incluye una categoría sin columna propia, o los datos de origen no son coherentes. Los porcentajes se calculan sobre las partes.', ja: '内訳の合計がこのエンティティの合計列と一致しません。合計に独自の列を持たない区分が含まれているか、元データ自体が整合していません。構成比は内訳から算出しています。', ar: 'لا تساوي الأجزاء عمود الإجمالي الخاص بهذا الكيان. إما أن الإجمالي يشمل فئة بلا عمود خاص بها، أو أن البيانات المصدرية لا تتفق مع نفسها. تُحتسب النسب على الأجزاء.',
    ko: '항목의 합이 이 항목의 합계 열과 다릅니다. 합계에 고유 열이 없는 분류가 포함되었거나, 원본 데이터가 서로 맞지 않습니다. 비중은 항목 합 기준입니다.',
    tr: 'Parçaların toplamı bu kaydın kendi toplam sütunuyla eşleşmiyor. Ya toplam kendi sütunu olmayan bir kategoriyi içeriyor ya da kaynak veri kendi içinde tutarsız. Oranlar parçaların toplamına göre.',
  }),
  // The denominator, when it is not the row count. See `MetricTile`'s `denominator`.
  carried: (carriers: number, total: number) => pick({ in: `${carriers} dari ${total} memiliki nilai`,
    zh: `${carriers}/${total} 条有值`, 'zh-TW': `${carriers}/${total} 條有值`,
    pt: `${carriers} de ${total} com valor`,
    ru: `${carriers} из ${total} со значением`, en: `${carriers} of ${total} with a value`, pl: `${carriers} z ${total} z wartością`, es: `${carriers} de ${total} con valor`, de: `${carriers} von ${total} mit Wert`, it: `${carriers} su ${total} con un valore`, fr: `${carriers} sur ${total} avec une valeur`, ja: `${total} 件中 ${carriers} 件に値あり`, ar: `${carriers} من ${total} تحمل قيمة`,
    ko: `${total}건 중 ${carriers}건에 값 있음`,
    tr: `${total} kaydın ${carriers} tanesinde değer var`,
  }),
  composition: pick({ in: 'Komposisi',
    zh: '构成占比', 'zh-TW': '構成占比', pt: 'Composição', ru: 'Состав', en: 'Composition', pl: 'Struktura', fr: 'Composition', de: 'Zusammensetzung', it: 'Composizione', es: 'Composición', ja: '構成', ar: 'التكوين', ko: '구성 비중', tr: 'Bileşim',
  }),
  // 口径：这个数字是「对哪个实体的哪一列做了什么运算」。三个词，全部来自契约。
  //
  // It is also the third reading a `StatTile` can take — see `measure-additivity.ts`. A tile
  // printing an entity's label over the *sum* of its scores says the batch is worth 6 when
  // it holds three opinions.
  average: pick({ in: 'Rata-rata', zh: '平均', 'zh-TW': '平均', pt: 'Média', ru: 'Среднее', en: 'Average', pl: 'Średnia', fr: 'Moyenne', de: 'Durchschnitt', it: 'Media', es: 'Media', ja: '平均', ar: 'المتوسط', ko: '평균', tr: 'Ortalama' }),
  counted: pick({ in: 'Jumlah', zh: '计数', 'zh-TW': '計數', pt: 'Contagem', ru: 'Количество', en: 'Count', pl: 'Liczba', fr: 'Nombre', de: 'Anzahl', it: 'Conteggio', es: 'Recuento', ja: '件数', ar: 'العدد', ko: '건수', tr: 'Sayım' }),
  range: pick({ in: 'Rentang', zh: '区间', 'zh-TW': '區間', pt: 'Faixa', ru: 'Диапазон', en: 'Range', pl: 'Zakres', fr: 'Plage', de: 'Bereich', it: 'Intervallo', es: 'Rango', ja: '範囲', ar: 'المدى', ko: '범위', tr: 'Aralık' }),
  // Freshness, off the same `updatedAt` `RecentUpdates` below already sorts on — read from
  // the records rather than invented, and absent when there are none.
  freshness: (when: string) => pick({ in: `Diperbarui ${when}`,
    zh: `更新于 ${when}`, 'zh-TW': `更新於 ${when}`, pt: `Atualizado ${when}`, ru: `Изменено ${when}`, en: `Updated ${when}`, pl: `Zaktualizowano ${when}`, es: `Actualizado ${when}`, de: `Aktualisiert ${when}`, it: `Aggiornato ${when}`, fr: `Mis à jour ${when}`, ja: `${when} に更新`, ar: `حُدِّث ${when}`,
    ko: `${when} 업데이트`, tr: `${when} güncellendi`,
  }),
};

// Shared with `dashboard-view.tsx`'s `EntityCard`: the same sentence the tile band
// prints, so a denied entity reads the same denial whichever card is the one to show it.
export const ACCESS_DENIED_COPY = COPY.denied;

const compactTick = compactNumberFor(String(CONTRACT.locale ?? ''));

const MONEY_TYPES = new Set(['currency', 'money']);
const NUMERIC_TYPES = new Set(['currency', 'money', 'number', 'integer', 'decimal']);

function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value ?? '').replace(/[^\d.-]/gu, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

// The column a headline figure sums. A money column wins over a plain number: an amount
// is what a console's home page is read for, and a quantity is a detail of one row.
// Nothing is summed when the entity declares neither, and the tile falls back to counting
// its records — which is a real fact rather than a zero.
export function measureFieldOf(fields: readonly DeclaredField[]): DeclaredField | undefined {
  return headlineFieldOf(fields)
    ?? fields.find(field => NUMERIC_TYPES.has(String(field.type ?? '').toLowerCase()));
}

// The headline figure's column, which is the money one or none at all.
//
// `measureFieldOf` above falls through to the first plain number, and the sentence
// justifying it — "an amount is what a console's home page is read for, and a quantity is
// a detail of one row" — is an argument against that fallback, not for it. The trend below
// may keep it, because a trend prints its own axis label (`measure?.label ?? COPY.count`)
// and so says what it is plotting. The tile does not: it prints the entity's label over
// the figure, so summing `visitCount` there states that a memorial holds 564 逝者 when it
// holds two. That is the second time this exact tile was read that way on this exact
// product — `MetricTile` below was the first answer and it only reaches the 109 of 416
// packs that declare `metrics`, which no derived contract *had* ever done. That last
// clause was an observation about what authors had written, and it was read here as a
// limitation: measured 2026-08-29 on the 59-module 宴喜楼 PRD, a `metrics` block written
// into the `derive` payload survives every hop — `derive` spreads the whole view
// (`return { ...view, … }`), the local pack keeps it, `shipped-contract.mjs` projects it,
// and the four figures arrive in `contract.ts` with the labels the payload gave them. So
// a derived product *can* name its own figures, and a review scoring 「指标缺少名称、公式」
// on one has an answer in the payload as well as in the tile below.
//
// Measured over the corpus: 227 of 1453 entities declare a money column and keep their
// sum, 396 declare only a plain number and now count instead, and the remaining 830 were
// already counting.
//
// **Which** money column, once there is more than one, is `headlineMeasureOf`'s decision and
// not a second `find` here: it drops the rate-shaped columns and prefers the record's own
// grand total over a per-category one. See `measure-additivity.ts` for the corpus
// calibration and for the delivered console that led with 饮料总价.
function headlineFieldOf(fields: readonly DeclaredField[]): DeclaredField | undefined {
  return headlineMeasureOf(
    fields,
    field => MONEY_TYPES.has(String(field.type ?? '').toLowerCase()),
  );
}

function lifecycleOf(entity: string) {
  return CONTRACT.stateMachines.find(machine => machine.entity === entity && machine.lifecycle);
}

// Buckets over the entity's own declared date field, and only over that. `trend-series.ts`
// owns the arithmetic — a contiguous axis, a step chosen from the span, and the two-day
// floor that keeps a fixture-seeded product (every row written in the same second) from
// drawing one column and calling it a trend.
function bucketsFor(records: readonly DomainRecord[], dateField: string, measure?: DeclaredField) {
  return trendSeries(records.map(record => ({
    at: record[dateField],
    value: measure ? toNumber(record[measure.name]) : 1,
  })));
}

// One entity's read, with the two answers `data ?? []` erases put back.
//
// Every panel on this band used to destructure `{ data, isPending }` and nothing else, so
// three unrelated situations arrived as the same empty array and were printed as the same
// `0`: the entity really is empty, this role may not read it, and the request failed.
// `useRecords` has spread react-query's `isError`/`refetch` since it was written and
// `usePermissions` has answered `canRead` since `ReadGate` was; neither had ever been read
// on this band. So this is the branch missing above plumbing that already existed.
// `queryId` narrows the rows to a declared query — the same id space and the same server
// procedure a View's own `query` uses, so a tile and the list page beside it cannot end up
// meaning two different things by 「待付」. Both hooks are called on every render whatever
// is passed: React forbids the conditional call, so the disabled one fetches nothing
// instead (`useRecords('')` and `useDeclaredQuery(null)` are both no-ops), which is the
// pattern `entity-list-view` already uses for the same pair.
export function usePanelRecords(entity: string, queryId?: string) {
  const { loading } = useActor();
  const permissions = usePermissions(entity);
  // 读不到就不要问：下面的 `canRead` 分支画的是「无权访问」，而查询本身发出去换回的是一条
  // 403。首页是每个角色进来看到的第一屏，那条 403 于是稳定出现在控制台里（实测：普通用户
  // 打开 `/dashboard`，`manusDomain.list {"entity":"AppUser"}` 每次 403）。空实体名让
  // `useRecords` 自己 `enabled: false`，与 `app-support.tsx` 同一个写法。
  const unfiltered = useRecords(queryId || !permissions.canRead ? '' : entity);
  const filtered = useDeclaredQuery(queryId ?? null);
  const query = queryId ? filtered : unfiltered;
  // The page's month, applied here rather than in each panel: 「所有 KPI、异常和订单数据
  // 共享同一月份范围」 is one sentence in the request and it has to be one call in the
  // code, or the tile and the trend beside it end up counting different windows. Absent
  // on a page with no month, and inert on an entity with no date field — `scopeToMonth`
  // decides both and reports which, so the label can say 全部 instead of implying a
  // window this entity does not have.
  const scope = useMonthScope();
  // 两条路的 `data` 形状不一样:`list` 返回数组,`query` 返回 `{ records, … }`。
  // `entity-list-view` 解的是同一个包(`scoped.data?.records ?? []`),这里必须解同一层 ——
  // 少解一层是 TS2345,而且只有真跑一次 scaffold 的 typecheck 才看得见,单元测试看不见。
  const all: readonly DomainRecord[] = queryId
    ? filtered.data?.records ?? []
    : unfiltered.data ?? [];
  const narrowed = useScopedRecordFilters(entity, all);
  // 切状态的查询不进月份：「逾期款项合计」数的是现在还欠着的行，不是这个月到期的那几行。
  // `scoped: false` 让标签旁写「全部」，与没有日期列的实体同一种说法（见 `queryNarrowsLifecycle`）。
  const { records, scoped } = scopeToMonth(entity, narrowed, scope);
  const lifecycleQueue = queryNarrowsLifecycle(CONTRACT.queries, CONTRACT.stateMachines, entity, queryId);
  return {
    records: lifecycleQueue ? narrowed : records,
    // The same rows before the month window closed on them. One reader: `TrendCard`, for
    // the case where the window and the timeline have the same granularity — see there.
    unscopedRecords: narrowed,
    fields: readableEntityFields(entity, permissions.readableFields),
    scoped: lifecycleQueue ? false : scoped,
    scope,
    // 服务端算好的那一组声明指标,按 `measures[].id` 键着。
    //
    // `executeDeclaredQuery` 一直在算它,`runQuery` 一直在返回它,而客户端一次都没解过这一层
    // —— `rg "\.measures" client/src` 是 0 命中。少解这一层的后果不是少一个数字,是**换一个
    // 数字**:瓦片改去猜「第一个金额列」,于是一张标题写着差异的卡印出计划额的合计。
    //
    // 只有走 `query` 那条路才有。`list` 没有声明可算,`{}` 是那条路上的真话,而不是「都是 0」。
    measures: (queryId ? filtered.data?.measures : undefined) ?? {},
    // 这个实体在别的月份有没有行 —— 只有拿着未过滤的那一份才答得出,而这是唯一拿着它的地方。
    // 不进月份的瓦片没有「本月没有」可说：它印的就是全部。
    emptyNote: emptyMonthNote(entity, all, lifecycleQueue ? false : scoped, records.length, scope),
    // 不属于任何月的那些行。与 `emptyNote` 并列而不是二选一:那条只在读到 0 时说话,而
    // 「7 条里 6 条没有日期」这一档瓦片读到的是 1。见 `undatedNote`。
    undatedNote: undatedNote(entity, all, lifecycleQueue ? false : scoped, scope),
    // The actor query counts as pending here. `usePermissions` is denied-by-default while
    // it is in flight (see its own comment), so a panel that read that window as a denial
    // would print 无权查看 at every load, for a role the server was about to grant.
    // A denied read never sends its query (`useRecords('')` above), and a query that never
    // runs stays `isPending` for ever — so a role the contract denies watched skeleton bars
    // pulse on every tile it could not read, instead of the 无权访问 line the branch below
    // draws. Measured on an employee's home page: four of seven tiles never resolved, and
    // `judge --url` filed the whole page as still-loading. Pending only while a read that
    // is actually allowed is still in flight.
    isPending: loading || (permissions.canRead && query.isPending),
    denied: !loading && !permissions.canRead,
    failed: query.isError,
    retry: query.refetch,
  };
}

// 这个 View 声明了哪些指标 —— 从契约里读出来,一处,而不是每张卡各猜一次。
//
// `CONTRACT.queries` 是刚刚接回来的那个键(见 `types.ts` 的 `QueryContract`)。在它存在之前
// 这个函数无从写起:类型上就拿不到,所以渲染层没得选,只能回到 `headlineFieldOf` 猜列。
//
// 缺席就返回空数组,而不是编一条。一个 View 没声明 `query`、声明的 id 在契约里找不到、或者
// 那个查询一条 `measures` 都没写 —— 三种情况都是「这个 View 没说自己要哪个数字」,而正确的
// 回应是让 `StatTile` 照旧按实体汇总(向后兼容),不是印一个 0。
function declaredMeasuresFor(queryId: string | undefined) {
  if (!queryId) return [];
  const declared = (CONTRACT.queries ?? []).find(candidate => candidate.id === queryId);
  return declared?.measures ?? [];
}

// 一条声明的指标,按它自己声明的口径,取服务端算出来的那个数。
//
// 和 `StatTile` 的分工是整条修复的核心:`StatTile` 答的是「把这个实体总结一下」,它靠猜——挑
// 第一个金额列加起来。这张卡答的是「这个 View 说它要的那个数是多少」,它不猜:`id` 是服务端
// 返回包里的键,`label` 是产品自己写的字,`aggregate` 和 `field` 是同一条声明的另两半。
//
// 数字不在这里算。`executeDeclaredQuery` 已经在**投影之后**算过了(它自己的注释:
// 「Projection precedes both returned records and measures, so aggregates cannot expose
// unreadable operands」),在客户端重算一遍会有两个后果:一是把一列这个角色读不到的数暴露成
// 一个总数,二是同一个口径出现两份实现——这个文件已经为此付过一次代价(`MetricTile` 手写的
// `total / records.length`)。所以这里只**读**。
//
// 口径印在数字底下,和 `MetricTile` 同一条规矩:一个读者分不清 sum 和 avg 的数字是不可信的。
function MeasureTile({ entity, queryId, measure }: {
  entity: string;
  queryId: string;
  measure: NonNullable<NonNullable<AppContract['queries']>[number]['measures']>[number];
}) {
  const {
    measures, fields, records, isPending, denied, failed, retry, scoped, scope, emptyNote,
  } = usePanelRecords(entity, queryId);
  const field = measure.field
    ? fields.find(candidate => candidate.name === measure.field)
    : undefined;
  const value = measures[measure.id];
  const entityLabel = CONTRACT.entities
    .find(candidate => candidate.name === entity)?.label ?? entity;
  // 同 `MetricTile` 的那两条空集合规矩,同样的理由。一个 `count` 的 0 是真话——没有记录就是
  // 0 条;而一个格式化成货币的 0 会被读成「已经算过的正式结果」,那是验收判过的
  // 「零值看起来像已经计算过的正式结果」。服务端对空集合的 sum/avg/min/max 一律给 0,所以
  // 这个判断必须在这一侧做:服务端给的 0 分不出「没有行」和「加起来是 0」。
  const figure = measure.aggregate === 'count'
    ? String(typeof value === 'number' ? value : records.length)
    : typeof value !== 'number' || records.length === 0
      ? '—'
      : formatFieldValue(value, { type: field?.type, currency: field?.currency });
  // 口径:哪个实体的哪一列做了什么运算,加上「这是被过滤过的那一份」。三样都来自声明。
  const arithmetic = measure.aggregate === 'count'
    ? COPY.counted
    : measure.aggregate === 'avg'
      ? COPY.average
      : measure.aggregate === 'min' || measure.aggregate === 'max'
        ? COPY.range
        : COPY.sum;
  const queryLabel = (CONTRACT.queries ?? []).find(candidate => candidate.id === queryId)?.label;
  const basis = [entityLabel, field?.label, arithmetic, queryLabel]
    .filter(Boolean).join(' · ');
  // 同 `MetricTile`:全是标题里已有的那一行不占瓦片的一行,改挂 `title`。
  const basisRestatesTheLabel = measure.aggregate === 'count' && !measure.field && !queryLabel;

  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'space-y-1')} data-declared-measure={measure.id} title={basis}>
      <p className={MICRO_LABEL}>{measure.label + windowSuffix(scoped, scope)}</p>
      {isPending ? (
        <LoadingLines lines={1} />
      ) : denied ? (
        <p data-read-denied={entity} className={BODY_MUTED}>{COPY.denied}</p>
      ) : failed ? (
        <LoadFailure compact onRetry={retry} />
      ) : (
        <p
          data-field-name={measure.field ?? `${entity}Count`}
          data-field-value={measure.field ?? `${entity}Count`}
          className={cn(FIGURE_LEAD, 'text-primary')}
        >
          {figure}
        </p>
      )}
      {basisRestatesTheLabel ? null : (
        <p className={cn(BODY_MUTED, 'text-xs')} data-metric-basis={measure.label}>{basis}</p>
      )}
      {!isPending && !denied && !failed && emptyNote ? (
        <p className={cn(BODY_MUTED, 'text-xs')} data-empty-month={entity}>{emptyNote}</p>
      ) : null}
    </div>
  );
}

function StatTile({ entity }: { entity: string }) {
  const {
    records, fields, isPending, denied, failed, retry, scoped, scope, emptyNote,
    undatedNote: undated,
  } = usePanelRecords(entity);
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  const Icon = entityIcon(label);
  const measure = headlineFieldOf(fields);
  const machine = lifecycleOf(entity);
  // The first declared state, with its own count. Which state is "open" is a judgment the
  // contract does not make; which state a record *enters* by is one it does — the machine
  // declares its states in the order work moves through them, the same reading
  // `entity-list-view` groups a queue by.
  const entryState = machine?.states[0];
  const entryCount = entryState
    ? records.filter(record => String(record[machine.field] ?? '') === entryState).length
    : 0;

  // The same refusal `CollectionSummary` makes, for the same reason and out of the same
  // file: this tile picks the first money column and adds it up, which on a catalogue
  // entity puts the sum of three plan prices under the entity's own name. A rate has a
  // range, not a total — see `measure-additivity.ts` for the corpus calibration.
  const aggregate = measure ? measureAggregate(measure, fields, records) : null;
  // The most recent thing that moved in this entity. `RecentUpdates` sorts on the same
  // field; here it is one number instead of five rows.
  const lastTouched = records.reduce(
    (latest, record) => Math.max(latest, Number(record.updatedAt ?? 0)), 0,
  );
  const headlineFigure = (() => {
    if (!measure) return null;
    const money = (value: number) => formatFieldValue(value, { type: measure.type, currency: measure.currency });
    if (aggregate === 'sum') {
      return money(records.reduce((total, record) => total + toNumber(record[measure.name]), 0));
    }
    if (aggregate === 'average') {
      const mean = measureAverage(records, measure.name);
      return mean === null ? money(0) : money(mean);
    }
    const range = measureRange(records, measure.name);
    if (!range) return money(0);
    return range.min === range.max ? money(range.min) : `${money(range.min)} – ${money(range.max)}`;
  })();

  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-2')}>
      <p className={cn('flex items-center gap-2', MICRO_LABEL)}>
        {Icon && <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />}
        {/* A figure needs to say what it counts. The entity's label alone is true of the
            record count and false of any sum, and there is no way to tell which one is on
            screen from the label. */}
        {(measure
          ? `${label} · ${measure.label ?? measure.name} · ${COPY[aggregate ?? 'sum']}`
          : label) + windowSuffix(scoped, scope)}
      </p>
      {isPending ? (
        <LoadingLines lines={1} />
      ) : denied ? (
        <p data-read-denied={entity} className={BODY_MUTED}>{COPY.denied}</p>
      ) : failed ? (
        <LoadFailure compact onRetry={retry} />
      ) : (
        <>
          <p
            data-field-name={measure?.name ?? `${entity}Count`}
            data-field-value={measure?.name ?? `${entity}Count`}
            className={cn(FIGURE_LEAD, 'text-primary')}
          >
            {measure && records.length > 0 ? headlineFigure : records.length}
          </p>
          {/* Content, not a command: the state's own label is a verb often enough
              (`启用`, `确认`) that a bare leaf carrying it reads as a control to the inert
              check, and the count inside the same element is what keeps it a statement. */}
          {/* One row, two facts: what the population is, and how old it is. A line of its
              own for the freshness would make every tile in all 416 packs four rows tall. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {machine && entryState && entryCount > 0 ? (
              <StatusChip state={entryState} states={machine.states} entity={entity} field={machine.field} count={entryCount} />
            ) : (
              <span className={BODY_MUTED}>{COPY.records(records.length)}</span>
            )}
            {/* A `<time>`, and not for tidiness. The browser collector's `inertAction`
                check reads leaf `span, div, p, small, strong` whose text *starts* with a
                command verb and is short — and 「更新于 此刻」 starts with 更新, so the
                first cut of this line shipped a finding reading
                `inertActionFailures::更新于 此刻` on the very first gate run. `<time>` is
                outside that selector for the same reason `<li>` is (see the StatusChip
                note above): a timestamp is content, not a control. `RecentUpdates` below
                already reached this and its relative times have always been `<time>`. */}
            {lastTouched > 0 && (
              <time dateTime={new Date(lastTouched).toISOString()} className={BODY_MUTED}>
                {COPY.freshness(relativeTime(lastTouched))}
              </time>
            )}
            {/* 同 `MetricTile`:被月份限定的 0 要说出自己为什么是 0。 */}
            {emptyNote ? (
              <span className={BODY_MUTED} data-empty-month={entity}>{emptyNote}</span>
            ) : null}
            {/* 而不属于任何月的那些行,月份箭头到不了 —— 这一档 `emptyNote` 不说话,因为
                瓦片读到的不是 0。见 `undatedNote`。契约没有 `metrics` 时落到的就是这张卡,
                416 个包里绝大多数是这一条路,所以两张瓦片必须一起接。 */}
            {undated ? (
              <span className={BODY_MUTED} data-undated-count={entity}>{undated}</span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

// One figure the pack asked for, drawn with the label it asked for.
//
// `StatTile` below answers a different question — "summarise this entity" — and it answers
// it by guessing: it picks the first money-or-number column and sums it. On a memorial
// portal that guess landed on `visitCount`, so the dashboard showed a bare `60` (the three
// seeded records' visits) under the entity's own name, and an acceptance review recorded it
// as 「疑似异常的『60』统计值」. It was not anomalous and it was not wrong — it was
// 「累计访问量」 with its label discarded, because the label lived in a `metrics` block the
// contract never carried.
//
// A metric names its own entity, so this tile is the only place a Dashboard reads records
// of an entity its View does not declare. That is the normal shape rather than the
// exception: every pack in the catalogue that declares metrics has at least one.
//
// 声明了 `measure` 的那一半不在这里算 —— 读服务端算好的那个数。
//
// 这是上一轮那条修复漏掉的一半。`MeasureTile` 上面写着「数字不在这里算……所以这里只**读**」,
// 而这张卡是同一个口径的第二份实现,用 `records` 手算。问题在于**它才是优先分支**:
// `dashboard-view` 的分岔是 `view.metrics` 有就走 `MetricTiles`,而 `metrics` 正是「这一页要
// 哪几个数字」最自然、也是既有的写法(语料里 88 个 View 在用)。于是一个照最自然写法写的作者
// 拿到的仍然是客户端算/猜出来的数:实测一台 行政成本 台账,标题写着 总花费 / 每月在职人数 /
// 人均月花费 的三张卡全印 `1`,差异页四张全印 `6`,每张底下都印着「· 计数 ·」。
//
// 判据只有一条:这条 metric 有没有指名一条声明的 measure(`metric.measure`,由投影按
// `queries[].measures[].id` 解析,解不出来就不给)。指名了就读 `measures[metric.measure]`,
// 和 `MeasureTile` 合流 —— 同一个键、同一个服务端包、同一个数。没指名就照旧走下面那条
// reduce/measureAverage 的路,那是向后兼容的一半:语料里 220 条 metric 一条 measure 都没指名。
// 反过来不成立 —— 指名了的不许再走算的路,否则两处实现就能对同一个口径给出两个数。
function MetricTile({ metric }: { metric: NonNullable<ViewContract['metrics']>[number] }) {
  const {
    measures, records, fields, isPending, denied, failed, retry, scoped, scope, emptyNote,
    undatedNote: undated,
  } = usePanelRecords(metric.entity, metric.query);
  const field = metric.field
    ? fields.find(candidate => candidate.name === metric.field)
    : undefined;
  // 服务端算好的那个数,当且仅当这条 metric 指名了它。`undefined` 有两种成因——没指名,或者
  // 这一次请求还没回来/被拒了——而下面那三个分支(isPending/denied/failed)已经把后者接住了。
  const declared = metric.measure ? measures[metric.measure] : undefined;
  // 这条 metric 声明的口径，读成字符串。
  //
  // `contract.ts` 是 `as const`，所以 `metric.aggregate` 的类型是**这一个产品**恰好写过的
  // 那几个字面量的并集：一份只写了 count 和 sum 的仪表盘把它窄化成 `'count' | 'sum'`。而下面
  // 那两条链要认全五个口径，于是 `=== 'min'` 被编译器读成「两个类型没有重叠」（TS2367），
  // typecheck 失败、build 停住，整条发布路被一份完全合法的载荷挡死 —— 实测一份六张 count/sum
  // 卡的产品，`verify` 直接 blocked，而页面本身没有任何问题。
  //
  // 窄化本身不是错的，错的是拿它当值判断：这里问的是「这条声明说了什么」，不是「这个产品的
  // 契约里出现过什么」。一个字符串比较认得全部五个词，也认得契约压根没写 aggregate 的那条。
  const aggregate: string = metric.aggregate ?? '';
  const total = records.reduce((sum, record) => sum + toNumber(record[metric.field ?? '']), 0);
  // The rows that carry this field, which is what an average is over.
  //
  // `total / records.length` divided by every row, and a row with no value for the field
  // entered the denominator as a zero it does not hold. `measureAverage` has stated the
  // other rule since it was written — "over the carriers and not over the page: a rating
  // absent on two of five rows is not two zeroes, and dividing by five would print a lower
  // average than any record holds" — and this tile is the second copy of the same
  // arithmetic, written out by hand and written wrong. The band under it and the tile over
  // it disagreed about the same column.
  //
  // Measured on a delivered 行政成本 console. A 24-row monthly ledger whose last six rows
  // are the source file's own blank placeholders for months that have not happened:
  //
  //     月均在职人数    32.75      ← 786 ÷ 24
  //     人均月花费      ¥167.33
  //
  // against 43.67 and ¥223.11 over the eighteen months that exist. The acceptance review
  // filed both as P0: 「空月份按 0 参与平均，指标含义错误」.
  const carriers = metric.field
    ? records.filter(record => toNumber(record[metric.field ?? '']) !== 0
      || (record[metric.field ?? ''] !== undefined && record[metric.field ?? ''] !== null
        && String(record[metric.field ?? '']).trim() !== '')).length
    : records.length;
  const mean = metric.field ? measureAverage(records, metric.field) : null;
  // 指名了 measure 的那条路,和 `MeasureTile` 逐字同规矩 —— 两张卡对同一条声明必须印同一个数,
  // 而做到这一点的办法是它们对空集合、对 count、对格式化都用同一套判断,不是各写一份。
  //
  // `count` 的 0 是真话(没有记录就是 0 条);而一个格式化成货币的 0 会被读成「已经算过的正式
  // 结果」—— 服务端对空集合的 sum/avg/min/max 一律给 0,分不出「没有行」和「加起来是 0」,
  // 所以这个判断只能在这一侧做。见 `MeasureTile` 上的同一段。
  const declaredFigure = () => (aggregate === 'count'
    ? String(typeof declared === 'number' ? declared : records.length)
    : typeof declared !== 'number' || records.length === 0
      ? '—'
      : formatFieldValue(declared, { type: field?.type, currency: field?.currency }));
  // `average` over no records is not 0 — it is a figure this product cannot state yet, and
  // printing 0 asserts something the data does not.
  const figure = metric.measure
    ? declaredFigure()
    : aggregate === 'count' || !metric.field
    // A count of nothing is 0 and asserts nothing false: there are no records, and that is
    // what the number says. The two branches below are the ones where 0 is a claim.
      ? String(records.length)
      : aggregate === 'average'
        ? (mean === null ? '—' : formatFieldValue(mean, { type: field?.type, currency: field?.currency }))
      // A sum over no rows is the same figure the `average` branch already refuses, and it
      // was printing it. Measured on the same console: a 预算与实际支出差异 page over an
      // entity the plan deliberately left `empty-state` — the request said 「如果存在业务
      // 诉求，但是没有实际数据，就显示空内容」 and the seeder correctly wrote none — drew
      //
      //     预算总额 ¥0   实际支出 ¥0   预算余额 ¥0   预算记录数 0
      //
      // four tiles a reader takes for a finished calculation over real budgets. The review
      // filed it as 「零值看起来像已经计算过的正式结果」, which is exactly what a currency
      // formatter does to an empty set. The record count beside it stays 0 and is true.
        : records.length === 0
          ? '—'
          : formatFieldValue(total, { type: field?.type, currency: field?.currency });

  // What this number *is*, spelled out under it.
  //
  // 帮助与文档 scored **0/4** on a delivered console — 「没有指标口径、公式和导入说明」 —
  // and the figure most in need of one is the declared metric: 「当月总花费」 is a label
  // somebody wrote, and nothing on the page said whether it summed a column, averaged one,
  // or counted rows, nor which column of which entity. A reader who cannot check the 口径
  // cannot trust the number, and every one of those three facts is already in the contract.
  //
  // Derived, never declared. A `definition` key on `metrics` would have been one more thing
  // for a payload to get wrong and one more thing to translate; the entity's label, the
  // field's label and the aggregate are what the tile already computes from.
  //
  // 指名了 measure 时,`!metric.field` 不再是「这是个计数」的证据 —— 一条声明的 sum 也可能
  // 没有 field(比如 `count` 之外的聚合落在服务端某个算出来的列上),而把它印成「计数」正是
  // 这条缺陷最刺眼的那一面:一张写着「预算总额合计」的卡底下印着「· 计数 ·」。声明在的时候,
  // 口径按声明的那个 aggregate 说,不按有没有 field 猜。
  //
  // `min`/`max` 与 `MeasureTile` 同印「区间」,而不是落进这条链尾的「合计」。两张卡读的是同一条
  // 声明,印两个不同的词就是这一族缺陷的下一次漂移 —— 上游 `declaredMetricMeasure` 曾把这两个
  // 词归一化成 `sum`,于是服务端取的最大值底下印着「合计」:数字对,口径撒谎。
  const arithmetic = aggregate === 'count' || (!metric.measure && !metric.field)
    ? COPY.counted
    : aggregate === 'average'
      ? COPY.average
      : aggregate === 'min' || aggregate === 'max'
        ? COPY.range
        : COPY.sum;
  const entityLabel = CONTRACT.entities
    .find(candidate => candidate.name === metric.entity)?.label ?? metric.entity;
  // …and what it was divided by, whenever that is not every row on the page.
  //
  // The correction above is invisible on its own: 43.67 and 32.75 are both plausible
  // numbers under the word 「平均」, and a reader who counts 24 records beside a mean over
  // 18 of them has no way to tell a fixed tile from a broken one. Said only when the two
  // differ — on the ordinary page where every row carries the column, this adds nothing.
  //
  // 不说给声明的那条:分母是这一侧算平均数时的自辩,而声明的平均数是服务端按它自己的规矩算的,
  // 在这里数一遍承载行只会印出一个与那个数字无关的分母。
  const denominator = !metric.measure && aggregate === 'average' && metric.field
    && carriers !== records.length
    ? COPY.carried(carriers, records.length)
    : null;
  // …and which rows, when the metric names a query.
  //
  // The number alone cannot say it. A tile headed 「待付供应商项」 reading 12 and the same
  // tile reading 3 look equally finished, and a delivered lab console shipped the first
  // one: the metric counted every supplier item while the list page beside it, filtered by
  // the `open-payables` query the same payload had already written, showed three. The
  // review filed 「工作台核心数字错误」. Now the filter is declarable — and the moment it is,
  // the 口径 line has to carry it, or a reader trusts a filtered figure as a total.
  //
  // The query's own label, not its id: `open-payables` is not something to print at a
  // reader. When the pack declared no label the id is all there is, and saying it is still
  // better than implying the count was over everything.
  const filter = metric.query ? (metric.queryLabel ?? metric.query) : null;
  const basis = [entityLabel, field?.label, arithmetic, filter, denominator]
    .filter(Boolean).join(' · ');

  // 「订单数」的瓦片底下印着「订单 · 计数」。标题里已经有实体、也已经有口径,这一行是把
  // 同一句话再说一遍 —— 一排四张卡就是四行这样的小字压在读数下面,而业界那套顶栏是
  // 「大号数字 + 一行小标签」,没有冗余副标题。
  //
  // 剪掉的只有「全是重复」的那一种:计数、没有指名列、没有过滤、没有分母。有列(营业额 ·
  // 订单 · 金额 · 合计)、有过滤、有分母的一个字不减 —— 那才是「帮助与文档 0/4」问的那半,
  // 一个读者查不出口径的数字是不可信的。被剪掉的那一行仍然挂在瓦片的 `title` 上。
  const basisRestatesTheLabel = arithmetic === COPY.counted && !metric.field && !filter && !denominator;

  // `data-declared-measure` 同 `MeasureTile` 的那一个,同一个理由:一个读者(和一个浏览器
  // 采集器)分不清「这个数字是声明出来的」和「这个数字是这一侧算出来的」,而这两件事的可信度
  // 不同。没指名 measure 的旧瓦片不长这个属性 —— 缺席也是一条真话。
  return (
    <div
      className={cn(SURFACE, SURFACE_PAD, 'space-y-1')}
      data-metric={metric.entity}
      title={basis}
      {...(metric.measure ? { 'data-declared-measure': metric.measure } : {})}
    >
      <p className={MICRO_LABEL}>{metric.label + windowSuffix(scoped, scope)}</p>
      {isPending ? (
        <LoadingLines lines={1} />
      ) : denied ? (
        <p data-read-denied={metric.entity} className={BODY_MUTED}>{COPY.denied}</p>
      ) : failed ? (
        <LoadFailure compact onRetry={retry} />
      ) : (
        <p
          data-field-name={metric.field ?? `${metric.entity}Count`}
          data-field-value={metric.field ?? `${metric.entity}Count`}
          className={cn(FIGURE_LEAD, 'text-primary')}
        >
          {figure}
        </p>
      )}
      {/* Under the figure, not over it: the number is what the tile is for and the 口径 is
          how to read it. Muted and small, because a reader who already knows what 当月总花费
          means should be able to skip it — and one who does not has it without asking. */}
      {basisRestatesTheLabel ? null : (
        <p className={cn(BODY_MUTED, 'text-xs')} data-metric-basis={metric.label}>
          {basis}
        </p>
      )}
      {/* 一个被月份限定的 `0` 旁边,为什么是 0。见 `emptyMonthNote`。 */}
      {!isPending && !denied && !failed && emptyNote ? (
        <p className={cn(BODY_MUTED, 'text-xs')} data-empty-month={metric.entity}>{emptyNote}</p>
      ) : null}
      {/* 不属于任何月的行:月份箭头到不了它们,所以瓦片自己要说。见 `undatedNote`。 */}
      {!isPending && !denied && !failed && undated ? (
        <p className={cn(BODY_MUTED, 'text-xs')} data-undated-count={metric.entity}>{undated}</p>
      ) : null}
    </div>
  );
}

// 一条读数带的列数,由它有几个读数决定 —— 不是由一个写死的 3 决定。
//
// 实测一份餐饮门店产物:契约声明了四个 metric,而这一格写死 `@4xl:grid-cols-3`,于是宽屏上
// 排成 3 + 1,第四张卡孤零零占满一整行 —— 一排本该被读成「同一层的四个读数」的块,画出来是
// 「三个读数,外加一个别的东西」。业界那套后台仪表盘的顶栏是 4–6 个并排的紧凑块,而并排的
// 前提是行里不留孤儿。
//
// 每一支都是完整字面量:Tailwind 从源码文本里提取候选类,拼出来的类名不会被编译。
// `@` 前缀读的是页面自己的 `@container`(见 `dashboard-view.tsx` 的 ViewRoot),不是视口 ——
// 这一页被侧栏和自己的内边距吃掉几百像素,两个数不是同一个数。
export function kpiBandColumns(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  if (count === 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-2 @3xl:grid-cols-3';
  if (count === 4) return 'grid-cols-2 @3xl:grid-cols-4';
  if (count === 5) return 'grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-5';
  return 'grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-6';
}

/** The declared figures, in the order the pack wrote them. */
export function MetricTiles({ metrics }: { metrics: NonNullable<ViewContract['metrics']> }) {
  if (metrics.length === 0) return null;
  return (
    <div className={cn('grid gap-3', kpiBandColumns(metrics.length))}>
      {metrics.map(metric => (
        <MetricTile
          key={`${metric.label}-${metric.entity}-${metric.field ?? ''}-${metric.query ?? ''}-${metric.measure ?? ''}`}
          metric={metric}
        />
      ))}
    </div>
  );
}

// 首屏那排数字。声明优先,猜列兜底。
//
// 这个组件此前只收 `entities`,而那正是缺陷所在:一个 View 手上明明有 `query`,里面明明写着
// 这一页要哪几个数字,而瓦片收不到它,于是只能按实体各挑一个金额列加起来。一份标题写着
// 「预算与实际差异对比」的页面因此整页没有一个差异数字——「差异」是 `measures` 里的一条声明,
// 而 `headlineFieldOf` 只会挑到第一个金额列。八条验收判据共用这一个根因。
//
// 两条路,判据是声明在不在,不是别的:
//
//   声明了   `query` 指向的查询写了 `measures` —— 一条一张卡,数字取服务端算好的那个,
//            口径按声明印。不再有第二次猜列。
//   没声明   照旧按实体汇总(`StatTile`)。这是向后兼容那一半:416 个包里绝大多数视图一条
//            `measures` 都没写,它们必须继续可用。反过来不成立——声明了的不许再走猜的路。
//
// 上限仍是四个,和 `MetricTiles` 是同一个数:一排读数超过四个就没有一个是重点。
export function SummaryTiles({ entities, query }: {
  entities: readonly string[];
  query?: string;
}) {
  const declared = declaredMeasuresFor(query);
  // 声明的指标算在这个 View 的主体实体上——`query` 自己的 `source` 就是那个实体,而 View 的
  // `entities[0]` 是同一个(`scaffold` 会拒掉引用了别处查询的 View)。
  const subject = entities[0];
  if (declared.length > 0 && query && subject) {
    return (
      <div className={cn('grid gap-3', kpiBandColumns(Math.min(declared.length, 4)))}>
        {declared.slice(0, 4).map(measure => (
          <MeasureTile key={measure.id} entity={subject} queryId={query} measure={measure} />
        ))}
      </div>
    );
  }
  const shown = entities.slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <div className={cn('grid gap-3', kpiBandColumns(shown.length))}>
      {shown.map(entity => <StatTile key={entity} entity={entity} />)}
    </div>
  );
}

// What the total is made of, when the entity says it is made of anything.
//
// 「各项人员月花费占比」 was one of four figures a cost console was asked for by name, and
// the delivered page had no share of anything on it: an acceptance review recorded 「没有
// 占比图」 beside 「没有趋势图」. The trend was a contract problem (a `text` month column —
// see `timelineFieldOf`); this one was not declarable at all.
//
// Nothing new has to be declared for it either. An entity that carries several
// per-category money columns *and* a grand total has already said it is a composition —
// that is the same reading `isGrandTotal` makes for the headline tile one screen up, used
// for the other half of the question. 饮料总价, 零食总价, 饮用水总价, 办公用品总计, 团建总价
// beside 总花费 is a composition; 预算总额 beside 已使用 is not, and draws nothing.
//
// Ranked bars rather than a pie. Seven slices of a donut are seven labels nobody can read
// at a glance and a legend to look each one up in; a ranked bar prints the category, the
// amount and the share on one line, sorts the biggest to the top, and needs no colour to
// be legible — which is also what keeps it readable for a reader who cannot tell the
// slices apart by hue.
export function CompositionCard({ entity }: { entity: string }) {
  const { records, fields, isPending, denied, scoped, scope } = usePanelRecords(entity);
  const composition = compositionOf(
    fields,
    field => MONEY_TYPES.has(String(field.type ?? '').toLowerCase()),
  );
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  // Silent rather than empty, the same rule every panel in this file follows: the tile band
  // above already says 无权查看 once for this entity, and an entity with no composition has
  // nothing to be wrong about.
  if (!composition || denied) return null;
  const rows = composition.parts
    .map(field => ({ field, value: measureTotal(records, field.name) }))
    .filter(row => row.value > 0)
    .sort((a, b) => b.value - a.value);
  const whole = rows.reduce((sum, row) => sum + row.value, 0);
  // The denominator is the parts that are drawn, never the grand-total column: the two do
  // not have to agree — a total may include something no category column carries — and a
  // list of shares that does not add to 100% is read as an arithmetic error rather than as
  // the missing category it actually is.
  if (isPending || rows.length < 2 || whole <= 0) return null;
  // 同一页上的两个总数，不相等，而且谁都没提这件事。
  //
  // 上面那段说清了**分母**为什么是分项之和：一列加不到 100% 的占比会被读成算错了，而不是被
  // 读成缺了一个类目。那条推理不动。缺的是另一半——这张卡印着「合计 ¥217,899」，而同一页
  // 首页的瓦片按这个实体自己的总计列印着「¥217,895」，差 4 块，两个数字都没有说明自己是谁。
  // 验收的原话：「不能静默展示两个总数」。
  //
  // 措辞是中立的，因为数据分不出这两种情况：总计里可能含有没有分项列的类目（本文件自己上面
  // 那段就是这么说的），也可能源数据本身对不上（被报出来的这一份是后者：四个月的分类合计各
  // 多 1 块）。把两个数都写出来、说它们不一致，两种情况下都是真话，而沉默在两种情况下都不是。
  //
  // 阈值是绝对值 0.5：报出来的差额是 ¥4 / ¥217,895 = 0.0018%，任何相对阈值都会把它藏掉；
  // 而浮点累加误差在这个量级上是 1e-9。
  const declaredTotal = measureTotal(records, composition.total.name);
  const disagreement = Math.abs(declaredTotal - whole) >= 0.5
    ? formatFieldValue(declaredTotal, { type: composition.total.type, currency: composition.total.currency })
    : null;
  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'space-y-3')} data-composition={entity}>
      <div>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.composition}`}</h2>
        <p className={BODY_MUTED}>
          {`${COPY.sum} ${formatFieldValue(whole, { type: composition.total.type, currency: composition.total.currency })}`
            + windowSuffix(scoped, scope)}
        </p>
        {disagreement && (
          <p
            className={cn(BODY_MUTED, 'text-xs')}
            data-total-disagreement={entity}
            title={COPY.disagreesWhy}
          >
            {COPY.disagrees(disagreement)}
          </p>
        )}
      </div>
      <ul className="space-y-2">
        {rows.map(row => {
          const share = row.value / whole;
          return (
            <li key={row.field.name} className="space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                {/* 类别名不省略。
                    
                    这里是 `truncate`,而窄视口下它省略掉的是这一行的**身份** —— 一份交付的
                    控制台被验收记成「图表图例截断」「管理移动图例出现省略」:390px 上一串中文
                    类别名被切成「客户服务收…」,读者看得见份额却不知道是谁的份额。同一条在这
                    个仓库已经判过一次(见 `month-scope` 那条把日历格里的条目画成 `truncate`
                    的 `<p>`)。
                    
                    换行,不是缩小字号也不是加 `title`:数字那半是 `shrink-0`,标签拿到的宽度
                    本来就不够,而一个 tooltip 在触屏上打不开。`min-w-0` 留着 —— 它让这个
                    flex 项能收窄到内容以下,那正是换行需要的。 */}
                <span className="min-w-0 break-words">{row.field.label ?? row.field.name}</span>
                {/* The amount and the share on the same line as the category, because the
                    bar below is the comparison and these two are the fact. `tabular-nums`
                    so the column of figures does not jitter between rows. */}
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {`${formatFieldValue(row.value, { type: row.field.type, currency: row.field.currency })} · `}
                  {`${(share * 100).toFixed(1)}%`}
                </span>
              </div>
              {/* `aria-hidden`, because the line above already states the share in words —
                  a second announcement of the same number is noise on a screen reader. */}
              <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(share * 100, 1)}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The lifecycle this entity declares, as a share of its records.
 *
 * A ToB home page had one chart on it and drew it only for `entities[0]` — so a console
 * whose first entity is 部门 (no date column) rendered no chart at all: tiles, status
 * chips, a month grid, and 69% of the fold empty. The complaint it came back as was
 * 「页面没有图片、图标或 canvas，看起来很空洞」, and the honest half of that is this one:
 * the page had a real distribution on it and drew it as text.
 *
 * Nothing here is invented. The states are the ones the contract declares, the counts are
 * the records the acting role may read, and the colours are `categoricalStyle`'s — the
 * same hue this state already wears on the table, the board and the detail panel, so the
 * ring and the chips beside it are read as one thing rather than two palettes.
 *
 * Silent when it would assert something it does not know: no lifecycle, one state in use
 * (a ring of one is a circle, not a distribution), or a role that may not read the rows.
 */
export function LifecycleBreakdown({ entity }: { entity: string }) {
  const { records, isPending, denied, scoped, scope } = usePanelRecords(entity);
  const machine = CONTRACT.stateMachines.find(
    candidate => candidate.entity === entity && candidate.lifecycle,
  ) ?? null;
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  const states = machine?.states ?? [];
  // 状态的名字，不是它的存储值。
  //
  // 这张环形图是产品里唯一一处把 `machine.states` 直接印出来的地方 —— 每一个别的表面
  // （列表的状态筛选、批量按钮、卡片上的 chip、详情页的流转按钮）都走 `stateLabel`。契约里
  // 那三个值是 slug：一份销售状态机声明 `onSale / offSale / soldOut`，页面上到处写着
  // 「销售开启 / 销售关闭 / 已售罄」，只有这张卡的图例、悬浮提示和读屏文本印着英文标识符。
  // 读者因此在同一屏上读到同一件事的两套词，而两套里有一套不是给他看的。
  const slices = states
    .map((state, index) => ({
      state,
      name: stateLabel(state),
      index,
      value: records.filter(record => String(record[machine!.field] ?? '') === state).length,
    }))
    .filter(slice => slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (denied || !machine || states.length < 2) return null;
  // Two occupied states or nothing: a single-slice ring says 100% of something the reader
  // can already see in one chip, and it says it in a shape that promises a comparison.
  if (!isPending && (slices.length < 2 || total === 0)) return null;
  const config = Object.fromEntries(slices.map(slice => [
    slice.state, { label: slice.name, color: `var(--chart-${(slice.index % 5) + 1})` },
  ])) satisfies ChartConfig;
  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-4')} data-lifecycle-breakdown={entity}>
      <div>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.breakdown}`}</h2>
        <p className={BODY_MUTED}>
          {`${machine.fieldLabel ?? machine.field} · ${COPY.records(total)}${windowSuffix(scoped, scope)}`}
        </p>
      </div>
      {isPending ? <LoadingLines lines={4} /> : (
        <div className="flex flex-wrap items-center gap-6">
          <ChartContainer
            config={config}
            className="aspect-square h-[11rem] w-[11rem] shrink-0"
            role="img"
            aria-label={chartAccessibleText(
              `${label} · ${COPY.breakdown}`,
              slices.map(slice => ({ label: slice.name, value: slice.value })),
              value => String(value),
            )}
          >
            {/* A ring rather than a full pie: the hole is where the total goes, and a
                reader comparing four states wants the figure without a legend round trip. */}
            <PieChart>
              <ChartTooltip content={<ChartTooltipContent nameKey="state" />} />
              <Pie data={slices} dataKey="value" nameKey="state" innerRadius="58%" outerRadius="88%" paddingAngle={2}>
                {slices.map(slice => (
                  <Cell
                    key={slice.state}
                    fill={`var(--chart-${(slice.index % 5) + 1})`}
                    stroke="var(--card)"
                  />
                ))}
              </Pie>
            </PieChart>
          </ChartContainer>
          <ul className="min-w-0 flex-1 space-y-2">
            {slices.map(slice => (
              <li key={slice.state} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  {/* The ring's own hue at full strength, not `categoricalStyle`'s. That
                      function mixes 16% of the hue into the card because it dresses a chip
                      with text on it; a 10px dot of the same mix is off-white, and the
                      legend came back unreadable beside the ring it is a legend for. Same
                      index, same `--chart-N`, so the two still agree. */}
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: `var(--chart-${(slice.index % 5) + 1})` }}
                  />
                  <span className="min-w-0 truncate">{slice.name}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {`${slice.value} · ${((slice.value / total) * 100).toFixed(0)}%`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function TrendCard({ entity }: { entity: string }) {
  const {
    records, unscopedRecords, fields, isPending, denied, failed, retry,
  } = usePanelRecords(entity);
  // Scoped like every other panel, and the caption below already prints the span the
  // buckets actually cover — so a month with two records reads as a two-day span rather
  // than as the whole year the entity holds.
  // `timelineFieldOf`, not a second `fields.find` of its own: the two have to name the same
  // column or the trend plots a month the tiles did not count. They agreed while both were
  // one line; the moment that function learned that a settings aggregate has no timeline,
  // a private copy here would have kept plotting 桌台与区域 by 锁定日期 against tiles that no
  // longer counted it. One definition is what keeps them honest — month-scope.test.mjs
  // asserts this call rather than the shape of either body. It is also what puts a trend on
  // an entity whose period is a `text` month: 「人均月花费和趋势」 was asked for by name,
  // and the card that draws it refused because the contract typed 月份 as text.
  const dateField = timelineFieldOf(entity, records);
  // …with one exception, and it is the case this card was added for.
  //
  // When the timeline column is a `text` month (「2026年8月」, read by `isPeriodColumn`) the
  // month window and the series have the *same granularity*: scoping to one month leaves at
  // most one bucket, so the trend is a single dot no matter how much history the entity
  // holds. Measured on an admin console whose request opened with 「重点展示总花费、每月在职
  // 人数和人均月花费和趋势」: 12 monthly rows in the database, 12 distinct months, and the
  // card drew one point — the one requirement it exists to answer, refused by the scope.
  //
  // A date column is not affected: days inside a month are finer than the window, so the
  // scoped slice still has a shape, and scoping it is what makes the trend agree with the
  // tiles above it. The caption below prints the span the buckets actually cover either way,
  // so an unscoped series says so rather than pretending to be the month.
  const monthGranularTimeline = dateField !== undefined
    && isPeriodColumn(unscopedRecords, dateField.name);
  const trendRecords = monthGranularTimeline ? unscopedRecords : records;
  const measure = measureFieldOf(fields);
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  const series = dateField ? bucketsFor(trendRecords, dateField.name, measure) : null;
  const buckets = series?.buckets ?? null;
  const config = {
    value: { label: measure?.label ?? COPY.count, color: 'var(--chart-1)' },
  } satisfies ChartConfig;

  // Silent, because the tile band above already says 无权查看 for this same entity once.
  // Three cards repeating it is noise; a chart of records nobody may read is nothing.
  if (denied) return null;
  // Before the refusal below, not after it: a failed request leaves `records` empty, which
  // leaves `buckets` null, which used to return null here — so the card simply vanished and
  // the page read as one that had never had a trend on it.
  if (failed) {
    return (
      <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-3')}>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.trend}`}</h2>
        <LoadFailure compact onRetry={retry} />
      </div>
    );
  }
  // Refused rather than drawn flat. A card reading 「走势」 over one column is a claim the
  // data does not support, and the reader cannot tell it apart from a real trend that
  // happens to be flat.
  if (!isPending && !buckets) return null;

  const total = (buckets ?? []).reduce((sum, bucket) => sum + bucket.value, 0);
  // The window the figure is a total of. Recharts drops a tick that would collide with
  // its neighbour, and the first one went missing on the real run — so the range is said
  // once in words rather than left to whichever ticks survive.
  const span = buckets && buckets.length > 0
    ? `${buckets[0].label} – ${buckets[buckets.length - 1].label}`
    : '';
  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-4')}>
      <div>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.trend}`}</h2>
        <p data-field-value={dateField?.name} className={BODY_MUTED}>
          {[dateField?.label, span].filter(Boolean).join(' · ')}
        </p>
      </div>
      {isPending ? <LoadingLines lines={4} /> : (
        <>
          <p className={FIGURE_LEAD}>
            {measure ? formatFieldValue(total, { type: measure.type, currency: measure.currency }) : total}
          </p>
          {/* Columns, not an area. The measure is a tally *per period*, and an area
              interpolates between the tallies — a `monotone` curve over daily counts of
              1 draws 1.4 tasks on a day nobody planned one. A column also lets a period
              with no records read as the empty slot it is, where the area drew straight
              through it. */}
          {/* 一个有名字的图形,外加一句读得出来的等价数据 —— 见 `chartAccessibleText`。
              `role="img"` 让读屏把整块 SVG 当一个对象念它的名字,而不是逐个念路径。 */}
          <ChartContainer
            config={config}
            className="max-h-[16rem] min-h-[10rem] w-full"
            role="img"
            aria-label={chartAccessibleText(
              `${label} · ${COPY.trend}`, buckets ?? [], value => String(value),
            )}
          >
            <BarChart data={buckets ? [...buckets] : []} margin={{ left: 8, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
              {/* Without this the card carried no number at all: the old plot had no Y
                  axis and no tooltip, so a flat series was unreadable in the strict
                  sense — nothing on screen said what it was flat *at*. `allowDecimals`
                  is off for a count, whose old gridlines sat at 0.5 and 1.5 records. */}
              <YAxis
                tickLine={false}
                axisLine={false}
                width={48}
                allowDecimals={!series?.integral}
                tickFormatter={compactTick}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="value" fill="var(--color-value)" radius={4} maxBarSize={48} />
            </BarChart>
          </ChartContainer>
        </>
      )}
    </div>
  );
}

// Relative time in the product's own language, from the record's own `updatedAt`.
const relativeTime = (() => {
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000],
  ];
  let formatter: Intl.RelativeTimeFormat | null = null;
  try {
    formatter = new Intl.RelativeTimeFormat(CONTRACT.locale || undefined, { numeric: 'auto' });
  } catch {
    formatter = null;
  }
  return (at: number) => {
    if (!formatter || !Number.isFinite(at)) return '';
    const elapsed = at - Date.now();
    for (const [unit, ms] of units) {
      if (Math.abs(elapsed) >= ms) return formatter.format(Math.round(elapsed / ms), unit);
    }
    return formatter.format(0, 'minute');
  };
})();

export function RecentUpdates({ entity, viewId }: { entity: string; viewId: string }) {
  const { records: all, fields, isPending, denied, failed, retry } = usePanelRecords(entity);
  const { role, loading, visibleViewIds } = useActor();
  // The line under the figure names records, so it takes the display field.
  const primary = displayFieldOf(entity, fields);
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  // Not `CONTRACT.views.find(view => view.entities.includes(entity))`, which on a
  // Dashboard is usually the Dashboard: a composite home page names its own primary
  // entity, so the first match was this page and the link pointed at itself. See
  // `view-destinations.ts` for the other two conditions and why `ViewLink` cannot check
  // them for us.
  //
  // `loading` suppresses the link rather than resolving it optimistically: `useActor`
  // reports the contract's default role until the server answers, and offering a
  // destination on that basis is how a role gets a link to a page it will be refused.
  const listView = loading ? null : recordExitView(CONTRACT.views, {
    entity,
    currentViewId: viewId,
    kindOf: candidate => CANONICAL_KIND[candidate],
    reaches: candidate =>
      viewReachableBy(candidate, role, navigationRolesFor(candidate), visibleViewIds),
  });
  const recent = [...all]
    .sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0))
    .slice(0, 5);
  // 一行里除了编号还欠的两件事。
  //
  // 交付的 HR 首页这块只印 `JA-0001` 加一个相对时间,验收的原话是「不说明人物、动作与操作者」。
  // 操作者确实给不了 —— 见本文件开头:`manus_audit` 没有读路径,写个名字就是编的。
  // 但**这条记录是关于谁的**和**它现在停在哪一步**,两样都在手上:关系字段可能存目标
  // 的行 id 或标识串,交给 FieldValue 复用页面已有的名称索引及加载状态;状态来自声明的生命周期。
  //
  // 取第一个声明的关系字段,不挑不猜 —— 与 `record-table` 排列式列用的是同一个顺序,
  // 也就是契约自己写下的顺序。实体没有关系字段、或没有生命周期,就少印一样,不编。
  const machine = lifecycleOf(entity);
  const subject = fields
    .find(candidate => String(candidate.type ?? '').toLowerCase() === 'relation');
  // 状态那一半要经过契约自己的说法,不能直接印存下来的值。
  //
  // 存的是 slug —— `published`、`in_review`。一份交付的中葡双语纪念馆在这一行印出 `published`,
  // 而整个界面里再没有第二个英文词,验收记为「状态文案稍显内部化」。`stateLabel` 正是表格的状态
  // 胶囊和详情弹窗的步进器已经在用的那一次解析,三处走同一条路,才不会对「这个状态叫什么」给出
  // 三种答案。空值仍然是空值:`stateLabel('')` 会把一个没有状态的记录印成一段假文字。
  //
  // `optionLabel` 而不是 `stateLabel`:实体和字段在这一行都在手上,而 `records.ts` 对这两个
  // 函数的分工写得很明白 —— 「a caller that *does* know the entity and field should call
  // `optionLabel`, because a pack's own copy outranks this table」。差别只在一个产品给自己
  // 的状态声明了 `optionLabels` 时才看得见:通用词表把 `published` 读成词表里的那个词,
  // 而产品可能管它叫「已公开」。声明缺席时 `optionLabel` 自己就落回 `stateLabel`,所以这不是
  // 多一条路,是把已经存在的那条路走完。
  const stateOf = (record: DomainRecord) => {
    if (!machine) return '';
    const stored = String(record[machine.field] ?? '').trim();
    return stored ? optionLabel(entity, machine.field, stored) : '';
  };
  const contextOf = (record: DomainRecord) => {
    const value = subject ? String(record[subject.name] ?? '').trim() : '';
    const state = stateOf(record);
    if (!value && !state) return null;
    return <>
      {value && subject ? <>
        <FieldValue field={subject} value={value} />
        {state ? ' · ' : ''}
      </> : null}
      {state}
    </>;
  };
  // Same two branches as `TrendCard`, and the failure one has to come first for the same
  // reason: a failed read is an empty list, and the line below turns an empty list into a
  // card that was never there.
  if (denied) return null;
  if (failed) {
    return (
      <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-3')}>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.updates}`}</h2>
        <LoadFailure compact onRetry={retry} />
      </div>
    );
  }
  if (!isPending && recent.length === 0) return null;
  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'flex flex-col gap-4')}>
      <div>
        <h2 className={TITLE_CARD}>{`${label} · ${COPY.updates}`}</h2>
        <p className={BODY_MUTED}>{COPY.updatesHint}</p>
      </div>
      {isPending ? <LoadingLines lines={4} /> : (
        <ul className="divide-y divide-border">
          {recent.map(record => {
            const context = contextOf(record);
            return (
            <li key={record.id} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1 truncate">
                <span data-field-value={primary?.name}>
                  {formatFieldValue(record[primary?.name ?? 'id'], { type: primary?.type })}
                </span>
                {/* `ms-2` puts a gap on the screen and nothing in the text. Read the line
                    back as a string -- which is what an acceptance reviewer does, and what
                    a screen reader announces -- and the name ran straight into the state:
                    the same portal was filed for a visible 「Joãopublished」. The separator
                    is the one the heading above and `contextOf` itself already use, so a
                    row with a subject *and* a state reads as one list rather than two
                    joining rules. */}
                {context ? (
                  <span className={cn(BODY_MUTED, 'ms-2')} data-record-context={record.id}>
                    {'· '}{context}
                  </span>
                ) : null}
              </span>
              <time className={cn('shrink-0 tabular-nums', BODY_MUTED)}>
                {relativeTime(Number(record.updatedAt ?? 0))}
              </time>
            </li>
            );
          })}
        </ul>
      )}
      {/* The way out of a five-row teaser, and absent when this product has nowhere
          honest to point — a link is owed the rest of the records, not a page that
          aggregates them away or the page it is already on. */}
      {listView && (
        <ViewLink
          to={listView.id}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {listView.title}
        </ViewLink>
      )}
    </div>
  );
}
