// The two record layouts that are not a table: a picture-led card grid, and a
// document-led file list.
//
// Both exist because the corpus asks for them by name and got a table instead. 85 Views
// across the 416 packs declare a `GalleryView`/`CatalogView` archetype and 11 declare a
// `FileManagerView`; every one of them normalized to `List`, so a product whose subject
// is a photograph rendered its photographs as a 40px thumbnail in a leading column, and
// a document library rendered its documents as their own signed URLs in a text cell.
//
// This file draws records and nothing else. Every mutation, every grant and every dialog
// stays in `entity-list-view.tsx`, which owns all three layouts — see the comment on
// `EntityListView` for why that is one component and not three.
import type { ReactNode } from 'react';
import { requestConfirm } from './confirm';
import {
  ActionButton,
  optionLabel,
  recordCan,
} from '@/business';
import type { ActionContract, DomainRecord } from '@/business/types';
import { availableCommands } from './command-availability';
import { recordActionName } from './action-utils';
import { CONTRACT } from './contract-i18n';
import { formatFieldValue } from '@/components/structures';
import { File as FileMark, Pencil, Trash2, Eye } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from './empty-state';
import { LoadFailure } from './load-failure';
import { FieldValue, fileNameOf, isMoneyField, isNumericField, NUMERIC_CELL_CLASS, type DeclaredField, safeHref } from './field-render';
import { LoadingLines } from './loading-state';
import { imageFitOf, NoPhoto, RecordThumb } from './record-image';
import { declaredPolarity, StatusChip, statusAppearance } from './status-tone';
import { cn } from '@/lib/utils';
import {
  BODY_MUTED, ICON_ACTION, INLINE_GAP, MICRO_LABEL, QUIET_DESTRUCTIVE, RECORD_LINK,
  RECORD_LINK_CLAMP, SECONDARY_ACTION, SECTION_GAP, SURFACE, SURFACE_PAD,
} from './design-system';
import { pick } from './copy';

// `gallery`: the picture-led surface a `GalleryView` asks for. Same card as `cards`, laid
// out as a waterfall (CSS multi-column masonry) with every photograph at its own aspect
// ratio — a menu, a portfolio, a property catalogue read by their pictures, and cropping
// each one to 4:3 to keep rows level throws away exactly what the reader came to see.
// `cards` keeps the level grid: a catalogue reached through a list View is scanned by
// its text as much as by its picture, and there the rows agreeing matters more.
export type SurfaceLayout = 'table' | 'cards' | 'files' | 'gallery';

const COPY = {
  view: pick({ in: 'Lihat', zh: '查看', 'zh-TW': '檢視', pt: 'Ver', ru: 'Открыть', en: 'View', pl: 'Podgląd', fr: 'Voir', de: 'Ansehen', it: 'Apri', es: 'Ver', ja: '表示', ar: 'عرض', ko: '보기', tr: 'Görüntüle' }),
  create: pick({ in: 'Baru', zh: '新建', 'zh-TW': '新建', pt: 'Novo', ru: 'Создать', en: 'New', pl: 'Nowy', fr: 'Nouveau', de: 'Neu', it: 'Nuovo', es: 'Nuevo', ja: '新規', ar: 'جديد', ko: '새로 만들기', tr: 'Yeni' }),
  edit: pick({ in: 'Ubah', zh: '编辑', 'zh-TW': '編輯', pt: 'Editar', ru: 'Изменить', en: 'Edit', pl: 'Edytuj', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica', es: 'Editar', ja: '編集', ar: 'تعديل', ko: '수정', tr: 'Düzenle' }),
  delete: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', pt: 'Excluir', ru: 'Удалить', en: 'Delete', pl: 'Usuń', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', es: 'Eliminar', ja: '削除', ar: 'حذف', ko: '삭제', tr: 'Sil' }),
  open: pick({ in: 'Buka', zh: '查看', 'zh-TW': '查看', pt: 'Abrir', ru: 'Открыть', en: 'Open', pl: 'Otwórz', fr: 'Ouvert', de: 'Offen', it: 'Aperto', es: 'Abierto', ja: '未処理', ar: 'مفتوح', ko: '열기', tr: 'Aç' }),
  confirmDelete: pick({ in: 'Hapus catatan ini? Tindakan ini tidak dapat dibatalkan.', zh: '确定删除这条记录吗？此操作不可撤销。', 'zh-TW': '確定刪除這條記錄嗎？此操作不可撤銷。', pt: 'Excluir este registro? Esta ação não pode ser desfeita.', ru: 'Удалить эту запись? Отменить это будет нельзя.', en: 'Delete this record? This cannot be undone.', pl: 'Usunąć ten rekord? Tej operacji nie można cofnąć.', fr: 'Supprimer cet enregistrement ? Cette action est irréversible.', de: 'Diesen Datensatz löschen? Das lässt sich nicht rückgängig machen.', it: 'Eliminare questo record? L’operazione non è reversibile.', es: '¿Eliminar este registro? No se puede deshacer.', ja: 'このレコードを削除しますか？元に戻せません。', ar: 'حذف هذا السجل؟ لا يمكن التراجع عن ذلك.', ko: '이 레코드를 삭제할까요? 되돌릴 수 없습니다.', tr: 'Bu kayıt silinsin mi? Bu işlem geri alınamaz.' }),
};

type CustomAction = ActionContract;

export type RecordCardsProps = {
  readonly layout: SurfaceLayout;
  readonly records: readonly DomainRecord[];
  readonly isPending: boolean;
  // See record-table.tsx: a failed query and an empty entity are the same array here, and
  // the surface must not say the second when the first happened.
  readonly failed?: boolean;
  readonly onRetry?: () => void;
  /** A search term is narrowing the cards -- see the same prop on `RecordTable`. */
  readonly filtered?: boolean;
  readonly entity: string;
  readonly fields: readonly DeclaredField[];
  readonly summary: readonly DeclaredField[];
  readonly primaryField?: DeclaredField;
  readonly fileField?: DeclaredField;
  readonly imageField?: string | null;
  // The names the View's declared projection carries — `columnFields` in
  // `entity-list-view.tsx`, which is the same set the table hangs `data-field-name` on.
  //
  // A card marks a field as a declared column exactly when this holds it, and marks
  // nothing otherwise. That attribute is how browser QA reads the projection (see the
  // note beside `thumbColumn` in record-table.tsx), so it is both halves of one rule: a
  // declared field the card draws must carry it, or QA reads the column as missing; and
  // a field outside the projection must not, or the card invents a column the View never
  // declared. Absent for a caller that declares nothing, which marks nothing.
  readonly declaredColumns?: ReadonlySet<string>;
  readonly chipStates: (field: DeclaredField) => readonly string[] | null;
  // La columna que tiñe el borde de la tarjeta: el ciclo de vida de la entidad, o el
  // `colorField` que declara la vista. Se pasa aparte del resumen porque una lista
  // agrupada por estado quita esa columna del resumen y el borde debe sobrevivirlo.
  readonly edgeField?: DeclaredField | null;
  readonly canCreate: boolean;
  readonly canUpdate: boolean;
  readonly canDelete: boolean;
  readonly customActions: readonly CustomAction[];
  readonly onOpen: (record: DomainRecord) => void;
  readonly onEdit: (record: DomainRecord) => void;
  // Los pasos de ciclo de vida que este renglón admite, ya filtrados por lo que el
  // servidor estampó en `_transitions`, y la función que ejecuta uno. Los construye
  // `entity-list-view` una sola vez: esta tarjeta y la tabla tienen que ofrecer los mismos
  // botones, y dos copias de la regla son dos oportunidades de que dejen de coincidir —
  // que es exactamente lo que pasó mientras las transiciones vivían sólo en la ficha.
  readonly movesFor: (record: DomainRecord) => readonly { to: string; label: string }[];
  readonly onMove: (record: DomainRecord, to: string, label: string) => void;
  readonly onRun: (record: DomainRecord, actionId: string) => void;
  readonly onRemove: (record: DomainRecord) => void;
};

export function RecordCards(props: RecordCardsProps) {
  const { layout, records, isPending, failed, onRetry, filtered, entity, canCreate } = props;

  if (isPending) {
    // The same skeleton the table shows, in the shape this layout will fill. A card grid
    // that renders nothing until the first record is indistinguishable from an empty
    // result and from a broken route.
    //
    // "In the shape" was the claim and not yet the behaviour: both layouts drew the same
    // three grey lines in a box, so a gallery whose cards are two-thirds photograph
    // reflowed the moment the first record landed — the skeleton was a different height
    // from the thing it stood in for, which is the one job a skeleton has. The image
    // block is drawn only when the entity actually declares a picture field, so a card
    // grid with no photographs does not promise one.
    return (
      <div className={surfaceClass(layout)}>
        {/* The branch's per-layout shapes, drawn on the shared surface rather than on a
            second spelling of it: a skeleton that is not the size of the card it stands in
            for is the defect, and a skeleton with its own border radius is a second one. */}
        {Array.from({ length: layout === 'files' ? 4 : 6 }, (_, index) => (layout === 'files'
          ? (
            <div key={index} className={cn('flex items-center gap-3', SURFACE, SURFACE_PAD)}>
              <Skeleton className="size-10 shrink-0 rounded-md" />
              <LoadingLines lines={2} className="min-w-0 flex-1 space-y-2" />
            </div>
          )
          : (
            <div key={index} className={cn('flex flex-col gap-3', SURFACE, SURFACE_PAD)}>
              {props.imageField && <Skeleton className="aspect-[4/3] w-full rounded-md" />}
              <LoadingLines lines={3} />
            </div>
          )))}
      </div>
    );
  }

  if (failed && records.length === 0) return <LoadFailure onRetry={onRetry} />;

  if (records.length === 0) {
    // Both branches of that ternary were `undefined`, so a gallery's empty state never
    // named the create control standing above it while the table's always did — the same
    // surface, the same permission, two different answers. `actionLabel` names the button
    // rather than rendering a second one; see COPY.emptyAction in empty-state.tsx.
    return (
      <EmptyState
        entity={entity}
        reason={filtered ? 'filtered' : 'empty'}
        actionLabel={canCreate && !filtered ? COPY.create : undefined}
      />
    );
  }

  return (
    <div className={surfaceClass(layout)}>
      {records.map(record => (layout === 'files'
        ? <FileRow key={record.id} record={record} {...props} />
        : <RecordCard key={record.id} record={record} {...props} />))}
    </div>
  );
}

// A floor with no fixed column count: a catalogue of four products and a catalogue of
// forty are the same component, and a hard `xl:grid-cols-3` leaves the first one as three
// cards against 700px of nothing — the emptiness the backlog measures as `fillTarget`.
//
// `auto-fit`, and the `auto-fill` it replaces is the reason to say so. The two differ on
// exactly the case this constant exists for: `auto-fill` keeps the tracks it created even
// when no item lands in them, so the `1fr` is shared with tracks holding nothing and the
// cards stay at the 15rem floor. Measured in a live generated ToC product — a two-record
// 主题 catalogue at 1440x900, content column 1088px — the row resolved to
// `260px 260px 260px 260px` with the two cards ending at x=712 against a grid ending at
// x=1264: 552px of empty canvas on the row, which is the emptiness the paragraph above
// claims to have fixed. `auto-fit` collapses the tracks no item landed in to `0px` before
// distributing the free space, so the same two cards resolve to `536px 536px` and end at
// x=1264 with 0px dead. Nothing changes once the records outnumber the tracks: at 40
// records the two keywords compute the same grid.
//
// `32rem` and not `1fr` as the track's upper bound, because `auto-fit` with an unbounded
// max trades one emptiness for a worse one. Same page, same width, narrowed by the
// toolbar's own search to a single record: `1fr` gave that record the entire row — a
// 1088x935 card whose `aspect-[4/3]` media band alone came out **797px tall**, taller
// than the 900px viewport it opened in. A catalogue of one is a real state (a filter that
// matched once, an entity seeded with one row), and one photograph filling a screen is
// not what it means. The cap resolves it at 512px, and 2 records at 512+512 still leave
// only 44px of the 1088 unclaimed against the 552 this started at. `LandingSection`
// spells the same judgment as `shown.length === 1 ? 'max-w-2xl'`; a catalogue reached
// through a list View gets it from the track instead, because that surface has no count
// to branch on at class time.
const GRID_CLASS = 'grid [grid-template-columns:repeat(auto-fit,minmax(15rem,32rem))] '
  + SECTION_GAP;
// The waterfall. CSS columns rather than a JS masonry: no measuring, no reflow on load,
// and the column count follows the width the same way `auto-fit` does above. Each card
// is `break-inside-avoid` so a column break never splits a picture from its name; the
// bottom margin on the child is what CSS columns use for the gap between rows.
const MASONRY_CLASS = 'columns-[16rem] gap-4 [&>*]:mb-4 [&>*]:break-inside-avoid';
const surfaceClass = (layout: SurfaceLayout) => (layout === 'files' ? 'space-y-2' : layout === 'gallery' ? MASONRY_CLASS : GRID_CLASS);

function RecordActions({
  record, entity, canUpdate, canDelete, customActions, onOpen, onEdit, onRun, onRemove,
  movesFor, onMove,
}: RecordCardsProps & { record: DomainRecord }) {
  // Which of the entity's commands *this card's* record can actually run. A command is
  // declared on the entity and permitted by the record's state, and drawing the
  // declaration alone put Publish on an already-published product -- one click, one
  // `400 Invalid action state transition`, from a server that does check.
  const commands = availableCommands(customActions, record, CONTRACT.stateMachines, CONTRACT.entities);
  // Per row, for the reason `entity-list-view` states beside its own copy: the entity
  // answer cannot see a row scope, and this component is handed one record.
  const mayUpdate = canUpdate && recordCan(record, 'update');
  const mayDelete = canDelete && recordCan(record, 'delete');
  const moves = movesFor(record);
  // Ya no hay salida temprana: «Ver» se dibuja siempre. Abrir una ficha es leerla, y el
  // servidor ya dejó pasar este registro al devolverlo. Antes la fila de acciones
  // desaparecía entera para un rol de sólo lectura, y con ella la única entrada evidente
  // al detalle.
  // 三个通用动词只画图标 —— 和表格行同一条规则,理由也同一条,量在
  // `entity-list-view.tsx` 的 `recordActions` 上面。卡片这一侧的代价更贵:实测 1440 的
  // 订单看板,一张卡 223px 高,`接单 取消 编辑 删除` 四个带字按钮换行成两排,占掉 70px,
  // 也就是三分之一的卡在画按钮而不是画记录。换成图标之后四个控件回到一排。
  // 生命周期步骤与声明命令仍然带字:它们是这个产品自己的词,也正是看板存在的理由。
  return (
    <div className={cn('flex flex-wrap items-center pt-1', INLINE_GAP)}>
      {/* `data-record-detail-target`, no `data-action`: abrir una ficha es una
          lectura, y el marcador `action` nombra un comando declarado en el
          contrato. Marcarlo `read` hace fallar la puerta `actions` («un id que el
          contrato no declara»), y marcarlo `select` haría que la auditoría de
          actualización abra un diálogo de sólo lectura — el motivo está escrito en
          `record-table.tsx`, junto al mismo marcador. */}
      <button
        type="button"
        data-record-detail-target="true"
        className={ICON_ACTION}
        title={COPY.view}
        aria-label={recordActionName(COPY.view, entity, record)}
        onClick={() => onOpen(record)}
      >
        <Eye className="size-4" aria-hidden="true" />
      </button>
      {moves.map(step => (
        <ActionButton
          key={`${step.to}:${step.label}`}
          action="transition"
          data-row-transition={step.to}
          className={SECONDARY_ACTION}
          aria-label={recordActionName(step.label, entity, record)}
          onAction={() => onMove(record, step.to, step.label)}
        >
          {step.label}
        </ActionButton>
      ))}
      {mayUpdate && (
        <ActionButton
          action="update"
          className={ICON_ACTION}
          title={COPY.edit}
          // The tooltip says 编辑 on every card; the accessible name says which record.
          // See `recordActionName`.
          aria-label={recordActionName(COPY.edit, entity, record)}
          onAction={() => onEdit(record)}
        >
          <Pencil className="size-4" aria-hidden="true" />
        </ActionButton>
      )}
      {commands.map(action => (
        <ActionButton
          key={action.id}
          action={action.id}
          className={SECONDARY_ACTION}
          onAction={() => onRun(record, action.id)}
        >
          {action.label}
        </ActionButton>
      ))}
      {/* Frameless, and the only frameless control on the card: 编辑 and the record's own
          commands are what a reader came to do, delete is what they came to avoid. Framed
          in destructive red it was the widest, reddest thing on a card whose subject is a
          banquet hall — see `QUIET_DESTRUCTIVE`. */}
      {mayDelete && (
        <ActionButton
          action="delete"
          className={cn(QUIET_DESTRUCTIVE, 'min-w-11')}
          title={COPY.delete}
          aria-label={recordActionName(COPY.delete, entity, record)}
          onAction={async () => { if (await requestConfirm(COPY.confirmDelete)) onRemove(record); }}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </ActionButton>
      )}
    </div>
  );
}

function SummaryPairs({
  entity, record, summary, chipStates,
}: {
  entity: string; record: DomainRecord; summary: readonly DeclaredField[];
  chipStates: RecordCardsProps['chipStates'];
}): ReactNode {
  if (summary.length === 0) return null;
  return (
    <dl className="space-y-1 text-sm">
      {summary.map(field => {
        const states = chipStates(field);
        return (
          <div key={field.name} className="flex items-baseline justify-between gap-3">
            {/* `dt`/`dd` with the field markers, the same pairing `RecordFields` uses:
                browser QA counts a declared field as bound only when the value sits with
                its label in that relationship, and a card that restated both as text in
                a div would satisfy neither. */}
            <dt data-field-name={field.name} className={cn('shrink-0', MICRO_LABEL)}>
              {field.label}
            </dt>
            {/* `truncate`, on both branches. A summary pair is one row of a card: a
                label on the left and its value on the right, and the card's job is to
                be scannable against its neighbours. Nothing bounded the value before,
                so one long field made the card as tall as it needed to be — measured at
                390 on the board card, which draws this same row, an 85-character value
                took 64px of height instead of 16 and its card 254px instead of 110, in
                a column of cards that were otherwise uniform. Clipping is the right
                trade on a card because the card is not the surface that owes the reader
                the value: the record it stands for opens a detail that prints it whole.
                `truncate` also sets `overflow: hidden`, which is what keeps this from
                becoming an overflow as well — a flex item whose overflow is not
                `visible` has an automatic minimum size of zero, so it clips rather than
                pushing the row. (`min-w-0` alongside it would be redundant: measured
                either way, the document does not scroll.)

                That last point also retires the `min-w-0` this row used to carry, and the
                claim beside it that a number was never elided and always got its full
                width. It still gets the alignment and the tabular figures — that is what
                `NUMERIC_CELL_CLASS` is — but not the right to size the row: at 390 a long
                id in a numeric column grew the card while a long name beside it clipped,
                which is one field row behaving two ways. */}
            {/* 钱是卡片上最大的那个数 —— 这条规则在看板卡片(`entity-view-adapters.tsx`
                的 `BoardView`)上已经写了很久,连论证一起:「一张收款记录卡上,金额和它旁边的
                收款时间一样大,六行没有主次,读的人找不到付了多少」。而画廊卡片走的是这个
                函数,它一直没接上 —— 同一条规则接了两个面里的一个。实测本仓的菜单画廊:
                「价格 ¥8.00」和「是否上架 否」在卡上同粗同号,而一份菜单读者要的就是价格。
                `isMoneyField` 而不是 `isNumericField`,理由照抄那边:数量、评分、时长都是
                记录的一个事实,一起提上来等于把这个毛病原样放大一号。对齐与等宽数字两条路
                都来自 `NUMERIC_CELL_CLASS`,所以一行钱仍然和它上面一行数量对得齐。 */}
            <dd
              data-field-value={field.name}
              className={cn(
                'truncate',
                isNumericField(field.type) ? NUMERIC_CELL_CLASS : 'text-end',
                isMoneyField(field.type) && 'text-base font-semibold text-foreground',
              )}
            >
              {states
                ? <StatusChip state={String(record[field.name] ?? '')} states={states} entity={entity} field={field.name} />
                : <FieldValue field={field} value={record[field.name]} />}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

// `data-field-name` for a field the declared projection carries, and nothing for one it
// does not — spread onto the control that draws it.
//
// The card's title was the miss this exists for. It renders the primary field, which for
// four of five galleries on a measured coffee product *is* the first declared column, and
// it carried no marker at all: `bean-catalog did not render declared field name`,
// `stores did not render declared field name`, `story-list did not render declared field
// title` — four Views whose cards were showing exactly that value in 24pt at the top of
// every card. QA reads markers, not pixels, and the one surface drawing a record without
// a `th` or a `dt` had nowhere else to say which field this was.
function columnMarker(
  declaredColumns: ReadonlySet<string> | undefined, field?: DeclaredField | string | null,
): { 'data-field-name'?: string } {
  const name = typeof field === 'string' ? field : field?.name;
  return name && declaredColumns?.has(name) ? { 'data-field-name': name } : {};
}

// The record's photograph, marked as its own column when the declared projection carries
// the image field and left as an unmarked illustration when it does not.
//
// The table reached the same answer from the other side (`thumbColumn` in
// record-table.tsx): there the picture is an *extra* leading column precisely when the
// projection has no image in it, and a declared image column renders as a thumbnail
// inside its own cell rather than as its URL in a text one. A card always draws the
// picture, so all the projection decides is whether that picture counts as a column —
// and when it does, this is what says so. Without it the field had to be dragged back
// into `SummaryPairs`, which printed `主图 https://images.unsplash.com/photo-15475921…`
// as a labelled row directly under the photograph of itself.
//
// `data-field-value` on the same element, because `carriesValue` is not asked about an
// image that failed to load: `RecordThumb` swaps a broken picture for this surface's
// no-photo placeholder on purpose, that placeholder carries a glyph and no text, and a
// column reported unbound because the photograph 404ed is a report about the network
// rather than about the product.
function ImageColumn(
  { field, className, children }:
  { field: string | null; className?: string; children: ReactNode },
) {
  return (
    <div
      className={className}
      {...(field ? { 'data-field-name': field, 'data-field-value': field } : {})}
    >
      {children}
    </div>
  );
}

// The state a card is *in*, on the card itself rather than only inside its chip.
//
// A card grid is read by scanning, and the one thing a reader scans for is which records
// need attention. The chip already carries the answer, but it sits in the summary rows at
// a chip's size: at 1440 a three-card row of an inventory console showed 销售开启 /
// 销售关闭 / 售罄 in three different tones and the three cards were pixel-identical
// otherwise -- `borderColor: rgb(207,195,191)` on all three, measured. The colour was
// computed, drawn, and too small to do the job it was computed for.
//
// So the same tone, on the card's inline-start edge. Same source as the chip (the value's
// declared `category` first, the lexicon second), same variable family, and no new
// declaration: a View that names a `colorField`, or an entity whose lifecycle column the
// contract already calls a state, is one that has said which column carries this signal.
// A card with no such column keeps the plain surface it has now.
//
// `border-s-4` and `borderInlineStartColor` rather than `border-l-4`/`borderLeftColor`:
// this edge follows the reading direction, and an Arabic product draws it on the right.
function stateEdge(
  entity: string, record: DomainRecord,
  summary: readonly DeclaredField[], chipStates: RecordCardsProps['chipStates'],
  edgeField?: DeclaredField | null,
): { state: string; style: { borderInlineStartColor: string } } | null {
  // `edgeField` first, and it exists because the two questions are different. The edge
  // asks "what state is this record in"; the summary asks "which columns are worth
  // printing under the title". They coincided until a list was grouped by state:
  // `cardExcluded` then drops the lifecycle column from the summary — correctly, the
  // group heading already says it — and this loop, which only ever read the summary,
  // found nothing and every card lost its colour. Measured on a Turkish catalogue whose
  // request asks for a green / red / yellow card border per sale state: grouped by that
  // very state, all twelve cards rendered the same neutral 1px edge.
  for (const field of [...(edgeField ? [edgeField] : []), ...summary]) {
    const states = chipStates(field);
    if (!states) continue;
    const state = String(record[field.name] ?? '');
    if (!state) return null;
    const appearance = statusAppearance(states, state,
      value => optionLabel(entity, field.name, value),
      declaredPolarity(entity, field.name));
    // `statusStyle` writes all three; the edge wants the border tone only, so the card
    // keeps its own background and text colour. A `neutral` state is a real answer and
    // gets the neutral border -- withholding it would make "no signal" look like
    // "no state column", which are different things to a reader comparing two cards.
    return { state, style: { borderInlineStartColor: appearance.borderColor } };
  }
  return null;
}

function RecordCard(props: RecordCardsProps & { record: DomainRecord }) {
  const { record, entity, primaryField, imageField, summary, chipStates, declaredColumns, onOpen } = props;
  const edge = stateEdge(entity, record, summary, chipStates, props.edgeField);
  return (
    <div
      data-record-id={record.id}
      {...(edge ? { 'data-state-tone': edge.state } : {})}
      style={edge?.style}
      className={cn('flex flex-col gap-3 transition-colors hover:bg-accent/30', SURFACE, SURFACE_PAD,
        edge && 'border-s-4')}
    >
      {imageField && (
        // 4:3 rather than a fixed height: a catalogue card is mostly its picture, and a
        // row of cards whose images crop to different heights is not a grid.
        <ImageColumn field={declaredColumns?.has(imageField) ? imageField : null}>
          {/* The card's own title, as the button below prints it: the control that
              enlarges this picture is named after the record, not after the action. Six
              cards used to put six identical 「查看大图」 in the tab order — an acceptance
              review's accessibility pass read all six and could tell none of them apart. */}
          <RecordThumb
            value={record[imageField]} fit={imageFitOf(props.entity, imageField)}
            label={primaryField
              ? formatFieldValue(record[primaryField.name], { type: primaryField.type })
              : undefined}
            // In the waterfall the picture keeps its own proportions (`h-auto`); a
            // record without one still reserves a 4:3 slot so the card reads as a card.
            className={props.layout === 'gallery' ? 'h-auto w-full rounded-md' : 'aspect-[4/3] w-full rounded-md object-cover'}
            fallback={<NoPhoto className="aspect-[4/3] w-full rounded-md" />}
          />
        </ImageColumn>
      )}
      <button
        type="button"
        // The same marker the table's first cell carries, for the same reason: this is
        // "open this record", not "edit" — see the note in entity-list-view.tsx on why
        // the two must not share `data-action="select"`.
        data-record-detail-target="true"
        {...columnMarker(declaredColumns, primaryField)}
        onClick={() => onOpen(record)}
        // Two lines, then an ellipsis. Unbounded, a catalogue whose product names run to
        // six words gave every card a different height, and `auto-fill` rows are only a
        // grid while the cards in a row agree — one tall card leaves a band of empty
        // border beside each of its neighbours. `RECORD_LINK_CLAMP` and not
        // `cn(RECORD_LINK, 'line-clamp-2')`: see the note beside it for why that
        // composition would leave the title on one line.
        className={cn(RECORD_LINK_CLAMP, 'text-sm')}
      >
        {primaryField
          ? formatFieldValue(record[primaryField.name], { type: primaryField.type })
          : record.id}
      </button>
      <SummaryPairs entity={props.entity} record={record} summary={summary} chipStates={chipStates} />
      <RecordActions {...props} record={record} />
    </div>
  );
}

function FileRow(props: RecordCardsProps & { record: DomainRecord }) {
  const {
    record, primaryField, fileField, imageField, summary, chipStates, declaredColumns, onOpen,
  } = props;
  // Through `safeHref`, like every other anchor the renderer draws from record data: a
  // stored `javascript:` value in a file column is a stored XSS vector that fires on
  // click. See field-render.tsx for the allow-list and why it is not a block-list.
  const href = fileField && typeof record[fileField.name] === 'string'
    ? safeHref(record[fileField.name] as string) ?? ''
    : '';
  return (
    <div
      data-record-id={record.id}
      className={cn('flex flex-wrap items-center gap-3 sm:flex-nowrap', SURFACE, SURFACE_PAD)}
    >
      {imageField
        ? (
          <ImageColumn
            field={declaredColumns?.has(imageField) ? imageField : null}
            className="shrink-0"
          >
            <RecordThumb value={record[imageField]} fit={imageFitOf(props.entity, imageField)} className="size-10 rounded-md" fallback={<FileGlyph />} />
          </ImageColumn>
        )
        : <FileGlyph />}
      {/* Sized by its content, not by the row. `flex-1` here was the single cause of
          both ends of this row being unreadable, and the arithmetic is the proof.
          `flex: 1 1 0%` makes this box's *hypothetical main size* zero, and line
          breaking reads hypothetical sizes -- so `flex-wrap` above could never fire no
          matter how narrow the viewport got, and every pixel the row was short came out
          of the one child holding the record's values. Measured at 390 on the generated
          素材文件库: glyph 40 + file 14 + actions 170 + three 12px gaps = 260 of a 326px
          card, leaving this box 66px. `归档状态` is 48 of that, so its status chip drew
          ~6px and was clipped mid-glyph; `关联内容任务` is 72 and overflowed alone, so its
          value truncated to nothing. Both are in the shipped shots.
          The same term did the opposite at 1440, where the box grew to ~800px and
          `SummaryPairs`' `justify-between` put every label that far from its own value.
          Dropping the grow fixes both: the hypothetical size becomes max-content, which
          is large enough to break the line at 390, and small enough at 1440 that a label
          sits beside its value. `min-w-0` stays -- it is what lets the box shrink under
          the cap when the line does not break -- and the title cannot overflow it
          because `RECORD_LINK` is already `max-w-[20rem] truncate`. */}
      <div className="min-w-0 space-y-1">
        <button
          type="button"
          data-record-detail-target="true"
          {...columnMarker(declaredColumns, primaryField)}
          onClick={() => onOpen(record)}
          className={cn(RECORD_LINK, 'text-sm font-medium')}
        >
          {primaryField
            ? formatFieldValue(record[primaryField.name], { type: primaryField.type })
            : record.id}
        </button>
        <SummaryPairs entity={props.entity} record={record} summary={summary} chipStates={chipStates} />
      </div>
      {/* `ms-auto`, because nothing on this row grows any more. Free space collects at
          the end of a `flex-start` line, so without this the actions would sit wherever
          the record's name happened to end -- mid-row on a wide viewport. Grouping the
          attachment with them keeps that one margin correct whether or not the entity
          declares a file field, and makes the pair a single item to the line-breaker, so
          at 390 they wrap together onto their own line instead of splitting.

          `flex-wrap min-w-0 max-w-full` is the other half of that sentence, and it was
          missing -- with `shrink-0`, which is what made the group unable to answer for
          itself. A record carrying more commands than one line holds pushed the whole page
          sideways instead of wrapping inside its own card. Measured on a delivered de-DE
          Rezeptportal whose document card offers five 「Ansehen · Signatur übernehmen ·
          Signatur ablehnen · Bearbeiten · Löschen」: 664px of buttons, `scrollWidth` 693 in
          a 390px window and 747 in a 720px one, and `judge` disqualified the product for
          it (83 against a mean of 98 over its other eighteen Views).

          Both bands, and they fail for different reasons. Under `sm` the card row wraps and
          the group already gets a line of its own -- what it lacked was permission to break
          *inside* itself, which is `flex-wrap`. At and above `sm` the row is
          `sm:flex-nowrap`, so the group has to share the line with the record's name, and
          `shrink-0` was the one word in that class list refusing to: it pinned the item at its max-content
          width inside a card narrower than that. Dropping it is what lets the two bands use
          the same rule.

          Nothing moves where the commands already fit: measured at 320/390/720/1024/1440 on
          this product's three card surfaces, every page that fitted before still fits, and
          at 1440 the group is the same 664px on the same row as the title. Any entity with
          four or more record commands on a card, gallery or files surface reaches this --
          it is a property of the surface, not of one product's page. */}
      <div className={cn('ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end', INLINE_GAP)}>
        {fileField && (
          <div data-field-name={fileField.name} className="shrink-0">
            <span data-field-value={fileField.name}>
              {href
                ? (
                  // Capped and clipped, and this one is a real overflow rather than a
                  // height problem — the one place on these cards the `[data-field-value]`
                  // rule in index.css cannot reach. `fileNameOf` returns the last path
                  // segment of a stored file's URL, which for anything uploaded through a
                  // signed endpoint is a hash or a full original filename: the one string
                  // on this row with no bound. The rule *does* reach it — `overflow-wrap`
                  // inherits, and the link computes to `anywhere` — but `anywhere` only
                  // lowers a box's min-content width, and this box is never sized at
                  // min-content: its wrapper is `shrink-0` (`flex: 0 0 auto`), so both it
                  // and the `inline-flex` link resolve to max-content and the wrapping is
                  // never asked for. Measured at 390 with an 85-character name, reverting
                  // this line puts the link at 557px and scrolls the document to 594.
                  // 14rem is the widest it can be and still leave room for the thumbnail,
                  // the title and the row actions at 390; `title` keeps the whole name
                  // reachable on hover and to a screen reader.
                  <a
                    href={href}
                    // The same rule `field-render.tsx` states on its own file anchor, and
                    // this surface -- the one whose entire subject is files -- was the end
                    // that never got it: a stored file is a `data:` URL, and a data URL
                    // opened in a tab is a tab full of base64 rather than the document
                    // somebody asked for. `download` is what saves it under its own name.
                    // Only for a stored file: a cross-origin `http` URL ignores the
                    // attribute, and a `url`-typed column is a link to visit.
                    // Measured on a delivered MPU console (complex-saas-03): seven
                    // documents in the library, seven anchors, `download` on none of them,
                    // and its acceptance review filed 「0 个下载锚点、0 个预览按钮」.
                    {...(href.startsWith('data:') ? { download: fileNameOf(href) } : {})}
                    target="_blank"
                    rel="noreferrer"
                    title={fileNameOf(href)}
                    // `justify-start` is not decoration: the shared control token centres its
                    // content, and a centred flex item that overflows its own 14rem cap is
                    // clipped at both ends rather than ellipsed at one. The branch measured this
                    // row at the default alignment, so the alignment is restored explicitly —
                    // tailwind-merge groups `justify-*`, so the later class is the one that wins.
                    className={cn(SECONDARY_ACTION, 'max-w-[14rem] justify-start truncate text-primary')}
                  >
                    {fileNameOf(href)}
                  </a>
                )
                : <span className={BODY_MUTED}>—</span>}
            </span>
          </div>
        )}
        <RecordActions {...props} record={record} />
      </div>
    </div>
  );
}

// The file row's version of `NoPhoto`, and the same argument: an empty bordered square is
// what a 40px broken image looks like. A `file` field gets the document mark rather than
// the picture one — this slot stands in for an attachment, not for a photograph.
function FileGlyph() {
  return (
    <div
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground/60"
    >
      <FileMark className="size-5" strokeWidth={1.5} />
    </div>
  );
}
