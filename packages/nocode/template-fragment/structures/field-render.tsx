import { fieldAlert, type FieldHighlightRule } from './field-alert';
// Field-level presentation decisions the shared surfaces all have to make the same way:
// which columns are numbers, which fields are worth putting on a card, what a table
// projects when the View declared no projection, and what a file field looks like when
// it is not a string.
//
// It is one file because these four questions were being answered inconsistently in
// four components, and the inconsistency is visible: a `currency` column right-aligned
// in the list and left-aligned in the gallery is not a style difference, it is the
// reader losing the ability to compare two numbers by their decimal point.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, Facebook, Github, Instagram, Linkedin, MessageCircle, Twitter, Youtube, type LucideIcon } from 'lucide-react';
import { entityContract, entityFields, fieldContract, useActor, useRelationLabelSources } from '@/business';
import { formatFieldValue, plainNumberField } from '@/components/structures';
import { CONTRACT } from './contract-i18n';
import { cn } from '@/lib/utils';
import { FOCUS_RING, UTILITY_FAMILY } from './design-system';
import { pick } from './copy';
import { optionCopy } from './option-copy';
import { displayFieldIn } from './record-naming';
import { impossibleValue } from './numeric-anomaly';
import { imageFieldOf, RecordThumb } from './record-image';
import { cappedText, documentPreviewOf, type DocumentPreview, type TextPreview } from './document-preview';

// The one word this file has to say on its own -- the name for a stored file that
// carries none. Same zh-else-English split every other fragment uses; a hardcoded 文件
// is the locale leak `scaffold-hardcoded-locale-leaks` was written about.
// The reading a `video` value gets on a surface too dense for a player. See the branch
// in `FieldValue` for why it is a name and not the address.
const WATCH_VIDEO = pick({
  in: 'Putar video', zh: '在线播放', 'zh-TW': '線上播放', pt: 'Assistir ao vídeo',
  ru: 'Смотреть видео', en: 'Watch video', pl: 'Obejrzyj wideo', fr: 'Regarder la vidéo', de: 'Video ansehen', it: 'Guarda il video',
  es: 'Ver el vídeo', ja: '動画を再生', ar: 'مشاهدة الفيديو', ko: '동영상 재생',
  tr: 'Videoyu izle',
});
const UNNAMED_FILE = pick({ in: 'berkas', zh: '文件', 'zh-TW': '文件', pt: 'arquivo', ru: 'файл', en: 'file', pl: 'plik', fr: 'fichier', de: 'Datei', it: 'file', es: 'archivo', ja: 'ファイル', ar: 'ملف', ko: '파일', tr: 'dosya' });
// The four readings `RecordDocument` below needs for a text file it shows in place: the
// disclosure that opens it, the wait while a linked one is fetched, the notice that the
// preview is cut at `TEXT_PREVIEW_LIMIT`, and the refusal when the fetch is. Same table
// shape as `WATCH_VIDEO`, for the same reason.
const DOCUMENT_CONTENTS = pick({
  in: 'Lihat isi', zh: '查看内容', 'zh-TW': '查看內容', pt: 'Ver conteúdo',
  ru: 'Показать содержимое', en: 'Show contents', pl: 'Pokaż zawartość', fr: 'Afficher le contenu', de: 'Inhalt anzeigen', it: 'Mostra il contenuto',
  es: 'Ver el contenido', ja: '内容を表示', ar: 'عرض المحتوى', ko: '내용 보기',
  tr: 'İçeriği göster',
});
const DOCUMENT_LOADING = pick({
  in: 'Membaca berkas…', zh: '正在读取文件…', 'zh-TW': '正在讀取檔案…', pt: 'Lendo o arquivo…',
  ru: 'Читаем файл…', en: 'Reading the file…', pl: 'Odczytywanie pliku…', fr: 'Lecture du fichier…', de: 'Datei wird gelesen …', it: 'Lettura del file…',
  es: 'Leyendo el archivo…', ja: 'ファイルを読み込んでいます…', ar: 'جارٍ قراءة الملف…', ko: '파일을 읽는 중…',
  tr: 'Dosya okunuyor…',
});
const DOCUMENT_TRUNCATED = pick({
  in: 'Pratinjau dipotong — unduh berkas untuk selengkapnya', zh: '预览已截断，完整内容请下载文件', 'zh-TW': '預覽已截斷，完整內容請下載檔案', pt: 'Prévia cortada — baixe o arquivo para ver o restante',
  ru: 'Предпросмотр обрезан — скачайте файл, чтобы прочитать целиком', en: 'Preview cut short — download the file for the rest', pl: 'Podgląd skrócony — pobierz plik, aby zobaczyć resztę', fr: 'Aperçu tronqué — téléchargez le fichier pour la suite', de: 'Vorschau gekürzt – die Datei herunterladen für den Rest', it: 'Anteprima troncata — scarica il file per il resto',
  es: 'Vista previa recortada — descarga el archivo para ver el resto', ja: 'プレビューは途中までです。続きはファイルをダウンロードしてください', ar: 'المعاينة مقتطعة — نزّل الملف لقراءة الباقي', ko: '미리보기가 잘렸습니다. 나머지는 파일을 내려받아 확인하세요',
  tr: 'Önizleme kısaltıldı — devamı için dosyayı indirin',
});
const DOCUMENT_PREVIEW_UNAVAILABLE = pick({
  in: 'Tidak bisa dipratinjau di sini — unduh untuk membaca', zh: '无法在线预览，请下载查看', 'zh-TW': '無法線上預覽，請下載查看', pt: 'Não é possível visualizar aqui — baixe para ler',
  ru: 'Предпросмотр недоступен — скачайте, чтобы прочитать', en: 'Cannot be previewed here — download it to read', pl: 'Nie można wyświetlić podglądu — pobierz, aby przeczytać', fr: 'Aperçu impossible ici — téléchargez pour lire', de: 'Keine Vorschau möglich – zum Lesen herunterladen', it: 'Anteprima non disponibile — scarica per leggere',
  es: 'No se puede previsualizar aquí — descárgalo para leerlo', ja: 'ここではプレビューできません。ダウンロードしてご覧ください', ar: 'تعذّرت المعاينة هنا — نزّل الملف لقراءته', ko: '여기서는 미리 볼 수 없습니다. 내려받아 확인하세요',
  tr: 'Burada önizlenemiyor — okumak için indirin',
});

// What a reader is told about a number its own column cannot hold. See `numeric-anomaly.ts`
// for which values those are and why the list is as narrow as it is.
//
// Said three ways, because colour on its own is none of them: the destructive token for the
// reader who scans, a `title` for the one who stops on it, and an `sr-only` word for the one
// who cannot see either. A noun rather than a verb — the inert-control gate reads a leaf
// `<span>` whose text looks like a command, and 「核对」 would be exactly that shape.
export const IMPOSSIBLE_VALUE = pick({ in: 'Anomali: kolom hitungan yang bernilai negatif di data sumber',
  zh: '数据异常：这是一列计数，源数据里是负数', 'zh-TW': '數據異常：這是一列計數，源數據裡是負數',
  pt: 'Anomalia: coluna de contagem com valor negativo na origem',
  ru: 'Аномалия: колонка количества с отрицательным значением в исходных данных', en: 'Anomaly: a count column, negative in the source data', pl: 'Anomalia: kolumna liczbowa z wartością ujemną w danych źródłowych', fr: 'Anomalie : une colonne de comptage négative dans les données source', de: 'Auffälligkeit: eine Zählspalte, in den Quelldaten negativ', it: 'Anomalia: una colonna di conteggio negativa nei dati di origine', es: 'Anomalía: una columna de recuento negativa en los datos de origen', ja: '異常値：件数列が元データで負の値です', ar: 'شذوذ: عمود عددي بقيمة سالبة في البيانات المصدرية',
  ko: '이상값: 수량 열인데 원본이 음수입니다',
  tr: 'Anormal: sayım sütunu, kaynakta negatif',
});
export const IMPOSSIBLE_VALUE_SHORT = pick({ in: 'Anomali',
  zh: '数据异常', 'zh-TW': '數據異常', pt: 'Anomalia', ru: 'Аномалия', en: 'Anomaly', pl: 'Anomalia', fr: 'Anomalie', de: 'Auffälligkeit', it: 'Anomalia', es: 'Anomalía', ja: '異常値', ar: 'شذوذ', ko: '이상값', tr: 'Anormal',
});

export type DeclaredField = {
  readonly name: string;
  readonly label: string;
  readonly type?: string;
  readonly imageFit?: 'contain' | 'cover';
  readonly currency?: string;
  readonly tone?: 'danger';
  readonly highlightWhen?: FieldHighlightRule;
  readonly options?: readonly string[];
  // Already present on every `FieldContract` these surfaces pass in; declaring it is what
  // lets `FieldValue` recognise a relation without a single call site changing.
  readonly relationEntity?: string;
  // A column the product does not collect from this form — its value comes from the import
  // mapping, a workflow step or `business-rules.ts`. Declared here because a *reading*
  // surface has to know it too: an inline editor over a 合计 offers a control for a column
  // this product does not take input for, which is the same defect the create form had.
  //
  // The reason written here first was "the server recomputes it on every save". It does
  // not: there is no field-level formula anywhere in this stack, and `derivedFrom` on the
  // server's types is a key of `policies`, not of fields. The rule below is unchanged —
  // a column nothing collects must not have an input — only the reason was wrong.
  readonly derived?: boolean;
  // Same reasoning, for a closed option's declared copy.
  //
  // `optionLabel()` in `@/business` reads this, and exactly one surface called it:
  // `StatusChip`, and only for the entity's *lifecycle* field. Every other closed option
  // -- a wearable brand, a muscle group, a metric source, a billing period, a weekday --
  // reached `formatFieldValue`, which is handed the type and not the field and so cannot
  // know the copy, and printed the storage slug.
  //
  // Measured on a delivered Portuguese fitness console: `Aluno`'s 「Tipo de wearable」
  // column read `none` / `fitbit` / `apple_watch` beside a 「Situação」 column reading
  // `Ativo` / `Pausado`, on a page otherwise entirely in Portuguese, and so did
  // 「Grupo muscular」, 「Dia da semana」, 「Fonte dos dados」 and 「Período de cobrança」.
  // The contract had the words the whole time.
  readonly optionLabels?: Readonly<Record<string, string>>;
};

// Kept in step with `record-fields.tsx`'s own MONEY_TYPES/NUMERIC_TYPES — that list
// decides how the value is *formatted*, this one decides how the column is *aligned*,
// and the two disagreeing is how a right-aligned column ends up holding a date.
// `scripts/render-capabilities.mjs` carries the same two sets for the corpus audit, and
// `tests/nocode.test.mjs` asserts all three agree.
const MONEY_TYPES = new Set(['currency', 'money', 'price', 'amount']);
const QUANTITY_TYPES = new Set([
  'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
]);
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);
const PERSON_TYPES = new Set(['user', 'person', 'owner', 'assignee']);
const FILE_TYPES = new Set(['file', 'attachment', 'document']);
const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);
const LINK_TYPES = new Set(['url', 'link', 'website']);
// `video` is a type because a video is not a link. A memorial portal's
// 「纪念视频（YouTube 链接）」 was typed `url` — correctly, since `url` was the only type
// available — and rendered as an anchor on the page whose purpose is playing it. See
// `video-embed.ts` for which values become a player and why the host list is closed.
const VIDEO_TYPES = new Set(['video', 'movie']);
// 一列可以同时成立好几个值。
//
// `multiSelect` 从一开始就是编译得过的:`domain-plan.mjs` 把它映到 `enum`,
// `demo-fixtures.ts` 按数组播种,`CLOSED_OPTION_FIELD` 认它,状态迁移弹窗也会渲染成
// `<select multiple>`。缺的一直是**这两端** —— 主表单没有控件,读侧没有分支。
//
// 没有这个分支时,一个数组走到最后那个 `<span>`,被 `String()` 拼成
// `有线网络,无线网络` —— 中间没有空格、没有分隔、也读不出「这是几个值」。存的是 JSON 时
// 更糟,读者看到的是 `["有线网络","无线网络"]`。一份请求写着「故障类型（多选）」的工单系统,
// 它的类型列就长这样。
const MULTI_VALUE_TYPES = new Set(['multiselect', 'multiselection', 'tags', 'checkboxes']);

const lower = (value: unknown) => String(value ?? '').toLowerCase();

export const isMoneyField = (type?: string) => MONEY_TYPES.has(lower(type));
export const isNumericField = (type?: string) => MONEY_TYPES.has(lower(type)) || QUANTITY_TYPES.has(lower(type));
export const isDateField = (type?: string) => DATE_TYPES.has(lower(type));
export const isPercentField = (type?: string) => lower(type) === 'percent';
export const isPersonField = (type?: string) => PERSON_TYPES.has(lower(type));
export const isFileField = (type?: string) => FILE_TYPES.has(lower(type));
export const isImageField = (type?: string) => IMAGE_TYPES.has(lower(type));
export const isLinkField = (type?: string) => LINK_TYPES.has(lower(type));
export const isVideoField = (type?: string) => VIDEO_TYPES.has(lower(type));
export const isMultiValueField = (type?: string) => MULTI_VALUE_TYPES.has(lower(type));

// 联系方式渲染成可点的动作 —— 判据与它的标定都在 `contact-locator.ts`，
// 与 `safeHref` 同样的理由：一个不 import React 的纯谓词，测试可以直接对它求值。
export { contactLocator } from './contact-locator';
import { contactLocator } from './contact-locator';
import { geometrySummary } from './geometry-summary';
// A locator counts as an attachment only where an attachment surface was already asked
// for. Six of the corpus's nine file libraries type their document as `url` — the
// archetype is what makes it a document rather than a link, so this predicate is used by
// `AttachmentsView` and by nothing else.
export const isAttachmentField = (type?: string) => isFileField(type) || isLinkField(type);

// A field whose own name says it stores a secret, and what a reader is shown instead of
// one.
//
// The pattern is narrow and it is measured: across the 11,198 fields the 416 shipped packs
// declare it matches **none**, because a secret is not something a business domain usually
// keeps; on the one delivered product that kept some -- a hotel console whose 厂商与POS连接
// table printed 访问秘钥Secret in full, filed by its acceptance review as 「P1：凭据没有
// 脱敏」 -- it matches the secret and leaves 访问标识AppID and 商户ID alone. Those two are
// identifiers: masking them would hide the only thing that tells two connections apart,
// which is a different defect from the one being fixed.
//
// `entity-form.tsx` in the template carries the same pattern for the write side (a
// `password` input), deliberately not imported across the package boundary -- this
// fragment ships against whatever template version an app was scaffolded with, and a
// symbol that exists only in the newer one is a build error rather than a masked field.
//
// The last four characters survive. A column of identical bullets tells an operator
// nothing about *which* key is on the row, and the run they then reach for is the one
// where somebody unmasks the field to get their work done.
export const SECRET_FIELD = /密钥|秘钥|私钥|口令|密码|\bsecret\b|password|passwd|api[-_ ]?key|apikey|appsecret/iu;

export const isSecretField = (field: DeclaredField): boolean =>
  SECRET_FIELD.test(`${field.name ?? ''} ${field.label ?? ''}`);

export function maskedSecret(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (text === '') return '—';
  return text.length > 8 ? `${'•'.repeat(8)}${text.slice(-4)}` : '•'.repeat(8);
}

// Re-exported so the eight surfaces that already import from this file keep one import,
// while the rule itself lives in a React-free module `node --test` can load directly.
// See safe-href.ts for the allow-list and why it is not a block-list.
export { safeHref } from './safe-href';
import { safeHref } from './safe-href';
// The card-summary ranking, for the same reason: the rule is a decision about the pack's
// declarations and a test should be able to run it over the corpus, not grep this file.
export { rankedSummaryFields, summaryCategoryOf, summaryFieldCandidates } from './summary-capacity';
import { rankedSummaryFields } from './summary-capacity';
// Re-exported beside `safeHref` for the same reason: the surfaces that render a field
// value already import from this file, and the rule itself lives where a test can run it.
export { videoEmbedSrc } from './video-embed';


// Numbers line up on their last digit or they are not a column of numbers.
//
// `tabular-nums` is the half of this that is easy to leave out: right alignment on
// proportional figures still leaves `1,240.00` and `987.50` ragged one digit in, because
// `1` is narrower than `9` in every default UI font. The two together are what make a
// money column scannable, and a money column that cannot be scanned is the reason to
// have declared the type.
//
// The pack's `utility` role finishes the job. It resolves to a monospace family in all
// 416 industry packs — that is what the role is for — so the digits are same-width by
// the font rather than by a `font-variant` the body face may only partly support, and
// the column belongs to the pack's typography instead of overriding it.
export const NUMERIC_CELL_CLASS = 'text-end tabular-nums ' + UTILITY_FAMILY;

// A free-text cell wide enough to read and no wider.
//
// `TableCell` ships `whitespace-nowrap`, so a cell holding a paragraph does not wrap —
// it makes its own column that wide, and under `table-layout: auto` every other column
// is squeezed to pay for it. On a corpus entity with one ordinary `text` field beside
// five short ones, the five collapsed to their headers and the row's action buttons
// left the viewport entirely; the table scrolled, so no overflow check had anything to
// say about it.
//
// The cap is a class for an element *inside* the cell rather than one more class on the
// cell, because `max-width` on a `<td>` is undefined in CSS 2.1 and browsers do ignore
// it. An inner block caps itself and the shrink-to-fit column then sizes to the cap.
//
// Never applied to a number: an elided figure is not a shorter figure, it is a wrong
// one. Numbers keep NUMERIC_CELL_CLASS and their full width.
export const TEXT_CELL_CLASS = 'block max-w-[18rem] truncate';

/**
 * Split a cell value so the part that tells two rows apart survives the elision.
 *
 * `truncate` cuts the end, and the end is where identity usually lives: 「设备-东京仓库-区域
 * A-编号00123」and 「…-编号00124」elide to the same string, and 「Ahmet Yılmaz Müşteri Kaydı
 * 4821」loses the 4821. Two评测 said exactly this —— 「多个长名称被省略到难以区分末尾编号,
 * 影响直接辨认」and「320px 搜索卡片的长姓名与最右操作有局部裁切」.
 *
 * This file already learned the lesson twice and both times only for one case: a URL's
 * tail (`truncate` ate the slug) and a filename's extension, where `fileNameParts` puts
 * the stem in a truncating span and the extension in a `shrink-0` one. Same mechanism
 * here, for the ordinary text cell —— CSS-only, so it still adapts to the column width;
 * no measuring, no layout pass, nothing added to generation.
 *
 * Only splits when there is something to save: the value has to be long enough to be at
 * risk, and the tail has to carry a digit. 「Ahmet Yılmaz」has no identifying tail and is
 * returned untouched —— splitting every string would put a `shrink-0` word on rows that
 * gain nothing and would make short cells wrap oddly.
 */
export function identifyingTail(text: string): readonly [string, string] {
  const value = String(text ?? '');
  if (value.length < 14) return [value, ''];
  // 从尾部往前吃到最后一个分隔符。分隔符包括空格、连字符、斜杠、井号、点、下划线,以及
  // 中日韩常用的顿号与全角括号 —— `编号00123` 前面往往就是一个 `-` 或直接贴着中文。
  const match = /^(.*?)([^\s\-/#._·、（）()]*\d[^\s\-/#._·、（）()]*)$/u.exec(value);
  if (!match) return [value, ''];
  const [, head, tail] = match;
  // 尾巴要短:一个 20 位的编号本身就是那一列的全部内容,把它钉住等于不截断。
  // 头也要留得下东西,否则整格变成 `…编号00123`,读者失去的是它属于哪台设备。
  if (tail.length === 0 || tail.length > 12 || head.length < 4) return [value, ''];
  return [head, tail];
}



/**
 * What a table shows when the View declared no `columns`.
 *
 * Rendering every field was the previous answer and it is how a twelve-field entity
 * became a twelve-column table nobody can read — measured across the corpus, 反 the
 * declared-projection case, where the pack has already made this choice and the renderer
 * must not second-guess it. So this only ever applies when there is nothing to honour.
 *
 * The order is the entity's own, because that is the order the domain was written in;
 * what changes is where the cut falls. Long text is dropped first (a paragraph is not a
 * cell), then the tail beyond the budget. Nothing is lost: the record dialog every row
 * opens renders the entity's full field list.
 */
// The field a record is *called by*, which is not the first field it declares.
//
// Every surface here took `fields[0]` for that — eight files, one line each — and the
// contract has said otherwise all along: `primaryField` is a declared property of the
// entity. They agree on most shipped packs and disagree on 77 of the 1,453 entities in
// the catalogue (36 of 416 packs): `RoomType` is called by `name` and rendered by
// `hotel`, `SupportCase` by `subject` and rendered by `caseNo`, `RecordFile` by `title`
// and rendered by `fileNo`.
//
// A derived contract disagrees far more often, because an author writes the scaffolding
// fields first: measured on a pet-boarding product authored from a real PRD, every
// `CarePromise` card on the landing page was titled with its `tenantId`, and the fix a
// polish pass reached for was to patch this expression in one component — which leaves
// the same defect in the other seven.
//
// Falls back to `fields[0]` so an entity that declares no `primaryField` renders exactly
// what it rendered before.
export function primaryFieldOf(entity: string): DeclaredField | undefined {
  const fields = entityFields(entity);
  const declared = CONTRACT.entities.find(candidate => candidate.name === entity)?.primaryField;
  return (declared ? fields.find(field => field.name === declared) : undefined) ?? fields[0];
}

export function primaryFieldNameOf(entity: string): string {
  return primaryFieldOf(entity)?.name ?? 'id';
}

// A relation stores a reference to another entity's row. What a reader needs is the name
// at the other end of it, and until this nothing in the renderer could produce one.
//
// Two writers in this stack disagree about which reference a relation holds, and both are
// legitimate: `fixtures --apply` writes the target's identity string (`海通置业`), which is
// why a seeded table reads as words; a form's `Select` offers the target's row *id* as its
// option value, which is what keeps two same-named rows apart. Nothing resolved the second,
// so every relation a person picked — the candidate on an interview, the interviewer on a
// loop, the technician on a work order — rendered as a uuid in every cell, detail row and
// card that showed it, on pages whose whole subject is *who*.
//
// Resolved once per page rather than once per cell. `useRecordsAcross` is one hook over
// the target entities whatever the length of the list, and react-query dedupes it against
// the `list` the surface itself already runs, so a page that was already reading those
// rows issues no new request. A hook inside `FieldValue` would be one observer per
// relation per row.
type RelationLabelIndex = Readonly<Record<string, Readonly<Record<string, string>>>>;

// 索引,外加「这个目标实体的答复到了没有」。
//
// 两件事必须分开,因为它们在渲染上导出相反的动作。索引里查不到一个引用有四种可能:请求还在路
// 上、请求失败了、这个角色读不了那个实体、那个实体真的没有这一行。前一种里名字**还在来的路
// 上**,后三种里这个引用就是这个产品所知道的全部。
//
// 这里以前只有索引,于是四种情况同形,一律把存储的引用印出来 —— 而引用是内部标识。一份交付的
// 列表被验收这样读到:「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central
// Lab 标签」。每一条刚创建出来的记录都有那么一瞬,引用是页面手上仅有的东西。
type RelationLabels = {
  readonly index: RelationLabelIndex;
  /**
   * 同一批行里,每个引用指向的那条记录**自己的照片**。
   *
   * 关系一直只被解析成一个名字,而有些关系的价值就是那张图:一条预约指着顾客做好的模拟构图,
   * 一条工单指着现场照片,一条订单指着商品。详情页上印出来的是「模拟构图:黑灰玫瑰 · 左小臂
   * 定稿」—— 一行字,而纹身师要看的是那张图本身。实测一份交付:纹身师打开预约详情,页面上
   * `img` 元素为 0,契约里 `Composition.compositeImage` 明明是个 `image` 列。
   *
   * 名字和照片走同一批行、同一个 provider,所以这里不多一次请求:`rows[target]` 已经在手上,
   * 缺的只是把那一列也读出来。目标实体没有 `image` 列时这张索引是空的,读的人自然什么都不画。
   */
  readonly images: RelationLabelIndex;
  /** 已经答复过的目标实体。没答复过的,名字还没到,不该拿引用去顶。 */
  readonly answered: Readonly<Record<string, boolean>>;
};

const NO_RELATION_LABELS: RelationLabels = { index: {}, images: {}, answered: {} };

const RelationLabelContext = createContext<RelationLabels>(NO_RELATION_LABELS);

// The entities these entities' relation fields point at, deduplicated. Exported because
// `ViewRenderer` decides a page's targets from the same contract read.
export function relationTargetsOf(entities: readonly string[]): readonly string[] {
  const targets = new Set<string>();
  for (const entity of entities) {
    for (const field of entityFields(entity)) {
      // 按 `relationEntity` 收,不按 `type === 'relation'` 收。
      //
      // 消费端(下面 `FieldValue` 的 `relationTarget`)一直是按这个键查的,而这里只收 `relation`
      // 型 —— 于是一个声明了 `relationEntity` 的 `user` 字段永远查不到:它的目标实体压根没进
      // 过 `targets`,索引里没有那一格。一份交付的阿拉伯语控制台的事件详情里印着
      // `initial-user-1`、`initial-user-3`、`initial-location-3`、`initial-incidenttype-3`,
      // 验收记的是「detail/history/export surfaces leak internal relation and action
      // identifiers」。`open-shell.mjs` 写这个键时也不看类型,三处对齐了才不漏。
      if (field.relationEntity) targets.add(String(field.relationEntity));
    }
  }
  return [...targets];
}

/**
 * Makes every relation on these entities readable as a name, for every surface below.
 *
 * Wrap a View once; `FieldValue` reads the index out of context, so no call site passes
 * anything. Providers nest and merge, which is what lets a Detail page's related-records
 * section add its child entity's targets without losing the parent's.
 *
 * An entity the actor may not read answers empty and an id that matches no row is left
 * exactly as it was: this only ever replaces an id with the name the reader was owed.
 */
export function RelationLabels(
  { entities, children }: { entities: readonly string[]; children: ReactNode },
): ReactNode {
  const outer = useContext(RelationLabelContext);
  // Keyed on the joined names, not on the array: `entities` is a fresh array on nearly
  // every render (it is a contract read or a `.filter()` of one), so a memo listing it as
  // a dependency is a memo that never holds. Same reasoning `useRecordsAcross` states.
  const key = entities.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const targets = useMemo(() => relationTargetsOf(entities), [key]);
  const { rows, answered } = useRelationLabelSources(targets);
  const value = useMemo(() => {
    const index: Record<string, Record<string, string>> = {};
    const images: Record<string, Record<string, string>> = {};
    for (const target of targets) {
      // Keyed on *both* references a relation is known to hold, because both writers are
      // real and a record's history decides which one it stored: `fixtures --apply` writes
      // the target's identity (`CAN-0009`), a form's `Select` writes its row id. Indexing
      // only one leaves exactly one of those two histories reading as a code, and which
      // one depends on whether a record was seeded or typed. `pointsAt` in
      // entity-detail-view.tsx accepts the same two for the same reason.
      const identity = primaryFieldNameOf(target);
      const display = displayFieldNameOf(target);
      const picture = imageFieldOf(target);
      const byReference: Record<string, string> = {};
      const pictureByReference: Record<string, string> = {};
      for (const row of rows[target] ?? []) {
        const record = row as Record<string, unknown>;
        const source = picture ? String(record[picture] ?? '').trim() : '';
        if (source !== '') {
          for (const reference of [record.id, record[identity]]) {
            const key = String(reference ?? '').trim();
            if (key !== '') pictureByReference[key] = source;
          }
        }
        const label = String(record[display] ?? '').trim();
        if (label === '') continue;
        for (const reference of [record.id, record[identity]]) {
          const key = String(reference ?? '').trim();
          // An entry mapping a value onto itself is indistinguishable from no entry —
          // except that it costs a lookup to find that out. That is the ordinary case for
          // the 1,405 entities whose identity field *is* their name.
          if (key !== '' && key !== label) byReference[key] = label;
        }
      }
      if (Object.keys(byReference).length > 0) index[target] = byReference;
      if (Object.keys(pictureByReference).length > 0) images[target] = pictureByReference;
    }
    const merged = Object.keys(index).length === 0 ? outer.index : { ...outer.index, ...index };
    const mergedImages = Object.keys(images).length === 0
      ? outer.images : { ...outer.images, ...images };
    return { index: merged, images: mergedImages, answered: { ...outer.answered, ...answered } };
  }, [outer, targets, rows, answered]);
  return <RelationLabelContext.Provider value={value}>{children}</RelationLabelContext.Provider>;
}

// Which of an entity's fields is the *name* of a record, as against the *identifier* of
// one. The two are not the same field and this renderer used to have only the second: a
// delivered HR console's 申请 table read `CAN-0009` down its 候选人 column and `JO-0009`
// down its 职位 column, on a page whose whole subject is which person is up for which job.
//
// The rule itself is in `record-naming.ts` — React-free, so `node --test` can assert its
// behaviour over the pack corpus instead of over this file's source text. What is here is
// the contract read it needs.
export function displayFieldOf(
  entity: string, fields: readonly DeclaredField[] = entityFields(entity),
): DeclaredField | undefined {
  const declaredPrimary = primaryFieldOf(entity);
  const readablePrimary = fields.find(field => field.name === declaredPrimary?.name) ?? fields[0];
  const display = displayFieldIn(fields, readablePrimary?.name);
  return fields.find(field => field.name === display) ?? readablePrimary;
}

export function displayFieldNameOf(entity: string): string {
  return displayFieldOf(entity)?.name ?? primaryFieldNameOf(entity);
}

export function defaultProjection(
  fields: readonly DeclaredField[],
  limit = 6,
): readonly DeclaredField[] {
  if (fields.length <= limit) return fields;
  const primary = fields[0];
  const rest = fields.slice(1).filter(field => lower(field.type) !== 'longtext' && lower(field.type) !== 'richtext');
  return [primary, ...rest].slice(0, limit);
}

/**
 * The fields this View *declared* for a records surface, in the pack's own words.
 *
 * Three keys say this. Two are the View's and they never both appear: across all 416
 * packs, 1,327 Views declare `columns` and 2,936 declare `summaryFields`, and the overlap
 * is zero. `columns` is the exact projection browser QA holds an `EntityList` to;
 * `summaryFields` is which few fields identify a record when the surface is a card, an
 * agenda row or a preview row. Both are a decision somebody made about this View, and the
 * only reason the second one was ever ignored is that it did not reach
 * `client/src/contract.ts` — 9,988 declared field names across 218 packs, dropped by the
 * contract projection's allowlist. See `summaryFields` in `business/types.ts`.
 *
 * The third is the *entity's*: `ui.compactFields`, which is the pack's answer to "when
 * this record is squeezed onto one line, read these fields". 96 instances across 194
 * entities, and `rg -n compactFields -g '!*.json'` answered **0** — it was the fourth
 * projection the same allowlist swallowed (`metrics`, `charts` and `summaryFields` are
 * the first three, and `open-shell.mjs` states the rule where it drops them). So every
 * product that named its compact fields on the entity rather than on a View fell through
 * to the type ranking below, which is a guess standing in for a decision already made.
 *
 * Read *after* both View keys, not before: a View's projection was written for this page
 * and the entity's was written for every page, so the more specific declaration wins
 * where the author wrote one. An entity-level list is the answer for the Views that said
 * nothing — which, for `compactFields`' 194 entities, is most of them.
 *
 * `null`, not `[]`, when nothing declares: the callers below distinguish "the pack chose
 * nothing here, rank them yourself" from "the pack chose, and the names it chose resolve
 * to no field on this entity" — the second is a contract defect and drawing a guessed row
 * over it would hide it.
 */
export function declaredSummaryFields(
  view: { readonly columns?: readonly string[]; readonly summaryFields?: readonly string[] },
  entity: string,
): readonly DeclaredField[] | null {
  const compact = entityContract(entity)?.compactFields;
  const declared = view.columns?.length ? view.columns
    : view.summaryFields?.length ? view.summaryFields
      : compact?.length ? compact
        : null;
  if (!declared) return null;
  return declared
    .map(name => fieldContract(entity, name))
    .filter((field): field is NonNullable<typeof field> => field !== null);
}

/**
 * The two or three fields worth putting on a card beside the primary one.
 *
 * Only when nothing above declared any. The rule itself is `rankedSummaryFields` in
 * `summary-capacity.ts` — React-free, so `node --test` can assert its behaviour over the
 * pack corpus instead of over this file's source text, the same reasoning
 * `record-naming.ts` states.
 *
 * What changed and why, in one line each (the full measurement is in that file): this was
 * a pure bucket sort by declared type, and a bucket sort has no idea when it has said
 * enough. Over the 1,337 corpus entities that fill four slots it dropped a `required`
 * field to make room for an optional one **650 times (48.6%)**, gave no slot at all to a
 * relation or person column the entity declared **254 times (19.0%)**, and spent three of
 * four slots on enums **174 times (13.0%)** — one reservation card read
 * `preferredTime / partySize / seatPreference / status` and never said who booked.
 *
 * That is `fill` and `hierarchy` failing together, and it is why "put more columns on the
 * card" is not the fix: the slots were full. `rankedSummaryFields` spends the same number
 * of slots across different categories — state, then time, then who, then how much — and
 * prefers a `required` field inside each. Both inputs are declarations, so no field-name
 * vocabulary was added; this renderer already carries eleven guessers and has been broken
 * four times by one meaning getting a second implementation.
 */
export function summaryFieldsFor(
  fields: readonly DeclaredField[],
  options: { exclude?: readonly string[]; limit?: number } = {},
): readonly DeclaredField[] {
  return rankedSummaryFields(fields, options) as readonly DeclaredField[];
}

/**
 * One field's value, as something you can act on when the type says you can.
 *
 * `formatFieldValue` returns a string, which is right for a number and wrong for a file:
 * a `file` field formatted as text is a URL printed as body copy, and the corpus declares
 * 22 of them. A link here is a real anchor with the marker QA reads for a bound value
 * still on the element that carries the text.
 */
/**
 * 把一个字段的存储值读成它在页面上的样子,给不画 `FieldValue` 的地方用。
 *
 * `FieldValue` 是一个组件,而 CSV 导出要的是字符串。导出以前直接调 `formatFieldValue`,它拿不到
 * 关联标签的索引 —— 那个索引活在 context 里 —— 于是导出的每一个关联列都是内部标识,而同一页
 * 表格上显示的是名字。`entity-list-view.tsx` 那段注释当时写着「关系保持显示形态」,它说错了。
 *
 * 只解析关联;数字、日期、金额仍然由调用方决定要不要格式化(导出有意留原始数字给表格软件求和)。
 */
export function useRelationResolver(): (field: DeclaredField, value: unknown) => unknown {
  const { index } = useContext(RelationLabelContext);
  const { subject } = useActor();
  return (field, value) => {
    const target = field.relationEntity ? String(field.relationEntity) : '';
    if (target === '') return value;
    if (subject && target === subject.entity && String(value) === subject.id) return subject.label;
    return index[target]?.[String(value)] ?? value;
  };
}

/**
 * 这个关系指向的那条记录的照片,或者没有。
 *
 * 只给「一次读一条记录」的面用 —— 详情弹窗、详情页。列表里每行都挂一张缩略图是另一个决定,
 * 由那些面自己去做,所以这里只给答案,不自己画。
 */
export function useRelationImageResolver(): (field: DeclaredField, value: unknown) => string | null {
  const { images } = useContext(RelationLabelContext);
  return (field, value) => {
    const target = field.relationEntity ? String(field.relationEntity) : '';
    const reference = String(value ?? '').trim();
    if (target === '' || reference === '') return null;
    return images[target]?.[reference] ?? null;
  };
}

// 一条 `url` 字段的值是一个去处，不是一句话。锚点文字原来就是整条地址：
// `https://listado.mercadolibre.com.mx/pato-peluche-35cm` 在卡片上被 `truncate` 吃掉尾巴，
// 在表格里把一列撑到别的列没地方站，而读者要的只是「这条链接去哪儿」。主机名回答了这个
// 问题（去掉 `www.`），整条地址留在 `title` 里给悬停和读屏。不是 http(s) 的值 ——
// `mailto:`、相对路径 —— 照旧印原文，主机名对它们没有意义。
// 「这个值是一个可以去的外部地址吗」—— landing 卡片、详情页的相关记录卡片和这里的 FieldValue
// 问的是同一个问题，答案也只有一个：非空字符串、过 `safeHref`、且是 http(s)。
export function externalHrefOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const href = safeHref(value.trim());
  return href && /^https?:\/\//iu.test(href) ? href : null;
}

export function linkAnchorText(href: string, text: string): string {
  const match = /^https?:\/\/([^/?#:]+)/iu.exec(href);
  if (!match) return text;
  return match[1].replace(/^www\./iu, '');
}

// 社交主页的链接画成那个平台自己的标志。「网站展示 Instagram、TikTok 和 YouTube 图标，点击后
// 打开对应社交链接」是消费型请求里的常客，而一枚统一的「外链」箭头认不出平台 —— 读者要在
// 三张一模一样的卡片里读文字才知道哪个是 YouTube。按主机名认：lucide 有的品牌用品牌标志，
// 没有的（TikTok）照旧是外链箭头，不猜。
const HOST_ICONS: readonly (readonly [RegExp, LucideIcon])[] = [
  [/(?:^|\.)instagram\.com$/iu, Instagram],
  [/(?:^|\.)(?:youtube\.com|youtu\.be)$/iu, Youtube],
  [/(?:^|\.)(?:facebook\.com|fb\.com)$/iu, Facebook],
  [/(?:^|\.)(?:twitter\.com|x\.com)$/iu, Twitter],
  [/(?:^|\.)linkedin\.com$/iu, Linkedin],
  [/(?:^|\.)github\.com$/iu, Github],
  // WhatsApp has no lucide brand mark; a speech bubble is what its own button draws.
  [/(?:^|\.)(?:wa\.me|whatsapp\.com)$/iu, MessageCircle],
];

export function linkHostIcon(href: string): LucideIcon {
  const match = /^https?:\/\/([^/?#:]+)/iu.exec(href);
  const host = match ? match[1].replace(/^www\./iu, '') : '';
  return HOST_ICONS.find(([pattern]) => pattern.test(host))?.[1] ?? ExternalLink;
}

export function LinkIcon({ href, className }: { href: string; className?: string }) {
  const Icon = linkHostIcon(href);
  return <Icon aria-hidden="true" data-link-icon={Icon === ExternalLink ? 'external' : 'brand'} className={className} />;
}

// 一个 http(s) 的 `url` 值在页面上是一枚按钮：它是读者在这条记录上唯一能「做」的事
// （去买、去看主页、去报名），而一行带下划线的地址读起来是一条事实。文件字段不走这条路，
// 文件名本身就是内容。
function isExternalLink(fieldType: string | undefined, href: string): boolean {
  return !isFileField(fieldType) && /^https?:\/\//iu.test(href);
}

export function FieldValue({
  field, value, className,
}: { field: DeclaredField; value: unknown; className?: string }): ReactNode {
  const { subject } = useActor();
  const { index: relationLabels, answered: relationAnswered } = useContext(RelationLabelContext);
  // A relation is read as a name, never as the reference that stores it. Two resolutions,
  // in this order, because they answer for different halves of the field's history:
  //
  //   1. The actor's own subject. `subject` is already in context, it is the value the
  //      server binds this field to on write, and it carries the label — so a relation
  //      the actor never chose resolves with no rows fetched at all.
  //   2. `RelationLabels` above, which is the index over the target's rows, keyed on both
  //      references a relation is known to hold. That is the relation somebody *chose* —
  //      a form's select stores the target's row id, so a form-created record echoed a
  //      uuid in every cell, detail row and card that showed the field — and equally the
  //      relation the seeder wrote, whose identity string is a code (`CAN-0009`) whenever
  //      the target is identified by a number and named by something else.
  //
  // A value the index does not know (a page with no provider over it, an entity this
  // actor may not read, a reference to a row that is gone) falls through unchanged, which
  // is what it rendered before.
  const relationTarget = field.relationEntity ? String(field.relationEntity) : '';
  const named = relationTarget === '' ? undefined : relationLabels[relationTarget]?.[String(value)];
  // 名字还在路上时,不拿引用顶一下。
  //
  // `named ?? value` 是这一行原来的全部,而 `value` 是一个内部标识 —— 在答复到达之前把它印出
  // 来,读者看到的是 `initial-supplier-1`,然后它会自己变成 `Baghdad Central Lab`。一次截图
  // 就够验收把它记下来。答复到了之后仍然查不到,那这个引用就是这个产品所知道的全部,照旧印它:
  // 很多实体的标识字段**就是**它的名字。
  // `=== false`,不是 `!== true`:`undefined` 表示这个目标**没被问过** —— 页面外层没有
  // `RelationLabels`,或者这个字段的目标不在它的名单里。那时名字不会自己到,把值抹成空白就是
  // 永久空白,比印一个引用更糟。只有明确「问过、还没答」才让位。
  const awaitingName = relationTarget !== '' && named === undefined
    && relationAnswered[relationTarget] === false;
  // 本人这一格,两个引用都认 —— `subject.id` 是那条记录的行 id,`subject.label` 是它的标识串
  // (实体的 `primaryField` 值)。关系字段存哪一个由这条记录的来历决定:播种器写标识串,
  // 表单的 `Select` 写行 id。只比行 id 时,种子写的那一半解析不出来 —— 而本人恰恰读不到自己
  // 所属的那张表(那正是 subject 存在的前提),所以索引里也没有它,这一格就落到原值上。
  // 一份私教 SaaS 的验收读到的是「详情弹窗出现原始 trainee UUID,而列表使用人名」。
  // 服务端 `user.subjectId` 同时认这两个引用,是同一条道理的另一半。
  const isSelf = subject !== null
    && relationTarget === subject.entity
    && (String(value) === subject.id || String(value) === subject.label);
  const resolved = isSelf && subject
    ? subject.label
    : named ?? (awaitingName ? '' : value);
  // Before any formatting, and before the type branches below: a secret is stored as
  // `text`, so every one of them ends at the plain-`<span>` return at the bottom of this
  // function and the value goes on the screen. This is the read half of the rule
  // `entity-form.tsx`'s `password` input is the write half of; see `SECRET_FIELD` above
  // for why the pattern is as narrow as it is.
  if (isSecretField(field)) {
    return <span className={cn(UTILITY_FAMILY, className)}>{maskedSecret(resolved)}</span>;
  }
  // A closed option carries its own copy; the slug is the storage key, never the reading.
  const text = formatFieldValue(optionCopy(field, resolved), {
    type: field.type, currency: field.currency, ...(plainNumberField(field) ? { grouping: false } : {}),
  });
  // A photograph is drawn, never spelled. `record-table.tsx` and the two detail surfaces
  // each reached this conclusion separately and each fixed it at their own call site,
  // which left every caller that renders a value through *this* component still printing
  // the URL -- the card summary rows, the board card and the agenda row. Measured on a
  // delivered fitness console: `ProgressRecord` declares 正面/侧面/背面照片 and its gallery
  // drew the first as the card's cover and the other two as
  // `侧面照片  https://images.unsplash.com/photo-1494790108377-be9c29b2...` underneath it.
  //
  // One image field per entity was all the earlier fixes ever had to handle:
  // `imageFieldOf` picks one, `entity-list-view` excludes that one from the card summary,
  // and an entity declaring a second image field walks straight past both. Answering it
  // here rather than at one more call site is what stops the fourth surface from finding
  // it again -- the surfaces that already branch on `isImageField` first are unaffected.
  //
  // The declared column stays bound either way: `carriesValue` counts a visible
  // `img[src]` inside the `dd`, and `data-field-value` is on the element above this one.
  // An absent or unreachable picture falls back to a muted dash, which is what the table
  // shows for the same case -- never to the URL, which is the defect.
  if (isImageField(field.type)) {
    return (
      <RecordThumb
        value={value} fit={field.imageFit}
        className={cn('ms-auto h-8 w-12 min-w-12 rounded-md object-cover', className)}
        fallback={<span className={cn('text-muted-foreground', className)}>—</span>}
      />
    );
  }
  // The same defect as the photograph above, one type over, and it outlived that fix
  // because `video` is neither a file nor a link: `href` below is computed only for those
  // two, so a `video` value walked past every branch and ended at the plain `<span>` that
  // spells it. `RecordVideo` embeds a player and is wired to the two detail surfaces —
  // `entity-detail-view.tsx` and `record-detail-dialog.tsx` — and those are the only two
  // callers it ever got, so a card list, a board card and an agenda row each printed
  // `https://www.youtube.com/watch?v=…` under 「在线播放」. `judge --url` scored it
  // `rawValue/major` on all four viewports of a delivered brand site whose whole music
  // page is that column.
  //
  // A name, not a player: an embed per card is a network request and a 16:9 block per
  // row, and the record's own detail surface is one click away and already embeds. This
  // is the same anchor `RecordVideo` falls back to for a host it cannot embed.
  if (isVideoField(field.type)) {
    const watch = typeof value === 'string' ? safeHref(value) : null;
    if (watch === null) return <span className={cn('text-muted-foreground', className)}>—</span>;
    return (
      <a
        href={watch}
        target="_blank"
        rel="noreferrer noopener"
        title={String(value)}
        className={cn('inline-flex min-h-11 items-center text-primary underline underline-offset-2', FOCUS_RING, className)}
      >
        {WATCH_VIDEO}
      </a>
    );
  }
  // 每个值一枚 chip，用契约自己的 `optionLabels` 取词——和 `StatusChip` 同一条规矩，
  // 少了它印出来的是存储 slug（`option-labels-only-for-lifecycles` 记的就是这件事）。
  // 空数组照旧是破折号，不是一行空白：读者要分得清「没选」和「这列坏了」。
  if (isMultiValueField(field.type)) {
    const chosen = (Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : [])
      .map(item => String(item)).filter(Boolean);
    if (chosen.length === 0) return <span className={cn('text-muted-foreground', className)}>—</span>;
    return (
      <span className={cn('inline-flex flex-wrap items-center gap-1', className)} data-multi-value={field.name}>
        {chosen.map(item => (
          <span key={item}
            className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-xs leading-5">
            {field.optionLabels?.[item] ?? item}
          </span>
        ))}
      </span>
    );
  }
  const href = (isFileField(field.type) || isLinkField(field.type)) && typeof value === 'string'
    ? safeHref(value)
    : null;
  // A stored recording plays where it sits, the same way a stored video does. The video
  // branch below has been here all along and audio had no counterpart, so a `file` field
  // holding a song, a voice note or a call recording rendered as a download link and
  // nothing else — on a product whose acceptance criterion is 「点击播放按钮，验证媒体可以
  // 在线播放」 that is the whole requirement, unmet, beside a control that looks fine.
  // Kept next to the video branch rather than merged with it: `<audio>` wants no aspect
  // ratio and no `playsInline`, and a 16:9 block around a waveform is wrong.
  if (href && isFileField(field.type) && /^data:audio\/(?:wav|wave|x-wav|vnd\.wave|mpeg|mp3);/iu.test(href)) {
    return (
      <div className={cn('w-full min-w-0 space-y-2', className)}>
        <audio src={href} controls preload="metadata" aria-label={field.label} className="w-full" />
        <a href={href} download={fileNameOf(href)} className={cn('inline-flex min-h-11 items-center text-primary underline', FOCUS_RING)}>
          {fileNameOf(href)}
        </a>
      </div>
    );
  }
  if (href && isFileField(field.type) && /^data:video\/(?:mp4|x-m4v);/iu.test(href)) {
    return (
      <div className={cn('w-full min-w-0 space-y-2', className)}>
        <video src={href} controls playsInline preload="metadata" aria-label={field.label}
          className="aspect-video w-full rounded-md bg-muted" />
        <a href={href} download={fileNameOf(href)} className={cn('inline-flex min-h-11 items-center text-primary underline', FOCUS_RING)}>
          {fileNameOf(href)}
        </a>
      </div>
    );
  }
  if (href !== null) {
    return (
      <a
        href={href}
        // A file uploaded through `EntityForm`'s own picker is stored inline, as a
        // `data:` URL, and a data URL opened in a tab is a tab full of base64 rather
        // than the document somebody asked for. `download` is what makes the same
        // anchor save it under its own name. Only for a stored file: a cross-origin
        // `http` URL ignores the attribute anyway, and a `url`-typed field is a link
        // to visit, not a file to keep.
        {...(href.startsWith('data:') ? { download: fileNameOf(href) } : {})}
        // A linked file too, one spread apart from the stored one so the rule above
        // stays pinned as written. Same-origin (a file this app serves from its own
        // assets) the attribute saves it under its own name; cross-origin the browser
        // ignores it and the tab opens as before, which is harmless. Still only for a
        // `file` column: a `url` column is a link to visit, and `download` on it would
        // turn a website into a save dialog.
        {...(isFileField(field.type) && /^https?:\/\//iu.test(href) ? { download: fileNameOf(href) } : {})}
        target="_blank"
        rel="noreferrer noopener"
        // The whole name, for the reader who needs to tell two versions apart. The
        // visible text is capped below, and a cap with nothing behind it is the second
        // half of the same defect: 「合同归档_V1.1_业务方提交.pdf」 and
        // 「…_V2.0_法务退回.pdf」 differ only in the tail, which is the end a cap eats.
        // `title` on the anchor is what hover and a screen reader read, so the elision
        // costs a reader nothing they cannot get back.
        title={isFileField(field.type) ? fileNameOf(href) : href}
        data-external-link={isExternalLink(field.type, href) ? '' : undefined}
        // `min-h-11` because this is a touch target on a phone, and the 44px floor is a
        // gate, not a preference.
        //
        // `min-w-0 max-w-[14rem]` is the width half, and it is here rather than at a call
        // site because every surface that draws a file value comes through this branch.
        // A stored file's name is the one string in a row with no bound the renderer sets
        // -- it is whatever the uploader's filesystem held, up to 255 bytes -- and
        // `inline-flex` resolves to max-content, so the row was as wide as the data.
        // Measured on a delivered contract console at 390px: the widest node on the page
        // was a `div` reading 「合同归档_V1.1_业务方提交.pdf编辑删除」 -- the name and both
        // row actions on one line, 416px of content in a 390px window, filed as a
        // disqualifying overflow. Neither action can pay for it: both are `shrink-0` and
        // `whitespace-nowrap` in `CONTROL_BASE`, deliberately, because a clipped 删除 is
        // worse than a clipped filename, and at 555px the delete button left the viewport
        // entirely -- an action nobody can reach. So the name is the segment that yields.
        //
        // Both classes are load-bearing and neither is enough alone: the elision below
        // sets `overflow: hidden`, but an `inline-flex` box's automatic minimum size is
        // its content, so without `min-w-0` a flex row never asks it to shrink and the
        // ellipsis never appears; and `min-w-0` without a cap only helps where a flex
        // parent applies pressure -- in a `table-layout: auto` cell there is none, and the
        // column simply grows. 14rem is the same cap `record-cards.tsx` measured for its
        // own file row against the same 390px floor.
        //
        // A `url`-typed field is left uncapped: its text is not a filename but the
        // declared value of a link field, which the cell branches above already bound.
        className={cn(
          'inline-flex min-h-11 items-center gap-1 rounded-md text-primary underline underline-offset-4',
          isFileField(field.type) && 'min-w-0 max-w-[14rem]',
          isExternalLink(field.type, href)
            && 'max-w-full rounded-full border border-border bg-background px-3 text-sm font-medium no-underline hover:bg-muted',
          FOCUS_RING,
          className,
        )}
      >
        {isFileField(field.type)
          // Two segments, not one string, so the elision lands on the stem and the
          // extension survives it -- see `fileNameParts`. `truncate` is on the stem
          // rather than on the anchor for exactly that reason.
          ? (() => {
            const [stem, ext] = fileNameParts(fileNameOf(href));
            return (
              <>
                <span className="truncate">{stem}</span>
                {ext !== '' && <span className="shrink-0">{ext}</span>}
              </>
            );
          })()
          : isExternalLink(field.type, href)
            ? (
              <>
                <LinkIcon href={href} className="size-3.5 shrink-0" />
                <span className="truncate">{linkAnchorText(href, text)}</span>
              </>
            )
            : text}
      </a>
    );
  }
  // 联系方式的那条分支，排在所有类型分支之后：一个被声明成 `url` 或 `file` 的列已经在上面
  // 拿到了它自己的锚点，这里接的是剩下那些 —— `text` / `email` / `phone` 列。
  // A GeoJSON geometry in a text column reads as a place, not as JSON. The map still reads
  // the column; this is only what a detail page or a table cell prints.
  const geometry = typeof value === 'string' ? geometrySummary(value, CONTRACT.locale) : null;
  if (geometry !== null) {
    return <span data-geometry-summary="" dir="auto" className={className}>{geometry}</span>;
  }
  const contact = contactLocator(field, value);
  if (contact !== null) {
    return (
      <a
        href={contact.href}
        data-contact-link={contact.kind}
        // `tel:` 与 `mailto:` 交给系统处理器，开新标签只会留下一个空白页；`wa.me` 是站外
        // 地址，那一个要开新标签。
        {...(contact.kind === 'whatsapp' ? { target: '_blank', rel: 'noreferrer' } : {})}
        // 与上面那条链接分支同一个 `min-h-11`：手机上的触摸目标，44px 是闸门不是偏好。
        className={cn(
          'inline-flex min-h-11 items-center text-primary underline underline-offset-4',
          FOCUS_RING,
          className,
        )}
      >
        {text}
      </a>
    );
  }

  // `dir="auto"` —— 每个值自己决定书写方向，由它自己的第一个强方向字符决定。
  //
  // 文档级 `dir` 由 `CONTRACT.locale` 设置（`main.tsx`），对纯阿拉伯语产品是对的。**混合语种
  // 产品没人管**：一份 zh-CN 外壳装阿拉伯语患者姓名的 PRD（§8 明写要双语）跑出来，整页是
  // `dir="ltr"`，阿拉伯语值落在 LTR 段落里。
  //
  // 浏览器实测（1440px，六条真实值）：纯阿拉伯语的「أحمد حسن」画得是对的——LTR 段落里的
  // RTL run 本来就自己内部逆排。**错的是带尾随标点的那些**：「زينب علي.」的句点被画在词组
  // **最右端**（末字符 x=497 > 首字符 x=493），也就是阿拉伯语读者眼里的句首。六条里两条中招。
  //
  // 放在这个**行内 span** 上，不是放在单元格上——这是整条改动的关键。`direction` 作用在行内盒
  // 上只改双向重排，不改承载块的 `text-align`。同一次 A/B 量到：两条标点值从「右」翻到「左」，
  // 另外四条不动，而**每一行的起墨 x 前后都是 449**，中文列一个像素没动。改在 `<td>` 上就不是
  // 这个结果了：那会让阿拉伯语值在一列里右对齐，和中文值参差。
  //
  // 最后一道分支，在所有类型分支之后：一个不可能的计数仍然是一个要被读到的数字，所以它照常
  // 走上面这条渲染，只是多戴一个标记。**值本身一个字都不动** —— 被报出来的那一页写着
  // 「累计采购 88 / 已派出 116 / 剩余 -28」，-28 是源数据的原话，不是渲染器算出来的，
  // 把它藏起来或改成 0 是第二次说谎。
  // Доля — это доля, а не просто число.
  //
  // `percent` печатался как «45%» и всё: читателю остаётся сравнивать проценты глазами по
  // столбцу цифр. Полоса отвечает на тот же вопрос за один взгляд, и это единственный тип,
  // где она уместна без всяких допущений — у процента есть свой предел, 100, а у обычного
  // числа его нет (ровно поэтому ветка не распространяется на `number`).
  //
  // Число остаётся на месте и остаётся первым: полоса добавлена рядом с ним, а не вместо
  // него — 45% и «примерно половина» это разные ответы, и точный нужен обоим. Значение вне
  // 0–100 не рисуется полосой вовсе: у него нет доли, которую можно показать, а обрезать
  // его до 100 значило бы показать неправду (та же причина, по которой `impossibleValue`
  // ниже печатает −28 как есть).
  const share = isPercentField(field.type) ? Number(value) : Number.NaN;
  if (Number.isFinite(share) && share >= 0 && share <= 100 && !impossibleValue(field, value)) {
    return (
      <span dir="auto" className={cn('inline-flex min-w-0 items-center gap-2', className)}>
        <span className="tabular-nums">{text}</span>
        <span
          role="progressbar"
          aria-valuenow={share}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={field.label}
          data-progress-bar={field.name}
          className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted"
        >
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${share}%` }}
          />
        </span>
      </span>
    );
  }
  if (impossibleValue(field, value)) {
    return (
      <span
        dir="auto"
        data-impossible-value={field.name}
        title={IMPOSSIBLE_VALUE}
        className={cn('text-destructive', className)}
      >
        {text}
        <span className="sr-only">{`（${IMPOSSIBLE_VALUE_SHORT}）`}</span>
      </span>
    );
  }
  // 长值的尾巴是身份所在,而 `truncate` 正好从尾部切。「设备-东京仓库-区域A-编号00123」和
  // 「…00124」省略成同一个字符串,读者分不出这是哪一台 —— 两份评测把这件事写成
  // 「多个长名称被省略到难以区分末尾编号,影响直接辨认」和「320px 长姓名与最右操作有局部裁切」。
  //
  // 头放进一个会截断的 span,尾放进一个 `shrink-0` 的 span:省略号落在中间,尾巴永远画得出。
  // 这跟同文件里文件名保住扩展名(`fileNameParts`)是同一个机制,只是那次只修了文件名一种。
  // 纯 CSS,不量宽度、不多一次布局,生成路径上零开销;父级的 `max-w-[18rem]` 照旧管总宽。
  //
  // 数字不切:一个被省略的数字不是更短的数字,是一个错的数字(`TEXT_CELL_CLASS` 上方那条注释
  // 已经为此把数字排除在外),所以这里也把纯数字列挡在门外。
  const [head, tail] = plainNumberField(field) ? [text, ''] : identifyingTail(text);
  const toneClass = (field.tone === 'danger' || fieldAlert(field, value)) && 'text-destructive font-semibold';
  if (tail !== '') {
    return (
      <span
        dir="auto"
        data-field-alert={fieldAlert(field, value) ? field.name : undefined}
        // `[&>.truncate]:whitespace-pre`:头尾各进一个 flex 项后,头末尾的空格成了行尾空白,nowrap 下
        // 被折叠 —— 「2026/9/11 18:40」在看板卡片上印成「2026/9/1118:40」。pre 一样不换行,但留着它。
        className={cn('inline-flex min-w-0 max-w-full items-baseline align-bottom [&>.truncate]:whitespace-pre', className, toneClass)}
      >
        <span className="truncate">{head}</span>
        <span className="shrink-0">{tail}</span>
      </span>
    );
  }
  return <span dir="auto" data-field-alert={fieldAlert(field, value) ? field.name : undefined} className={cn(className, toneClass)}>{text}</span>;
}

// A stored document, shown where it sits, on the two surfaces that read a record —
// `entity-detail-view.tsx` and `record-detail-dialog.tsx`, the same pair `RecordVideo`
// is wired to and for the same reason: a detail surface is where a reader opens a
// record to *read* it, and for a contract PDF or a `.csv` price list the document is
// the record. Every other surface keeps the anchor `FieldValue` draws — a frame per
// table row or card is a document fetch per row and a 32rem block in a cell.
//
// The anchor stays underneath the preview on both, and it is the same `FieldValue`
// anchor, so `download`, the `title` with the whole name and the width cap are not
// re-decided here. A value `documentPreviewOf` does not recognise (a `.docx`, a
// `.zip`, a non-`file` column) falls through to that anchor unchanged.
//
// `title` and `aria-label` on the frame, both: an `<iframe>` with neither is an
// unnamed region to a screen reader and an unnamed element to the browser audit, and
// the field's own label is exactly the name it should carry.
export function RecordDocument({
  field, value, className,
}: { field: DeclaredField; value: unknown; className?: string }): ReactNode {
  const href = isFileField(field.type) && typeof value === 'string' ? safeHref(value) : null;
  const preview = href === null ? null : documentPreviewOf(href, fileNameOf(href));
  if (href === null || preview === null) {
    return <FieldValue field={field} value={value} className={className} />;
  }
  if (preview.kind === 'pdf') {
    return (
      <div className={cn('w-full min-w-0 space-y-2', className)} data-document-preview="pdf">
        <iframe
          src={href}
          title={field.label}
          aria-label={field.label}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-[32rem] w-full max-w-3xl rounded-md border"
        />
        <FieldValue field={field} value={value} />
      </div>
    );
  }
  return (
    <div className={cn('w-full min-w-0 space-y-2', className)} data-document-preview="text">
      <DocumentText href={href} preview={preview} />
      <FieldValue field={field} value={value} />
    </div>
  );
}

// The text half of `RecordDocument`, its own component so the hooks it needs for a
// linked file live below `RecordDocument`'s early returns rather than in front of them.
//
// A native `<details>`: the disclosure is the control, keyboard-operable and named by
// its `<summary>` with no state of its own to get wrong. A stored file's text is already
// decoded and simply sits inside; a linked one is fetched the first time the disclosure
// opens and never again — closing and reopening shows what was fetched, and a fetch the
// other origin refused is said in words rather than left as an empty box.
function DocumentText({ href, preview }: { href: string; preview: Extract<DocumentPreview, { kind: 'text' }> }) {
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState<TextPreview | 'loading' | 'failed' | null>(null);
  const requested = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    if (!open || preview.inline !== null || requested.current) return;
    requested.current = true;
    setFetched('loading');
    fetch(href)
      .then(response => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
      .then(text => { if (alive.current) setFetched(cappedText(text)); })
      .catch(() => { if (alive.current) setFetched('failed'); });
  }, [open, href, preview.inline]);
  const body = preview.inline ?? fetched;
  return (
    <details className="rounded-md border" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className={cn('min-h-11 cursor-pointer px-3 py-3 text-sm text-muted-foreground', FOCUS_RING)}>
        {DOCUMENT_CONTENTS}
      </summary>
      {body === 'loading' && <p className="px-3 pb-3 text-sm text-muted-foreground" aria-busy="true">{DOCUMENT_LOADING}</p>}
      {body === 'failed' && <p className="px-3 pb-3 text-sm text-muted-foreground">{DOCUMENT_PREVIEW_UNAVAILABLE}</p>}
      {body !== null && typeof body === 'object' && (
        <>
          <pre dir="auto" className="max-h-96 overflow-auto whitespace-pre-wrap break-words px-3 pb-3 text-sm">{body.text}</pre>
          {body.truncated && <p className="px-3 pb-3 text-sm text-muted-foreground">{DOCUMENT_TRUNCATED}</p>}
        </>
      )}
    </details>
  );
}

// A file's name split into the part that may be elided and the part that may not.
//
// The width cap on the branch above is only half of legible. `text-overflow: ellipsis`
// eats the *end* of a string, and the end of a filename is where its type and its
// version live: measured at 390px on a 14rem cap, two real archive names
// 「…_业务方提交_V1.1_final.pdf」 and 「…_法务退回_V2.0_final.pdf」 both clipped to the
// identical 「总部办公楼租赁合同_2026年度续」 — the reader cannot tell which document a
// row holds, which is the same delivery failure as the sideways scroll, one step later.
//
// So the extension rides in its own `shrink-0` segment and the stem takes the pressure.
// The reader keeps 「what kind of file this is」 for free, and the stem keeps as much of
// 「which file this is」 as the cap allows, with the whole name on the anchor's `title`.
//
// The extension is only recognised when it looks like one — short, alphanumeric, after a
// dot that is not the first character. `归档.tar.gz` keeps `.gz`, `no-extension-at-all`
// and a bare `README` split to an empty tail and render exactly as before. Nothing here
// knows any particular filename: the boundary is the one the filesystem itself uses.
export function fileNameParts(name: string): readonly [string, string] {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  return /^\.[A-Za-z0-9]{1,8}$/u.test(ext) ? [name.slice(0, dot), ext] : [name, ''];
}

// The last path segment, query string dropped — a signed asset URL is otherwise 200
// characters of noise in a cell whose useful content is `合同.pdf`.
//
// A file uploaded through `EntityForm`'s picker is not a path at all: it is
// `data:application/pdf;name=%E5%90%88%E5%90%8C.pdf;base64,…`, the whole document
// inline. `new URL(...).pathname` on one of those is `application/pdf;name=…;base64,…`,
// whose last `/`-segment is 3MB of base64 — printed into a table cell, which is worse
// than the URL-as-body-copy this function exists to prevent. The `;name=` parameter the
// picker writes is the file's own name, and it is read back here.
//
// `entity-form.tsx` carries the same two branches, for the label on its own control. The
// two are deliberately not imported across the package boundary: the fragment ships
// against whatever template version an app was scaffolded with, and a symbol that only
// exists in the newer one is a build error rather than a missing filename.
export function fileNameOf(value: string): string {
  if (value.startsWith('data:')) {
    const declared = /;name=([^;,]+)/u.exec(value)?.[1];
    if (declared) {
      try {
        return decodeURIComponent(declared);
      } catch {
        return declared;
      }
    }
    const subtype = /^data:[^/]+\/([\w.+-]+)/u.exec(value)?.[1];
    return subtype ? `${UNNAMED_FILE}.${subtype.split('+')[0]}` : UNNAMED_FILE;
  }
  try {
    const path = new URL(value, 'https://example.invalid').pathname;
    const name = decodeURIComponent(path.split('/').filter(Boolean).pop() ?? '');
    return name || value;
  } catch {
    return value.split('/').filter(Boolean).pop() ?? value;
  }
}
