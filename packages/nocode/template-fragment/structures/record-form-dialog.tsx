import { domainErrorCopy } from '@/business/domain-error-copy';
import { AggregateFields, type AggregateDraft } from './aggregate-fields';
// The one create/update dialog every generic surface opens.
//
// There were six of them: create and update in `entity-list-view.tsx`, create and update
// in `entity-detail-view.tsx`, update and `CreateEntry` in `dashboard-view.tsx`. All six
// were the same fourteen lines — `Dialog` / `DialogContent` / `DialogHeader` /
// `DialogTitle` / `EntityForm` — and all six carried the same four defects, because a
// defect copied six times is one defect with six addresses:
//
//   * `<DialogTitle>{view.title}</DialogTitle>`. A dialog for creating one 订单, titled
//     订单管理 — the name of the page behind it. Nothing in the overlay said whether it
//     was going to create a record or change the one you had open.
//
//   * No `DialogDescription`. Radix warns about the missing `aria-describedby` and a
//     screen reader announces a title and then a field, but the visible cost is larger:
//     the `*` on required labels is a convention the form never explains, and a form
//     opened from a query-scoped page silently arrives with a field prefilled.
//
//   * `await create(values)` with nothing around it. `useCreateRecord` returns
//     `mutateAsync`, which *rejects*: a server that refuses the record produced an
//     unhandled promise rejection in the console and a dialog that sat open with no
//     message, no error and no closed state. The person's next move is to press Save
//     again.
//
//   * The submit button as the last element of a form inside a `max-h-[90vh]`
//     scroll box. On a fifteen-field entity the only control that ends the task is
//     below the fold on every screen, with no indication it is there.
//
// So this file owns the overlay and the action bar, and `form-sections.ts` owns which
// fields are on it and in what order. `EntityForm` still renders every control — the type
// dispatch, the markers browser QA reads, `data-qa-field`, `data-view="EntityForm"` — and
// this deliberately does not reimplement any of it: a second form component is a second
// place for a relation to render as a text box.
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useDialogReturnFocus } from './dialog-focus';
import { requestConfirm } from './confirm';
import { CONTRACT } from './contract-i18n';
import { entityFields, usePermissions, useRelatedRecords, type DomainRecord } from '@/business';
import { cn } from '@/lib/utils';
import { EntityForm, type FormField } from '@/components/structures';

export function withWritableOptions(
  fields: readonly FormField[], choices?: Readonly<Record<string, readonly string[]>>,
): FormField[] {
  return fields.map(field => {
    const values = choices?.[field.name];
    return values ? { ...field, options: values } : field;
  });
}

/**
 * `useRelationStates`' shape, declared structurally rather than imported: this fragment
 * ships against whatever template version an app was scaffolded with, and importing a
 * symbol that only exists in the newer one is a build error rather than a missing state.
 * Same reasoning `field-render.tsx` records for its copy of `fileNameOf`.
 */
export type RelationStates = Readonly<Record<string, {
  readonly kind: 'available' | 'bound' | 'denied' | 'empty';
  readonly label?: string;
  readonly entity?: string;
}>>;

/** The relation fields the server writes from the actor's own record. */
export function boundRelationNames(states?: RelationStates): string[] {
  return Object.entries(states ?? {}).filter(([, state]) => state.kind === 'bound').map(([name]) => name);
}
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  createFormFieldsFor, formFieldsFor, headingSection, initialLifecycleState, labelsFor,
  LARGE_FORM, missingRequiredChoices, reachableStateFieldsFor, settledChoicesIn,
  withSectionHeadings, uncheckedBooleansIn,
  type DeclaredFormField, type FormSectionId,
  bornStatesOf,
} from './form-sections';
import { trpc } from '@/lib/trpc';
import { lifecycleOf } from './record-detail-dialog';
import { primaryFieldNameOf } from './field-render';
import { MICRO_LABEL, PRIMARY_ACTION, SECONDARY_ACTION } from './design-system';
import { PasteToFill } from './paste-to-fill';
import { AutoTranslation } from './auto-translation';
import { ApplyRecordTemplate } from './apply-record-template';
import { pick } from './copy';


const COPY = {
  retainSecrets: pick({
    in: 'Biarkan kata sandi atau kunci rahasia kosong untuk mempertahankan nilai saat ini.',
    zh: '密码或密钥留空时保留原值。', 'zh-TW': '密碼或金鑰留空時保留原值。',
    ru: 'Оставьте пароли и секретные ключи пустыми, чтобы сохранить текущие значения.', en: 'Leave passwords or secret keys blank to keep their current values.', pl: 'Zostaw hasła lub klucze tajne puste, aby zachować bieżące wartości.',
    pt: 'Deixe senhas ou chaves secretas em branco para manter os valores atuais.',
    es: 'Deja las contraseñas o claves secretas en blanco para conservar sus valores actuales.',
    de: 'Passwörter oder geheime Schlüssel leer lassen, um die aktuellen Werte beizubehalten.',
    it: 'Lascia vuote le password o le chiavi segrete per mantenere i valori attuali.',
    fr: 'Laissez les mots de passe ou les clés secrètes vides pour conserver leurs valeurs actuelles.',
    ja: 'パスワードや秘密鍵を空欄にすると、現在の値が維持されます。',
    ar: 'اترك كلمات المرور أو المفاتيح السرية فارغة للاحتفاظ بقيمها الحالية.',
    ko: '비밀번호나 비밀 키를 비워 두면 현재 값이 유지됩니다.',
    tr: 'Mevcut değerleri korumak için parolaları veya gizli anahtarları boş bırakın.',
  }),
  // 「已经有一条同名的了」。
  //
  // `primaryField` 是产品说「这个字段标识一条记录」的地方,而这一层从来没有任何东西让那句话
  // 成立:两条车牌一模一样的记录静默保存,列表里多出一行,谁都没说什么。一份交付的验收评审
  // 记下的正是这个:「新建第二条 11테 9090 后立即回到列表并出现两行;保存前后没有重复计数、
  // 确认对话框或撤销入口」,并且指出同一个产品的删除操作**有**确认框 ——「确认模式存在但未用于
  // 重复车牌」。
  //
  // 问一句而不是拒绝,因为契约分不出这两种同值:两个同名的客户是对的,两块同号的车牌不是,
  // 而 `primaryField` 两种都在上面。能诚实说出口的是「这个值已经在了」,不是「这个值不允许」。
  //
  // 服务端 list 不分页；精确比对后的可读记录数可用于重复登记确认。
  duplicateIdentity: (label: string, value: string, count: number) => pick({ in: `Catatan dengan ${label} "${value}" sudah ada. Tetap buat satu lagi?`,
    zh: `已经有一条「${label}」是「${value}」的记录了。仍然新建吗？`,
    'zh-TW': `已經有一條「${label}」是「${value}」的記錄了。仍然新建嗎？`,
    ru: `Запись с полем «${label}» = «${value}» уже есть. Всё равно создать ещё одну?`, en: `A record with ${label} "${value}" already exists. Create another one anyway?`, pl: `Rekord z ${label} „${value}” już istnieje. Utworzyć mimo to kolejny?`,
    ko: `${label}이(가) "${value}"인 기록이 이미 있습니다. 그래도 새로 만들까요?`,
    ja: `${label} が「${value}」のレコードはすでにあります。それでも新規作成しますか？`,
    pt: `Já existe um registro com ${label} "${value}". Criar outro mesmo assim?`,
    es: `Ya existe un registro con ${label} «${value}». ¿Crear otro de todos modos?`,
    fr: `Un enregistrement avec ${label} « ${value} » existe déjà. En créer un autre malgré tout ?`,
    de: `Ein Datensatz mit ${label} „${value}“ existiert bereits. Trotzdem einen weiteren anlegen?`,
    it: `Esiste già un record con ${label} «${value}». Crearne comunque un altro?`,
    ar: `يوجد بالفعل سجل يحمل ${label} «${value}». هل تريد إنشاء سجل آخر رغم ذلك؟`,
    tr: `${label} değeri "${value}" olan bir kayıt zaten var. Yine de yeni bir tane oluşturulsun mu?`,
  }) + ` (${count})`,
  // 领域声明了 `primaryFieldRepeats` 时的那一句:重复是合法的,所以不是「已经有了,还建吗」,
  // 而是「已有 N 条,再登记一条吗」——把数目说出来是请求写明的规则(「新增重复车牌时显示
  // 已有记录数并要求管理员确认」),不是提醒。
  duplicateIdentityAllowed: (label: string, value: string, count: number) => pick({
    in: `Sudah ada ${count} catatan dengan ${label} "${value}". Pengulangan diperbolehkan — daftarkan satu lagi?`,
    zh: `「${label}」为「${value}」的记录已有 ${count} 条。允许重复登记 —— 再登记一条吗？`,
    'zh-TW': `「${label}」為「${value}」的記錄已有 ${count} 條。允許重複登記 —— 再登記一條嗎？`,
    ru: `Записей с «${label}» = «${value}» уже ${count}. Повторы допускаются — зарегистрировать ещё одну?`,
    en: `${count} record(s) with ${label} "${value}" already exist. Repeats are allowed — register one more?`, pl: `Istnieje już ${count} rekord(ów) z ${label} „${value}”. Powtórzenia są dozwolone — zarejestrować kolejny?`,
    ko: `${label}이(가) "${value}"인 기록이 이미 ${count}건 있습니다. 중복 등록이 허용됩니다 — 한 건 더 등록할까요?`,
    ja: `${label} が「${value}」のレコードはすでに ${count} 件あります。重複登録は許可されています。もう 1 件登録しますか？`,
    pt: `Já existem ${count} registro(s) com ${label} "${value}". Repetições são permitidas — registrar mais um?`,
    es: `Ya existen ${count} registro(s) con ${label} «${value}». Se permiten repeticiones — ¿registrar otro?`,
    fr: `${count} enregistrement(s) avec ${label} « ${value} » existent déjà. Les doublons sont autorisés — en enregistrer un autre ?`,
    de: `Es gibt bereits ${count} Datensatz/Datensätze mit ${label} „${value}“. Wiederholungen sind erlaubt – einen weiteren anlegen?`,
    it: `Esistono già ${count} record con ${label} «${value}». Le ripetizioni sono consentite — registrarne un altro?`,
    ar: `يوجد بالفعل ${count} سجل(ات) يحمل ${label} «${value}». التكرار مسموح — هل تريد تسجيل سجل آخر؟`,
    tr: `${label} değeri "${value}" olan ${count} kayıt zaten var. Tekrarlara izin verilir — bir tane daha kaydedilsin mi?`,
  }),
  save: pick({ in: 'Simpan', zh: '保存', 'zh-TW': '保存', pt: 'Salvar', ru: 'Сохранить', en: 'Save', pl: 'Zapisz', fr: 'Enregistrer', de: 'Speichern', it: 'Salva', es: 'Guardar', ja: '保存', ar: 'حفظ', ko: '저장', tr: 'Kaydet' }),
  cancel: pick({ in: 'Batal', zh: '取消', 'zh-TW': '取消', pt: 'Cancelar', ru: 'Отмена', en: 'Cancel', pl: 'Anuluj', fr: 'Annuler', de: 'Abbrechen', it: 'Annulla', es: 'Cancelar', ja: 'キャンセル', ar: 'إلغاء', ko: '취소', tr: 'Vazgeç' }),
  createTitle: (label: string) => (pick({ in: `${label} baru`, zh: `新建${label}`, 'zh-TW': `新建${label}`, pt: `Novo ${label}`, ru: `Создать: ${label}`, en: `New ${label}`, pl: `Nowy: ${label}`, es: `Nuevo ${label}`, de: `Neu: ${label}`, it: `Nuovo ${label}`, fr: `Nouveau ${label}`, ja: `${label} を新規作成`, ar: `${label} جديد`, ko: `${label} 새로 만들기`, tr: `Yeni ${label}` })),
  updateTitle: (label: string, subject?: string) => {
    const head = pick({ in: `Ubah ${label}`, zh: `编辑${label}`, 'zh-TW': `編輯${label}`, pt: `Editar ${label}`, ru: `Изменить: ${label}`, en: `Edit ${label}`, pl: `Edytuj: ${label}`, es: `Editar ${label}`, de: `${label} bearbeiten`, it: `Modifica ${label}`, fr: `Modifier ${label}`, ja: `${label} を編集`, ar: `تعديل ${label}`, ko: `${label} 수정`, tr: `${label} düzenle` });
    if (!subject) return head;
    return pick({ in: `${head} · ${subject}`, zh: `${head}：${subject}`, 'zh-TW': `${head}：${subject}`, pt: `${head} · ${subject}`, ru: `${head} · ${subject}`, en: `${head} · ${subject}`, pl: `${head} · ${subject}`, es: `${head} · ${subject}`, de: `${head} · ${subject}`, it: `${head} · ${subject}`, fr: `${head} · ${subject}`, ja: `${head} · ${subject}`, ar: `${head} · ${subject}`, ko: `${head} · ${subject}`, tr: `${head} · ${subject}` });
  },
  createHelp: pick({ in: 'Isi bidang di bawah lalu simpan. Bidang bertanda * wajib diisi.',
    zh: '填写下面的字段后保存。标有 * 的为必填项。', 'zh-TW': '填寫下面的字段後保存。標有 * 的為必填項。',
    pt: 'Preencha os campos abaixo e salve. Os campos marcados com * são obrigatórios.', ru: 'Заполните поля ниже и сохраните. Поля со звёздочкой обязательны.', en: 'Fill in the fields below and save. Fields marked * are required.', pl: 'Wypełnij poniższe pola i zapisz. Pola oznaczone * są wymagane.', fr: 'Remplissez les champs ci-dessous puis enregistrez. Les champs marqués * sont obligatoires.', de: 'Füllen Sie die Felder unten aus und speichern Sie. Mit * markierte Felder sind Pflichtfelder.', it: 'Compila i campi qui sotto e salva. I campi con * sono obbligatori.', es: 'Rellena los campos siguientes y guarda. Los campos marcados con * son obligatorios.', ja: '以下の項目を入力して保存してください。* は必須項目です。', ar: 'املأ الحقول أدناه واحفظ. الحقول المعلّمة بـ * مطلوبة.',
    ko: '아래 항목을 입력한 뒤 저장하세요. *는 필수 항목입니다.', tr: 'Aşağıdaki alanları doldurup kaydedin. * ile işaretli alanlar zorunludur.',
  }),
  updateHelp: pick({ in: 'Ubah yang perlu lalu simpan. Bidang bertanda * wajib diisi.',
    zh: '修改需要更新的字段后保存。标有 * 的为必填项。', 'zh-TW': '修改需要更新的字段後保存。標有 * 的為必填項。',
    pt: 'Altere o que precisar e salve. Os campos marcados com * são obrigatórios.', ru: 'Измените нужное и сохраните. Поля со звёздочкой обязательны.', en: 'Change what you need and save. Fields marked * are required.', pl: 'Zmień, co trzeba, i zapisz. Pola oznaczone * są wymagane.', fr: 'Modifiez ce qu’il faut puis enregistrez. Les champs marqués * sont obligatoires.', de: 'Ändern Sie, was nötig ist, und speichern Sie. Mit * markierte Felder sind Pflichtfelder.', it: 'Modifica ciò che serve e salva. I campi con * sono obbligatori.', es: 'Cambia lo que necesites y guarda. Los campos marcados con * son obligatorios.', ja: '必要な項目を変更して保存してください。* は必須項目です。', ar: 'عدّل ما تحتاجه واحفظ. الحقول المعلّمة بـ * مطلوبة.',
    ko: '필요한 항목을 수정한 뒤 저장하세요. *는 필수 항목입니다.', tr: 'Gerekli alanları değiştirip kaydedin. * ile işaretli alanlar zorunludur.',
  }),
  required: (labels: string) => pick({ in: `Silakan pilih ${labels} terlebih dahulu.`,
    zh: `请先选择${labels}。`, 'zh-TW': `請先選擇${labels}。`,
    pt: `Escolha ${labels} primeiro.`, ru: `Сначала выберите: ${labels}.`, en: `Please choose ${labels} first.`, pl: `Najpierw wybierz: ${labels}.`, es: `Elige primero ${labels}.`, de: `Bitte zuerst ${labels} wählen.`, it: `Scegli prima ${labels}.`, fr: `Choisissez d’abord ${labels}.`, ja: `先に ${labels} を選んでください。`, ar: `اختر ${labels} أولاً.`, ko: `먼저 ${labels}을(를) 선택하세요.`, tr: `Önce ${labels} seçin.`,
  }),
  // The server's own words when it has any, prefixed so the sentence says what failed.
  // A bare domain message — `state transition not permitted` — read alone in a red box
  // does not say that nothing was saved.
  failed: pick({ in: 'Gagal menyimpan', zh: '保存失败', 'zh-TW': '保存失敗', pt: 'Não foi possível salvar', ru: 'Не удалось сохранить', en: 'Could not save', pl: 'Nie udało się zapisać', fr: 'Enregistrement impossible', de: 'Konnte nicht gespeichert werden', it: 'Salvataggio non riuscito', es: 'No se pudo guardar', ja: '保存できませんでした', ar: 'تعذّر الحفظ', ko: '저장하지 못했습니다', tr: 'Kaydedilemedi' }),
};

// Section headings, in the product's language. The ids come from `form-sections.ts`,
// which has no business knowing what language the app speaks.
const SECTION_COPY: Readonly<Record<FormSectionId, string>> = {
  details: pick({ in: 'Rincian', zh: '基本信息', 'zh-TW': '基本信息', pt: 'Detalhes', ru: 'Подробности', en: 'Details', pl: 'Szczegóły', fr: 'Détails', de: 'Details', it: 'Dettagli', es: 'Detalles', ja: '詳細', ar: 'التفاصيل', ko: '기본 정보', tr: 'Bilgiler' }),
  links: pick({ in: 'Terkait', zh: '关联', 'zh-TW': '關聯', pt: 'Relacionados', ru: 'Связанные', en: 'Related', pl: 'Powiązane', fr: 'Éléments liés', de: 'Verknüpft', it: 'Correlati', es: 'Relacionado', ja: '関連', ar: 'ذات صلة', ko: '연결 항목', tr: 'İlişkili' }),
  media: pick({ in: 'Berkas dan gambar', zh: '附件与图片', 'zh-TW': '附件與圖片', pt: 'Arquivos e imagens', ru: 'Файлы и изображения', en: 'Files and images', pl: 'Pliki i zdjęcia', fr: 'Fichiers et images', de: 'Dateien und Bilder', it: 'File e immagini', es: 'Archivos e imágenes', ja: 'ファイルと画像', ar: 'الملفات والصور', ko: '파일 및 이미지', tr: 'Dosyalar ve görseller' }),
  notes: pick({ in: 'Catatan', zh: '备注', 'zh-TW': '備註', pt: 'Observações', ru: 'Заметки', en: 'Notes', pl: 'Notatki', fr: 'Notes', de: 'Notizen', it: 'Note', es: 'Notas', ja: 'メモ', ar: 'ملاحظات', ko: '메모', tr: 'Notlar' }),
};

/**
 * Two columns above `lg`, for a form long enough to need them.
 *
 * `space-y-0` is the half that is easy to leave out: `EntityForm`'s own `space-y-4` is a
 * margin on every sibling, and grid children with a stray top margin make a two-column
 * layout whose rows do not line up. Mobile keeps the stack — a 390px viewport has room
 * for exactly one column of labelled controls, and a `grid-cols-2` there is two columns
 * of clipped labels.
 *
 * Headings and paragraph fields span both columns. A section heading in the right-hand
 * column titles nothing, and a four-row textarea beside a one-line input drags the whole
 * row to its height.
 */
export const TWO_COLUMN_CLASS = [
  'lg:grid lg:grid-cols-2 lg:gap-x-5 lg:gap-y-4 lg:space-y-0',
  'lg:[&>div:has(>h3)]:col-span-full',
  'lg:[&>div:has(textarea)]:col-span-full',
].join(' ');

function entityLabelOf(entity: string): string {
  return CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
}

function messageOf(cause: unknown): string {
  const labels = Object.fromEntries(CONTRACT.entities.flatMap(entity => entity.fields.map(field => [field.name, field.label])));
  return domainErrorCopy(cause, String(CONTRACT.locale ?? 'en-US'), labels);
}

/**
 * The heading rows, rendered through `EntityForm`'s own `renderField` hook.
 *
 * Returns `null` for a real field, which is what tells `EntityForm` to render its own
 * control — the hook's contract is "a node, or nothing and I will do it".
 */
export function renderSectionHeading(field: FormField): ReactNode {
  const section = headingSection(field.name);
  if (!section) return null;
  return (
    <h3 className={cn(MICRO_LABEL, 'border-b pb-1.5 uppercase')}>
      {SECTION_COPY[section]}
    </h3>
  );
}

/**
 * Validate, submit, and say what happened — the whole of what a form owes its reader
 * between the last field and the outcome. Returns the message to show, or `null` when
 * the record went through.
 *
 * Two things are wrong without it, and both were wrong on every form in this renderer.
 * A required `select` is not a required `input`: the browser enforces `required` on the
 * text controls and cannot on a listbox whose empty state is a placeholder, so a form
 * with an unanswered mandatory 状态 submitted a record the server then refused. And that
 * refusal arrived as a rejected promise from `mutateAsync` with nothing catching it —
 * an unhandled rejection in the console, and a dialog sitting open, unchanged, looking
 * exactly like a dialog that had not been submitted yet.
 *
 * Exported because `FormView` is a page rather than an overlay and owes the same two.
 */
export async function submitRecordForm(
  event: FormEvent<HTMLFormElement>,
  fields: readonly DeclaredFormField[],
  values: Readonly<Record<string, unknown>>,
  onSubmit: () => void | Promise<void>,
  relationOptions?: Readonly<Record<string, readonly { id: string; label: string }[]>>,
  relationStates?: RelationStates,
  /**
   * One question asked between "the form is complete" and "write it" — resolve `false` to
   * stop, with the form left exactly as the person typed it and no error, because nothing
   * went wrong: they were asked and said no.
   *
   * A parameter rather than something each caller does before calling: the required-field
   * check below already runs here, and a second gate that every surface has to remember to
   * run in front of this one is a gate three of them will not have.
   */
  beforeSubmit?: () => boolean | Promise<boolean>,
): Promise<string | null> {
  event.preventDefault();
  // Read before the first `await`: React clears `currentTarget` once the handler
  // returns, and this one does not return until the mutation settles.
  const form = event.currentTarget;
  const missing = missingRequiredChoices(fields, values, relationOptions, boundRelationNames(relationStates));
  if (missing.length > 0) {
    // Say it *and* go there. A message at the bottom of a scrolled two-column form
    // names a field the reader then has to find.
    form.querySelector<HTMLElement>(`[data-qa-field="${CSS.escape(missing[0])}"]`)?.focus();
    return COPY.required(labelsFor(fields, missing).join(pick({ in: ', ', zh: '、', 'zh-TW': '、', pt: ', ', ru: ', ', en: ', ', pl: ', ', fr: ', ', de: ', ', it: ', ', es: ', ', ja: '、', ar: '، ', ko: ', ', tr: ', ' })));
  }
  if (beforeSubmit && !await beforeSubmit()) return null;
  try {
    await onSubmit();
    return null;
  } catch (cause) {
    // Caught, shown, and the form stays as it is holding what the person typed — the
    // caller closes or clears it only on the success path.
    return messageOf(cause);
  }
}

/**
 * 保存之前问一句「这个值已经在了」,当新建的记录和一条已有记录带着同一个标识。
 *
 * 交给 `submitRecordForm` 的 `beforeSubmit`。返回 false 就是这个人说了「不」——表单原样留着,
 * 不报错,因为没有任何事情出错。
 *
 * 一个 hook 而不是每个新建表面自己写一遍:渲染器里有两种新建表面(对话框和整页表单),而这个
 * 文件的另一段注释记着同一件事上一次散开的代价 —— `updatableFields` 曾经在各页各写一次,于是
 * 六个分类页画出了服务端会拒的表单。
 *
 * 问服务端,不问手上这一页记录:列表是分页和筛选过的,而「这一页里没有」和「库里没有」是两句
 * 不同的话,后者才是这里要说的那句。模糊匹配交给服务端,精确比对留在这里 —— `list` 的 `query`
 * 是包含匹配(「11테 9090」会把「11테 90901」也捞回来),而这一问要的是同一个值。
 */
export function useDuplicateIdentityGate(
  entity: string,
  values: Readonly<Record<string, unknown>>,
  mode: 'create' | 'update',
): () => Promise<boolean> {
  const utils = trpc.useUtils();
  // A role that may not read the entity cannot be asked about its duplicates: the server
  // answers 403, the gate swallows it and lets the write through, and the console keeps
  // the error. That is every public registration on a consumer product -- the visitor
  // creates the row and may read none of them -- so the question is not asked at all.
  const permissions = usePermissions(entity);
  const identityField = CONTRACT.entities.find(item => item.name === entity)?.lookup?.identityField ?? primaryFieldNameOf(entity);
  const repeats = CONTRACT.entities.find(candidate => candidate.name === entity)?.primaryFieldRepeats === true
    && !CONTRACT.entities.find(candidate => candidate.name === entity)?.lookup?.identityField;
  const identityLabel = CONTRACT.entities
    .find(candidate => candidate.name === entity)?.fields
    ?.find(field => field.name === identityField)?.label
    ?? identityField;
  return async () => {
    if (mode !== 'create' || !identityField) return true;
    if (!permissions.canRead) return true;
    // `repeats` 不再是直接放行:一份允许重复车牌的安保台账把规则写成「新增重复车牌时显示
    // 已有记录数并要求管理员确认」——领域允许重复,和登记的人要不要被告知已有几条,是两件事。
    // 原先这里 `return true`,重复登记一声不响地落库,验收把它读成「静默覆盖/静默重复」。
    // 现在同样数一遍,换一句说「允许重复」的话来问。
    const typed = String(values[identityField] ?? '').trim();
    if (!typed) return true;
    let matches: readonly unknown[] = [];
    try {
      matches = await utils.manusDomain.list.fetch({
        entity, query: typed, fields: [identityField],
      }) ?? [];
    } catch {
      // 查不动就不问。一次读失败不该挡住一次写 —— 服务端仍然是那个决定写不写的人。
      return true;
    }
    // 大小写不敏感:这是一句提醒不是一道拒绝,宁可多问一次。
    const same = matches.filter(row => String(
      (row as Record<string, unknown> | null)?.[identityField] ?? '',
    ).trim().toLocaleLowerCase() === typed.toLocaleLowerCase()).length;
    // 和删除、和不可逆推进用的是同一个形状 —— 一份交付的评审自己把这两件事并排放过:
    // 删除有确认框,重复标识没有。那个形状现在是产品自己的对话框(见 `confirm.tsx`)。
    return !same || await requestConfirm(repeats
      ? COPY.duplicateIdentityAllowed(identityLabel, typed, same)
      : COPY.duplicateIdentity(identityLabel, typed, same));
  };
}

/**
 * The bar that ends a form: what went wrong, what happened, and the controls.
 *
 * Exported because `FormView` is a page rather than an overlay and still owes a reader
 * the same three things. The submit button's markers are the ones `EntityForm` would
 * have attached to its own `submitLabel` button, reproduced exactly — browser QA finds a
 * form's command as `button[type="submit"]` inside `[data-view="EntityForm"]`, and reads
 * `data-business-capability` to know which mutation it performs.
 */
export function FormActionBar({
  mode, pending, onCancel, error, status, className,
}: {
  readonly mode: 'create' | 'update';
  readonly pending?: boolean;
  readonly onCancel?: () => void;
  readonly error?: string | null;
  readonly status?: string | null;
  readonly className?: string;
}) {
  return (
    // `className` lands here, on the element whose *parent* is the form. A sticky child
    // travels within its own containing block, so a bar wrapped in a box no taller than
    // itself has nowhere to stick and simply sits where it was written.
    <div className={cn('space-y-3 sm:col-span-full', className)}>
      {/* `role="alert"` and `role="status"` rather than colour alone: one interrupts, one
          waits its turn, and a red paragraph does neither for a reader who cannot see it.
          Both sit above the controls, where the eye already is when Save was pressed. */}
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {status && (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground"
        >
          {status}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            data-action-intent="cancel"
            className={SECONDARY_ACTION}
          >
            {COPY.cancel}
          </button>
        )}
        <button
          type="submit"
          data-action-intent="save"
          data-business-capability={mode}
          data-business-action={mode}
          disabled={pending}
          className={PRIMARY_ACTION}
        >
          {COPY.save}
        </button>
      </div>
    </div>
  );
}

export type RecordFormDialogProps = {
  readonly entity: string;
  readonly mode: 'create' | 'update';
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The entity's declared fields. Server-owned ones are dropped here, not by the caller. */
  readonly fields: readonly DeclaredFormField[];
  readonly values: Readonly<Record<string, unknown>>;
  readonly onChange: (name: string, value: unknown) => void;
  readonly relationOptions?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
  /**
   * Why a relation has no options, when it has none — `useRelationStates` in
   * `@/business`. Passed straight through to `EntityForm`, which renders a bound
   * relation as the actor's own record rather than as a control, and an unavailable one
   * as the reason it is unavailable.
   */
  readonly relationStates?: RelationStates;
  /**
   * The mutation. Takes no event and may reject: the dialog has already called
   * `preventDefault`, and a rejection is the error this dialog exists to show.
   */
  readonly onSubmit: () => void | Promise<void>;
  readonly pending?: boolean;
  /** A `<DialogTrigger asChild>` element, when the caller opens this from a control. */
  readonly trigger?: ReactNode;
  /** Which record is being edited, for the title. The record's own primary value. */
  readonly subject?: string;
  /** A second sentence under the title — what this form does that a reader cannot see. */
  readonly help?: string;
  /**
   * The View's own lifecycle field, when it names one. Only a create form reads it, and only
   * to know which state a new record opens in — an entity with two machines would otherwise
   * be born in the first one's initial state on every surface. Absent is the common case and
   * `lifecycleOf` falls back to the entity's own machine.
   */
  readonly stateField?: string | null;
};

// 同一句提示，页面级表单也要用。
//
// 对话框把它印在标题下面，整页表单以前什么都没有：一张 11 字段的表单上只有标题和字段标签
// 两级字号，`judge --url` 的层级判据在 390/320 两个视口各报一条 `hierarchy/minor`
// 「only 2 rendered type size(s) on a page with content」。缺的不是装饰，是一句话说清
// 这一页要人做什么、哪些字段是必填。
//
// 导出这一个访问器而不是整个 `COPY`：另一边只需要这一句，而把整张表暴露出去，下一次
// 就会有人从里面取走一个和它无关的键。十三种语言只写一遍，不复制。
export function formHelpCopy(mode: 'create' | 'update'): string {
  return mode === 'create' ? COPY.createHelp : COPY.updateHelp;
}

export function RecordFormDialog({
  entity, mode, open, onOpenChange, fields, values, onChange, relationOptions, relationStates,
  onSubmit, pending, trigger, subject, help, stateField,
}: RecordFormDialogProps) {
  const focusReturn = useDialogReturnFocus();
  const [error, setError] = useState<string | null>(null);
  const aggregate = CONTRACT.entities.find(item => item.name === entity)?.createAggregate;
  const aggregateKey = mode === 'update' && open && aggregate && typeof values.id === 'string' ? values.id : null;
  const related = useRelatedRecords(entity, aggregateKey ? values as DomainRecord : null);
  const [loadedAggregate, setLoadedAggregate] = useState<string | null>(null);
  useEffect(() => {
    if (!aggregateKey) { setLoadedAggregate(null); return; }
    if (!aggregate || loadedAggregate === aggregateKey) return;
    const sections = aggregate.children.map(spec => related.find(section => section.entity === spec.entity && section.field === spec.via));
    if (sections.some(section => !section || section.loading)) return;
    onChange('_children', Object.fromEntries(sections.map(section => [section!.entity, section!.records.map(row => ({ ...row }))])));
    onChange('_childVersions', Object.fromEntries(sections.map(section => [section!.entity,
      Object.fromEntries(section!.records.map(row => [row.id, row.version])),
    ])));
    setLoadedAggregate(aggregateKey);
  }, [aggregateKey, aggregate, loadedAggregate, related, onChange]);
  // The identity, passed so `formFieldsFor` can require it — see the comment on
  // `required` there. This dialog is the create surface on every list page in the
  // renderer, which is the one an empty record was saved through.
  // The fields this role may actually write, asked of the server rather than assumed.
  //
  // Every surface in this renderer opens its update form through this component, so the
  // narrowing belongs here and not in each of them — `entity-list-view`, `dashboard-view`
  // and `entity-detail-view` would otherwise be three places to get it right and three to
  // forget. A delivered console forgot it in the only way available at the time: the
  // contract could not say "保安只能加临时备注", the rule went into `business-rules.ts`, and
  // six category pages drew a full 修改 form the server then refused — 界面承诺可以修改，
  // 提交后却失败，用户会认为系统不稳定.
  //
  // Update only. A create form is not narrowed by this: `updateFields` says what a role may
  // *change* on a record that exists, and a role that may create one submits the whole
  // record — what a create form does not collect is decided by `createFormFieldsFor`
  // below, off the contract's own `filledBy`.
  // 这个值是不是已经在库里了。
  //
  // 问服务端,不问手上这一页记录:列表是分页和筛选过的,而「这一页里没有」和「库里没有」是
  // 两句不同的话,后者才是这里要说的那句。一次 `list` 查询,只在新建、只在标识字段有值时发生。
  //
  // 模糊匹配交给服务端,精确比对留在这里:`list` 的 `query` 是包含匹配(「11테 9090」会把
  // 「11테 90901」也捞回来),而这一问要的是同一个值,不是相似的值。大小写不敏感 —— 这是一句
  // 提醒不是一道拒绝,宁可多问一次。
  //
  const confirmedDespiteDuplicate = useDuplicateIdentityGate(entity, values, mode);

  const { updatableFields, writableOptions, secretFields = [] } = usePermissions(entity);
  // 一张表单的字段来自**声明**，按写授权收窄；不来自读投影。
  //
  // 传进来的 `fields` 是 `readableEntityFields(entity, permissions.readableFields)` —— 读那一半。
  // 用它当表单的字段全集，等于让一次**读**收窄悄悄关掉**写**：一个角色把口令列从
  // `readFields` 里拿掉（正是该做的事，口令不该出现在任何一次读取里），那一列就从新建表单上
  // 消失，而服务端仍然要求它。实测（`light-web-b-only-01`）：管理员打开「新建用户账户」，
  // 表单只有用户名/角色/状态/创建日期，提交回 400 `AppUser.initialPassword is required` ——
  // 按钮在、表单在、每一道静态门都绿，而这个产品**建不出任何一个账号**，
  // 「管理员创建普通用户并分配密码」是它请求里的第一条流程。
  //
  // 服务端仍是权威：`createFieldsFor` / `writableFieldsFor` 按同一份声明拒绝同一批字段，
  // 这里只是不再用读投影替它回答一个它没被问到的问题。
  const declared = entityFields(entity) as unknown as typeof fields;
  const universe = declared.length > 0 ? declared : fields;
  const writable = mode === 'update' && updatableFields !== true
    ? universe.filter(field => updatableFields.includes(field.name))
    : universe;
  // A create form is not an update form with a different title.
  //
  // The comment above used to end 「`filledBy` is the key that removes a field from a create
  // form, and it already does」 — and it did not. `createFormFieldsFor` is the only reader of
  // that key in the whole renderer and this component never called it, while this component
  // is the create surface on every list, board, calendar, gallery, dashboard and detail page
  // there is: `CreateFormView` and the detail page's child-record form were its two callers,
  // and they are two pages out of a product.
  //
  // What that cost, measured on delivered products. A fitness console declared
  // `filledBy: "super"` on four fields and a client's own upload form asked them for
  // 教练评语 and 动作技术评分 — the exact acceptance finding the key was introduced to
  // answer. An incident console opened 新建事件报告 with all 18 fields, six of them
  // `filledBy`, the `generatedOnCreate` 参考编号 as a text box the server stamps over, and
  // 事件状态 as a free choice of all eight states including 已关闭 — a report that arrives
  // already closed, whose next transition then matches nothing.
  //
  // Three drops, one call, and every one of them reads a declaration rather than guessing:
  // the field somebody else fills in, the closed field offering one option, and the
  // lifecycle state a record is born in.
  const lifecycle = lifecycleOf(entity, stateField);
  // 其余每一台机器的出生态 —— 见 `bornStatesOf`。
  const born = useMemo(() => bornStatesOf(CONTRACT.stateMachines, entity), [entity]);
  // Where the record stood when the dialog opened, not where the draft stands now. Read
  // live, the reachable set would narrow around each pick and strip the state the record is
  // actually in — a person who chose one option could no longer choose back.
  const openedState = useMemo(
    () => (lifecycle ? values[lifecycle.field] : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the record's state at open;
    // depending on `values` is exactly the live read this exists to avoid.
    [open, mode, lifecycle?.field],
  );
  // 修改表单只要求这条记录**已经**满足的必填项。服务端更新时不校验 `required`（那是新建的
  // 事，见 repository 的 `nullable`），而库里本来就有必填格为空的行：播种器刻意不写的
  // email / phone、附件导入的残缺行、`filledBy` 留给别人填的格。浏览器的 `required` 比服务端
  // 严，于是改任何一个无关字段都被拦在提交之前 —— 实测 `smoke` 报 `update-not-submitted`：
  // candidateEmail「请填写此字段」，而那一格是平台自己留空的。这不是 email 的特例：打开时
  // 就空的必填格一律不强制；打开时有值的格仍然不许清空。用打开那一刻的快照，和 `openedState`
  // 同一个理由 —— 读活的 `values`，人一清空控件它就不再是必填了。
  const openedValues = useMemo(
    () => ({ ...values }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the record as it was opened;
    // depending on `values` is exactly the live read this exists to avoid.
    [open, mode],
  );
  const blankAtOpen = (name: string): boolean => {
    const current = openedValues[name];
    return current === undefined || current === null || current === '';
  };
  const formFields = withWritableOptions(mode === 'create'
    ? createFormFieldsFor(writable, [...(lifecycle ? [lifecycle.field] : []), ...Object.keys(born)], primaryFieldNameOf(entity))
    // The lifecycle control stays on an update form — a record already in a state can be
    // moved through it — but only as far as the machine reaches from where the record
    // stands. See `reachableStateFieldsFor`; the server refuses the rest either way.
    : reachableStateFieldsFor(
      formFieldsFor(writable, primaryFieldNameOf(entity)),
      lifecycle?.field,
      lifecycle?.transitions ?? [],
      openedState,
    ).map(field => (secretFields.includes(field.name) || blankAtOpen(field.name)) ? { ...field, required: false } : field), writableOptions);
  // The values those controls used to carry. Dropping a `required` control and sending
  // nothing in its place is a 400, not a tidier form — the same pairing `CreateFormView`
  // states beside its own `seed`.
  //
  // Read off `fields` rather than off `formFields`: `formFields` is what is left *after* the
  // drop, and the settled choices are exactly what was taken out of it.
  const seed = useMemo(() => {
    if (mode !== 'create') return {} as Record<string, unknown>;
    const opening = lifecycle
      ? initialLifecycleState(lifecycle.states, lifecycle.transitions)
      : null;
    return {
      ...uncheckedBooleansIn(createFormFieldsFor(fields, [...(lifecycle ? [lifecycle.field] : []), ...Object.keys(born)], primaryFieldNameOf(entity))),
      ...settledChoicesIn(formFieldsFor(fields)),
      ...born,
      ...(lifecycle && opening !== null ? { [lifecycle.field]: opening } : {}),
    } as Record<string, unknown>;
    // Permissions may populate the writable fields after the component first mounts.
  }, [mode, entity, lifecycle?.field, fields, born]);
  // Pushed into the caller's draft rather than merged on the way out. The caller owns the
  // values and is the one that calls `create(values)`, so a merge that happened only inside
  // this component would show the right form and post the wrong record. Written once per
  // opening and only over a blank, so a value a person typed — or a scope default the page
  // prefilled — is never overwritten.
  useEffect(() => {
    if (mode !== 'create' || !open) return;
    for (const [name, value] of Object.entries(seed)) {
      const held = values[name];
      if (held === undefined || held === null || held === '') onChange(name, value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `values` is what this writes
    // into; depending on it would re-run the sync on every keystroke.
  }, [open, mode, seed]);
  const rendered = withSectionHeadings(formFields);
  const large = formFields.length >= LARGE_FORM;
  const title = mode === 'create'
    ? COPY.createTitle(entityLabelOf(entity))
    : COPY.updateTitle(entityLabelOf(entity), subject);
  const description = [mode === 'create' ? COPY.createHelp : COPY.updateHelp, help]
    .filter(Boolean).join(' ');

  function close(next: boolean) {
    // The message belongs to the attempt, not to the dialog. Reopening a form that still
    // shows the last failure describes a save nobody made.
    if (!next) setError(null);
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      {trigger}
      <DialogContent
        onCloseAutoFocus={focusReturn.onCloseAutoFocus}
        // A form is not a confirmation prompt. `sm:max-w-lg` is the primitive's default
        // and is right for four fields; at twelve it is a column of controls in a
        // scrollbox with the page still visible on both sides of it.
        //
        // `pb-0` is what makes the action bar below able to reach the bottom edge.
        // `DialogContent` is both the scroll container and a `p-6` box, and a
        // `position: sticky` child cannot be pushed past its containing block's *content*
        // box -- so with the primitive's own `pb-6` in place the bar pins 25px short of
        // the overlay's inner edge, and the form goes on scrolling through the strip
        // underneath it. Measured on a generated booking console at 1440x620: the bar's
        // bottom sat 25px above the dialog's, and `elementFromPoint` in the middle of that
        // strip returned the 备注 `<textarea>` at every scroll position. The bottom
        // padding moves onto the bar instead (`pb-6` there), so the spacing under the
        // buttons is unchanged and the strip is the bar's own background.
        className={cn('pb-0', large && 'sm:max-w-2xl')}
        // Open into the first field, not onto the close button. Radix focuses the first
        // tabbable node in the content, which is whatever the layout happens to put
        // first; a form's first tabbable node should be the thing you came to type in.
        // Falls through to that default when there is no field to focus.
        onOpenAutoFocus={event => {
          focusReturn.onOpenAutoFocus();
          const content = event.currentTarget as HTMLElement | null;
          const first = content?.querySelector<HTMLElement>('[data-qa-field]:not([disabled])');
          if (!first) return;
          event.preventDefault();
          first.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}{mode === 'update' && formFields.some(field => secretFields.includes(field.name)) ? ` ${COPY.retainSecrets}` : ''}</DialogDescription>
        </DialogHeader>
        {/* 粘一段短信/小票，先变成草稿，再由人复核保存。
            只在新建时画,而且只画给读得出东西的实体(`capturableFields` 的门槛)。
            放在表单**上面**而不是做成工具栏上的第三个按钮:它不是另一条录入通道,它就是这张
            表单的一个输入方式 —— 解析完填进下面的字段,权限、必填、状态机和工作流全部照旧,
            按下保存的仍然是人。这也是判语里 "explicit review/save" 的字面意思。 */}
        {mode === 'create' && (
          <PasteToFill
            fields={formFields}
            onFill={draft => {
              for (const [name, value] of Object.entries(draft)) onChange(name, value);
            }}
          />
        )}
        <AutoTranslation entity={entity} values={values} onChange={onChange}/>
        <ApplyRecordTemplate entity={entity} mode={mode} values={values} onChange={onChange}/>
        <EntityForm
          mode={mode}
          fields={rendered as readonly FormField[]}
          relationOptions={relationOptions}
          relationStates={relationStates}
          values={values}
          onChange={onChange}
          onSubmit={async event => setError(
            await submitRecordForm(
              event, formFields, values, onSubmit, relationOptions, relationStates,
              confirmedDespiteDuplicate,
            ),
          )}
          renderField={renderSectionHeading}
          className={large ? TWO_COLUMN_CLASS : undefined}
        >
          {/* Sticky rather than at the end of the scroll: `DialogContent` is
              `max-h-[90vh] overflow-y-auto`, so on a long form the only control that
              finishes the task scrolls away. `-mx-6 px-6` bleeds the rule to the
              overlay's own edges, which are `p-6`; `pb-6` is the overlay's own bottom
              padding, moved here because the overlay gave it up (`pb-0` above) so this
              bar can reach the bottom edge instead of pinning 25px short of it. */}
          {aggregate && (mode === 'create' || loadedAggregate === aggregateKey) && <AggregateFields specs={aggregate.children}
            value={(values._children ?? {}) as AggregateDraft} onChange={next => onChange('_children', next)} />}
          <FormActionBar
            mode={mode}
            pending={pending || Boolean(aggregateKey && loadedAggregate !== aggregateKey)}
            error={error}
            onCancel={() => close(false)}
            className="sticky bottom-0 -mx-6 bg-background px-6 pb-6"
            /* eslint-disable-next-line -- see the class above */
          />
        </EntityForm>
      </DialogContent>
    </Dialog>
  );
}
