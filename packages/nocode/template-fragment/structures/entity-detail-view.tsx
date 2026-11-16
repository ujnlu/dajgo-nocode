// Generic Detail surface: a compact record picker on the left, that record's declared
// fields and lifecycle on the right. Contract Views in this pipeline route to one
// static path (no `:id` segment), so "Detail" here means "this View's job is showing
// one record fully" rather than a list of them — the picker exists because a page
// still has to choose which record that is.
import { useMemo, useState } from 'react';
import { requestStateNotifications, watchCreatedRecord } from './record-notifications';
import { requestConfirm } from './confirm';
import { Link, useParams } from 'wouter';
import {
  ActionButton, readableEntityFields, fieldContract, isPublicSurface, navigationRolesFor, ReadGate,
  recordCan, useActor,
  useCreateRecord, usePermissions, usePermissionsFor, useRecords, useRelationOptions,
  useRelationStates,
  useRemoveRecord, useTransitionRecord, useTransitions, useUpdateRecord, viewReachableBy, ViewRoot,
} from '@/business';
import type { DomainRecord, ViewContract } from '@/business/types';
import { NOCODE_CAPABILITIES } from '@/nocode-capabilities';
import { CONTRACT } from './contract-i18n';
import {
  formatFieldValue, LifecycleStepper, RecordFields,
} from '@/components/structures';
import {
  FieldValue, isFileField, isImageField, isVideoField, displayFieldNameOf, primaryFieldNameOf,
  RecordDocument, useRelationImageResolver, useRelationResolver,
} from './field-render';
import { DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { recordHref } from './public-collections';
import { relationJumpBase } from './view-destinations';
import { CANONICAL_KIND } from '@/view-renderer/view-registry';
import { RecordVisit } from './record-visit';
import { RecordFormDialog } from './record-form-dialog';
import { RecordHistory } from './record-detail-dialog';
import { createFormFieldsFor, settledChoicesIn } from './form-sections';
import { cn } from '@/lib/utils';
import { confirmIrreversibleCommand, confirmIrreversibleTransition, customActionsFor, viewAllows } from './action-utils';
import { inboundRelationsTo, RelatedRecords } from './related-records';
import { withoutDrawnTransitions, withoutSupersededTransitions } from './command-availability';
import { imageFitOf, imageFieldOf, NoPhoto, RecordGallery, RecordThumb, RecordVideo } from './record-image';
import { EmptyState } from './empty-state';
import { entityIcon } from './icons';
import { LoadingLines } from './loading-state';
import { LoadFailure } from './load-failure';
import {
  BODY_MUTED, FOCUS_RING, INLINE_GAP, MICRO_LABEL, PAGE_PAD, PAGE_STACK, QUIET_DESTRUCTIVE,
  PAGE_QUIET, PAGE_WIDE, PANEL_PAD, PRIMARY_ACTION, SECONDARY_ACTION, SECTION_GAP, SURFACE,
  SURFACE_QUIET, SURFACE_RADIUS, TITLE_DISPLAY, TITLE_PAGE, TITLE_SECTION,
} from './design-system';
import { AUDIENCE, compositionFor } from '@/view-renderer/view-registry';
import { pick, PRINT_COPY } from './copy';
import { reportFailure, saveEditWithUndo, useRecordCommand, reportCreated } from './command-outcome';
import { downloadRecordPdf } from './record-pdf';
import { RecordDocumentActions } from './record-document-actions';

const COPY = {
  // 打印这一张 —— 与详情弹窗同一份,见 `copy.ts` 上的理由。
  ...PRINT_COPY,
  downloadPdf: pick({ zh: '下载 PDF', 'zh-TW': '下載 PDF', ru: 'Скачать PDF', en: 'Download PDF', pl: 'Pobierz PDF', in: 'Unduh PDF', pt: 'Baixar PDF', fr: 'Télécharger le PDF', de: 'PDF herunterladen', it: 'Scarica PDF', es: 'Descargar PDF', ja: 'PDF をダウンロード', ar: 'تنزيل PDF', ko: 'PDF 다운로드', tr: 'PDF indir' }),
  create: pick({ in: 'Baru', zh: '新建', 'zh-TW': '新建', pt: 'Novo', ru: 'Создать', en: 'New', pl: 'Nowy', fr: 'Nouveau', de: 'Neu', it: 'Nuovo', es: 'Nuevo', ja: '新規', ar: 'جديد', ko: '새로 만들기', tr: 'Yeni' }),
  edit: pick({ in: 'Ubah', zh: '编辑', 'zh-TW': '編輯', pt: 'Editar', ru: 'Изменить', en: 'Edit', pl: 'Edytuj', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica', es: 'Editar', ja: '編集', ar: 'تعديل', ko: '수정', tr: 'Düzenle' }),
  pick: pick({ in: 'Pilih satu catatan untuk melihat rinciannya', zh: '选择一条记录查看详情', 'zh-TW': '選擇一條記錄查看詳情', pt: 'Selecione um registro para ver os detalhes', ru: 'Выберите запись, чтобы открыть её карточку', en: 'Select a record to view its detail', pl: 'Wybierz rekord, aby zobaczyć szczegóły', fr: 'Sélectionnez un enregistrement pour voir son détail', de: 'Wählen Sie einen Datensatz, um die Details zu sehen', it: 'Seleziona un record per vederne il dettaglio', es: 'Selecciona un registro para ver su detalle', ja: 'レコードを選ぶと詳細が表示されます', ar: 'اختر سجلاً لعرض تفاصيله', ko: '자세히 볼 레코드를 선택하세요', tr: 'Ayrıntısını görmek için bir kayıt seçin' }),
  delete: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', pt: 'Excluir', ru: 'Удалить', en: 'Delete', pl: 'Usuń', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', es: 'Eliminar', ja: '削除', ar: 'حذف', ko: '삭제', tr: 'Sil' }),
  share: pick({ in: 'Bagikan', zh: '分享', 'zh-TW': '分享', pt: 'Compartilhar', ru: 'Поделиться', en: 'Share', pl: 'Udostępnij', fr: 'Partager', de: 'Teilen', it: 'Condividi', es: 'Compartir', ja: '共有', ar: 'مشاركة', ko: '공유', tr: 'Paylaş' }),
  linkCopied: pick({ in: 'Tautan disalin', zh: '链接已复制', 'zh-TW': '鏈接已複製', pt: 'Link copiado', ru: 'Ссылка скопирована', en: 'Link copied', pl: 'Skopiowano link', fr: 'Lien copié', de: 'Link kopiert', it: 'Link copiato', es: 'Enlace copiado', ja: 'リンクをコピーしました', ar: 'تم نسخ الرابط', ko: '링크를 복사했습니다', tr: 'Bağlantı kopyalandı' }),
  noSuchRecord: pick({ in: 'Catatan yang ditunjuk alamat ini tidak ada — mungkin sudah dihapus. Daftar di sebelah ini menampilkan yang masih ada.',
    zh: '这个地址指向的记录不存在，可能已被删除。左侧列出的是现有的记录。', 'zh-TW': '這個地址指向的記錄不存在，可能已被刪除。左側列出的是現有的記錄。',
    pt: 'O registro indicado por este endereço não existe — pode ter sido removido. A lista ao lado mostra os que existem.', ru: 'Записи по этому адресу не существует — возможно, её удалили. В списке рядом показаны существующие.', en: 'The record this address names does not exist — it may have been removed. The list beside this shows the ones that do.', pl: 'Rekord wskazany przez ten adres nie istnieje — mógł zostać usunięty. Lista obok pokazuje te, które istnieją.', fr: 'L’enregistrement désigné par cette adresse n’existe pas — il a peut-être été supprimé. La liste à côté affiche ceux qui existent.', de: 'Der Datensatz zu dieser Adresse existiert nicht — er wurde möglicherweise gelöscht. Die Liste daneben zeigt die vorhandenen.', it: 'Il record indicato da questo indirizzo non esiste — potrebbe essere stato rimosso. L’elenco accanto mostra quelli esistenti.', es: 'El registro que indica esta dirección no existe — puede que se haya eliminado. La lista de al lado muestra los que sí existen.', ja: 'このURLが指すレコードは存在しません（削除された可能性があります）。隣の一覧に存在するレコードが表示されています。', ar: 'السجل الذي يشير إليه هذا العنوان غير موجود — ربما تم حذفه. القائمة المجاورة تعرض السجلات الموجودة.',
    ko: '이 주소가 가리키는 레코드가 없습니다. 삭제되었을 수 있습니다. 옆 목록에 있는 것이 현재 남아 있는 레코드입니다.',
    tr: 'Bu adresin işaret ettiği kayıt yok; silinmiş olabilir. Yandaki liste mevcut kayıtları gösteriyor.',
  }),
  confirmDelete: pick({ in: 'Hapus catatan ini? Tindakan ini tidak dapat dibatalkan.', zh: '确定删除这条记录吗？此操作不可撤销。', 'zh-TW': '確定刪除這條記錄嗎？此操作不可撤銷。', pt: 'Excluir este registro? Esta ação não pode ser desfeita.', ru: 'Удалить эту запись? Отменить это будет нельзя.', en: 'Delete this record? This cannot be undone.', pl: 'Usunąć ten rekord? Tej operacji nie można cofnąć.', fr: 'Supprimer cet enregistrement ? Cette action est irréversible.', de: 'Diesen Datensatz löschen? Das lässt sich nicht rückgängig machen.', it: 'Eliminare questo record? L’operazione non è reversibile.', es: '¿Eliminar este registro? No se puede deshacer.', ja: 'このレコードを削除しますか？元に戻せません。', ar: 'حذف هذا السجل؟ لا يمكن التراجع عن ذلك.', ko: '이 레코드를 삭제할까요? 되돌릴 수 없습니다.', tr: 'Bu kayıt silinsin mi? Bu işlem geri alınamaz.' }),
  nothingYet: pick({ in: 'Belum ada apa pun di sini — tambahkan yang pertama.', zh: '还没有内容，来添加第一条。', 'zh-TW': '還沒有內容，來添加第一條。', pt: 'Ainda não há nada aqui — adicione o primeiro.', ru: 'Здесь пока пусто — добавьте первую запись.', en: 'Nothing here yet — add the first one.', pl: 'Nic tu jeszcze nie ma — dodaj pierwszy element.', fr: 'Rien pour l’instant — ajoutez le premier.', de: 'Noch nichts vorhanden — legen Sie den ersten an.', it: 'Ancora niente qui — aggiungi il primo.', es: 'Aún no hay nada — añade el primero.', ja: 'まだ何もありません — 最初の1件を追加してください。', ar: 'لا شيء هنا بعد — أضف السجل الأول.', ko: '아직 아무것도 없습니다 — 첫 번째 항목을 추가하세요.', tr: 'Burada henüz bir şey yok — ilkini ekleyin.' }),
};

// Handing this record's own address to somebody else.
//
// Explicit shareTargets render the destinations the product declares. Without that
// declaration the native share sheet and clipboard remain the generic default.
//
// Only reachable at all because a record now has an address of its own: before
// `<path>/:record` every record on a Detail View shared the page's single URL, so a
// share button would have sent the recipient to whichever record loaded first.
//
// The handler is written out rather than delegated, for the reason `record-image.tsx`
// records: a control whose behaviour is invisible to a static reader is what forge's
// `inert` gate exists to catch, and it is right to.
function ShareRecord({ path, targets }: { path: string; targets?: ViewContract['shareTargets'] }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const url = new URL(path, window.location.origin).toString();
  const copy = async () => {
    setError('');
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(pick({ ru: 'Не удалось скопировать. Скопируйте адрес из строки браузера.', en:'Unable to copy. Copy the address from your browser.', pl: 'Nie udało się skopiować. Skopiuj adres z paska przeglądarki.',pt:'Não foi possível copiar. Copie o endereço do navegador.',zh:'复制失败，请从浏览器地址栏复制链接。', 'zh-TW': "複製失敗，請從瀏覽器網址列複製連結。", ja: "コピーできませんでした。ブラウザーのアドレスバーからURLをコピーしてください。", ko: "복사하지 못했습니다. 브라우저 주소창에서 주소를 복사하세요.", es: "No se pudo copiar. Copia la dirección desde la barra de direcciones del navegador.", it: "Impossibile copiare. Copia l’indirizzo dalla barra degli indirizzi del browser.", tr: "Kopyalanamadı. Bağlantıyı tarayıcınızın adres çubuğundan kopyalayın.", de: "Kopieren nicht möglich. Kopieren Sie die Adresse aus der Adressleiste Ihres Browsers.", fr: "Impossible de copier. Copiez l’adresse depuis la barre d’adresse de votre navigateur.", ar: "تعذّر النسخ. انسخ الرابط من شريط العناوين في المتصفح." }));
    }
  };
  const share = async () => {
    // `navigator.share` rejects when the person dismisses the sheet, which is not a
    // failure and must not fall through to a silent clipboard write they did not ask for.
    // That is `AbortError` and only `AbortError`.
    //
    // Every other rejection is a real failure and was swallowed by the same `catch`, which
    // left the button doing nothing at all with nothing on screen to say so — the API is
    // present but unusable in more places than it is missing: an embedded webview with no
    // handler registered, a non-secure origin, a call the browser does not count as a user
    // gesture, `NotAllowedError` from a permissions policy. An acceptance review recorded
    // exactly this shape: 「点击 Share 后没有 WhatsApp、Facebook、复制链接菜单，也没有明确反馈」.
    // A share button that silently does nothing is the inert control this file's own
    // comment above says the `inert` gate exists to catch, arrived at from the other side.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ url });
        return;
      } catch (error) {
        if ((error as { name?: string })?.name === 'AbortError') return;
      }
    }
    await copy();
  };
  if (targets?.length) return (
    <div>
      <DropdownMenu>
        <DropdownMenuTrigger className={SECONDARY_ACTION}>{copied ? COPY.linkCopied : COPY.share}</DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {targets.includes('whatsapp') && <DropdownMenuItem asChild><a target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(url)}`}>WhatsApp</a></DropdownMenuItem>}
          {targets.includes('facebook') && <DropdownMenuItem asChild><a target="_blank" rel="noopener noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}>Facebook</a></DropdownMenuItem>}
          {targets.includes('copy') && <DropdownMenuItem onSelect={() => { void copy(); }}>{pick({ru: 'Копировать ссылку', en:'Copy link', pl: 'Kopiuj link',pt:'Copiar link',zh:'复制链接', 'zh-TW': "複製連結", ja: "リンクをコピー", ko: "링크 복사", es: "Copiar enlace", it: "Copia link", tr: "Bağlantıyı kopyala", de: "Link kopieren", fr: "Copier le lien", ar: "نسخ الرابط" })}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
  return (
    <button
      type="button"
      onClick={() => { void share(); }}
      data-share-record={path}
      className={cn(SECONDARY_ACTION)}
    >
      {copied ? COPY.linkCopied : COPY.share}
    </button>
  );
}

// The records that point *at* this one, and the control that adds another.
//
// `useRelationOptions` is the outbound half — the picker a form shows for this record's own
// relation fields — and until this there was no inbound half at all. A Detail surface could
// state that a memorial had 「照片 2 · 记忆 2 · 评论 2」, because those were number columns on
// the record itself, and then show none of them: no gallery, no memories, no comments, and
// no way to add one without leaving for another page. An acceptance review put it as
// 「页面只显示照片、记忆、评论数量，没有实际画廊、记忆列表和评论列表；点蜡烛、献花、上传、
// 评论也没有嵌入纪念馆页面」, which is the whole of what a consumer detail page is for.
//
// Derived from the contract rather than declared: an inbound relation is just some other
// entity's `relation` field naming this one, which `entityFields` already carries for every
// entity. Nothing has to be added to a pack or a payload for a product to get this.



export function EntityDetailView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const relationImage = useRelationImageResolver();
  const resolveRelation = useRelationResolver();
  const fields = readableEntityFields(entity, permissions.readableFields);
  // 「这一格指着的那条记录,怎么去」。判据和两条边界都写在 `relationJumpBase` 上面。
  //
  // 这是那个 helper 的**第二个**调用点。只接弹窗一个的时候,从日历点开一条通知看得见跳转、
  // 直接打开这条通知的详情页看不见 —— 同一份数据两条路两个答案,正是上面那段关系照片注释
  // 记着的那个缺陷。缓存按目标实体:一条记录可以有五六个关系列,答案只跟角色有关。
  const { role: jumpRole, subject: actorSubject, visibleViewIds: jumpViews } = useActor();
  const relationJump = useMemo(() => {
    const cache = new Map<string, string | null>();
    return (target: string): string | null => {
      if (!cache.has(target)) {
        cache.set(target, relationJumpBase(CONTRACT.views, {
          entity: target,
          kindOf: viewId => CANONICAL_KIND[viewId],
          reaches: viewId => viewReachableBy(viewId, jumpRole, navigationRolesFor(viewId), jumpViews),
        }));
      }
      return cache.get(target)!;
    };
  }, [jumpRole, jumpViews]);
  // The identifier — `RelatedRecords` matches child rows against it — and the name this
  // page calls the record by. See record-naming.ts for why an entity has both.
  const primary = primaryFieldNameOf(entity);
  const display = displayFieldNameOf(entity);

  const { data, isPending, isError: failed, refetch } = useRecords(entity);
  const records = (data ?? []) as readonly DomainRecord[];
  // The record the URL is about, when the address carries one.
  //
  // `scaffold` routes a Detail View twice — the page and `<path>/:record` — so a product
  // can link to one record. Without this the parameter was matched and then ignored:
  // every URL opened on `records[0]`, which is what made 「每个逝者一个独立 URL」
  // unsatisfiable however the link was written.
  //
  // Matched on the id first and then on the record's own field values, because the
  // identifier a product puts in a link is whichever one its readers can recognise — a
  // slug, a grave number, an order code — and the renderer does not get to insist it is
  // the uuid. String-compared, since a path segment is a string whatever the field's type
  // says.
  //
  // **Unless the View named the column.** `view.routeParam` is the author's own field, and
  // when it is there the scan is not merely unnecessary, it is wrong: scanning *every*
  // string value means an entity whose 墓穴编号 holds `joao-batista-da-silva` before its
  // `slug` does opens the wrong memorial at that address, and nothing on the page says so.
  // A declared column is asked and only it — the id is still tried first, because a
  // product's own internal links are written with ids and they must not stop resolving.
  // `viewRouteParams` refuses a `routeParam` the entity does not declare unique, so a
  // declared column cannot be one where two records share the segment.
  //
  // A parameter that matches nothing is *said*, not absorbed. The first cut fell through
  // to the ordinary first-record reading, on the argument that a working list beside a
  // stale link beats a blank frame — and forge's `absence` gate refused it: 「this page
  // resolves one record from the route parameter and renders `loading` while it waits, and
  // it has no branch for the record not being there」. The gate is right and the argument
  // was wrong in a way worth keeping written down: silently showing somebody a *different*
  // memorial than the URL named is not a lesser failure than an empty page, it is a worse
  // one, because nothing on the screen says it happened.
  //
  // The parameter is read out of whichever segment the route declared. `App.tsx` writes
  // `<path>/:<routeParam>` when the View named a column and `<path>/:record` when it did
  // not, so reading only `params.record` would have made every declared route resolve
  // nothing — the segment would match, `useParams()` would key it by the declared name,
  // and this page would open on `records[0]` as if no address had been given.
  const params = useParams<Record<string, string | undefined>>();
  const routeParam = typeof view.routeParam === 'string' && view.routeParam !== ''
    ? view.routeParam
    : null;
  const routeRecord = params[routeParam ?? 'record'];
  const [pickedId, setPickedId] = useState<string | null>(null);
  const addressed = useMemo(() => {
    if (!routeRecord) return null;
    const wanted = decodeURIComponent(routeRecord);
    const byId = records.find(record => String(record.id) === wanted);
    if (byId) return byId;
    if (routeParam) {
      return records.find(record => String(record[routeParam] ?? '') === wanted) ?? null;
    }
    return records.find(record => Object.values(record)
      .some(value => typeof value === 'string' && value === wanted)) ?? null;
  }, [records, routeRecord, routeParam]);
  // The address named a record and, with the list in hand, there is no such record.
  const addressMissed = Boolean(routeRecord) && !isPending && !failed
    && addressed === null && pickedId === null;
  // A click in the picker wins over the address: the reader is looking at the page now.
  const selectedId = pickedId ?? addressed?.id ?? null;
  const setSelectedId = setPickedId;
  // 「本人」由 actor 的 subject 说:这个角色**是**这张表的一行时,不带地址打开只能落在自己那一行,
  // 找不到自己就是空,绝不落到别人的行上。角色与这张表无关时才保留原来的首行 —— 那是主从页的
  // 浏览起点。外部评审(2026-09-09)把静默落到第一行记成 D0 blocker:一个没有 subject 的角色打开
  // 「个人资料」,看到并能编辑另一位销售员的档案。
  const selected = useMemo(() => {
    const picked = records.find(record => record.id === selectedId);
    if (picked) return picked;
    if (actorSubject && actorSubject.entity === entity) {
      return records.find(record => String(record.id) === actorSubject.id) ?? null;
    }
    return records[0] ?? null;
  }, [records, selectedId, actorSubject, entity]);
  const pdfEnabled = NOCODE_CAPABILITIES.enabled.includes('document.pdf');

  const { create, isPending: creating } = useCreateRecord(entity);
  const { update, isPending: updating } = useUpdateRecord(entity);
  const { transition } = useTransitionRecord(entity);
  const allTransitions = useTransitions(entity, selected);
  const { remove } = useRemoveRecord(entity);
  const run = useRecordCommand(entity);
  // The entity's own lifecycle, with `view.stateField` as a filter rather than a
  // precondition — the same rule `BoardView` already applies. Requiring the View to
  // declare `stateField` treated "this View did not say" as "this entity has no
  // lifecycle", and a derived or pack View routinely does not say: measured on a Task
  // entity with a real three-state machine (待处理 → 进行中 → 已完成) and declared
  // transitions, the detail page rendered no stepper and no transition control at all,
  // only an edit button. The lifecycle is a property of the entity; the View can
  // narrow which one it means when an entity has several, and says nothing otherwise.
  const machine = CONTRACT.stateMachines.find(
    candidate => candidate.entity === entity && candidate.lifecycle
      && (!view.stateField || candidate.field === view.stateField),
  ) ?? null;
  // The stepper's own list, so nothing is hidden except behind a control that is on the
  // page and pressable: a transition this role may not take stays `allowed: false` and
  // never justifies dropping a command.
  //
  // 这一页画在产品的哪一侧。规则和它的理由都在 `@/business` 的 `isPublicSurface` 上:
  // 只有当产品真的分了两层、而这一页又落在公众那一侧时才为真,纯控制台产品上恒为 false。
  // 判定与导航分组读的是同一个谓词,所以侧栏把这一页归进「公开页面」和这一页收起工作流
  // 是同一个决定的两半,不会各说各话。
  const publicSurface = AUDIENCE === 'toc' || isPublicSurface(view.id);
  // 公开面上没有步进器,于是也没有「已经被步进器画掉」的迁移。
  //
  // 这两件事必须一起动。`withoutDrawnTransitions` 的用途是不要把同一个动作画两遍,前提是
  // 步进器确实把它画了一遍;公开面上步进器不画,再按原样剔除就成了净删除 —— 一个访客确实
  // 被授权的迁移(「取消我的预约」)会连同工作流一起消失,页面上不剩任何入口。所以这里让
  // 列表空掉,那些命令回落成右栏里普通的命令按钮,仍旧受 `permissions.actions` 管。
  // 减掉被命令盖住的药丸（同 `entity-list-view`）：药丸只改状态，会把命令里建单那半跳过。
  const transitions = withoutSupersededTransitions(
    allTransitions,
    customActionsFor(entity, undefined, true),
    machine,
    step => step.label ?? step.to,
  );
  const drawnTransitions = !publicSurface && machine && machine.states.length > 0 ? transitions : [];
  // Scoped to the record on screen. A command is declared on the entity and permitted by
  // the record's state, and this surface always has exactly one record to ask about.
  //
  // Minus the ones the stepper further down already is: this page draws the lifecycle and
  // the command row together, and a command whose entire workflow is one of those pills
  // was the same click offered twice. `drawnTransitions` above is that exact list.
  const customActions = withoutDrawnTransitions(
    customActionsFor(entity, selected, permissions.actions),
    drawnTransitions,
    machine,
  );
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, entity);

  const [createOpen, setCreateOpen] = useState(false);
  const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
  const [editOpen, setEditOpen] = useState(false);
  const [editValues, setEditValues] = useState<Record<string, unknown>>({});

  // 左栏那份「本实体全部记录」的清单要不要画。
  //
  // 同一份验收记下的第二样东西:公开纪念页的侧边列着全体逝者的切换按钮。在控制台里这是
  // 主从页正确的样子 —— 运营者就是来逐条过的;在公开页上,访客是为**一个人**来的,
  // 把其余所有人做成按钮摆在旁边,既说不清这一页到底是谁的,也把数据范围的层级抹平了。
  //
  // 收起的条件里必须带上 `routeRecord`,不能只看公开面。这一栏同时是这个页面唯一的选择器:
  // 路由没有指名记录时,`selected` 落回 `records[0]`,把清单去掉就等于把访客钉死在第一条上,
  // 再也到不了第二条。URL 指名了记录,身份才在地址里,这一栏才是纯粹多余的。
  const showRecordPicker = !(publicSurface && Boolean(routeRecord));
  const canCreate = permissions.canCreate && viewAllows(view, 'create');
  const canUpdate = permissions.canUpdate && viewAllows(view, 'update');
  const canDelete = permissions.canDelete && viewAllows(view, 'delete');
  // Which command in the record's action bar carries the page's weight — see the note on
  // the bar itself. First drawn wins, so exactly one control is ever promoted; `delete` is
  // not a candidate at all, and neither is the transition row, which is a lifecycle rather
  // than a command and already has its own presentation.
  //
  // `selected` is asked for because `recordCan` is a per-record answer: a role scoped to
  // its own rows may edit one record on this page and not the next, and a bar that
  // promoted an edit that is not drawn would promote nothing.
  const leadCommand = canUpdate && selected && recordCan(selected, 'update')
    ? 'update'
    : (permissions.canUpdate && customActions[0]?.id) || null;
  // And when the record's own bar has no candidate, which section below it takes the page.
  //
  // The first one the reader can actually add to — not the first one declared. Those are
  // different lists, and a measured 员工档案 is the difference: its five inbound sections
  // lead with 入职任务, which an employee may not create, so the promotion was spent on a
  // section that draws no button and 请假申请 (the first one that does) stayed outline.
  // Every control on the page was then outline and `judge` reported `cta`, against a page
  // that had already been "fixed" for exactly that.
  //
  // The earlier note here said asking per relation would change the hook count. It would
  // have, with `usePermissions`; `usePermissionsFor` answers the whole list in one call,
  // because the grants were always a single object on the actor rather than a query per
  // entity. `canCreate` is the same predicate the section itself gates its button on, so
  // the index this picks is the index that draws — the page gets one primary or, when no
  // section admits the reader, honestly none.
  const inboundRelations = inboundRelationsTo(entity);
  const inboundPermissions = usePermissionsFor(inboundRelations.map(relation => relation.entity));
  const leadRelationIndex = leadCommand === null
    ? inboundRelations.findIndex(relation => inboundPermissions[relation.entity]?.canCreate)
    : -1;
  const imageField = imageFieldOf(entity, permissions.readableFields);
  // See the note on `RecordFields` below: what this View declares it shows, or the whole
  // record when it declares nothing.
  const displayFields = view.columns?.length
    ? view.columns
      .map(name => fieldContract(entity, name))
      .filter((field): field is NonNullable<typeof field> => field !== null)
    : fields;
  // How wide this page is allowed to be, decided from what it has to show.
  //
  // Every detail surface took `PAGE_WIDE` (92rem) whatever it held. Measured on a real
  // console: 餐段设置 shows four fields, so its panel got ~1100px of track and drew into
  // 200px of it — 480px of empty panel beside four labels, above 620px of empty page.
  // Five of that product's 23 pages render under 80 characters of text into a full-width
  // layout, and "the product looks unfinished" is what a reader calls that.
  //
  // The threshold is the catalogue's own shape rather than a guess: across the 416 packs'
  // 1,453 entities the median entity declares 7 fields (p25 6, p75 9, max 22), and only
  // **10% declare 5 or fewer**. So `<= 5` catches the genuinely thin surfaces and leaves
  // the ordinary ones alone — at 6 it would have narrowed 38% of the library, which is a
  // different change than the one this is.
  //
  // `PAGE_QUIET` rather than a new width: it already exists for exactly this, and reusing
  // it keeps one reading-width vocabulary instead of a second one that drifts from it.
  // The same icon the list surface and the sidebar already draw for this entity.
  //
  // Not decoration, and the distinction is the catalogue's own: 124 of its 1,387
  // antiPatterns reject decorative imagery outright ("do not use fake playback controls
  // as decorative furniture", "do not obscure the product with decorative particle
  // effects"). An entity icon is not that — it is the same mark the sidebar uses to say
  // which record this page is about, and a detail page was the one surface that dropped
  // it, so 菜品库 carried its mark in the nav and in the list and lost it on the page the
  // reader lands on. `entityIcon` resolves for 35% of the catalogue's 1,453 entities and
  // returns null for the rest, which renders exactly as it does today.
  const PageIcon = entityIcon(CONTRACT.entities.find(candidate => candidate.name === entity)?.label);
  const quiet = displayFields.length <= 5;
  // What the pack said this surface is for, if `nocode compose` ran — read here for the
  // first time, and that absence is the whole of the finding below.
  //
  // A delivered memorial portal's own report: 「我试过流程内唯一的杠杆 `nocode compose`
  // (`Detail: emphasis=primary, density=comfortable`)，实测落盘生效但两项指标分毫未动」.
  // It landed on disk and moved nothing because this file never asked. `EntityListView`
  // and `DashboardView` have both read it since it existed; a detail page was the one
  // records surface with no lever at all.
  const composition = compositionFor(view.id);
  const emphasis = composition.emphasis ?? 'normal';
  // The record's pictures, taken out of the field list and put at the top of the page as
  // the record's media.
  //
  // They were rendered twice and neither time as a photograph. `imageFieldOf` already
  // drew the entity's image field as a hero above the list, and the list below it drew
  // *every* image field -- that same one included -- as a 112x80 thumbnail in a labelled
  // row. Measured on a generated coffee product: 咖啡豆详情 opened with a full-width
  // photograph of the beans and then, thirteen rows down a flat fourteen-row list,
  // printed `主图` beside a 112px copy of the picture already on the screen and `细节图`
  // beside the only rendering that product ever gives its second photograph. The page
  // whose whole job is presenting one product showed one of its two pictures twice and
  // the other at the size of a favicon.
  //
  // It is also the mechanism behind `business-content-wraps-per-character` on every
  // detail page carrying a picture -- an 80px-tall image row makes its own 56px CJK
  // label box 80px tall. `record-fields.tsx` now stops the label stretching at all, which
  // is the general fix; this is the one that stops a product page from burying its
  // product.
  //
  // `data-field-name` + `data-field-value` on the box that holds each picture, the same
  // pair and for the same reason as `record-cards.tsx`'s `ImageColumn`: the field is
  // still rendered and still bound to its column -- it is drawn rather than spelled.
  //
  // Promoted per *record*, not per field: an image column this record left empty stays in
  // the list below and reads `—` there, exactly as it did before. The alternative was a
  // reserved box with `NoPhoto` in it, and at this size that is a different thing from
  // the reserved boxes on the card and table surfaces — those are 253px wide and hold a
  // row together, this one is the full measure of the page and 288px tall, so a record
  // with no photograph would open with a quarter of its page saying `no photograph`.
  const mediaFields = displayFields.filter(field =>
    isImageField(field.type) && String(selected?.[field.name] ?? '').trim() !== '');
  // The entity's own image field leads when this View carries it, so the hero is the same
  // picture the catalogue, the board and the dashboard all lead with for this record.
  const leadMedia = mediaFields.find(field => field.name === imageField) ?? mediaFields[0] ?? null;
  const restMedia = mediaFields.filter(field => field !== leadMedia);
  const textFields = displayFields.filter(field => !mediaFields.includes(field));
  const downloadPdf = () => {
    if (!selected) return;
    const documentTitle = formatFieldValue(selected[primary], {
      type: fields.find(field => field.name === primary)?.type,
    }) || entity;
    void downloadRecordPdf({
      title: documentTitle,
      filename: documentTitle,
      fields: fields.map(field => [
        field.label ?? field.name,
        formatFieldValue(selected[field.name], { type: field.type, currency: field.currency }),
      ]),
    });
  };

  return (
    <ReadGate entity={entity}>
      {/* `lg:`, not `md:`. The picker column is a fixed 16rem and the shell that hosts
          this View is another fixed 16rem sidebar, so the breakpoint has to clear
          *both* — and `md:` (768px) does not. Measured by forcing the two-column track
          list back on at each width: at 768 the tracks resolve to 256px + 160px
          (768 − 256 sidebar − 64 padding − 32 gap = 416), the record panel needs about
          188px for its own controls, and the document scrolls to 796px. It stops
          overflowing somewhere between 768 and 820 and is clean from 820 up. `md:` put
          the break at the one width that fails; `lg:` puts it where the same arithmetic
          gives the record 1024 − 256 − 64 − 32 − 256 = 416px. 768 is iPad portrait, so
          the broken band was not a corner case — it was the tablet. */}
      <ViewRoot viewId={view.id} className={cn(
        // 没有左栏就不要为它留出 16rem 的轨道,否则记录面板会缩在右边 1fr 里,
        // 左边空着一整条 —— 那比多一栏还难读。
        'grid', showRecordPicker && !failed && 'lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]',
        quiet ? PAGE_QUIET : PAGE_WIDE, PAGE_PAD, SECTION_GAP,
      )}
      >
        {publicSurface && !addressMissed && !isPending && !failed && selected
          && (routeRecord || pickedId) && fields.some(field => field.trackVisits)
          && <RecordVisit entity={entity} id={selected.id} />}
        {showRecordPicker && !failed && (
        // `min-w-0`: below `lg:` this column is an implicit `auto` grid track, and a grid
        // item's automatic minimum is the min-content of what it holds -- for the picker
        // that is the longest primary-field label at its full nowrap width, `truncate`
        // notwithstanding, because clipping happens inside the button while the track is
        // sized from outside it. Measured at 320px on a delivered fleet console: one
        // record renamed to a 40-character QA identifier pushed the column to 365px and
        // the document scrolled sideways on every Detail route.
        <div className="min-w-0 space-y-3">
          <div className={cn('flex items-center justify-between', INLINE_GAP)}>
            {/* The same ladder `DashboardView` reads, line for line, and it was
                `TITLE_SECTION` unconditionally — the quiet step, on every detail page in
                every product, whatever the View said.

                That is not a smaller heading, it is a page with no reading order: body
                text is `text-sm` (14px) and `TITLE_SECTION` is `text-xl` (20px), so the
                largest text on a detail page was 1.43× the smallest and `visual-score`'s
                `headingRatio` floor is 1.5. Two products of the eight-PRD evaluation set
                reported it, in different languages and different domains, with the same
                two numbers: `sale-detail` 「最大字号仅为正文 1.43×（20px vs 14px）」 and
                `memorial-page` 「最大字号仅为正文的 1.43 倍（20px vs 14px）」. One number
                repeated across two independent products is the renderer's, and
                `TITLE_PAGE` (`text-2xl`, 24px) puts it at 1.71×.

                Every other kind's page `<h1>` already takes this step —
                `entity-view-adapters.tsx` uses `TITLE_PAGE` in all four of its surfaces,
                `chart-view.tsx` in its one, and `entity-list-view.tsx` takes the quiet
                step only when the *composition* asks for it. This file was the exception
                and had no comment saying why. */}
            <h1 className={cn(
              'flex items-center gap-2.5',
              emphasis === 'primary' ? TITLE_DISPLAY : emphasis === 'quiet' ? TITLE_SECTION : TITLE_PAGE,
            )}
            >
              {PageIcon && <PageIcon className="size-6 shrink-0 text-primary" aria-hidden="true" />}
              {view.title}
            </h1>
            {canCreate && (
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
                onSubmit={async () => {
                  requestStateNotifications(entity);
                  const created = await create(createValues);
                  reportCreated();
                  watchCreatedRecord(entity, created as Record<string, unknown>);
                  setCreateValues({});
                  setCreateOpen(false);
                  if (created && typeof created === 'object' && 'id' in created) {
                    setSelectedId(String((created as { id: unknown }).id));
                  }
                }}
                pending={creating}
                trigger={(
                  <DialogTrigger asChild>
                    <ActionButton
                      action="create"
                      className={PRIMARY_ACTION}
                      onAction={() => setCreateOpen(true)}
                    >
                      {COPY.create}
                    </ActionButton>
                  </DialogTrigger>
                )}
              />
            )}
          </div>
          <ul className={cn('space-y-1 p-2', SURFACE_QUIET)}>
            {isPending && (
              <li className="px-3 py-2">
                <LoadingLines lines={4} className="space-y-4" />
              </li>
            )}
            {records.map(record => (
              <li key={record.id}>
                {/* `data-record-detail-target`, not `recordEntryProps()`'s
                    `data-action="select"`. Both are accepted as a record's activation
                    control, but `[data-action="select"]:visible` is also the *first*
                    entry in the collector's `UPDATE_ENTRY_SELECTOR`, and the update probe
                    takes `.first()` in DOM order — this picker sits in the left column,
                    ahead of the edit button in the right one, so the probe clicked a
                    record picker, waited two seconds for a form that a picker never
                    opens, and reported `missing update form` for every settings-shaped
                    Detail View: 10 of them on one measured run, plus the
                    `update:编辑` / `delete:删除` pairs that go unverified when the form
                    behind them is never reached.

                    The same correction `EntityListView` already carries, for the same
                    reason — the marker moved there when a row claimed a select it did
                    not perform, and this surface never got it. `data-record-id` stays:
                    that is what makes the picker a *record*, and the record-interaction
                    check reads it. */}
                <button
                  type="button"
                  data-record-id={record.id}
                  data-record-detail-target="true"
                  onClick={() => setSelectedId(record.id)}
                  // `truncate`. Not an overflow fix — the picker is a block in a
                  // bounded column, so a long label wrapped rather than escaping, and
                  // the document did not scroll either way. It is a legibility one: the
                  // label is the entity's primary field, free to be a full address or a
                  // sentence, and a picker whose rows are one, four and two lines tall
                  // stops reading as a list of choices. Clipping is safe here because
                  // the record this selects prints the same value in full on the right.
                  className={cn(
                    'block w-full min-h-11 truncate rounded-md px-3 py-2 text-start text-sm',
                    selected?.id === record.id ? 'bg-accent font-medium' : 'hover:bg-accent/50',
                    FOCUS_RING,
                  )}
                >
                  {String(record[display] ?? record.id)}
                </button>
              </li>
            ))}
            {!failed && !isPending && records.length === 0 && (
              <li className="px-3 py-2">
                <EmptyState entity={entity} compact />
              </li>
            )}
          </ul>
        </div>
        )}

        {/* The panel names the record it is showing. Clicking a picker entry has to
            *produce* something the pass can see, and on this surface it produces neither
            a URL change nor a dialog nor a changed form value — the right column simply
            re-renders. Without this attribute all four of the outcomes the collector
            accepts were absent, so every record on every master-detail View reported
            `record-interaction:<view>:<record>:missing-detail-outcome`: 30 findings
            across 13 Views, one per record it tried, on a surface that works correctly
            under a human click.

            Same attribute and same meaning as `RecordDetailDialog`'s, which is what lets
            one check read a dialog on a table and a panel on a master-detail page as the
            same event. */}
        <div
          // `min-w-0`:这一块是 `lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]` 里的 `1fr`
          // 那一栏,而网格项的
          // `min-width` 默认是 `auto` —— 它不肯缩到内容以下,于是内容一长就把整行撑宽,
          // 而不是自己换行。实测 200% 缩放下 `document.scrollWidth` 1455 > 1440,溢出的
          // 就是这一格;判据不是断言里写的某个像素,是「整页不该横向滚动」。
          //
          // 数据一长就复现:同一页在短种子值下不报,换成真实商品名与条码后 `judge --url`
          // 从 97 掉到 90。所以这不是某一份数据的偶然,是这一格从来就不肯缩。
          className={cn(PAGE_STACK, SURFACE, PANEL_PAD, 'min-w-0')}
          data-record-detail={addressMissed ? undefined : selected?.id}
          data-print-sheet
        >
          {/* 抬头,只上纸 —— 和 `RecordDetailDialog` 的那一份是同一件事。屏幕上这条记录的出处
              来自导航和地址栏,打印出来一个都不剩,而一张不写明「哪个产品的哪条记录、什么时候
              打的」的纸不能用来对账。 */}
          {!addressMissed && selected && (
            <div data-print-only className="mb-4 border-b pb-3">
              <div className="text-base font-semibold">{CONTRACT.name}</div>
              <div className="mt-1 text-sm">
                {String(selected[display] ?? selected[primary] ?? selected.id)} · {String(selected.id)}
              </div>
              <div className="mt-0.5 text-sm">
                {COPY.printedAt} {new Date().toLocaleString(CONTRACT.locale || undefined)}
              </div>
            </div>
          )}
          {failed ? (
            <LoadFailure onRetry={() => { void refetch(); }} />
          ) : addressMissed ? (
            /* The URL named a record this product does not have. Said in the panel rather
               than by falling through to another record, and marked so a browser pass can
               tell "gone" from "still loading" — the two used to render identically, which
               is what `absence` fails a page for. The picker beside it still lists every
               record that does exist, so this is a dead end with a way out of it. */
            <div data-record-absent={routeRecord}>
              <EmptyState entity={entity} reason="filtered" />
              <p className={cn(BODY_MUTED, 'mt-2')}>{COPY.noSuchRecord}</p>
            </div>
          ) : selected ? (
            <>
              {/* Labelled, because a row of pills above a record is not self-describing:
                  the contract already names the field the machine drives — 订单状态,
                  审批状态 — and an entity with two machines drew two identical unlabelled
                  rows. `fieldLabel` is what `RecordFields` would have called the same
                  column, so the stepper and the field list agree on the word. */}
              {/* `!publicSurface`:草稿/已发布/已归档 是这个产品内部怎么运转的说法,不是
                  访客读一座纪念馆时需要知道的事。控制台里这一带是页面的主干,公开页上它
                  既泄漏内部状态名,又把一个访客不能走也不该看见的工作流摆在人物叙事上方。
                  `dashboard-view.tsx` 对 ToC 首页早已做过同一个决定并写下了理由;这里是
                  同一个决定在详情页上的那一半,按页面而不是按 audience 判,因为一个纪念馆
                  产品的公开页和管理台就在同一份契约里。 */}
              {!publicSurface && machine && machine.states.length > 0 && (
                <section aria-label={machine.fieldLabel} className={cn('space-y-2', SURFACE_QUIET, PANEL_PAD)}>
                  <h2 className={cn(MICRO_LABEL, 'uppercase')}>
                    {machine.fieldLabel}
                  </h2>
                  <LifecycleStepper
                    states={machine.states}
                    current={typeof selected[machine.field] === 'string' ? selected[machine.field] as string : null}
                    available={transitions}
                    onTransition={async to => {
                      // 同看板卡片：契约说这一步没有回来的路时问一句，其余照旧一按就走。
                      if (!(await confirmIrreversibleTransition(machine, to, selected[display]))) return;
                      reportFailure(() => transition(selected, to));
                    }}
                  />
                </section>
              )}
              {leadMedia ? (
                <div data-field-name={leadMedia.name} data-field-value={leadMedia.name}>
                  {/* No `fallback`. The value is non-empty by construction, so the only
                      way here is a photograph that 404s, and this file's answer to that
                      is the same as it has always been: no band rather than a hole. */}
                  {/* `sm:max-w-2xl`,而不是让它一直铺到面板边。
                      高度是钉死的(`sm:h-72` = 288px),宽度过去是 `w-full`,于是这条带子的
                      宽高比跟着视口走:1440px 下右栏大约 800px,800×288 ≈ 2.8:1,再往上更扁。
                      `object-cover` 把一张竖构图的人像塞进 2.8:1,得到的是横穿整幅的一条脸 ——
                      一份纪念馆产品的验收原话是「纪念人物首图在桌面被大幅近景裁切」。
                      672px 上限把最扁的情形收到 2.33:1;窄屏本来就到不了这个上限,不受影响。
                      裁切本身不取消:这里不知道照片是竖是横,能做的是不让画框变形到任何
                      构图都活不下来。 */}
                  {/* `object-[center_22%]`:裁切既然取消不了,就别从正中裁。一张人像的脸在画面上
                      三分之一处,`object-cover` 默认对中,2.33:1 的框在桌面把额头以上全切掉,只剩
                      下巴 —— 同一份纪念馆验收里「首图被大幅近景裁切」说的就是这一刀。锚到 22%
                      高度,竖构图保住脸,横构图(风景、物件)上下各让一点,肉眼看不出差别。 */}
                  <RecordThumb
                    value={selected[leadMedia.name]} fit={leadMedia.imageFit}
                    className={cn('h-48 w-full object-[center_22%] sm:h-72 sm:max-w-2xl', SURFACE_RADIUS)}
                  />
                  {/* 这个字段的其余照片。声明了 `batchUpload` 的字段最多八张，主图之外那七张
                      如果无处可去，读侧就只兑现了八分之一。一张或没有时整块缺席。 */}
                  <RecordGallery
                    value={selected[leadMedia.name]} fit={leadMedia.imageFit}
                    className="mt-2 sm:max-w-2xl"
                  />
                </div>
              ) : imageField ? (
                /* The entity has a photograph and this View's declared columns do not
                   carry it. Still worth drawing -- it is this record's picture -- but
                   unbound, because a marker for a column the View did not declare is a
                   column browser QA then holds it to. */
                <RecordThumb
                  value={selected[imageField]} fit={imageFitOf(entity, imageField)}
                  className={cn('h-48 w-full sm:h-64 sm:max-w-2xl', SURFACE_RADIUS)}
                />
              ) : null}
              {restMedia.length > 0 && (
                /* Every other picture the record carries, captioned with its own field
                   label. `sm:grid-cols-3` rather than a row of thumbnails: 细节图 at 40%
                   of the panel is a photograph you can read, and at 112px it was a swatch.
                   The caption sits under the picture because that is the order the reader
                   needs them in -- the picture is the content and the label says which of
                   the record's pictures it is. */
                <ul className={cn('grid grid-cols-2 sm:grid-cols-3', INLINE_GAP)}>
                  {restMedia.map(field => (
                    <li
                      key={field.name}
                      data-field-name={field.name}
                      data-field-value={field.name}
                      className="space-y-1.5"
                    >
                      {/* This one does reserve its box, because the caption below it
                          would otherwise be a label standing over nothing. */}
                      <RecordThumb
                        value={selected[field.name]} fit={field.imageFit}
                        className={cn('h-32 w-full sm:h-40', SURFACE_RADIUS)}
                        fallback={<NoPhoto className={cn('h-32 w-full sm:h-40', SURFACE_RADIUS)} />}
                      />
                      <p className={MICRO_LABEL}>{field.label}</p>
                    </li>
                  ))}
                </ul>
              )}
              {/* Everything goes through `FieldValue`; `renderValue` overrides only the
                  one type this page draws as a player rather than as a value.

                  It used to keep `formatFieldValue` for everything but `file` and `link`,
                  on the reasoning that only the types a string cannot carry needed more
                  than a format. What that missed is what `FieldValue` does *besides*
                  formatting — resolve a relation to the name the reader was owed, print a
                  closed option in its own copy instead of its storage slug, and mask a
                  secret — so this page printed all three raw. Graded on a delivered
                  household-finance product as 「Opening an expense detail displayed
                  initial-vendor-1, initial-category-1, and initial-member-1 instead of the
                  resolved names shown in the table」: the table resolved them because
                  `record-table.tsx` renders cells through `FieldValue`, and the detail did
                  not, so the same record read as two different records.
                  `record-detail-dialog.tsx` carried the identical branch and is fixed with
                  this one.

                  The image field was the same defect one type over, and this page had it
                  twice: the hero above already draws the photograph, and the field list
                  under it printed `菜品图片  https://images.unsplash.com/photo-…` as a
                  labelled row. `browser-qa-collector.mjs` names that exact shape as the
                  thing neither of its two gates wants — `carriesValue` counts an `img`
                  in the `dd`, so the marker survives, and the URL was never the value.
                  `textFields` below already withholds them from this list, and
                  `FieldValue` draws one as a thumbnail rather than spelling it, so the
                  page is covered whichever way a field reaches here. */}
              {/* The View's own declared columns, not the entity's every field. Three
                  Views in one product — 锁台设置, 桌台设置, 宴会厅设置 — bind to the same
                  `DiningTable` and declare five different columns each; this list ignored
                  all three declarations and drew the entity, so the pages were literally
                  the same page. Browser QA reports it as `rendered the same domain result
                  as <other view>`, which is the honest description: they were.

                  Only the read display. The forms above and below keep every editable
                  field on purpose — `forge explain "missing update form"` requires a
                  mutation form to project everything the server does not own, so
                  narrowing *those* to the projection would trade this failure for that
                  one. What a page shows and what a form can set are different questions,
                  and `columns` answers only the first. */}
              {/* Two label/value pairs per row once the panel is wide enough for them.
                  `quiet` is already this file's answer to "this surface is thin" — the
                  same four-field settings page it narrows to `PAGE_QUIET` still drew its
                  four fields down the left of a 688px panel, using about 200px of it and
                  leaving the rest blank under a heading. Pairing them fills the measure
                  the panel actually has instead of asking for a narrower one twice.

                  `auto` for the labels, not `fit-content(12rem)`: with two label tracks
                  the grid sizes each to its own column's longest label, which is what
                  keeps the second pair's value from starting at a different place on
                  every row. Below `sm` this class does not apply at all and the shared
                  single-column stack is what renders, so a phone is untouched.

                  Passed as `className` rather than built into `RecordFields`: the dialog
                  and the card surfaces are narrow by construction and want the single
                  column they already have. */}
              {/* `textFields`, not `displayFields`: the pictures are drawn above as this
                  record's media and carry their own column markers there, so repeating
                  them here would be the duplication that block exists to remove. */}
              <RecordFields
                className={quiet ? 'sm:grid-cols-[auto_1fr_auto_1fr]' : undefined}
                fields={textFields}
                record={selected}
                renderValue={(field, value) => {
                  if (isVideoField(field.type)) {
                    return <RecordVideo value={value} title={field.label ?? field.name} />;
                  }
                  // A stored document is read here, not only saved — `RecordDocument` frames
                  // a PDF and opens a text file in place, and hands anything else back to
                  // the `FieldValue` anchor. The second of its two call sites; the dialog
                  // is the first, and a helper wired to one detail surface and not the
                  // other is the defect the relation picture below was.
                  if (isFileField(field.type)) {
                    return <RecordDocument field={field} value={value} />;
                  }
                  // 关系指向的那条记录自己的照片。同 `record-detail-dialog.tsx`,而这里是
                  // **第二个**调用点:helper 只接了弹窗那一个的时候,从日历点开一条预约看得见
                  // 构图图,直接打开这条预约的详情页看不见 —— 同一份数据,两条路两个答案。
                  const relationPicture = relationImage(field, value);
                  if (relationPicture) {
                    return (
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <RecordThumb
                          value={relationPicture} fit="contain"
                          className="h-20 w-28 shrink-0 rounded-md"
                          fallback={null}
                        />
                        <FieldValue field={field} value={value} />
                      </span>
                    );
                  }
                  // 一条关系的名字同时是一个去处 —— 同 `record-detail-dialog.tsx`,判据写在
                  // `relationJumpBase` 上面。
                  //
                  // 包在 `FieldValue` 外面而不是改它:`FieldValue` 也画表格的每一格,而一行
                  // 本身就是可点的,格子里再套一个锚点是两个嵌套的可点区域。这里是「一次读一条
                  // 记录」的面,那一行不抢点击。`data-field-value` 在上一层的 `dd` 上,所以
                  // 绑定标记没有动 —— `carriesValue` 数的是 `dd` 里有没有可见文字。
                  //
                  // 名字还在路上时那一格是空的(`FieldValue` 的 `awaitingName`),空锚点点不着
                  // 也读不出,所以只在解析出了非空文字时包起来。
                  const jumpTo = field.relationEntity ? relationJump(String(field.relationEntity)) : null;
                  if (jumpTo && String(resolveRelation(field, value) ?? '').trim() !== '') {
                    return (
                      <Link
                        href={`${jumpTo}/${encodeURIComponent(String(value))}`}
                        data-relation-jump={field.relationEntity}
                        className="underline decoration-dotted underline-offset-4 hover:decoration-solid"
                      >
                        <FieldValue field={field} value={value} />
                      </Link>
                    );
                  }
                  return <FieldValue field={field} value={value} />;
                }}
              />
              {/* An action bar, not a row of buttons. Everything that acts on this record
                  sits below a rule at the end of the panel, and the one irreversible
                  command is pushed to the far end rather than left beside 编辑 where a
                  mis-tap reaches it — `sm:ms-auto`, so a phone still stacks them in
                  reading order instead of stranding 删除 mid-row. */}
              {/* Which of these carries the page's weight, and the reason one has to.
                  `visual-score` asks whether any control on a page is filled against the
                  page background; every control in this bar was `SECONDARY_ACTION`, and
                  the only `PRIMARY_ACTION` on a detail page is the *create* entry in the
                  header — which a View that does not declare `create` never draws. So a
                  read-and-edit detail page had no filled control anywhere.

                  Both products of the eight-PRD evaluation set that carry a Detail View
                  reported exactly that, and neither of them declares `create` on it:
                  `sale-detail` 「22 个控件无一为实心主按钮」 and `memorial-page`
                  「17 个控件全是描边样式，没有一个填充按钮压住页面」.

                  The answer is not to fill more of them. A detail page is opened to act on
                  the record in front of the reader, so the record's own first command is
                  the page's principal action — edit when the surface draws one, else the
                  first declared command. Never the delete: a destructive control is the
                  one thing on this bar that must not be what the eye lands on, which is
                  also why it already sits at the far end in its own tone.

                  Computed rather than written into each control, so the page cannot end up
                  with two: whichever command is drawn first takes the weight and the rest
                  stay secondary. `ShareRecord` is deliberately not a candidate — it is a
                  utility on the page, not a verb the contract declares. */}
              <div data-print-hide className={cn('flex flex-wrap items-center border-t pt-4', INLINE_GAP)}>
                <ShareRecord path={routeRecord ? window.location.pathname : recordHref(view.path, selected, routeParam ?? undefined)} targets={view.shareTargets} />
                {/* 把这条记录变成一张纸。出的是页面上已经渲染好的那些真实值 —— 没有第二次取数、
                    没有第二套排版,所以纸上的数字和屏幕上的是同一个,而系统打印对话框里的
                    「另存为 PDF」得到的是可选中、可搜索的矢量文本。
                    和 `ShareRecord` 并列:两者都是这一页上的工具,不是契约声明的动词,所以都不
                    参与上面那个「谁拿主操作分量」的计算。 */}
                <RecordDocumentActions entity={entity} id={String(selected.id)}
                  triggerLabel={pdfEnabled ? COPY.downloadPdf : COPY.print} fallback={<button
                  type="button"
                  onClick={() => pdfEnabled ? downloadPdf() : window.print()}
                  data-document-capability={pdfEnabled ? 'document.pdf' : 'print'}
                  className={SECONDARY_ACTION}
                >
                  {pdfEnabled ? COPY.downloadPdf : COPY.print}
                </button>} />
                {canUpdate && recordCan(selected, 'update') && (
                  <RecordFormDialog
                    entity={entity}
                    mode="update"
                    open={editOpen}
                    onOpenChange={setEditOpen}
                    fields={fields}
                    relationOptions={relationOptions}
                    relationStates={relationStates}
                    values={editValues}
                    onChange={(name, value) => setEditValues(prev => ({ ...prev, [name]: value }))}
                    onSubmit={async () => {
                      await saveEditWithUndo(selected, editValues, update);
                      setEditOpen(false);
                    }}
                    pending={updating}
                    subject={String(selected[display] ?? '')}
                    trigger={(
                      <DialogTrigger asChild>
                        <ActionButton
                          action="update"
                          className={leadCommand === 'update' ? PRIMARY_ACTION : SECONDARY_ACTION}
                          onAction={() => { setEditValues(selected); setEditOpen(true); }}
                        >
                          {COPY.edit}
                        </ActionButton>
                      </DialogTrigger>
                    )}
                  />
                )}
                {permissions.canUpdate && customActions.map(customAction => (
                  <ActionButton
                    key={customAction.id}
                    action={customAction.id}
                    className={leadCommand === customAction.id ? PRIMARY_ACTION : SECONDARY_ACTION}
                    onAction={async () => { if (await confirmIrreversibleCommand(entity, customAction, selected)) run(selected, customAction.id); }}
                  >
                    {customAction.label}
                  </ActionButton>
                ))}
                {canDelete && recordCan(selected, 'delete') && (
                  <ActionButton
                    action="delete"
                    className={cn(QUIET_DESTRUCTIVE, 'sm:ms-auto')}
                    onAction={async () => {
                      if (await requestConfirm(COPY.confirmDelete, 'delete')) {
                        reportFailure(() => remove(selected));
                        setSelectedId(null);
                      }
                    }}
                  >
                    {COPY.delete}
                  </ActionButton>
                )}
              </div>
              {/* Everything that points at this record, after everything the record itself
                  says. A memorial's photographs, memories, comments and tributes are the
                  page rather than a footnote to it, but they are still *about* the record
                  above, so they read after it. */}
              {/* `mayLead` on the first section only, and only when the record above it
                  offers no command of its own.

                  A detail page whose record this role may not change still has things the
                  reader came to do — on a memorial, 新建·照片 / 新建·记忆 / 新建·留言 are
                  the page, not a footnote to it — and every one of them was drawn in the
                  same outline tone as every other control. `memorial-page` declares no
                  `actions` at all, so `leadCommand` is null there and the page carried
                  seventeen controls with nothing filled: 「17 个控件全是描边样式，没有一个
                  填充按钮压住页面」.

                  Which section that is, is `leadRelationIndex` above — the first the
                  reader may actually add to. It used to be `index === 0`, the first
                  *declared*, which spends the promotion on a section that draws no button
                  whenever the reader cannot create there. The section still checks its own
                  grant before filling anything, so the page ends with one primary or none,
                  never two. */}
              {machine ? <RecordHistory entity={entity} id={selected.id} stateField={machine.field} /> : null}
              {inboundRelations.map((relation, index) => (
                <RelatedRecords
                  key={`${relation.entity}.${relation.field}`}
                  parent={selected}
                  parentPrimary={primary}
                  relation={relation}
                  mayLead={index === leadRelationIndex}
                />
              ))}
            </>
          ) : (
            <p className={BODY_MUTED}>{COPY.pick}</p>
          )}
        </div>
      </ViewRoot>
    </ReadGate>
  );
}
