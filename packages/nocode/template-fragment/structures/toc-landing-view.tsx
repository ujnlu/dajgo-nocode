// The first real piece of the deferred ToC template path (SKILL.md "Known gaps"):
// a landing composition for a consumer-facing product's canonicalKind-Dashboard View,
// instead of the plain per-entity stat grid `DashboardView` draws for a ToB one. A
// stat grid answers "how many records exist", which is what an operator opening a
// back office wants; a visitor opening a booking site wants "what is this and how do
// I act" — different questions, different layout, not a CSS variant of the same one.
//
// Still no per-industry design behind it — one composition, not a gallery matched by
// vertical — but it is a real structural difference (hero + CTA + content teasers),
// not the same grid with nicer spacing. Built from the same @/business hooks and
// @/contract facts every other structure here uses; nothing here is content a human
// authored per product.
//
// ── What the corpus actually hands this component ──────────────────────────────
//
// The composition above was written against the shape a landing page is *imagined* to
// have — a hero, then several content sections — and the 198 ToC packs in
// `new-sKills/precomputed/packs` do not have it. Counted, not assumed:
//
//   * **157 of 164** ToC landing Views produce **zero** content sections. 141 packs
//     declare exactly one entity, and the one entity is the CTA's own subject, so
//     `contentEntities` (entities minus the primary) is empty. What shipped was a
//     header, a hero, and then the end of the document.
//   * **144 of 164** declare no `image` field anywhere on the page's entities, so
//     `heroMedia` is null and the hero is a centred `max-w-3xl` band holding a title,
//     an often-null subtitle and one button.
//   * **0 of 760** ToC views declare `children`, so `view.regions` is empty for the
//     whole corpus and `declaredSections` never fires on a shipped product. It is kept
//     because a derived contract can carry regions and dropping them was a real bug —
//     but it is not what makes these pages thin.
//
// So the page's problem was never styling: for 88% of the corpus there was nothing
// under the fold to style. Three things answer that here, and all three are contract
// reads, not invented copy:
//
//   1. `FieldChips` — the fields the product records, shown in the hero when there is
//      no photograph to look at. The hero's empty half gets real facts instead of air.
//   2. `DirectorySection` — the other Views this product has, as a destination index.
//      On a hero-only pack it is the entire body of the page; on a fuller one it is
//      the "what else is here" band a consumer site closes with.
//   3. A closing call to action, so the page ends on the thing it is for.
import { useMemo } from 'react';
import { Link } from 'wouter';
import { entityFields, readableEntityFields, navigationRolesFor, useRecords, usePermissions, ViewLink, ViewRoot } from '@/business';
import type { FieldContract, ViewContract } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import { formatFieldValue } from '@/components/structures';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LoadingLines } from './loading-state';
import { LoadFailure } from './load-failure';
import { displayFieldOf, externalHrefOf, isLinkField, LinkIcon } from './field-render';
import { imageFitOf, NoPhoto, RecordThumb } from './record-image';
import { heroRecordOf, heroTextFields } from './hero-record';
import { entityIcon } from './icons';
import { CANONICAL_KIND, PAGE_HERO_PHOTO, PRODUCT_PROMISE } from '@/view-renderer/view-registry';
import { cn } from '@/lib/utils';
import {
  BODY_MUTED, FIGURE, FIGURE_LEAD, LANDING_BAND, LANDING_GAP, LANDING_RHYTHM, MICRO_LABEL,
  PRIMARY_ACTION,
  SECONDARY_ACTION, SURFACE, SURFACE_PAD, SURFACE_RADIUS, TITLE_CARD, TITLE_HERO, TITLE_SECTION,
} from './design-system';
// The page's composition, decided from the contract before anything renders. See that
// file for why a landing page needs a plan at all and how each pattern earned its place.
import { cardFactFields, planLanding } from './landing-plan';
import { selectCollection, recordHref } from './public-collections';
import type {
  DeclaredContent, LandingJourney, LandingSection as LandingSectionPlan,
} from './landing-plan';
import { pick, type Copy } from './copy';

const COPY = {
  cta: pick({ in: 'Mulai', zh: '立即咨询', 'zh-TW': '立即咨詢', pt: 'Começar', ru: 'Начать', en: 'Get started', pl: 'Zacznij', fr: 'Commencer', de: 'Loslegen', it: 'Inizia', es: 'Empezar', ja: 'はじめる', ar: 'ابدأ الآن', ko: '지금 문의하기', tr: 'Hemen başlayın' }),
  // The invitation an empty content section shows instead of nothing. See
  // `ContentSection` for why a ToC landing page cannot be built out of records alone.
  collects: pick({ in: 'Apa yang kami catat', zh: '我们会记录', 'zh-TW': '我們會記錄', pt: 'O que registramos', ru: 'Что мы фиксируем', en: 'What we record', pl: 'Co rejestrujemy', fr: 'Ce que nous enregistrons', de: 'Was wir erfassen', it: 'Cosa registriamo', es: 'Qué registramos', ja: '記録する内容', ar: 'ما الذي نسجّله', ko: '저희가 기록하는 정보', tr: 'Neleri kaydediyoruz' }),
  submit: pick({ in: 'Mulai di sini', zh: '去填写', 'zh-TW': '去填寫', pt: 'Comece por aqui', ru: 'Начните отсюда', en: 'Start here', pl: 'Zacznij tutaj', fr: 'Commencez ici', de: 'Hier starten', it: 'Inizia qui', es: 'Empieza aquí', ja: 'ここから開始', ar: 'ابدأ من هنا', ko: '여기서 시작하기', tr: 'Buradan başlayın' }),
  // The section-level "there is more of this than fits here" link, and the heading of
  // the destination index. Both are chrome, not domain copy: a landing page needs a way
  // out of a three-card teaser and a way into the rest of the product.
  browse: pick({ in: 'Lihat semua', zh: '查看全部', 'zh-TW': '查看全部', pt: 'Ver todos', ru: 'Смотреть все', en: 'See all', pl: 'Zobacz wszystko', fr: 'Tout voir', de: 'Alle ansehen', it: 'Vedi tutto', es: 'Ver todo', ja: 'すべて見る', ar: 'عرض الكل', ko: '전체 보기', tr: 'Tümünü gör' }),
  directory: pick({ in: 'Apa yang bisa Anda lakukan di sini', zh: '你可以在这里做什么', 'zh-TW': '你可以在這裡做什麼', pt: 'O que você pode fazer aqui', ru: 'Что здесь можно сделать', en: 'What you can do here', pl: 'Co możesz tu zrobić', fr: 'Ce que vous pouvez faire ici', de: 'Was Sie hier tun können', it: 'Cosa puoi fare qui', es: 'Qué puedes hacer aquí', ja: 'ここでできること', ar: 'ما يمكنك فعله هنا', ko: '여기서 할 수 있는 일', tr: 'Burada neler yapabilirsiniz' }),
  ready: pick({ in: 'Siap kapan pun Anda siap', zh: '准备好开始了吗', 'zh-TW': '準備好開始了嗎', pt: 'Quando você quiser', ru: 'Готово, когда будете готовы вы', en: 'Ready when you are', pl: 'Gotowe, kiedy chcesz', fr: 'Quand vous voulez', de: 'Bereit, wenn Sie es sind', it: 'Quando vuoi', es: 'Cuando quieras', ja: '準備ができたらどうぞ', ar: 'جاهز عندما تكون مستعداً', ko: '준비되면 시작하세요', tr: 'Hazır olduğunuzda' }),
  // The  rail's heading. Deliberately about the visitor's record rather than
  // about the company — the states it lists are the ones their own submission will move
  // through, and the product will show them the same words on it later.
  journey: pick({ in: 'Apa yang terjadi selanjutnya', zh: '接下来会发生什么', 'zh-TW': '接下來會發生什麼', pt: 'O que acontece depois', ru: 'Что будет дальше', en: 'What happens next', pl: 'Co dalej', fr: 'La suite', de: 'Wie es weitergeht', it: 'Cosa succede dopo', es: 'Qué ocurre después', ja: 'この後の流れ', ar: 'ما الذي يحدث بعد ذلك', ko: '다음 단계', tr: 'Bundan sonra ne olacak' }),
  collectsHeading: pick({ in: 'Apa yang akan kami minta', zh: '开始前需要准备', 'zh-TW': '開始前需要準備', pt: 'O que vamos pedir', ru: 'О чём мы спросим', en: 'What we will ask for', pl: 'O co poprosimy', fr: 'Ce que nous vous demanderons', de: 'Wonach wir fragen werden', it: 'Cosa ti chiederemo', es: 'Qué te pediremos', ja: 'お伺いする内容', ar: 'ما الذي سنطلبه', ko: '시작 전 준비할 것', tr: 'Sizden isteyeceklerimiz' }),
  required: pick({ in: 'Wajib', zh: '必填', 'zh-TW': '必填', pt: 'Obrigatório', ru: 'Обязательно', en: 'Required', pl: 'Wymagane', fr: 'Obligatoire', de: 'Pflicht', it: 'Obbligatorio', es: 'Obligatorio', ja: '必須', ar: 'مطلوب', ko: '필수', tr: 'Zorunlu' }),
  optional: pick({ in: 'Opsional', zh: '选填', 'zh-TW': '選填', pt: 'Opcional', ru: 'Необязательно', en: 'Optional', pl: 'Opcjonalne', fr: 'Facultatif', de: 'Optional', it: 'Facoltativo', es: 'Opcional', ja: '任意', ar: 'اختياري', ko: '선택', tr: 'İsteğe bağlı' }),
};

// One type scale for the whole page, declared once so the levels cannot drift apart as
// sections are added. What shipped before was h1 `text-3xl`, h2 `text-xl`, card title
// `text-base` — three steps inside one octave, on a surface whose entire job is telling
// a first-time reader what matters most. A consumer hero is the largest thing in the
// product; a section heading is clearly below it and clearly above a card.
//
// The ladder itself lives in `design-system.ts` — five steps shared with the console
// pages — and a consumer page climbs one step above it: `TITLE_HERO` already *is* the
// landing hero's rung and carries the scale below, while a section heading and a card
// title are bumped here rather than in the shared file, because raising `TITLE_SECTION`
// would enlarge every ToB page heading that shares it. `cn()` composes; twMerge keeps
// the later size.
const SECTION_TITLE = cn(TITLE_SECTION, 'text-2xl sm:text-3xl');
const CARD_TITLE = cn(TITLE_CARD, 'text-lg leading-snug');
// `mx-auto max-w-6xl` on every band, so the hero, the sections and the closing call to
// action share one left edge rather than each choosing its own. That edge is
// `LANDING_BAND`, whose gutter tracks the pack's own spacing scale with a floor under it;
// `LANDING_RHYTHM` is the vertical half, separate because a tinted band paints on the
// full-bleed `<section>` and reads inside the band.
// Size and weight, not a shape of its own. These used to add `rounded-full` on the
// argument that an admin console's button is a rectangle and a consumer product's is a
// pill -- true of consumer products in general, and not something this page is entitled
// to decide for a pack. `rounded-full` resolves to 9999px whatever the pack compiled, so
// it was the one control in the renderer that ignored `--business-radius-control`
// outright: a pack classified `sharp` and a pack classified `soft` drew the identical
// pill on their storefront and their own radius everywhere else.
//
// Measured on a generated coffee product, browser QA read that as the product disagreeing
// with itself about the shape of a command -- `r33554400` on home and ops-overview
// against `r4` on the fourteen console Views, which is one product with two button
// vocabularies a reader crosses by clicking a nav link. The landing's controls are still
// unmistakably the landing's: `min-h-12` against a 44px floor, `px-7` against `px-4`, and
// the primary one in the accent. The corner belongs to the pack.
//
// Composed over the shared control rather than spelled beside it, so the focus ring and
// the disabled handling come from the same place every other control in the renderer
// takes them from; only the wider padding and the taller floor are this page's own.
const CTA_PRIMARY = cn(PRIMARY_ACTION, 'min-h-12 px-7');
const CTA_SECONDARY = cn(SECONDARY_ACTION, 'min-h-12 px-6 font-medium');

// The Views over this entity that a *consumer* is meant to reach, which is not the same
// list as the Views that mention it.
//
// Browser-verified on a real pet-boarding product, whose 预约处理 View declares
// `navigation.roles: ["content-manager"]`: the hero's 查看全部 resolved to it (it is the
// only List over the booking entity), rendered as a normal link, and opened 无权访问 —
// `ViewRenderer` refuses a route the visitor's navigation does not reach, and the landing
// page was the one surface offering it anyway. A dead call to action is worse than no
// call to action.
//
// Read off `CONTRACT.defaultRole` and the contract's own navigation entry rather than off
// the viewer, for the same reason `primaryEntity` is: what a consumer product offers is a
// property of the product. An operator opening the public homepage should see the page a
// visitor sees, not a different one. An entry that declares no roles is reachable by
// everyone and a View with no entry carries no restriction of its own — both kept.
function consumerReaches(viewId: string): boolean {
  const roles = navigationRolesFor(viewId);
  if (!roles || roles.length === 0) return true;
  return roles.includes(CONTRACT.defaultRole ?? '');
}

function consumerDestinations(entity: string, excludeViewId: string): ViewContract[] {
  return CONTRACT.views.filter(v =>
    v.id !== excludeViewId && v.entities.includes(entity) && consumerReaches(v.id));
}

// Not filtered on `view.actions.includes('create')` — that array is the pack's own
// declared action list and is routinely empty on a View whose entire purpose is
// creation (a derive-authored `EntityForm` with no separate `actions` entry, seen on
// a real product: the destination page still showed its create form correctly,
// because FormView and EntityListView already decide that from `usePermissions(...)
// .canCreate`, not from this array). Filtering on it here just meant the hero button
// silently disappeared whenever a View left `actions` unset — any View that renders
// the entity is a reasonable destination; the page itself is what decides whether the
// create control shows.
//
// `excludeViewId` matters: a Dashboard View commonly names its own primary entity in
// `view.entities` (a home page that lists the booking entity as one of the things it
// summarizes), so an unqualified search finds the Dashboard itself first — a CTA
// linking to the page it is already on, `data-view-target` pointed at its own id,
// clicked and going nowhere. Measured with a headless browser, not assumed: the first
// version of this function did exactly that.
//
// A Form-kind View wins over any other, because the CTA is an invitation to *act*.
// Taking the first match instead sent 立即咨询 to 我的预约 — a list of the visitor's
// own bookings, which on a product whose booking entity seeds as `empty-state` (the
// correct mode for visitor-submitted records) is a guaranteed empty table as the
// answer to a call to action. The booking form was one entry further down the list.
function findActionableView(entity: string, excludeViewId: string): ViewContract | null {
  const candidates = consumerDestinations(entity, excludeViewId);
  return candidates.find(v => CANONICAL_KIND[v.id] === 'Form') ?? candidates[0] ?? null;
}

// What the button says, which is where it goes.
//
// `COPY.cta` is one string per locale — 立即咨询 on every `toc` product this renderer draws,
// including the ones that take a booking, an application or an order. A restaurant's
// landing page shipped 立即咨询 over a form the same contract titles 我要订座, and the run
// that delivered it patched this file with `sed`, twice, because `redomain` rewrites it:
// a hand edit here is reverted rather than kept, which is the rule this exists to honour.
//
// The destination's own `title` needs no new payload key. It was written by whoever
// authored the domain, in the product's own words, and it is already the label on the
// navigation entry that reaches the same page — so a visitor who reads 我要订座 in the
// header reads 我要订座 on the hero button, which is one product rather than two.
//
// Bounded, because a View title is free to be a sentence and a button is not. Wide
// characters count double for the same reason the hero's own bound does: the same
// character count is twice the width in Chinese. Past the bound the generic invitation
// reads better than a clipped one, so `COPY.cta` stays as the floor rather than being
// replaced by it.
const CTA_LABEL_COLUMNS = 16;

function displayColumns(text: string): number {
  let columns = 0;
  for (const character of text) {
    columns += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uff60]/u.test(character) ? 2 : 1;
  }
  return columns;
}

function ctaLabel(view: ViewContract | null | undefined): string {
  const title = view?.title?.trim();
  if (!title || displayColumns(title) > CTA_LABEL_COLUMNS) return COPY.cta;
  return title;
}

// The other half of the same question, and the one a *catalogue* asks: a section
// showing six of an entity's records owes the reader the page that shows the rest.
//
// Deliberately the mirror image of the preference above rather than a copy of it. A
// Form is the worst possible "see all" destination — it is where you go to add one,
// not to read them — so the browse kinds are tried in order and a Form is never
// returned, which also means a product whose only surface for an entity is its form
// gets no link here instead of a wrong one.
const BROWSE_KINDS = ['Gallery', 'List', 'Board', 'Calendar', 'Timeline', 'Chart', 'Detail'] as const;
function findBrowseView(entity: string, excludeViewId: string): ViewContract | null {
  const candidates = consumerDestinations(entity, excludeViewId);
  for (const kind of BROWSE_KINDS) {
    const found = candidates.find(v => CANONICAL_KIND[v.id] === kind);
    if (found) return found;
  }
  return null;
}

// One full-width section per content entity instead of every entity sharing one
// undifferentiated card grid — static-product-ui's visual-toc.md calls this a
// "narrative rhythm... interleave through split sections, featured stories,
// editorial breaks" rather than one consecutive equal-card gallery, and a page
// naming three different kinds of content read the same read as generic regardless
// of how nice any one card looked.
//
// The entity's own `image` field, if it declares one. Pure contract lookup, no hook, so
// it can be called from a plain loop to decide *whether* to render a media component at
// all — the component below is what actually reads records.
//
// Six generic structures draw all 59 pages of a scaffolded product and, until this,
// **not one of them rendered an image** — grep for `<img` across this directory returned
// nothing. A ToC landing page is mostly photographs in every real product it imitates, so
// the composition it produced was a title, a subtitle, a button and then rows of text
// cards: structurally complete, visibly empty. That is not a content problem a better
// fixture generator could have fixed, because there was nowhere for a photograph to go.
// 一条 `url` 字段在卡片上是一个去处，不是一行事实。`cardFactFields` 按类型排名，`url` 不在
// 名单里，于是联盟商品的「购买链接」、社交账号的「主页」在 landing 卡片上整个不出现 —— 读者
// 看见了商品和价格，却没有任何一处可以点去买。画成卡片底部的一枚外链按钮：标签用字段自己的
// 标签，新标签页打开。只认 http(s)：`mailto:` 和相对路径不是「去别处」。
function linkFieldOf(fields: readonly FieldContract[], primary: string | null): FieldContract | null {
  return fields.find(field => field.name !== primary && isLinkField(field.type)) ?? null;
}

function CardLink({ field, value, className }: { field: FieldContract; value: unknown; className?: string }) {
  const href = externalHrefOf(value);
  if (!href) return null;
  return (
    <a
      href={href} target="_blank" rel="noreferrer" title={href}
      data-field-value={field.name} data-external-link=""
      className={cn(CTA_SECONDARY, 'w-full justify-center gap-2', className)}
    >
      <LinkIcon href={href} className="size-4 shrink-0" />
      {field.label ?? field.name}
    </a>
  );
}

function imageFieldOf(fields: readonly FieldContract[]): string | null {
  const found = fields.find(field => String(field.type ?? '').toLowerCase() === 'image');
  return found?.name ?? null;
}

// The hero band's one record, as a hook. The rule itself is in `hero-record.ts` --
// plain TypeScript so that `hero-record.test.mjs` can run it, which is how the first
// version of it (order by id) was caught choosing the QA record it existed to avoid.
export function useHeroRecord(entity: string, imageField: string | null) {
  // Asked only of an entity this viewer may read. The hero's subject is the page's call
  // to action, which on a consumer product is routinely create-only for the visitor
  // (a registration, an enquiry): fetching its rows to pick a picture fired a 403 on every
  // load of a delivered delivery platform's front page, with nothing on the page to show
  // for it -- there was no picture to pick and no row the visitor could see.
  const permissions = usePermissions(entity);
  const { data } = useRecords(permissions.canRead ? entity : '');
  return heroRecordOf(data ?? [], imageField);
}

// A child component so `useRecords` stays unconditional: the caller decides from the
// contract whether this entity has an image field at all, and this decides from the data
// whether any record filled it. `onError` hides a picture that does not load rather than
// leaving a broken-image glyph in the middle of a landing page — the fixture generator
// now seeds ids that resolve, but a product whose photographs come from anywhere else
// should degrade to the layout without them, not to a torn page.
function RecordImage({ entity, field, className }: { entity: string; field: string; className: string }) {
  // The record, not just its `src`. This picture is one row of this entity, chosen from
  // the same `useRecords` every other surface reads, and until it said so it was the one
  // record on the landing page with no identity on it -- `aac9b4c` attached
  // `data-record-id` to the five card/list/quote loops below and left the hero out,
  // because from `src` alone there was nothing to attach it to.
  //
  // That is what `home` reported `no business surface` on. The fold audit runs at the
  // collector's own 1280x720, and the earlier fix was measured at 1440x900: with a 124px
  // header over a 531px hero band, the first teaser card sits at y=811, which clears a
  // 900px fold and misses a 720px one by 91px. Chasing that with padding is chasing a
  // threshold -- the band would have to lose ~90px on every product to move one card
  // above one viewport height, and a taller header or a two-line title puts it back.
  //
  // The hero already had the answer in it. A photograph of a real record *is* business
  // surface; what it lacked was the caption saying which record, which is both what the
  // audit looks for and what a reader gets nothing from a picture without. So the hero
  // now names its subject, and the fold carries a record at every viewport height rather
  // than at the tall ones. Decoration is unaffected and still fails the audit: an
  // illustration or a stock photograph is not a row of an entity and has no id to give.
  const record = useHeroRecord(entity, field);
  // Still nothing when no row filled the field: an entity whose photographs were never
  // supplied draws the layout it had before this component existed, rather than a
  // reserved placeholder box the size of a hero.
  if (!record || typeof record[field] !== 'string' || String(record[field]).trim() === '') return null;
  // A shop window names its goods. `primaryFieldOf` is the identifier and a catalogue
  // captioned `SKU-0007` sells nothing — see record-naming.ts.
  const recordFields = entityFields(entity)
    .filter(candidate => Object.prototype.hasOwnProperty.call(record, candidate.name));
  const primaryField = displayFieldOf(entity, recordFields);
  const primary = primaryField?.name ?? 'id';
  const caption = formatFieldValue(record[primary], { type: primaryField?.type });
  return (
    <figure data-record-id={record.id} className="flex flex-col gap-3">
      {/* `RecordThumb`, not a bare `img`, for its fallback. This used to set
          `display: none` on itself when the photograph failed, and the comment above
          called that "degrade to the layout without them" -- which it is not. The hero's
          two-column grid is committed from the *contract* (`heroMedia` is decided by
          whether the entity has an image field, before any data exists), so a hidden
          image does not collapse the column, it empties it: half a landing hero of
          nothing, with the caption still underneath naming the record whose picture is
          missing. `record-image.tsx` had already worked this out for the card grids and
          this was the one call site left drawing its own. */}
      <RecordThumb
        value={record[field]} fit={imageFitOf(entity, field)}
        className={className}
        fallback={<NoPhoto className={className} />}
      />
      {caption && (
        <figcaption data-field-value={primary} className={cn('text-sm', BODY_MUTED)}>
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

// The alternating background is a `nth-of-type` rule on the parent, not a `tone` prop
// computed from the array index: a section decides for itself whether it renders (no
// read grant, no records), so index N is not the same as *rendered* position N, and
// an index-driven stripe put two plain sections back to back the moment one in the
// middle dropped out. CSS counts only the elements that actually exist.

// The columns every contract carries and no visitor came to read: the tenant, the owner,
// the row version, the timestamps the server stamps, the state a record is in. They are
// real fields and `entityFields` is right to return them; they are just never the answer
// to "what does this product record about my pet". Measured on a delivered landing page,
// the hero's five chips read 机构 / 请求编号 / 归属用户 / 状态 / 提交时间 — the product's
// own scaffolding, offered to a first-time visitor as its description.
const SUPPORTING_FIELD = /^(?:id|tenantId|ownerId|actorId|recordVersion|version|status|state|displayOrder|createdAt|updatedAt|submittedAt|confirmedAt|confirmedBy|deletedAt|enabled)$/u;

// The same idea reached by the other route, because an exact list of names cannot reach a
// derived contract's *labels*. 「请求编号」 is `requestNo`, which is not in the list above
// and is exactly the phrase this filter exists to keep out of a hero; a Chinese pack
// writes the meaning into whichever of the two the author happened to use. So both are
// applied — the name list for the columns a schema always carries, the pattern for the
// identifier a domain invented a word for.
const SYSTEM_FIELD = /(^id$|_id$|Id$|编号|单号|流水号|serial|reference|refNo)/u;

// Fields the *visitor* fills, which is not every field the entity holds. `file` and
// `status` go by type as well as by name: a status column the author called `stage` is
// still the product's own workflow, and asking a first-time reader to read it is the
// same mistake under a different heading.
function visitorFields(entity: string): readonly FieldContract[] {
  return entityFields(entity).filter(field => {
    const type = String(field.type ?? '').toLowerCase();
    if (type === 'image' || type === 'file' || type === 'status') return false;
    if (SUPPORTING_FIELD.test(field.name)) return false;
    return !SYSTEM_FIELD.test(field.name) && !SYSTEM_FIELD.test(String(field.label ?? ''));
  });
}

function collectedLabels(entity: string): string[] {
  const spoken = visitorFields(entity);
  // Never empty: an entity made entirely of scaffolding still says what it holds, and a
  // hero with no chips at all is the blank half this list exists to fill.
  const fields = spoken.length > 0
    ? spoken
    : entityFields(entity).filter(field => String(field.type ?? '').toLowerCase() !== 'image');
  return fields.slice(0, 5).map(field => field.label ?? field.name);
}

// The same list `collectedLabels` returns, as pills rather than a comma-joined line.
//
// It exists for the 144-of-164 case: no `image` field anywhere on the page's entities,
// so the hero has one column and nothing in it but three lines of text. Two ways to fill
// that space were available and only one of them is honest — a decorative illustration
// asserts something about the product, and these field labels are the product's own
// statement of what it collects. A pill row also reads as *structure* at a glance, which
// a comma-joined sentence does not, and that is exactly what the empty half was missing.
const CHIP_CLASS = 'rounded-full border border-border/70 bg-background/60 px-3 py-1.5 '
  + 'text-xs text-muted-foreground';

function FieldChips({ labels, centered }: { labels: readonly string[]; centered: boolean }) {
  if (labels.length === 0) return null;
  return (
    <ul className={`mt-8 flex flex-wrap gap-2 ${centered ? 'justify-center' : ''}`}>
      {labels.map(label => (
        <li key={label} className={CHIP_CLASS}>{label}</li>
      ))}
    </ul>
  );
}

// The same compact facts, filled with one real record's values when the product has one.
//
// `collectedLabels` was written for a page with nothing to show, and it kept being used
// on pages that had plenty. Measured on a ToC coffee product whose catalogue was fully
// seeded, the hero read 「豆子名称 · 产地 · 庄园 · 处理法 · 烘焙度」 — the *schema*,
// offered to a visitor who wants to know what the shop sells. 「耶加雪菲 · 埃塞俄比亚 ·
// 水洗」 is the same row costing the same space and saying something.
//
// It is also the fold. forge's browser QA failed that page's first screen for carrying no
// business surface — "a title, a subtitle, four badges, two navigation buttons and an
// illustration are all *about* the product" — and measured at 1280×720 the first
// `data-field-value` on the page sat at y=1074, inside the first content card, 354px
// below the fold. The chips sit at y≈421 at every width. Filling them with values does
// not move anything; it makes what was already in the fold be worth having there, and
// `data-field-value` is what says so to the collector as well as to the reader.
//
// Falls back to the labels whenever there is no record to read — loading, an empty
// entity, a product whose primary entity seeds as `empty-state` by design. The 144-of-164
// case this row was built for is unchanged.
function HeroChips(
  { entity, centered, imageField }:
  { entity: string; centered: boolean; imageField: string | null },
) {
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  // The picture's record, by construction rather than by both happening to ask for the
  // first one. `imageField` comes down from the plan -- the same value `RecordImage` is
  // handed -- so the two cannot drift apart by picking different image fields either.
  const record = useHeroRecord(entity, imageField);
  const values = record
    ? heroTextFields(fields, record)
      .map(field => ({ name: field.name, text: formatFieldValue(record[field.name], field) }))
      // A blank, a dash and the literal string "null" are all the absence of a value, and
      // a pill holding one is worse than a pill holding the field's name.
      .filter(item => typeof item.text === 'string' && item.text.trim().length > 0
        && !/^(?:-|—|null|undefined)$/iu.test(item.text.trim()))
      .slice(0, 5)
    : [];
  // Nothing, where this used to fall back to `<FieldChips labels={labels} />`. The row is
  // reached only when `planLanding` said the visitor may read this entity, so an empty
  // result is the entity being genuinely empty or still loading — neither of which the
  // page answers by printing the entity's column names. A hero that shows a title, a
  // promise and a button is a complete hero; one that shows a schema is a leak.
  if (values.length === 0) return null;
  return (
    <ul className={`mt-8 flex flex-wrap gap-2 ${centered ? 'justify-center' : ''}`}>
      {values.map(item => (
        <li key={item.name} data-field-value={item.text} className={CHIP_CLASS}>{item.text}</li>
      ))}
    </ul>
  );
}

// The other voice the hero has: several rows of the entity the page is here to show,
// named rather than described.
//
// `HeroChips` above describes one record with its own fields, which is the right shape
// when the hero's subject *is* that record — a catalogue whose rows the visitor browses.
// It is the wrong shape when the call-to-action subject is a booking form the visitor may
// not read (see `heroChipsOf`): there is no row to describe, and the fields are the
// form's. What that page can honestly put in the same space is what it sells — the
// primary field of the first few rows of its catalogue, its price list or its schedule.
// Three: a taste of the range that fits as a real preview at every width, with the
// section below carrying the rest. This used to be four pills and then disappeared
// whenever the hero also had a page-level photograph. Measured on the freediving lane
// at the collector's 1280×720 viewport, that left the whole first screen with only 63
// characters of brand copy: the photograph is atmosphere, not a record, and the first
// catalogue card began below the fold. The compact preview below is the missing product
// proof. It names its entity and gives each record the same house frame as every other
// record surface rather than disguising the rows as category chips.
//
// `data-record-id` and `data-field-value` for the same reason the picture carries them —
// these pills are real rows of a real entity, and that is what says so to the fold audit
// as well as to the reader.
function HeroOfferChips({ entity, centered }: { entity: string; centered: boolean }) {
  const { data } = useRecords(entity);
  const recordFields = entityFields(entity).filter(candidate =>
    (data ?? []).some(record => Object.prototype.hasOwnProperty.call(record, candidate.name)));
  const primaryField = displayFieldOf(entity, recordFields);
  const primary = primaryField?.name ?? 'id';
  const label = CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  const offers = (data ?? [])
    .map(record => ({
      id: String(record.id ?? ''),
      text: formatFieldValue(record[primary], { type: primaryField?.type }),
    }))
    .filter(offer => typeof offer.text === 'string' && offer.text.trim().length > 0
      && !/^(?:-|—|null|undefined)$/iu.test(offer.text.trim()))
    .slice(0, 3);
  if (offers.length === 0) return null;
  // The same rule `LandingSection` states for its catalogue teaser, applied to the row
  // that stands in for it in the fold. A fixed `sm:grid-cols-3` under a `slice(0, 3)` is
  // only right when the entity actually has three rows to offer: measured on a generated
  // ToC blog whose 主题 catalogue holds two, the hero row computed `184px 184px 184px`
  // inside its own `max-w-xl` box, so the two pills ended at x=812 against a row ending
  // at x=1008 — 196px, a third of a row that the wrapper's `text-center` had just told
  // the reader was centred, reading as a third card that failed to load. Tracking the
  // count gives the same two pills `282px 282px` and 0px dead. One offer keeps a single
  // column rather than sitting in the left half of a two-up.
  const columns = offers.length === 1
    ? 'grid-cols-1'
    : offers.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3';
  return (
    <div className={`mt-8 ${centered ? 'mx-auto max-w-xl text-center' : ''}`}>
      <p className={MICRO_LABEL}>{label}</p>
      <ul className={cn('mt-3 grid gap-3', columns)}>
        {offers.map(offer => (
          <li
            key={offer.id}
            data-record-id={offer.id}
            data-field-value={offer.text}
            className={cn(SURFACE, 'flex min-h-16 items-center px-3 py-2 text-start text-sm font-medium')}
          >
            {offer.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

// A record's prose, or nothing at all.
//
// `formatFieldValue`'s `emptyValue` is `—`, which is right in a table cell (a column has
// to keep its width and a blank one has to read as blank) and wrong everywhere it is the
// whole of a paragraph. A catalogue card whose description is absent used to render a
// dash on a line of its own under the title — measured on a pet-boarding page after the
// fixture generator stopped inventing prose it cannot know: six cards, six lone dashes,
// which reads as a broken template rather than as a card with no description.
//
// A field with no value has nothing to say, so the element does not exist.
function blurbText(record: Record<string, unknown>, field: FieldContract | null | undefined): string {
  if (!field) return '';
  const raw = record[field.name];
  if (raw === null || raw === undefined || raw === '') return '';
  const text = formatFieldValue(raw, { type: field.type, emptyValue: '' });
  return text.trim();
}

// Its own component so that a record which filled none of them renders no `CardContent`
// at all. The same rule `blurbText` states: a field with no value has nothing to say, so
// the element does not exist — and an empty `CardContent` is not nothing, it is a gap in
// a row of cards whose neighbours have content.
function CardFacts({ record, fields }: { record: Record<string, unknown>; fields: readonly FieldContract[] }) {
  const rows = fields
    .map(field => ({ field, text: blurbText(record, field) }))
    .filter(row => row.text !== '');
  if (rows.length === 0) return null;
  return (
    <CardContent>
      <dl className="grid gap-1.5">
        {rows.map(({ field, text }) => (
          <div key={field.name} className="flex items-baseline justify-between gap-3">
            <dt className={cn('shrink-0', BODY_MUTED)}>{field.label ?? field.name}</dt>
            <dd data-field-value={field.name} className="truncate text-sm font-medium">{text}</dd>
          </div>
        ))}
      </dl>
    </CardContent>
  );
}

function ContentSection(
  { entity, viewId, title, collection }: {
    entity: string; viewId: string; title?: string;
    collection?: NonNullable<NonNullable<ViewContract['landing']>['collections']>[number];
  },
) {
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const primaryField = displayFieldOf(entity, fields);
  const primary = primaryField?.name ?? 'id';
  // The card's second line, chosen by *type* rather than by position. "The field after
  // the primary one" reads as a description only when the author wrote them in that
  // order: on a derived pet-boarding contract the field after the title was `tenantId`,
  // so every teaser card on the landing page said 「book-stay-demo」 under its heading.
  // A `longText` is prose by declaration, which is what a teaser wants; a short text
  // field is the fallback, and the system columns every contract carries are skipped.
  //
  // Prose or nothing. The two fallbacks under the `longText` pick — "any field that is
  // not an image", then "any field at all" — were how a card with no description still
  // got a second line, and what they actually produce is a value with its label removed:
  // a 包间 with no prose printed 「1」 as its description, and 10 of the corpus's 283 ToC
  // entities put a *relation* there, which is a record id standing in for a sentence.
  // Measured: 45 of 283 (16%) resolved to a non-prose blurb — 30 `text`, 10 `relation`,
  // and one each of `select`, `user`, `email`, `autonumber`.
  //
  // They are not lost, they are moved. `CardFacts` below draws exactly these fields with
  // their own labels, so 「1」 becomes 「可坐人数 1」 and 「法国」 becomes 「国家 法国」,
  // while the four types that are identifiers rather than attributes — relation, user,
  // email, autonumber — are outside `CARD_FACT_ORDER` and correctly draw nothing at all.
  // Before that row existed this fallback was the only way to say anything past the
  // title, which is why it took whatever it could find.
  const blurb = fields.find(field => field.name !== primary && !SUPPORTING_FIELD.test(field.name)
    && ['longtext', 'richtext', 'textarea', 'markdown'].includes(String(field.type ?? '').toLowerCase()))
    ?? null;
  const facts = cardFactFields(fields, primary, blurb?.name ?? null);
  const imageField = imageFieldOf(fields);
  const link = linkFieldOf(fields, primary);
  // 同 `useSectionData`:失败不是空。见那个 hook 上面的注释。
  const { data, isPending, isError, refetch } = useRecords(entity);
  const records = collection ? selectCollection(data ?? [], collection) : data ?? [];
  // The section's own declared title wins over the entity's label. A composed landing
  // View names its sections — 「热门房型」 rather than 「房型」 — and that naming is the
  // page's editorial content, not a synonym for the entity.
  const label = title
    ?? CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;

  const destination = findActionableView(entity, viewId);
  const browse = findBrowseView(entity, viewId);
  const detail = consumerDestinations(entity, viewId).find(candidate => CANONICAL_KIND[candidate.id] === 'Detail');
  // A ToC landing page cannot be built out of records, and this is the third answer to
  // that.
  //
  // The first printed 「内容筹备中」 in every empty section: a real 8-entity pet-boarding
  // product had five entities seeding as `empty-state` **by design** — bookings, pet
  // profiles, care requirements, medication notes, emergency contacts are all
  // visitor-submitted and must never be fabricated — so most of the homepage was that
  // one phrase repeated. The second hid those sections entirely, which is what this file
  // did until now; it removes the label and keeps the emptiness, leaving a hero with
  // nothing under it. Neither is a page anyone would ship.
  //
  // What was wrong in both is the premise: that a section's content comes from *records*.
  // For a marketing surface it comes from the contract, which is never empty — the entity
  // has a label, its fields have labels, and some View accepts one. So an empty section
  // says what this thing is, what the product will record about it, and where to submit
  // one. That is real content for a visitor, needs no data and no model.
  //
  // Still nothing to say in exactly one case: no records, and nowhere to create one
  // either. Then the section is genuinely about neither reading nor doing, and it is
  // hidden — the same as before, but now as the narrow exception rather than the rule.
  // While the request is in flight the section renders its own heading and a placeholder
  // block, rather than the invitation: a visitor should not be told there is nothing here
  // and offered a form before the answer has arrived.
  if (isPending) {
    return (
      <section>
        <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
          <h2 className={SECTION_TITLE}>{label}</h2>
          <div className={cn('mt-8 grid sm:grid-cols-2 lg:grid-cols-3', LANDING_GAP)}>
            {[0, 1, 2].map(index => (
              <div key={index} className={cn(SURFACE, SURFACE_PAD)}>
                <LoadingLines lines={3} />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }
  if (isError) return <SectionLoadFailure title={label} onRetry={() => { void refetch(); }} />;
  if (records.length === 0) {
    if (collection) return <SectionFrame title={label}><p className={BODY_MUTED}>{pick({ru: 'Для этого выбора записей нет.', en:'No records for this selection.', pl: 'Brak rekordów dla tego wyboru.',pt:'Nenhum registro nesta seleção.',zh:'暂无符合条件的记录。', 'zh-TW': "暫無符合條件的記錄。", ja: "選択した条件に一致するレコードはありません。", ko: "선택한 조건에 맞는 기록이 없습니다.", es: "No hay registros que coincidan con esta selección.", it: "Nessun record corrisponde a questa selezione.", tr: "Bu seçime uygun kayıt bulunamadı.", de: "Keine Datensätze für diese Auswahl.", fr: "Aucun enregistrement ne correspond à cette sélection.", ar: "لا توجد سجلات تطابق هذا الاختيار." })}</p></SectionFrame>;
    if (!destination || !permissions.canCreate) return null;
    const collected = collectedLabels(entity);
    return (
      <section>
        <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
          <h2 className={SECTION_TITLE}>{label}</h2>
          {collected.length > 0 && (
            <>
              <p className={cn('mt-4', BODY_MUTED)}>{COPY.collects}</p>
              <FieldChips labels={collected} centered={false} />
            </>
          )}
          <ViewLink to={destination.id} className={`mt-8 ${CTA_SECONDARY}`}>
            {COPY.submit}
          </ViewLink>
        </div>
      </section>
    );
  }

  if (!permissions.canRead) return null;

  // Six, not three. Three was a cap chosen to fit one row of a three-column grid, which
  // is the wrong thing to size a catalogue teaser by: a product with eight services
  // showed three and said nothing about the other five. Six fills two rows and the
  // `browse` link below carries the reader to the rest.
  // A declared collection says how many it wants (`landing.collections[].limit`): a request
  // that names eight specialities and declares `limit: 8` got six, because this cap ignored
  // it. Twelve is the ceiling — four rows of three — and six stays the default.
  const shown = records.slice(0, collection?.limit ? Math.min(Math.max(1, collection.limit), 12) : 6);
  // The grid tracks the count instead of always declaring three columns. `lg:grid-cols-3`
  // with two records leaves a third of the row empty and reads as a card that failed to
  // load; with one it reads as a mistake. A single record gets a reading-width card, two
  // get halves, three or more get the full grid.
  const columns = shown.length === 1
    ? 'max-w-2xl'
    : shown.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3';

  return (
    <section>
      <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h2 className={SECTION_TITLE}>{label}</h2>
          {browse && (
            <ViewLink
              to={browse.id}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {COPY.browse}
            </ViewLink>
          )}
        </div>
        <div className={cn('mt-8 grid', columns, LANDING_GAP)}>
          {shown.map(record => (
            // `pt-0` only when this section draws a media band, and the band is drawn for
            // every card in a section whose entity declares an image — including the
            // records that left it blank. `Card` ships `py-6`, so a picture rendered as
            // the first child sat 24px below the card's own top edge instead of flush
            // with it, and skipping the band per record made the cards in one row
            // different heights with their titles on different baselines. What fills the
            // band on the records that left it blank is `NoPhoto`, not the bare `bg-muted`
            // this wrapper used to be on its own: a reserved rectangle with nothing in it
            // reads as a picture that failed rather than as a record without one.
            // `data-record-id` is how anything outside this file knows a record is on
            // screen at all -- the fold audit's own FOLD_WORK_SELECTOR, the domain-result
            // signature, the record count, the update flow's candidate scan. Every other
            // structure that draws a record attaches it (`record-cards.tsx`,
            // `record-table.tsx`, `entity-view-adapters.tsx`); the five loops in this file
            // did not, and the landing page is the one page a consumer product is judged
            // on. Measured on a generated coffee roastery at 1440x900: three subscription
            // cards rendered with their titles, prices and blurbs, card tops at y=811 --
            // inside the 900px fold -- and `document.querySelectorAll('[data-record-id]')`
            // returned zero for the whole document. So forge's browser QA, `bench/shots.mjs`
            // and the acceptance rubric all reported `home` as a first screen carrying no
            // business surface, which is not a strict reading of a thin page: it is a wrong
            // description of a page that was showing three products.
            //
            // The bare identity attribute, not `recordEntryProps` -- that one also declares
            // `data-action="select"`, which claims this card opens the record for editing.
            // A landing teaser links to a catalogue; it is not an edit entry, and saying so
            // would put QA's update flow on a page that declares no update action.
            <Card key={record.id} data-record-id={record.id} className={imageField ? 'gap-4 overflow-hidden pt-0' : 'gap-4 overflow-hidden'}>
              {imageField && (
                <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
                  <RecordThumb
                    value={record[imageField]} fit={imageFitOf(entity, imageField)}
                    className="size-full"
                    fallback={<NoPhoto className="size-full" />}
                  />
                </div>
              )}
              <CardHeader>
                <CardTitle data-field-value={primary} className={CARD_TITLE}>
                  {detail ? <Link href={recordHref(detail.path, record, detail.routeParam)} className="inline-flex min-h-11 items-center hover:underline">{formatFieldValue(record[primary], { type: primaryField?.type })}</Link>
                    : formatFieldValue(record[primary], { type: primaryField?.type })}
                </CardTitle>
              </CardHeader>
              <CardFacts record={record} fields={facts} />
              {blurb && blurb.name !== primary && blurbText(record, blurb) && (
                <CardContent>
                  <p data-field-value={blurb.name} className={cn('line-clamp-3 leading-relaxed', BODY_MUTED)}>
                    {blurbText(record, blurb)}
                  </p>
                </CardContent>
              )}
              {link && externalHrefOf(record[link.name]) && (
                <CardContent>
                  <CardLink field={link} value={record[link.name]} />
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}

// ── Section patterns ──────────────────────────────────────────────────────────
//
// One component per pattern `landing-plan.ts` can name. They share a heading, a
// container and the three-state contract every data-backed section on this page owes
// the reader (in flight → a placeholder; no records → an invitation or nothing; records
// → the pattern), and they share nothing else: the whole point of the plan above is that
// a price list and a page of questions stop being the same three-up card grid.

// The heading, the optional way out, and the band. Factored out because the alternative
// is six copies of it drifting apart — which is how the page came to have one heading
// size for content sections and another for the closing call to action.
function SectionFrame(
  { title, browse, children }:
  { title: string; browse?: ViewContract | null; children: React.ReactNode },
) {
  return (
    <section>
      <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h2 className={SECTION_TITLE}>{title}</h2>
          {browse && (
            <ViewLink
              to={browse.id}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {COPY.browse}
            </ViewLink>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

function SectionSkeleton({ title }: { title: string }) {
  return (
    <SectionFrame title={title}>
      <div className={cn('mt-8 grid sm:grid-cols-2 lg:grid-cols-3', LANDING_GAP)}>
        {[0, 1, 2].map(index => (
          <div key={index} className={cn(SURFACE, SURFACE_PAD)}>
            <LoadingLines lines={3} />
          </div>
        ))}
      </div>
    </SectionFrame>
  );
}

// The invitation an empty section shows instead of nothing — the third answer to "a ToC
// landing page cannot be built out of records", kept from the original `ContentSection`
// and now shared by every pattern. A real 8-entity pet-boarding product had five entities
// seeding as `empty-state` *by design* (bookings, pet profiles, medication notes are
// visitor-submitted and must never be fabricated), so printing 「内容筹备中」 made most of
// the homepage that one phrase, and hiding the sections left a hero with nothing under
// it. What was wrong in both is the premise that a section's content comes from records:
// for a marketing surface it comes from the contract, which is never empty.
function EmptySection(
  { entity, title, destination }:
  { entity: string; title: string; destination: ViewContract | null },
) {
  const collected = collectedLabels(entity);
  return (
    <SectionFrame title={title}>
      {collected.length > 0 && (
        <>
          <p className={cn('mt-4', BODY_MUTED)}>{COPY.collects}</p>
          <FieldChips labels={collected} centered={false} />
        </>
      )}
      {destination && (
        <ViewLink to={destination.id} className={cn('mt-8', CTA_SECONDARY)}>{COPY.submit}</ViewLink>
      )}
    </SectionFrame>
  );
}

// What a pattern needs from the runtime, resolved once so each pattern component is the
// layout and nothing else. Hooks stay unconditional here; the caller decides nothing.
// 一次失败的加载,画在它自己的区块里 —— 标题留着,内容换成「没加载出来 / 重试」。
//
// 标题留着是有意的:把整个区块抽掉会让页面看起来短了一截,而访客无从知道少了什么。
// `compact` 让它在区块的留白里看着像内容,而不是像一张错误卡片。
function SectionLoadFailure({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <section>
      <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
        <h2 className={SECTION_TITLE}>{title}</h2>
        <LoadFailure className="mt-8" onRetry={onRetry} />
      </div>
    </section>
  );
}

function useSectionData(entity: string, viewId: string, title?: string) {
  const permissions = usePermissions(entity);
  // `isError` 和 `refetch` 一直都在 —— `useRecords` 把整个 query 对象摊开返回 —— 而这一整页
  // 没有一处读过它们。见 `load-failure.tsx` 开头那段:失败的请求以 `data ?? []` 到达,和一个
  // 真正空的实体走同一条分支。
  //
  // 在这一页上后果比别处重:空区块是**有意**画成邀请的(见上面那段三次尝试的注释),所以一次
  // 失败的加载会对访客说「我们这里记录这类东西,来提交一个」—— 那是一句关于业务的话,而事实
  // 是网络没通。一份交付的 pt-BR 定价页正是这样被记下的:
  // 「查询失败会通过 data ?? [] 进入普通空状态，使系统故障看起来像『没有套餐』」。
  const { data, isPending, isError, refetch } = useRecords(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const label = title
    ?? CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
  return {
    permissions,
    isPending,
    isError,
    retry: () => { void refetch(); },
    records: data ?? [],
    fields,
    primary: displayFieldOf(entity, fields),
    label,
    destination: findActionableView(entity, viewId),
    browse: findBrowseView(entity, viewId),
  };
}

// The first field of a kind, by type. Every pattern below picks its columns this way
// rather than by position, because "the second field" is not a description on an entity
// that happens to declare its photograph second.
function firstOfType(fields: readonly FieldContract[], test: RegExp, skip?: string): FieldContract | undefined {
  return fields.find(field => field.name !== skip && test.test(String(field.type ?? '')));
}

const LONG_TEXT_TYPE = /^(?:longText|richText|markdown|multiline)$/iu;
const MONEY_TYPE = /^(?:currency|money|price)$/iu;
const NUMBER_TYPE = /^(?:number|integer|decimal|float|percent|rating)$/iu;
const DATE_TYPE = /^(?:date|datetime|time)$/iu;
const CHROME_TYPE = /^(?:image|file|relation)$/iu;

// ── process ───────────────────────────────────────────────────────────────────
//
// The visitor's own journey, drawn from the state machine their submission will move
// through — `landing-plan.ts` resolves which states and why. Available on 121 of the 198
// ToC packs and rendered by nothing before this, which made it the largest piece of real
// content the corpus was carrying and never showing.
//
// Reads no records on purpose: this is what happens *after* you submit, so it is true
// before a single record exists, which is exactly the state a visitor sees the page in.
//
// Two columns at 390px rather than one, for the step counts that divide by two. A
// four-step rail stacked into four full-width rows is 627px of phone screen for four
// three-character labels, and a stepper that takes a full scroll to read has stopped
// being a diagram. Complete class literals in a lookup, never assembled — see
// `references/visual-foundation.md`.
const STEP_COLUMNS: Record<number, string> = {
  3: 'sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 lg:grid-cols-3',
};

function ProcessSection({ journey }: { journey: LandingJourney }) {
  const columns = STEP_COLUMNS[journey.steps.length] ?? 'sm:grid-cols-2 lg:grid-cols-3';
  return (
    <SectionFrame title={COPY.journey}>
      <ol className={cn('mt-10 grid gap-x-6 gap-y-8', columns)}>
        {journey.steps.map((step, index) => (
          <li
            key={step.state}
            className="relative pt-6 before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-border"
          >
            {/* The dot straddles the rule, so a row of these reads as a rail rather than
                as four unrelated captions. `-top-[7px]` is half the dot minus the rule. */}
            <span aria-hidden="true" className="absolute -top-[7px] start-0 size-3 rounded-full bg-primary" />
            <span className={cn(FIGURE, MICRO_LABEL)}>{String(index + 1).padStart(2, '0')}</span>
            <p className={cn('mt-2', CARD_TITLE)}>{step.label}</p>
          </li>
        ))}
      </ol>
    </SectionFrame>
  );
}

// ── collects ──────────────────────────────────────────────────────────────────
//
// What the product will ask for, as its own band. The hero has carried this as a chip row
// since the corpus audit; promoting it to a section is for the 141-of-198 packs that
// declare exactly one entity — the visitor's own submission — where the chips plus the
// destination index were the entire page. A field's label and whether it is required are
// contract facts, and 「必填」 beside 「上门地址」 is the most useful thing this page can
// honestly say about a form the visitor has not opened yet.
// `Copy`, not `{ zh, en }`: this map is handed straight to `pick`, so its entries are
// variant maps like every other string in the renderer and take a new language the same
// way. Typed as the closed pair it was, adding `tr` here was a type error -- which is the
// right failure, and the reason this migration had to be typechecked rather than only
// pattern-matched.
const TYPE_CAPTION: Record<string, Copy> = {
  currency: { zh: '金额', 'zh-TW': '金額', en: 'Amount', pl: 'Kwota', pt: 'Valor', ko: '금액', fr: 'Montant', de: 'Betrag', it: 'Importo', es: 'Importe', ja: '金額', ar: 'المبلغ', tr: 'Tutar' },
  date: { zh: '日期', 'zh-TW': '日期', en: 'Date', pl: 'Data', pt: 'Data', ko: '날짜', fr: 'Date', de: 'Datum', it: 'Data', es: 'Fecha', ja: '日付', ar: 'التاريخ', tr: 'Tarih' },
  datetime: { zh: '时间', 'zh-TW': '時間', en: 'Date & time', pl: 'Data i godzina', pt: 'Data e hora', ko: '날짜 및 시간', fr: 'Date et heure', de: 'Datum und Uhrzeit', it: 'Data e ora', es: 'Fecha y hora', ja: '日時', ar: 'التاريخ والوقت', tr: 'Tarih ve saat' },
  email: { zh: '邮箱', 'zh-TW': '郵箱', en: 'Email', pl: 'E-mail', pt: 'E-mail', ko: '이메일', fr: 'E-mail', de: 'E-Mail', it: 'Email', es: 'Correo', ja: 'メール', ar: 'البريد الإلكتروني', tr: 'E-posta' },
  phone: { zh: '电话', 'zh-TW': '電話', en: 'Phone', pl: 'Telefon', pt: 'Telefone', ko: '전화', fr: 'Téléphone', de: 'Telefon', it: 'Telefono', es: 'Teléfono', ja: '電話', ar: 'الهاتف', tr: 'Telefon' },
  url: { zh: '链接', 'zh-TW': '鏈接', en: 'Link', pl: 'Link', pt: 'Link', ko: '링크', fr: 'Lien', de: 'Link', it: 'Link', es: 'Enlace', ja: 'リンク', ar: 'رابط', tr: 'Bağlantı' },
  image: { zh: '图片', 'zh-TW': '圖片', en: 'Image', pl: 'Obraz', pt: 'Imagem', ko: '이미지', fr: 'Image', de: 'Bild', it: 'Immagine', es: 'Imagen', ja: '画像', ar: 'صورة', tr: 'Görsel' },
  file: { zh: '附件', 'zh-TW': '附件', en: 'File', pl: 'Plik', pt: 'Arquivo', ko: '파일', fr: 'Fichier', de: 'Datei', it: 'File', es: 'Archivo', ja: 'ファイル', ar: 'ملف', tr: 'Dosya' },
  number: { zh: '数字', 'zh-TW': '數字', en: 'Number', pl: 'Liczba', pt: 'Número', ko: '숫자', fr: 'Nombre', de: 'Zahl', it: 'Numero', es: 'Número', ja: '数値', ar: 'رقم', tr: 'Sayı' },
  percent: { zh: '百分比', 'zh-TW': '百分比', en: 'Percent', pl: 'Procent', pt: 'Percentual', ko: '백분율', fr: 'Pourcentage', de: 'Prozent', it: 'Percentuale', es: 'Porcentaje', ja: '割合', ar: 'نسبة مئوية', tr: 'Yüzde' },
  status: { zh: '状态', 'zh-TW': '狀態', en: 'Status', pl: 'Status', pt: 'Status', ko: '상태', fr: 'Statut', de: 'Status', it: 'Stato', es: 'Estado', ja: '状態', ar: 'الحالة', tr: 'Durum' },
  relation: { zh: '关联', 'zh-TW': '關聯', en: 'Linked', pl: 'Powiązany', pt: 'Vinculado', ko: '연결됨', fr: 'Lié', de: 'Verknüpft', it: 'Collegato', es: 'Vinculado', ja: '関連付け', ar: 'مرتبط', tr: 'İlişkili' },
  boolean: { zh: '是否', 'zh-TW': '是否', en: 'Yes / no', pl: 'Tak / nie', pt: 'Sim / não', ko: '예 / 아니오', fr: 'Oui / non', de: 'Ja / Nein', it: 'Sì / no', es: 'Sí / no', ja: 'はい／いいえ', ar: 'نعم / لا', tr: 'Evet / hayır' },
};

function fieldCaption(field: FieldContract): string {
  const typed = TYPE_CAPTION[String(field.type ?? '').toLowerCase()];
  const kind = typed ? pick(typed) : '';
  const need = field.required ? COPY.required : COPY.optional;
  return kind ? `${kind} · ${need}` : need;
}

function CollectsSection({ entity }: { entity: string }) {
  const fields = visitorFields(entity).slice(0, 9);
  if (fields.length === 0) return null;
  return (
    <SectionFrame title={COPY.collectsHeading}>
      <ul className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(field => (
          <li key={field.name} className="border-t border-border/70 pt-4">
            <p className={CARD_TITLE}>{field.label ?? field.name}</p>
            <p className={cn('mt-1', MICRO_LABEL)}>{fieldCaption(field)}</p>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}

// ── pricing ───────────────────────────────────────────────────────────────────
//
// A money field with nothing to look at. The price is the largest thing in the card and
// carries `FIGURE`'s tabular numerals so a row of them aligns on the decimal instead of
// wandering; the fields under it are the plan's own short facts, not a copywriter's
// feature list. The call to action is the *page's*, not this entity's — a visitor picking
// a plan is being sent to the same form the hero sends them to.
function PricingSection(
  { entity, viewId, title, action }:
  { entity: string; viewId: string; title?: string; action: ViewContract | null },
) {
  const { permissions, isPending, isError, retry, records, fields, primary, label, destination, browse } = useSectionData(entity, viewId, title);
  if (isPending) return <SectionSkeleton title={label} />;
  if (isError) return <SectionLoadFailure title={label} onRetry={retry} />;
  if (records.length === 0) return permissions.canCreate ? <EmptySection entity={entity} title={label} destination={destination} /> : null;
  if (!permissions.canRead) return null;
  const money = firstOfType(fields, MONEY_TYPE, primary?.name);
  const blurb = firstOfType(fields, LONG_TEXT_TYPE, primary?.name);
  const link = linkFieldOf(fields, primary?.name ?? null);
  const taken = new Set([primary?.name, money?.name, blurb?.name, link?.name]);
  const facts = fields.filter(field =>
    !taken.has(field.name)
    && !CHROME_TYPE.test(String(field.type ?? ''))).slice(0, 4);
  const shown = records.slice(0, 4);
  return (
    <SectionFrame title={label} browse={browse}>
      <div className={cn('mt-10 grid gap-6 sm:grid-cols-2', shown.length >= 3 ? 'lg:grid-cols-3' : '')}>
        {shown.map(record => (
          <div key={record.id} data-record-id={record.id} className={cn(SURFACE, 'flex flex-col p-6 sm:p-7')}>
            <p data-field-value={primary?.name} className={CARD_TITLE}>
              {formatFieldValue(record[primary?.name ?? 'id'], { type: primary?.type })}
            </p>
            {money && (
              <>
                <p data-field-value={money.name} className={cn(FIGURE, 'mt-4 text-3xl font-semibold tracking-tight')}>
                  {formatFieldValue(record[money.name], { type: money.type, currency: money.currency })}
                </p>
                <p className={cn('mt-1', MICRO_LABEL)}>{money.label ?? money.name}</p>
              </>
            )}
            {blurb && blurbText(record, blurb) && (
              <p data-field-value={blurb.name} className={cn('mt-5 line-clamp-3 leading-relaxed', BODY_MUTED)}>
                {blurbText(record, blurb)}
              </p>
            )}
            {facts.length > 0 && (
              <dl className="mt-5 space-y-2">
                {facts.map(field => (
                  <div key={field.name} className="flex items-baseline justify-between gap-4">
                    <dt className={MICRO_LABEL}>{field.label ?? field.name}</dt>
                    <dd data-field-value={field.name} className="min-w-0 text-end text-sm">
                      {formatFieldValue(record[field.name], { type: field.type })}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {link && externalHrefOf(record[link.name]) && (
              <CardLink field={link} value={record[link.name]} className="mt-6" />
            )}
            {action && (
              <ViewLink to={action.id} className={cn(CTA_SECONDARY, 'mt-6 w-full justify-center')}>
                {ctaLabel(action)}
              </ViewLink>
            )}
          </div>
        ))}
      </div>
    </SectionFrame>
  );
}

// ── faq ───────────────────────────────────────────────────────────────────────
//
// A reading column, not a grid: questions are read one after another, and three of them
// side by side in cards is the layout that made a page of answers look like a product
// catalogue. `<details>`/`<summary>` rather than a state hook — native disclosure is
// keyboard-operable, works before hydration, and carries no handler for the inert-control
// gate to find missing. The first one opens so the section is not a list of closed bars.
function FaqSection(
  { entity, viewId, title }: { entity: string; viewId: string; title?: string },
) {
  const { permissions, isPending, isError, retry, records, fields, primary, label, destination, browse } = useSectionData(entity, viewId, title);
  if (isPending) return <SectionSkeleton title={label} />;
  if (isError) return <SectionLoadFailure title={label} onRetry={retry} />;
  if (records.length === 0) return permissions.canCreate ? <EmptySection entity={entity} title={label} destination={destination} /> : null;
  if (!permissions.canRead) return null;
  const question = primary;
  const answer = firstOfType(fields, LONG_TEXT_TYPE, question?.name)
    ?? fields.find(field => field.name !== question?.name
      && !CHROME_TYPE.test(String(field.type ?? '')));
  const shown = records.slice(0, 8);
  // Not `SectionFrame`: a reading column is `max-w-3xl` and the band is `max-w-6xl`, so
  // heading-above-column left half the width of a 1440 page empty and read as a section
  // that had failed to load. The heading moves beside the questions instead — the layout
  // an editorial FAQ uses anyway — and the column keeps its measure. Below `lg` it is one
  // column again, which is what 390 and 768 already looked right as.
  return (
    <section>
      <div className={cn(LANDING_BAND, LANDING_RHYTHM,
        'grid gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]')}
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 lg:block">
          <h2 className={SECTION_TITLE}>{label}</h2>
          {browse && (
            <ViewLink
              to={browse.id}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline lg:mt-3"
            >
              {COPY.browse}
            </ViewLink>
          )}
        </div>
        <div className="max-w-3xl space-y-3">
        {shown.map((record, index) => (
          <details
            key={record.id}
            data-record-id={record.id}
            open={index === 0}
            className={cn(SURFACE, 'group px-5 py-2')}
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 [&::-webkit-details-marker]:hidden">
              <span data-field-value={question?.name} className={CARD_TITLE}>
                {formatFieldValue(record[question?.name ?? 'id'], { type: question?.type })}
              </span>
              <span
                aria-hidden="true"
                className="shrink-0 text-muted-foreground transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            {answer && (
              <p data-field-value={answer.name} className={cn('pb-5 pe-10 leading-relaxed', BODY_MUTED)}>
                {formatFieldValue(record[answer.name], { type: answer.type })}
              </p>
            )}
          </details>
        ))}
        </div>
      </div>
    </section>
  );
}

// ── testimonial ───────────────────────────────────────────────────────────────
//
// The quote is the content and everything else is attribution, so the prose is set at
// reading size above the name rather than clamped to three lines under a title the way a
// catalogue card does it. Two columns at most: a wall of six short quotes reads as filler.
function TestimonialSection(
  { entity, viewId, title }: { entity: string; viewId: string; title?: string },
) {
  const { permissions, isPending, isError, retry, records, fields, primary, label, destination, browse } = useSectionData(entity, viewId, title);
  if (isPending) return <SectionSkeleton title={label} />;
  if (isError) return <SectionLoadFailure title={label} onRetry={retry} />;
  if (records.length === 0) return permissions.canCreate ? <EmptySection entity={entity} title={label} destination={destination} /> : null;
  if (!permissions.canRead) return null;
  const author = primary;
  const quote = firstOfType(fields, LONG_TEXT_TYPE, author?.name);
  const score = firstOfType(fields, NUMBER_TYPE, author?.name);
  const shown = records.slice(0, 4);
  return (
    <SectionFrame title={label} browse={browse}>
      <div className="mt-10 grid gap-6 md:grid-cols-2 lg:[&:has(>*:nth-child(3)):not(:has(>*:nth-child(4)))]:grid-cols-3">
        {shown.map(record => (
          <figure key={record.id} data-record-id={record.id} className={cn(SURFACE, 'flex flex-col p-6 sm:p-8')}>
            {quote && (
              <blockquote data-field-value={quote.name} className="text-lg leading-relaxed text-pretty">
                {formatFieldValue(record[quote.name], { type: quote.type })}
              </blockquote>
            )}
            <figcaption className="mt-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border/70 pt-4">
              <span data-field-value={author?.name} className={CARD_TITLE}>
                {formatFieldValue(record[author?.name ?? 'id'], { type: author?.type })}
              </span>
              {score && (
                <span className={cn(FIGURE, MICRO_LABEL)}>
                  <span data-field-value={score.name}>{formatFieldValue(record[score.name], { type: score.type })}</span>
                  {' '}
                  {score.label ?? score.name}
                </span>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
    </SectionFrame>
  );
}

// ── schedule ──────────────────────────────────────────────────────────────────
//
// Dated things belong in a column ordered by their date, with the date in the reading
// position a timetable puts it. A card grid loses the ordering that is the entity's whole
// point — which is what a 「近期活动」 entity got before this.
function ScheduleSection(
  { entity, viewId, title }: { entity: string; viewId: string; title?: string },
) {
  const { permissions, isPending, isError, retry, records, fields, primary, label, destination, browse } = useSectionData(entity, viewId, title);
  if (isPending) return <SectionSkeleton title={label} />;
  if (isError) return <SectionLoadFailure title={label} onRetry={retry} />;
  if (records.length === 0) return permissions.canCreate ? <EmptySection entity={entity} title={label} destination={destination} /> : null;
  if (!permissions.canRead) return null;
  const when = firstOfType(fields, DATE_TYPE, primary?.name);
  const blurb = firstOfType(fields, LONG_TEXT_TYPE, primary?.name);
  const shown = records.slice(0, 6);
  return (
    <SectionFrame title={label} browse={browse}>
      <ul className="mt-8 grid gap-3">
        {shown.map(record => (
          <li
            key={record.id}
            data-record-id={record.id}
            className={cn(SURFACE, 'flex min-h-16 flex-wrap items-baseline gap-x-8 gap-y-1 px-5 py-4')}
          >
            {when && (
              <span data-field-value={when.name} className={cn(FIGURE, 'w-32 shrink-0 text-sm text-muted-foreground')}>
                {formatFieldValue(record[when.name], { type: when.type })}
              </span>
            )}
            <span data-field-value={primary?.name} className={CARD_TITLE}>
              {formatFieldValue(record[primary?.name ?? 'id'], { type: primary?.type })}
            </span>
            {blurb && blurbText(record, blurb) && (
              <span data-field-value={blurb.name} className={cn('w-full line-clamp-2 leading-relaxed sm:w-auto sm:flex-1', BODY_MUTED)}>
                {blurbText(record, blurb)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}

// One place the plan turns into markup, so the main component stays a page and not a
// switch statement. `catalogue` keeps `ContentSection` — the card grid was never the
// wrong layout for a photographed catalogue, it was the wrong layout for everything else.
function LandingSection(
  { section, viewId, journey, action }:
  { section: LandingSectionPlan; viewId: string; journey: LandingJourney | null; action: ViewContract | null },
) {
  switch (section.pattern) {
    case 'process':
      return journey ? <ProcessSection journey={journey} /> : null;
    case 'collects':
      return <CollectsSection entity={section.entity} />;
    case 'pricing':
      return <PricingSection entity={section.entity} viewId={viewId} title={section.title} action={action} />;
    case 'faq':
      return <FaqSection entity={section.entity} viewId={viewId} title={section.title} />;
    case 'testimonial':
      return <TestimonialSection entity={section.entity} viewId={viewId} title={section.title} />;
    case 'schedule':
      return <ScheduleSection entity={section.entity} viewId={viewId} title={section.title} />;
    case 'catalogue':
    default:
      return <ContentSection entity={section.entity} viewId={viewId} title={section.title} />;
  }
}

// One place that answers "what is this View about", because the directory needs it twice:
// once inside a card to label the destination, and once outside to decide whether the
// grid reserves an icon column at all.
function entityLabelOf(view: ViewContract): string {
  const entity = view.entities[0] ?? '';
  return CONTRACT.entities.find(candidate => candidate.name === entity)?.label ?? entity;
}

// One destination, hidden when this actor may not read what is behind it.
//
// A child component rather than a filter in the parent, for the same reason
// `ContentSection` is one: `usePermissions` is a hook and the number of destinations is
// decided by the contract, so asking per destination has to happen per component. The
// grant checked is `canRead`, which is the question a link asks — `ViewRenderer` refuses
// a route this role cannot reach anyway, so the cost of getting this wrong is a card that
// leads to 无权访问 rather than a leak.
function DestinationCard({ view, reserveIcon }: { view: ViewContract; reserveIcon: boolean }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const label = entityLabelOf(view);
  const Icon = entityIcon(label);
  // `canRead` alone is the wrong question for a form, and a consumer product is mostly
  // forms: on a real pet-boarding pack the visitor role holds `create: true, read: false`
  // on the booking entity — correct data, because a visitor submits a booking and must
  // not read anyone else's — and the directory silently dropped 预约宠物寄养, the one
  // destination the page's own call to action points at. A surface you may write to is a
  // destination whether or not you may read what is already there.
  const reachable = permissions.canRead
    || (CANONICAL_KIND[view.id] === 'Form' && permissions.canCreate);
  if (!reachable) return null;
  return (
    <ViewLink
      to={view.id}
      className={cn(
        'flex min-h-11 items-start gap-4 border bg-background p-5 transition-colors',
        'hover:border-primary/40 hover:bg-accent/40',
        SURFACE_RADIUS,
      )}
    >
      {/* `entityIcon` returns null rather than guessing (icons.tsx: a wrong icon asserts
          something false), so a grid mixes matched and unmatched destinations — and the
          unmatched ones started their title 36px to the left of their neighbours', in the
          same row, which reads as a rendering fault rather than as a missing icon. The
          slot is reserved for all of them or for none of them; whether any icon exists is
          a question about the whole grid, so `DirectorySection` answers it once. */}
      {Icon
        ? <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
        : reserveIcon && <span aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
      <span className="min-w-0">
        <span className="block text-base font-medium leading-snug">{view.title}</span>
        {/* Only when it says something the title did not. A View titled 「服务区域」 over
            an entity labelled 「服务区域」 printed the same three characters twice, one
            above the other, in two type sizes — which reads as a rendering fault, not as
            a subtitle. The pair is common: a pack names its list View after its entity. */}
        {label && label !== view.title && (
          <span className="mt-1 block text-sm text-muted-foreground">{label}</span>
        )}
      </span>
    </ViewLink>
  );
}

// The destination index, and on most of this corpus the entire body of the page.
//
// 157 of 164 ToC landing Views render no content section at all (see the file header),
// so what shipped was a hero above nothing. Every one of those products has other Views —
// a form, a catalogue, a comparison — and the only place they appeared was the header
// nav, at 14px, right-aligned, sharing a row with the role switcher. Naming them on the
// page, with the entity each one is about and the icon `icons.tsx` already matches from
// that entity's label, is a landing-page section built entirely from contract facts.
//
// Ordered rather than listed in contract order: a Form is what a consumer landing page
// is for, a catalogue is what it shows, and everything else follows. Capped at six so
// this stays an index and not a second navigation.
//
// `[&:not(:has(a))]:hidden` is the same reasoning as the `nth-of-type` stripe above —
// each card decides for itself whether it renders, so the heading cannot know in advance
// whether anything will be under it, and CSS can. A role that may read none of these
// entities gets no heading over an empty grid.
//
// `exclude` carries the hero's own two links. The index is *the other places*, and on a
// measured product it was not: a moving-service landing page whose visitor may read
// nothing it submits dropped every card but one — 提交上门预约, the exact View the hero's
// primary button already points at, alone in a three-column grid two screens further
// down. Naming the hero's destinations a second time never adds a destination; it only
// costs the section its reason to exist, and on a one-destination product it costs the
// page a whole redundant band. When nothing else is left the `:has(a)` rule below hides
// the heading with it.
const DIRECTORY_ORDER = ['Form', 'Gallery', 'List', 'Board', 'Calendar', 'Timeline', 'Chart', 'Attachments', 'Detail'];
/**
 * A band of copy the pack wrote, drawn as a heading and a grid of items.
 *
 * One layout for every kind, and that is a decision rather than a shortcut. The
 * catalogue's vocabulary is open — `features`, `pricing`, `stats`, `testimonials`,
 * `timeline`, `newsletter`, and a tail behind them — and each of those *could* have a
 * bespoke arrangement. What they share is the only thing this component actually has:
 * a title, an optional subtitle, and items of `{title, description, badge}`. Inventing
 * a pricing table out of a title and a description would be inventing the prices.
 *
 * So the band draws what was written, and the kinds that need a mechanism this has no
 * access to — `lead-form`, `booking`, `gallery` (which needs images the projection does
 * not carry) — never reach here: `planLanding` drops a section with no items and no
 * title, and the page's real call to action is resolved from the consumer role's grants.
 *
 * `<section>`, so it takes its turn in the alternating background the parent applies by
 * `nth-of-type`. Nothing here is clickable: an item is copy, and a control wired to a
 * label the pack wrote is the inert button this whole flow refuses.
 */
// The band's own buttons, where the pack wrote any.
//
// Copy, never behaviour — the contract says so and this keeps it: the *label* is the
// pack's, and the destination is the one the page already resolved from the consumer
// role's grants (`actionView`). With no such destination there is nothing to link to, so
// nothing is drawn: an inert button carrying a call to action is the one thing worse than
// no button, and every gate in this directory exists to refuse it.
function DeclaredBand(
  { band, action }: { band: DeclaredContent; action: { id: string } | null },
) {
  const stat = band.kind === 'stats';
  return (
    <section className={LANDING_RHYTHM}>
      <div className={LANDING_BAND}>
        {band.title && <h2 className={TITLE_SECTION}>{band.title}</h2>}
        {band.subtitle && (
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground">
            {band.subtitle}
          </p>
        )}
        {band.items.length > 0 && (
          <dl className={cn(
            'mt-8 grid gap-6',
            // A stat row is a handful of short figures and reads as a row; everything
            // else is prose and reads as a card grid.
            stat ? 'grid-cols-2 md:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3',
          )}>
            {band.items.map((item, index) => (
              <div key={`${item.title ?? ''}-${index}`} className={stat ? '' : cn(SURFACE, SURFACE_PAD)}>
                {item.badge && <p className={MICRO_LABEL}>{item.badge}</p>}
                {item.title && (
                  <dt className={cn(stat ? FIGURE_LEAD : 'text-base font-semibold text-foreground', item.badge && 'mt-1')}>
                    {item.title}
                  </dt>
                )}
                {item.description && (
                  <dd className={cn('text-sm leading-relaxed text-pretty text-muted-foreground', item.title && 'mt-2')}>
                    {item.description}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        )}
        {action && (band.actionLabels?.length ?? 0) > 0 && (
          <div className="mt-8 flex flex-wrap gap-3">
            {band.actionLabels!.map((label, index) => (
              <ViewLink
                key={`${label}-${index}`}
                to={action.id}
                className={index === 0 ? CTA_PRIMARY : CTA_SECONDARY}
              >
                {label}
              </ViewLink>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function DirectorySection(
  { viewId, exclude, excludeEntities }:
  { viewId: string; exclude: readonly string[]; excludeEntities: string },
) {
  // Joined to a string so the memo has a value dependency rather than an array
  // identity one; View ids are slugs, so a comma cannot appear inside one. Entity names
  // arrive already joined, for the same reason.
  const excluded = exclude.join(',');
  const destinations = useMemo(() => CONTRACT.views
    .filter(candidate => candidate.id !== viewId && candidate.entities.length > 0)
    .filter(candidate => !excluded.split(',').includes(candidate.id))
    // A View drops out when *every* entity it shows already has a section above. A
    // multi-entity View that also covers something the body did not is still a
    // destination the page owes the reader.
    .filter(candidate => {
      const shown = excludeEntities ? excludeEntities.split(',') : [];
      if (shown.length === 0) return true;
      return !candidate.entities.every(entity => shown.includes(entity));
    })
    // The same consumer-reachability rule the hero's two links use, applied here for the
    // same browser-verified reason: an operator-only View (`navigation.roles` naming a
    // role the consumer is not) rendered as a card and opened 无权访问. `canRead` on the
    // card below cannot catch it — an entity the visitor reads can still have a View the
    // visitor's navigation does not.
    .filter(candidate => consumerReaches(candidate.id))
    .slice()
    .sort((a, b) => {
      const rank = (view: ViewContract) => {
        const index = DIRECTORY_ORDER.indexOf(CANONICAL_KIND[view.id] ?? '');
        return index === -1 ? DIRECTORY_ORDER.length : index;
      };
      return rank(a) - rank(b);
    })
    .slice(0, 6), [viewId, excluded, excludeEntities]);
  const reserveIcon = destinations.some(destination => entityIcon(entityLabelOf(destination)));
  if (destinations.length === 0) return null;
  return (
    <section className="[&:not(:has(a))]:hidden">
      <div className={cn(LANDING_BAND, LANDING_RHYTHM)}>
        <h2 className={SECTION_TITLE}>{COPY.directory}</h2>
        {/* Column count follows the number of cards that actually rendered — each
            one drops itself on a missing grant, so the count is not known here. A
            lone card in a three-column grid reads as two failed cards. */}
        <div className="mt-8 grid max-w-md gap-4 [&:has(>*:nth-child(2))]:max-w-none sm:[&:has(>*:nth-child(2))]:grid-cols-2 lg:[&:has(>*:nth-child(3))]:grid-cols-3">
          {destinations.map(destination => (
            <DestinationCard key={destination.id} view={destination} reserveIcon={reserveIcon} />
          ))}
        </div>
      </div>
    </section>
  );
}

export function ToCLandingView({ view }: { view: ViewContract }) {
  // The whole composition, decided in one contract read before anything renders:
  // which entity the call to action submits, which photograph the hero may claim, which
  // pattern draws each content entity and in what order, and whether the visitor's
  // submission has a journey worth showing. `landing-plan.ts` carries the reasoning and
  // the corpus counts behind each of those; this component renders the answer.
  //
  // Measured over the 198 ToC packs, the plan takes the page from 143 with **no body at
  // all** — a hero and a destination index, nothing between them — to none, and from one
  // repeated card grid to a page whose sections differ from each other structurally.
  const plan = useMemo(
    () => planLanding(CONTRACT, {
      viewEntities: view.entities, regions: view.regions, sections: view.sections, primaryEntity: view.landing?.entity,
    }),
    [view.entities, view.regions, view.sections, view.landing?.entity],
  );
  const {
    primaryEntity, heroMedia, heroChips, journey, sections, heroCopy, declaredContent,
  } = plan;
  // Whether the hero has a right-hand column at all, which is a layout question and not a
  // question about *which* picture. A record's photograph and the page's own both fill it,
  // and every `heroMedia ? ... : ...` below was really asking this.
  const heroSplit = Boolean(heroMedia) || Boolean(PAGE_HERO_PHOTO);

  const declaredBrowse = view.landing?.browseView
    ? consumerDestinations(primaryEntity ?? '', view.id).find(candidate => candidate.id === view.landing?.browseView)
    : null;
  const actionView = declaredBrowse ?? (primaryEntity ? findActionableView(primaryEntity, view.id) : null);
  // Two independent reasons the quieter half of the hero should not be there, and the
  // page hit both on different products.
  //
  // It asks a *read* question, and `consumerDestinations` only answers a navigation one.
  // On a real moving-service product the visitor role holds `create: true, read: false`
  // on the entity it submits — correct data, a visitor files a request and must not read
  // anyone else's — and the header nav still lists the List View over it, so
  // `findBrowseView` handed the hero 查看全部 pointing straight at 无权访问. Caught in a
  // 1440 screenshot of a generated product, not reasoned about. `DestinationCard` has
  // held the same test per card since the directory had the same bug; this is that test
  // applied to the one link that was not going through it. The Form-kind exemption there
  // deliberately does not apply here: `BROWSE_KINDS` never returns a Form, and a page you
  // may write to but not read is not a "see all".
  //
  // And it has to be a different offer from the loud half. The two searches are
  // deliberate mirror images — one prefers a Form, the other refuses one — and they still
  // meet in the middle whenever the product has no Form at all. Measured on a generated
  // coffee roastery whose four Views are all `List`: the primary entity's only consumer
  // surface was `/tasting-console`, so `findActionableView` fell through to it and
  // `findBrowseView` picked it as a browse kind, and the hero rendered 立即咨询 and
  // 查看全部 side by side, both pointing at the same page. Two buttons that do the same
  // thing are worse than one, because the reader has to work out that they are the same
  // before deciding.
  const primaryPermissions = usePermissions(primaryEntity ?? '');
  const browseCandidate = primaryEntity && primaryPermissions.canRead
    ? findBrowseView(primaryEntity, view.id)
    : null;
  const browseView = browseCandidate?.id === actionView?.id ? null : browseCandidate;
  // 没有可提交的实体、也没有同实体的目录时，hero 一颗按钮都没有 —— 一个纯目录站（联盟商品站、
  // 餐厅菜单、作品集）的访客什么也不创建，于是首屏只剩标题和一句话，唯一的去处是页头导航。
  // 「landing 上没有任何行动号召」正是这个组件不允许出现的那一种失败（见 `primaryEntityOf`
  // 的注释），所以回落到导航：访客够得着的第一条、且既不是这一页也不是访客角色自己落地页的
  // 条目，用它自己的标签做主按钮。实测（联盟商品目录，访客零创建权）：hero 从零按钮变成
  // 「查看目录」。
  const navigationFallback = actionView || browseView ? null : (() => {
    const consumerLanding = CONTRACT.roleLandingViews?.[CONTRACT.defaultRole ?? ''];
    return CONTRACT.navigation.find(entry => entry.view !== view.id && entry.view !== consumerLanding
      && consumerReaches(entry.view) && CONTRACT.views.some(candidate => candidate.id === entry.view)) ?? null;
  })();
  // What the hero says under the title when the contract carries no subtitle — which is
  // the ordinary case, not the exception. `CONTRACT.subtitle` is null on the majority of
  // derived products, and a hero of one line plus one button is the whole reason these
  // pages read as unfinished.
  //
  // Shown when the hero would otherwise be a title and a button — either half of the
  // composition being absent is enough — and *not* when the plan already gave the page a
  // `collects` section, which is the same list at full size. Saying it twice on one page
  // was the first thing that looked wrong when both existed.
  //
  // `PRODUCT_PROMISE` is the sentence the person who asked for this product wrote about
  // it, baked in at scaffold time from the run's own requirement baseline (see
  // `readProductPromise` in scripts/render-app.mjs). It outranks the chips and it is
  // outranked by `CONTRACT.subtitle`, which is a domain author's considered copy where a
  // pack ships one — 3 of 4 measured runs had `subtitle: null` and a promise.
  //
  // The chips stay for the run with neither, which is what they were built for. What
  // they stop doing is standing in for a sentence that already exists: a coffee brand's
  // hero read 「我们会记录」 over pills labelled 称呼 / 联系电话 / 期望到店日期, which is a
  // booking form's field list printed where the product's promise belongs. The two halves
  // guard different voids and only one of them is what a sentence fills: `!heroMedia` is
  // the empty *right column* (144 of 164 packs declare no image anywhere), and `!promise`
  // is the empty *left* one.
  //
  // Suppressing the row on a page with a sentence and a photograph was only half the
  // answer, and the diving-club run showed the other half: it had a sentence, so this gate
  // let the pills through on `!heroMedia` alone, and the pills were the booking form's
  // labels again. *Whether* to fill the void is decided here; *what may fill it* is
  // `plan.heroChips`, which never answers with a schema. Both have to hold — this one
  // because a full hero needs no filler, that one because filler is not a licence.
  const heroDestinations = useMemo(
    () => [actionView?.id, browseView?.id].filter((id): id is string => Boolean(id)),
    [actionView?.id, browseView?.id],
  );
  // The entities the body already showed. `DirectorySection` excluded the hero's two
  // links and nothing else, so on a product whose catalogue sections *are* its Views the
  // page drew 寄养房型 as a section of photographed cards and then, one band later, drew
  // 「你可以在这里做什么」 holding a single card also labelled 寄养房型 pointing at the
  // same List. A destination index is for what the page has *not* already shown; a
  // second entry for a section the reader just scrolled through reads as the page having
  // lost its place. Sections whose pattern is `process` or `collects` are captions on the
  // primary entity rather than a tour of its records, so they do not consume its
  // directory entry.
  const sectionEntities = useMemo(
    () => sections
      .filter(section => section.pattern !== 'process' && section.pattern !== 'collects')
      .map(section => section.entity)
      .join(','),
    [sections],
  );
  const promise = CONTRACT.subtitle ?? PRODUCT_PROMISE;
  const hasCollectsSection = sections.some(section => section.pattern === 'collects');
  // An actual record photograph is already a business surface. A page-level photograph
  // is not: it is deliberately held outside the fixture records and carries neither an
  // identity nor a caption. Treating both as `heroSplit` used to suppress the only real
  // product facts in the first screen whenever PAGE_HERO_PHOTO existed. The freediving
  // lane made the distinction measurable at 1280×720: decorative photograph present,
  // first record below the fold, `hasWork=false`. So only `heroMedia` may discharge the
  // preview; a decorative photograph sits beside the compact record proof instead of
  // replacing it. The collects section still owns form field labels, and `heroChipsOf`
  // still guarantees this row contains records rather than a schema.
  const showHeroChips = Boolean(heroChips) && !hasCollectsSection && !heroMedia;

  return (
    <ViewRoot viewId={view.id}>
      {/* Shares the shell header's own bg-muted/40 with no border between them (see
          render-app.mjs's appTsx) so the nav and this hero read as one top-fold
          surface, not a plain bar sitting above an unrelated section.
          A gradient rather than the flat tint it used to be, and the `border-b` that
          used to close it is gone with it: the fill starts at exactly the header's own
          `bg-muted/40` — so the seam between them stays invisible — and fades to the
          page background by the bottom edge, which ends the hero without drawing a rule
          across the page. A hard border under a tinted band reads as the top of a table. */}
      <section className="bg-gradient-to-b from-muted/40 to-background pb-12 pt-14 sm:pb-16 sm:pt-20">
        {/* Two columns when the product has a photograph to show, centred text when it
            does not. The centred form was the only form, and on a product with no image
            anywhere it produced a ~540px band holding a title, a subtitle and a button —
            correct, and reading as an unfinished page, because there was nothing in it to
            look at. The picture is the difference between a hero and a large empty area;
            the vertical padding is a second-order fix and was reduced with it. `heroMedia`
            is decided from the contract (does any entity here declare an `image` field),
            so the grid only splits when there is something to put in the other half.
            When it does not split, `FieldChips` below fills the same space with the
            fields the product records — 144 of 164 ToC landings take that branch. */}
        <div className={cn(LANDING_BAND, heroSplit
          ? 'grid items-center gap-10 md:grid-cols-2'
          : 'max-w-3xl text-center')}
        >
          <div>
            {/* The pack's own headline when it wrote one, the product's name otherwise.
                `CONTRACT.name` is correct and generic — it is the product, not a
                sentence about it — and 130 of the catalogue's ToC packs have written the
                sentence and had it dropped at the contract projection. A pack headline
                is often two lines by intent, so newlines survive as line breaks rather
                than collapsing into one run. */}
            {/* `break-words`: a declared hero title is the pack's own sentence and can carry
                a word longer than a 320px column — measured as a major overflow finding on
                a page whose title is 「…Ofertas Abaixo da FIPE」. */}
            <h1 className={cn(TITLE_HERO, 'break-words', heroCopy?.title && 'whitespace-pre-line')}>
              {heroCopy?.title ?? CONTRACT.name}
            </h1>
            {(heroCopy?.subtitle ?? promise) && (
              <p className={cn(
                'mt-5 text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl',
                heroSplit ? '' : 'mx-auto max-w-2xl',
                heroCopy?.subtitle && 'whitespace-pre-line',
              )}>
                {heroCopy?.subtitle ?? promise}
              </p>
            )}
            {/* Two voices, and the plan picked which one before anything rendered, so a
                component decides nothing and its `useRecords` stays unconditional — the
                pattern `RecordImage` above uses for the same reason. There is no lead-in
                over either: 「我们会记录」 was a caption for a row of field *labels*, and
                with the labels gone it is a sentence fragment describing nothing. Above
                real values it was worse than that — a promise about data collection,
                where the values are there to say what the product offers. */}
            {/* The hero band's own bullets and badges. The pack wrote them under the
                promise and the page dropped them: `declaredContent` filters the hero band
                out because its title replaces the page's, and the items went with it. */}
            {/* `min-w-0` on the item and `break-words` on its text: a bullet is a whole
                sentence on these packs, and at 360px an unbreakable flex child pushes the
                page wider than the viewport — a major overflow finding, measured. */}
            {(heroCopy?.items?.length ?? 0) > 0 && (
              <ul className={`mt-8 flex flex-wrap gap-x-6 gap-y-3 ${heroSplit ? '' : 'justify-center'}`}>
                {heroCopy!.items!.map((item, index) => (
                  <li key={`${item.title ?? item.badge ?? ''}-${index}`} className="flex min-w-0 max-w-full flex-col break-words">
                    {item.badge && <span className={MICRO_LABEL}>{item.badge}</span>}
                    {item.title && (
                      <span className="text-sm font-medium text-foreground">{item.title}</span>
                    )}
                    {item.description && (
                      <span className="text-sm text-muted-foreground">{item.description}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {/* A row, not a single button. The primary action is the page's reason to
                exist and keeps the filled pill; a reader who is not ready to act yet had
                nowhere to go but the header nav, so the catalogue over the same entity —
                when the product has one — sits beside it as the quieter half. */}
            {(actionView || browseView || navigationFallback) && (
              <div className={`mt-10 flex flex-wrap items-center gap-3 ${heroSplit ? '' : 'justify-center'}`}>
                {actionView && (
                  <ViewLink to={actionView.id} className={CTA_PRIMARY}>
                    {/* The pack's own word for its primary button, where it wrote one:
                        「QUERO RECEBER AS OFERTAS」 is the sentence that converts, and the
                        resolved view title is the fallback, not the other way round. */}
                    {heroCopy?.actionLabels?.[0] ?? view.landing?.ctaLabel ?? ctaLabel(actionView)}
                  </ViewLink>
                )}
                {browseView && (
                  <ViewLink to={browseView.id} className={CTA_SECONDARY}>
                    {heroCopy?.actionLabels?.[1] ?? COPY.browse}
                  </ViewLink>
                )}
                {!actionView && !browseView && navigationFallback && (
                  <ViewLink to={navigationFallback.view} className={CTA_PRIMARY} data-navigation-fallback="">
                    {navigationFallback.label}
                  </ViewLink>
                )}
              </div>
            )}
            {/* Proof follows the primary decision instead of interrupting it. At phone
                width this keeps the authored promise → CTA sequence intact, then puts
                real offers in the same first screen before the atmospheric photograph. */}
            {showHeroChips && heroChips?.mode === 'record' && (
              <HeroChips entity={heroChips.entity} centered={!heroSplit} imageField={null} />
            )}
            {showHeroChips && heroChips?.mode === 'offers' && (
              <HeroOfferChips entity={heroChips.entity} centered={!heroSplit} />
            )}
          </div>
          {heroMedia && primaryEntity && (
            <RecordImage
              entity={primaryEntity}
              field={heroMedia.field}
              className={cn('aspect-[4/3] w-full object-cover', SURFACE_RADIUS)}
            />
          )}
          {/* The page's own photograph, when no record's will do.
              `heroMedia` is a picture *of a record* and takes precedence: a hero showing
              the thing the page is about beats one showing the category it belongs to.
              It is also null on most photographed products — every image entity becomes a
              catalogue section and the rule disqualifies all of them — which is the case
              this covers. Baked at scaffold time from the product's own words, from the
              end of the pool the records deal from the front of; see `PAGE_HERO_PHOTO` in
              scripts/render-app.mjs.
              No `data-record-id` and no caption, deliberately: it is not a record, and
              labelling it as one is the thing the fold audit reads for. */}
          {!heroMedia && PAGE_HERO_PHOTO && (
            <img
              src={PAGE_HERO_PHOTO}
              alt=""
              loading="eager"
              className={cn('aspect-[4/3] w-full object-cover', SURFACE_RADIUS)}
              onError={event => { (event.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
          )}
        </div>
      </section>

      {/* The alternating tint is a `nth-of-type` rule on the parent, not a `tone` prop
          computed from the array index: a section decides for itself whether it renders
          (no read grant, no records), so index N is not the same as *rendered* position
          N, and an index-driven stripe put two plain bands back to back the moment one in
          the middle dropped out. CSS counts only the elements that actually exist. */}
      <div className="[&>section:nth-of-type(even)]:bg-muted/30">
        {/* The pack's own bands, above the entity-composed ones. Order is deliberate: a
            pack that wrote 「为什么选择我们」 and a pricing table wrote them as the page's
            argument, and the record grids underneath are the evidence for it. Empty on
            every product whose pack declares no `sections`, which is every ToB one. */}
        {declaredContent.map(band => (
          <DeclaredBand key={band.key} band={band} action={actionView} />
        ))}
        {view.landing?.collections?.map(collection => (
          <ContentSection key={collection.id} entity={collection.entity} viewId={view.id} title={collection.title} collection={collection} />
        ))}
        {(view.landing?.collections?.length ? [] : sections).map(section => (
          <LandingSection
            key={section.key}
            section={section}
            viewId={view.id}
            journey={journey}
            action={actionView}
          />
        ))}
        <DirectorySection
          viewId={view.id}
          exclude={heroDestinations}
          excludeEntities={sectionEntities}
        />
      </div>

      {/* The page ends on the thing it is for. A visitor who read to the bottom has
          passed the hero's call to action and, before this, arrived at the end of the
          document with no way to act on what they just read — which on the 157 packs
          whose body is the destination index alone means the CTA appeared exactly once,
          above the fold. Its own band rather than a section inside the striped wrapper:
          the stripe alternates, and the closing call to action is not a content section
          taking its turn. */}
      {actionView && (
        <section className="bg-muted/40">
          <div className={cn(LANDING_BAND, LANDING_RHYTHM, LANDING_GAP,
            'flex flex-col items-center text-center')}
          >
            <p className={SECTION_TITLE}>{COPY.ready}</p>
            <ViewLink to={actionView.id} className={CTA_PRIMARY}>{view.landing?.ctaLabel ?? ctaLabel(actionView)}</ViewLink>
          </div>
        </section>
      )}
    </ViewRoot>
  );
}
