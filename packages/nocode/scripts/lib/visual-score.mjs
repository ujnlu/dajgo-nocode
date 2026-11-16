// The judging half: observation in, findings out. No browser, no I/O, no clock.
//
// Every threshold here is a number with a reason next to it, and every finding names
// the element it came from and the change that would close it. A finding a reader
// cannot act on is worse than none: it costs the same attention and buys nothing.
//
// Kept separate from `visual-probe.mjs` on purpose. A recorded observation is a JSON
// fixture, so a scoring rule can be tested — and, more to the point, *mutation*-tested:
// take a real clean observation, break exactly one thing in it, assert the judge fires
// on that dimension and stays silent on every other. That is the only way to tell a
// check that works from a check that is merely always-on.

// --- thresholds -------------------------------------------------------------------
// Named rather than inlined so a test can import them and so a change to one is a
// visible change to the contract rather than an edit buried in an expression.
export const THRESHOLDS = {
  // Below this share of the content column, the first screen reads as an empty page
  // with a header on it. Calibrated against a real three-row list whose table filled
  // 38% and still looked empty in a screenshot, and a dashboard at 71% that did not.
  fillFloor: 0.30,
  // A page may end. It may not end in its top third and leave the rest blank: that is
  // the "one table, then nothing" shape a generic renderer falls into.
  deadTailFloor: 0.45,
  // A heading has to outrank body text by more than a rounding error. 1.5x is the
  // smallest step that survives at 390px, where headings shrink first.
  headingRatio: 1.5,
  // Fewer than three rendered type sizes on a page carrying real content is a page
  // with no reading order.
  typeSteps: 3,
  contrastNormal: 4.5,
  contrastLarge: 3.0,
  // WCAG's own minimum touch target. Anything under it is a control a thumb misses --
  // on either edge, which is why the check reads `min(width, height)` and not `height`.
  tapTarget: 44,
  // The smallest size body-weight text may render at on a phone. 14px is the floor the
  // delivered-product rubric grades against and the size below which CJK loses stroke
  // separation at 390px; 12px (`text-xs`) is what a shared primitive defaults to.
  bodyFloor: 14,
  // One badge under the floor is a badge. A third of the page's text nodes under it is
  // the systematic case the rubric calls `系统性12-13px文本`, and the severe threshold is
  // the share the delivered console actually measured (33/95 = 0.35).
  smallTextShare: 0.15,
  smallTextSevere: 0.30,
  // A column empty on every record is a column the page should not carry. Three rows
  // is the smallest sample where "all of them" means anything.
  blankColumnRows: 3,
  // Two more questions about a column, both of which need the values and not just their
  // presence, and both floored at four rows for one reason:
  // `new-sKills/tests/counted-numeric-column.test.mjs` settled that floor for the second
  // of them ("三条看不出是不是计数") and the first is the same claim about the same
  // sample. Three of anything is a coincidence; four is a column.
  //
  //   uniformColumn   every rendered cell reads the same value
  //   countedColumn   the values are an arithmetic run — a generator counting, not data
  uniformColumnRows: 4,
  countedColumnRows: 4,
  // How much of a board's on-screen width its empty lanes may take. Measured on a
  // delivered 客户档案 board: four lanes of 272px in a 1136px band, 草稿 3 / 生效 0 /
  // 停用 3 / 已归档 0 — 48% of the page's width showing two dashes, scored 100 because
  // `fillMetrics` folds the surface into *rows* and every row of that band is inked by
  // the two lanes on the left. A third is the point where the empty half stops reading
  // as headroom and starts reading as the page not having loaded: one empty lane in
  // three (33%) is a board with a state nobody is in, two in four (50%) is half a screen.
  emptyLaneShare: 1 / 3,
  // A plot that reserves this much height owes the reader more than two marks. 300px is
  // under the 352px the delivered 销售排行榜 chart measured (two bars, four categories,
  // `max-h-[22rem]` = 352px at the default type scale) and above `min-h-[16rem]` = 256px,
  // which is the floor `chart-view.tsx` deliberately sets so a phone plot is not all
  // axis. Anything between those two is a chart that asked for its maximum height and
  // drew a pair of slabs.
  chartPlotHeight: 300,
  chartMarks: 2,
  // More than this many filled, page-level controls and no one of them reads as the
  // action to take.
  competingPrimaries: 3,
  // Two views whose structural signature matches render identically.
  repetitionShare: 0.6,
  // A second threshold on the same two measurements, not a second measurement. A flat
  // per-finding weight makes "62% of the screen is dead" cost exactly what "46%" costs,
  // and a product where most pages sit near the worse number then averages out to a
  // score that disagrees with its own screenshots.
  deadTailSevere: 0.6,
  fillSevere: 0.18,
};

const WEIGHTS = { blocker: 25, major: 10, minor: 3 };

// Which `blocker` findings a score is not allowed to absorb.
//
// The average is the point of `scoreApp` and also its blind spot: one page whose records
// render as `undefined` sits in a population with fifty-nine good ones and the product
// reports 97. `deliveredBlock` already refuses to say "hand it over" while any blocker
// stands, and that was the right first move -- but it only speaks when the ledger shows
// the release sequence closing, so a `judge` run on its own still printed a high
// number with the blocker filed under `findings[]` and exited zero. A number that cannot
// be wrong about the thing it is worst at is not a verdict.
//
// The split is not "blocker vs the rest", because `blocker` covers two different claims.
// `fill` and `whitespace` at their severe thresholds say *this page is too empty* -- a
// real defect, and one whose fix is composition: more surface, a second region, a summary
// band. Gating on it is how a run ends up cropping photographs to chase a density number
// (it did once) or padding a page with furniture nobody asked for. Those stay reported and
// keep their weight.
//
// These four say *this page does not work*, and no amount of the rest of the product
// makes them acceptable:
//   routing    the contract routes a View to a path the app does not serve — a 404
//   rawValue   a value reached the screen as `undefined` / `[object Object]` / `NaN`
//   pageError  the View threw while rendering
//   overflow   at 390px the page scrolls sideways — the mobile task cannot be completed
// The last one is a viewport claim, so it disqualifies only where it is one: `overflow`
// is pushed as `blocker` on mobile and `major` on desktop already, and the severity check
// below carries that distinction without restating it.
const DISQUALIFYING = new Set(['routing', 'rawValue', 'pageError', 'overflow']);

/**
 * The blocker-severity findings that a page cannot be handed over carrying, as opposed to
 * the ones it can be handed over *with* (see `deliveredBlock`). Exported because two
 * callers ask the same question — the command that sets an exit code, and the test that
 * pins which dimensions are on this list.
 */
export function disqualifyingFindings(findings = []) {
  return (Array.isArray(findings) ? findings : [])
    .filter(item => item?.severity === 'blocker' && DISQUALIFYING.has(item.dimension));
}

function finding(dimension, severity, message, { evidence, fix, viewId, viewport } = {}) {
  return { dimension, severity, message, evidence, fix, viewId, viewport };
}

// The share of the content column that carries anything, and how much of it is dead
// at the bottom. Both read from the same row profile the probe recorded.
export function fillMetrics(observation) {
  const ink = observation.ink ?? {};
  const rows = ink.surfaceRowProfile ?? [];
  const cols = Math.max(1, ink.surfaceCols ?? 1);
  if (rows.length === 0) return { fill: 0, deadTail: 0, lastInkedRow: -1 };
  const total = rows.length * cols;
  const inked = rows.reduce((sum, value) => sum + value, 0);
  let lastInkedRow = -1;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (rows[index] > 0) { lastInkedRow = index; break; }
  }
  return {
    fill: total === 0 ? 0 : inked / total,
    deadTail: (rows.length - 1 - lastInkedRow) / rows.length,
    lastInkedRow,
  };
}

// The rendered type scale, weighted by how much text each step actually carries — a
// single 32px word in a badge is not a heading level, and counting elements rather
// than characters is how a scale gets credited for steps nobody reads.
export function typeScale(observation) {
  const steps = (observation.typography ?? []).filter(step => step.chars > 0);
  if (steps.length === 0) return { steps: 0, bodyPx: 0, maxPx: 0, ratio: 0 };
  const byChars = [...steps].sort((left, right) => right.chars - left.chars);
  const bodyPx = byChars[0].px;
  const maxPx = Math.max(...steps.map(step => step.px));
  return {
    steps: new Set(steps.map(step => step.px)).size,
    bodyPx,
    maxPx,
    ratio: bodyPx === 0 ? 0 : maxPx / bodyPx,
  };
}

// Which controls read as *the* action on this page. Nav is excluded: a highlighted
// current-page link is not a call to action, and counting it as one is how a judge
// convinces itself every page has a primary button.
export function primaryControls(observation) {
  return (observation.controls ?? []).filter(control => !control.inNav
    && control.filled && control.backgroundDistance >= 60 && control.area >= 900);
}

/**
 * 哪些能点的东西被悬浮控件压住了。
 *
 * D8.5 那条评语里 200% 缩放**之外**的另一半。缩放那一半这个流程已经在量了
 * (`measureZoom200`,判据是 WCAG 1.4.4 的文档级横向滚动),而「悬浮控件压住筛选栏」
 * 从来没人量过。
 *
 * 判据不是拍的,两头都在渲染器里写着:
 *   - `app-support.tsx:44` 是 `<div className="fixed bottom-5 end-5 z-40 …">` —— 反馈入口
 *     与使用指南那两个按钮,**每一页都画**,画在视口的右下角而不是文档流里。
 *   - `entity-list-view.tsx:1290` 的筛选栏带 `data-list-filter-bar="true"`,它在文档流里,
 *     宽度随筛选项个数增长,`flex-wrap` 换行之后会一直长到页面底部。
 * 两个东西谁都不知道对方在哪,于是筛选项一多,右下角那个悬浮按钮就坐在最后一行筛选控件上。
 *
 * 为什么判「压住可交互的东西」而不是「压住任何东西」:一个悬浮按钮盖在留白或一段正文上是
 * 这类控件的**正常样子** —— 它就是要浮在内容之上,把这也算成缺陷等于要求产品别用悬浮控件。
 * 而盖住一个 input / button / select 是另一件事:那个控件从产品里被拿掉了,读者点下去点到的
 * 是悬浮控件本身。这条边界让判据只在「有人因此点不到东西」时说话 —— 和这个文件里
 * `overflowing` 只认整页横向滚动(局部容器自己滚是允许的)是同一条纪律。
 *
 * 纯几何,不读 DOM:矩形由 `visual-probe.mjs` 量好送进来,和 `fillMetrics` /
 * `primaryControls` 同一个分工。
 *
 * 1px 容差:亚像素布局会让两个**相邻**的矩形差一点点,而相邻不是遮挡。同 `measureZoom200`
 * 里那条容差,同一个理由。
 */
export function obstructedControls(obstruction) {
  const floating = Array.isArray(obstruction?.floating) ? obstruction.floating : [];
  const interactive = Array.isArray(obstruction?.interactive) ? obstruction.interactive : [];
  const hits = [];
  for (const control of interactive) {
    for (const cover of floating) {
      // 悬浮控件自己既在悬浮那一份里、又是个能点的东西,它不算被自己压住。
      if (cover.element === control.element) continue;
      const a = control.rect, b = cover.rect;
      if (!a || !b) continue;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > 1 && overlapY > 1) {
        hits.push({
          control: control.element,
          by: cover.element,
          overlap: { x: Math.round(overlapX), y: Math.round(overlapY) },
        });
        break;
      }
    }
  }
  return hits;
}

// The raw view-type vocabulary is open-ended (152 distinct strings across the pack
// corpus), so this matches words rather than an enumeration -- but on *tokens*, not
// substrings: `'Dashboard'.includes('board')` is true, and a substring match therefore
// classified the one archetype that legitimately shows no records as one that must.
const COLLECTION_WORDS = new Set([
  'list', 'board', 'kanban', 'table', 'grid', 'gallery', 'calendar', 'schedule',
  'timeline', 'queue', 'inbox', 'feed', 'roster', 'catalog', 'directory', 'pipeline',
]);
export function viewTypeTokens(viewType) {
  if (typeof viewType !== 'string' || viewType === '') return [];
  return viewType
    .split(/[^A-Za-z0-9]+/u)
    .flatMap(part => part.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+/gu) ?? [])
    .map(token => token.toLowerCase());
}
// A View whose `systemResource` is one of these is not a record collection whatever its
// `type` says, so the record-shaped checks below do not apply to it. Only `report`
// qualifies today: `PeriodReportView` renders a period table -- one row per month, summed
// across entities -- and by construction it carries no `[data-record-id]` and no
// `[data-empty-state]`, because neither has anything to mark. `trash` is deliberately NOT
// here: it lists real records and `TrashView` draws its own empty state, so the rule is
// right about it.
//
// The reason this needs saying at all is that a report View has nowhere to declare its
// archetype: `payload-help` documents it as `systemResource: "report"` plus `reportId`,
// and `type` is still required, so every one of them is authored `EntityList`. A measured
// Spanish POS page rendered twelve months of sums -- twelve `tbody` rows, real figures --
// and was charged four `emptyState` majors, one per viewport, for showing no records.
const NON_COLLECTION_RESOURCES = new Set(['report']);

export function isCollectionView(viewType, systemResource = null) {
  if (NON_COLLECTION_RESOURCES.has(systemResource)) return false;
  return viewTypeTokens(viewType).some(token => COLLECTION_WORDS.has(token));
}

// --- what a column says ------------------------------------------------------------
//
// Two rules below read the rendered cells rather than counting them, and both need the
// same two questions answered first: is this cell empty, and is it a number.

// The cell contents that are not a value. The first six are `visual-probe.mjs`'s own
// list, verbatim — the two halves have to agree on what an empty cell is, and they did
// not the last time one of them was edited alone. `–` and `N/A` are the two spellings the
// probe's list does not carry and a renderer can still emit for a missing value.
const EMPTY_CELLS = new Set(['', '-', '--', '—', '–', 'null', 'undefined', 'N/A']);

/**
 * The number a reader sees in this cell, or `null` when the cell is not one.
 *
 * Strict, because every consumer of it is a rule that would rather stay silent than
 * invent a finding: a cell that does not parse cleanly takes its whole column out of the
 * numeric rules. What it does accept is what the renderer's own formatter emits —
 * `Intl.NumberFormat` with a currency style or a percent, so a leading currency symbol,
 * group separators and a trailing `%` are formatting rather than part of the number.
 *
 * Which separator is the decimal one is decided by what follows it, not by a locale this
 * side does not know: a separator with exactly three digits behind it is a group
 * separator. The ambiguous case (`1,234` — 1234 in en, 1.234 in de) does not need
 * resolving for either caller, because reading a whole column the wrong way round is a
 * multiplication by a thousand, and neither "every value identical" nor "constant step"
 * changes under it.
 */
export function numericCell(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return null;
  const bare = trimmed
    .replace(/^[\p{Sc}\s]+/u, '')
    .replace(/[\s\u00a0\u202f]*%$/u, '')
    .trim();
  if (!/^[+-]?[\d.,\u00a0\u202f ]*\d$/u.test(bare)) return null;
  const cleaned = bare.replace(/[\s\u00a0\u202f]/gu, '');
  const decimalAt = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  const tail = decimalAt === -1 ? '' : cleaned.slice(decimalAt + 1);
  const digits = decimalAt !== -1 && tail.length !== 3
    ? `${cleaned.slice(0, decimalAt).replace(/[.,]/gu, '')}.${tail}`
    : cleaned.replace(/[.,]/gu, '');
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

// Every word the renderer can print for a boolean, and nothing else.
//
// This is not a vocabulary guess of the kind that never converges — it is the complete
// output range of one formatter: `record-fields.tsx`'s `formatFieldValue` holds a table
// of fifteen locales mapping `true`/`false` to exactly these thirty words, and a boolean
// field cannot render as anything outside it. So `uniformColumn` can exempt booleans
// without asking the DOM what a field's declared type is (it does not say) and without a
// list that has to grow with the product's language.
//
// Why exempt them at all: a two-valued column landing on one value across four rows is
// ordinary and usually correct — 已作废 is false for every live record by design, and a
// product would have to seed a voided one to satisfy a rule that fired here. A
// categorical column is the opposite case: 性别 reading 男 on all six records is the
// generator having only one value to give, which is the defect this rule is for.
//
// If a language is added to that table and not to this set, the failure is a boolean
// column reported as uniform — loud, on a page a reader can check, and not the silent
// direction. Copied deliberately rather than imported: this file has no I/O and the
// renderer is in another repository's template.
const BOOLEAN_WORDS = new Set([
  '是', '否', 'Yes', 'No', 'Sim', 'Não', 'Evet', 'Hayır', '예', '아니오', 'はい', 'いいえ',
  'Oui', 'Non', 'Ja', 'Nein', 'Sì', 'Sí', 'Да', 'Нет', 'Tak', 'Nie', 'Ya', 'Tidak',
  'نعم', 'لا',
].map(word => word.toLowerCase()));

/**
 * The columns whose every rendered cell reads the same value.
 *
 * Exported so a test can pin the shape and so the sweep that calibrated it can be rerun.
 */
export function uniformColumns(observation, floor = THRESHOLDS.uniformColumnRows) {
  return (observation.columns ?? []).flatMap(column => {
    const values = (column.values ?? []).map(value => String(value).trim())
      .filter(value => !EMPTY_CELLS.has(value));
    // Only a full column, in two senses. No blanks: a sample with blanks in it is a
    // column with blanks in it, and "all four non-empty cells agree" is a weaker claim
    // than this finding makes — `blankColumn` already speaks for the mostly-empty case.
    // And no *sampling*: the probe caps its recorded values, so a longer column comes
    // back short and "every row" would be a sentence about forty of a hundred rows.
    if (values.length < floor
      || values.length !== (column.values ?? []).length
      || values.length !== column.total) return [];
    const [first] = values;
    if (!values.every(value => value === first)) return [];
    if (BOOLEAN_WORDS.has(first.toLowerCase())) return [];
    return [{ field: column.field, label: column.label ?? column.field, value: first, rows: values.length }];
  });
}

/**
 * The numeric columns whose values are an arithmetic run — a generator counting rather
 * than a fact about each record.
 *
 * The criterion is a *constant step*, and it is not reinvented here:
 * `new-sKills/tests/counted-numeric-column.test.mjs` pinned both ends of it against a
 * real delivered menu (`8 / 10 / 12 / 14 / 16` for dishes declared 6–188) and against the
 * café whose six prices genuinely cluster in 22–39 without a constant step. Narrow is not
 * the defect; counted is. Two guards from that test carry over unchanged — a blank
 * anywhere takes the column out (the criterion cannot speak), and a zero step is the
 * other finding (`uniformColumn`), not this one.
 *
 * The one guard that *cannot* carry over is its span-share test, which asks what share of
 * the field's declared `min`–`max` the run covers so a deliberate walk across the whole
 * range is not called counting. There is no declared range on a rendered page and no
 * honest proxy for one. That same test grew the answer for exactly this case — a numeric
 * column with no declared range — and it is the guard used here instead: **a step of one
 * is let through**, because 1…N is what a genuine 名次 or 楼层 column looks like and
 * reporting it would be reporting the correct answer. A step of 20 is a generator.
 */
export function countedColumns(observation, floor = THRESHOLDS.countedColumnRows) {
  return (observation.columns ?? []).flatMap(column => {
    const cells = column.values ?? [];
    if (cells.length < floor || cells.length !== column.total) return [];
    const values = cells.map(cell => numericCell(cell));
    if (values.some(value => value === null)) return [];
    const sorted = [...values].sort((left, right) => left - right);
    const step = sorted[1] - sorted[0];
    if (step <= 0) return [];
    // A permutation of 1…N. See the doc comment: this is the shape a real rank, floor or
    // seat number has, and `counted-numeric-column.test.mjs` pins it on the other side.
    if (step === 1) return [];
    // Floating point: `0.1, 0.2, 0.3` differ by 0.09999999999999998. Compared against the
    // step rather than against an absolute epsilon so the tolerance scales with the run.
    const arithmetic = sorted.every((value, index) =>
      index === 0 || Math.abs((value - sorted[index - 1]) - step) < Math.abs(step) * 1e-9);
    if (!arithmetic) return [];
    return [{
      field: column.field,
      label: column.label ?? column.field,
      step,
      values: sorted,
      rows: sorted.length,
    }];
  });
}

/**
 * The board's lanes, grouped by the band they sit in and measured by how much of the
 * window each one is actually taking.
 *
 * Two things this has to get right, and both are the difference between a defect and a
 * fact about the window rather than about the product.
 *
 * *Clipped to the viewport.* A board wider than the window scrolls, and `kanban-board`
 * says so on the page (「共 6 列，可横向滚动查看其余列」). Its off-screen lanes are lanes
 * the reader has not reached, not whitespace they are looking at, so they leave both the
 * numerator and the denominator — a six-state lifecycle is not a worse board than a
 * four-state one. What stays is exactly the band the screenshot shows.
 *
 * *Side by side, not stacked.* Below `kanban-board`'s `xl:` breakpoint every lane is
 * `w-full` and they come down the page one under the other. The same two empty lanes then
 * cost vertical room like any other surface, which is `whitespace`'s question and not
 * this one — and their widths would sum to several screens, which is not a share of
 * anything.
 */
export function laneBands(observation) {
  const windowWidth = observation.viewport?.width ?? 0;
  const bands = new Map();
  for (const lane of observation.lanes ?? []) {
    const left = lane.left ?? 0;
    const right = left + (lane.width ?? 0);
    const visibleWidth = windowWidth > 0
      ? Math.max(0, Math.min(right, windowWidth) - Math.max(left, 0))
      : (lane.width ?? 0);
    if (visibleWidth <= 0) continue;
    const key = lane.band ?? 0;
    bands.set(key, [...(bands.get(key) ?? []), { ...lane, visibleWidth }]);
  }
  for (const [key, group] of bands) {
    // At least two lanes on the same row of the page. The tolerance is a few pixels
    // rather than an exact match: lanes of different content heights still start at the
    // same y, and a sub-pixel grid disagrees in the last decimal.
    const sideBySide = group.length >= 2 && group.some((lane, index) =>
      group.some((other, otherIndex) => index !== otherIndex
        && Math.abs((lane.top ?? 0) - (other.top ?? 0)) <= 4
        && Math.abs((lane.left ?? 0) - (other.left ?? 0)) > 4));
    if (!sideBySide) bands.delete(key);
  }
  return bands;
}

export function scoreView(observation, { viewId, viewport, appContext = {} } = {}) {
  const findings = [];
  const at = { viewId: viewId ?? observation.surface?.viewId ?? null, viewport };
  const push = (dimension, severity, message, extra) =>
    findings.push(finding(dimension, severity, message, { ...at, ...extra }));

  // A page still painting its skeleton is a page this pass did not measure. Every
  // geometry check below would read the skeleton and not the product: empty surface,
  // 100% dead tail, no records, no headings -- a loading state reported as a design
  // failure. It was: `clinic-list` at 1440 scored dead-tail 1.00 plus an empty-state
  // finding off a screenshot that shows a skeleton. `settle()` waits six seconds for
  // `aria-busy` to clear; when it has not, "unmeasured" is the honest answer and a
  // score is not. `scoreApp` keeps these out of the average rather than scoring them
  // 100 (which hides a slow page) or 0 (which invents a defect).
  if (observation.busy === true) {
    return { viewId: at.viewId, viewport, score: null, unmeasured: 'still-loading', findings: [], metrics: null };
  }

  // A page that is not this View is not this View's score. The same argument as
  // `still-loading` one paragraph up, and a bigger hole: a not-found screen and a
  // refusal screen both render zero records, zero columns and byte-identical markup on
  // every route, so grading them charges the *product* for `emptyState` and
  // `repetition` findings that belong to the navigation. Measured on the 59-module
  // hotel PRD: 55 of 60 routes were wrong, every one of them scored 80, and the app's
  // reported score was a description of its 404 page.
  //
  // Both are real defects and neither is silent — `routing` is pushed as a finding so a
  // dropped page can never read as an absence — but they are defects of a different
  // kind, so they are reported rather than averaged into a design score.
  //
  // The test is the page's own marker, not `surface.viewId !== viewId`. That comparison
  // was written here first and removed: it asks two markers to agree about identity, and
  // nothing in the pipeline makes them — every recorded observation in the test corpus
  // carries the viewId of the page it was captured from, so replaying one under any other
  // id read as a redirect. A check that fires on its own fixtures is not calibrated.
  const outcome = observation.outcome ?? 'rendered';
  // A crashed page is the third screen that is not this View's, and the one that hid the
  // longest: `ErrorBoundary` catches a render-time throw, so the page reports 200, paints
  // a stack trace, and every measurement below reads *that* -- on the run this was found
  // on, the crashed View still scored 90 for hierarchy while showing its user an
  // exception. It is a `pageError` rather than a `routing` finding because the route is
  // fine; the component is not.
  if (outcome === 'crashed') {
    return {
      viewId: at.viewId,
      viewport,
      score: null,
      unmeasured: 'crashed',
      findings: [finding('pageError', 'blocker',
        'the View threw while rendering — the page shows an error screen, not the product',
        {
          ...at,
          evidence: (observation.pageErrors ?? [])[0]
            ?? `requested ${viewId ?? '?'}, the error boundary is what rendered`,
          fix: 'read the stack on the page itself — React caught this, so nothing was '
            + 'logged as an uncaught error. Check the View\'s adapter against the shape '
            + 'of the records it was handed',
        })],
      metrics: null,
    };
  }
  if (outcome !== 'rendered') {
    const why = outcome === 'not-found' ? 'not-found' : 'access-denied';
    return {
      viewId: at.viewId,
      viewport,
      score: null,
      unmeasured: why,
      findings: [finding('routing', outcome === 'not-found' ? 'blocker' : 'major',
        outcome === 'not-found'
          ? 'the contract routes this View to a path the app does not serve'
          : 'this View is closed to the role the judge browsed as',
        {
          ...at,
          evidence: `requested ${viewId ?? '?'}, page reported ${why}`,
          fix: outcome === 'not-found'
            ? 'the View declares a route no `<Route>` matches — compare the contract\'s '
              + '`path` against `App.tsx`'
            : 'grade this View under a role that can read it, or open it to the role the '
              + 'product lands on',
        })],
      metrics: null,
    };
  }

  const records = observation.records ?? {};
  const recordCount = records.count ?? 0;
  const fieldMarkers = records.fieldMarkers ?? 0;
  // A page "has content worth judging" when it has ink that is not an empty state.
  // Reading that off `[data-record-id]` instead -- the first cut here -- made every
  // layout check conditional on a QA marker, so a Kanban board whose cards carry no
  // record id (they do not; see `entity-view-adapters.tsx`) skipped fill, dead-tail,
  // hierarchy and CTA scoring entirely and scored a clean 100 while looking broken.
  const emptyByDesign = records.emptyStateVisible === true;
  const hasContent = !emptyByDesign && (observation.ink?.surfaceInk ?? 0) > 0;
  // Whether *records* specifically are expected here. Unknown view types answer "no":
  // the vocabulary is open-ended (152 raw type strings across the pack corpus), so an
  // allow-list mis-classifies by staying silent, and a deny-list mis-classifies by
  // inventing findings. Silence is the cheaper error for a judge meant to be trusted.
  const collection = isCollectionView(appContext.viewType, appContext.systemResource ?? null);
  // A period report is a twelve-row table of sums over a wide column: it covers little ink
  // and stops a third of the way down by construction, and there is no second panel its
  // "records" want. A form page is a title over labels and inputs — two type sizes are its
  // whole reading order. Measured on a household expense tracker: the report View took a
  // `fill` blocker on tablet and every EntityForm a `hierarchy` minor on both phone widths,
  // eleven points off a product whose pages were exactly what they should be.
  const reportLike = NON_COLLECTION_RESOURCES.has(appContext.systemResource ?? null);
  const formLike = viewTypeTokens(appContext.viewType).includes('form');
  const typeSteps = formLike ? 2 : THRESHOLDS.typeSteps;
  const rendersRecords = recordCount > 0 || fieldMarkers > 0;

  // --- page errors ------------------------------------------------------------
  // `judge` has always attached these -- `page.on('pageerror')`, spliced onto each
  // observation -- and nothing has ever read them. A View whose component threw still
  // scored on whatever the error boundary left behind: geometry, contrast and type
  // scale measured against a fallback, and the throw itself reported nowhere. Every
  // other finding here is a measurement against a threshold; this one is the page
  // saying it is broken in its own words, which is cheaper evidence than any of them.
  //
  // Attribution is best-effort and says so. The listener fires asynchronously, so an
  // error thrown late by page N can be spliced onto page N+1's observation; the run
  // still contains a page that threw, which is the fact worth acting on, and the fix
  // line names the imprecision rather than letting a reader chase the wrong View.
  const pageErrors = observation.pageErrors ?? [];
  if (pageErrors.length > 0) {
    push('pageError', 'blocker',
      `the page threw while rendering: ${pageErrors[0]}`,
      {
        evidence: pageErrors.slice(0, 3),
        fix: 'an uncaught exception during render — read the message against the View\'s '
          + 'adapter and its record shape. The listener is asynchronous, so a late throw '
          + 'can land on the next View measured; check this page and the one before it',
      });
  }

  // --- overflow ---------------------------------------------------------------
  const document_ = observation.document ?? {};
  if (document_.scrollWidth > document_.clientWidth + 1) {
    const widest = [...(observation.overflowing ?? [])].sort((left, right) => right.right - left.right)[0];
    push('overflow', viewport === 'mobile' ? 'blocker' : 'major',
      `page scrolls sideways: ${document_.scrollWidth}px of content in a ${document_.clientWidth}px window`,
      {
        evidence: widest ? `widest: ${widest.element} reaches ${widest.right}px` : undefined,
        fix: 'give the widest element a min-width of 0 (or `overflow-x: auto` on its own scroller) '
          + 'so it wraps inside the column instead of pushing the page',
      });
  }

  // --- fill and dead space ------------------------------------------------------
  const fill = fillMetrics(observation);
  if (hasContent && !reportLike && fill.fill < THRESHOLDS.fillFloor) {
    push('fill', fill.fill < THRESHOLDS.fillSevere ? 'blocker' : 'major',
      `content column is ${(fill.fill * 100).toFixed(0)}% covered — the first screen reads as empty`,
      {
        evidence: `${records.count} record(s) rendered, surface ${observation.surface?.height ?? '?'}px tall `
          + `in a ${observation.viewport?.height ?? '?'}px viewport`,
        fix: 'compose the page rather than stacking one surface: add the summary, grouping or '
          + 'secondary panel this entity\'s records want, or let the primary surface use the height',
      });
  }
  if (hasContent && !reportLike && fill.deadTail > THRESHOLDS.deadTailFloor) {
    push('whitespace', fill.deadTail > THRESHOLDS.deadTailSevere ? 'blocker' : 'major',
      `bottom ${(fill.deadTail * 100).toFixed(0)}% of the first screen carries nothing`,
      {
        evidence: `last inked row ${fill.lastInkedRow} of ${(observation.ink?.rowProfile ?? []).length}`,
        fix: 'the page ends a third of the way down: either the surface should grow into the '
          + 'space or a second region belongs under it',
      });
  }

  // --- hierarchy ----------------------------------------------------------------
  const scale = typeScale(observation);
  if (hasContent && scale.ratio > 0 && scale.ratio < THRESHOLDS.headingRatio) {
    push('hierarchy', 'major',
      `largest text is only ${scale.ratio.toFixed(2)}x body (${scale.maxPx}px vs ${scale.bodyPx}px)`,
      {
        evidence: `${scale.steps} distinct rendered size(s)`,
        fix: 'the page title has to outrank the rows under it — raise the heading step or lower '
          + 'the body one so the eye lands somewhere first',
      });
  } else if (hasContent && scale.steps < typeSteps) {
    push('hierarchy', 'minor',
      `only ${scale.steps} rendered type size(s) on a page with content`,
      { fix: 'a title, a section label and body text are three steps; a page with fewer has no reading order' });
  }

  // --- contrast -----------------------------------------------------------------
  const contrastFailures = (observation.contrast ?? []).filter(entry =>
    entry.ratio < (entry.large ? THRESHOLDS.contrastLarge : THRESHOLDS.contrastNormal));
  if (contrastFailures.length > 0) {
    const worst = [...contrastFailures].sort((left, right) => left.ratio - right.ratio)[0];
    push('contrast', 'major',
      `${contrastFailures.length} text run(s) below WCAG AA contrast`,
      {
        evidence: `worst ${worst.ratio}:1 at ${worst.fontPx}px — ${worst.element}`,
        fix: 'raise the foreground token, not the font size: the same pair repeats on every page '
          + 'that uses this role',
      });
  }

  // --- 200% zoom ----------------------------------------------------------------
  //
  // 只在缩放**引入**横向滚动时才报。本来 100% 就在溢出的页面是另一条发现(`overflowing`
  // 已经在报它),在这里重复扣一次分,是拿同一个缺陷收两次钱。
  const zoom = observation.zoom200;
  if (zoom && zoom.overflow && !zoom.overflowedAt100) {
    push('zoom', 'major',
      'the page needs horizontal scrolling at 200% browser zoom',
      {
        evidence: `document scrollWidth ${zoom.scrollWidth} > clientWidth ${zoom.clientWidth} at zoom 2`,
        fix: '一个固定像素的最小宽度在原地被撑破了 —— 找 `min-w-[…px]` 或写死宽度的容器，'
          + '改成 `max-w-*` 加自身的 `overflow-x-auto`。局部容器自己滚是允许的，整页滚不行。',
      });
  }

  // --- 悬浮控件压住能点的东西 ----------------------------------------------------
  //
  // D8.5 的另一半。判据与边界写在 `obstructedControls` 上。`major` 而不是 `blocker`:
  // 被压住的控件仍然在 DOM 里、键盘仍然到得了它,这不是「这一页不工作」那一档
  // (见 `DISQUALIFYING` 上面那段:那四条是「这一页不工作」),而是鼠标读者少了一个入口。
  const obstructed = obstructedControls(observation.obstruction);
  if (obstructed.length > 0) {
    const worst = obstructed[0];
    push('obstruction', 'major',
      `${obstructed.length} interactive control(s) sit under a floating control`,
      {
        evidence: `${worst.control} is covered by ${worst.by} (${worst.overlap.x}×${worst.overlap.y}px)`,
        fix: '悬浮控件画在视口上、被压的控件在文档流里，两者互不知情 —— 给页面底部留出'
          + '悬浮控件那一块的高度（`scroll-padding-bottom` 或容器自己的下内边距），'
          + '而不是把悬浮控件挪走：它每一页都在，挪一页解决不了下一页。',
      });
  }

  // --- clipped text -------------------------------------------------------------
  const hardClipped = (observation.clipped ?? []).filter(entry => !entry.ellipsis);
  if (hardClipped.length > 0) {
    push('clipping', 'major',
      `${hardClipped.length} label(s) cut off with no ellipsis`,
      {
        evidence: `${hardClipped[0].element} needs ${hardClipped[0].scroll}px, has ${hardClipped[0].client}px`,
        fix: 'let the control size to its text (or wrap it) — a truncated label with no ellipsis '
          + 'reads as a different word, not a shortened one',
      });
  }

  // --- calls to action ----------------------------------------------------------
  const primaries = primaryControls(observation);
  // Scoped to controls that could *be* the page's primary — the same exclusion
  // `primaryControls` makes one line up, for the same reason. `actionable` used to read
  // every control on the page, so a surface whose only verbs are per-row was charged with
  // having no page-level call to action: measured on four delivered ChartView pages, all
  // action-bearing controls were inside `[data-record-id]` and page-level ones numbered
  // zero. There is nothing to fill. `ChartView` is deliberately outside forge's
  // `MANAGED_COLLECTION`, so no 新建 exists to rank, and promoting one of the five row
  // buttons is exactly the `competing primaries` finding the branch below reports.
  //
  // The case this was written for still fires: an `EntityList` carries `新建` as a
  // page-level action control, so an outline-only list is caught as loudly as before.
  const actionable = (observation.controls ?? [])
    .some(control => control.action && !control.inNav && !control.inRecord);
  if (hasContent && actionable && primaries.length === 0) {
    push('cta', 'major', 'no control on the page reads as the primary action',
      {
        evidence: `${(observation.controls ?? []).filter(control => !control.inNav).length} page control(s), `
          + 'none filled against the page background',
        fix: 'give the entity\'s main verb a filled button; outline-on-white for everything means '
          + 'the reader ranks nothing',
      });
  } else if (primaries.length > THRESHOLDS.competingPrimaries) {
    push('cta', 'minor', `${primaries.length} controls compete as primary`,
      {
        evidence: primaries.slice(0, 4).map(control => control.text || control.element).join(', '),
        fix: 'one filled button per surface; the rest are secondary',
      });
  }

  // --- record markers --------------------------------------------------------------
  // Content on the page that the record query cannot see. Not a visual defect on its
  // own, but every record-level check downstream (this judge's, and `forge verify`'s
  // browser QA) is blind to this surface until it is fixed.
  if (collection && recordCount === 0 && fieldMarkers > 0) {
    push('markers', 'major', 'records render without a [data-record-id] marker',
      {
        evidence: `${fieldMarkers} field marker(s) present, 0 record markers`,
        fix: 'put data-record-id on the row/card wrapper in the structure adapter, '
          + 'the way record-table and record-cards already do',
      });
  }

  // --- empty state ---------------------------------------------------------------
  if (collection && !rendersRecords && !records.emptyStateVisible) {
    push('emptyState', 'major', 'surface renders no records and no empty state',
      {
        evidence: records.emptyStateMarked
          ? 'a [data-empty-state] node exists but is not visible'
          : 'no [data-empty-state] node in the page',
        fix: 'the most-seen screen in a new product is the one with nothing in it — draw it: '
          + 'what this page is for, and the control that puts the first record in it',
      });
  }

  // --- columns nobody filled -------------------------------------------------------
  const blankColumns = (observation.columns ?? [])
    .filter(column => column.total >= THRESHOLDS.blankColumnRows && column.filled === 0);
  if (blankColumns.length > 0) {
    push('blankColumn', 'major',
      `${blankColumns.length} column(s) empty on every row`,
      {
        evidence: blankColumns.map(column => `${column.field} (0/${column.total})`).join(', '),
        fix: 'drop the column from this View or seed the field — a column of blanks costs width '
          + 'and tells the reader the product is unfinished',
      });
  }

  // --- columns that carry one value ------------------------------------------------
  //
  // `blankColumn` above asks whether a column says anything. This asks whether it says
  // anything *different*, which is the question a reader answers by looking at it. A
  // delivered 客户档案 board rendered 性别 on every card and the value was 男 on all six
  // records: a row of every card and a column of every table spent on a fact that
  // separates no record from any other, and every dimension in this file scored the page
  // 100 because the cells had ink and the column was 6/6 filled.
  //
  // `minor`, and deliberately not more. The renderer is right — it was told to project
  // the field — and the fix is upstream in the fixtures or in the View's projection, so
  // this is a pointer rather than a verdict. What it must not be is silent: it is the
  // cheapest signal on the page that the records behind it were not generated with any
  // spread, and it is the one a reviewer notices first.
  const uniform = uniformColumns(observation);
  if (uniform.length > 0) {
    push('uniformColumn', 'minor',
      `${uniform.length} column(s) read the same value on every row`,
      {
        evidence: uniform.slice(0, 3)
          .map(column => `${column.label} = ${JSON.stringify(column.value)} on ${column.rows}/${column.rows} rows`)
          .join(', '),
        fix: 'either the records want a spread on this field (`nocode fixtures --review` is '
          + 'where a generator\'s single value gets answered) or the column is not worth its '
          + 'width on this View — a value identical on every row belongs on the detail page, '
          + 'not in the list',
      });
  }

  // --- columns a generator counted ---------------------------------------------------
  //
  // Measured on a delivered 销售排行榜: 订单数 reading 15 / 35 / 55 / 75 / 95 / 115 and 排名
  // reading 17 / 37 / 57 / 77 / 97 / 117 beside it — two arithmetic runs of step 20, one of
  // them a *rank*, none of the twelve numbers about the salesperson on its row. Legal
  // values, filled cells, a chart summing them, and a page nobody who reads it believes.
  //
  // `major`, one step above `uniformColumn`, because this one is not a projection
  // decision that could go either way: there is no reading of a constant step that is
  // about the records. `fixture-integrity`'s note is the same finding caught earlier and
  // cheaper — this side exists because a run that never opened that gate still ships a
  // page, and because the page is where a reviewer sees it.
  const counted = countedColumns(observation);
  if (counted.length > 0) {
    push('countedColumn', 'major',
      `${counted.length} numeric column(s) hold an arithmetic run, not data`,
      {
        evidence: counted.slice(0, 3)
          .map(column => `${column.label}: ${column.values.join(' / ')} — constant step ${column.step}`)
          .join('; '),
        fix: 'a constant step is a generator counting rows. Answer the column in '
          + '`nocode fixtures --review` (it reports the same run under "a numeric column was '
          + 'counted, not chosen"), then `--apply --reviewed`',
      });
  }

  // --- a board whose lanes are empty -------------------------------------------------
  //
  // The horizontal counterpart to `whitespace`, and the reason it needs its own rule:
  // `fillMetrics` reduces the surface to a row profile, so a band of lanes is inked as
  // long as *any* lane in it is. The 客户档案 board — 草稿 3, 生效 0, 停用 3, 已归档 0 —
  // measured dead-tail 0 and fill 0.46 while the right 48% of the page showed two dashes.
  //
  // Scored on width rather than on lane count, because width is what the reader loses,
  // and only on bands that fit on screen: a board that scrolls sideways has lanes the
  // reader has not been shown yet, and calling those whitespace would charge a product for
  // having more states than the window is wide.
  for (const [band, group] of laneBands(observation)) {
    const total = group.reduce((sum, lane) => sum + lane.visibleWidth, 0);
    const empty = group.filter(lane => (lane.records ?? 0) === 0);
    const emptyWidth = empty.reduce((sum, lane) => sum + lane.visibleWidth, 0);
    if (total <= 0 || empty.length === 0) continue;
    if (emptyWidth / total < THRESHOLDS.emptyLaneShare) continue;
    // Every lane empty is an empty board, which is `emptyState`'s finding and not this
    // one — this rule is about a board that has records and spends half its width not
    // showing them.
    if (empty.length === group.length) continue;
    push('emptyLane', 'minor',
      `${empty.length} of ${group.length} lanes hold no records — `
        + `${Math.round((emptyWidth / total) * 100)}% of the board's width`,
      {
        evidence: `${empty.map(lane => lane.label ?? lane.id).join(', ')} empty; `
          + `${group.filter(lane => (lane.records ?? 0) > 0)
            .map(lane => `${lane.label ?? lane.id} ${lane.records}`).join(', ')}`
          + (group.length > 1 ? ` (band ${band})` : ''),
        fix: 'either the records want spreading across the states the board draws — a lifecycle '
          + 'with two of its four states unused is a fixture question, not a layout one — or '
          + 'this View should group by a field the records actually vary on',
      });
  }

  // --- a plot taller than what it draws ----------------------------------------------
  //
  // `chart-view.tsx` sizes its cartesian plots `min-h-[16rem] max-h-[22rem]`, which is the
  // right call for a chart with something to compare and the wrong one for a chart with
  // two marks: the delivered 销售排行榜 gave 352px and one full screen-width to two bars
  // over four categories, above a six-row table that said the same thing in less room.
  // Ink-based dimensions cannot see this — a 352px panel with two 200px bars in it has
  // plenty of ink — so it needs the plot's own geometry against its own mark count.
  const thinCharts = (observation.charts ?? []).filter(chart =>
    (chart.plotHeight ?? 0) >= THRESHOLDS.chartPlotHeight
    && chart.kind !== null
    && (chart.marks ?? 0) > 0
    && (chart.marks ?? 0) <= THRESHOLDS.chartMarks);
  if (thinCharts.length > 0) {
    push('chartDeadSpace', 'minor',
      `${thinCharts.length} chart(s) reserve ${Math.round(thinCharts[0].plotHeight)}px `
        + `to draw ${thinCharts[0].marks} mark(s)`,
      {
        evidence: thinCharts.slice(0, 3)
          .map(chart => `${chart.title || chart.caption}: ${chart.marks} of ${chart.buckets} `
            + `${chart.kind} mark(s) in ${Math.round(chart.plotWidth)}x${Math.round(chart.plotHeight)}px`)
          .join('; '),
        fix: 'two marks are a comparison, not a plot: let this one size to what it draws '
          + '(or read the same two numbers as a pair of figures) and give the height back to '
          + 'the surface underneath it',
      });
  }

  // --- imagery ---------------------------------------------------------------------
  const images = observation.images ?? {};
  if ((images.broken ?? 0) > 0) {
    push('imagery', 'major', `${images.broken} image(s) failed to load`,
      { fix: 'a broken image is worse than none — check the seeded URLs or render a placeholder' });
  }

  // --- raw values ---------------------------------------------------------------------
  // A page can be geometrically perfect and still show its plumbing. This one caught a
  // `门店照片` column rendering `https://images.unsplash.com/photo-1560…` as body copy on
  // every row, beside the leading thumbnail already showing that photograph -- a defect
  // every other dimension scored 100 on, because a URL has ink like any other text.
  //
  // Graded by kind, not by count. A URL in a cell is a formatter that did not know the
  // type: the page is wrong but legible. `[object Object]` or `Invalid Date` is a value
  // that did not survive its own pipeline, and no reader can recover it.
  const rawValues = observation.rawValues ?? [];
  const rawUrls = rawValues.filter(entry => entry.kind === 'url');
  const rawPlaceholders = rawValues.filter(entry => entry.kind === 'placeholder');
  if (rawUrls.length > 0) {
    push('rawValue', 'major',
      `${rawUrls.length} value(s) render as a raw URL: ${rawUrls[0].field ?? rawUrls[0].element}`,
      {
        evidence: rawUrls.slice(0, 3).map(entry => entry.sample),
        fix: 'the field is an image or file type reaching a text formatter — render it as a thumbnail or a named link, not as its address',
      });
  }
  if (rawPlaceholders.length > 0) {
    push('rawValue', 'blocker',
      `${rawPlaceholders.length} value(s) render as ${rawPlaceholders[0].sample}`,
      {
        evidence: rawPlaceholders.slice(0, 3).map(entry => `${entry.field ?? entry.element}: ${entry.sample}`),
        fix: 'a value did not survive formatting — check the field type against what the record actually holds',
      });
  }

  // --- responsive -------------------------------------------------------------------
  if (viewport === 'mobile') {
    // Both axes. This check read `height` alone for as long as it existed, and the
    // template's own rule under `(pointer: coarse)` sets `min-height: 44px` and nothing
    // else — so the gate was asking the one question the fix had already answered. A
    // delivered console was scored `部分文字链接只有约36px宽` on three row actions
    // measured at **36x44**: 44 tall because the CSS pinned that axis, 36 wide because
    // neither the CSS nor this check looked at the other one. A thumb misses a 36px
    // target whichever side it is short on, so the measurement is the smaller edge.
    const small = (observation.controls ?? []).filter(control => {
      if (control.inNav) return false;
      const width = control.width ?? 0;
      const height = control.height ?? 0;
      if (height <= 0 || width <= 0) return false;
      return Math.min(width, height) < THRESHOLDS.tapTarget;
    });
    if (small.length > 0) {
      push('responsive', 'minor',
        `${small.length} tap target(s) under ${THRESHOLDS.tapTarget}px on their short edge`,
        {
          evidence: small.slice(0, 3)
            .map(control => `${control.text || control.element} ${control.width}x${control.height}px`).join(', '),
          fix: 'raise the control\'s short edge at this breakpoint — `min-height` alone leaves a '
            + 'narrow text action such as 去处理 at 36px wide; a 28px row action is a miss on a thumb',
        });
    }
  }

  // --- legibility -------------------------------------------------------------------
  //
  // The floor, which is a different question from the scale above. `typeScale` asks
  // whether the page has a reading order (how many steps, how far the heading outranks
  // body) and a page can answer that perfectly while rendering most of its text too
  // small to read: three steps at 12/16/24px is three steps. A delivered console was
  // scored 0.50 on readability with `390px可见文本最小12px,33/95个可见文本节点低于14px`
  // and a green `judge` beside it, because nothing here had ever asked for a minimum.
  //
  // Counted on nodes rather than characters on purpose, and it is the one place in this
  // file that does. `chars` is the right weight for "what is the body size" — a badge is
  // not a type step — but the wrong one for "how much of this page is unreadable": the
  // 12px text on a generated page is labels, badges and captions, individually short and
  // collectively most of what a reader has to scan. Weighting by length would let a
  // single long paragraph at 16px vote down thirty unreadable labels.
  //
  // Mobile only. `text-xs` in a desktop table header is a deliberate density decision at
  // a reading distance where it works; the same utility at 390px is the defect.
  if (viewport === 'mobile') {
    const steps = (observation.typography ?? []).filter(step => step.chars > 0);
    const nodes = steps.reduce((sum, step) => sum + (step.count ?? 0), 0);
    const belowSteps = steps.filter(step => step.px > 0 && step.px < THRESHOLDS.bodyFloor);
    const below = belowSteps.reduce((sum, step) => sum + (step.count ?? 0), 0);
    if (nodes > 0 && below / nodes >= THRESHOLDS.smallTextShare) {
      push('legibility', below / nodes >= THRESHOLDS.smallTextSevere ? 'major' : 'minor',
        `${below} of ${nodes} text node(s) render under ${THRESHOLDS.bodyFloor}px at 390px`,
        {
          evidence: belowSteps
            .sort((left, right) => right.count - left.count).slice(0, 3)
            .map(step => `${step.px}px x${step.count} (${step.sample})`).join(', '),
          fix: 'raise the floor at this breakpoint rather than per component — the sizes are '
            + 'shared primitives (badges, table labels, captions), so one rule under `md` '
            + 'moves all of them and the desktop density decision is left alone',
        });
    }
  }

  // --- CJK cells rendered near-vertically -------------------------------------------
  // A column narrow enough that its Chinese wraps one or two glyphs per line is a column
  // nobody can read at a glance, and it happens on the width the renderer did not budget
  // for — `renderer-backlog.md` §7 closed half of the CJK label problem and left the
  // other half to the pack. The probe applies static-product-ui's rule 15 unchanged; this
  // only grades it. One cell is the defect: a table with one near-vertical column is a
  // table the reader turns their head for.
  const nearVertical = observation.cjkNearVertical ?? [];
  if (nearVertical.length > 0) {
    push('legibility', 'major',
      `${nearVertical.length} table cell(s) render CJK text near-vertically`,
      {
        evidence: nearVertical.slice(0, 3)
          .map(cell => `${cell.field ?? cell.element} ${cell.width}px x ${cell.lines} lines (${cell.sample})`).join(', '),
        fix: 'give the column a minimum width in em (`min-w-[6em]`) or let the table scroll in its '
          + 'own box at this breakpoint — a CJK label needs about 3.2em before it stops stacking',
      });
  }

  // --- control access ---------------------------------------------------------------
  // Whether a control can be reached and named. Sizes are `responsive`; this is the rest
  // of the usability floor, and it is graded conservatively because the shared renderer
  // is calibrated clean on all four (references/renderer-baseline.json): a `blocker` here
  // would be a new way for a hand-authored page to fail, not a new way for the product to.
  //   deadLink   an `<a href="#">` is a span pretending — pressing it moves nothing: major
  //   unnamed    an icon-only control with no name at all: a reader cannot find it: minor
  //   unreachable a control with tabIndex -1 outside a roving composite: minor
  //   composite  a tablist / menu / listbox no tab stop enters: minor
  const access = observation.access ?? {};
  const deadLinks = access.deadLinks ?? [];
  if (deadLinks.length > 0) {
    push('access', 'major', `${deadLinks.length} link(s) go nowhere (href="#" or javascript:)`,
      {
        evidence: deadLinks.slice(0, 3).map(entry => `${entry.element} href=${JSON.stringify(entry.href)}`).join(', '),
        fix: 'give the anchor a real route, or make it a <button type="button"> with the handler it wanted',
      });
  }
  const unnamed = access.unnamed ?? [];
  if (unnamed.length > 0) {
    push('access', 'minor', `${unnamed.length} control(s) have no accessible name`,
      {
        evidence: unnamed.slice(0, 3).map(entry => entry.element).join(', '),
        fix: 'an icon-only control needs `aria-label`; an input needs a <label> — a control with no '
          + 'name is one a screen reader announces as "button"',
      });
  }
  const unreachable = access.unreachable ?? [];
  if (unreachable.length > 0) {
    push('access', 'minor', `${unreachable.length} control(s) cannot be reached from the keyboard`,
      {
        evidence: unreachable.slice(0, 3).map(entry => `${entry.element} tabIndex=${entry.tabIndex}`).join(', '),
        fix: 'drop the `tabindex="-1"`, or make it a native button — a mouse-only control fails the '
          + 'keyboard user and the browser QA that presses Enter',
      });
  }
  const composites = access.compositesWithoutTabStop ?? [];
  if (composites.length > 0) {
    push('access', 'minor', `${composites.length} composite widget(s) have no tab stop`,
      {
        evidence: composites.slice(0, 3).map(entry => `${entry.element} (${entry.items} items)`).join(', '),
        fix: 'a tablist / menu / listbox needs exactly one item at tabindex="0" (roving) so the '
          + 'keyboard can enter it',
      });
  }

  // --- repetition (app context, judged per view so the finding lands somewhere) ------
  const share = appContext.signatureShare;
  if (share && share.count > 1 && share.ratio >= THRESHOLDS.repetitionShare) {
    push('repetition', 'major',
      `${share.count} of ${share.total} views render the same structure`,
      {
        evidence: `signature shared with: ${share.peers.slice(0, 4).join(', ')}`,
        fix: 'the archetype is doing no work — these entities want different pages '
          + '(a catalogue grid, a document envelope, a roster board), not one table with different headers',
      });
  }

  const penalty = findings.reduce((sum, item) => sum + (WEIGHTS[item.severity] ?? 0), 0);
  return { viewId: at.viewId, viewport, score: Math.max(0, 100 - penalty), findings, metrics: { fill, scale } };
}

// Structural repetition is the one question a single page cannot answer. Grouped here,
// then handed back into `scoreView` as `appContext` so the finding lands on the views
// it is about rather than in a summary nobody reads.
export function signatureShares(observations) {
  const groups = new Map();
  for (const entry of observations) {
    const key = entry.observation?.signature ?? '';
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(entry.viewId);
    groups.set(key, group);
  }
  const total = observations.length;
  const shares = new Map();
  for (const [, members] of groups) {
    for (const viewId of members) {
      shares.set(viewId, {
        count: members.length,
        total,
        ratio: total === 0 ? 0 : members.length / total,
        peers: members.filter(member => member !== viewId),
      });
    }
  }
  return shares;
}

export function scoreApp(entries) {
  // Desktop only, and only pages that finished rendering: a skeleton's shape is the
  // skeleton's, not the product's, so a page measured mid-load would vote every other
  // page's structure "repetitive" (or be voted so itself) on the strength of a loading
  // state. Two loading pages look identical because loading looks identical.
  // ...and only pages that are the product's own. A not-found screen is byte-identical
  // on every route it is served for, so leaving 55 of them in the population made
  // "55 of 60 views render the same structure" true of the 404 page and charged it to
  // the five real ones. Same argument as the `busy` clause it sits beside: a page whose
  // markup is not this product's markup cannot vote on whether this product repeats
  // itself.
  const shares = signatureShares(entries.filter(entry =>
    entry.viewport === 'desktop'
    && entry.observation?.busy !== true
    && (entry.observation?.outcome ?? 'rendered') === 'rendered'));
  const views = entries.map(entry => scoreView(entry.observation, {
    viewId: entry.viewId,
    viewport: entry.viewport,
    appContext: {
      viewType: entry.viewType,
      systemResource: entry.systemResource,
      signatureShare: entry.viewport === 'desktop' ? shares.get(entry.viewId) : undefined,
    },
  }));
  const findings = views.flatMap(view => view.findings);
  const byDimension = {};
  for (const item of findings) {
    byDimension[item.dimension] = (byDimension[item.dimension] ?? 0) + 1;
  }

  // A view's score is its *worst* viewport, not the average of them. A page that is
  // unreadable at 390px is an unreadable page; averaging it with its desktop twin is
  // how a product with a broken mobile layout reports as fine, and mobile-only findings
  // are the ones this pass exists to catch cheaply.
  const measured = views.filter(view => view.score !== null);
  const perView = new Map();
  for (const view of measured) {
    const previous = perView.get(view.viewId);
    if (previous === undefined || view.score < previous) perView.set(view.viewId, view.score);
  }
  const scores = [...perView.values()].sort((left, right) => left - right);
  const mean = values => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  // The worst decile, not the average of everything.
  //
  // Taking a view's worst viewport was already the right move and stopped one page from
  // hiding behind its desktop twin. Averaging *across views* put the same blindness back one
  // level up: measured over 40 delivered runs, the arithmetic mean sat at 90-100 on every
  // one of them, and thirteen of those reports carried 79 major findings between them. One
  // scored 100 while three of its pages had findings; another scored 96 with a page at 70.
  // A page a reviewer opens is not diluted by the ninety-five they do not open.
  //
  // The worst decile keeps the same measurement and stops averaging it away: on that same
  // population it spreads 70-100 where the mean spread 90-100, and it moves for exactly the
  // pages a reader would complain about. `k` is at least one, so a product with few views
  // reports its worst one rather than reporting nothing.
  //
  // **A number that goes down here is this pass working.** `meanScore` keeps the old
  // arithmetic beside it, for comparison against runs recorded before this change and for
  // nothing else -- it is not the verdict, and no gate reads it.
  const decile = scores.slice(0, Math.max(1, Math.ceil(scores.length / 10)));
  const score = scores.length === 0 ? 0 : mean(decile);
  return {
    score,
    meanScore: scores.length === 0 ? 0 : mean(scores),
    // The pages the decile is speaking for. Reported, never gated: measured on the same 40
    // runs this fires on 4 of them and never twice in one product, which makes it a useful
    // pointer and a bad door. Two thresholds that look reasonable and are not, on this data:
    // `blocker >= 1` (all 12 observed blockers are `fill`, which `DISQUALIFYING` deliberately
    // excludes -- see below) and `major >= 5` (fires on 23 of 40, so it would stop more
    // ordinary runs than broken ones).
    weakViews: [...perView.entries()]
      .filter(([, value]) => value < 70)
      .sort((left, right) => left[1] - right[1])
      .map(([viewId, value]) => ({ viewId, score: value })),
    // Beside the average, and never folded into it: the findings the average is not
    // allowed to absorb. Empty on a product with none, which is the common case and the
    // one that has to stay quiet — see `DISQUALIFYING` for what is on this list and what
    // is deliberately not.
    disqualifying: disqualifyingFindings(findings).map(item => ({
      viewId: item.viewId,
      viewport: item.viewport,
      dimension: item.dimension,
      message: item.message,
      fix: item.fix,
    })),
    // The denominator, beside the number it divides. A score is an average over the
    // views that could be measured, and reporting it bare let a 100 over five graded
    // pages of a sixty-page product read as a finished product. `unmeasured` below says
    // *which* ones dropped out and why; these two say how much of the app the headline
    // covers at all.
    measured: scores.length,
    expected: new Set(entries.map(entry => entry.viewId)).size,
    views,
    findings,
    byDimension,
    // Which role's projection was measured. Two runs of the same app under different
    // roles are two different products -- different nav, different views, different
    // records -- and a comparison that does not carry the role compares them as one.
    roles: [...new Set(entries.map(entry => entry.observation?.role ?? null)
      .filter(value => value !== null))],
    unmeasured: views.filter(view => view.score === null)
      .map(view => ({ viewId: view.viewId, viewport: view.viewport, why: view.unmeasured })),
    worst: [...measured].sort((left, right) => left.score - right.score).slice(0, 5)
      .map(view => ({ viewId: view.viewId, viewport: view.viewport, score: view.score })),
  };
}
