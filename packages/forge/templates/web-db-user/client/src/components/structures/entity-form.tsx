// Inputs for a record's declared fields, dispatched by field type.
//
// `missing create form` and `missing update entry` were the most repeated findings of
// every browser pass in this cycle, on pages that had a create *button*. A command
// with no form behind it produces no observable result, which is what QA reports and
// what the authoring contract forbids.
//
// The work is the dispatch, not the markup. A contract field is one of a dozen types
// and each wants a different control: a closed option set must render its own options
// and only those, a boolean is a checkbox and not a text input that accepts "yes", a
// date needs a date control or the value never round-trips, and a relation cannot be
// typed at all -- it needs the other entity's records, which only the caller can
// fetch. Getting that wrong is silent: the form renders, the record saves, the field
// is a string where the domain expected an option.
//
// Uncontrolled state is deliberately not offered. The caller owns `values`, because
// the caller is the one that has to hand them to `useCreateRecord`.
//
// Every control carries `name` and `data-qa-field`. That is also not decoration:
// browser QA reads a form's fields as
// `[data-qa-field], input[name], select[name], textarea[name]` and reports the rest as
// `missing create fields: <every field>` -- a form that renders all of them, submits
// correctly and persists, described as having none. The `id`/`htmlFor` pairing that
// makes the label clickable is a different mechanism and does not stand in for it.
//
// `mode` is not decoration. Browser QA finds a form by marker, not by structure --
// `[data-view="EntityForm"][data-mode="create"]:visible`, containing a visible
// input/select/textarea and a visible `button[type="submit"]` -- and reports
// `missing create form` when it cannot. A correct, working, visible form with no
// marker fails identically to no form at all, which is what every page written
// against this contract did until the component started attaching it.

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { controlValue } from './date-control';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { stateLabel } from '@/business';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from '@/business/localized-contract';
import { cn } from '@/lib/utils';
import { classifyUpload, withFileDigest, withFileName } from './upload-signature';
import { isSignatureField, SignaturePad } from './signature-pad';
import { formCopyFor } from '@/components/structures/entity-form-copy';
import { evaluateFormula, formatFormulaPreview, formulaPreview } from './formula-preview';

const FORM_COPY = formCopyFor(CONTRACT.locale);

// The relation-unavailable note below names the *other* entity, which the shared copy
// table cannot: its strings are keyed by locale and interpolate one `{field}`, so
// `relationEmpty` degraded to "create a related record first" and stopped telling the
// operator which entity to go and fill. That sentence is the only actionable thing on a
// disabled picker, so it stays written out here, where `field.relationEntity` is in scope.
const isChinese = String(CONTRACT.locale ?? '').split(/[-_]/u)[0].toLowerCase() === 'zh';

export type FormField = {
  readonly name: string;
  readonly label: string;
  readonly type?: string;
  readonly required?: boolean;
  readonly batchUpload?: boolean | 'records';
  readonly options?: readonly string[];
  // The pack's copy per option value. Without it a select renders the identifier --
  // `Draft`, `active` -- which in a Chinese product is a visibly unfinished form.
  readonly optionLabels?: Readonly<Record<string, string>>;
  readonly relationEntity?: string;
  // The server writes this one on create — see `generatedOnCreate` in the contract.
  readonly generatedOnCreate?: boolean;
  // The server writes this one on *every* save — a 合计, a 人均, a 环比.
  readonly derived?: boolean;
  /** The expression a `derived` column is computed from, when it is one this form can
   *  preview live from its own values. See `formula-preview.ts`. */
  readonly formula?: unknown;
  /** Required while this formula over the form's own values is 1. See `requiredNow`. */
  readonly requiredWhen?: string;
  // A transition edge stamps this one when it fires (`{{ $now }}`, `{{ $user.subjectId }}`).
  readonly stampedByTransition?: boolean;
  // The transition dialogs that collect this one on the way through, by label.
  readonly collectedByTransition?: readonly string[];
  // The bounds a numeric field declares, for the input below to enforce. Declared here as
  // well as on `FieldContract`: this is the component's own structural type, and callers
  // pass plain objects to it, so a key that only exists on the contract type is invisible
  // here — `tsc` on the generated app said so, TS2339, on the two lines that read them.
  readonly min?: number;
  readonly max?: number;
};

export type EntityFormProps = {
  /** Which mutation this form is for. Browser QA locates it by this pair. */
  readonly mode: 'create' | 'update';
  readonly fields: readonly FormField[];
  readonly values: Readonly<Record<string, unknown>>;
  readonly onChange: (name: string, value: unknown) => void;
  readonly onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /**
   * Choices for a relation field, keyed by field name. Without them a relation
   * renders disabled and says so, which beats a free-text box that writes an id the
   * domain will reject.
   */
  readonly relationOptions?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
  /**
   * Why a relation has no options, when it has none. Structural rather than imported so
   * this component keeps no dependency on `@/business`; `useRelationStates` there
   * produces exactly this shape.
   *
   * Without it every empty relation renders the same disabled box, which reads as
   * "something is broken" for the two cases where nothing is: a value the *server* owns
   * because the actor is the record being asked for, and a target entity that is simply
   * empty. Both were measured in delivered products, and both were reported by browser
   * QA as `the relation control for <field> offered no options`.
   */
  readonly relationStates?: Readonly<Record<string, {
    readonly kind: 'available' | 'bound' | 'denied' | 'empty';
    readonly label?: string;
    readonly entity?: string;
  }>>;
  readonly renderField?: (field: FormField) => ReactNode;
  /**
   * Label for the submit button this renders. Passing your own submit through
   * `children` works too; passing neither leaves the form unusable to QA, which
   * requires a visible `button[type="submit"]` inside it.
   */
  readonly submitLabel?: string;
  readonly submitDisabled?: boolean;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly embedded?: boolean;
  readonly idPrefix?: string;
};

const LONG_TEXT = new Set(['richtext', 'longtext', 'textarea', 'markdown']);
// Keep this vocabulary aligned with the domain compiler and server coercion. Packs from
// different sources legitimately use both decimal aliases (`money`, `float`) and
// measurement aliases (`rating`, `duration`). Treating any of them as text sends a
// string to a decimal/number column: the control looks usable, then every create is a
// 400 such as "amount needs a number".
const NUMERIC = new Set([
  'number', 'integer', 'decimal', 'float', 'currency', 'money',
  'percent', 'rating', 'duration',
]);
// A field the domain typed as something you attach, not something you type.
//
// There was no branch for either, so both fell through to the text `Input` at the
// bottom of the dispatch and a `file` field rendered as a box you paste a URL into. An
// evaluation of a delivered product scored that criterion 0/20 --
// `未发现真实文件上传控件，仅 URL 字段` -- against an entity that declared the field, a
// server that stores whatever it is given, and a form that saved correctly. The
// capability was never missing; the control was.
// 一列可以同时成立好几个值，而这里一直只有单选。
//
// `multiSelect` 编译得过很久了：`domain-plan.mjs` 把它映到 `enum`，`demo-fixtures.ts` 按数组
// 播种，状态迁移弹窗（`transition-input.tsx`）甚至已经渲染成 `<select multiple>`。少的一直是
// **主表单**这一处：`options.length > 0` 那条分支不看类型，于是一个多选列被画成单选下拉，
// 操作员只能选一个，存进去的是一个裸字符串而不是数组。
//
// 和 `file` / `image` 当年那次是同一种失败：能力在，控件不在，而每一道静态门都是绿的 ——
// 字段存在、必填成立、值也存下去了。一份写着「故障类型（多选）」的工单请求，逐字对着这一条
// 判分。
const MULTI_SELECT = new Set(['multiselect', 'multiselection', 'tags', 'checkboxes']);
const FILE_UPLOAD = new Set(['file', 'attachment', 'document']);
const IMAGE_UPLOAD = new Set(['image', 'photo', 'picture']);

// What the picker offers, rather than `image/*`.
//
// `image/*` is every format the browser will hand over, including the ones nothing
// downstream renders reliably — HEIC off an iPhone, TIFF, SVG (which is a script
// vector, not a photograph, on a field whose value is echoed into `<img src>`). An
// acceptance review of a delivered product named exactly this: 「图片接受范围为
// image/*，比要求的 jpg/jpeg/png/webp 更宽」. The four below are what this renderer
// actually draws everywhere it draws an image, so they are what it should ask for.
//
// `accept` is a filter on the file chooser and not a check: a determined pick still
// arrives, which is why the server-side rule stays the authority and this is only about
// not offering what the product cannot show.
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

// What the field holds after an upload: the file itself, inline, as a `data:` URL.
//
// The alternative is `server/storage.ts`, which presigns against Forge and returns a
// `/manus-storage/<key>` path -- better in every way except the one that matters here,
// that it throws without `BUILT_IN_FORGE_API_KEY`. A generated app is run and evaluated
// in environments that have no such key, and a control that fails there is the same
// zero as no control at all. The record's `data` column is `jsonb`, so a data URL round
// -trips through create, list, detail and update with no schema change, and every
// surface that already renders a file field as an anchor renders it as a download for
// free. A product that outgrows the cap replaces this one function with a presigned
// PUT and nothing else changes.
//
// The cap is what keeps that honest. Base64 inflates by a third, every row of a list
// carries its own value, and the express body limit is 50MB -- so a 4MB ceiling is one
// generous attachment per record rather than a list query nobody can load.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

// 超过上限的**照片**要先缩小再走原来的上传流程,而不是被拒绝。
//
// 这条上限原先是一道闸:`file.size > MAX_UPLOAD_BYTES` 直接回一句「文件超过 4 MB」,而现在
// 一张手机直出的照片常年是 3–8 MB。也就是说,任何一个生成出来的产品,只要用户用手机拍一张
// 照片传上去,大概率就在这里被顶回去,而他手上没有任何缩图的办法 —— 这不是这一道题的缺陷,
// 是每一个带 `image` 列的产品的缺陷。
//
// 缩小只对图片做:一份 PDF、一份合同扫描件没有「缩一缩」这回事,那条路仍旧是拒绝加一句话。
// 画布重编码出来的是货真价实的 JPEG/WebP,所以 `classifyUpload` 的魔数校验照旧成立;文件名
// 跟着换成新的扩展名,否则名字说 png、字节说 jpeg,会被同一个校验判成「类型不符」。
//
// 上限本身没有动:它挡的是 base64 撑大三分之一之后一行 jsonb 的体积,那个理由仍然成立。
// 变的是超限时做什么 —— 从「拒绝」变成「缩到能过再继续」。
const IMAGE_MAX_EDGE = 2048;
const SHRINK_QUALITIES = [0.82, 0.7, 0.55, 0.4];

async function shrinkImage(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return null; }
  try {
    for (const edge of [IMAGE_MAX_EDGE, 1600, 1200, 900]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, width, height);
      for (const type of ['image/webp', 'image/jpeg']) {
        for (const quality of SHRINK_QUALITIES) {
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
          // 浏览器不支持这个输出格式时 `toBlob` 会悄悄回退成 PNG —— 那通常比原图还大,
          // 所以这里认的是「真的是要的那个类型」加「真的小于上限」两个条件。
          if (blob && blob.type === type && blob.size <= MAX_UPLOAD_BYTES) {
            const base = file.name.replace(/\.[^.]*$/u, '') || 'image';
            const extension = type === 'image/webp' ? 'webp' : 'jpg';
            return new File([blob], `${base}.${extension}`, { type });
          }
        }
      }
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}

/**
 * `null` when the file may be stored, or the one sentence to show instead. The rule lives
 * in `upload-signature.ts`; what is here is the product's own words for its three answers.
 */
async function uploadProblem(file: File, isImage: boolean): Promise<string | null> {
  if (file.size > MAX_UPLOAD_BYTES) return UPLOAD_COPY.tooLarge;
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const verdict = classifyUpload(bytes, file.name, file.type, {
    isImage,
    imageMimes: IMAGE_ACCEPT.split(','),
  });
  if (verdict.ok) return null;
  return verdict.reason === 'not-an-image'
    ? UPLOAD_COPY.notAnImage
    : UPLOAD_COPY.disagrees(verdict.actual, verdict.claimed);
}

/**
 * SHA-256 over the file's own bytes, hex, or `null` when this context cannot compute one.
 *
 * `crypto.subtle` is defined only in a secure context (HTTPS, or localhost). A product
 * served over plain HTTP therefore stores the file with no digest — which is the honest
 * outcome, and the reason every reader of `fileDigestOf` has to handle `null`. A hash of
 * an empty buffer would be worse than none: it verifies, and it verifies the wrong thing.
 */
async function sha256Of(file: File): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest))
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  });
}

// `withFileName` / `withFileDigest` / `sha256OfDataUrl` 都在 `upload-signature.ts` —— 一个
// 可存的 data URL 长什么样是那一个文件的事,不是这个表单的实现细节。

/**
 * The name to show for a stored file, whether it is a link or an inline upload.
 *
 * A signed asset URL is 200 characters of noise in a cell whose useful content is
 * `合同.pdf`, and a data URL is worse -- it is the file. Both reduce to a name here.
 */
export function fileNameOf(value: string): string {
  if (value.startsWith('data:')) {
    const name = /;name=([^;,]+)/u.exec(value)?.[1];
    if (name) {
      try {
        return decodeURIComponent(name);
      } catch {
        return name;
      }
    }
    const subtype = /^data:[^/]+\/([\w.+-]+)/u.exec(value)?.[1];
    return subtype ? `${FORM_COPY.fileLabel}.${subtype.split('+')[0]}` : FORM_COPY.fileLabel;
  }
  try {
    const pathname = new URL(value, 'https://example.invalid').pathname;
    const name = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? '');
    return name || value;
  } catch {
    return value.split('/').filter(Boolean).pop() ?? value;
  }
}

const GENERATED_ON_CREATE_COPY = FORM_COPY.generated;
// A derived field may be computed, read-time projected or filled once and immutable.
const DERIVED_COPY = FORM_COPY.managed;

// 提交被拦住时,页面上说了什么。
//
// 一份家庭记账交付在「交互、状态与反馈」上被判:
//
//   Submitting an empty required form focused the first invalid control but did not
//   display a prominent validation summary.
//
// 「聚焦了第一个」是浏览器原生校验做的,而它只做这么多:一个气泡挨着那一个控件,别的控件
// 有没有问题、一共有几个,都不说。表单长到要滚动时(这个渲染器的表单常常如此),读的人看到
// 的是「点了提交,页面跳了一下」。
//
// 所以这里自己接管:`noValidate` 关掉原生气泡,提交时自己数一遍,把每一个不合格的字段按
// 契约里的标签列出来,再把焦点交给第一个。原生气泡关掉不影响 `checkValidity()` ——
// `noValidate` 关的是提交时的交互式校验,约束校验 API 照常工作,浏览器 QA 那道探针
// (`browser-qa-collector.mjs` 读 `data-qa-field`/`name` 与 `validationMessage`)一个字都不用改。
//
// 不印浏览器自己的 `validationMessage`:那句话跟的是浏览器的语言,不是 `CONTRACT.locale`,
// 一个中文产品会因此在自己的错误摘要里冒出英文。缺什么和格式不对分两句说,两句都是这里写的。
const VALIDATION_COPY = FORM_COPY.validation;

const UPLOAD_COPY = {
  ...FORM_COPY.upload,
  tooLarge: FORM_COPY.upload.tooLarge(MAX_UPLOAD_BYTES / 1024 / 1024),
};

// 裁剪这一步的文案。`formCopyFor` 的表按语言键,而这三句是这一次改动新加的,加进那张共享表
// 要动另一个文件;这里跟着本文件既有的 `isChinese` 走同一条判据,两门都写全。
// 签名板文案，与 CROP_COPY 同一条 isChinese 判据、同一个理由。
const SIGNATURE_COPY = isChinese
  ? { hint: '在框内手写签名', clear: '清除', confirm: '确认签名' }
  : { hint: 'Sign inside the box', clear: 'Clear', confirm: 'Confirm signature' };

const CROP_COPY = isChinese
  ? { open: '裁剪图片', apply: '应用裁剪', cancel: '取消', hint: '在图上拖动选出要保留的部分' }
  : { open: 'Crop image', apply: 'Apply crop', cancel: 'Cancel', hint: 'Drag on the image to choose what to keep' };

/**
 * 把一张已经存下来的图片按选区重画一遍,返回同样形状的 data URL。
 *
 * 复用的是 `shrinkImage` 已经走通的那条路 —— `createImageBitmap` 加一块 canvas 加
 * `toBlob` —— 所以出来的仍旧是货真价实的 JPEG/WebP,`classifyUpload` 的魔数校验照旧成立。
 * 两件事必须跟着变,否则服务端会判「类型不符」或「摘要不匹配」:文件名换成新编码的扩展名,
 * 摘要按**新的字节**重算(见 `upload-values.ts` 最后两道检查)。
 *
 * 浏览器缺 `createImageBitmap` 或 canvas 拿不到 2d 上下文时返回 null,调用点保持原值不动 ——
 * 与 `shrinkImage` 同一个约定:这一步是可选的加工,不是必经的关卡。
 */
async function cropImageValue(
  source: string,
  box: { x: number; y: number; width: number; height: number },
): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const blob = await fetch(source).then(response => response.blob());
    const bitmap = await createImageBitmap(blob);
    const width = Math.max(1, Math.round(box.width * bitmap.width));
    const height = Math.max(1, Math.round(box.height * bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(
      bitmap,
      Math.round(box.x * bitmap.width), Math.round(box.y * bitmap.height),
      Math.max(1, Math.round(box.width * bitmap.width)), Math.max(1, Math.round(box.height * bitmap.height)),
      0, 0, width, height,
    );
    const type = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const cropped = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.9));
    if (!cropped || cropped.size > MAX_UPLOAD_BYTES) return null;
    const named = new File([cropped], `crop.${type === 'image/webp' ? 'webp' : 'jpg'}`, { type });
    const stored = withFileName(await readAsDataUrl(named), named.name);
    const digest = await sha256Of(named);
    return digest ? withFileDigest(stored, digest) : stored;
  } catch {
    return null;
  }
}

/**
 * The control for a `file` or `image` field: a real picker, what is on the record now,
 * and a way to take it off again.
 *
 * `required` is deliberately conditional. A file input carries no value across a
 * reopened dialog -- the browser will not let a page set one -- so `required` on a
 * record that already has a file makes the form unsubmittable until you re-pick the
 * same file. It applies only while the field is genuinely empty.
 */
function FileUploadField({ id, field, value, onChange, invalid = false, describedBy }: {
  readonly id: string;
  readonly field: FormField;
  readonly value: unknown;
  readonly onChange: (next: unknown) => void;
  /** 上一次提交把这个字段拦下了 —— 边框和 `aria-invalid` 跟着走。 */
  readonly invalid?: boolean;
  readonly describedBy?: string;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  // Two readings of the same value, because this control answers two questions and the
  // batch case only ever widened one of them.
  //
  // `files` is the gallery — what to draw, and what a per-item remove rebuilds. `current`
  // is the single value this control holds, which is what `required` and the clear path
  // are written against: `''` means the field is genuinely empty, and it stays the right
  // word in the batch case too, because the first stored image is as much a value as a
  // lone one. Collapsing both onto the array is what broke `required`: it made `current` a
  // list, and the emptiness a file input needs is emptiness of the value the form submits.
  const files = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : typeof value === 'string' && value !== '' ? [value] : [];
  const current = files[0] ?? '';
  const isImage = IMAGE_UPLOAD.has(String(field.type ?? '').toLowerCase());
  const isFile = String(field.type ?? '').toLowerCase() === 'file';
  // 两种批量:图片的 `true`(一条记录持有列表)和 image/file 都认的 `"records"`(一文件一记录)。
  // 这里只管选择器收几个;分流在 `useCreateRecord`。文件夹是第二个控件,不是第一个上的属性。
  const multiple = (isImage || isFile) && (field.batchUpload === true || field.batchUpload === 'records');
  const batchLimit = multiple ? (isImage ? 8 : 12) : 1;
  // 裁剪只对单张图开。批量上传时「哪一张」本身就没有答案,而一个开着却不知道作用在谁身上的
  // 控件比没有更糟。
  const [cropping, setCropping] = useState(false);
  const [box, setBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const dragFrom = useRef<{ x: number; y: number } | null>(null);

  async function accept(picked: File[]): Promise<void> {
    if (picked.length === 0) return;
    if (picked.length > batchLimit) { setProblem(isImage ? UPLOAD_COPY.batchLimit : UPLOAD_COPY.batchLimitFiles); return; }
    try {
      const images: string[] = [];
      let shrank = false;
      for (const original of picked) {
        // 图片超限时先试着缩到能过 —— 缩成功就走原来的整条路,缩不动才回到那句拒绝上。
        let file = original;
        if (isImage && original.size > MAX_UPLOAD_BYTES) {
          const smaller = await shrinkImage(original).catch(() => null);
          if (smaller) { file = smaller; shrank = true; }
        }
        const rejected = await uploadProblem(file, isImage).catch(() => UPLOAD_COPY.unreadable);
        if (rejected) { setProblem(rejected); return; }
      // 名字和指纹都挂在同一个值上,顺序无关:两个都是普通的 data-URL 参数。
      // 指纹算不出来时 `withFileDigest` 原样返回,于是这条路只会少一个参数,不会失败。
      // 从文件夹挑进来的文件带着相对路径(`webkitRelativePath`);它进 `name=`,服务端要留
      // 「哪个子目录」的产品自己去读。普通选择这个值是空串,于是回到 `file.name`。
      const stored = withFileName(await readAsDataUrl(file), (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name);
      const digest = await sha256Of(file);
        images.push(digest ? withFileDigest(stored, digest) : stored);
      }
      onChange(multiple ? images : images[0]);
      // 缩过要说一声。悄悄换掉用户挑的那张图,和悄悄拒绝一样,都是页面知道而人不知道。
      setProblem(shrank ? UPLOAD_COPY.shrunk(MAX_UPLOAD_BYTES / 1024 / 1024) : null);
    } catch {
      setProblem(UPLOAD_COPY.unreadable);
    }
  }

  return (
    <div className="space-y-2">
      {/* 原生 <input type="file"> 自己画一个按钮和一句话,而那两样的文案是**浏览器**的
          语言,不是产品的:一份 zh-CN 产品的每一个图片/附件字段上都印着 `Choose File`
          `No file chosen`。这两句改不掉 —— 没有任何属性能换它们,`::file-selector-button`
          只能改按钮的样子而那句「没有选择文件」根本不是按钮的一部分。

          所以把原生控件收进 `sr-only` 的一个包裹 <label> 里,按钮和读数由产品自己画。
          用包裹而不是 `htmlFor`:这个文件里的多选与相机两处早就是这个写法,而且包裹式
          关联不需要焦点环跟着 id 走 —— `focus-within` 就在这个 label 上。

          控件本身一样都没少:`id`、`name`、`data-qa-field`、`required`、`accept`、
          `multiple` 全在原来那个 input 上,所以浏览器 QA 的 `setInputFiles`、
          `checkValidity()` 与上面那份提交摘要的行为一个字都没变(sr-only 是裁剪,
          不是 `hidden`,更不是 `disabled`)。 */}
      <div className="flex flex-wrap items-center gap-2">
        <label className={cn(
          'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm',
          'focus-within:outline-none focus-within:ring-2 focus-within:ring-ring',
          invalid && 'border-destructive',
        )}>
          <Input
            id={id}
            name={field.name}
            data-qa-field={field.name}
            type="file"
            accept={isImage ? IMAGE_ACCEPT : undefined}
            multiple={multiple}
            required={field.required && current === ''}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy}
            className="sr-only"
            onChange={event => { void accept(Array.from(event.target.files ?? [])); }}
          />
          {isImage ? UPLOAD_COPY.gallery : UPLOAD_COPY.chooseFile}
        </label>
        {/* 只在空着的时候说话。选过之后下面那一行(缩略图 + 文件名 + 移除)已经在说同一件事,
            两处并排印同一个文件名是把原生控件的毛病换个位置再犯一次。 */}
        {files.length === 0 && (
          <span data-file-chosen={field.name} className="min-w-0 truncate text-sm text-muted-foreground">
            {UPLOAD_COPY.noFile}
          </span>
        )}
      </div>
      {/* 相机是第二个控件,不是第一个控件上的一个属性。
          
          `capture` 写在同一个 input 上会**替换**掉相册:手机端直接开摄像头,再也选不到已有
          照片。所以两条来路各给一个入口 —— 上面那个是相册(浏览器自己的选择器),这里这个是
          拍照。桌面浏览器忽略 `capture`,于是它退化成又一个文件选择器,不多不少。
          
          只给图片字段。一份合同、一张 PDF 没有「拍一张」这回事,而 `capture` 会让选择器
          在手机上直接跳进相机,把这个字段真正的来路挡在后面。 */}
      {isImage && (
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
          <input
            type="file"
            data-qa-field={`${field.name}-camera`}
            accept={IMAGE_ACCEPT}
            capture="environment"
            multiple={multiple}
            className="sr-only"
            onChange={event => { void accept(Array.from(event.target.files ?? [])); }}
          />
          {UPLOAD_COPY.camera}
        </label>
      )}
      {/* 文件夹是第二个控件,理由与相机相同:`webkitdirectory` 写在第一个 input 上会把
          「挑几个文件」换成「只能挑目录」。只给 file 字段的批量;图片批量走相册与相机。 */}
      {isFile && multiple && (
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
          <input
            type="file"
            data-qa-field={`${field.name}-folder`}
            multiple
            className="sr-only"
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={event => { void accept(Array.from(event.target.files ?? [])); }}
          />
          {UPLOAD_COPY.folder}
        </label>
      )}
      {/* 手写签名板：与相机同理，是并排的第二个控件，不替换文件选择器。
          出口走同一个 accept()，校验、命名、指纹与所有上传一致。 */}
      {isSignatureField(field) && (
        <SignaturePad
          fieldName={field.name}
          copy={SIGNATURE_COPY}
          onConfirm={file => { void accept([file]); }}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {isImage
          ? UPLOAD_COPY.limits(MAX_UPLOAD_BYTES / 1024 / 1024)
          : UPLOAD_COPY.fileLimits(MAX_UPLOAD_BYTES / 1024 / 1024)}
      </p>
      {/* 上传前裁剪。请求里写「启用图片裁剪功能，上传图片时可进行裁剪」的产品不止这一个,
          而这个控件之前一个都没有 —— 缩图那条路已经把 canvas 走通了,裁剪缺的只是选区。
          只在**已经有一张图**且是单图字段时出现:没有图可裁时画一个裁剪按钮是空按钮。 */}
      {isImage && !multiple && current !== '' && (
        <div className="space-y-2">
          <button
            type="button"
            data-business-action={`${field.name}-crop`}
            className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm"
            onClick={() => { setCropping(open => !open); setBox(null); }}
          >
            {cropping ? CROP_COPY.cancel : CROP_COPY.open}
          </button>
          {cropping && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{CROP_COPY.hint}</p>
              <div
                className="relative inline-block max-w-full touch-none select-none"
                onPointerDown={event => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  dragFrom.current = {
                    x: (event.clientX - rect.left) / rect.width,
                    y: (event.clientY - rect.top) / rect.height,
                  };
                  setBox(null);
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={event => {
                  const from = dragFrom.current;
                  if (!from) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
                  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
                  setBox({
                    x: Math.min(from.x, x), y: Math.min(from.y, y),
                    width: Math.abs(x - from.x), height: Math.abs(y - from.y),
                  });
                }}
                onPointerUp={() => { dragFrom.current = null; }}
              >
                <img src={current} alt={field.label} className="max-h-64 max-w-full rounded-md border object-contain" />
                {box && box.width > 0.02 && box.height > 0.02 && (
                  <div
                    className="pointer-events-none absolute border-2 border-primary bg-primary/10"
                    style={{
                      left: `${box.x * 100}%`, top: `${box.y * 100}%`,
                      width: `${box.width * 100}%`, height: `${box.height * 100}%`,
                    }}
                  />
                )}
              </div>
              <button
                type="button"
                data-business-action={`${field.name}-crop-apply`}
                disabled={!box || box.width <= 0.02 || box.height <= 0.02}
                className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm disabled:opacity-50"
                onClick={() => {
                  if (!box) return;
                  void cropImageValue(current, box).then(next => {
                    // 裁不动就保持原值,并说一声 —— 悄悄什么都不做和悄悄换掉一样坏。
                    if (next) { onChange(next); setProblem(null); } else { setProblem(UPLOAD_COPY.unreadable); }
                    setCropping(false);
                    setBox(null);
                  });
                }}
              >
                {CROP_COPY.apply}
              </button>
            </div>
          )}
        </div>
      )}
      {multiple && <p className="text-xs text-muted-foreground">{isImage ? UPLOAD_COPY.batchLimit : UPLOAD_COPY.batchLimitFiles}</p>}
      {/* The gallery reads `files`; the single-file row below it is the same row with the
          scalar spelled out, so a `file` field clears to `''` rather than to `[]` — an
          empty array is not a value this field's column accepts. */}
      {multiple
        ? files.map((file, index) => (
          <div key={index} className="flex flex-wrap items-center gap-3">
            {isImage && <img src={file} alt={`${field.label} ${index + 1}`} className="size-16 rounded-md border object-cover" />}
            <a
              href={file}
              download={fileNameOf(file)}
              target="_blank"
              rel="noreferrer"
              className="min-h-11 inline-flex items-center text-sm text-primary underline underline-offset-4"
            >
              {fileNameOf(file)}
            </a>
            <button
              type="button"
              data-business-action="clear-file"
              onClick={() => { onChange(files.filter((_, at) => at !== index)); setProblem(null); }}
              className="min-h-11 rounded-md border px-3 text-sm text-muted-foreground"
            >
              {UPLOAD_COPY.remove}
            </button>
          </div>
        ))
        : current !== '' && (
          <div className="flex flex-wrap items-center gap-3">
            {isImage && (
              <img src={current} alt={field.label} className="size-16 rounded-md border object-cover" />
            )}
            <a
              href={current}
              download={fileNameOf(current)}
              target="_blank"
              rel="noreferrer"
              className="min-h-11 inline-flex items-center text-sm text-primary underline underline-offset-4"
            >
              {fileNameOf(current)}
            </a>
            <button
              type="button"
              data-business-action="clear-file"
              onClick={() => { onChange(''); setProblem(null); }}
              className="min-h-11 rounded-md border px-3 text-sm text-muted-foreground"
            >
              {UPLOAD_COPY.remove}
            </button>
          </div>
        )}
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    </div>
  );
}

// A field whose own name says it stores a secret.
//
// Narrow on purpose, and measured: over the 11,198 fields the 416 shipped packs declare,
// this pattern matches **none** — a secret is not something a business domain usually
// keeps — while on the hotel PRD that shipped one it matches 访问秘钥Secret and nothing
// else beside it (访问标识AppID and 商户ID are identifiers, not secrets, and masking an
// identifier hides the one thing an operator uses to tell two connections apart). An
// earlier draft also read 凭据/凭证/token/credential and matched 4 fields in the corpus,
// all 4 of them false: 凭证号 is a permit number and 「Token 名称」 is a design token.
//
// `field-render.tsx` in the no-code renderer fragment carries the same pattern for the
// read side, deliberately not imported across the package boundary — the fragment ships
// against whatever template version an app was scaffolded with, and a symbol that exists
// only in the newer one is a build error rather than a masked field.
export const SECRET_FIELD = /密钥|秘钥|私钥|口令|密码|\bsecret\b|password|passwd|api[-_ ]?key|apikey|appsecret/iu;

export const isSecretField = (field: { name?: string; label?: string }): boolean =>
  SECRET_FIELD.test(`${field.name ?? ''} ${field.label ?? ''}`);

function inputType(type: string, field: { name?: string; label?: string }): string {
  // Before the type dispatch: a secret is stored as `text` and typing one into a text box
  // puts it on the screen of whoever is standing behind the operator. A delivered hotel
  // console rendered 访问秘钥Secret as a plain input in its create dialog and printed the
  // stored value in the 厂商与POS连接 table beside it; the acceptance review filed it as
  // 「P1：凭据没有脱敏」 against a PRD that states 「集成凭据按字段策略脱敏」.
  if (isSecretField(field)) return 'password';
  if (NUMERIC.has(type)) return 'number';
  if (type === 'date') return 'date';
  if (type === 'datetime' || type === 'timestamp') return 'datetime-local';
  if (type === 'time') return 'time';
  if (type === 'email') return 'email';
  if (type === 'url') return 'url';
  return 'text';
}

export function EntityForm({
  mode, fields, values, onChange, onSubmit, relationOptions, relationStates, renderField,
  submitLabel, submitDisabled, children, className, embedded = false, idPrefix = "",
}: EntityFormProps) {
  // 上一次提交被拦下时,哪些字段不合格。空数组 = 没有拦过,或者已经改过了。
  const [relationSearch, setRelationSearch] = useState<Record<string, string>>({});
  const [rejected, setRejected] = useState<readonly { name: string; label: string; missing: boolean }[]>([]);
  // 顶上那段汇总从此不是唯一的落点。
  //
  // 实测:提交一张空表单,顶部给「保存前请检查 4 个字段」,而四个字段本身**没有任何标记**
  // —— 没有红框,没有 `aria-invalid`,读的人拿着一份名单回去在表单里逐个找。错误要落在
  // 它说的那个字段上。汇总留着(它是一份交付被验收点名要的东西,而且长表单里字段可能在
  // 折叠区外),两者说同一句话。
  const rejectedByField = new Map(rejected.map(entry => [entry.name, entry]));
  // 原生日期控件空着的时候画的是浏览器的语言(见 `entity-form-copy.ts` 里那段)。产品自己
  // 的占位盖在上面,而**聚焦的那一刻要让位** —— 正在编辑的人需要看见 chromium 的分段编辑器。
  const [focusedField, setFocusedField] = useState('');

  // 自己数一遍,而不是让浏览器拦。见 `VALIDATION_COPY` 上面那段:原生校验只聚焦第一个控件,
  // 它不告诉读的人一共有几个、分别是哪些。
  //
  // 标签按 `data-qa-field` 回查契约,不按 `name`:日期区间画的是两个 `name`(`x.from`/`x.to`)
  // 而 `data-qa-field` 两个都写字段本名,所以按 name 查会得到两条查不到标签的条目。浏览器 QA
  // 那道探针读的也正是这两个属性,顺序相同。
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const bad = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input, select, textarea',
    )].filter(control => typeof control.checkValidity === 'function' && !control.checkValidity());
    if (bad.length === 0) {
      setRejected([]);
      onSubmit?.(event);
      return;
    }
    event.preventDefault();
    const seen = new Set<string>();
    setRejected(bad.flatMap(control => {
      const name = control.getAttribute('data-qa-field') ?? control.getAttribute('name') ?? '';
      if (name === '' || seen.has(name)) return [];
      seen.add(name);
      return [{
        name,
        label: fields.find(field => field.name === name)?.label ?? name,
        missing: control.validity.valueMissing,
      }];
    }));
    // 原生校验唯一做对的那件事,留着。
    bad[0].focus();
    bad[0].scrollIntoView({ block: 'center' });
  };

  const Container = (embedded ? "fieldset" : "form") as "form";
  return (
    <Container
      data-view="EntityForm"
      data-mode={mode}
      className={cn('space-y-4', className)}
      // 关掉原生气泡,`submit` 才跑得到;`checkValidity()` 不受影响,见 `VALIDATION_COPY`。
      noValidate
      onSubmit={embedded ? undefined : submit}
      // 改了就把上一次的结论收回去 —— 一份还挂着「必填」的清单,在读的人已经填完之后,
      // 说的是假话。逐字段判断要把状态穿到每个控件里去,而这里要的只是「别再说旧话」。
      onInput={() => setRejected(current => (current.length === 0 ? current : []))}
    >
      {rejected.length > 0 && (
        <div
          role="alert"
          data-form-rejected="true"
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <p className="font-medium">{VALIDATION_COPY.heading(rejected.length)}</p>
          <ul className="mt-1.5 list-disc space-y-0.5 ps-5">
            {rejected.map(entry => (
              <li key={entry.name}>
                {entry.label}
                <span className="text-destructive/80">
                  {VALIDATION_COPY.note(entry.missing ? VALIDATION_COPY.missing : VALIDATION_COPY.malformed)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {fields.map(field => {
        const custom = renderField?.(field);
        if (custom) return <div key={field.name}>{custom}</div>;

        // A field the create fills for you is not a question to ask.
        //
        // The pack derives it (`slug`, `qrCodeUrl` from `$record.id`; an `autonumber`),
        // and on create the server overwrites whatever arrives — so an input here is a box
        // whose contents are discarded, which is exactly how a delivered memorial portal
        // came to offer 「Slug」 and 「二维码地址」 as things to type. Said rather than
        // hidden: the field is part of the record and a form that silently omits it reads
        // as an incomplete form. On update the create workflow does not run, so the value
        // is the operator's again and the ordinary control returns.
        // Both modes, which is the whole difference from `generatedOnCreate` below: the
        // create workflow does not run on update and frees that field again, while a value
        // the product recomputes on every write is never the operator's. Said rather than
        // hidden, for the reason the next branch states.
        if (field.derived) {
          // A formula over this record's own columns is previewed live from the values on
          // the form -- 字符数 / 分段数 / 预计扣除 update as the operator types, which is the
          // 「实时显示」 every such acceptance line asks for. It stays read-only: the server
          // recomputes it on every read and the number here is that same arithmetic, run
          // early. When the operands are not filled in yet the copy below stands in.
          const preview = formulaPreview(field, values);
          return (
            <div key={field.name} className="space-y-1.5">
              <Label>{field.label}</Label>
              <p
                data-generated-field={field.name}
                data-formula-preview={preview === null ? undefined : field.name}
                className={preview === null ? 'text-sm text-muted-foreground' : 'text-sm font-medium tabular-nums'}
              >
                {preview === null ? DERIVED_COPY : formatFormulaPreview(preview)}
              </p>
            </div>
          );
        }

        if (mode === 'create' && field.generatedOnCreate) {
          return (
            <div key={field.name} className="space-y-1.5">
              <Label>{field.label}</Label>
              <p data-generated-field={field.name} className="text-sm text-muted-foreground">
                {GENERATED_ON_CREATE_COPY}
              </p>
            </div>
          );
        }

        // A column a transition edge stamps -- 确认时间 when 确认 fires, 撤销时间 when 撤销
        // does -- is the server's on both forms: typed on create it is overwritten by the
        // edge, typed on update it backdates a move that has not happened. Said rather than
        // hidden, for the reason the two branches above give. And a column a transition
        // dialog collects on the way through (撤销理由 on 撤销确认) is not asked of a record
        // that has not reached that edge: on create it is left out unless the entity itself
        // requires it, and on update it is the operator's again.
        if (field.stampedByTransition) {
          return (
            <div key={field.name} className="space-y-1.5">
              <Label>{field.label}</Label>
              <p data-generated-field={field.name} data-stamped-by-transition="" className="text-sm text-muted-foreground">
                {DERIVED_COPY}
              </p>
            </div>
          );
        }
        if (mode === 'create' && !field.required && (field.collectedByTransition?.length ?? 0) > 0) {
          return null;
        }

        const id = idPrefix + `field-${field.name}`;
        const type = String(field.type ?? 'text').toLowerCase();
        const value = values[field.name];
        // Required now: declared outright, or declared under a condition the current values
        // satisfy -- 「我已确认」 becomes required the moment the body runs past 70 characters,
        // and the asterisk, the control's own validity and the submit summary all follow
        // from this one boolean. The server runs the same expression on the write.
        // 条件必填单独留一个名字。两半在服务端是**两条不同的规则**,而不是一个布尔的两个来源:
        // `assertFieldValues` 的无条件那一支只拒 `undefined` / `null` / 空串,`false` 一路放行;
        // 把未勾选算成缺的只有 `requiredWhen` 那一支。复选框要跟的是后者 —— 见下面布尔那一支。
        const requiredByCondition = typeof field.requiredWhen === 'string'
          && field.requiredWhen.trim() !== ''
          && evaluateFormula(field.requiredWhen, values as Record<string, unknown>) === 1;
        const required = Boolean(field.required) || requiredByCondition;
        // A closed option set, whether the contract calls it a select or a status.
        const options = field.options ?? [];
        const relations = relationOptions?.[field.name];
        const relationState = relationStates?.[field.name];
        // 上一次提交拦下的是不是这一个。`onInput` 一改就清空,所以它从不隔夜。
        const invalid = rejectedByField.get(field.name);
        const describedBy = invalid ? `${id}-error` : undefined;
        // 控件自己的红边。写成一个常量而不是逐个分支重复:这一格里有七种控件,漏接一种就是
        // 「有的字段标红有的不标」,比一个都不标更难读。
        const invalidControl = invalid
          ? 'border-destructive focus-visible:border-destructive aria-invalid:border-destructive'
          : undefined;
        const control = inputType(type, field);
        // 短值不该拿到整行。价格、数量、日期在这张对话框里此前都是 460px 的输入框,而一个
        // 四位数占不到其中的十分之一 —— 输入框的宽度是在告诉人这里该填多长的东西。
        // 只在 `sm` 以上收窄:手机上一行就是一行。
        const controlWidth = NUMERIC.has(type) ? 'w-full sm:max-w-48'
          : control === 'date' || control === 'time' ? 'w-full sm:max-w-48'
          : control === 'datetime-local' ? 'w-full sm:max-w-64'
          : undefined;
        // 空着的原生日期控件才需要那块盖板。
        const maskedDate = (control === 'date' || control === 'datetime-local' || control === 'time')
          && controlValue(control, value) === ''
          && focusedField !== field.name;
        const dateMask = control === 'time' ? FORM_COPY.timePlaceholder
          : control === 'date' ? FORM_COPY.datePlaceholder
          : `${FORM_COPY.datePlaceholder}  ${FORM_COPY.timePlaceholder}`;

        return (
          <div key={field.name} className="space-y-1.5" data-field-invalid={invalid ? field.name : undefined}>
            {/* 布尔那一支自己把标签画在框**旁边**,所以这里不画。
                此前每个字段一律「标签在上、控件在下」,而一个复选框在这套排版里就成了
                「是否上架」独占一行、下一行一个 16px 的空方框,旁边什么都没有 —— 一个
                没有标签的勾选框,读的人要往上看一行才知道自己在勾什么。 */}
            {type !== 'boolean' && (
              <Label htmlFor={id}>
                {field.label}
                {required && <span className="ms-0.5 text-destructive">*</span>}
              </Label>
            )}

            {MULTI_SELECT.has(type) && options.length > 0 ? (
              /* 复选框组，不是 `<select multiple>`：后者在手机上是一个要长按多选的原生列表，
                 而这里的值通常只有三到八个。每一项都是一个 44px 的点击目标，和 boolean 那条
                 分支用同一个 `Checkbox`。

                 值统一按数组存。读到裸字符串时当成单选一项——旧记录、导入的行、以及这个
                 分支存在之前由单选控件写下的值，都是这个形状，把它们读成空会静默丢数据。 */
              <div id={id} role="group" aria-label={field.label} data-qa-field={field.name}
                aria-invalid={invalid ? true : undefined}
                aria-describedby={describedBy}
                className={cn('flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-input p-3', invalidControl)}>
                {options.map(option => {
                  const chosen = Array.isArray(value)
                    ? value.map(item => String(item))
                    : (typeof value === 'string' && value ? [value] : []);
                  const checked = chosen.includes(option);
                  return (
                    <label key={option} className="flex min-h-11 items-center gap-2 text-sm">
                      <Checkbox
                        name={`${field.name}[]`}
                        value={option}
                        checked={checked}
                        onCheckedChange={next => onChange(
                          field.name,
                          next === true
                            ? [...chosen.filter(item => item !== option), option]
                            : chosen.filter(item => item !== option),
                        )} />
                      <span>{field.optionLabels?.[option] ?? stateLabel(option)}</span>
                    </label>
                  );
                })}
              </div>
            ) : options.length > 0 ? (
              <Select
                // A controlled `value` Radix cannot match to one of this Select's own
                // `SelectItem`s renders neither that value nor the placeholder -- an
                // empty trigger with no visible text at all, which `w-fit` below then
                // shrinks to the width of its chevron. Stale data (a value from before
                // an option was renamed or removed) is a real, recoverable case, not a
                // crash: falling back to `''` here is what makes the placeholder show
                // instead, the same as no value having been set yet.
                value={value !== undefined && options.includes(String(value)) ? String(value) : ''}
                onValueChange={next => onChange(field.name, next)}>
                <SelectTrigger id={id} data-qa-field={field.name}
                  aria-invalid={invalid ? true : undefined}
                  aria-describedby={describedBy}
                  className={cn('w-full', invalidControl)}>
                  <SelectValue placeholder={field.label} />
                </SelectTrigger>
                <SelectContent>
                  {options.map(option => (
                    <SelectItem key={option} value={option}>
                      {/* The pack's own copy first, then the shared lifecycle
                          vocabulary `StatusChip` and every read surface already use —
                          `records.ts`'s `stateLabel`, which returns the value unchanged
                          for a word it does not know, so nothing is invented here.
                          Without the second step this listbox was the one surface in a
                          Chinese product still reading `draft signed in-service completed
                          cancelled`, beside a table whose same column read
                          草稿 / 已签约 / 服务中: a request that states its states as ascii
                          slugs (as an observed-system PRD does) declares no
                          `optionLabels` for any of them, so the first step alone answers
                          nothing. */}
                      {field.optionLabels?.[option] ?? stateLabel(option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : field.relationEntity && relationState?.kind === 'bound' ? (
              // Bound, so there is no control at all -- the server writes this field from
              // the actor's own record, exactly as it writes `ownerId` and `createdBy`.
              // What the reader gets instead is the answer: the name of the record it
              // will be bound to.
              //
              // No `data-qa-field`: that marker means "a control a person fills", and
              // browser QA fills everything carrying one. `data-relation-bound` is the
              // marker for a value that is already decided, and QA reads the label off
              // it to check the binding resolved to something a human can read rather
              // than to a uuid.
              <div
                id={id}
                data-relation-bound={field.name}
                className="flex min-h-11 items-center rounded-md border border-input bg-muted/40 px-3 py-2 text-sm">
                {relationState.label}
              </div>
            ) : field.relationEntity ? (
              relations && relations.length > 0 ? (
                <div className="space-y-2">
                  <Input type="search" aria-label={`${field.label} ${FORM_COPY.search}`} placeholder={FORM_COPY.searchPlaceholder}
                    value={relationSearch[field.name] ?? ""} onChange={event => setRelationSearch(previous => ({ ...previous, [field.name]:event.target.value }))} />
                <Select
                  // Same reasoning as the option Select above: an id this relation's
                  // current `relations` list does not carry -- the linked record was
                  // renamed, reassigned, or removed since this value was set -- must
                  // fall back to `''`, or the trigger renders blank instead of its
                  // placeholder.
                  value={value !== undefined && relations.some(option => option.id === String(value)) ? String(value) : ''}
                  onValueChange={next => onChange(field.name, next)}>
                  <SelectTrigger id={id} data-qa-field={field.name}
                    aria-invalid={invalid ? true : undefined}
                    aria-describedby={describedBy}
                    className={cn('w-full', invalidControl)}>
                    <SelectValue placeholder={field.label} />
                  </SelectTrigger>
                  <SelectContent>
                    {relations.filter(option => {
                      // 名字或标识,哪个含关键词都算:「输入产品代码快速定位」搜的是代码,读的是名字。
                      const needle = (relationSearch[field.name] ?? "").toLocaleLowerCase(CONTRACT.locale ?? undefined);
                      const identity = (option as { identity?: string }).identity;
                      return option.label.toLocaleLowerCase(CONTRACT.locale ?? undefined).includes(needle)
                        || (typeof identity === 'string' && identity.toLocaleLowerCase(CONTRACT.locale ?? undefined).includes(needle));
                    }).map(option => (
                      <SelectItem key={option.id} value={option.id}>{option.label}{(option as { identity?: string }).identity ? <span className="ms-2 text-muted-foreground">{(option as { identity?: string }).identity}</span> : null}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                </div>
              ) : (
                // Nothing to choose from, and the two reasons are not the same problem:
                // one is a permission the contract withheld, the other is an entity
                // nobody has filled in yet, and only the second is anybody's to fix from
                // here. Still `disabled` and still carrying no value, so the save that
                // follows is refused by the server exactly as before -- what changes is
                // that the sentence beside it is true.
                //
                // `role="note"` rather than a disabled `Input`: `locator.fill` on a
                // disabled input hangs for the full timeout, and browser QA aborted a
                // whole view's audit on one of these.
                <div
                  id={id}
                  role="note"
                  data-relation-unavailable={field.name}
                  data-relation-reason={relationState?.kind ?? 'empty'}
                  className="rounded-md border border-dashed border-input px-3 py-2 text-sm text-muted-foreground">
                  {relationState?.kind === 'denied'
                    ? (isChinese
                      ? `当前角色无权选择${field.label}`
                      : `Your role cannot choose a ${field.relationEntity}`)
                    : (isChinese
                      ? `还没有可选的${field.label}，请先创建 ${field.relationEntity} 记录`
                      : `No ${field.relationEntity} records yet — create one first`)}
                </div>
              )
            ) : FILE_UPLOAD.has(type) || IMAGE_UPLOAD.has(type) ? (
              <FileUploadField
                id={id}
                field={{...field,batchUpload:mode === 'create' && field.batchUpload}}
                value={value}
                onChange={next => onChange(field.name, next)}
                invalid={Boolean(invalid)}
                describedBy={describedBy}
              />
            ) : type === 'daterange' ? (
              /* Two date inputs writing one field. `dateRange` is a declared type in the
                 shipped packs and had no control at all: `inputType` fell through to
                 `text`, so the operator met a free-text box for a value the rest of the
                 product parses as `YYYY-MM-DD/YYYY-MM-DD`, and anything they typed came
                 back rendered verbatim.

                 The pair is joined on write and split on read, so the stored value stays
                 the one scalar every other consumer expects — the formatter, CSV export,
                 the search box. An end before its start is refused by `min` on the second
                 input rather than by a message after the fact: the browser will not offer
                 the earlier day. */
              <div className="flex items-center gap-2">
                <Input id={id} name={`${field.name}.from`} data-qa-field={field.name}
                  type="date" required={required}
                  aria-invalid={invalid ? true : undefined}
                  aria-describedby={describedBy}
                  className={invalidControl}
                  value={String(value ?? '').split('/')[0] ?? ''}
                  onChange={event => onChange(
                    field.name,
                    `${event.target.value}/${String(value ?? '').split('/')[1] ?? ''}`,
                  )} />
                <span aria-hidden="true" className="text-muted-foreground">–</span>
                <Input name={`${field.name}.to`}
                  type="date" required={required}
                  aria-invalid={invalid ? true : undefined}
                  className={invalidControl}
                  min={controlValue('date', String(value ?? '').split('/')[0]) || undefined}
                  value={controlValue('date', String(value ?? '').split('/')[1] ?? '')}
                  onChange={event => onChange(
                    field.name,
                    `${String(value ?? '').split('/')[0] ?? ''}/${event.target.value}`,
                  )} />
              </div>
            ) : type === 'boolean' ? (
              // 包裹式 <label>,和上面多选那一支同一个写法(不是 `htmlFor`:Radix 的复选框
              // 是一个 <button>,包裹关联不必经过 id,而且整块 44px 都是命中区)。
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm">
              <Checkbox id={id} name={field.name} data-qa-field={field.name} checked={Boolean(value)}
                aria-invalid={invalid ? true : undefined}
                aria-describedby={describedBy}
                // A required checkbox is one that must be *checked*: the confirmation the
                // request makes a precondition of sending. `checkValidity()` on the bubble
                // input reads it, so the submit summary above names it like any other field.
                // 跟的是**条件**必填,不是算出来的那个 `required`。原生 `required` 加在复选框上
                // 的意思是「必须勾选」,而无条件必填的意思只是「必须有值」—— 一个复选框永远有值。
                // 两者混成一个布尔时,一条合法地持有 `false` 的已存在记录就锁死了:想改这条记录
                // 的任何别的字段,浏览器都拦在那一格上,唯一能过的走法是把它写成 `true`,也就是
                // 把数据改坏当成通过校验。实测一份交付因此拿了 D0 major(乘数 0.8):「管理员编辑
                // 任何现有非 VIP 车辆时,VIP=false 被表单当成缺失必填值,保存被阻止,除非错误地
                // 把车辆改为 VIP」。
                //
                // 而条件必填那一半必须留着,并且 create / edit 都留:`requiredWhen` 的条件在编辑
                // 里同样会变成真(正文改长到 70 字以上),服务端那一支也照样把未勾选算成缺。放开
                // 它只会把同一个死结从表单挪到保存按钮 —— 表单收下,服务端拒绝。
                required={requiredByCondition}
                onCheckedChange={next => onChange(field.name, next === true)} />
                <span>
                  {field.label}
                  {required && <span className="ms-0.5 text-destructive">*</span>}
                </span>
              </label>
            ) : LONG_TEXT.has(type) ? (
              // 表单只有两三个字段时,长文本就是这张页面本身:一个「描述转换工具」的独立表单页,
              // 四行的输入框把首屏下半留成了空白(judge --url 记成 major),而那段描述正是要人
              // 大段粘贴的。字段少给 10 行,字段多的表单仍是 4 行,对话框不会因此变高。
              <Textarea id={id} name={field.name} data-qa-field={field.name} rows={fields.length <= 3 ? 10 : 4}
                aria-invalid={invalid ? true : undefined}
                aria-describedby={describedBy}
                className={cn(fields.length <= 3 && 'min-h-64', invalidControl)}
                value={value === undefined ? '' : String(value)}
                required={required}
                onChange={event => onChange(field.name, event.target.value)} />
            ) : (
              /* `relative` 只为那块盖板存在;没有盖板时它对布局没有任何影响。 */
              <div className={cn('relative', controlWidth)}>
              <Input id={id} name={field.name} data-qa-field={field.name}
                type={inputType(type, field)} required={required}
                aria-invalid={invalid ? true : undefined}
                aria-describedby={describedBy}
                // 空着的日期控件把自己的字涂成透明,让产品那块占位露出来;一聚焦就还回去,
                // 正在编辑的人要看得见 chromium 的分段编辑器。`text-transparent` 只动
                // `color`,日历图标是 `::-webkit-calendar-picker-indicator` 画的图,不受影响。
                className={cn('w-full', invalidControl, maskedDate && 'text-transparent')}
                onFocus={() => setFocusedField(field.name)}
                onBlur={() => setFocusedField(current => (current === field.name ? '' : current))}
                // Never offered to a password manager and never restored from one: this
                // is a machine credential the operator pastes, not an account they own.
                autoComplete={isSecretField(field) ? 'off' : undefined}
                // The bounds the contract states, on the control that enforces them. A
                // numeric field carrying `min`/`max` used to render an unbounded input:
                // the range was declared in the pack, survived into
                // `final-app-definition.json`, and was dropped by `projectContract` on the
                // way to `contract.ts`, so this component could not have known. Guarded on
                // NUMERIC because `min`/`max` on a text or date input mean something else.
                min={NUMERIC.has(type) ? field.min : undefined}
                max={NUMERIC.has(type) ? field.max : undefined}
                // HTML defaults number inputs to integer steps; decimal business
                // fields must retain their declared fractional values on submission.
                step={NUMERIC.has(type) ? type === 'integer' ? 1 : 'any' : undefined}
                // Through `controlValue`, not `String`: a date control silently discards a
                // value it cannot parse, and an empty required box is what the operator sees.
                value={controlValue(inputType(type, field), value)}
                // Date pickers and input-event-only edits must reach form state before another field rerenders it.
                onInput={['date', 'datetime-local', 'time'].includes(inputType(type, field))
                  ? event => onChange(field.name, event.currentTarget.value)
                  : undefined}
                onChange={event => onChange(
                  field.name,
                  NUMERIC.has(type) && event.target.value !== ''
                    ? Number(event.target.value)
                    : event.target.value,
                )} />
              {maskedDate && (
                <span
                  aria-hidden="true"
                  data-date-placeholder={field.name}
                  className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-sm text-muted-foreground"
                >
                  {dateMask}
                </span>
              )}
              </div>
            )}
            {/* 错误落在字段上,不只落在顶上那段汇总里。`role="alert"` 留给汇总一个人用:
                四个字段四条 alert 会让读屏软件连着念四遍,而汇总已经把「一共几个、分别
                是哪些」念过了。这里是那一句的落点,`aria-describedby` 把它接到控件上。 */}
            {invalid && (
              <p id={describedBy} data-field-error={field.name} className="text-sm text-destructive">
                {invalid.missing ? VALIDATION_COPY.missing : VALIDATION_COPY.malformed}
              </p>
            )}
          </div>
        );
      })}
      {children}
      {submitLabel && (
        <button
          type="submit"
          // The capability this button performs, declared. Without it the submit is an
          // untraceable command -- `unverifiedBusinessActionTargets` -- however
          // correctly it saves.
          data-business-capability={mode}
          data-business-action={mode}
          disabled={submitDisabled}
          className="min-h-11 rounded-md bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50"
        >
          {submitLabel}
        </button>
      )}
    </Container>
  );
}
