import { AggregateFields, type AggregateDraft } from './aggregate-fields';
// Thin adapters over the three already-shipped structural components
// (KanbanBoard/ScheduleCalendar/GanttChart) plus a standalone create-only Form page,
// wired to one View's entity/state-machine/fields so the ViewRenderer never needs a
// hand-authored page for canonicalKind Board/Calendar/Timeline/Form either. Each one
// degrades to EntityListView when the View's own entity does not actually carry the
// field a Board/Calendar/Timeline needs (no lifecycle field, no date field) — a
// missing precondition is a reason to fall back, not to render nothing.
import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { requestConfirm } from './confirm';
import {
  ActionButton,
  ReadGate,
  ViewLink,
  ViewRoot,
  navigationRolesFor,
  entityFields,
  readableEntityFields,
  optionLabel,
  recordCan,
  useActor,
  viewReachableBy,
  transitionLabel,
  useCreateRecord,
  usePermissions,
  useRecords,
  useRelationOptions,
  useRelationStates,
  useRemoveRecord,
  useTransitionRecord,
  useUpdateRecord,
  entityContract,
} from '@/business';
import type { DomainRecord, ViewContract } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { CANONICAL_KIND } from '@/view-renderer/view-registry';
import { recordExitView } from './view-destinations';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  EntityForm, formatFieldValue, GanttChart, KanbanBoard, ScheduleCalendar, type FormField,
} from '@/components/structures';

import {
  confirmIrreversibleCommand, confirmIrreversibleTransition, customActionsFor, recordActionName, viewAllows,
} from './action-utils';
import {
  recordTransitions, withoutDrawnTransitions, withoutSupersededTransitions,
} from './command-availability';
import {
  FieldValue, isMoneyField, isNumericField, NUMERIC_CELL_CLASS, primaryFieldNameOf, displayFieldOf,
  declaredSummaryFields,
  summaryFieldsFor,
} from './field-render';
import { imageFitOf, imageFieldOf, RecordThumb } from './record-image';
import { recordDate } from './record-date';
import { declaredPolarity, statusAppearance, StatusChip } from './status-tone';
import { EmptyState } from './empty-state';
import { LoadFailure } from './load-failure';
import { EntityListView } from './entity-list-view';
import { LoadingLines } from './loading-state';
import { CollectionSummary } from './collection-summary';
import { lifecycleOf, RecordDetailDialog } from './record-detail-dialog';
import { formHelpCopy, RecordFormDialog } from './record-form-dialog';
import { agendaFieldsFor, RecordAgenda } from './record-agenda';
import { DialogTrigger } from '@/components/ui/dialog';
import { ArrowLeft, Check, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  CALENDAR_GRID_SHELL, CALENDAR_MIN_WIDTH, MonthStepper, openingMonth, WEEKDAY_LABELS,
} from './month-scope';
import {
  BODY_MUTED,
  CARD_ACTION, ELEVATION_ON_HOVER, FOCUS_RING, ICON_ACTION, MICRO_LABEL, PAGE_PAD, PAGE_STACK,
  PAGE_WIDE,
  PANEL_PAD, QUIET_DESTRUCTIVE, QUIET_ACTION, PRIMARY_ACTION, SURFACE, SURFACE_PAD,
  SURFACE_RADIUS, TITLE_PAGE,
} from './design-system';
import {
  createFormFieldsFor, formFieldsFor, initialLifecycleState, LARGE_FORM,
  settledChoicesIn, withSectionHeadings, uncheckedBooleansIn,
  bornStatesOf,
} from './form-sections';
import {
  FormActionBar, renderSectionHeading, submitRecordForm, TWO_COLUMN_CLASS,
  useDuplicateIdentityGate,
} from './record-form-dialog';
import { pick } from './copy';
import { reportFailure, saveEditWithUndo, useRecordCommand, reportCreated } from './command-outcome';

const COPY = {
  create: pick({ in: 'Baru', zh: '新建', 'zh-TW': '新建', pt: 'Novo', ru: 'Создать', en: 'New', pl: 'Nowy', fr: 'Nouveau', de: 'Neu', it: 'Nuovo', es: 'Nuevo', ja: '新規', ar: 'جديد', ko: '새로 만들기', tr: 'Yeni' }),
  // `entity-list-view.tsx`'s sentence verbatim. The same control on two surfaces reading
  // differently is how a reader learns to distrust one of them.
  search: pick({ in: 'Cari di kolom ini', zh: '在本页字段中搜索', 'zh-TW': '在本頁字段中搜索', pt: 'Buscar nestas colunas', ru: 'Поиск по этим колонкам', en: 'Search these columns', pl: 'Szukaj w tych kolumnach', fr: 'Rechercher dans ces colonnes', de: 'Diese Spalten durchsuchen', it: 'Cerca in queste colonne', es: 'Buscar en estas columnas', ja: 'これらの列を検索', ar: 'ابحث في هذه الأعمدة', ko: '이 열에서 검색', tr: 'Bu sütunlarda ara' }),
  save: pick({ in: 'Simpan', zh: '保存', 'zh-TW': '保存', pt: 'Salvar', ru: 'Сохранить', en: 'Save', pl: 'Zapisz', fr: 'Enregistrer', de: 'Speichern', it: 'Salva', es: 'Guardar', ja: '保存', ar: 'حفظ', ko: '저장', tr: 'Kaydet' }),
  edit: pick({ in: 'Ubah', zh: '编辑', 'zh-TW': '編輯', pt: 'Editar', ru: 'Изменить', en: 'Edit', pl: 'Edytuj', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica', es: 'Editar', ja: '編集', ar: 'تعديل', ko: '수정', tr: 'Düzenle' }),
  delete: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', pt: 'Excluir', ru: 'Удалить', en: 'Delete', pl: 'Usuń', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', es: 'Eliminar', ja: '削除', ar: 'حذف', ko: '삭제', tr: 'Sil' }),
  // Same sentence `entity-list-view.tsx` and `dashboard-view.tsx` put on the same
  // confirm. A destructive control that reads differently on each surface reads as a
  // different operation.
  confirmDelete: pick({ in: 'Hapus catatan ini? Tindakan ini tidak dapat dibatalkan.', zh: '确定删除这条记录吗？此操作不可撤销。', 'zh-TW': '確定刪除這條記錄嗎？此操作不可撤銷。', pt: 'Excluir este registro? Esta ação não pode ser desfeita.', ru: 'Удалить эту запись? Отменить это будет нельзя.', en: 'Delete this record? This cannot be undone.', pl: 'Usunąć ten rekord? Tej operacji nie można cofnąć.', fr: 'Supprimer cet enregistrement ? Cette action est irréversible.', de: 'Diesen Datensatz löschen? Das lässt sich nicht rückgängig machen.', it: 'Eliminare questo record? L’operazione non è reversibile.', es: '¿Eliminar este registro? No se puede deshacer.', ja: 'このレコードを削除しますか？元に戻せません。', ar: 'حذف هذا السجل؟ لا يمكن التراجع عن ذلك.', ko: '이 레코드를 삭제할까요? 되돌릴 수 없습니다.', tr: 'Bu kayıt silinsin mi? Bu işlem geri alınamaz.' }),
  // The board card's refused step, the same sentence `lifecycle-stepper.tsx` puts on the
  // same refusal. A step this role may not take is drawn and disabled rather than
  // dropped, so the card has to be able to say why.
  transitionDenied: pick({ in: 'Tidak diizinkan untuk peran ini', zh: '当前角色无此权限', 'zh-TW': '當前角色無此權限', pt: 'Não permitido para este perfil', ru: 'Недоступно для этой роли', en: 'Not permitted for this role', pl: 'Niedozwolone dla tej roli', tr: 'Bu rol için izin verilmiyor', fr: 'Non autorisé pour ce rôle', de: 'Für diese Rolle nicht erlaubt', it: 'Non consentito per questo ruolo', es: 'No permitido para este rol', ja: 'この権限では許可されていません', ar: 'غير مسموح لهذا الدور', ko: '현재 역할에는 권한이 없습니다' }),
  // Drawn above a board only while its columns really are wider than the room they have —
  // `kanban-board.tsx` measures that against the DOM and asks for this line, rather than
  // holding a string of its own in a library imported by products in every language.
  //
  // The board already collapses to state chips at the widths where side-by-side columns
  // cannot fit at all. This is the remainder: a desk wide enough for the board but not for
  // every column of it, where the clipped columns were previously discoverable only by
  // dragging. 「平板端看板仍横向溢出，第三列以后内容被裁切，横向滚动提示不明显」.
  boardScroll: (count: number) => pick({ in: `${count} kolom — gulir ke samping untuk melihat sisanya`,
    zh: `共 ${count} 列，可横向滚动查看其余列`, 'zh-TW': `共 ${count} 列，可横向滚动查看其余列`,
    pt: `${count} colunas — role na horizontal para ver as demais`,
    ru: `колонок: ${count} — прокрутите вбок, чтобы увидеть остальные`, en: `${count} columns — scroll sideways to see the rest`, pl: `${count} kolumn — przewiń w bok, aby zobaczyć resztę`, es: `${count} columnas — desplázate en horizontal para ver el resto`, de: `${count} Spalten — seitlich scrollen, um den Rest zu sehen`, it: `${count} colonne — scorri lateralmente per vedere le altre`, fr: `${count} colonnes — faites défiler horizontalement pour voir le reste`, ja: `${count} 列 — 横スクロールで残りを表示`, ar: `${count} عموداً — مرّر أفقياً لرؤية الباقي`,
    ko: `총 ${count}개 열 — 가로로 스크롤해 나머지를 볼 수 있습니다`,
    tr: `${count} sütun — kalanları görmek için yana kaydırın`,
  }),
  // The create-only page's own success line. A dialog closes and the list behind it
  // grows by a row; a page that stays put has to say so itself.
  submitted: pick({ in: 'Terkirim.', zh: '已提交。', 'zh-TW': '已提交。', pt: 'Enviado.', ru: 'Отправлено.', en: 'Submitted.', pl: 'Wysłano.', fr: 'Envoyé.', de: 'Gesendet.', it: 'Inviato.', es: 'Enviado.', ja: '送信しました。', ar: 'تم الإرسال.', ko: '제출했습니다.', tr: 'Gönderildi.' }),
  // The settings page's own success line, and its own answer to 「在改哪一条」.
  // `submitted` above belongs to a create surface: a record was made. This page changed
  // one that already existed, and saying 「已提交」 there describes a different event.
  saved: pick({ in: 'Tersimpan.', zh: '已保存。', 'zh-TW': '已保存。', pt: 'Salvo.', ru: 'Сохранено.', en: 'Saved.', pl: 'Zapisano.', fr: 'Enregistré.', de: 'Gespeichert.', it: 'Salvato.', es: 'Guardado.', ja: '保存しました。', ar: 'تم الحفظ.', ko: '저장했습니다.', tr: 'Kaydedildi.' }),
  editing: (subject: string) => pick({ in: `Mengubah: ${subject}`,
    zh: `正在编辑：${subject}`, 'zh-TW': `正在編輯：${subject}`,
    pt: `Editando: ${subject}`,
    ru: `Редактирование: ${subject}`, en: `Editing: ${subject}`, pl: `Edycja: ${subject}`, es: `Editando: ${subject}`, de: `Bearbeiten: ${subject}`, it: `Modifica: ${subject}`, fr: `Modification : ${subject}`, ja: `編集中: ${subject}`, ar: `تعديل: ${subject}`,
    ko: `수정 중: ${subject}`,
    tr: `Düzenleniyor: ${subject}`,
  }),
  // Drawn in the action bar's error slot rather than by hiding the form: a role that may
  // read these settings and not change them should see what they are, and be told why the
  // save will not take, instead of meeting a page that looks writable until it is pressed.
  cannotUpdate: pick({ in: 'Peran Anda tidak dapat mengubah pengaturan ini.',
    zh: '当前角色无权修改这些设置。', 'zh-TW': '當前角色無權修改這些設置。',
    pt: 'Seu perfil não pode alterar estas configurações.',
    ru: 'Ваша роль не может менять эти настройки.', en: 'Your role cannot change these settings.', pl: 'Twoja rola nie może zmieniać tych ustawień.', fr: 'Votre rôle ne peut pas modifier ces réglages.', de: 'Ihre Rolle kann diese Einstellungen nicht ändern.', it: 'Il tuo ruolo non può modificare queste impostazioni.', es: 'Tu rol no puede cambiar estos ajustes.', ja: 'この権限では設定を変更できません。', ar: 'لا يمكن لدورك تغيير هذه الإعدادات.',
    ko: '현재 역할은 이 설정을 변경할 수 없습니다.',
    tr: 'Rolünüz bu ayarları değiştiremez.',
  }),
  // `GanttChart` defaults this to an English sentence, so every non-English product
  // rendered one — the same class of leak as the calendar's weekday row below.
  noDated: pick({ in: 'Tidak ada catatan bertanggal untuk ditempatkan pada linimasa.', zh: '没有带日期的记录可以排进时间线。', 'zh-TW': '沒有帶日期的記錄可以排進時間線。', pt: 'Nenhum registro com data para exibir na linha do tempo.', ru: 'Нет записей с датой, которые можно разместить на ленте времени.', en: 'No dated records to place on a timeline.', pl: 'Brak rekordów z datą do umieszczenia na osi czasu.', fr: 'Aucun enregistrement daté à placer sur une frise.', de: 'Keine datierten Datensätze für eine Zeitleiste.', it: 'Nessun record con data da collocare su una linea temporale.', es: 'No hay registros con fecha para situar en una línea de tiempo.', ja: 'タイムラインに載せる日付付きレコードがありません。', ar: 'لا توجد سجلات مؤرخة لوضعها على خط زمني.', ko: '타임라인에 배치할 날짜가 있는 레코드가 없습니다.', tr: 'Zaman çizelgesine yerleştirilecek tarihli kayıt yok.' }),
  // The heading over the schedule's own list of the month. Not 「记录」: the list is
  // this month's, and a heading that does not say so reads as the whole entity.
  //
  // Only ever rendered as the *fallback* of `agendaHeading` below. 「本月安排」 says
  // "this month", and `CalendarView`'s own month rule is explicitly not "this month":
  // it opens on now only if something is happening in it and on the busiest month
  // otherwise. On every product whose records sit in another month the heading was a
  // false statement about a grid that never said which month it was drawing.
  agenda: pick({ in: 'Bulan ini', zh: '本月安排', 'zh-TW': '本月安排', pt: 'Este mês', ru: 'Этот месяц', en: 'This month', pl: 'Ten miesiąc', fr: 'Ce mois-ci', de: 'Dieser Monat', it: 'Questo mese', es: 'Este mes', ja: '今月', ar: 'هذا الشهر', ko: '이번 달', tr: 'Bu ay' }),
  // The timeline's own heading over the same list. Not `agenda`: a Gantt draws whatever
  // span its records cover rather than one month, so 「本月安排」 would be a false
  // statement about most of them — the same mistake the calendar's heading made before
  // `agendaHeading` derived it from the month on the grid. This list is not scoped, so
  // it says only what it is.
  schedule: pick({ in: 'Rincian catatan', zh: '记录明细', 'zh-TW': '記錄明細', pt: 'Detalhes dos registros', ru: 'Карточка записи', en: 'Record details', pl: 'Szczegóły rekordu', fr: 'Détail de l’enregistrement', de: 'Datensatzdetails', it: 'Dettagli del record', es: 'Detalle del registro', ja: 'レコードの詳細', ar: 'تفاصيل السجل', ko: '레코드 상세', tr: 'Kayıt ayrıntıları' }),
};

// The month the grid is actually showing, as words. `month-scope.tsx` exports the same
// one line for the dashboard bar; kept separate rather than shared because this one is
// also what `agendaHeading` below reads, and the two files agree by having identical
// `Intl` options rather than by an import that would make this file's heading depend on
// the dashboard's scope module.
//
// run7's 出行团期 page drew six weeks of day cells — 42 cells over 601px at 1440 — with
// a weekday row, day numbers, three chips on the 26th/27th/28th, and nothing anywhere
// naming the month. The reader could recover it only from a date printed in the list
// underneath. A grid whose whole job is *when* has to answer that much on its own.
//
// `Intl` and not a written format: the month's name is the product's language, and every
// hardcoded 「N月」 in this repo has been a locale leak. No `day`, because the caption
// names a month and not a date.
const monthCaption = (month: Date) =>
  month.toLocaleDateString(CONTRACT.locale ?? 'zh-CN', { year: 'numeric', month: 'long' });

// …and the list under it takes the same words, so the two cannot disagree. `COPY.agenda`
// stays as the fallback for the one case where "this month" is exactly right and the
// caption would be noise: the month on the grid *is* the current one.
const agendaHeading = (month: Date, now: Date) => (
  month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth()
    ? COPY.agenda
    : monthCaption(month)
);

// The month grid's accessible name, in the product's language. `ScheduleCalendar` takes
// it as a prop for the same reason it takes `weekdayLabels`: the grid is forge's file and
// shared with hand-authored pages, and this renderer is the one holding the locale and
// the View's own title.
const calendarLabel = (title: string) => (pick({ in: `Kalender ${title}`, zh: `${title}日历`, 'zh-TW': `${title}日歷`, pt: `Calendário de ${title}`, ru: `Календарь: ${title}`, en: `${title} calendar`, pl: `Kalendarz: ${title}`, es: `Calendario de ${title}`, de: `Kalender ${title}`, it: `Calendario ${title}`, fr: `Calendrier ${title}`, ja: `${title} カレンダー`, ar: `تقويم ${title}`, ko: `${title} 캘린더`, tr: `${title} takvimi` }));

// `WEEKDAY_LABELS` and `CALENDAR_MIN_WIDTH` now live in `month-scope.tsx`. The dashboard's
// own month band draws the same grid from the same primitive, and two copies of the
// weekday row are two chances for one product to disagree with itself about what Monday
// is called — which is the whole reason they were passed explicitly in the first place.

// A date on an axis, in the product's language. The primitive falls back to
// `toLocaleDateString(undefined, ...)`, which reads the *browser's* locale — so a
// Chinese console opened in an English browser drew `Aug 27` down a timeline whose every
// other date was 8月27日.
const tickFormat = (() => {
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  try {
    const formatter = new Intl.DateTimeFormat(CONTRACT.locale || undefined, options);
    return (date: Date) => formatter.format(date);
  } catch {
    return (date: Date) => date.toLocaleDateString(undefined, options);
  }
})();

const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);

export function BoardView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const machine = CONTRACT.stateMachines.find(
    candidate => candidate.entity === entity && candidate.lifecycle
      && (!view.stateField || candidate.field === view.stateField),
  );
  const { transition } = useTransitionRecord(entity);
  const run = useRecordCommand(entity);
  // A board could not create a record and could not edit one. Both are declared commands
  // the contract grants on this entity, and the only mutation this surface offered was
  // dragging a card between columns — so browser QA reported `missing create entry` and
  // `missing update entry` against every Board View in the product (3 of 3 on one
  // measured run), and the `update` command went unverified because nothing could reach
  // its form. Dragging is a transition, not an edit: it changes one field, and the other
  // twelve had nowhere to be changed from.
  const { create, isPending: creating } = useCreateRecord(entity);
  const { update, isPending: updating } = useUpdateRecord(entity);
  // ...and could not remove one. `delete` was the third verb and the last to arrive, for
  // the same reason it arrived late on `DashboardView`: a board *looks* complete without
  // it. Measured on a real 63-View hotel console — 宴会订单管理, 服务任务, 销售机会管理,
  // 线索管理 each resolved to `Board`, each declared `delete`, every one of their roles
  // granted it and the server implemented it, and the product had no delete control for
  // any of them anywhere. `capabilities.undrawable` reported all four correctly on that
  // run; what it was asking for is this control, not a narrower report. Same defect class
  // as the delivered console scored 「删除模板 20 分得 0 —— 无删除入口」.
  //
  // On the card rather than in the header: the header's create is about the entity and a
  // delete is about one record, and the card is the only place on this surface that names
  // a record. The action row already wraps, so a fourth control costs a line, not a layout.
  const { remove } = useRemoveRecord(entity);
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);
  const [createOpen, setCreateOpen] = useState(false);
  const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
  const [editing, setEditing] = useState<DomainRecord | null>(null);
  const [editValues, setEditValues] = useState<Record<string, unknown>>({});
  // What a card, a day cell or a timeline entry is titled with: the record's name.
  // `primaryFieldOf` is its identifier, and a board of `WO-0142` cards tells an
  // operator nothing about which job is which — see record-naming.ts.
  const primaryField = displayFieldOf(entity, fields);
  const primary = primaryField?.name ?? 'id';
  // A card that reads `任务1号` and nothing else cannot be told from the card under it,
  // and a board whose cards cannot be told apart is not a board. The state is excluded
  // because the column the card sits in already says it, and the primary field because
  // it is the card's own title; what is left is chosen by declared type — the status,
  // the date, the owner, the amount — rather than by whichever field the domain author
  // happened to write second.
  //
  // Superseded where the View declares its own `columns`. The three-field summary above
  // is the right answer only when nothing was declared: `banquet-order-list` declares
  // seven columns and the card drew two of them, so browser QA reported `did not render
  // declared field title / customer / status / diningperiod / banquethall` — 11 findings
  // across the product's three boards. A declared projection is honoured exactly; only an
  // undeclared one is the renderer's to cut, which is the same rule `EntityListView`
  // follows and the one its own test is named after. The card's own title carries the
  // primary field, so that one is dropped from the list rather than printed twice.
  const declared = declaredSummaryFields(view, entity);
  const summary = declared
    // `machine.field` 也去掉：看板就是按它分的列，每张卡再印一行「审批状态 草稿」，等于把它
    // 所在那一列的标题抄在自己身上。未声明列的那条路（下面 `summaryFieldsFor`）本来就排除了
    // 它，声明了列的这条路没有——同一个判断，两条路答得不一样。
    // 浏览器 QA 那边安全：`exactFieldProjection` 只对 `EntityList` 开
    // （`browser-qa-collector.mjs` 里就是这一行），看板不按声明列逐个核。
    ? declared.filter(field => field.name !== primary && field.name !== machine?.field)
    : summaryFieldsFor(fields, {
      exclude: [primary, machine?.field ?? ''],
      limit: 3,
    });

  // The search this board never had, wired the same way `entity-list-view.tsx` wires its
  // own — the same hook, the same server-side term, the same rule about which fields it
  // covers. An acceptance review of a delivered console read 「BoardView 有状态 chips，但没
  // 有接入服务端已有的文本 query」 and scored 「查询宴会订单」 as reachable only by clicking
  // through states: on that product **32 of 62 Views were boards**, so the surface with no
  // way to find a record was the majority of the product.
  //
  // Scoped to what the card draws — its title and its summary fields — for the reason the
  // list gives about its columns: a match on a field the reader cannot see is a card that
  // appears in a column for no visible reason. That is why the projection above is computed
  // here rather than after the fetch; `useRecords` needs the field list at call time.
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim();
  // Searched on every surface, scoped or not: this one reads `useRecords` either way (see
  // the note under it), and `manusDomain.query` — which the list uses — now takes the term
  // as well. The guard that used to stand here hid a working box.
  const searchable = true;
  const searchScope = [primary, ...summary.map(field => field.name)];
  // The entity argument is left exactly as it was. `EntityListView` swaps it for `''` and
  // resolves `view.query` through `useDeclaredQuery`; this surface never did, and making it
  // do so here would take a query-scoped board from listing the wrong records to listing
  // none. `searchable` is the part that belongs to this change.
  const { data, isPending, isError: failed, refetch } = useRecords(entity, {
    ...(query ? { query } : {}),
    fields: searchScope,
    ...(view.refreshSeconds ? { refreshMs: view.refreshSeconds * 1000 } : {}),
  });
  const retry = () => { void refetch(); };
  const records = (data ?? []) as readonly DomainRecord[];
  // The declared set, for deciding whether a card carries an action row at all. Which
  // commands a given card offers is asked per record below -- a board column of records
  // in different states offers different commands in each card, which is the whole point
  // of a board.
  const customActions = customActionsFor(entity, undefined, permissions.actions);
  // Both halves, the same pair `EntityListView` asks: the role's grant and the View's own
  // declared verb. A View that declares no `delete` is a read-mostly surface over an
  // entity somebody else maintains, and the grant alone must not add a control to it.
  const removable = permissions.canDelete && viewAllows(view, 'delete');
  // Asked again per card, where there is a record to ask about — `removable` is the
  // surface's answer and cannot see a row scope. Same reasoning as `entity-list-view`.
  const mayRemove = (record: DomainRecord) => removable && recordCan(record, 'delete');
  const imageField = imageFieldOf(entity, permissions.readableFields);
  if (!machine) return <EntityListView view={view} />;

  // Each board column carries its state's own tone — from the palette the rest of the
  // product already colours that state with, not from where the state sits in the list.
  //
  // The first cut cycled five `--business-status-*` tones by declared index, which is the
  // exact rule `status-tone.tsx` derived, measured and then deleted: "the index fallback
  // is gone with it. It was the source of every arbitrary colour here." A board is where
  // it did the most damage, because a column heading is a *large* piece of colour.
  // Measured on a scaffolded ground-handling console, five states — 排队中 / Dispatched /
  // Working / 已完成 / Missed — took info / success / warning / danger / neutral in that
  // order, so **已完成 was drawn in the danger tone and Missed in the neutral one**: the
  // finished column read as the failure and the missed column read as unremarkable. The
  // same two states rendered green and grey as chips on the cards *inside* those columns,
  // on the same screen.
  //
  // `statusAppearance` is what the chip calls, so the board and the chip can no longer
  // disagree: an outcome word earns a semantic tone, everything else is told apart by the
  // pack's categorical `--chart-*` palette, and a state means one colour everywhere in the
  // product. It returns a value (a `color-mix`, not a utility), so it arrives through
  // `accentStyle` — Tailwind can only generate classes it can read as literal text.
  //
  // The declared polarity is read once for the whole column set and handed to every
  // heading, through the same `declaredPolarity` the chip goes through. Both halves of "one
  // colour everywhere" have to be answered from the *same* input: giving the chip the
  // declaration and leaving the board on the lexicon reproduces the exact failure recorded
  // above, with 已完成 green on a card sitting under a grey 已完成 heading.
  const polarity = declaredPolarity(entity, machine.field);
  const columns = machine.states.map(state => ({
    id: state,
    // The heading a reader sees, not the enum value it groups by. `id` stays the raw
    // state because that is what the records carry.
    label: optionLabel(entity, machine.field, state),
    accentStyle: statusAppearance(machine.states, state,
      value => optionLabel(entity, machine.field, value), polarity),
  }));

  return (
    <ReadGate entity={entity}>
      <ViewRoot viewId={view.id} className={cn(PAGE_WIDE, PAGE_STACK, PAGE_PAD)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className={TITLE_PAGE}>{view.title}</h1>
          {/* The same box, the same place and the same measured classes as the list's: a
              line of its own under `sm` — a zero-basis `flex-1` box next to a title and a
              create button measured 54px there — and the remainder of the row above it. */}
          {searchable && (
            <div className={cn(
              'relative min-w-0 order-last w-full',
              'sm:order-none sm:w-auto sm:flex-1 sm:max-w-xs',
            )}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                /* The server truncates a term past 200 characters rather than refusing the
                   read (`manus-domain/router.ts`'s `SEARCH_TERM_LIMIT`). Bounding the box
                   at the same number keeps the term that was typed and the term that was
                   searched the same string, so nobody reads results for a term they cannot
                   see. */
                maxLength={200}
                value={search}
                aria-label={COPY.search}
                placeholder={COPY.search}
                onChange={event => setSearch(event.target.value)}
                className="ps-9"
              />
            </div>
          )}
          {permissions.canCreate && viewAllows(view, 'create') && (
            <RecordFormDialog
              entity={entity}
              mode="create"
              stateField={view.stateField}
              open={createOpen}
              onOpenChange={setCreateOpen}
              fields={fields}
              relationOptions={relationOptions}
              relationStates={relationStates}
              values={createValues}
              onChange={(name, value) => setCreateValues(prev => ({ ...prev, [name]: value }))}
              onSubmit={async () => { await create(createValues); reportCreated(); setCreateValues({}); setCreateOpen(false); }}
              pending={creating}
              trigger={(
                <DialogTrigger asChild>
                  <ActionButton action="create" className={PRIMARY_ACTION} onAction={() => setCreateOpen(true)}>
                    <Plus className="me-1.5 size-4" aria-hidden="true" />{COPY.create}
                  </ActionButton>
                </DialogTrigger>
              )}
            />
          )}
        </div>
        {/* The board's columns already are the distribution, so this draws only the total
            the board has nowhere else to put. See `collection-summary.tsx`: 8 of this
            console's 16 boards ended in the top half of the first screen, each one short by
            a single row. */}
        <CollectionSummary
          entity={entity}
          fields={fields}
          records={records}
          breakdown={false}
        />

        {/* Above the board, not instead of it. An empty Kanban still shows the
            lifecycle as columns, which is real information about the entity; what it
            cannot say on its own is *why* every column is empty.

            `!isPending` is the correction: `records` is `[]` while the request is in
            flight, so this block rendered 「还没有…」 over every board for as long as the
            fetch took and then replaced it with rows. "Nothing exists" and "not here
            yet" are opposite facts and the reader acts on them differently. */}
        {failed && <LoadFailure onRetry={retry} />}
        {/* Which emptiness it is. A board that says 「还没有第一条记录」 to somebody who
            has just typed a term tells them their filter broke the page. */}
        {!failed && !isPending && records.length === 0 && (
          <EmptyState entity={entity} reason={query ? 'filtered' : 'empty'} />
        )}
        {isPending ? (
          // The lifecycle's own columns, with card-shaped skeletons in them. The board
          // was the one surface that drew literally nothing during a request — the
          // capability table recorded that as `loadingState: false` for three kinds, and
          // this is the first of the three.
          <div className="flex gap-4 overflow-x-auto pb-2" aria-busy="true">
            {columns.map(column => (
              <div
                key={column.id}
                /* The surface radius, not the control one. Tailwind's `rounded-lg`
                   resolves to `--radius`, which the theme aliases to the control radius —
                   so a board drew its columns at the radius of a button while every other
                   surface used the surface radius. Browser QA reported `the product
                   disagrees with itself about the frame around a record: r12 (58 Views)
                   vs r8 (the three boards)`, and the boards were the wrong ones. Prose
                   above the attribute, never inside it: the style gate reads `className`
                   contents for class names. */
                className={cn(
                  'flex min-h-[12rem] min-w-64 flex-1 flex-col gap-3 border p-3', SURFACE_RADIUS,
                  'bg-muted/40',
                )}
              >
                {/* The same header band the real board draws, in the same colours. A
                    skeleton whose columns are unpainted and whose headings are bare text
                    is a second layout that resolves into the first one, and the swap is
                    the flicker a reader sees as the page failing and then working. */}
                <div
                  className="rounded-md border bg-background px-2.5 py-1.5 text-sm font-semibold"
                  style={column.accentStyle}
                >
                  {column.label}
                </div>
                <div className={cn(SURFACE, 'p-3')}><LoadingLines lines={2} /></div>
                <div className={cn(SURFACE, 'p-3')}><LoadingLines lines={2} /></div>
              </div>
            ))}
          </div>
        ) : (
        <KanbanBoard
          columns={columns}
          items={records}
          // A column is a place work sits, so it keeps a shape whether or not anything is
          // in it, and the drop target for a move is the column rather than the card at
          // its top.
          //
          // The floor was `24rem` — 384px, chosen to fill a page a three-card board left
          // ~700px of nothing under. Measured on a five-column board with one card in
          // each: the cards are 170px, so every column carried **214px of visible hole**
          // and the page below the board was still 400px empty. It moved the emptiness
          // into the columns rather than removing it, and a column that is half air reads
          // as a container that failed to load. 12rem is a drop target that still looks
          // like one, and a board with real work in it grows past this on its own.
          /* The floor and the radius. `kanban-board.tsx` hardcodes `rounded-lg` on its
             column, which resolves to the *control* radius — so a board's columns were
             the only frames in the product drawn at 8px while the other 58 Views used
             the surface radius, and browser QA reported the three boards as the whole of
             `the product disagrees with itself about the frame around a record`. The
             card inside is already `SURFACE` and was never the outlier. Passed through
             the prop the primitive declares rather than edited there: that file is
             forge's and is shared with hand-authored pages; `cn()` merges radius classes,
             so the later one wins. */
          columnClassName={cn('min-h-[12rem]', SURFACE_RADIUS)}
          scrollHint={COPY.boardScroll}
          keyOf={record => record.id}
          columnOf={record => String(record[machine.field] ?? '')}
          // 卡片上特意不印它（见上面 `summary` 那段：印了就是把自己那一列的标题抄一遍），
          // 所以整块看板里说得出「这是 state」的只有列头。声明的列里有它，浏览器 QA 就按
          // 「渲染了没有」问，答案是渲染了——只是以位置的方式，DOM 里没有一个节点这么说。
          groupField={machine.field}
          renderItem={record => {
          const recordCommands = customActionsFor(entity, record, permissions.actions);
          // 「业务方提交」的药丸 + 同名的命令，同一张卡上下各一个——一份交付出去的合同审批
          // 看板上四张卡全是这样。字面相同的那一对里留命令、去药丸：药丸只改状态，会把工作流
          // 剩下那半跳过。字面不同的仍然都画。
          const drawnTransitions = withoutSupersededTransitions(
            recordTransitions(machine, record, permissions.transitions),
            recordCommands,
            machine,
            transitionLabel,
          );
          return (
            // `data-record-id` on the card wrapper, the same place `record-table.tsx`
            // puts it on a `<tr>` and `record-cards.tsx` on a card. This surface was the
            // one collection that rendered records without it, so every record-level
            // check — this repo's browser QA and the visual pass alike — read a board
            // with six cards on it as a board with nothing on it, and the checks that
            // depend on "does this page show records" silently passed by being blind.
            /* `ELEVATION_ON_HOVER` because the card is the one element on this surface
               that can be picked up. Nothing is raised at rest here either — the column's
               recessed track is what makes the card read as a figure — but a shadow under
               the pointer is the only thing that says "this one moves", and the board is
               the surface where that sentence is the whole interaction. */
            /* `@container`:这张卡在窄列里(16rem)和在整宽列里是两种排法,而决定它的是**列有多宽**
               不是视口有多宽 —— 窄视口下看板会折叠成「芯片选一列、那一列占满整宽」,同一块卡片
               于是从 240px 变成 760px。下面的摘要在窄列里是「标签左、值右」的竖排,在整宽列里那
               会拉成一行两个字加一片空白(用户实测截图:三行摘要撑出一张几乎全空的卡)。 */
            <div
              data-record-id={record.id}
              className={cn(
                // 查询的是**列**的宽度(`@container` 在 `kanban-board.tsx` 的列上):元素查询不了自己,
                // 上一版把 `@container` 和 `@md:` 写在同一个元素上,于是这一支从没生效过。
                'space-y-2 text-sm', SURFACE, SURFACE_PAD, ELEVATION_ON_HOVER,
                // 整宽时两栏:内容在左、动作在右。`[&>*:last-child]` 只抓最后一个孩子(动作那一排),
                // 图片字段在不在都不影响,不必为它多包一层 div。
                '@md:flex @md:flex-wrap @md:items-center @md:justify-between @md:gap-x-6 @md:space-y-0',
                '@md:[&>*:last-child]:ms-auto',
              )}
            >
              {imageField && (
                <RecordThumb value={record[imageField]} fit={imageFitOf(entity, imageField)} className="h-24 w-full rounded-md" />
              )}
              {/* Two lines, then stop. A column is 16rem wide and a card whose title runs
                  to five lines buries the fields under it that say which record it is. */}
              {/* Both markers, and the pair is the point. The pass reads *which* fields a
                  surface shows from `[data-field-name], [data-column], th, dt, label` and
                  reads whether each one carries a value from `data-field-value` — a table
                  satisfies the first through its `<th>` and the second through its cells.
                  A card has no header row, so the one element that draws the title has to
                  say both things itself. Marked with `data-field-value` alone it still
                  reported `did not render declared field title`: the value was there and
                  nothing on the page said which field it was. */}
              <p
                data-field-name={primary}
                data-field-value={primary}
                className="line-clamp-2 font-medium"
              >
                {formatFieldValue(record[primary], { type: primaryField?.type })}
              </p>
              {summary.length > 0 && (
                <dl className="space-y-1 text-xs @md:flex @md:flex-wrap @md:gap-x-5 @md:space-y-0">
                  {summary.map(field => (
                    <div key={field.name} className="flex items-baseline justify-between gap-2 @md:justify-start @md:gap-1.5">
                      {/* `dt`/`dd` with the field markers, not two spans: browser QA
                          counts a declared field as bound only when the value sits with
                          its label in that relationship. */}
                      <dt data-field-name={field.name} className={cn('shrink-0', MICRO_LABEL)}>
                        {field.label}
                      </dt>
                      {/* `truncate` on the numeric branch too. It was only on the text
                          one, which meant a long id, reference or amount-with-a-note in a
                          numeric column grew the card while a long name next to it
                          clipped — the same field row behaving two ways. Board cards sit
                          in a column beside each other, so an unbounded value costs the
                          whole column its rhythm: measured at 390 with an 85-character
                          value, the card went from 110px to 254px tall. See SummaryPairs
                          in record-cards.tsx for why this needs no `min-w-0`. */}
                      {/* The amount is the largest thing on a payment card, and on
                          every other card it changes nothing.

                          A card's rows are all `text-xs`, which is right for a date, an
                          owner or a reference and wrong for the one field the record is
                          *about*. A reviewer of the delivered banquet console read a
                          收款记录 card and could not find what had been paid — the amount
                          was the same size as 收款时间 beside it, in a list of six rows
                          with no ranking between them. Money is the one type where that
                          is structural rather than a matter of taste: a payment, a
                          deposit or an invoice is a number with context attached, and
                          the context reads fine small.

                          `isMoneyField`, not `isNumericField` — a quantity, a rating or a
                          duration is a fact about the record like any other, and
                          promoting all of them would restore exactly the flatness this
                          fixes, one size up. Alignment and the tabular figures are
                          unchanged: they come from the same `NUMERIC_CELL_CLASS` either
                          way, so a money row still lines up with a quantity row above
                          it. */}
                      <dd
                        data-field-value={field.name}
                        className={cn(
                          'truncate',
                          isNumericField(field.type) ? NUMERIC_CELL_CLASS : 'text-end',
                          isMoneyField(field.type) && 'text-sm font-semibold text-foreground',
                        )}
                      >
                        {field.options && field.options.length > 0
                          ? <StatusChip state={String(record[field.name] ?? '')} states={field.options} entity={entity} field={field.name} />
                          : <FieldValue field={field} value={record[field.name]} />}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {/* The board's own lifecycle controls, on the card.
`state-transition:<view>:missing-control` is what a board reports without them, and it
                  was reported against a real freediving console and a real content studio
                  in the same benchmark run. The reason both times was the same: this was
                  the one collection surface in the fragment with neither an inline stepper
                  nor a `RecordDetailDialog` behind its rows, so the only way to move a card
                  was to drag it. `EntityListView`, `CalendarView`, `TimelineView` and
                  `DashboardView` all open the dialog and the dialog carries
                  `LifecycleStepper`; a board carried nothing.

                  Dragging is not a control. Native HTML5 drag-and-drop does not fire on
                  touch at all, so every board in the product was read-only for state on a
                  phone — which is why the freediving lane failed at `mobile` and passed at
                  `desktop`, on the same page and the same records. It is also not keyboard
                  reachable, and it says nothing about *which* states a card may move to:
                  the board draws seven columns and the contract permits two of them from
                  here.

                  The states this record can actually reach, not the machine's whole edge
                  list. `useTransitions` answers exactly this and is a hook, so it cannot be
                  called once per card; `recordTransitions` is its body with the grant list
                  passed in. A step this role may not take stays drawn and disabled — the
                  rule `LifecycleStepper` already follows, because a lifecycle whose refused
                  steps vanish reads as a shorter lifecycle. */}
              {/* The row is drawn when anything on it is, and each control asks its own
                  permission — the delete is `canDelete`, and hanging it under the
                  `canUpdate` this row used to be gated on as a whole would have made an
                  update-less role's delete grant undrawable for a second reason. */}
              {((permissions.canUpdate && recordCan(record, 'update') && (drawnTransitions.length > 0 || customActions.length > 0 || viewAllows(view, 'update'))) || mayRemove(record)) && (
                /* A footer, divided from the fields above it. The row used to sit in the
                   card's own `space-y-2` with nothing between it and the last value, so a
                   card read as one undifferentiated column of six things — three facts and
                   three controls at the same weight, in the same grey, with no line saying
                   where reading stops and pressing starts. */
                /* 整宽的卡(折叠成单列时)把这一排挪到内容右边:一张 760px 宽的卡在左边放三行字、
                   在下一行左端放四个按钮,右边那半屏是空的。窄列里仍是独立一排,上面那条分隔线
                   是「读到这里为止,下面是按的」的分界,只在竖排时才需要。 */
                <div className="flex flex-wrap items-center gap-1 border-t border-border/70 pt-2 @md:border-t-0 @md:pt-0">
                  {permissions.canUpdate && recordCan(record, 'update') && drawnTransitions.map(step => (
                    <ActionButton
                      key={`${step.to}-${step.label}`}
                      action="transition"
                      data-transition-to={step.to}
                      disabled={step.allowed === false}
                      /* Framed, where 编辑 and 删除 stay quiet. Moving the record is what a
                         board is *for* — it is the surface's whole verb — and it was drawn
                         in the borderless spelling reserved for the third control on a
                         row, so 派发任务 and 编辑 were the same grey text at the same
                         weight and the pipeline step was the harder of the two to find.
                         `CARD_ACTION` is the same frame `lifecycle-stepper.tsx` already
                         draws the same transition as inside a detail dialog, so one
                         lifecycle step no longer looks like two different controls
                         depending on which page it is reached from. */
                      className={cn(CARD_ACTION, step.allowed === false && 'cursor-not-allowed opacity-50')}
                      title={step.allowed === false ? COPY.transitionDenied : undefined}
                      onAction={async () => {
                        if (step.allowed === false) return;
                        // 一按就走，除非契约说这一步回不来——见 `confirmIrreversibleTransition`。
                        // 「误触可能改变真实业务状态」说的就是这一行：办理退住和编辑并排，
                        // 权重接近，而其中一个没有回头路。
                        if (!(await confirmIrreversibleTransition(machine, step.to, record[primary]))) return;
                        reportFailure(() => transition(record, step.to));
                      }}
                    >
                      {transitionLabel(step)}
                    </ActionButton>
                  ))}
                  {permissions.canUpdate && viewAllows(view, 'update') && (
                    <ActionButton
                      action="update"
                      /* 只画铅笔。看板卡是 16rem 宽,而这一排上真正属于看板的动词是上面那些
                         生命周期步骤;`编辑` 和 `删除` 带着字并排,四个控件换行成两排,实测
                         1440 的订单看板一张卡 223px 高里有 70px 是按钮。图标 + `title` +
                         `aria-label`,命中区仍是 `ICON_ACTION` 的 44x44。 */
                      className={ICON_ACTION}
                      title={COPY.edit}
                      aria-label={recordActionName(COPY.edit, entity, record)}
                      onAction={() => { setEditing(record); setEditValues(record); }}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </ActionButton>
                  )}
                  {/* Minus the pills above, the same subtraction `EntityDetailView` makes.
                      This board already drew 归档任务 — a command whose entire workflow is
                      `-> 已废弃` — beside a lifecycle that now offers 废弃任务 to the same
                      state, which is one edge offered twice under two names. */}
                  {permissions.canUpdate && withoutDrawnTransitions(
                    recordCommands,
                    drawnTransitions,
                    machine ?? null,
                  ).map(customAction => (
                    <ActionButton
                      key={customAction.id}
                      action={customAction.id}
                      className={QUIET_ACTION}
                      onAction={async () => { if (await confirmIrreversibleCommand(entity, customAction, record)) run(record, customAction.id); }}
                    >
                      {customAction.label}
                    </ActionButton>
                  ))}
                  {/* Behind a native confirm, the same one the table row and the
                      dashboard preview row use. Last in the row and in the destructive
                      tone: a card is 16rem wide and this is the one control on it that
                      cannot be undone. */}
                  {mayRemove(record) && (
                    <ActionButton
                      action="delete"
                      className={cn(QUIET_DESTRUCTIVE, 'min-w-11')}
                      title={COPY.delete}
                      aria-label={recordActionName(COPY.delete, entity, record)}
                      onAction={async () => {
                        if (await requestConfirm(COPY.confirmDelete)) reportFailure(() => remove(record));
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
          );
          }}
          onMove={permissions.canUpdate
            ? (key, toColumn) => {
              const record = records.find(candidate => candidate.id === key);
              // Dropping a card is an update of that card. The grant is checked again
              // against the record the drag actually landed on, so a role scoped to its
              // own rows cannot move somebody else's column to column.
              if (record && recordCan(record, 'update')) reportFailure(() => transition(record, toColumn));
            }
            : undefined}
        />
        )}
        <RecordFormDialog
          entity={entity}
          mode="update"
          open={editing !== null}
          onOpenChange={open => { if (!open) setEditing(null); }}
          fields={fields}
          relationOptions={relationOptions}
          relationStates={relationStates}
          values={editValues}
          onChange={(name, value) => setEditValues(prev => ({ ...prev, [name]: value }))}
          onSubmit={async () => {
            if (!editing) return;
            await saveEditWithUndo(editing, editValues, update);
            setEditing(null);
          }}
          pending={updating}
          subject={editing ? String(editing[primary] ?? editing.id) : undefined}
        />
      </ViewRoot>
    </ReadGate>
  );
}

export function CalendarView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const dateField = fields.find(field => DATE_TYPES.has(String(field.type ?? '').toLowerCase()));
  const primaryField = displayFieldOf(entity, fields);
  const primary = primaryField?.name ?? 'id';
  // The same search the board and the list carry, over what *this* surface lets a reader
  // see: the record's own name plus the agenda's projection under the month grid. Both
  // draw a `RecordAgenda`, so the scope is `agendaFieldsFor` rather than a second guess at
  // the same question — the grid already placed every row on its own date.
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim();
  const searchable = true;
  const searchScope = [primary, ...agendaFieldsFor(view, entity, fields, {
    primary, exclude: dateField ? [dateField.name] : [],
  }).map(field => field.name)];
  const { data, isPending, isError: failed, refetch } = useRecords(entity, {
    ...(query ? { query } : {}),
    fields: searchScope,
    ...(view.refreshSeconds ? { refreshMs: view.refreshSeconds * 1000 } : {}),
  });
  const retry = () => { void refetch(); };
  const records = (data ?? []) as readonly DomainRecord[];
  const [viewing, setViewing] = useState<DomainRecord | null>(null);
  // 网格壳按**容器**宽度(`CALENDAR_GRID_SHELL`,`@3xl`)藏起来时,议程就是读者看得见的那份记录,
  // 记录标记要落在它身上;网格露着时不标,否则同一条 id 在一屏上数成两份。只按视口判不行:
  // 1024px 的视口里容器只有 752px,网格 0×0,议程没有标记,浏览器 QA 在三个视口各报一条 major。
  // 壳在数据到齐之前是另一只(`aria-busy` 那只,没有 ref),所以用 callback ref 拿真正挂上来的
  // 那个节点,而不是在首次 effect 里读一个还是 null 的 ref。
  const [gridShell, setGridShell] = useState<HTMLDivElement | null>(null);
  const [gridHidden, setGridHidden] = useState(false);
  useEffect(() => {
    if (!gridShell) return undefined;
    const measure = () => setGridHidden(gridShell.getBoundingClientRect().width === 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(gridShell.parentElement ?? gridShell);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [gridShell]);
  // The same gap `BoardView` closed one function up, and for the same reason: a schedule
  // could open a record and drive its lifecycle, and could not add a shift or change one.
  // `shift-calendar` on a cold-chain warehouse console declares `create`, `update` and
  // `delete` on `ShiftAssignment` and shipped a read-only month — browser QA reported
  // `shift-calendar:missing create entry` and `:missing update entry` against a page whose
  // whole job is rostering. A transition is not an edit: it moves one field, and a shift's
  // date, post and person had nowhere to be changed from.
  const { create, isPending: creating } = useCreateRecord(entity);
  const { update, isPending: updating } = useUpdateRecord(entity);
  // ...and could not remove one. `delete` was the third verb and the last to arrive, the
  // same order it arrived in on `BoardView` and `DashboardView`, and for a reason that
  // was recorded as a constraint on the wrong element: `render-capabilities.mjs` said a
  // day cell is ~100px and cannot hold a third target, least of all a destructive one.
  // True of the cell, and read as true of the page.
  //
  // Measured across the eight-PRD evaluation set: 5 of 5 Calendar Views, in four separate
  // products, declared `delete` on their entity, held the grant, ran a server that
  // implements it, and shipped no delete control on the page — `capabilities.undrawable`
  // named every one of them and each delivery report explained the warning away by
  // pointing at the *list* View over the same entity. Four products explaining the same
  // warning away is the renderer's finding, not four contracts'.
  //
  // The control goes on the agenda row under the grid, which is a full-width list item
  // and not a day cell, so the constraint that ruled the cell out says nothing about it.
  // A record outside the month on screen is reached the same way it is edited: with the
  // month stepper.
  const { remove } = useRemoveRecord(entity);
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);
  const [createOpen, setCreateOpen] = useState(false);
  const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
  const [editing, setEditing] = useState<DomainRecord | null>(null);
  const [editValues, setEditValues] = useState<Record<string, unknown>>({});
  const canEdit = permissions.canUpdate && viewAllows(view, 'update');
  // Both halves, the same pair `BoardView` and `EntityListView` ask: the role's grant and
  // the View's own declared verb. A View that declares no `delete` is a read-mostly
  // surface over an entity somebody else maintains, and the grant alone must not add a
  // control to it.
  const canRemove = permissions.canDelete && viewAllows(view, 'delete');

  const calendarRecords = useMemo(() => (dateField ? records : [])
    .map(record => {
      const raw = record[dateField!.name];
      const parsed = raw ? new Date(String(raw)) : null;
      return parsed && !Number.isNaN(parsed.getTime())
        ? { id: record.id, date: parsed, label: formatFieldValue(record[primary], { type: primaryField?.type }) }
        : null;
    })
    .filter((entry): entry is { id: string; date: Date; label: string } => entry !== null),
  [dateField, records, primary, fields]);

  // Which month the grid opens on, and — since this change — which month it is *on*.
  //
  // The rule that picks the opening month is unchanged and now lives in
  // `month-scope.tsx` as `openingMonth`, because the dashboard's own scope bar needs the
  // identical one: this month if anything is happening in it (that is the question a
  // schedule is opened to answer), otherwise the busiest month, ties going to the
  // earliest so the choice does not depend on iteration order. The primitive's own
  // default was "the month of the first record", i.e. whatever order the API answered in.
  //
  // What is new is that it was only ever *derived*. A month grid with no way to reach the
  // next month is a calendar that cannot be used as one, and no product in the corpus had
  // one: an acceptance review of a hotel console listed 「无法返回本月、切换月份」 among
  // its P0s and it was true of all 416 packs. `chosen` wins once the reader has moved,
  // so a refetch cannot slide the grid out from under them.
  const [chosen, setChosen] = useState<Date | null>(null);
  const month = chosen ?? openingMonth(calendarRecords.map(entry => entry.date));

  // The list under the grid is the only place a month can draw the fields the View
  // declares — a day cell is a seventh of the grid wide and holds one chip per record, so
  // the only field a calendar ever rendered was the record's own name. `RecordAgenda`
  // owns that projection now, and the timeline one function down draws its rows from the
  // same component for the same reason; see `record-agenda.tsx` for the measurement.
  //
  // This month's records in time order. Not every record: the list sits under a month and
  // a list that disagrees with the grid above it is two answers to one question.
  const agenda = useMemo(() => {
    const monthKey = month.getFullYear() * 12 + month.getMonth();
    const dates = new Map(calendarRecords.map(entry => [entry.id, entry.date]));
    return records
      .filter(record => {
        const date = dates.get(record.id);
        return date ? date.getFullYear() * 12 + date.getMonth() === monthKey : false;
      })
      .sort((left, right) => dates.get(left.id)!.getTime() - dates.get(right.id)!.getTime());
  }, [calendarRecords, month, records]);

  if (!dateField) return <EntityListView view={view} />;

  return (
    <ReadGate entity={entity}>
      {/* `data-view="CalendarView"`, because the grid below has to be findable as a date
          grid in every language. Browser QA accepts three spellings and the other two are
          an `aria-label` containing "calendar" or 「日历」 — which is the product's own
          accessible name, so an Arabic or Japanese schedule could never match them. This
          marker is locale-free and names the structure that is actually rendering. */}
      {/* `@container`:月格问的是「我这里放得下 52rem 吗」,而不是「视口有多宽」。
          整页视图要减掉侧栏和内边距,仪表盘带还要再减一层面板 —— 同一个视口宽度下
          两边剩余的地方差好几百像素。见 `CALENDAR_GRID_SHELL`:没有这个祖先,
          那条容器查询在任何宽度都不匹配,月格会彻底消失而不是回退。 */}
      <ViewRoot viewId={view.id} data-view="CalendarView" className={cn('@container', PAGE_WIDE, PAGE_STACK, PAGE_PAD)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className={TITLE_PAGE}>{view.title}</h1>
          {/* The board's box, verbatim: the same control on three surfaces has to read as
              one control. Classes measured there — a line of its own under `sm`. */}
          {searchable && (
            <div className={cn(
              'relative min-w-0 order-last w-full',
              'sm:order-none sm:w-auto sm:flex-1 sm:max-w-xs',
            )}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                /* The server truncates a term past 200 characters rather than refusing the
                   read (`manus-domain/router.ts`'s `SEARCH_TERM_LIMIT`). Bounding the box
                   at the same number keeps the term that was typed and the term that was
                   searched the same string, so nobody reads results for a term they cannot
                   see. */
                maxLength={200}
                value={search}
                aria-label={COPY.search}
                placeholder={COPY.search}
                onChange={event => setSearch(event.target.value)}
                className="ps-9"
              />
            </div>
          )}
          {permissions.canCreate && viewAllows(view, 'create') && (
            <RecordFormDialog
              entity={entity}
              mode="create"
              stateField={view.stateField}
              open={createOpen}
              onOpenChange={setCreateOpen}
              fields={fields}
              relationOptions={relationOptions}
              relationStates={relationStates}
              values={createValues}
              onChange={(name, value) => setCreateValues(prev => ({ ...prev, [name]: value }))}
              onSubmit={async () => { await create(createValues); reportCreated(); setCreateValues({}); setCreateOpen(false); }}
              pending={creating}
              trigger={(
                <DialogTrigger asChild>
                  <ActionButton action="create" className={PRIMARY_ACTION} onAction={() => setCreateOpen(true)}>
                    <Plus className="me-1.5 size-4" aria-hidden="true" />{COPY.create}
                  </ActionButton>
                </DialogTrigger>
              )}
            />
          )}
        </div>
        {/* Guarded on `isPending` as well as on the count: the skeleton below draws
            while the request is in flight, and an unguarded empty state drew "there is
            nothing" over the top of it. */}
        {failed && <LoadFailure onRetry={retry} />}
        {/* Which emptiness it is — the same distinction the board draws. */}
        {!failed && !isPending && calendarRecords.length === 0 && (
          <EmptyState entity={entity} reason={query ? 'filtered' : 'empty'} />
        )}
        {/* Each entry on the grid opens its own record, rather than the day cell opening
            one of the several records that share it. `ScheduleCalendar` has offered both
            hooks since it was written — `onSelectDay(day, records)` and this one — and
            the adapter passed neither, which is the whole reason an entity whose only
            surface is a schedule declared a lifecycle no one could drive.

            `renderRecord` and not `onSelectDay` because a day is not a record: a Tuesday
            with three appointments would have to pick one, and picking the first is a
            product deciding for the reader which of three things they meant. */}
        {isPending ? (
          // Six weeks of day cells at the height the real grid will be. Without it the
          // page drew its title over nothing at all until the records landed.
          <div className={CALENDAR_GRID_SHELL} aria-busy="true">
            <div className={cn('grid grid-cols-7 gap-px bg-border', CALENDAR_MIN_WIDTH)}>
              {Array.from({ length: 42 }, (_, index) => (
                <div key={index} className="min-h-24 bg-background p-1.5">
                  <LoadingLines lines={1} className="space-y-1" />
                </div>
              ))}
            </div>
          </div>
        ) : (
        // Same floor as the skeleton above — see `CALENDAR_MIN_WIDTH`.
        <div>
        {/* Outside the scroll container on purpose. The grid is `min-w-[52rem]` and
            scrolls horizontally on a phone — at 390 run7's month showed three of its
            seven columns — so a caption placed inside it would slide off the screen
            with the Thursdays. */}
        {/* The caption is inside the stepper now — it is the thing the arrows change, and
            a label that sits apart from its own controls is read as a heading. */}
        <MonthStepper month={month} onChange={setChosen} className="pb-2" />
        <div ref={setGridShell} className={CALENDAR_GRID_SHELL}>
        <div className={CALENDAR_MIN_WIDTH}>
        <ScheduleCalendar
          month={month}
          weekdayLabels={WEEKDAY_LABELS}
          label={calendarLabel(view.title)}
          records={calendarRecords}
          renderRecord={entry => (
            // The chip reads the record; the pencil beside it changes one. Two controls
            // rather than one chip that does both: a schedule is read far more often than
            // it is edited, and a chip that opened an edit form would put a form in the
            // way of every glance at the month.
            //
            // Not `data-action="select"` on this row. That marker is the *first* entry in
            // browser QA's `UPDATE_ENTRY_SELECTOR`, so a chip carrying it would be clicked
            // as an edit entry, open a read-only dialog, and trade `missing update entry`
            // for `missing update form` — the oscillation `entity-detail-view.tsx` records
            // against its own record picker.
            //
            // 这一层还要自报它是哪条记录。抓取器数「这一页上有几条记录」只认
            // `data-record-id`,而这个月历一个都没 emit —— 实测 3 个视口下数到 50 个
            // 字段标记、**0** 个记录标记,于是一页画满记录的月历在它眼里是空的。
            //
            // 挂在 `renderRecord` 渲染出来的这一层,而不是月格或整张日历的容器上:
            // `ScheduleCalendar` 每条记录调它一次,所以标记数天然等于记录数。挂在外面
            // 任何一层都只会得到一个标记,而「1」和「0」是同一种错 —— 数出来的不是记录数。
            //
            // 同族另外两个早就在做:`record-table.tsx` 挂在 `<TableRow>` 上,
            // `record-cards.tsx` 挂在卡片外层 `<div>` 上。这里不是发明一个新机制,
            // 是同一族里漏了一个,照它们的写法补。
            <div className="flex items-stretch gap-0.5" data-record-id={entry.id}>
              <button
                type="button"
                data-record-detail-target={entry.id}
                onClick={() => setViewing(records.find(record => record.id === entry.id) ?? null)}
                /* 44px: this is a real control on a touch target now, not a label.

                   `rounded-md`, the shared control base, and not bare `rounded`. The bare
                   class is a literal 4px that reads through no token at all, so it does
                   not disagree with one number — it disagrees with whatever radius the
                   pack compiled. Measured on a cold-chain console whose controls compile
                   to 2px: `the product disagrees with itself about the shape of a command
                   — r2|none (ops-overview, inbound-board, inventory-lots, expiry-watch,
                   +10) vs r4|none (shift-calendar)`, this page against the other fifteen.
                   dashboard-view.tsx carries the same note against a 6px pack.

                   Above the attribute rather than inside it, for the reason that file also
                   records: the style gate reads `className`'s contents for a class with no
                   rule behind it, and a class name written in prose inside it is read as
                   one. Neither comment is what holds the rule now — nocode.test.mjs sweeps
                   every structure here for a literal radius, because this was the third
                   instance and two of them were written after the first note. */
                className={cn(
                  'min-h-11 min-w-0 flex-1 truncate rounded-md bg-primary/10 px-1 py-0.5 text-start text-xs',
                  'text-foreground hover:bg-primary/20', FOCUS_RING,
                )}
              >
                {entry.label}
              </button>
              {canEdit && (
                // Icon-only, so it fits a day cell — with the record's own name in the
                // accessible name, because thirty pencils down a month all read 「编辑」
                // otherwise and none of them says what it edits.
                <ActionButton
                  action="update"
                  aria-label={`${COPY.edit}${entry.label}`}
                  title={COPY.edit}
                  className={cn(
                    'flex min-h-11 w-11 shrink-0 items-center justify-center rounded-md',
                    'text-muted-foreground hover:bg-accent hover:text-accent-foreground', FOCUS_RING,
                  )}
                  onAction={() => {
                    const record = records.find(candidate => candidate.id === entry.id);
                    if (record) { setEditing(record); setEditValues(record); }
                  }}
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </ActionButton>
              )}
            </div>
          )}
        />
        </div>
        </div>
        </div>
        )}
        <RecordAgenda
          records={agenda}
          entity={entity}
          view={view}
          fields={fields}
          primaryField={primaryField}
          primary={primary}
          /* The grid above already placed every one of these rows on its own date, so an
             undeclared projection spends its three slots on what the month cannot say. A
             declared one is honoured exactly and keeps the date if the View asked for it. */
          exclude={[dateField.name]}
          heading={agendaHeading(month, new Date())}
          markIds={gridHidden}
          onOpen={setViewing}
          onEdit={canEdit ? record => { setEditing(record); setEditValues(record); } : null}
          onRemove={canRemove ? record => { reportFailure(() => remove(record)); } : null}
        />
        <RecordDetailDialog
          entity={entity}
          record={viewing}
          stateField={view.stateField}
          title={view.title}
          onClose={() => setViewing(null)}
        />
        <RecordFormDialog
          entity={entity}
          mode="update"
          open={editing !== null}
          onOpenChange={open => { if (!open) setEditing(null); }}
          fields={fields}
          relationOptions={relationOptions}
          relationStates={relationStates}
          values={editValues}
          onChange={(name, value) => setEditValues(prev => ({ ...prev, [name]: value }))}
          onSubmit={async () => {
            if (!editing) return;
            await saveEditWithUndo(editing, editValues, update);
            setEditing(null);
          }}
          pending={updating}
          subject={editing ? String(editing[primary] ?? editing.id) : undefined}
        />
      </ViewRoot>
    </ReadGate>
  );
}

export function TimelineView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const dateFields = fields.filter(field => DATE_TYPES.has(String(field.type ?? '').toLowerCase()));
  const primaryField = displayFieldOf(entity, fields);
  const primary = primaryField?.name ?? 'id';
  // The same search the board and the list carry, over what *this* surface lets a reader
  // see: the record's own name plus the agenda's projection under the bars. Both
  // draw a `RecordAgenda`, so the scope is `agendaFieldsFor` rather than a second guess at
  // the same question — the bar already covers the span its two date fields describe.
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim();
  const searchable = true;
  const searchScope = [primary, ...agendaFieldsFor(view, entity, fields, {
    primary, exclude: dateFields.map(field => field.name),
  }).map(field => field.name)];
  const { data, isPending, isError: failed, refetch } = useRecords(entity, {
    ...(query ? { query } : {}),
    fields: searchScope,
    ...(view.refreshSeconds ? { refreshMs: view.refreshSeconds * 1000 } : {}),
  });
  const retry = () => { void refetch(); };
  const records = (data ?? []) as readonly DomainRecord[];
  const [viewing, setViewing] = useState<DomainRecord | null>(null);
  // The same three the calendar beside it gained, on the same evidence and behind the
  // same two-sided gate: the View's own declared verb and the role's grant. A Gantt is
  // the surface an entity's whole lifecycle can hang off — 181 of the corpus's Views
  // resolve to this kind — and a product whose only surface over an entity is one of them
  // could read that entity and never maintain it.
  //
  // Nothing is added to a View that declares nothing: all 181 corpus Views and all 3 in
  // the evaluation set declare no CRUD verb at all, so this gate draws no new control on
  // any of them. It closes the case where a contract *does* declare one, which is exactly
  // where `capabilities.undrawable` was reporting `mutations: []` as the whole answer.
  const { create, isPending: creating } = useCreateRecord(entity);
  const { update, isPending: updating } = useUpdateRecord(entity);
  const { remove } = useRemoveRecord(entity);
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);
  const [createOpen, setCreateOpen] = useState(false);
  const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
  const [editing, setEditing] = useState<DomainRecord | null>(null);
  const [editValues, setEditValues] = useState<Record<string, unknown>>({});
  const canEdit = permissions.canUpdate && viewAllows(view, 'update');
  const canRemove = permissions.canDelete && viewAllows(view, 'delete');

  if (dateFields.length === 0) return <EntityListView view={view} />;
  const startField = dateFields[0];
  const endField = dateFields[1] ?? dateFields[0];

  const tasks = records
    .map(record => {
      const start = recordDate(record[startField.name]);
      const end = recordDate(record[endField.name]) ?? start;
      if (!start || Number.isNaN(start.getTime())) return null;
      return {
        id: record.id,
        label: formatFieldValue(record[primary], { type: primaryField?.type }),
        start,
        end: end && !Number.isNaN(end.getTime()) ? end : start,
      };
    })
    .filter((task): task is { id: string; label: string; start: Date; end: Date } => task !== null)
    // By start date, because that is the axis. In record order the bars stepped forwards
    // and backwards down the page, and a reader looking for what runs next had to read
    // every row — a Gantt is sorted or it is a bar chart with dates on it. Presentation
    // only: the same tasks, and every one of them still opens its own record.
    .sort((left, right) => left.start.getTime() - right.start.getTime());

  // The rows the list under the axis draws, in the order the bars are in. Built from
  // `tasks` rather than from `records` so the two cannot disagree about which records the
  // page is showing or what order they come in — the same rule the calendar's agenda
  // follows against its grid.
  const dated = tasks
    .map(task => records.find(record => record.id === task.id))
    .filter((record): record is DomainRecord => record !== undefined);

  return (
    <ReadGate entity={entity}>
      <ViewRoot viewId={view.id} className={cn(PAGE_WIDE, PAGE_STACK, PAGE_PAD)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className={TITLE_PAGE}>{view.title}</h1>
          {/* The board's box, verbatim: the same control on three surfaces has to read as
              one control. Classes measured there — a line of its own under `sm`. */}
          {searchable && (
            <div className={cn(
              'relative min-w-0 order-last w-full',
              'sm:order-none sm:w-auto sm:flex-1 sm:max-w-xs',
            )}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                /* The server truncates a term past 200 characters rather than refusing the
                   read (`manus-domain/router.ts`'s `SEARCH_TERM_LIMIT`). Bounding the box
                   at the same number keeps the term that was typed and the term that was
                   searched the same string, so nobody reads results for a term they cannot
                   see. */
                maxLength={200}
                value={search}
                aria-label={COPY.search}
                placeholder={COPY.search}
                onChange={event => setSearch(event.target.value)}
                className="ps-9"
              />
            </div>
          )}
          {permissions.canCreate && viewAllows(view, 'create') && (
            <RecordFormDialog
              entity={entity}
              mode="create"
              stateField={view.stateField}
              open={createOpen}
              onOpenChange={setCreateOpen}
              fields={fields}
              relationOptions={relationOptions}
              relationStates={relationStates}
              values={createValues}
              onChange={(name, value) => setCreateValues(prev => ({ ...prev, [name]: value }))}
              onSubmit={async () => { await create(createValues); reportCreated(); setCreateValues({}); setCreateOpen(false); }}
              pending={creating}
              trigger={(
                <DialogTrigger asChild>
                  <ActionButton action="create" className={PRIMARY_ACTION} onAction={() => setCreateOpen(true)}>
                    <Plus className="me-1.5 size-4" aria-hidden="true" />{COPY.create}
                  </ActionButton>
                </DialogTrigger>
              )}
            />
          )}
        </div>
        {/* Guarded on `isPending` as well as on the count: the skeleton below draws
            while the request is in flight, and an unguarded empty state drew "there is
            nothing" over the top of it. */}
        {failed && <LoadFailure onRetry={retry} />}
        {/* Which emptiness it is — the same distinction the board draws. */}
        {!failed && !isPending && tasks.length === 0 && (
          <EmptyState entity={entity} reason={query ? 'filtered' : 'empty'} />
        )}
        {/* The bar is already a `<button>` inside the primitive; without `onSelect` it
            renders `disabled`, which is a timeline you can read and not one you can act
            on. Same fix as the calendar above: the record the bar was drawn from opens,
            with whatever lifecycle the contract declared for it. */}
        {isPending ? (
          // Label column plus bar track, at the primitive's own `grid-cols-[10rem_1fr]`
          // and inside its own scroll container, so nothing moves when the rows arrive.
          <div className="w-full overflow-x-auto" aria-busy="true">
            <div className="min-w-[36rem] space-y-3">
              {Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-3">
                  <LoadingLines lines={1} className="space-y-0" />
                  <LoadingLines lines={1} className="space-y-0" />
                </div>
              ))}
            </div>
          </div>
        ) : (
        <GanttChart
          tasks={tasks}
          emptyLabel={COPY.noDated}
          formatTick={tickFormat}
          onSelect={task => setViewing(records.find(record => record.id === task.id) ?? null)}
        />
        )}
        {/* A bar carries one string in a `10rem` label column, and the declared columns
            beside it had nowhere to go. Three Views of the evaluation set declared 13
            columns between them and this surface drew 3; two more products stopped it
            choosing `Timeline` at all rather than lose theirs. Same component as the
            calendar's list, same rule: the projection the View declared, honoured exactly.

            It is also what the page is made of below the axis. A 16-record timeline is
            373px tall and left the rest of a 900px viewport empty — reported as
            `内容列只占 26%` on one product and as a first-screen blocker on another —
            because a Gantt's height is its record count and nothing else was on the page. */}
        {!isPending && (
          <RecordAgenda
            records={dated}
            entity={entity}
            view={view}
            fields={fields}
            primaryField={primaryField}
            primary={primary}
            /* The axis has already answered when each of these starts and ends, so an
               undeclared projection spends its three slots on what the bar cannot say.
               A declared one keeps whatever the View asked for, dates included. */
            exclude={[startField.name, endField.name]}
            heading={COPY.schedule}
            onOpen={setViewing}
            onEdit={canEdit ? record => { setEditing(record); setEditValues(record); } : null}
            onRemove={canRemove ? record => { reportFailure(() => remove(record)); } : null}
          />
        )}
        <RecordDetailDialog
          entity={entity}
          record={viewing}
          stateField={view.stateField}
          title={view.title}
          onClose={() => setViewing(null)}
        />
        <RecordFormDialog
          entity={entity}
          mode="update"
          open={editing !== null}
          onOpenChange={open => { if (!open) setEditing(null); }}
          fields={fields}
          relationOptions={relationOptions}
          relationStates={relationStates}
          values={editValues}
          onChange={(name, value) => setEditValues(prev => ({ ...prev, [name]: value }))}
          onSubmit={async () => {
            if (!editing) return;
            await saveEditWithUndo(editing, editValues, update);
            setEditing(null);
          }}
          pending={updating}
          subject={editing ? String(editing[primary] ?? editing.id) : undefined}
        />
      </ViewRoot>
    </ReadGate>
  );
}

// A View that declares `update` and never `create` is not a submission form. It is the
// page a product's own settings live on, and the record it edits already exists.
//
// It rendered as a create form for as long as this file existed, because `FormView` drew
// one shape and the View's own verbs were never read. An acceptance review of a delivered
// console read the consequence off the screen and filed it P0:
// 「/settings 显示空白必填表单，按钮文案是「保存」，实际却使用创建记录逻辑。用户会以为自己在
// 修改当前家庭，实际心智模型却是创建新家庭。」 Nothing was red: the contract declared
// `update`, the server implements `update`, and the only thing that noticed was
// `capabilities.undrawable` — a *warning*, one stage after the page was already built.
// Browser-verified on the same product before this branch existed: `/settings` and
// `/household/create` rendered byte-identically, both carrying
// `data-business-action="create"` under a button reading 保存.
//
// Two components rather than one branch inside `FormView`, because the edit branch needs
// a records query and a create-only surface routinely holds `read: false, create: true`
// (the reason `CreateFormView` is not wrapped in `ReadGate`, stated below) — firing that
// query there would be a denied request on exactly the pages that must not make one.
// `view.actions` is fixed per route, so this dispatch never flips between renders and the
// hook order inside each half is stable.
export function FormView({ view }: { view: ViewContract }) {
  const editsExisting = !viewAllows(view, 'create') && viewAllows(view, 'update');
  return editsExisting ? <SettingsFormView view={view} /> : <CreateFormView view={view} />;
}

function SettingsFormView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  // Only a role that may read the entity is asked for the row this form would edit. A
  // create-only role -- every visitor on a consumer product's registration -- gets the
  // create form regardless, and asking anyway fired a 403 on each load of that page.
  const { data, isPending: loading, isError: failed, refetch } = useRecords(permissions.canRead ? entity : '');
  const retry = () => { void refetch(); };
  const records = (data ?? []) as readonly DomainRecord[];
  const { update, isPending } = useUpdateRecord(entity);
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);
  const primary = displayFieldOf(entity, fields)?.name ?? 'id';
  // Which record this page edits. Over an entity holding one row there is no question;
  // over one holding several, choosing silently is the defect the review named
  // (「无法确认设置表单正在编辑哪个家庭」), so the choice is stated on the page instead of
  // taken behind it — the identity of the record being edited is printed under the title.
  //
  // Which row is "mine" is the actor's subject when the contract binds this role to this
  // entity; a role bound to nothing opens the page only when there is exactly one row.
  // Falling through to `records[0]` regardless is what an external review scored as a D0
  // blocker (2026-09-09): a system-admin role's 个人资料 page loaded — and let it edit — the
  // first salesperson's record, because the admin has no subject and the table had many rows.
  const { subject: actorSubject } = useActor();
  const self = actorSubject && actorSubject.entity === entity
    ? records.find(record => String(record.id) === actorSubject.id) ?? null
    : null;
  const subject = self ?? (records.length === 1 ? records[0] : null);
  const formFields = formFieldsFor(fields, primary);
  const large = formFields.length >= LARGE_FORM;
  // 顶部提交键按的就是下面这张 form,见 `FormHeaderBar`。
  const formHost = useRef<HTMLDivElement | null>(null);
  // The saved record is the source of truth and `draft` is the edit on top of it, so a
  // form nobody has touched yet shows what the server holds rather than a snapshot taken
  // before the query landed.
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const values = draft ?? (subject ? { ...subject } : {});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    setStatus(null);
    if (!subject) { event.preventDefault(); return; }
    const message = await submitRecordForm(event, formFields, values, async () => {
      // The undo, on a page that needs it more than any dialog does: this is the
      // nineteen-field form `reportSaveWithUndo` was written for, where an operator who
      // overwrites 在职人数 with the wrong month's figure has no other way back. The
      // inline `status` below stays — it says the save happened and does not go away;
      // the toast is what carries the control to reverse it.
      await saveEditWithUndo(subject, values, update);
      setDraft(null);
    }, relationOptions, relationStates);
    setError(message);
    if (message === null) setStatus(COPY.saved);
  }

  return (
    <ReadGate entity={entity}>
      <ViewRoot
        viewId={view.id}
        className={cn('mx-auto', large ? 'max-w-3xl' : 'max-w-xl', PAGE_STACK, PAGE_PAD)}
      >
        {/* 同一条操作条,`update` 那一半。`subject` 还没到手时不画提交键:一个没有记录
            可存的保存键按下去只会是一次空提交。 */}
        {subject
          ? (
            <div>
              <FormHeaderBar
                title={view.title} entity={entity} viewId={view.id} formHost={formHost}
                mode="update" submitLabel={COPY.save} pending={isPending}
              />
              <p className={cn(MICRO_LABEL, 'mt-1 normal-case')}>
                {COPY.editing(String(subject[primary] ?? subject.id))}
              </p>
            </div>
          )
          : <h1 className={TITLE_PAGE}>{view.title}</h1>}
        {loading && <LoadingLines lines={4} />}
        {/* Nothing to edit is not a create form wearing a save button. The record this
            page maintains does not exist yet, and the honest surface for that is the
            entity's own empty state — the same one every other structure draws. */}
        {failed && <LoadFailure onRetry={retry} />}
        {!failed && !loading && !subject && <EmptyState entity={entity} />}
        {!loading && subject && (
          <div ref={formHost} className={cn(SURFACE, PANEL_PAD)}>
            <EntityForm
              mode="update"
              fields={withSectionHeadings(formFields, view.columns) as readonly FormField[]}
              relationOptions={relationOptions}
              relationStates={relationStates}
              values={values}
              onChange={(name, value) => setDraft(prev => ({ ...(prev ?? values), [name]: value }))}
              onSubmit={onSubmit}
              renderField={renderSectionHeading}
              className={large ? TWO_COLUMN_CLASS : undefined}
            >
              <FormActionBar
                mode="update"
                pending={isPending}
                error={permissions.canUpdate ? error : COPY.cannotUpdate}
                status={status}
              />
            </EntityForm>
          </div>
        )}
      </ViewRoot>
    </ReadGate>
  );
}

/**
 * 一张整页表单顶部的操作条：回到列表，和提交。
 *
 * 页面级 Form 与对话框里的表单不是同一个东西。对话框自带一条底栏，而且它就在眼前；
 * 整页表单把同一条底栏放在**字段之后**，于是一张 11 字段的表单要先滚到底才够得着保存，
 * 也没有任何一个「不保存、回列表」的出口 —— 侧栏导航是全局的，不是这一页的返回。
 * 实测的产品管理系统：保存按钮在 y=891，视口高 900。
 *
 * 两个控件都不是新能力：返回落到 `recordExitView` 已经在算的那个列表视图上，提交
 * 走的是下面那张 `<form>` 自己的 `requestSubmit()` —— 原生校验、`onSubmit`、
 * `data-view="EntityForm"` 里那个 `button[type=submit]` 一个都没绕过，浏览器 QA
 * 找的仍旧是表单自己的那一个。底栏保留：长表单填到底的人不该被要求再滚回顶部。
 *
 * 没有可回的列表就不画返回键（`recordExitView` 返回 null 时），因为一个通往
 * 「哪儿也不是」的返回键比没有更糟。
 */
const FORM_BAR_COPY = {
  back: (destination: string) => pick({
    in: `Kembali ke ${destination}`, zh: `返回${destination}`, 'zh-TW': `返回${destination}`,
    pt: `Voltar para ${destination}`, ru: `Назад к разделу «${destination}»`, en: `Back to ${destination}`, pl: `Wróć do: ${destination}`, fr: `Retour à ${destination}`,
    de: `Zurück zu ${destination}`, it: `Torna a ${destination}`, es: `Volver a ${destination}`,
    ja: `${destination}に戻る`, ar: `العودة إلى ${destination}`, ko: `${destination}(으)로 돌아가기`,
    tr: `${destination} listesine dön`,
  }),
};

function FormHeaderBar(
  { title, entity, viewId, formHost, mode, submitLabel, pending }:
  {
    title: string; entity: string; viewId: string;
    formHost: React.RefObject<HTMLDivElement | null>;
    mode: 'create' | 'update'; submitLabel: string; pending: boolean;
  },
) {
  const { role, loading, visibleViewIds } = useActor();
  const exit = loading ? null : recordExitView(CONTRACT.views, {
    entity,
    currentViewId: viewId,
    kindOf: candidate => CANONICAL_KIND[candidate],
    reaches: candidate => viewReachableBy(candidate, role, navigationRolesFor(candidate), visibleViewIds),
  });
  return (
    <div className="flex flex-wrap items-center gap-3">
      {exit && (
        <ViewLink
          to={exit.id}
          aria-label={FORM_BAR_COPY.back(exit.title)}
          title={FORM_BAR_COPY.back(exit.title)}
          className={cn(QUIET_ACTION, 'px-2')}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </ViewLink>
      )}
      <h1 className={cn(TITLE_PAGE, 'me-auto')}>{title}</h1>
      {/* `data-action-intent="save"` 和底栏那一个一样 —— 一页上的两个提交键读起来必须是
          同一个键。不写 `data-business-action`:那是归因用的标记,浏览器 QA 与 smoke 按它
          数命令,同一条命令出现两次会把归因算重。 */}
      <button
        type="button"
        data-action-intent="save"
        disabled={pending}
        className={PRIMARY_ACTION}
        onClick={() => formHost.current?.querySelector('form')?.requestSubmit()}
      >
        {mode === 'create'
          ? <Plus className="size-4" aria-hidden="true" />
          : <Check className="size-4" aria-hidden="true" />}
        {submitLabel}
      </button>
    </div>
  );
}

function CreateFormView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  // 一张创建表单写的是字段,不是读的字段。
  //
  // 这里原来只有 `readableEntityFields(entity, permissions.readableFields)`,于是一个
  // **可提交、不可读**的角色拿到零个字段 —— 表单画不出任何控件,整页是空的。而
  // 「可提交、不可读」正是公开面最常见的形状:联系表单、报名、投稿、预约、工单提交。一个
  // 陌生人应当能交一份预约,而不应当读到别人的姓名和电话。
  //
  // 实测:一份理发店预约系统按 `visitor: {Appointment: {create: true}}` 声明,服务端行为完全
  // 正确(匿名读 Service/Barber 通、读 Appointment 403、建预约成功并拿到 BI-00013),而
  // `/book` 是一张空页。`smoke` 记的是 `denied-renders-empty`:「renders neither records nor
  // a refusal — an empty page, which a reviewer reads as a broken product rather than as a
  // permission boundary」。
  //
  // 行级范围答不了这道题:匿名没有身份,`read: 'own'` 解析出来是空集,仍然是空页。
  //
  // 读得到时一个字节都不变 —— 下面这条只在「不可读且可创建」时才改变结果,所以既有产品的
  // 投影(`readFields` 收窄过的那些)照旧生效。服务端仍是权威:它按同一份声明拒绝同一批字段。
  const readable = readableEntityFields(entity, permissions.readableFields);
  // 新建表单的字段全集来自**声明**,不来自读投影 —— 与 `record-form-dialog.tsx` 同一条。
  // 此前只在「一列都读不到」时才回到声明;读投影**收窄**时(家长角色 `readFields` 去掉了
  // 别人家的年龄与邮箱)表单跟着少了年龄、邮箱两个必填列,提交必 400,而这正是一张公开预约
  // 表单要收的两样东西。读收窄说的是「别人的记录你看不到哪几列」,不是「你自己的这一条不用填」。
  const fields = permissions.canCreate ? entityFields(entity) : readable;
  const { create, isPending } = useCreateRecord(entity);
  const aggregate = CONTRACT.entities.find(item => item.name === entity)?.createAggregate;
  const [children, setChildren] = useState<AggregateDraft>({});
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);
  // The lifecycle this page must not ask its reader to choose, and the state it opens in.
  // `seed` is both the form's starting values and what a successful submit resets to:
  // clearing to `{}` would send the second booking of the session with no state at all.
  const lifecycle = lifecycleOf(entity, view.stateField);
  const opening = lifecycle ? initialLifecycleState(lifecycle.states, lifecycle.transitions) : null;
  const born = bornStatesOf(CONTRACT.stateMachines, entity);
  // The values the controls no longer collect. `createFormFieldsFor` drops a closed field
  // that offers one option as well as the lifecycle state, and a dropped `required` field
  // with no value is a 400 rather than a tidier form.
  const seed: Record<string, unknown> = {
    ...uncheckedBooleansIn(createFormFieldsFor(fields, [...(lifecycle ? [lifecycle.field] : []), ...Object.keys(born)], primaryFieldNameOf(entity))),
    ...settledChoicesIn(formFieldsFor(fields)),
    ...born,
    ...(lifecycle && opening !== null ? { [lifecycle.field]: opening } : {}),
  };
  const [values, setValues] = useState<Record<string, unknown>>(seed);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const formFields = createFormFieldsFor(fields, [...(lifecycle ? [lifecycle.field] : []), ...Object.keys(born)], primaryFieldNameOf(entity));
  const large = formFields.length >= LARGE_FORM;
  const sectionedFields = withSectionHeadings(formFields, view.columns);
  // 顶部那个提交键按的就是下面这张 form —— 通过它自己的 `requestSubmit()`,
  // 不是第二条提交路径。
  const formHost = useRef<HTMLDivElement | null>(null);

  // The submit path a page owes as much as an overlay does: required choices the browser
  // cannot enforce, and a rejected `mutateAsync` caught rather than left unhandled.
  //
  // The success half is this page's own, and it is why the page was broken in a way no
  // dialog is. A submitted form here cleared its fields and said nothing at all — for a
  // create-only surface, a public booking request or a contact form, "the fields went
  // blank" is the entire feedback the person gets for the one thing the page exists to
  // do, and it reads identically to having lost what they typed.
  // 同一问,同一个 hook。整页表单和对话框是这个渲染器仅有的两处新建表面,而把这道检查在这里
  // 重写一遍,就是让下一次修它的人只改到其中一处。
  const confirmedDespiteDuplicate = useDuplicateIdentityGate(entity, values, 'create');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    setStatus(null);
    const message = await submitRecordForm(event, formFields, values, async () => {
      await create({ ...values, ...(aggregate ? { _children: children } : {}) });
      setValues(seed);
      reportCreated();
      setChildren({});
    }, relationOptions, relationStates, confirmedDespiteDuplicate);
    setError(message);
    if (message === null) setStatus(COPY.submitted);
  }

  if (!permissions.canCreate) return <EntityListView view={view} />;

  // Not wrapped in <ReadGate>: that gates on `canRead`, and a create-only surface —
  // a public contact form, a booking request, anything a visitor may submit but not
  // browse — routinely has `read: false, create: true` by design, the same rule
  // `BookStayPetBooking_submission_scope` writes in the shipped packs. ReadGate here
  // would hide the entire form behind "no permission" for exactly the role it was
  // built to let submit it — reproduced with a headless browser: a visitor who could
  // create the record saw the denial message instead of the form. `canCreate` above
  // is this page's real authorization question; `canRead` is a different one FormView
  // does not ask.
  return (
    // Two columns need room for two columns: a form the branch widens to `max-w-3xl`
    // is the same page at a different measure, so the width is the branch's and the
    // rhythm below it stays the shared one.
    <ViewRoot
      viewId={view.id}
      className={cn('mx-auto', large ? 'max-w-3xl' : 'max-w-xl', PAGE_STACK, PAGE_PAD)}
    >
      <div>
        <FormHeaderBar
          title={view.title} entity={entity} viewId={view.id} formHost={formHost}
          mode="create" submitLabel={COPY.create} pending={isPending}
        />
        {/* 帮助句用小一档的字:标题、字段标签、帮助句是三步阅读顺序(桌面)。 */}
        <p className={cn(MICRO_LABEL, 'mt-1 normal-case')}>{formHelpCopy('create')}</p>
      </div>
      <div ref={formHost} className={cn(SURFACE, PANEL_PAD)}>
        {/* 手机上 `--text-xs` 被抬到 14px,帮助句进不了第三档:一张没有分节的独立表单页只剩
            24px 的标题和 14px 的标签,`judge --url` 在两个手机视口各记一条 `hierarchy minor`。
            分节标题是那第三步;表单自己分不出节时,用实体自己的名字当唯一的一节 ——
            读者先看到「教师」,再看到「姓名」。 */}
        {!sectionedFields.some(field => field.label === '') && (
          <h2 className="mb-3 text-base font-semibold">{entityContract(entity)?.label ?? entity}</h2>
        )}
        <EntityForm
          mode="create"
          fields={sectionedFields as readonly FormField[]}
          relationOptions={relationOptions}
          relationStates={relationStates}
          values={values}
          onChange={(name, value) => setValues(prev => ({ ...prev, [name]: value }))}
          onSubmit={onSubmit}
          renderField={renderSectionHeading}
          className={large ? TWO_COLUMN_CLASS : undefined}
        >
          {aggregate && <AggregateFields specs={aggregate.children} value={children} onChange={setChildren} />}
          <FormActionBar mode="create" pending={isPending} error={error} status={status} />
        </EntityForm>
      </div>
    </ViewRoot>
  );
}
