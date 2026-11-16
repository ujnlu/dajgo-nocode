// A number the business cannot hold, marked rather than drawn as if it were ordinary.
//
// The reported case: an inventory page whose 剩余库存小计 read **-28**, faithfully, because
// the source spreadsheet says -28 — 累计采购 88 against 已派出 116. The importer was right to
// carry it and the table was right to show it; what was missing is that nothing on the page
// said anything about it. The acceptance review filed it under 错误预防 (1/4) with the list
// of what a page owes an impossible value: a mark, where it came from, and that somebody
// has to count the shelf.
//
// This file answers only the first, and deliberately only the first. 「来源说明」 and
// 「禁止进一步派出」 are a provenance surface and a business rule — the second belongs in
// `business-rules.ts`, which is the one server file this compiler never rewrites, and
// neither is something a renderer may decide on a product's behalf. A mark is: a count of
// physical things cannot be less than zero in any business, in any industry, and a reader
// who sees `-28` in the same ink as `88` has been told the two are the same kind of fact.
//
// **Only a count, and only the impossible direction.** Money goes negative for real
// reasons — a refund, a credit note, 盈亏, 差额 — and a `currency` column is left alone
// whatever its label says. A balance goes negative when somebody owes: 余额 is not on the
// list below and 剩余额度 does not match it, while 剩余库存 does, through 库存.
//
// Calibrated over the 416-pack corpus: 101 `number`/`integer` fields carry one of these
// words, and reading them they are all real counts — 件数, 座位数, 入住人数, 库存吨数,
// 招聘人数, `Stock`, `Quantity`. None of 金额 / 余额 / 差额 / 单价 / 总价 / 盈亏 / 变动值 /
// 温度 / 评分 / 占比 matches. And the rule only *fires* on a value below zero, so those 101
// columns change nothing on any page whose data is possible — which is every page the
// corpus can produce, because a generated record is never negative.

/** The part of a declared field this decision reads. */
export type CountedField = {
  readonly name: string;
  readonly label?: string;
  readonly type?: string;
  // The arithmetic a `derived` column is computed from. Read only to tell a *difference*
  // from a count — see `isDifference` below.
  readonly formula?: string | { readonly op?: string } | null;
};

// A subtraction is a 差额, and the paragraph above already says a 差额 is not on this list.
// It only says it about the *label*, and that half is unreachable for a computed one: a
// column named 高于最低库存 / 库存缺口 / 剩余库存与安全线之差 carries 库存 whatever it means,
// so the word list can never tell 「有多少件」 from 「比安全线多几件」. The declaration can:
// a `formula` naming a subtraction is a difference by construction, and a difference is
// negative exactly when the left side is smaller — which is the fact the column exists to
// report, not an anomaly in it.
//
// Measured on a delivered console (LR Automação 库存物料, 2026-09-06): `stockGap`
// (`quantity - minQuantity`, labelled 高于最低库存) drew 「-12（数据异常）」 on every row
// under the safety line — the one number the page is for, marked as bad data. The same
// field shape was scored on the same product a round earlier, on the server side
// (`field-values.ts` refused the write); this is the reading half of it.
//
// Narrow on purpose, and it changes nothing in the shipped corpus: no pack field carries
// `formula` at all (it is a `derive` payload key), so the 101 count columns the word list
// was calibrated on are untouched. A `formula` with no subtraction — 「a + b」 over two
// counts — is still a count and still marked.
function isDifference(field: CountedField): boolean {
  const spec = field.formula;
  if (typeof spec === 'string') return spec.includes('-');
  if (spec && typeof spec === 'object') {
    const op = String(spec.op ?? '').toLowerCase();
    return op === 'subtract' || op === 'minus' || op === '-';
  }
  return false;
}

// The types a count is stored in. `decimal` is out with `currency`: a decimal column is
// where a rate, a ratio and a temperature live, and all three are signed.
const COUNT_TYPES = new Set(['number', 'integer']);

// The words that name a countable thing rather than an amount of one. Whole words in the
// Latin scripts (`count` would otherwise match `discount`, `units` `unitsPrice`), plain
// substrings in Chinese, which has no word boundaries and compounds freely — 剩余库存,
// 库存数量 and 最低库存 all have to reach the rule through 库存.
const A_COUNT = /数量|件数|台数|个数|份数|存量|库存|在库|人数|人次|座位数|房间数|\b(?:stock|quantity|qty|count|inventory|on[\s-]?hand|headcount|seats?|units?)\b/iu;

/**
 * Whether this value is one its own column cannot hold — today, a negative count.
 *
 * Pure, and in a `.ts` for the reason `view-destinations.ts` is: `node --test` imports it
 * and asserts the decision on synthetic fields, instead of asserting that a component's
 * source text looks right.
 */
export function impossibleValue(field: CountedField | null | undefined, value: unknown): boolean {
  if (!field) return false;
  if (!COUNT_TYPES.has(String(field.type ?? '').toLowerCase())) return false;
  if (isDifference(field)) return false;
  if (![String(field.label ?? ''), String(field.name)].some(part => A_COUNT.test(part))) return false;
  // Read the same way every other numeric surface here reads a cell: a blank is not a zero,
  // and a value that is not a number at all is somebody else's problem.
  if (value === null || value === undefined || value === '') return false;
  const parsed = Number(String(value).replace(/[,\s]/gu, ''));
  return Number.isFinite(parsed) && parsed < 0;
}
