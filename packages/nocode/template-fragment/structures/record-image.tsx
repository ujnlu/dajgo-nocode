// One record's own photograph, for the surfaces that show records one at a time.
//
// `toc-landing-view.tsx` has its own `RecordImage`, and the two are deliberately not
// the same component: that one answers "give this *section* a picture" and takes the
// first record that has one, because a landing section illustrates an entity. This one
// answers "show *this row's* picture", which is a different question — a list where
// every row shows the same photograph would be worse than a list with none.
//
// Until this existed, exactly one of the eight structures could render an image at all
// (`grep -c '<img'` across this directory: toc-landing 5, everything else 0). That made
// the quality of photo selection almost irrelevant: a perfectly chosen picture had
// nowhere to appear outside the ToC home page. Placing images is the cheaper half of
// the problem and it was the missing one.
import { useState, type ReactNode } from 'react';
import { Image as ImageMark } from 'lucide-react';
import { readableEntityFields } from '@/business';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { FOCUS_RING, SURFACE_RADIUS } from './design-system';
import { LOCALE_TAG, pick } from './copy';
import { safeHref } from './safe-href';
import { isSignatureField } from './signature-pad';
import { videoEmbedSrc } from './video-embed';

// The one string in this file that never went through `pick`.
//
// An iframe's `title` is what a screen reader announces the frame as, and what a browser
// shows when the embed will not load — so a Portuguese memorial announced its homenagem
// video in Chinese, to the readers least able to route around it. Every other string in
// the shared renderer is a variant map; this one was a bare literal, which is why the
// locale sweep that found the rest walked past it.
const VIDEO_FRAME_TITLE = pick({ in: 'Video', zh: '视频', 'zh-TW': '視頻', pt: 'Vídeo', ru: 'Видео', en: 'Video', pl: 'Wideo', fr: 'Vidéo', de: 'Video', it: 'Video', es: 'Vídeo', ja: '動画', ar: 'فيديو', ko: '동영상', tr: 'Video' });

// Contract lookup, not a hook — so a caller can decide *whether* to render a media
// column at all from inside a loop, before committing to the component below.
//
// A signature is not the record's photograph. `isSignatureField` types it as an image so
// the form draws a pad, and this lookup then handed it to every thumbnail column: a user
// directory whose only `image` was 签名 drew a broken-picture glyph beside all ten names,
// and the fixtures gate demanded a photograph be seeded into a column only a person can
// sign. A pad is captured, never seeded, and it is not what a row's picture slot is for.
export function imageFieldOf(
  entity: string, readableFields: true | readonly string[] = true,
): string | null {
  const found = readableEntityFields(entity, readableFields)
    .find(field => ['image', 'photo', 'picture'].includes(String(field.type ?? '').toLowerCase())
      && !isSignatureField(field));
  return found?.name ?? null;
}

// Explicit field framing also applies when a surface only holds the field name.
export function imageFitOf(entity: string, field: string): 'contain' | 'cover' {
  return readableEntityFields(entity, true).find(item => item.name === field)?.imageFit === 'contain'
    ? 'contain' : 'cover';
}

// What a reserved media box holds when this record has no photograph in it.
//
// The box is reserved per *entity*, not per record — a catalogue whose cards each chose
// whether to draw a picture is a row of different heights with the titles on different
// baselines, which `toc-landing-view.tsx` says outright beside its own band. So every
// surface that draws photographs already had a shape for "this one is empty", and every
// one of them drew it as a bare `bg-muted` rectangle: four call sites, four blank blocks.
//
// Measured on a generated coffee product: create one bean through the product's own form
// without picking a photograph, and its catalogue card opens with a 253×190 empty grey
// area above the name, indistinguishable at a glance from a picture that failed to load.
// The record is fine, the page is fine, and the first thing a reader sees is what a
// broken image looks like. Reserving the space is right; leaving it blank is what makes
// it read as a fault rather than as an absence — a placeholder has to say *placeholder*.
//
// `aria-hidden`, and the glyph carries no label: the fact this record has no photograph
// is not a fact a screen reader needs read to it, and the surfaces here all name the
// record in text beside the box.
export function NoPhoto({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('flex items-center justify-center bg-muted text-muted-foreground/60', className)}
    >
      {/* `max-*` in percentages, not a size per call site. The same component fills a
          32px dashboard bullet and a 253px catalogue card, and a glyph picked for one is
          either invisible or the whole box in the other. The cap resolves against a box
          whose height is always definite here (an aspect ratio or an explicit `h-`), so
          the mark is 32px where there is room and shrinks to fit where there is not. */}
      <ImageMark className="size-8 max-h-[45%] max-w-[45%]" strokeWidth={1.5} />
    </div>
  );
}

const ENLARGE_COPY = pick({ in: 'Lihat ukuran penuh', zh: '查看大图', 'zh-TW': '查看大圖', pt: 'Ver em tamanho real', ru: 'Открыть в полном размере', en: 'View full size', pl: 'Zobacz w pełnym rozmiarze', fr: 'Voir en taille réelle', de: 'In voller Größe ansehen', it: 'Vedi a dimensione intera', es: 'Ver a tamaño completo', ja: '原寸で表示', ar: 'عرض بالحجم الكامل', ko: '원본 크기로 보기', tr: 'Tam boyutta gör' });

// 「六个图片按钮都读作"查看大图"，没有包含老人姓名」 — the accessibility pass of an acceptance
// review, on a page of six residents. Every photograph on a records surface belongs to a
// record that the page already names in text beside it, and the control that opens it said
// only what it does. Six identical labels in one tab order is a list a screen reader cannot
// navigate: the reader can reach all six and tell none of them apart.
//
// So the label is optional and additive. `label` is the record's own identity as the caller
// already has it — the same string the row, card or heading prints — and it goes in front of
// the action: 「张桂芬 · 查看大图」. Callers that do not have one (a relation cell, a
// dashboard bullet) pass nothing and get exactly the copy they had.
const enlargeLabel = (label?: string) => {
  const named = String(label ?? '').trim();
  return named ? `${named} · ${ENLARGE_COPY}` : ENLARGE_COPY;
};

// 图片字段的值：单张是一个字符串，声明了 `batchUpload` 的是一张字符串列表。
// 两种形状都归一成列表，读侧就不必在每个面上各写一次判断。
export function imageList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '');
  }
  return typeof value === 'string' && value.trim() !== '' ? [value] : [];
}

// 一条记录的其余照片，铺在主图下面。
//
// `RecordThumb` 只画第一张（封面）。声明了 `batchUpload` 的字段最多八张，剩下的七张
// 如果无处可去，那这条能力在读侧就只兑现了八分之一 —— 请求说的是「图片（多张）」，
// 交付出来只看得见一张，和没做没有区别。
//
// 只画 `[1..]`：主图已经在上面，重复画它会让读者以为第一张有两份。
// 一张或没有时整块缺席，而不是画一条空带子（[[empty-columns-stay-on-the-page]] 说的是
// 声明了的**列**要留着，这里是一块没有内容的装饰带，两回事）。
export function RecordGallery(
  { value, className, fit = 'cover', label }:
  { value: unknown; className?: string; fit?: 'contain' | 'cover'; label?: string },
) {
  const list = imageList(value);
  if (list.length <= 1) return null;
  return (
    // 瀑布流(CSS 多列),每张按自己的比例画:一组照片里横的竖的都有,统一裁成 80px 高的
    // 小方块只剩下「有几张」这一个信息。`break-inside-avoid` 保证一张图不会被列断开。
    <div className={cn('columns-3 gap-2 sm:columns-4 [&>*]:mb-2 [&>*]:break-inside-avoid', className)} data-record-gallery={list.length}>
      {list.slice(1).map((src, index) => (
        <RecordThumb
          key={src.slice(0, 64) + index}
          value={src}
          fit={fit}
          label={label}
          className={cn('h-auto w-full', SURFACE_RADIUS)}
        />
      ))}
    </div>
  );
}

export function RecordThumb(
  { value, className, fallback = null, enlargeable = true, label, fit = 'cover' }:
  { value: unknown; className?: string; fallback?: ReactNode; enlargeable?: boolean; label?: string; fit?: 'contain' | 'cover' },
) {
  // The src that failed, not a boolean. React reuses this `img` element across the
  // records of a list, so a flag set by one record's 404 would still be set when the
  // node is next used for a record whose photograph is fine — and a record whose picture
  // is replaced through the edit form deserves a fresh attempt at the new one. Comparing
  // against the current `value` is what resets it, with no effect to write.
  const [failed, setFailed] = useState<string | null>(null);
  // 一个声明了 `batchUpload` 的图片字段持有的是**一张列表**（契约帮助：「one record carry
  // several photographs … The field then holds the list」）。这一行从前是
  // `typeof value !== 'string'`，于是列表整个落进 `fallback` —— 记录明明有照片，
  // 每一个面都画「无图」。取第一张当封面，多出来的张数由 `RecordGallery` 在详情面铺开。
  const list = imageList(value);
  if (list.length > 1) value = list[0];
  if (typeof value !== 'string' || value.trim() === '') return <>{fallback}</>;
  // A picture that does not load falls back to whatever this surface shows for a record
  // with no picture, rather than to nothing. It used to set `display: none` on itself,
  // which is right about not leaving a broken-image glyph on the page and wrong about
  // what to leave instead: on a card grid the media band then collapsed to zero height
  // and that card alone lost its top, so one unreachable photograph misaligned the row.
  // The library `precompute` verifies the seeded ids resolve, but a product whose photos
  // come from an import or a user upload should degrade to the layout without them.
  if (failed === value) return <>{fallback}</>;
  // `enlargeable={false}` where this thumbnail is already inside a control.
  //
  // `Enlargeable` is a `<button>`, and `record-table` draws the first column's image
  // *inside* the button that opens the record — deliberately, so the cell keeps
  // `data-record-detail-target` and `carriesValue` still counts a visible `img[src]`.
  // The two decisions were each right and their sum was `<button>` inside `<button>`:
  // invalid HTML, a React `validateDOMNesting` error on every row, and a control a
  // keyboard reader can reach but not describe. An acceptance review of a generated
  // household product recorded it as 「控制台持续出现 button 嵌套 button」 — three of its
  // Views declared an image as their first column, so every row of every one of them
  // logged it.
  //
  // The picture is still enlargeable everywhere it is the subject: the dedicated image
  // column beside it, the detail dialog, the card grid. What it gives up is a second
  // action inside a control that already has one, which is not a thing a nested button
  // could have delivered anyway.
  if (!enlargeable) {
    return (
      <img
        src={value}
        alt=""
        loading="lazy"
        className={cn(className, fit === 'contain' ? 'object-contain' : 'object-cover')}
        onError={() => setFailed(value)}
      />
    );
  }
  return <Enlargeable src={value} fit={fit} label={label} className={className} onFailed={() => setFailed(value)} />;
}

// A record's photograph, at the size it was uploaded at, when somebody asks for it.
//
// Every surface draws these cropped to a card or a cell — `object-cover` on a 253px band
// — which is right for scanning a list and wrong for looking at the picture. A memorial
// portal's photo gallery is the case where the picture *is* the content: the pack's own
// View description says 「照片组图（灯箱查看）」 and the delivered product had no way to see
// one whole, which an acceptance review recorded as 「没有照片灯箱」.
//
// Built on the `Dialog` primitive the product already ships rather than a bare fixed
// overlay: focus containment, Escape, and the backdrop are the parts a hand-rolled one
// gets wrong, and they are exactly the parts a keyboard reader needs. The trigger is a
// `button` so it is reachable without a mouse; the thumbnail itself keeps `alt=""`
// because the button carries the label.
//
// Failure still degrades the same way it did: a picture that 404s reports upward and the
// surface shows whatever it shows for a record with no picture, so nothing here can leave
// a broken-image glyph inside a dialog nobody can close.
function Enlargeable(
  { src, label, className, onFailed, fit }:
  { src: string; label?: string; className?: string; onFailed: () => void; fit: 'contain' | 'cover' },
) {
  const [open, setOpen] = useState(false);
  const thumb = (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={cn(className, fit === 'contain' ? 'object-contain' : 'object-cover')}
      onError={onFailed}
    />
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* The handler is written here rather than left to `DialogTrigger asChild`.
          Radix composes its own onClick onto the cloned child, so the trigger works
          either way — but nothing in the source says so, and forge's `inert` gate reads
          exactly that: 「no handler, no href, no submit, no spread that could carry one」.
          It was right to. A control whose only handler arrives by cloning is one refactor
          away from being genuinely dead, and the gate is the thing that would not notice. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        // Not `data-business-action`: enlarging is not a command against the record, and
        // marking it as one would put an inert verb in front of every QA pass that
        // counts them.
        //
        // Saying only what it is *not* was half the marking, and the missing half cost a
        // measured 10 findings across two bench lanes. Browser QA collects a visible
        // `button` as a business command when its label matches a verb pattern that reads
        // 查看 and `view` -- so 「查看大图」/「View full size」 became a command the contract
        // cannot see, once as `business-command-missing-contract-marker`, again as an
        // unverified label, and once more per page as an unverified target. The remedy it
        // prints ("mark it data-business-capability") would have been exactly wrong here:
        // there is no contract action to name, because enlarging is chrome.
        //
        // `data-business-utility` is the collector's own word for that -- "a control that
        // is chrome rather than a business command belongs inside data-business-utility"
        // -- and it is read with `closest`, so it belongs on the control itself.
        data-business-utility="enlarge-image"
        data-enlarge-image="true"
        aria-label={enlargeLabel(label)}
        className={cn('block cursor-zoom-in', FOCUS_RING, className)}
      >
        {thumb}
      </button>
      <DialogContent className="max-w-3xl" aria-describedby={undefined}>
        <DialogTitle className="sr-only">{enlargeLabel(label)}</DialogTitle>
        {/* `aria-describedby={undefined}` rather than a description nobody needs.
            Radix warns on every open of a `DialogContent` with neither — 「弹窗存在缺少
            Description 或 aria-describedby 的控制台警告」 in an acceptance review, logged once
            per photograph opened — and the two ways out are a real `DialogDescription` or
            saying out loud that this dialog has none. This one holds a single picture whose
            title already names it; a sentence describing "the picture, larger" would be
            invented copy in five languages that adds nothing a reader can use. The other
            dialogs in this renderer (`record-form-dialog`, `record-detail-dialog`) do carry a
            real description, which is why the warning only ever came from here.
            The picture itself keeps `alt=""`: the dialog is titled with the record's name and
            an `img` repeating it is the same string announced twice. */}
        <img src={src} alt="" className="max-h-[80vh] w-full object-contain" onError={onFailed} />
      </DialogContent>
    </Dialog>
  );
}

// A video field's player, or the link it used to be.
//
// 16:9 and `max-w-2xl`, because a memorial page's video is content and not a hero: it sits
// in the field list beside 出生日期 and 家庭留言, and a frame that fills the column pushes
// everything after it below the fold. `allowFullScreen` and nothing else in `allow` — an
// embedded player needs no camera, no microphone and no geolocation, and the attribute is
// the only place to say so.
//
// A value `videoEmbedSrc` does not recognise falls back to the anchor rather than to an
// empty frame. That is the behaviour the field had when it was a `url`, so an unrecognised
// host loses nothing; see `video-embed.ts` for why the list is closed.
export function RecordVideo(
  { value, title, className }: { value: unknown; title?: string; className?: string },
) {
  const src = videoEmbedSrc(value, { locale: LOCALE_TAG });
  if (!src) {
    const href = safeHref(String(value ?? '').trim());
    return href
      ? <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer noopener">{String(value)}</a>
      : <span className="text-muted-foreground">—</span>;
  }
  return (
    <div className={cn('aspect-video w-full max-w-2xl overflow-hidden rounded-md border', className)}>
      <iframe
        src={src}
        title={title ?? VIDEO_FRAME_TITLE}
        className="h-full w-full"
        loading="lazy"
        allow="fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
