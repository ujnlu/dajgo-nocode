// Whether a column of numbers may be added up, and what to draw when it may not.
//
// `CollectionSummary` and `StatTile` both lead with one figure: the first declared
// measure, summed over the records on screen. Summing is the right answer for a ledger —
// 实付金额 over an order list is what the batch is worth — and it is arithmetic on
// alternatives for a catalogue, where every row is a thing the reader is choosing
// *between*.
//
// Measured on a delivered pt-BR pricing page, three plans:
//
//     Preço mensal · Total     2,079.9
//
// which is R$ 49 + R$ 40,90 + R$ 1.990 — a monthly plan, a monthly plan and an *annual*
// one, added together and printed in the browser's locale rather than the product's. The
// review that caught it recorded 「月费和年费被直接相加，极易误导」 as a determinism error
// rather than a layout one, and it is: no reader of that page will ever want that number.
//
// Two independent reasons a sum is wrong, and each is checked on its own:
//
//   1. **The measure is a rate.** A price, a starting price, a unit price, a nightly rate,
//      a cap or a threshold is a property of the row, not a quantity the row contributes.
//      Calibrated over the 416-pack corpus: of the 227 entities that declare a money
//      field, 109 lead with a rate by this test and every one of them is a catalogue row
//      (参考起价, 每晚价格, 单价, 起售价, 票价, 报价, 通信套餐·月费, 公开课程·学费). Of the
//      118 that keep their sum the residual misses are 政务事项·办理费用, 保单·保费 and
//      公司资产·采购价值 — they draw a range where a sum was defensible, which is the
//      harmless direction. The one deliberate over-reach is 订阅·月费, where the sum would
//      have been an MRR; a subscription list gets its price range instead.
//   2. **The page mixes units.** The entity declares a closed period/cycle/unit field and
//      the records on screen hold more than one of its values, so the numbers beside them
//      are not in the same unit. This is the pricing page's own defect and it holds even
//      for a measure that is otherwise perfectly additive.
//
// The refusal is not "draw nothing". A catalogue's honest aggregate is its **range** —
// what the cheapest and dearest row cost — which is the figure a reader of a pricing page
// came for, and which stays true whichever of the two reasons fired.

export type MeasureCarrier = {
  readonly name: string;
  readonly label?: string;
  readonly type?: string;
  readonly options?: readonly string[];
};

// A total keeps its sum whatever else the label says. `总价`, `费用合计`, `预算总额` and
// `累计消费` all contain a rate word by the test below, and all four are already the
// answer to "how much altogether" — the column was summed before it was stored.
const ALREADY_A_TOTAL = /总价|总额|合计|累计|实付|应收|应付|subtotal|total/iu;

// The rate words, in the two scripts this renderer ships into and the two it has been
// delivered in. `价$` is the productive one in Chinese — 箱价, 售价, 成本价, 目录价, 日价,
// 加价, 票价 are all rates and none of them contain 价格 — and it is why the total test
// above runs first.
const A_RATE = new RegExp([
  '单价', '起价', '起售价', '定价', '报价', '标价', '挂牌价', '价格', '价$',
  '费率', '时薪', '日薪', '每[日晚月年周天次人台间件]',
  // A fee named for a period is a rate the same way a price is: 通信套餐·月费 is what one
  // plan costs per month, and the corpus carries it on a plan catalogue -- the exact shape
  // of the reported defect. 学费 / 会费 / 挂号费 are the same fact on a course, a
  // membership and a clinic service. `起$` catches 保费起 and its family: a "from" price
  // is a floor, and floors do not add.
  '[月年季周日]费', '周期费用', '学费', '会费', '挂号费', '起$',
  // A bound is never additive either: two products whose 额度 is 5万 do not make 10万.
  '阈值', '上限', '额度', '限额',
  'price', 'rate', 'tariff', 'pre[cç]o', 'tarifa', 'threshold', 'quota',
  '\\/\\s*(mo|month|night|day|hour|m[êe]s|noite)',
].join('|'), 'iu');

// A proportion is never a quantity, whatever it is called.
//
// The two tests above are label tests, and a label test cannot see the one case where the
// *type* already says it: a field typed `percent` holds a share of something, and three
// shares do not add up to a bigger share. Measured on a delivered banquet console, a
// sales-performance list of five rows:
//
//     撤单率 · 合计     285%
//
// which is 45% + 60% + 70% + 55% + 55%, summed and printed as a percentage. The
// acceptance review filed it under 「数据语义存在明显生成痕迹」 — correctly, because no
// arithmetic produces 285% from five cancellation rates and a reader who sees one knows
// the page is generated.
//
// `率$` beside the type because the type is not always there: the same document declares
// 上座率 and 履约率 as `decimal`, and a rate is a rate whichever column the scrape put it
// in. `费率` was already in `A_RATE`; this is the general form of it.
//
// The type is checked ahead of `ALREADY_A_TOTAL` rather than beside the labels, and that
// ordering is deliberate: 「合计转化率」 is a proportion somebody already computed, and
// adding five of *those* together is exactly as meaningless as adding five raw ones. The
// total exemption exists so a stored 金额合计 keeps its sum; a percentage has no reading
// under which it has one.
// A figure that is already divided by something, and which therefore cannot be added.
//
// 人均 is 每人 with the 每 elided, and it is the productive form in a cost console:
// 饮料人均, 人均月花费, 总人均. Eighteen months of 人均月花费 added together is the same
// arithmetic on alternatives that summing three monthly plan prices was.
//
// Tested **ahead of** `ALREADY_A_TOTAL`, for the reason stated above about proportions and
// with the same shape of evidence: the column that produced this was stored as
// `totalPerCapita`, so the total exemption saw `total` in its name and let it through. A
// per-capita total is still per capita — 「合计人均」 has no reading under which it adds up,
// exactly as 「合计转化率」 has none.
//
// Measured over the 416 packs: **one** field matches this at all (作业/考试·平均分, a
// `number` and not a money column), so it changes nothing anybody authored and everything
// about a domain derived from a request that says 人均.
const A_PER_UNIT = /人均|客单价|均价|per\s*capita|\baverage\b|\bavg\b/iu;

const A_PROPORTION_TYPE = new Set(['percent', 'percentage', 'ratio', 'rate']);
const A_PROPORTION_LABEL = /率$|占比|百分比|percentage|\bratio\b/iu;

// The third reason a sum is wrong, and the only one whose honest answer is a *mean*.
//
// A rating is an opinion about one row and it is bounded — five stars, ten points, a
// hundred marks. Adding three of them produces a number no reader wants and, worse, one
// that looks like a count: measured on a delivered fitness console with three seeded
// records per entity, the band read 「星级评分 · 合计 5」 and 「动作技术评分 · 合计 6」 over
// tables of three and two rows, and the acceptance review filed it as 「评分求和无业务含义」.
// The range is not the answer here the way it is for a price — 「1 – 5」 over a rating column
// is the scale, not a fact about the batch. The mean is the figure a rating has.
//
// Calibrated over the 416-pack corpus rather than guessed at, and the width was chosen from
// the measurement. Of the 634 entities that carry a headline measure, this moves **25** and
// every one is a real assessment: 评分 / 星级 / 得分 / 考试成绩 / 交付评分 / 线索评分 /
// 健康分 / 征信分 / 匹配分 / 风险分. Two residual over-reaches, both in the harmless
// direction — 满分 is a bound (the file already refuses sums for 上限 and 阈值) and 评分权重
// is a coefficient whose mean is still a true statement about the column.
//
// Why an average rather than the `NOT_A_MEASURE` treatment a rank gets in
// `collection-summary.tsx` — striking the column out of the running for the headline figure
// altogether. That was the cheaper edit and it is the wrong one on a page with three rows on
// it: measured over the same corpus, **14 entities declare no numeric field except an
// assessment**, and all 14 also declare no closed option set for the band to break down, so
// striking ratings out would take the whole summary band off their pages. A rank has no
// honest figure and loses its column on purpose; a rating has one.
//
// The `\b` around `rating` and `score` was dropped deliberately: a corpus name is camelCase
// (`fitScore`, `healthScore`, `riskScore`, `bureauScore`) and a word boundary matches none of
// them, so the narrow form caught the six whose *label* said 评分 and missed the six whose
// label said 分. The one width past this — a bare `分$` — was measured too and rejected: it
// adds 置信分 and takes 水分 with it, which is a moisture reading and adds perfectly well.
const AN_ASSESSMENT_TYPE = new Set(['rating', 'score']);
const AN_ASSESSMENT_LABEL = /评分|评级|星级|得分|分数|打分|成绩|满意度|满分|평점|점수|별점|rating|score|\bstars?\b|avalia[çc][ãa]o|puan/iu;

/** A measure that scores a row rather than counting anything it contributes. */
export function isAssessmentMeasure(field: MeasureCarrier | null | undefined): boolean {
  if (!field) return false;
  if (AN_ASSESSMENT_TYPE.has(String(field.type ?? '').toLowerCase())) return true;
  const parts = [String(field.label ?? ''), String(field.name)].filter(Boolean);
  // Same exemption and the same reason as the rate test: a column that stores 总分 or
  // 评分合计 was summed before it was stored, and averaging a stored total is a second
  // arithmetic on top of somebody's first.
  if (parts.some(part => ALREADY_A_TOTAL.test(part))) return false;
  return parts.some(part => AN_ASSESSMENT_LABEL.test(part));
}

/** A measure whose values describe single rows rather than accumulate across them. */
export function isRateMeasure(field: MeasureCarrier | null | undefined): boolean {
  if (!field) return false;
  if (A_PROPORTION_TYPE.has(String(field.type ?? '').toLowerCase())) return true;
  if ([String(field.label ?? ''), String(field.name)].some(part => A_PER_UNIT.test(part))) {
    return true;
  }
  // Label and name tested **separately**, never as one joined string. `价$` is the
  // productive Chinese rule and an anchor only anchors the string it is given: joining
  // them made 「票价」 into `票价 ticketPrice`, where 价 is no longer at the end, and this
  // file's own test caught 票价, 箱价, 成本价, 目录价 and 座位加价 slipping through on the
  // first run. Either side saying "total" wins, because a column called 总价 is a total
  // whatever its storage name is.
  const parts = [String(field.label ?? ''), String(field.name)].filter(Boolean);
  if (parts.some(part => ALREADY_A_TOTAL.test(part))) return false;
  return parts.some(part => A_RATE.test(part) || A_PROPORTION_LABEL.test(part));
}

// The fourth reason a sum is wrong, and the only one that is a property of the **rows**
// rather than of the column.
//
// Measured on a delivered 行政成本 console. A monthly ledger, twenty-four rows, one row per
// month, and the band over it read:
//
//     在职人数 · 合计     786
//
// which is the September headcount plus the October headcount plus twenty-two more — a
// company of 78 people, counted 786 times. The person who asked for the product replied
// 「合计不对啊 有些人是重复计算了」, which is exactly the arithmetic: the same people are in
// every row.
//
// **The label alone cannot decide this, and the corpus says so out loud.** A rule that
// refused the sum for a level column — 库存 / 余额 / 现有库存 / 人数 — moves 10 of the 634
// entities that carry a headline measure, and reading all ten, every one of them is a sum
// that is *correct*: 卖品库存·库存 and 备件·现有库存 add across SKUs to the units on hand,
// 现金箱·余额 adds across boxes to the cash in the branch, 团队·人数 adds across teams to the
// company, 职位·招聘人数 adds across postings to the openings. Widening it to any headcount
// is worse still — 35 entities, nearly all of them 预约·人数 and 婚礼 RSVP·同行人数, where
// the sum across bookings is the guest count somebody is catering for.
//
// So the refusal is not "a level never adds". It is the accountant's own distinction: **a
// stock does not add across periods, a flow does.** 饮料总价 per month adds to the year's
// spend; 在职人数 per month does not add to anything. What makes the difference is that each
// row is a different *point in time* rather than a different *thing*, and that is visible
// in the records: a period-shaped column whose value is distinct on every row.
//
// Distinct on every row is load-bearing, not decoration. The same archive's purchase ledger
// declares 月份 too and 987 rows share fifteen values between them — those rows are
// purchases, not periods, and 数量 over them keeps its sum. Calibrated over the 416 packs:
// 46 of the 634 entities declare a period-shaped field, and the pair of tests together moves
// **0 of 634** — including all ten of the level-measure entities above.
const A_PERIOD = /^(年月|月份|统计月|账期|期间|所属月|所属月份|月度|年度|周期)$|period$|month$|^ym$/iu;

// A quantity the row *holds* rather than one it contributes. Only consulted on a period
// axis, which is the whole of why it may be this wide.
const A_STOCK = /在职|在册|在岗|现有|现存|存量|余额|结余|剩余|库存|期末|期初|人数|员工数|headcount|on\s*hand|in\s*stock|balance$/iu;

// …and the words that say a level column is a movement after all. 本月新增人数 is a flow: it
// counts the people who arrived, and twelve of those do add up to a year.
const A_FLOW = /新增|净增|新签|流入|流出|发生额|消耗|领用|采购|销售/iu;

/** A measure that describes a state of affairs rather than something the row contributes. */
function isStockMeasure(field: MeasureCarrier): boolean {
  const parts = [String(field.label ?? ''), String(field.name)].filter(Boolean);
  if (parts.some(part => ALREADY_A_TOTAL.test(part) || A_FLOW.test(part))) return false;
  return parts.some(part => A_STOCK.test(part));
}

/**
 * The declared column that makes each row a different point in time, or `null`.
 *
 * Both halves again, and for the same reason `mixedUnitField` needs both: a ledger with a
 * 月份 column on it is a page *about* months only when no two rows share one. Fewer than two
 * records is not an axis either — one row is one row, and its measure is its own value
 * whichever way the band words it.
 */
export function periodAxisField(
  fields: readonly MeasureCarrier[],
  records: readonly Record<string, unknown>[],
): MeasureCarrier | null {
  if (records.length < 2) return null;
  for (const field of fields) {
    if (![String(field.label ?? ''), String(field.name)].some(part => A_PERIOD.test(part))) continue;
    const seen = new Set<string>();
    let carried = 0;
    for (const record of records) {
      const value = record[field.name];
      if (value === undefined || value === null || value === '') continue;
      carried += 1;
      seen.add(String(value));
    }
    if (carried >= 2 && seen.size === carried) return field;
  }
  return null;
}

// What makes two numbers incomparable: the field beside them that says what unit they are
// in. Closed options only — an open text field named 周期 holds whatever was typed, and a
// unit test that fires on free text would refuse a sum for a typo.
const A_UNIT = /周期|频率|计费|单位|档位|billing|cycle|period|interval|unit|frequenc|per[ií]odo|cobran[cç]a/iu;

/**
 * The declared field that makes this page's numbers incomparable, or `null`.
 *
 * Both halves are required. A billing-period field with one value across every row is a
 * page in a single unit — a monthly price list is perfectly summable — so it is the
 * *spread* of the values on screen that refuses, not the presence of the column.
 */
export function mixedUnitField(
  fields: readonly MeasureCarrier[],
  records: readonly Record<string, unknown>[],
): MeasureCarrier | null {
  for (const field of fields) {
    if (!Array.isArray(field.options) || field.options.length < 2) continue;
    if (![String(field.label ?? ''), String(field.name)].some(part => A_UNIT.test(part))) continue;
    const values = new Set<string>();
    for (const record of records) {
      const value = record[field.name];
      if (value === undefined || value === null || value === '') continue;
      values.add(String(value));
      if (values.size > 1) return field;
    }
  }
  return null;
}

/**
 * `sum`, `average` or `range`, for the figure a summary surface leads with.
 *
 * `records` is the page's own array — the same one the table below renders — so this
 * costs a pass over what is already in memory and needs no query of its own.
 *
 * Rate first, and the order is load-bearing: a `percent` column called 风险分 is a
 * proportion whatever else its name says, and 「1% – 96%」 tells a reader more about a
 * spread of risk than one averaged number does.
 */
export function measureAggregate(
  measure: MeasureCarrier | null | undefined,
  fields: readonly MeasureCarrier[],
  records: readonly Record<string, unknown>[],
): 'sum' | 'average' | 'range' {
  if (!measure) return 'sum';
  if (isRateMeasure(measure)) return 'range';
  if (isAssessmentMeasure(measure)) return 'average';
  // After the two label tests and before the unit test, because it needs the records that
  // the unit test also reads and its refusal is the same one: a spread, not a total.
  if (isStockMeasure(measure) && periodAxisField(fields, records)) return 'range';
  return mixedUnitField(fields, records) ? 'range' : 'sum';
}

// `Number(null)` is `0` and `Number('')` is `0`, and both are finite — so a record that
// simply does not carry the measure would enter the extent as a real zero and become the
// minimum of every range containing one. Caught by this file's own test on the first run:
// a plan list of 49 / — / 199 reported `0 – 199`. An absent value is not a cheap row.
const numeric = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** The measure's extent over the records that declare it, or `null` when none do. */
export function measureRange(
  records: readonly Record<string, unknown>[],
  name: string,
): { min: number; max: number } | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const record of records) {
    const value = numeric(record[name]);
    if (value === null) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return Number.isFinite(min) ? { min, max } : null;
}

/**
 * The measure's mean over the records that carry it, or `null` when none do.
 *
 * Over the carriers and not over the page: a rating absent on two of five rows is not two
 * zeroes, and dividing by five would print a lower average than any record holds. Same
 * reading `measureRange` takes of an absent value, for the same reason.
 *
 * Rounded to one decimal here rather than at the formatter, because the rounding is part of
 * the claim: `4.333333333333333` over three ratings states a precision three opinions do not
 * have.
 */
export function measureAverage(
  records: readonly Record<string, unknown>[],
  name: string,
): number | null {
  let total = 0;
  let carriers = 0;
  for (const record of records) {
    const value = numeric(record[name]);
    if (value === null) continue;
    total += value;
    carriers += 1;
  }
  return carriers === 0 ? null : Math.round((total / carriers) * 10) / 10;
}

/** The measure's total, over the records that declare it. */
export function measureTotal(
  records: readonly Record<string, unknown>[],
  name: string,
): number {
  return records.reduce((sum, record) => {
    const value = numeric(record[name]);
    return value === null ? sum : sum + value;
  }, 0);
}

// The words that say "this column is already a total", and the words that say "this column
// is money". A grand total is a label made of **nothing else**: strip both and 总花费,
// totalCost, 实付金额 and 小计 are empty, while 饮料总价, beverageCost and 票价小计 keep the
// category that qualifies them.
//
// Separate from `ALREADY_A_TOTAL` above on purpose. That test asks "may this be summed",
// and 饮料总价 rightly answers yes. This one asks the question a headline tile has to ask —
// "of the several money columns on this record, which one is *the* figure" — and on an
// entity that carries a per-category total beside a grand total those are different
// questions with different answers.
const A_TOTAL_WORD = /总|合计|小计|累计|实付|应收|应付|subtotal|total|grand|overall/giu;
const A_MONEY_WORD =
  /金额|费用|花费|支出|开支|成本|预算|价|款|amount|cost|spend|expense|fee|value|sum|money|budget/giu;

/**
 * Whether this column's name says "the total", with no category qualifying it.
 *
 * Both halves are required and the corpus is what taught the first one. Without it the
 * test read "made of nothing but money words", and 成本 / cost strips to empty under that
 * reading — so a 商品 catalogue declaring 售价 beside 成本 had its headline moved from the
 * price to the cost, which is a worse figure and a regression this file's own calibration
 * caught before it shipped (商品, 菜品 and 案件, all three in the wrong direction). A grand
 * total *says* total; a column that merely happens to be spelled with a money word does
 * not.
 *
 * Label and name are tested separately and either one suffices, the same rule
 * `isRateMeasure` states above and for the same reason: a column stored as `totalCost` and
 * labelled 总花费 is the grand total under both readings, and joining them would put a
 * category between the two halves of neither.
 */
export function isGrandTotal(field: MeasureCarrier | null | undefined): boolean {
  if (!field) return false;
  return [String(field.label ?? ''), String(field.name)].filter(Boolean).some(part => {
    A_TOTAL_WORD.lastIndex = 0;
    if (!A_TOTAL_WORD.test(part)) return false;
    A_TOTAL_WORD.lastIndex = 0;
    A_MONEY_WORD.lastIndex = 0;
    const rest = part
      .replace(A_TOTAL_WORD, ' ')
      .replace(A_MONEY_WORD, ' ')
      .replace(/[\s_\-·:：()（）]/gu, '');
    return rest.length === 0;
  });
}

export function headlineMeasureOf<T extends MeasureCarrier>(
  fields: readonly T[],
  isMoney: (field: T) => boolean,
): T | undefined {
  const money = fields.filter(isMoney);
  // The grand total, or exactly what this returned before there was a rule: the first
  // declared money column. Rate-ness deliberately does **not** filter the pool — that is
  // `measureAggregate`'s question (sum or range), and filtering here moved a catalogue's
  // headline off its price and onto its cost on three corpus entities.
  return money.find(isGrandTotal) ?? money[0];
}

/**
 * The category columns a grand total is made of, or `null` when the entity is not a
 * composition.
 *
 * An entity that carries several per-category money columns *and* a grand total has
 * already said what it is: 饮料总价, 零食总价, 饮用水总价, 办公用品总计, 团建总价 beside
 * 总花费. Nothing has to be declared for a page to read that — it is the same
 * `isGrandTotal` the headline tile makes, used for the other half of the question, and it
 * is what answers 「各项人员月花费占比」 on a product whose request asked for it by name and
 * whose delivered page had no share of anything on it.
 *
 * Three refusals, and each one is a shape that is *not* a composition:
 *
 *   * **No grand total** — 现金流入 beside 现金流出 is two facts, not a whole and its parts.
 *   * **Fewer than two parts** — 预算总额 beside 已使用 is a comparison; one bar at 100% is
 *     a statement that says nothing.
 *   * **A part that is a rate** — 人均 columns sit beside the category totals on exactly
 *     this shape of entity, and adding them together produces a number no reader wants.
 *
 * Here rather than in the component that draws it, for the reason `month-window.ts` gives:
 * this is a rule about the contract, it can be run by `node --test` without a build, and
 * what hides in it — an off-by-one in "several", a rate counted as a part — is exactly
 * what a regular expression over the component's source cannot see.
 */
export function compositionOf<T extends MeasureCarrier>(
  fields: readonly T[],
  isMoney: (field: T) => boolean,
): { total: T; parts: T[] } | null {
  const money = fields.filter(isMoney);
  const total = money.find(isGrandTotal);
  if (!total) return null;
  const parts = money.filter(
    field => field !== total && !isGrandTotal(field) && !isRateMeasure(field),
  );
  return parts.length >= 2 ? { total, parts } : null;
}

/**
 * 这一列加起来有没有意义 —— 与「它是不是数字」是两个问题。
 *
 * `autonumber` 是一个单据号。它排版上是数字(右对齐、等宽数位,`isNumericField` 说的就是
 * 这件事),但把一列发票号加起来得到的东西不指代任何事物。
 *
 * 实测抓到的:一份生成的招聘漏斗,`JobApplication` 唯一的「数值」列是 `applicationNo`
 * (autonumber,值形如 `JA-0002`),图表挑中它做度量,`toNumber` 把每个值解析成 0,
 * 于是六根柱子全是 0 —— 而同一页下面的列表正确显示着每个阶段 2 条。图表的标题还写着
 * 「投递编号 按 招聘阶段」,把这件事明明白白印在了页面上,只是没人读。
 *
 * 不改 `isNumericField`:它管的是怎么画一个值,那件事它是对的。这里管的是能不能把一列
 * 折成一个数,两者只在 `autonumber` 上分岔,而分岔正是缺陷所在。
 */
const NON_ADDITIVE_TYPES = new Set(['autonumber', 'sequence', 'serial', 'year', 'id']);

export function isAdditiveMeasure(type?: string): boolean {
  return !NON_ADDITIVE_TYPES.has(String(type ?? '').trim().toLowerCase());
}
