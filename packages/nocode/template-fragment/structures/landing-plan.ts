// What the ToC landing page is made of, decided from the contract alone.
//
// `toc-landing-view.tsx` used to answer that inline: hero, then one card grid per
// content entity, then the destination index. Every section it drew was the same
// section, so a product naming three different kinds of thing — a catalogue, a price
// list and a page of questions — drew three identical three-up card grids, and the page
// read as generic no matter how good any single card looked. This module is the missing
// step between "the contract has these entities" and "the page has these sections": it
// names a *pattern* per entity, orders them into a narrative, and hands the component a
// plan to render. The component keeps every runtime decision (records, permissions,
// loading) and gains none.
//
// Three properties are deliberate:
//
//   * **Pure and offline.** No hooks, no fetch, no model call. Everything here is a read
//     of `CONTRACT`, which is written once at scaffold time, so the composition costs a
//     few hundred microseconds per render and nothing at build time. The alternative —
//     asking a model to compose each landing page — is the cost dajgo-nocode exists to
//     avoid.
//   * **Contract-honest.** A pattern fires because the contract carries the data it draws,
//     never because a vertical "usually has" one. There is no benefits pattern inventing
//     three reasons to buy: what the contract can state is which fields the product
//     records, and that is what `collects` draws.
//   * **Testable from Node.** Types only at the import boundary, so `tests/nocode.test.mjs`
//     imports this file directly and asserts the plan for a synthetic contract without a
//     browser or a build.
import type { AppContract, EntityContract, FieldContract, StateMachineContract } from '@/business/types';

// ── The pattern vocabulary ────────────────────────────────────────────────────
//
// Nine, and the list is short on purpose. Each one had to earn its place against the
// 198 ToC packs in `new-sKills/precomputed/packs`, counted rather than imagined —
// `references/landing-patterns.md` carries the tally. The two facts that shaped it:
//
//   * 141 of 198 packs declare exactly **one** entity, and it is the visitor's own
//     submission, so for most of the corpus there is no catalogue to lay out at all.
//     What those pages can honestly show is the journey that submission goes on
//     (`process`, available on 133 of 198) and what the product will ask for
//     (`collects`).
//   * `faq`, `testimonial` and `pricing` fire on 0, 1 and 2 shipped packs. They are here
//     for the derive path, not the pack library: a user's own PRD routinely names a
//     questions entity or a plan entity, and the shipped packs are a sample of one
//     authoring style, not of what people ask for. They stay cheap — a list, a quote, a
//     column — and they cost nothing on a contract that does not carry them.
export type LandingPattern =
  | 'catalogue'
  | 'pricing'
  | 'faq'
  | 'testimonial'
  | 'schedule'
  | 'collects'
  | 'process';

export type LandingSection = {
  readonly key: string;
  readonly pattern: LandingPattern;
  // Every pattern except `process` draws one entity's records. `process` draws the
  // primary entity's state machine, and names the entity only to label itself.
  readonly entity: string;
  readonly title?: string;
};

/**
 * A content band the pack wrote itself, as opposed to one this module composed out of
 * entities.
 *
 * The two are not variants of each other and that is why this is a second list rather
 * than another `LandingPattern`. A `LandingSection` names an entity and draws its
 * records — the component fetches, ranks and renders rows. This one draws copy: a
 * heading and a handful of `{title, description}` items that exist only in the pack's
 * own `sections` key. Nothing here is fetched, and nothing here is clickable.
 */
export type DeclaredContent = {
  readonly key: string;
  // The pack's own word for the band — `features`, `pricing`, `stats`, `testimonials`.
  // Kept verbatim rather than mapped to an enum: the vocabulary is open (12 kinds in the
  // catalogue's head and a tail behind it), and the renderer's job is to draw the ones it
  // recognises and pass over the rest, not to claim the list is closed.
  readonly kind: string;
  readonly title?: string;
  readonly subtitle?: string;
  // The button copy the pack wrote for this band. Copy, never behaviour: the label is the
  // pack's, and where it goes is still resolved from the consumer role's grants — the same
  // destination the page's own closing call to action uses. Projected into `contract.ts`
  // since the key was added and read by nothing until now, so a pack that wrote
  // 「QUERO PARTICIPAR DO FEIRÃO」 got a band with the sentence above it and a generic
  // button at the far bottom of the page saying something else.
  readonly actionLabels?: readonly string[];
  readonly items: readonly {
    readonly title?: string;
    readonly description?: string;
    readonly badge?: string;
  }[];
};

export type LandingPlan = {
  readonly primaryEntity: string | null;
  readonly heroMedia: { readonly entity: string; readonly field: string } | null;
  // Which entity the hero band may quote, and in which voice. Null means it quotes
  // nothing — see `heroChipsOf` for why that is a real answer and not a missing one.
  readonly heroChips: LandingHeroChips | null;
  readonly sections: readonly LandingSection[];
  // The pack's own copy for the hero, when it wrote one. `toc-landing-view` composes a
  // hero title out of the product name otherwise, which is correct and generic; this is
  // the sentence somebody wrote for this product.
  readonly heroCopy: {
    readonly title?: string;
    readonly subtitle?: string;
    // The bullets and badges the hero band declares — the offer under the promise.
    readonly items?: readonly {
      readonly title?: string; readonly description?: string; readonly badge?: string;
    }[];
    readonly actionLabels?: readonly string[];
  } | null;
  // The bands the pack wrote, in its own order, minus the hero above and minus anything
  // with nothing to draw. Empty for every product whose pack declares no `sections`,
  // which is every ToB one and every ToC one whose landing View is not a `PageSection`.
  readonly declaredContent: readonly DeclaredContent[];
  // The journey `process` draws, resolved here so the component neither walks the graph
  // nor decides what "the happy path" means. Null when no lifecycle qualifies.
  readonly journey: LandingJourney | null;
};

// `record` — one row of the entity the hero is about, described by its own fields:
// 「耶加雪菲 · 埃塞俄比亚 · 水洗」. `offers` — several rows of the entity the page is
// here to show, named: 「浅堡礁 · 蓝洞 · 沉船点」. Both quote records; neither quotes a
// schema. The distinction is which question the hero can answer, and that is decided
// by whose records these are — see `heroChipsOf`.
export type LandingHeroChips = {
  readonly entity: string;
  readonly mode: 'record' | 'offers';
};

export type LandingJourney = {
  readonly entity: string;
  readonly field: string;
  readonly steps: readonly { readonly state: string; readonly label: string }[];
};

const IMAGE_TYPE = /^image$/iu;
const LONG_TEXT = /^(?:longText|richText|markdown|multiline)$/iu;
const MONEY = /^(?:currency|money|price)$/iu;
const NUMERIC = /^(?:number|integer|decimal|float|percent|rating)$/iu;
const DATE_LIKE = /^(?:date|datetime|time)$/iu;

// Label matching, used for exactly two patterns and nowhere else.
//
// It is a real signal and not a guess: `icons.tsx` in this same directory already picks
// an entity's icon by matching its label, on the same reasoning — a pack author writing
// 「常见问题」 has said what the entity is more precisely than its field types ever will.
// A questions entity and a reviews entity are structurally identical (a short field and a
// long one), so type inspection alone cannot tell a FAQ from a testimonial wall, and
// drawing one as the other is worse than drawing both as cards. Both patterns also have a
// structural fallback below, so a differently-named entity still lands somewhere sane.
const FAQ_LABEL = /(常见问题|常见疑问|问答|答疑|问题解答|faq|q&a)/iu;
const FAQ_QUESTION = /(问题|提问|question)/iu;
const FAQ_ANSWER = /(答案|回答|解答|answer)/iu;
const REVIEW_LABEL = /(评价|评论|点评|口碑|反馈|心得|见证|案例|review|testimonial|feedback)/iu;
const REVIEW_SCORE = /(评分|星级|打分|score|rating|stars)/iu;
const PLAN_LABEL = /(方案|套餐|计划|会员|订阅|价目|价格|档位|收费|plan|package|pricing|tier|membership|subscription)/iu;

function fieldsOf(entity: EntityContract | undefined): readonly FieldContract[] {
  return entity?.fields ?? [];
}

function hasType(entity: EntityContract | undefined, test: RegExp): boolean {
  return fieldsOf(entity).some(field => test.test(String(field.type ?? '')));
}

function fieldOfType(entity: EntityContract | undefined, test: RegExp): FieldContract | undefined {
  return fieldsOf(entity).find(field => test.test(String(field.type ?? '')));
}

function nameAndLabel(entity: EntityContract): string {
  return `${entity.label ?? ''} ${entity.name ?? ''}`;
}

// Which pattern draws this entity. First match wins, and the order is the order of
// confidence — a label that says 「常见问题」 outranks the field types under it, and a
// photograph outranks everything that is not one of those named shapes, because a
// product that bothered to declare an image field wants it looked at.
export function patternFor(entity: EntityContract): LandingPattern {
  const text = nameAndLabel(entity);
  const longs = fieldsOf(entity).filter(field => LONG_TEXT.test(String(field.type ?? '')));
  const primary = fieldsOf(entity).find(field => field.name === entity.primaryField) ?? fieldsOf(entity)[0];

  if (FAQ_LABEL.test(text)) return 'faq';
  // The structural fallback for a differently-named questions entity: its primary field
  // asks something and one long field answers it.
  if (primary && FAQ_QUESTION.test(String(primary.label ?? '')) && longs.some(f => FAQ_ANSWER.test(String(f.label ?? '')))) {
    return 'faq';
  }
  if (REVIEW_LABEL.test(text) && longs.length > 0) return 'testimonial';
  // …and for a differently-named reviews entity: prose plus a score.
  if (longs.length > 0 && fieldsOf(entity).some(f => NUMERIC.test(String(f.type ?? '')) && REVIEW_SCORE.test(String(f.label ?? '')))) {
    return 'testimonial';
  }
  // A price list is a money field with nothing to look at. The image check is what keeps
  // a photographed product catalogue that happens to carry a price out of the pricing
  // pattern — that is a catalogue, and its picture is the point.
  if (hasType(entity, MONEY) && !hasType(entity, IMAGE_TYPE) && (PLAN_LABEL.test(text) || fieldsOf(entity).length <= 7)) {
    return 'pricing';
  }
  if (hasType(entity, IMAGE_TYPE)) return 'catalogue';
  if (hasType(entity, DATE_LIKE)) return 'schedule';
  return 'collects';
}

// The order sections are read in, which is not the order the contract declares them.
//
// A landing page is an argument: here is what we offer, what it costs, when it happens,
// how it works, who says it worked, what you might still be wondering, and what we will
// ask you for. Contract order is authoring order and carries none of that — on a real
// product it put the questions entity above the catalogue because it was declared first.
const NARRATIVE_ORDER: readonly LandingPattern[] = [
  'catalogue', 'pricing', 'schedule', 'process', 'testimonial', 'faq', 'collects',
];

function rankOf(pattern: LandingPattern): number {
  const index = NARRATIVE_ORDER.indexOf(pattern);
  return index === -1 ? NARRATIVE_ORDER.length : index;
}

// ── The visitor's journey ─────────────────────────────────────────────────────
//
// The single highest-yield fact the ToC corpus carries and the one nothing rendered:
// 133 of 198 packs give the visitor's own submission a state machine with transitions,
// almost always 3 to 6 states. That is a "how it works" rail written by the domain
// rather than by a copywriter — the states are the real ones the record will move
// through, and the product will show the visitor the same words later on their own
// record.
//
// Which states, though, is the part that needs care. `states` in declaration order is
// the obvious answer and it is wrong: measured across all 133, the **last declared state
// is a failure state in 106 of them** (无效 50, 已取消 36, 已退订 12, …). A rail ending on
// 「已取消」 is worse than no rail. The compiled contract cannot help directly either —
// the packs distinguish `terminalType: completed` from `terminated`, and `open-shell.mjs`
// collapses both to `terminal: true` on the way into `contract.ts`.
//
// So the happy path is recovered structurally, with no keyword list:
//
//   1. Start at the state nothing transitions *into* (`states[0]` if the graph cycles).
//   2. Take the longest simple path forward; on a tie, prefer the one whose final state
//      is declared earliest — failure states are declared last in this corpus, and both
//      signals agree on every pack where they both apply.
//   3. Drop a trailing state that two or more states can reach and that leads nowhere.
//      That is the shape of a cancel-from-anywhere sink, and no forward step has it.
//
// Verified over all 133: rule 2 alone ends on a sensible state 131 times, and rule 3
// fixes the other two while firing on exactly one further pack (trimming 售后中
// "after-sales" off a delivery rail, which is the better rail for a visitor anyway).
export function happyPath(machine: StateMachineContract): readonly string[] {
  const states = machine.states ?? [];
  if (states.length === 0) return [];
  const declaredAt = new Map(states.map((state, index) => [state, index]));
  const outgoing = new Map<string, string[]>();
  const sources = new Map<string, Set<string>>();
  for (const transition of machine.transitions ?? []) {
    for (const from of transition.from ?? []) {
      if (!outgoing.has(from)) outgoing.set(from, []);
      outgoing.get(from)!.push(transition.to);
      if (!sources.has(transition.to)) sources.set(transition.to, new Set());
      sources.get(transition.to)!.add(from);
    }
  }
  const start = states.find(state => !sources.has(state)) ?? states[0];

  let best: { path: string[]; length: number; endsAt: number } | null = null;
  const path: string[] = [start];
  const seen = new Set<string>([start]);
  const walk = (node: string): void => {
    const next = (outgoing.get(node) ?? []).filter(candidate => !seen.has(candidate));
    if (next.length === 0) {
      const endsAt = declaredAt.get(node) ?? states.length;
      if (!best || path.length > best.length || (path.length === best.length && endsAt < best.endsAt)) {
        best = { path: [...path], length: path.length, endsAt };
      }
      return;
    }
    for (const candidate of next) {
      seen.add(candidate);
      path.push(candidate);
      walk(candidate);
      path.pop();
      seen.delete(candidate);
    }
  };
  walk(start);

  let result = (best as { path: string[] } | null)?.path ?? [start];
  const last = result[result.length - 1];
  const isSink = (sources.get(last)?.size ?? 0) >= 2 && (outgoing.get(last)?.length ?? 0) === 0;
  if (isSink && result.length > 2) result = result.slice(0, -1);
  return result;
}

// A rail of two steps is a sentence, not a diagram, and six is where a row stops being
// scannable. Both ends are held here rather than in the component so the plan states
// whether a `process` section exists at all.
const MIN_JOURNEY_STEPS = 3;
const MAX_JOURNEY_STEPS = 6;

export function journeyFor(contract: AppContract, entity: string | null): LandingJourney | null {
  if (!entity) return null;
  const machine = (contract.stateMachines ?? []).find(candidate =>
    candidate.entity === entity && (candidate.transitions?.length ?? 0) > 0);
  if (!machine) return null;
  const states = happyPath(machine);
  if (states.length < MIN_JOURNEY_STEPS) return null;
  const optionLabels = fieldsOf(contract.entities.find(e => e.name === entity))
    .find(field => field.name === machine.field)?.optionLabels;
  return {
    entity,
    field: machine.field,
    steps: states.slice(0, MAX_JOURNEY_STEPS).map(state => ({
      state,
      // The pack's own copy for the state when it declared any — the same lookup
      // `optionLabel()` makes at runtime, so the rail and the record's own badge cannot
      // disagree. Falling back to the raw value is what every other surface does.
      label: optionLabels?.[state] ?? state,
    })),
  };
}

// ── The plan ──────────────────────────────────────────────────────────────────

type PlanInput = {
  readonly primaryEntity?: string;
  readonly viewEntities: readonly string[];
  // `entity: string | null` rather than optional, because that is what
  // `ViewRegionContract` declares: a region naming no entity is a container for other
  // regions, and both shapes have to be accepted here or the caller has to cast.
  readonly regions?: readonly {
    readonly id: string;
    readonly entity?: string | null;
    readonly title?: string | null;
  }[];
  // `view.sections` — the pack's own editorial copy. Optional because only a
  // `PageSection` View carries it.
  readonly sections?: readonly {
    readonly id?: string;
    readonly kind: string | null;
    readonly title?: string;
    readonly subtitle?: string;
    readonly items?: readonly {
      readonly title?: string;
      readonly description?: string;
      readonly badge?: string;
    }[];
    // Mirrors `ViewContract['sections']` in `business/types.ts`: this input type is a
    // structural copy of it, so a key added there and read here has to be added here too.
    readonly actionLabels?: readonly string[];
  }[];
};

// The entity the page's call to action submits, read off the *consumer* role's grants
// rather than the viewer's — a consumer product's primary action is a property of the
// product, not of who is looking at it.
//
// The fallback past `view.entities` is not tidiness. Measured on an authored 5-entity
// product: the home View listed the four things a visitor reads and, correctly, not the
// subscription request they submit — so the only creatable entity was not in
// `view.entities`, `primaryEntity` was undefined, and the hero buttons, the hero chips
// *and* the closing call-to-action band all silently did not render. A landing page with
// no call to action anywhere is the one failure this component cannot be allowed to have,
// and a View's entity list is a statement about what the page shows, never about what the
// product is for.
export function primaryEntityOf(contract: AppContract, viewEntities: readonly string[]): string | null {
  const consumer = contract.roles.find(role => role.id === contract.defaultRole);
  if (!consumer) return null;
  const grants = consumer.entityPermissions;
  const all = contract.entities.map(entity => entity.name);
  // No `entityPermissions` at all is what `access: "*"` compiles to — unrestricted, so
  // every entity is creatable and the first one named is as good an answer as any.
  if (!grants || Object.keys(grants).length === 0) return viewEntities[0] ?? all[0] ?? null;
  const creatable = (name: string) => grants[name]?.create === true;
  return viewEntities.find(creatable) ?? all.find(creatable) ?? null;
}

// Whether the product's own consumer role may read this entity at all. `access: "*"`
// compiles to an empty grant map, which means unrestricted rather than nothing.
function consumerCanCreate(contract: AppContract, entity: string): boolean {
  const consumer = contract.roles.find(role => role.id === contract.defaultRole);
  if (!consumer) return false;
  const grants = consumer.entityPermissions;
  if (!grants || typeof grants !== 'object') return false;
  const grant = (grants as Record<string, { create?: unknown } | undefined>)[entity];
  return grant?.create === true;
}

function consumerCanRead(contract: AppContract, entity: string): boolean {
  const consumer = contract.roles.find(role => role.id === contract.defaultRole);
  if (!consumer) return false;
  const grants = consumer.entityPermissions;
  if (!grants || Object.keys(grants).length === 0) return true;
  return grants[entity]?.read === true;
}

// The patterns whose rows are things on offer, named by their primary field. A
// `catalogue` row is a product, a `pricing` row is a plan, a `schedule` row is a date the
// visitor can take — three words that stand on their own in a pill. `faq` and
// `testimonial` are excluded on the same test and fail it: their primary field is a
// question and a reviewer's name, and a hero pill reading 「潜水前需要体检吗」 is the
// sentence fragment this row was rewritten to stop producing. `collects` and `process`
// draw no rows at all.
const SHOWCASE_PATTERNS: readonly LandingPattern[] = ['catalogue', 'pricing', 'schedule'];

// What the hero band may quote, which is only ever records and only ever records the
// visitor is allowed to read.
//
// The measured failure, from `bench` lane `toc-freediving`: a diving club's front page
// read 「我们会记录」 over five pills — 报名人姓名 / 手机号 / 期望到店日期 / 想体验的潜点
// / 备注. Those are the field labels of `TrialBooking`, the booking form, printed as
// marketing copy above the call to action. The contract had already said not to:
//
//     visitor.entityPermissions.TrialBooking = { read: false, create: true, … }
//
// The page was describing the shape of an entity its own audience may not read, and
// `useRecords('TrialBooking')` beside it was a query that role may not make. This is not
// an edge case — it is the ordinary shape of a ToC product. `primaryEntityOf` finds the
// call-to-action subject by looking for what the consumer can *create*, and the thing a
// visitor creates is their own submission, which is routinely create-only.
//
// So the read grant is the whole rule, and it splits the two real cases cleanly:
//
//   * **Readable.** The subject is the product's own content — a catalogue the visitor
//     browses and may add a row to — and one row of it describes the product. This is the
//     branch a coffee run already shipped and it is unchanged: 「耶加雪菲 · 埃塞俄比亚 ·
//     水洗」 in the space the schema used to occupy.
//   * **Not readable.** It is a form. Its labels belong on the form and its rows belong
//     to whoever filed them, so the hero takes neither and falls to the thing the page is
//     actually here to show — the first section, in narrative order, that puts an offer
//     on public display.
//
// Falling back to the field labels is what this replaces and there is no third case where
// it is right: a label row answers "what will you ask me for", which is a question a
// visitor asks on the form and never on the front page. When neither branch applies the
// hero shows a title, a promise and a button, and the answer is that it shows no pills.
export function heroChipsOf(
  contract: AppContract,
  primaryEntity: string | null,
  sections: readonly LandingSection[],
): LandingHeroChips | null {
  if (primaryEntity && consumerCanRead(contract, primaryEntity)) {
    return { entity: primaryEntity, mode: 'record' };
  }
  // `sections` arrives sorted into the narrative, so "first" is catalogue before pricing
  // before schedule rather than whichever the contract happened to declare first. The
  // read check is belt and braces — `planLanding` already filters `fallbackContent` by it
  // — because a View that *lists* an entity skips that filter, and a hero is the one
  // surface on the page with no heading above it to say whose rows these are.
  const showcase = sections.find(section => SHOWCASE_PATTERNS.includes(section.pattern)
    && section.entity !== primaryEntity
    && consumerCanRead(contract, section.entity));
  return showcase ? { entity: showcase.entity, mode: 'offers' } : null;
}

export function planLanding(contract: AppContract, input: PlanInput): LandingPlan {
  const all = contract.entities.map(entity => entity.name);
  const listed = input.viewEntities.length > 0 ? input.viewEntities : all;
  const primaryEntity = input.primaryEntity && consumerCanRead(contract, input.primaryEntity)
    ? input.primaryEntity : primaryEntityOf(contract, listed);
  const byName = new Map(contract.entities.map(entity => [entity.name, entity]));

  // A composed landing View declares its own sections and its own titles — 「热门房型」
  // rather than 「房型」 — and that naming is the page's editorial content. Regions naming
  // no entity are containers for other regions and have nothing to draw.
  const declared = (input.regions ?? [])
    .filter(region => Boolean(region.entity) && region.entity !== primaryEntity)
    .filter((region, index, rows) =>
      rows.findIndex(other => other.entity === region.entity && other.title === region.title) === index);

  // What the body is made of, in three fallbacks. The View's own regions are the page's
  // stated composition and always win. Failing that, the entities the View names.
  //
  // The third is the one worth arguing for: when the View names nothing but the entity
  // its call to action submits, the page has no body at all — and that is the ordinary
  // case, not an edge one. A real appliance-repair portal declares a 保洁套餐-shaped
  // offering entity with a photograph and a price, and its home View lists only the work
  // order the visitor files, so the catalogue that is the entire reason a visitor opens
  // the site was never on the page. A View's entity list is a statement about the page's
  // *subject*; it is not a whitelist of what the product may show, and this component
  // already treated it that way when the list was empty. Only entities the consumer role
  // may actually read are pulled in, so widening the net cannot surface a private one.
  // The sentence above ("only entities the consumer role may actually read are pulled
  // in") used to be true of the third fallback only: an entity a View *lists* skipped the
  // read check, on the argument that a listed entity is the page's subject. A View's
  // subject is not the visitor's business, though -- a derived delivery platform lists
  // 呼叫单 and 配送员 on the admin's pages, its visitor may read neither, and the front
  // page drew both sections anyway, each firing a 403 that browser QA counted twice.
  // A listed entity the consumer may read is content; one they may only *create* is a
  // form preview (`collects`, which draws no rows); one they may do neither with is
  // somebody else's page and is not on this one.
  const listedContent = listed.filter(entity => entity !== primaryEntity
    && (consumerCanRead(contract, entity) || consumerCanCreate(contract, entity)));
  const fallbackContent = listedContent.length > 0
    ? listedContent
    : all.filter(entity => entity !== primaryEntity && consumerCanRead(contract, entity));
  const content = declared.length > 0
    ? declared.map(region => ({ key: region.id, entity: region.entity as string, title: region.title ?? undefined }))
    : fallbackContent.map(entity => ({ key: entity, entity, title: undefined }));

  const sections: LandingSection[] = [];
  for (const row of content) {
    const entity = byName.get(row.entity);
    if (!entity) continue;
    // `collects` is the field-list preview of a form the visitor fills in — it names what
    // the product will ask for and shows no records. That is the right shape for the entity
    // a page's call to action *submits*, but `patternFor` also lands on it structurally for
    // any content entity that merely carries no photograph, price, date, prose or score. On
    // a body entity the consumer role may read, the rows are the reason the section exists —
    // a song list, a set of platform links, a videography reel — so show them as a catalogue
    // rather than describing the form; the catalogue renderer already draws an imageless
    // entity as text cards. An entity the consumer cannot read has no rows to show and keeps
    // the form preview.
    let pattern = patternFor(entity);
    if (pattern === 'collects' && consumerCanRead(contract, row.entity)) pattern = 'catalogue';
    sections.push({ key: row.key, pattern, entity: row.entity, title: row.title });
  }

  const journey = journeyFor(contract, primaryEntity);
  if (journey) {
    sections.push({ key: `${journey.entity}:process`, pattern: 'process', entity: journey.entity });
  }
  // What the product will ask for, as its own section rather than a chip row in the hero
  // — but only on a page that would otherwise have nothing under the fold. 141 of 198
  // packs declare one entity and it is the submission itself, so without this the body of
  // the page is the destination index alone. On a page that already has sections there is
  // nowhere else for it to go: the hero used to carry the same list as pills and no longer
  // does (`heroChipsOf`), because a heading and a 必填/选填 column are what make a field
  // list an answer to a question the visitor is asking rather than a claim about the
  // product.
  const hasBody = sections.some(section => section.pattern !== 'process');
  if (!hasBody && primaryEntity && fieldsOf(byName.get(primaryEntity)).length >= 3) {
    sections.push({ key: `${primaryEntity}:collects`, pattern: 'collects', entity: primaryEntity });
  }

  sections.sort((left, right) => rankOf(left.pattern) - rankOf(right.pattern));

  // The hero's photograph, decided from the contract rather than from records, so the
  // hero's *shape* is stable across loading and empty states instead of reflowing from
  // one column to two when data arrives. A catalogue section is a better home for an
  // entity's pictures than the hero is, so the hero only claims one when it is the sole
  // image on the page — otherwise the top of the page and the first card show the same
  // photograph, which is what shipped and read as a duplicate.
  //
  // The photograph is the primary entity's or the hero has none. Walking the listed
  // entities for *any* image let the hero borrow one: a contract whose CTA subject is
  // Request, which carries no picture, took Review.photo — so the page put a review's
  // photograph above a request's chips and caption and called the pair a hero. Two
  // entities, two records, one heading, and every word around the picture describing
  // something else. A borrowed photograph is not this product's hero image, and there is
  // no arrangement of one that makes it true.
  const heroField = primaryEntity
    ? fieldOfType(byName.get(primaryEntity), IMAGE_TYPE)?.name ?? null
    : null;
  const catalogueEntities = new Set(sections.filter(s => s.pattern === 'catalogue').map(s => s.entity));
  const heroMedia = primaryEntity && heroField && !catalogueEntities.has(primaryEntity)
    ? { entity: primaryEntity, field: heroField }
    : null;

  // The pack's own copy, split into the one band that replaces something (the hero) and
  // the ones that add something (everything else with items to draw).
  //
  // `hero` and `video-hero` both land in the first: 130 and 18 in the catalogue, and both
  // are the page's opening statement. A band with neither a title nor items is dropped
  // rather than drawn as an empty heading — a `lead-form` or a `booking` section states a
  // *behaviour* this module does not have, and the page's real call to action is resolved
  // from the consumer role's grants a few lines up. Passing one through as an empty band
  // would put a heading on the page with nothing under it, which is the exact shape of
  // thinness this key was read to fix.
  // `declaredBands`, not `declared`: `declared` a few lines up is the *region* list, and
  // the two are different declarations on the same View.
  const declaredBands = input.sections ?? [];
  const heroSection = declaredBands.find(section => section.kind === 'hero' || section.kind === 'video-hero');
  // The hero band's own bullets and badges, which the page dropped on the floor until now.
  //
  // `declaredContent` filters the hero band out — its title and subtitle *replace* the
  // page's own, which is right — and with it went every item under it. On the catalogue's
  // 130 hero bands those items are the offer itself (「✅ Veículos abaixo da tabela FIPE」,
  // 「400+ veículos」), and a hero that states a promise and then lists nothing is the
  // thinness this whole module exists to fix. Measured on a car-event page: five bullets
  // and three badges written in the pack, zero of them on the rendered page.
  const heroItems = (heroSection?.items ?? [])
    .filter(item => item.title || item.description)
    .map(item => ({
      ...(item.badge ? { badge: item.badge } : {}),
      ...(item.title ? { title: item.title } : {}),
      ...(item.description ? { description: item.description } : {}),
    }));
  const heroCopy = heroSection && (heroSection.title || heroSection.subtitle || heroItems.length > 0)
    ? { ...(heroSection.title ? { title: heroSection.title } : {}),
      ...(heroSection.subtitle ? { subtitle: heroSection.subtitle } : {}),
      ...(heroItems.length > 0 ? { items: heroItems } : {}),
      ...((heroSection.actionLabels ?? []).some(label => label?.trim())
        ? { actionLabels: (heroSection.actionLabels ?? []).map(label => label.trim()).filter(Boolean) }
        : {}) }
    : null;
  const declaredContent = declaredBands
    .filter(section => section !== heroSection)
    .map((section, index) => ({
      key: section.id ?? `${section.kind ?? 'section'}-${index}`,
      kind: section.kind ?? 'section',
      ...(section.title ? { title: section.title } : {}),
      ...(section.subtitle ? { subtitle: section.subtitle } : {}),
      ...((section.actionLabels ?? []).some(label => label?.trim())
        ? { actionLabels: (section.actionLabels ?? []).map(label => label.trim()).filter(Boolean) }
        : {}),
      items: (section.items ?? []).filter(item => item.title || item.description),
    }))
    // A band with nothing but buttons is still a band: a closing call to action is exactly
    // that shape, and dropping it left the page without the words the pack chose for it.
    .filter(section => section.items.length > 0 || Boolean(section.title)
      || (section.actionLabels?.length ?? 0) > 0);
  return {
    primaryEntity,
    heroMedia,
    heroChips: heroChipsOf(contract, primaryEntity, sections),
    sections,
    journey,
    heroCopy,
    declaredContent,
  };
}

// The card's other line, and the answer to a catalogue card that renders as a picture
// with a name under it and nothing else.
//
// `blurb` above is the only line the card had besides its title, and it is prose by
// preference — a `longText` the seed generator is *designed* never to invent, for the
// reason `blurbText` already records. So on a derived catalogue the blurb is empty on
// every row while the fields the generator *did* fill sit unused: measured on a
// pet-boarding contract, `nightlyPrice` 1200/2830/4470, `capacity` 8/15/22 and `petSize`
// 小型犬猫/中型犬/大型犬 were on every record and none of the three reached the page —
// and the request that built the product had asked for exactly them, 「带照片、每晚价格、
// 可住数量」. A card that drops every attribute a shopper compares on is not a terse
// card, it is a card with its subject removed.
//
// Chosen by type rather than by position, for the reason `blurb` gives one screen up:
// field order is the author's, not the reader's. Money first because a price is what a
// shopper looks for, then the closed set that classifies the row, then a measurement,
// then anything short enough to sit on one line. `longText` is absent on purpose — that
// is the blurb's job, and a clamped paragraph is not a spec line. So are `image`,
// `relation` (a landing card would print an id) and the primary field.
//
// A field *named* `status` is excluded by `SUPPORTING_FIELD` while a field *typed*
// `status` is not, and that asymmetry is right here: the lifecycle column is the
// product's internal state and does not belong on a shop window, but 「适合体型」 is a
// closed set that classifies the goods, which is exactly what a catalogue card compares
// on.
export const CARD_FACT_ORDER = ['currency', 'money', 'status', 'select', 'number', 'percent', 'date', 'time', 'text', 'phone'];
export const CARD_FACT_LIMIT = 3;

// The same list `toc-landing-view.tsx` keeps for its own supporting columns. Duplicated
// rather than imported because that file imports this one and not the other way round,
// and a name test is cheaper to repeat than a cycle is to break.
const CARD_SUPPORTING_FIELD = /^(?:id|tenantId|ownerId|actorId|recordVersion|version|status|state|displayOrder|createdAt|updatedAt|submittedAt|confirmedAt|confirmedBy|deletedAt|enabled)$/u;

export function cardFactFields(
  fields: readonly FieldContract[], primary: string, blurbName: string | null,
): readonly FieldContract[] {
  const rank = (field: FieldContract) => CARD_FACT_ORDER.indexOf(String(field.type ?? '').toLowerCase());
  return fields
    .filter(field => field.name !== primary && field.name !== blurbName
      && !CARD_SUPPORTING_FIELD.test(field.name) && rank(field) >= 0)
    // `sort` is stable, so fields of equal rank keep the order the contract declares them
    // in — the author's order is the right tie-break even though it is the wrong primary key.
    .slice()
    .sort((left, right) => rank(left) - rank(right))
    .slice(0, CARD_FACT_LIMIT);
}
