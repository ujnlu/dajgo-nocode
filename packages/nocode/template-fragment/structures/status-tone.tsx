// Why every generated app looks the same shade of grey, and the fix.
//
// Measured on a real console at 1440x900: the pack compiles a full palette —
// `--primary: #2f6f5b`, `--chart-1..5`, and a five-tone `--business-status-*` family —
// and the six most-rendered colours in `<main>` were border-grey (50 elements),
// text-near-black (40), white, and three more greys. **Not one brand colour appeared on
// the page**, `--business-status-*` was referenced in zero files, and `<main>` contained
// zero icons while `lucide-react` sat in `package.json`. 416 industry packs compile 416
// palettes and render the same monochrome product.
//
// That is not a styling preference, it is unused input: the theme is computed per pack
// and then ignored by the one renderer that draws every page.
//
// What this file will *not* do is claim to know which state is good news. `已取消` is not
// derivably `danger` — that is a linguistic judgment, the same one refused for
// publish-state filtering, and a lifecycle can declare states with no transitions at all
// (`Tenant`: 启用/停用, zero transitions), so the graph cannot answer it either. So the
// tones are assigned **by declaration order**, which is stable, deterministic, and makes
// no claim beyond "these are different states". A product that wants 已取消 red says so
// by ordering its states, not by hoping a renderer guesses.
//
// That refusal is right and it stays. What was wrong is what came *after* it: having
// declined to guess, this file fell through to `categoricalStyle`, which colours by the
// value's position in the option list. Measured on a budget console: 「已超支」 is the
// fourth declared value, `--chart-4` is a green at hue 160°, and the over-budget row came
// out the same colour as the completed one. That is not missing information, it is
// inverted information — a reader scanning for red finds the failure in green — and the
// PRD's 「颜色标记异常项」 cannot hold while an index decides the hue.
//
// The declaration was there the whole time. A pack states `category` beside each option,
// over a **closed four-value domain** — `open` / `active` / `done` / `cancelled` — on
// 3,620 of the 4,065 options in the 416-pack corpus, and 3,615 also state a `color`. That
// is not a lexicon: it is not read off the words, it does not grow a case per business
// term, and a pack that writes `category: cancelled` on 「已超支」 has said in its own
// contract that the value is a bad outcome. `DECLARED_CATEGORY_TONE` below is the whole
// mapping, four entries, and it is the only new thing this file knows.
//
// Where the polarity is not declared — and it is not on any `derive`-authored product,
// which is four of the five contracts measured — nothing is inferred. The value keeps the
// categorical colour it had, which claims only "different from the one beside it", and no
// value is ever moved *into* `success` or `danger` without a declaration saying so. No
// colour beats the wrong colour; a chart hue that makes no claim beats both.
import { fieldContract, optionLabel, stateLabel } from '@/business';
import { STATUS_CHIP } from './design-system';

const TONES = ['info', 'success', 'warning', 'danger', 'neutral'] as const;

/**
 * An option exactly as a pack declares it, for the two keys that state polarity.
 *
 * `category` is the one that answers "is this good news". Its domain is closed at four
 * values across the whole corpus, which is what makes reading it a different act from
 * matching words: there is nothing to extend per product, and a value this file has never
 * seen resolves to nothing rather than to a guess.
 */
export type DeclaredOption = {
  readonly value: string;
  readonly label?: string;
  readonly category?: string;
};

// The four declared categories, and the only claim each one licenses.
//
// `done` is the outcome a product is trying to reach and `cancelled` is the one it is
// trying to avoid — those are the two that carry polarity, and they are the two that get a
// semantic tone. `open` and `active` are *positions*, not outcomes: a record resting in
// 未开始 is not at risk and one in 执行中 has not succeeded, so neither may claim either
// tone. They fall to the categorical palette, which tells them apart without judging them
// — the same restraint the rest of this file holds, now applied to a declaration instead of
// to a word list.
//
// Deliberately not a fifth entry for anything else. `terminalType` on the transitions
// (`completed` / `terminated`, 2,166 instances) states the same polarity a second way, and
// reading both would be two implementations of one question drifting apart at the first
// pack that writes them inconsistently. `category` sits on the value itself, which is what
// is being coloured, so it is the one that is read.
//
// ---
//
// Two producers write this key, and they write **two disjoint vocabularies**. The four
// values above are the shipped-pack vocabulary; the authored-domain path writes a second
// one, and until this table knew about it every authored product's polarity was measured,
// correct, transported, read — and then dropped on the floor one lookup from the pixel.
//
// Measured this round, both sides counted structurally (option-level `category`, i.e. a
// `category` with a sibling `value` — not a text grep, which also catches an unrelated
// top-level `authored` provenance marker):
//
//   shipped packs  (assets/manus-web-dev/IndustryPacks/**, 417 definitions)
//     active 1403 / done 845 / open 842 / cancelled 530     3,620 total, 4 distinct
//   authored domain (local-packs/**/authored-domain/app-definition.json)
//     positive 14 / negative 12 / pending 8 / info 8
//     / warning 6 / neutral 2                                  50 total, 6 distinct
//   intersection: empty
//
// The consequence that made this worth measuring: R13 shipped an authored console whose
// contract carried 6 `optionCategories` groups over 27 values with every polarity right,
// and the rendered page was byte-for-byte identical to the run without them —
// 「在用」(declared `positive`) drew `--chart-1`, a pink, and 「已报废」(declared
// `negative`) drew `--chart-4`, a green. Not missing colour: inverted colour, which is the
// exact failure the header of this file was written about, arriving through the one door
// nobody had checked.
//
// **This is not a twelfth guesser, and the distinction is the whole reason it is allowed
// here.** Both vocabularies are closed enumerations a producer writes into its own
// contract beside the value. 「已报废」 resolves to `danger` because its pack said
// `category: negative`, in exactly the same act as 「已超支」 resolving to `danger`
// because another pack said `category: cancelled`. Nothing is read off the words: the
// Chinese is never inspected, no case grows per business term, and a `category` value
// neither vocabulary contains resolves to nothing rather than to a guess — which is what
// keeps this a lookup and not an inference. Contrast `OUTCOME_WORDS` below, which *is* a
// lexicon and is fenced accordingly.
//
// The polarity/position split is the same judgment applied twice, not a new one.
// `positive` / `negative` / `warning` are *outcomes* and carry tone. `pending` / `info` /
// `neutral` are *positions* — a record resting in 待解析 is not at risk and one in 已归还
// has not succeeded — so they earn no semantic tone, precisely as `open` and `active` earn
// none above. They fall to the categorical palette, which distinguishes without judging.
//
// One flat table rather than two, because they are one question: "what does this producer's
// declared category say about this value". Two tables would be two lookups to keep in step,
// and the emptiness of the intersection is what makes merging them safe — no key can mean
// one thing to one producer and something else to the other. That emptiness is a measured
// property and not a guaranteed one; see the report's finding on converging the two
// vocabularies at authoring time, which is the real fix and touches another owner's files.
const DECLARED_CATEGORY_TONE: Readonly<Record<string, typeof TONES[number]>> = {
  // Shipped-pack vocabulary: lifecycle position. `open` / `active` are deliberately absent.
  done: 'success',
  cancelled: 'danger',
  // Authored-domain vocabulary: polarity stated directly.
  // `pending` / `info` / `neutral` are deliberately absent, for the reason `open` and
  // `active` are.
  positive: 'success',
  negative: 'danger',
  // The palette's own two words. `--business-status-success-*` and
  // `--business-status-danger-*` are what this file names its tones, so an author who
  // reads the tone vocabulary writes `success` / `danger` -- and got nothing: an
  // inventory console declaring `{on: success, off: danger, soldout: warning}` coloured
  // 售罄 amber from the declaration and dropped the other two to the chart palette, so
  // one of three states was semantic and two were arbitrary, with no message anywhere.
  //
  // Calibrated over the 1,670 pack files: 406 declare `option.category`, and their whole
  // vocabulary is active(1403) / done(845) / open(842) / cancelled(530). Neither word
  // added here occurs once, so nothing shipped is re-routed and nothing mapped is lost --
  // the same two numbers a widening of a value table has to answer.
  success: 'success',
  danger: 'danger',
  warning: 'warning',
};

/**
 * The same statement as it reaches the browser.
 *
 * `projectContract` flattens `options` to a bare `string[]` — a deliberate, documented
 * decision with a set of consumers typed `readonly string[]` behind it — and carries the
 * dropped key in a parallel `optionCategories` map, the same way it already carries
 * `optionLabels`. So the shape a *pack* declares and the shape a *product* holds are two
 * spellings of one fact, and this file has to read both: the payload shape is what the
 * plan-side tests and `prd-payload` construct, the map is the only one that exists at
 * runtime. Reading just one of them is how the fourth parameter came to be correct and
 * unreachable at the same time.
 */
export type DeclaredPolarity = readonly DeclaredOption[] | Readonly<Record<string, string>>;

// One statement, two spellings, one reading. Written as a normaliser rather than as two
// branches in `declaredTone`, because `statusAppearance`'s collision rule asks the same
// question a second time about a *different* value, and two askers reading two shapes
// independently is how the spellings would start to disagree.
function categoryOf(declared: DeclaredPolarity | undefined, state: string): string {
  if (!declared) return '';
  const stated = Array.isArray(declared)
    ? (declared as readonly DeclaredOption[])
      .find(option => option && String(option.value) === state)?.category
    : (declared as Readonly<Record<string, string>>)[state];
  return typeof stated === 'string' ? stated.trim().toLowerCase() : '';
}

/**
 * The polarity a product's own contract states for a column, or `undefined`.
 *
 * One reader for the whole fragment, so that a board heading and the chips on the cards
 * inside it cannot be answered by two lookups that drift. `fieldContract` is the same
 * accessor `optionLabel` goes through, which is the point: the words and the colour of a
 * closed option set are two readings of one declaration and they resolve the same way.
 *
 * `undefined` rather than `{}` when nothing is declared, because "this pack stated no
 * polarity" is the common case and it has to stay tellable from "it stated none for *this*
 * value" — see `optionCategories` in `projectContract`.
 */
export function declaredPolarity(entity: string, field: string): DeclaredPolarity | undefined {
  return fieldContract(entity, field)?.optionCategories;
}

/**
 * The tone a value's own declaration states, or `null` when its pack states none.
 *
 * Null is the common answer and it is load-bearing: `derive` and `prd-payload` author
 * options as bare strings, so nothing about polarity is knowable on those products and
 * nothing is claimed. The caller keeps whatever colour it had.
 */
function declaredTone(
  options: DeclaredPolarity | undefined, state: string,
): typeof TONES[number] | null {
  return DECLARED_CATEGORY_TONE[categoryOf(options, state)] ?? null;
}

// Colour only where the meaning is certain. Everything else is neutral.
//
// The first cut of this file assigned a tone by declaration order and the second added a
// lexicon on top. Measured against a real support pack's nine states —
// new/triaged/assigned/in-progress/pending-customer/escalated/resolved/closed/reopened —
// that scored **2 right out of 9, both by luck**: `in-progress` came out red because the
// pattern said `in progress` with a space and the enum uses a hyphen, `closed` came out
// red because 关闭 sat in the danger list and a support case's `closed` is its normal
// terminal state, and triaged/assigned/escalated took green/amber/blue from their index.
// A console whose "being worked on" row is red and whose "finished" row is red is worse
// than one with no colour at all.
//
// So the vocabulary is now only *outcome* words, and position in the lifecycle earns
// nothing. That is what an operations console actually colours: risk, not every state.
// Grey for the normal flow, amber for at-risk, red for failed, green for done. On the
// nine states above it gives escalated=warning, resolved=success and the other seven
// neutral — nothing wrong, and the two that carry real signal are right.
//
// The index fallback is gone with it. It was the source of every arbitrary colour here,
// and "this state is fourth" is not a fact about the business.
const OUTCOME_WORDS: ReadonlyArray<readonly [RegExp, typeof TONES[number]]> = [
  // Done, and done well. Not 关闭/closed: a case that closes normally has not "succeeded",
  // it has ended, and colouring an ending green makes the genuinely good outcome invisible.
  [/完成|已解决|成功|已通过|通过审核|已付款|结清|resolved|completed?|succeeded|approved|fulfilled|paid/iu, 'success'],
  // Failed, refused, or thrown away. Deliberately excludes 关闭/closed/停用/disabled —
  // those are states a record rests in, not things that went wrong.
  [/失败|取消|作废|撤销|拒绝|驳回|退回|异常|错误|fail(ed|ure)?|cancell?ed|rejected|declined|aborted|error/iu, 'danger'],
  // At risk, or needing someone. These are the rows an operator is looking for.
  [/升级|逾期|超时|违约|即将到期|待审核|需人工|挂起|阻塞|escalated|overdue|breached|at.?risk|blocked|on.?hold/iu, 'warning'],
  // In flight, and going fine. Not `success` — the work is not done — and not `neutral`,
  // which is where a lifecycle that never fails ends up with only the three rules above.
  //
  // Reported from a real run: a lab console's four result states — 待处理 / 进行中 /
  // 已完成 / 已交付 — matched only 已完成, so three of four rendered identical grey and
  // the integrator patched a hardcoded map into this file to tell them apart. A pure
  // progression lifecycle is the common shape in operations software, and a palette that
  // has nothing to say about it is a palette that gets worked around.
  //
  // `info` is deliberate: it separates "being worked on" from "not started" without
  // claiming an outcome, which is the line the rest of this file holds.
  [/进行中|处理中|服务中|执行中|运输中|生产中|检测中|审核中|已受理|已分派|已开始|in.?progress|ongoing|running|active|processing|started/iu, 'info'],
];

// `label` is passed, not derived: the compiled contract normalises `options` to a bare
// `string[]` and keeps the words in a separate `optionLabels` map, so there is nothing to
// read out of `states` — resolving it is `optionLabel(entity, field, value)`'s job, and
// only a caller holding an entity and a field can call that. A first cut read a
// `{value,label}` shape off `states` and matched nothing, because that shape is what the
// *payload* declares and not what reaches the browser.
export function statusTone(
  declared: DeclaredPolarity | readonly string[] | undefined, state: string, label?: string,
): string {
  // The declaration first, the lexicon second — the same order `statusAppearance` reads
  // them in. This used to ignore its first argument outright, so a breakdown bar over a
  // Portuguese lifecycle (`enviada` declared `positive`, `cancelada` declared `neutral`)
  // drew both segments in the one grey the lexicon falls to for words it does not know,
  // 30px under chips that coloured the same two states correctly. A `string[]` of bare
  // values carries no polarity and resolves to nothing here, which is what it always did.
  return declaredTone(declared as DeclaredPolarity | undefined, state) ?? matchedTone(state, label) ?? 'neutral';
}

/**
 * One CSS colour for a bar segment, chosen the way the chips beside it are: the declared
 * tone, then the lexicon where it is certain, then the categorical palette by position —
 * so two undeclared states are still told apart, instead of merging into one grey band.
 */
export function statusSwatch(
  states: readonly string[] | undefined, state: string,
  labelOf?: (value: string) => string | undefined,
  options?: DeclaredPolarity,
): string {
  const stated = declaredTone(options, state);
  if (stated) return `var(--business-status-${stated}-foreground)`;
  const tone = matchedTone(state, labelOf?.(state));
  if (tone) {
    const claimant = states?.find(candidate => !declaredTone(options, candidate)
      && matchedTone(candidate, labelOf?.(candidate)) === tone);
    if (claimant === undefined || claimant === state) return `var(--business-status-${tone}-foreground)`;
  }
  const index = states?.indexOf(state) ?? -1;
  return index >= 0 ? `var(--chart-${(index % 5) + 1})` : 'var(--business-status-neutral-foreground)';
}

export function statusStyle(tone: string) {
  return {
    backgroundColor: `var(--business-status-${tone}-background)`,
    color: `var(--business-status-${tone}-foreground)`,
    borderColor: `var(--business-status-${tone}-border)`,
  };
}

// What the states above deliberately refuse to colour, given a colour anyway — because
// "no claim" and "no colour" turned out to be different requirements and this file was
// only meeting the first.
//
// The restraint above is right and stays: `已取消` is not derivably danger, and the run
// that assigned tones by declaration order coloured a support case's normal `closed` red
// and its `in-progress` red, which is worse than grey. But every state the lexicon does
// not recognise fell through to the *same* grey, and a column of identical grey pills is
// unreadable for the opposite reason: 启用 and 停用 are the field's only two values and
// rendered indistinguishably, as did 待处理 / 已确认 / 已入座 on every reservation
// surface. Browser QA reports each as `status-tone-collision` — 15 of them across one
// product — and it is right: a reader scanning the column has nothing to scan.
//
// So the semantic tones keep their meaning and the rest are told apart by the pack's own
// *categorical* palette. `--chart-1..5` is the correct source precisely because it makes
// no claim: a chart series colour says "different from the one beside it" and nothing
// about good or bad, which is exactly and only what this file knows about 启用 vs 停用.
// Mixed into the card rather than used raw — a chart colour is a solid meant to be read
// against the page, and a pill at full strength is a shout where the semantic tones are
// a tint.
//
// Keyed by the value's index in the field's *declared* options, so it is stable across
// renders and across pages: the same state is the same colour on the table, the board
// and the detail panel. Sniffing the label is what produced the collision in the first
// place.
const CATEGORICAL_TIERS = [
  { fill: '16%', ink: '78%' },
  { fill: '32%', ink: '92%' },
] as const;

export function categoricalStyle(index: number) {
  // Two tiers over five chart colours: ten values a reader can tell apart before any
  // repeat, which is past the longest lifecycle in the corpus. A single tier would have
  // silently wrapped at six and reported the same collision it exists to fix.
  const tier = CATEGORICAL_TIERS[Math.floor(index / 5) % CATEGORICAL_TIERS.length];
  const hue = `var(--chart-${(index % 5) + 1})`;
  return {
    backgroundColor: `color-mix(in oklab, ${hue} ${tier.fill}, var(--card))`,
    color: `color-mix(in oklab, ${hue} ${tier.ink}, var(--card-foreground))`,
    borderColor: `color-mix(in oklab, ${hue} 40%, var(--card))`,
  };
}

/**
 * The chip's colours: the tone the value's own declaration states, then the outcome tone
 * where this file is certain, then the pack's categorical palette where it is not, and the
 * old neutral only when the caller could not say which options the field declares.
 */
// `labelOf` resolves a value to the words drawn for it, so the lexicon reads what the
// reader reads. Optional because half the call sites have no entity/field to resolve
// against, and without it this behaves exactly as it did.
//
// `options` is the pack's own option objects, and it is what makes the answer a reading
// rather than a guess. Optional and last for the same reason as `labelOf`: every existing
// call site passes neither and behaves exactly as it did before, and the two surfaces that
// hold a field contract pass it and get the declared answer.
export function statusAppearance(
  states: readonly string[] | undefined, state: string,
  labelOf?: (value: string) => string | undefined,
  options?: DeclaredPolarity,
) {
  const index = states?.indexOf(state) ?? -1;
  // The declaration first, and it is not subject to the collision rule below. That rule
  // exists because a *lexicon* cannot tell two synonyms apart — 已通过 and 已完成 both read
  // as success to a word list, so only one may keep the green. A declaration has no such
  // problem: a pack that marks two of its values `done` has said both are the good outcome,
  // and overriding one of them to a chart hue would be this file second-guessing the only
  // statement it has to go on.
  const stated = declaredTone(options, state);
  if (stated) return statusStyle(stated);
  const tone = matchedTone(state, labelOf?.(state));
  if (tone) {
    // One outcome word per field, not per value. 审核状态 declares both 已通过 and 已完成
    // and the lexicon calls both of them `success` — correctly, they are both good news —
    // so the column rendered two of its values in one green and the collision came back
    // in the one place the categorical fallback could not see it. The *first* value to
    // claim a tone keeps it, by declared order, and the later ones fall through to a
    // colour of their own. Which of two synonyms keeps the green is arbitrary; that they
    // differ is not.
    //
    // A value whose own declaration already claimed this tone is not a competitor for it:
    // it did not take the tone from the lexicon, so it cannot be the lexicon's claimant,
    // and treating it as one would push the word-matched value off a colour nothing else
    // is using.
    const claimant = states?.find(candidate => !declaredTone(options, candidate)
      && matchedTone(candidate, labelOf?.(candidate)) === tone);
    if (claimant === undefined || claimant === state) return statusStyle(tone);
  }
  return index >= 0 ? categoricalStyle(index) : statusStyle('neutral');
}

/**
 * Which of a view's columns renders as a coloured chip, and the states it draws from.
 *
 * The declaration this reads is `colorField` on the view — 87 instances across the corpus,
 * 66 of them naming `status`, and **no consumer anywhere in the repo** before this. It
 * states which column drives the surface's colour, which is a question no rule about field
 * *types* can answer: `健康度` and `风险等级` are closed option sets that carry the signal a
 * console is read for, and 菜品分类 is a closed option set that carries none. A view that
 * names the column has settled it, and the name is the whole declaration.
 *
 * What it deliberately does not do is decide *which value is bad* — `colorField` names a
 * column and says nothing about its values, so a column reached through it is coloured by
 * the same rules as any other: the value's declared `category` where there is one, and the
 * categorical palette where there is not.
 *
 * With no `colorField` the answer is byte-for-byte the one the caller already computed:
 * the entity's lifecycle column, or a closed option set the contract itself calls a state.
 *
 * The view is taken as an index signature rather than as `ViewContract`, because
 * `ViewContract` does not declare `colorField` — `projectContract`'s field allowlist in
 * `open-shell.mjs` drops the key before `contract.ts` is written, so the type genuinely has
 * no such property and naming it would be a compile error on every generated app. Read
 * structurally and narrowed here, this consumer is correct the moment the projection
 * carries the key and inert until then, which is the honest shape for a declaration whose
 * transport is owned by another module. See the report for the one-line allowlist addition
 * this needs.
 */
export function chipColumnStates(
  view: { readonly [key: string]: unknown } | undefined,
  lifecycle: { readonly field?: string | null; readonly states?: readonly string[] } | null | undefined,
  field: { readonly name: string; readonly label?: string; readonly options?: readonly string[] },
  entity?: string,
): readonly string[] | null {
  if (lifecycle?.field && field.name === lifecycle.field) return lifecycle.states ?? null;
  const declared = typeof view?.colorField === 'string' ? view.colorField.trim() : '';
  if (declared && declared === field.name) return field.options?.length ? field.options : null;
  // 契约自己声明了极性的列,就按那份声明上色。
  //
  // 这是上面那段注释说的「它答不了 `健康度`」的一般解。`colorField` 是答案之一,但它是**按视图**
  // 声明的:同一列出现在三张表上就要写三次,漏一张就在那一张上变回纯文本。而
  // `optionCategories` 是**按字段**的,并且 `derive` 拒绝一个省略 `category` 的载荷 —— 作者
  // 说出「紧急是 negative」的那一刻,就已经说清这列要有颜色了,再拿列名正则去猜是舍近求远。
  //
  // 实测触发的那次:一份便利店采购清单声明 `priority: 紧急(negative)/普通(neutral)`,而请求
  // 逐字写着「紧急商品以红色或橙色高亮显示」。名字不含「状态」,于是整列渲染成纯文本,
  // 验收里「高亮」和「明确标识」两条判据同时落空 —— 颜色一直在契约里,只是没人读。
  //
  // 标定(71 份真实产物、1143 个闭集列):新增上色的只有 8 列,占 1%,单个实体最多 2 列。
  // 不会把表变成一片彩色 —— 因为出厂包多把 options 写成裸字符串,压根没有极性可读。
  if (entity && field.options?.length && declaredPolarity(entity, field.name)) return field.options;
  // Unchanged, and it is the path every product with no `colorField` still takes. This
  // predicate reads the contract's own word for the column rather than the pack's colour
  // declaration, which is why it cannot answer for `健康度` and why the declaration above
  // exists.
  const isState = /状态|狀態|status|state/iu.test(`${field.label ?? ''} ${field.name}`);
  return isState && field.options?.length ? field.options : null;
}

// The label first, then the value — the same fix `StatusChip` below already got for its
// *text*, applied to its colour.
//
// `OUTCOME_WORDS` is a lexicon of outcomes in Chinese and English, and what it is handed
// on a `derive`- or `prd-payload`-authored product is the enum *slug*: `booked` / `done` /
// `cancelled` under the labels 已预约 / 已完成 / 已取消. `cancelled` happens to be in the
// danger pattern and `done` is not in the success one, so a measured barbershop console
// coloured 已取消 red and left 已完成 grey — the lexicon reading English while the reader
// reads Chinese, and agreeing only by luck.
//
// Measured over the 416-pack corpus, on the 1,125 status options whose value differs from
// its label: **242 (22%)** resolve to a different tone from the two, and **114 (10%)** are
// pure loss — the value says nothing and the label says `已受理`, `审核中`, `已退回`. The
// label wins where they disagree, because the label is the word on the screen.
function matchedTone(state: string, label?: string): typeof TONES[number] | null {
  for (const source of [label, state]) {
    if (!source) continue;
    for (const [pattern, tone] of OUTCOME_WORDS) {
      if (pattern.test(source)) return tone;
    }
  }
  return null;
}

// The chip reads the state, and reading it is the part this used to skip.
//
// `{state}` is the enum value, and an enum value is an ascii slug on every product
// `derive` or `prd-payload` authored — so a zh-CN console shipped a status rail reading
// `draft 2` / `active 1` / `inactive 1` and a Kanban headed `disabled` / `enabled` /
// `assigned`, with every other word on the page in Chinese. `optionLabel` already knew
// what to do with a value; the chip simply never asked it.
//
// `entity` and `field` are optional because half the call sites genuinely do not have
// them (a chip built from a bare breakdown, a column heading). With them the pack's own
// `optionLabels` wins; without them the shared lifecycle vocabulary answers, and a word
// this product invented is returned untouched either way.
//
// `options` is the declared polarity when the caller already holds it. Callers that pass
// `entity` and `field` do not have to: the chip resolves the declaration itself through
// `fieldContract`, exactly as it already resolves the *words* through `optionLabel`.
//
// That is deliberate and it is the whole point of this parameter's history. The fourth
// parameter of `statusAppearance` was written, correct, and passed by nobody — eight call
// sites in this fragment hand the chip a state, a sibling list, an entity and a field, and
// asking each of them to also thread a polarity map would leave a place for the ninth to
// forget. The chip holds the two coordinates that identify the declaration; looking it up
// is its job, not its callers'.
export function StatusChip(
  { state, states, count, className, entity, field, options }:
    {
      state: string; states?: readonly string[]; count?: number; className?: string;
      entity?: string; field?: string; options?: DeclaredPolarity;
    },
) {
  // An explicitly passed declaration wins — a caller holding the pack's own option objects
  // (the plan side, a preview built from a payload) has something the contract does not.
  const declared = options ?? (entity && field ? declaredPolarity(entity, field) : undefined);
  const text = entity && field ? optionLabel(entity, field, state) : stateLabel(state);
  // 值是空的时候不要画药丸。
  //
  // 一份验收把这一列记成 0 分:「差异状态列对正结余和负超支全部为空胶囊,没有颜色语义、
  // 文字或图标,无法直观辨认」。这个 chip 从来只问「这个状态该是什么颜色」,而
  // `statusTone` 对任何认不出的词都会落到 `neutral` —— 于是空字符串也拿到了一个规规矩矩的
  // 灰底、圆角、内边距,里面一个字都没有。列里每一行都是这样一枚空药丸,读的人无从判断这是
  // 「没填」还是「有个状态但我看不懂」。
  //
  // 空值在这张表的别处早就有写法了(`field-render.tsx` 的 `'—'`),状态列没有理由自成一套。
  // 落到同一个记号,一眼就能和「填了值」区分开。计数是另一回事:一个「无状态」的分组仍然要
  // 说出它有几条,只是不该披着状态的外衣说。
  if (text.trim() === '') {
    return <span className="text-muted-foreground">{count === undefined ? '—' : `— ${count}`}</span>;
  }
  return (
    <span
      // 「这块字是一个状态」,写在机器能读的地方。
      //
      // 浏览器 QA 的 `inertActionFailures` 抓的是「读起来像命令、却点不动」的死文本,
      // 而中文状态词是动词加后缀构成的:它的动词表里有「处理」,于是这个 chip 渲染出的
      // 「处理中 1」整条命中,被要求变成一个按钮。它的排除条件里本来就留了出口——
      // `[data-status]`、`[data-business-status]`——而这两个属性在本仓**没有任何产生方**,
      // 出口写了一端、另一端从来没接上。实测 tob-coldchain-ops 泳道:「处理中 1」在
      // 渲染器基线门三次运行全中。
      //
      // 补的是语义,不是补丁:一个显示状态的 span 本来就该说出它显示的是哪个状态,
      // 把状态计数改成按钮才是为了过门降级产品。
      data-status={state}
      className={className ?? STATUS_CHIP}
      style={statusAppearance(states, state,
        entity && field ? value => optionLabel(entity, field, value) : undefined,
        declared)}
    >
      {text}
      {count === undefined ? '' : ` ${count}`}
    </span>
  );
}
