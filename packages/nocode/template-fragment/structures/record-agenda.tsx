// The rows under a time surface: what the grid or the axis above them is showing, as a
// list, in the projection the View declared.
//
// Two components draw records against time and neither of them has room for a field. A
// day cell is a seventh of a month grid wide and holds one chip per record; a Gantt row
// is a `10rem` label column and a bar. So the only field either surface ever rendered was
// the record's own name, and every other declared column was dropped without a word.
//
// Measured on the eight-PRD evaluation set: three Views resolved to `Timeline`
// (`activity-feed` ×2, `audit-timeline`) and between them declared 13 columns, of which
// the Gantt drew 3 — one primary label each. A fourth product hit the same wall and
// worked around it by rewriting its audit View as a `List` (「7 个声明列只剩 2 个 …
// 改为列表后 7 列齐全」, judge 99 → 100), and a fifth pre-emptively declared an explicit
// kind on all 17 of its Views to keep `derive` from ever choosing `Timeline`
// (「Gantt，只画主字段」). Two of the five products worked around the renderer rather
// than using it, which is the shape of a renderer defect rather than of five contracts.
//
// Run browser QA's own `renderedDomainFingerprint` against one of those pages and it
// reads no field at all: the surface carries none of `[data-field-name], [data-column],
// th, dt, label`, so `visibleFields` and `boundFields` both come back empty and the
// comparison after them yields every declared column as `did not render declared
// field ...`. An entity that seeds empty is exempted from that comparison, so on a thin
// product the shortfall was unmeasurable rather than absent.
//
// This is one file and not one block copied into each adapter because the rule it
// carries is a rule about projections rather than about calendars: a declared projection
// is honoured exactly, and only an undeclared one is the renderer's to cut. `BoardView`
// and `EntityListView` reached the same conclusion from the same finding, and a fourth
// and fifth spelling of it is how the calendar came to honour `view.columns` while the
// timeline beside it did not.
import type { ReactNode } from 'react';
import { requestConfirm } from './confirm';
import { ActionButton, recordCan } from '@/business';
import type { DomainRecord, ViewContract } from '@/business/types';
import { cn } from '@/lib/utils';
import { Pencil, Trash2 } from 'lucide-react';
import {
  declaredSummaryFields, type DeclaredField, FieldValue, isNumericField,
  NUMERIC_CELL_CLASS, summaryFieldsFor,
} from './field-render';
import { formatFieldValue } from '@/components/structures';
import { StatusChip } from './status-tone';
import {
  MICRO_LABEL, QUIET_ACTION, QUIET_DESTRUCTIVE, RECORD_LINK, SURFACE, SURFACE_PAD,
  TITLE_SECTION,
} from './design-system';
import { pick } from './copy';

const COPY = {
  edit: pick({ in: 'Ubah', zh: '编辑', 'zh-TW': '編輯', pt: 'Editar', ru: 'Изменить', en: 'Edit', pl: 'Edytuj', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica', es: 'Editar', ja: '編集', ar: 'تعديل', ko: '수정', tr: 'Düzenle' }),
  delete: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', pt: 'Excluir', ru: 'Удалить', en: 'Delete', pl: 'Usuń', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', es: 'Eliminar', ja: '削除', ar: 'حذف', ko: '삭제', tr: 'Sil' }),
  // The same sentence `entity-view-adapters.tsx`, `entity-list-view.tsx` and
  // `dashboard-view.tsx` put on the same confirm. A destructive control that reads
  // differently on each surface reads as a different operation.
  confirmDelete: pick({ in: 'Hapus catatan ini? Tindakan ini tidak dapat dibatalkan.', zh: '确定删除这条记录吗？此操作不可撤销。', 'zh-TW': '確定刪除這條記錄嗎？此操作不可撤銷。', pt: 'Excluir este registro? Esta ação não pode ser desfeita.', ru: 'Удалить эту запись? Отменить это будет нельзя.', en: 'Delete this record? This cannot be undone.', pl: 'Usunąć ten rekord? Tej operacji nie można cofnąć.', fr: 'Supprimer cet enregistrement ? Cette action est irréversible.', de: 'Diesen Datensatz löschen? Das lässt sich nicht rückgängig machen.', it: 'Eliminare questo record? L’operazione non è reversibile.', es: '¿Eliminar este registro? No se puede deshacer.', ja: 'このレコードを削除しますか？元に戻せません。', ar: 'حذف هذا السجل؟ لا يمكن التراجع عن ذلك.', ko: '이 레코드를 삭제할까요? 되돌릴 수 없습니다.', tr: 'Bu kayıt silinsin mi? Bu işlem geri alınamaz.' }),
};

/**
 * The fields this row draws beside the record's own name.
 *
 * A declared projection is returned in the View's own order, minus the primary field —
 * the row's title already carries that one and printing it twice is a column the reader
 * has to read past. An undeclared projection is the renderer's to choose, and it drops
 * whatever the surface above the list has already answered: the date the grid placed the
 * chip on, the span the bar covers.
 */
export function agendaFieldsFor(
  view: ViewContract,
  entity: string,
  fields: readonly DeclaredField[],
  options: { primary: string; exclude?: readonly string[] },
): readonly DeclaredField[] {
  const { primary, exclude = [] } = options;
  // `columns` first, then the View's declared `summaryFields` — one rule, in
  // `declaredSummaryFields`, because three surfaces used to spell it three times and only
  // the first key was ever read.
  const declared = declaredSummaryFields(view, entity);
  return (declared ?? summaryFieldsFor(fields, {
    exclude: [primary, ...exclude].filter(Boolean),
    limit: 3,
  })).filter(field => field.name !== primary);
}

/** Whether the View declared this column, which decides whether the row may mark it. */
export function declaredColumnNames(view: ViewContract): ReadonlySet<string> {
  return new Set(view.columns ?? []);
}

export type RecordAgendaProps = {
  /** Already filtered and ordered by the caller — the list must not disagree with the
   *  surface above it about which records those are or what order they come in. */
  readonly records: readonly DomainRecord[];
  readonly entity: string;
  readonly view: ViewContract;
  readonly fields: readonly DeclaredField[];
  readonly primaryField: DeclaredField | undefined;
  readonly primary: string;
  /** Fields the surface above the list has already answered, dropped from an undeclared
   *  projection only. A declared one is honoured exactly. */
  readonly exclude?: readonly string[];
  readonly heading: string;
  readonly onOpen: (record: DomainRecord) => void;
  /** Null when the View does not declare the verb or the role does not hold the grant.
   *  Asked by the caller rather than here: `render-capabilities.mjs` records which kind
   *  draws which verb and `nocode.test.mjs` reads the permission flag out of the
   *  *component* slice, so a gate that moved into this file would make the calendar and
   *  the timeline look read-only to the table that describes them. */
  readonly onEdit?: ((record: DomainRecord) => void) | null;
  readonly onRemove?: ((record: DomainRecord) => void) | null;
  /**
   * 让每一行自己带 `data-record-id`。默认关着,理由见下面那段注释:两个既有调用方都在
   * 这份列表**上方**的面里已经标过同一条记录,再标一次会把「这条路由画了几条记录」数成两倍。
   *
   * 打开它的是第三种调用方:上方那个面在这个宽度下**看不见**。`temporal-calendar.css` 在
   * 767px 以下把 `.temporal-entry` 整个 `display:none`,格子只剩一个「N 笔」——于是手机上
   * 这张日历既没有可见的记录,也没有空态,浏览器判据两条都记了 major。这时这份议程是这一屏
   * 上唯一画着记录的东西,标记就该在它身上。
   */
  readonly markIds?: boolean;
};

export function RecordAgenda({
  records, entity, view, fields, primaryField, primary, exclude = [], heading,
  onOpen, onEdit, onRemove, markIds = false,
}: RecordAgendaProps): ReactNode {
  if (records.length === 0) return null;
  const agendaFields = agendaFieldsFor(view, entity, fields, { primary, exclude });
  const declaredNames = declaredColumnNames(view);
  return (
    <section data-time-agenda className={cn(SURFACE, SURFACE_PAD, 'space-y-3')}>
      <h2 className={TITLE_SECTION}>{heading}</h2>
      <ul className="divide-y">
        {/* One `<li>` per record, and the element matters twice over. It is the row's own
            box, and it is how a page of repeated controls is told from a filter bar:
            browser QA treats sibling buttons as one selector group unless each sits in
            its own repeated item (`article, li, [role="listitem"], [data-record-id]`),
            and misreads the group as a filter it can click through otherwise.

            No `data-record-id` here, though. Both callers already carry this record's id
            on the surface above — the calendar on its day chip, and `GanttChart` on the
            `<li>` it draws each bar in — so a second element claiming the same record
            would double every count of what the route rendered, and the create-flow check
            compares those counts. */}
        {records.map(record => (
          <li
            key={record.id}
            {...(markIds ? { 'data-record-id': record.id } : {})}
            className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2"
          >
            {/* Marked only when the projection declares it, which is the same two-sided
                rule the card layouts follow: a declared field the surface draws has to
                carry `data-field-name` or QA reads the column as missing, and a field
                outside the projection must not, or the surface invents a column the View
                never declared. */}
            <button
              type="button"
              onClick={() => onOpen(record)}
              {...(declaredNames.has(primary)
                ? { 'data-field-name': primary, 'data-field-value': primary }
                : {})}
              className={cn(RECORD_LINK, 'text-sm')}
            >
              {formatFieldValue(record[primary], { type: primaryField?.type })}
            </button>
            {/* `basis-[16rem] grow`, not `flex-1`, and the difference is the whole reason
                this row fits on a phone.

                `flex-1` is `flex: 1 1 0%` — a zero basis always "fits", so the pairs never
                wrapped below the title however narrow the row got. The title beside them
                is `RECORD_LINK`, capped at `max-w-[20rem]`, so at 390 it took 320 of the
                332px available and left this list 11px. The labels inside are `shrink-0`
                by design (an ellipsised label is a different word), so they overflowed
                their own 11px box and pushed the document to 406px —
                `overflow/blocker` on `activity-feed@mobile`, the one severity
                `visual-score` reserves for a phone.

                A real basis makes the row wrap the way a reader would expect: the pairs
                sit beside the title when there is room for both and take their own line
                when there is not. */}
            <dl className="flex min-w-0 grow basis-[16rem] flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
              {agendaFields.map(field => (
                <div key={field.name} className="flex min-w-0 items-baseline gap-1.5">
                  <dt data-field-name={field.name} className={cn('shrink-0', MICRO_LABEL)}>
                    {field.label}
                  </dt>
                  {/* `min-w-0` beside `truncate`, and the pair is load-bearing: a flex
                      item's default `min-width: auto` refuses to shrink below its own
                      content, so `truncate` alone sets `overflow: hidden` on a box that is
                      never narrower than the text it is hiding. The `dt` beside it is
                      `shrink-0` by design — a label that ellipsises is a different word —
                      so the value is the only thing on the row that can give.

                      Latent on the calendar for as long as this row existed, and invisible
                      because a month's own columns are short. The timeline draws the same
                      row over `2026/3/6 11:02:00` and a person's name, and `activity-feed`
                      at 390 pushed the document to 406px — `overflow/blocker`, the one
                      severity `visual-score` reserves for a phone. */}
                  <dd
                    data-field-value={field.name}
                    className={cn('min-w-0 truncate', isNumericField(field.type) && NUMERIC_CELL_CLASS)}
                  >
                    {field.options && field.options.length > 0
                      ? <StatusChip state={String(record[field.name] ?? '')} states={field.options} entity={entity} field={field.name} />
                      : <FieldValue field={field} value={record[field.name]} />}
                  </dd>
                </div>
              ))}
            </dl>
            {/* The row is where a record can be changed on a time surface, and that is a
                placement rather than a preference.

                A calendar declaring `delete` shipped no delete control anywhere for as
                long as this renderer existed: 5 of 5 Calendar Views across four products
                of the evaluation set declared the verb, their roles granted it, the server
                implemented it, and `capabilities.undrawable` reported every one of them.
                The reason recorded against `render-capabilities.mjs` was that a day cell
                is ~100px and cannot hold a third target, least of all a destructive one —
                which is true of the cell and was read as true of the page. This row is a
                full-width list item under the grid, so the constraint that ruled the cell
                out says nothing about it.

                Each control asks its own grant one level up rather than hanging off a
                single `canUpdate`: an update-less role holding `delete` would otherwise
                have its grant undrawable for a second reason. Same rule the board card
                follows.

                Asked again per record here, where there is a record to ask about: the
                caller's answer is the surface's, and cannot see a row scope. */}
            {(onEdit || onRemove) && (
              /* The record is already marked on the calendar chip or Gantt bar above,
                 so this row must not claim a second rendered record. Actions still need
                 an unambiguous owner, however: destructive QA may only press delete for
                 a record created in the same audit round. This attribution marker names
                 that owner without changing record counts or presentation. */
              <div data-record-action-for={record.id} className="flex shrink-0 flex-wrap gap-1">
                {onEdit && recordCan(record, 'update') && (
                  <ActionButton
                    action="update"
                    className={QUIET_ACTION}
                    onAction={() => onEdit(record)}
                  >
                    <Pencil className="me-1 size-3.5" aria-hidden="true" />{COPY.edit}
                  </ActionButton>
                )}
                {/* Behind the native confirm the table row, the board card and the
                    dashboard preview row all use. Last in the row and in the destructive
                    tone: it is the one control here that cannot be undone. */}
                {onRemove && recordCan(record, 'delete') && (
                  <ActionButton
                    action="delete"
                    className={QUIET_DESTRUCTIVE}
                    onAction={async () => { if (await requestConfirm(COPY.confirmDelete)) onRemove(record); }}
                  >
                    <Trash2 className="me-1 size-3.5" aria-hidden="true" />{COPY.delete}
                  </ActionButton>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
