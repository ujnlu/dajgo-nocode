// 审计查询 —— 记录审计(`manus_audit`)与安全审计(`manus_security_audit`)归并成一张表,按
// 来源/实体/操作/操作人/时间筛,游标翻页,整份导出 CSV。
//
// 导出走 Express 路由 `/api/audit/export.csv` 而不是 tRPC:那条过程会把整份 CSV 装进一次
// JSON 答复(再经 superjson 编一遍)带进浏览器内存,而路由是流式写出的,而且浏览器自己
// 就会把它存成文件。**筛选条件要跟着一起走**,否则导出的是全量,和屏幕上看到的不是一回事。
// 鉴权靠登录时种下的 `manus_eval_session` cookie —— 普通导航会带上它。
import { useState, type JSX } from 'react';
import { Download, Filter, RotateCcw } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { CONTRACT } from './contract-i18n';
import {
  BODY_MUTED, FOCUS_RING, QUIET_ACTION, SECONDARY_ACTION, STATUS_CHIP, SURFACE, TABLE_HEAD_ROW, TITLE_SECTION,
} from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ zh: '审计日志', en: 'Audit log', 'zh-TW': '稽核紀錄', ja: '監査ログ', ko: '감사 로그', pt: 'Registro de auditoria', es: 'Registro de auditoría', fr: 'Journal d’audit', de: 'Audit-Protokoll', it: 'Registro di controllo', ru: 'Журнал аудита', pl: 'Dziennik audytu', ar: 'سجل التدقيق', tr: 'Denetim günlüğü', in: 'Log audit' }),
  intro: pick({ zh: '谁在什么时候动了哪条记录,以及登录、改口令这类安全事件。可以按条件筛选并整份导出。', en: 'Who touched which record and when, plus security events such as sign-ins and password changes. Filter it and export the whole result.', 'zh-TW': '誰在什麼時候動了哪筆記錄,以及登入、改口令這類安全事件。可以依條件篩選並整份匯出。', ja: '誰がいつどのレコードを操作したか、そしてサインインやパスワード変更などのセキュリティ事象。絞り込んでまとめて書き出せます。', ko: '누가 언제 어떤 레코드를 다뤘는지, 그리고 로그인·비밀번호 변경 같은 보안 사건. 조건으로 거르고 전부 내보낼 수 있습니다.', pt: 'Quem mexeu em qual registro e quando, além de eventos de segurança como acessos e trocas de senha. Filtre e exporte o resultado inteiro.', es: 'Quién tocó qué registro y cuándo, además de eventos de seguridad como accesos y cambios de contraseña. Filtra y exporta todo el resultado.', fr: 'Qui a touché quel enregistrement et quand, ainsi que les événements de sécurité comme les connexions et changements de mot de passe. Filtrez et exportez l’ensemble.', de: 'Wer wann welchen Datensatz angefasst hat, dazu Sicherheitsereignisse wie Anmeldungen und Passwortwechsel. Filtern und vollständig exportieren.', it: 'Chi ha toccato quale record e quando, più eventi di sicurezza come accessi e cambi password. Filtra ed esporta l’intero risultato.', ru: 'Кто и когда изменил запись, а также события безопасности — входы и смены паролей. Отфильтруйте и выгрузите весь результат.', pl: 'Kto i kiedy dotknął którego rekordu oraz zdarzenia bezpieczeństwa: logowania i zmiany haseł. Filtruj i wyeksportuj cały wynik.', ar: 'من عدّل أي سجل ومتى، إضافة إلى أحداث الأمان مثل تسجيل الدخول وتغيير كلمة المرور. رشّح النتيجة وصدّرها كاملة.', tr: 'Hangi kaydı kimin ne zaman değiştirdiği ve oturum açma, parola değişimi gibi güvenlik olayları. Süzün ve tüm sonucu dışa aktarın.', in: 'Siapa menyentuh catatan mana dan kapan, ditambah peristiwa keamanan seperti masuk dan ganti kata sandi. Saring dan ekspor seluruh hasilnya.' }),
  source: pick({ zh: '来源', en: 'Source', 'zh-TW': '來源', ja: '由来', ko: '출처', pt: 'Origem', es: 'Origen', fr: 'Origine', de: 'Herkunft', it: 'Origine', ru: 'Источник', pl: 'Źródło', ar: 'المصدر', tr: 'Kaynak', in: 'Sumber' }),
  sourceAll: pick({ zh: '全部', en: 'All', 'zh-TW': '全部', ja: 'すべて', ko: '전체', pt: 'Todas', es: 'Todas', fr: 'Toutes', de: 'Alle', it: 'Tutte', ru: 'Все', pl: 'Wszystkie', ar: 'الكل', tr: 'Tümü', in: 'Semua' }),
  sourceRecords: pick({ zh: '记录', en: 'Records', 'zh-TW': '記錄', ja: 'レコード', ko: '레코드', pt: 'Registros', es: 'Registros', fr: 'Enregistrements', de: 'Datensätze', it: 'Record', ru: 'Записи', pl: 'Rekordy', ar: 'السجلات', tr: 'Kayıtlar', in: 'Catatan' }),
  sourceSecurity: pick({ zh: '安全', en: 'Security', 'zh-TW': '安全', ja: 'セキュリティ', ko: '보안', pt: 'Segurança', es: 'Seguridad', fr: 'Sécurité', de: 'Sicherheit', it: 'Sicurezza', ru: 'Безопасность', pl: 'Bezpieczeństwo', ar: 'الأمان', tr: 'Güvenlik', in: 'Keamanan' }),
  entity: pick({ zh: '实体', en: 'Entity', 'zh-TW': '實體', ja: 'エンティティ', ko: '엔티티', pt: 'Entidade', es: 'Entidad', fr: 'Entité', de: 'Entität', it: 'Entità', ru: 'Сущность', pl: 'Encja', ar: 'الكيان', tr: 'Varlık', in: 'Entitas' }),
  action: pick({ zh: '操作', en: 'Action', 'zh-TW': '操作', ja: '操作', ko: '작업', pt: 'Ação', es: 'Acción', fr: 'Action', de: 'Aktion', it: 'Azione', ru: 'Действие', pl: 'Działanie', ar: 'الإجراء', tr: 'İşlem', in: 'Tindakan' }),
  actor: pick({ zh: '操作人', en: 'Actor', 'zh-TW': '操作人', ja: '実行者', ko: '실행자', pt: 'Autor', es: 'Autor', fr: 'Auteur', de: 'Akteur', it: 'Autore', ru: 'Исполнитель', pl: 'Wykonawca', ar: 'المنفّذ', tr: 'İşlemi yapan', in: 'Pelaku' }),
  any: pick({ zh: '不限', en: 'Any', 'zh-TW': '不限', ja: '指定なし', ko: '제한 없음', pt: 'Qualquer', es: 'Cualquiera', fr: 'Indifférent', de: 'Beliebig', it: 'Qualsiasi', ru: 'Любой', pl: 'Dowolny', ar: 'أي', tr: 'Herhangi', in: 'Apa saja' }),
  from: pick({ zh: '起始日期', en: 'From', 'zh-TW': '起始日期', ja: '開始日', ko: '시작일', pt: 'De', es: 'Desde', fr: 'Du', de: 'Von', it: 'Da', ru: 'С', pl: 'Od', ar: 'من', tr: 'Başlangıç', in: 'Dari' }),
  to: pick({ zh: '结束日期', en: 'To', 'zh-TW': '結束日期', ja: '終了日', ko: '종료일', pt: 'Até', es: 'Hasta', fr: 'Au', de: 'Bis', it: 'A', ru: 'По', pl: 'Do', ar: 'إلى', tr: 'Bitiş', in: 'Sampai' }),
  apply: pick({ zh: '筛选', en: 'Filter', 'zh-TW': '篩選', ja: '絞り込む', ko: '거르기', pt: 'Filtrar', es: 'Filtrar', fr: 'Filtrer', de: 'Filtern', it: 'Filtra', ru: 'Отфильтровать', pl: 'Filtruj', ar: 'ترشيح', tr: 'Süz', in: 'Saring' }),
  reset: pick({ zh: '清空条件', en: 'Clear', 'zh-TW': '清空條件', ja: '条件をクリア', ko: '조건 지우기', pt: 'Limpar', es: 'Limpiar', fr: 'Effacer', de: 'Zurücksetzen', it: 'Azzera', ru: 'Сбросить', pl: 'Wyczyść', ar: 'مسح', tr: 'Temizle', in: 'Bersihkan' }),
  exportCsv: pick({ zh: '导出 CSV', en: 'Export CSV', 'zh-TW': '匯出 CSV', ja: 'CSV を書き出す', ko: 'CSV 내보내기', pt: 'Exportar CSV', es: 'Exportar CSV', fr: 'Exporter en CSV', de: 'CSV exportieren', it: 'Esporta CSV', ru: 'Выгрузить CSV', pl: 'Eksportuj CSV', ar: 'تصدير CSV', tr: 'CSV dışa aktar', in: 'Ekspor CSV' }),
  time: pick({ zh: '时间', en: 'Time', 'zh-TW': '時間', ja: '時刻', ko: '시각', pt: 'Hora', es: 'Hora', fr: 'Heure', de: 'Zeit', it: 'Ora', ru: 'Время', pl: 'Czas', ar: 'الوقت', tr: 'Zaman', in: 'Waktu' }),
  record: pick({ zh: '记录', en: 'Record', 'zh-TW': '記錄', ja: 'レコード', ko: '레코드', pt: 'Registro', es: 'Registro', fr: 'Enregistrement', de: 'Datensatz', it: 'Record', ru: 'Запись', pl: 'Rekord', ar: 'السجل', tr: 'Kayıt', in: 'Catatan' }),
  detail: pick({ zh: '详情', en: 'Detail', 'zh-TW': '詳情', ja: '詳細', ko: '상세', pt: 'Detalhe', es: 'Detalle', fr: 'Détail', de: 'Detail', it: 'Dettaglio', ru: 'Детали', pl: 'Szczegóły', ar: 'التفاصيل', tr: 'Ayrıntı', in: 'Rincian' }),
  older: pick({ zh: '更早', en: 'Older', 'zh-TW': '更早', ja: '古い', ko: '이전', pt: 'Mais antigos', es: 'Más antiguos', fr: 'Plus anciens', de: 'Ältere', it: 'Più vecchi', ru: 'Раньше', pl: 'Starsze', ar: 'أقدم', tr: 'Daha eski', in: 'Lebih lama' }),
  newer: pick({ zh: '更新', en: 'Newer', 'zh-TW': '更新', ja: '新しい', ko: '이후', pt: 'Mais recentes', es: 'Más recientes', fr: 'Plus récents', de: 'Neuere', it: 'Più recenti', ru: 'Позже', pl: 'Nowsze', ar: 'أحدث', tr: 'Daha yeni', in: 'Lebih baru' }),
  empty: pick({ zh: '这些条件下没有审计记录。', en: 'No audit entries match these filters.', 'zh-TW': '這些條件下沒有稽核紀錄。', ja: 'この条件に合う監査記録はありません。', ko: '이 조건에 맞는 감사 기록이 없습니다.', pt: 'Nenhum registro de auditoria corresponde a estes filtros.', es: 'Ningún registro de auditoría coincide con estos filtros.', fr: 'Aucune entrée d’audit ne correspond à ces filtres.', de: 'Keine Audit-Einträge passen zu diesen Filtern.', it: 'Nessuna voce di audit corrisponde a questi filtri.', ru: 'Под эти условия записей аудита нет.', pl: 'Żaden wpis audytu nie pasuje do tych filtrów.', ar: 'لا توجد قيود تدقيق تطابق هذه المرشّحات.', tr: 'Bu süzgeçlere uyan denetim kaydı yok.', in: 'Tidak ada entri audit yang cocok dengan saringan ini.' }),
};

type AuditRow = {
  id: string; source: 'records' | 'security'; entity: string; recordId: string;
  action: string; actorId: string; at: number; detail: string;
};
type Facets = { entities: string[]; actions: string[]; actors: string[] };
type Filter = { source: 'records' | 'security' | 'all'; entity: string; action: string; actorId: string; from: string; to: string };

const BLANK: Filter = { source: 'all', entity: '', action: '', actorId: '', from: '', to: '' };

function startOf(day: string): number | undefined {
  if (!day) return undefined;
  const value = new Date(`${day}T00:00:00`).getTime();
  return Number.isFinite(value) ? value : undefined;
}
function endOf(day: string): number | undefined {
  if (!day) return undefined;
  const value = new Date(`${day}T23:59:59.999`).getTime();
  return Number.isFinite(value) ? value : undefined;
}

/** 过程入参与导出路由的查询串读的是同一份条件 —— 屏幕上看到的和导出的是一回事。 */
function queryFrom(filter: Filter): { source: 'records' | 'security' | 'all'; entity?: string; action?: string; actorId?: string; from?: number; to?: number } {
  return {
    source: filter.source,
    ...(filter.entity ? { entity: filter.entity } : {}),
    ...(filter.action ? { action: filter.action } : {}),
    ...(filter.actorId ? { actorId: filter.actorId } : {}),
    ...(startOf(filter.from) === undefined ? {} : { from: startOf(filter.from) }),
    ...(endOf(filter.to) === undefined ? {} : { to: endOf(filter.to) }),
  };
}

function exportHref(filter: Filter): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(queryFrom(filter))) {
    if (value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `/api/audit/export.csv?${query}` : '/api/audit/export.csv';
}

export function AuditAdminSection(): JSX.Element | null {
  const status = trpc.manusDomain.usersStatus.useQuery(undefined, { staleTime: 30_000, retry: false });
  const administrator = status.data?.administrator === true;
  const [draft, setDraft] = useState<Filter>(BLANK);
  const [applied, setApplied] = useState<Filter>(BLANK);
  const [cursor, setCursor] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const facets = trpc.manusDomain.auditFacets.useQuery(undefined, { enabled: administrator, staleTime: 60_000 });
  const page = trpc.manusDomain.auditQuery.useQuery(
    { ...queryFrom(applied), limit: 50, ...(cursor ? { cursor } : {}) }, { enabled: administrator },
  );

  if (!administrator) return null;

  const options = (facets.data ?? { entities: [], actions: [], actors: [] }) as Facets;
  const rows = (page.data?.items ?? []) as AuditRow[];
  const nextCursor = (page.data?.nextCursor ?? null) as string | null;
  const set = (patch: Partial<Filter>) => setDraft(current => ({ ...current, ...patch }));
  const run = (next: Filter) => { setApplied(next); setCursor(null); setTrail([]); };

  return (
    <section data-audit-admin aria-labelledby="audit-admin-title" className="space-y-4">
      <div>
        <h2 id="audit-admin-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
      </div>

      <form
        data-audit-filters
        onSubmit={event => { event.preventDefault(); run(draft); }}
        className={cn(SURFACE, 'grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6 lg:items-end')}
      >
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.source}</span>
          <select name="auditSource" value={draft.source} onChange={event => set({ source: event.target.value as Filter['source'] })} className={FIELD}>
            <option value="all">{COPY.sourceAll}</option>
            <option value="records">{COPY.sourceRecords}</option>
            <option value="security">{COPY.sourceSecurity}</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.entity}</span>
          <select name="auditEntity" value={draft.entity} onChange={event => set({ entity: event.target.value })} className={FIELD}>
            <option value="">{COPY.any}</option>
            {options.entities.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.action}</span>
          <select name="auditAction" value={draft.action} onChange={event => set({ action: event.target.value })} className={FIELD}>
            <option value="">{COPY.any}</option>
            {options.actions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.actor}</span>
          <select name="auditActor" value={draft.actorId} onChange={event => set({ actorId: event.target.value })} className={FIELD}>
            <option value="">{COPY.any}</option>
            {options.actors.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.from}</span>
          <input name="auditFrom" type="date" value={draft.from} onChange={event => set({ from: event.target.value })} className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.to}</span>
          <input name="auditTo" type="date" value={draft.to} onChange={event => set({ to: event.target.value })} className={FIELD} />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-3 lg:col-span-6">
          <button type="submit" data-business-utility="apply-audit-filter" className={SECONDARY_ACTION}>
            <Filter className="size-4" aria-hidden="true" />{COPY.apply}
          </button>
          <button type="button" data-business-utility="clear-audit-filter" className={QUIET_ACTION} onClick={() => { setDraft(BLANK); run(BLANK); }}>
            <RotateCcw className="size-4" aria-hidden="true" />{COPY.reset}
          </button>
          <a
            data-audit-export="true"
            data-business-utility="export-audit-csv"
            href={exportHref(applied)}
            className={cn(SECONDARY_ACTION, 'no-underline')}
          >
            <Download className="size-4" aria-hidden="true" />{COPY.exportCsv}
          </a>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className={BODY_MUTED} data-empty-state>{COPY.empty}</p>
      ) : (
        <div className={cn(SURFACE, 'overflow-x-auto')}>
          <table className="w-full text-sm" data-audit-table>
            <thead>
              <tr className={cn(TABLE_HEAD_ROW, '[&_th]:px-3 [&_th]:text-start')}>
                <th>{COPY.time}</th>
                <th>{COPY.source}</th>
                <th>{COPY.entity}</th>
                <th>{COPY.record}</th>
                <th>{COPY.action}</th>
                <th>{COPY.actor}</th>
                <th>{COPY.detail}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(entry => (
                <tr key={`${entry.source}:${entry.id}`} data-audit-entry={entry.id} className="border-t align-top [&_td]:px-3 [&_td]:py-2">
                  <td className="whitespace-nowrap">{new Date(entry.at).toLocaleString(CONTRACT.locale ?? undefined)}</td>
                  <td>
                    <span className={cn(STATUS_CHIP, entry.source === 'security' ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
                      {entry.source === 'security' ? COPY.sourceSecurity : COPY.sourceRecords}
                    </span>
                  </td>
                  <td>{entry.entity}</td>
                  <td className="break-all">{entry.recordId}</td>
                  <td>{entry.action}</td>
                  <td className="break-all">{entry.actorId}</td>
                  <td className="max-w-xs break-all text-xs text-muted-foreground">{entry.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {trail.length > 0 && (
          <button
            type="button"
            data-business-utility="audit-newer"
            className={QUIET_ACTION}
            onClick={() => { const next = [...trail]; const back = next.pop() ?? null; setTrail(next); setCursor(back === '' ? null : back); }}
          >
            {COPY.newer}
          </button>
        )}
        {nextCursor && (
          <button
            type="button"
            data-business-utility="audit-older"
            className={QUIET_ACTION}
            onClick={() => { setTrail(current => [...current, cursor ?? '']); setCursor(nextCursor); }}
          >
            {COPY.older}
          </button>
        )}
      </div>
    </section>
  );
}
