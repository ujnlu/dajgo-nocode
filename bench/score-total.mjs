#!/usr/bin/env node
// 从 criterion 分数表算出 `final_total`，一步不省，中间量全部打印出来。
//
// 为什么需要这个文件：`final_total` 是四层嵌套的算术
// （criterion → dimension → quality → final，外加 D0 连乘和 blocker 特例），
// 而每一轮报告都在手算它。手算的问题不是会算错 —— 是**算错了没人看得出来**：
// 一个 0.688 和一个 0.691 在报告里长得一样，而 0.003 恰好是 R17 在
// `frappe-complex-03` 上报出来的全部增益。
//
// 所以这个文件的验收标准不是「能算」，是**能逐位复现五道题的历史分**：
//
//   internal-admin-system-base  0.747   frappe-light-c-only-02  0.299
//   complex-saas-01             0.214   light-web-b-plus-c-03   0.054
//   frappe-complex-03           0.049
//
// 权重**只从冻结 Rubric 读**（`cases/<id>/rubrics.json` 的
// `dimensions[].criteria[].weight`），一个都不写在这个文件里。理由不是洁癖：
// 这些权重不是均分的 —— `internal-admin` 的 D1 是 16 条 `0.058824` 加一条
// `0.058816`，最后一条吸收了 17 等分的余数。写死就会在余数上差一位，而差一位
// 恰好是这个文件要抓的那种错。
//
// 三条容易搞错的规则，逐条实现，都在下面标了出处：
//
//   1. **D7 权重 0，不进 quality。** 照写照报，但乘 0。
//   2. **D0 先按 defect_key 去重再连乘**，`blocker=0.5 / major=0.8 / minor=0.95`，
//      全部 minor 合并后**最低 0.8**（`minor_penalty_floor`）。
//   3. **>=2 个 blocker 走特例**：`final = D1 × 0.1`，不走常规乘积。
//      注意 `frappe-complex-03` 是 **1 个** blocker，所以它走的是常规乘积
//      乘 0.5，不是特例 —— 这两条差 0.02 分，R13/R17 都判对了。
//
// rounding=3 只施加在**报告出来的那一层**，不在中间层反复取整。这一点是实测过的：
// 在 dimension 层就取整，`frappe-light-c-only-02` 的 quality 从 0.632 变成 0.633。
// 历史报告的写法是「dimension 报 3 位、quality 用 dimension 的 3 位值再算」，
// 所以这里跟着它：`--rounding-mode staged`（默认）复现历史，`exact` 全程不取整。
// 两个都算出来一起报，差值就是取整策略的全部影响，不必再争。
//
// 用法:
//   node bench/score-total.mjs --scores <scores.json> [--rubric <rubrics.json>]
//   node bench/score-total.mjs --replay-history <reports-dir>   # 逐位复现五道题
//
// `scores.json` 的形状（`weights` 缺省时从 `--rubric` 取）:
//   {
//     "instance": "internal-admin-system-base",
//     "criteria": { "D1.1": 1.0, "D1.2": 0.85, ... },
//     "unverified": ["D1.8"],
//     "defects": [{ "defect_key": "...", "severity": "blocker" }]
//   }
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const SCALE = [1, 0.85, 0.6, 0.3, 0];
const QUALITY_WEIGHTS = { D2: 0.20, D3: 0.15, D4: 0.18, D5: 0.12, D6: 0.20, D8: 0.15 };
const SEVERITY = { blocker: 0.5, major: 0.8, minor: 0.95 };
const MINOR_FLOOR = 0.8;
const MULTIPLE_BLOCKER_THRESHOLD = 2;
const ROUNDING = 3;

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

function round(value, digits = ROUNDING) {
  // 不用 toFixed 再 parseFloat：那条路在 0.5 边界上跟着二进制浮点走，而这里
  // 需要的是「报告里印出来的那个数」。Number(x.toFixed(n)) 是历史报告实际用的形状。
  return Number(Number(value).toFixed(digits));
}

/**
 * 从冻结 Rubric 读出逐 criterion 权重。
 *
 * **不做归一化。** 权重和不等于 1 是 Rubric 自己的事实（余数吸收在最后一条上），
 * 把它们归一化会让每一条都动一点点，然后所有历史分都复现不出来。
 */
export function weightsFromRubric(rubric) {
  const weights = {};
  const dimensionWeight = {};
  for (const dimension of rubric?.dimensions ?? []) {
    const criteria = Array.isArray(dimension?.criteria) ? dimension.criteria : [];
    const first = criteria[0]?.id ?? criteria[0]?.criterion_id ?? '';
    const dimensionId = String(first).split('.')[0];
    if (dimensionId) dimensionWeight[dimensionId] = dimension.weight ?? null;
    for (const criterion of criteria) {
      const id = criterion?.id ?? criterion?.criterion_id;
      if (id) weights[id] = criterion.weight;
    }
  }
  return { weights, dimensionWeight };
}

/**
 * D0：先按 defect_key 去重，再连乘。
 *
 * `minor_penalty_floor` 施加在 **minor 的合并乘子**上，不是施加在最终乘子上 ——
 * 「全部 minor 合并后最低 0.8」这句话里的「全部 minor」就是这个意思。一个 major
 * 加四个 minor 应该是 0.8 × 0.815… → 但 minor 那半截先托到 0.8，得 0.8 × 0.8。
 * 若把 floor 加在最终乘子上，一个 blocker（0.5）会被托回 0.8，那就把最重的缺陷
 * 变成最轻的。
 */
export function bugPenalty(defects) {
  const unique = new Map();
  for (const defect of defects ?? []) {
    const key = defect?.defect_key ?? defect?.key ?? JSON.stringify(defect);
    if (!unique.has(key)) unique.set(key, defect);
  }
  const list = [...unique.values()];
  const counts = { blocker: 0, major: 0, minor: 0 };
  let blockerMajor = 1;
  let minorProduct = 1;
  for (const defect of list) {
    const severity = String(defect?.severity ?? '').toLowerCase();
    if (!(severity in SEVERITY)) continue;
    counts[severity] += 1;
    if (severity === 'minor') minorProduct *= SEVERITY.minor;
    else blockerMajor *= SEVERITY[severity];
  }
  const minorMultiplier = counts.minor > 0 ? Math.max(minorProduct, MINOR_FLOOR) : 1;
  return {
    bug_penalty: blockerMajor * minorMultiplier,
    deduped: list.length,
    counts,
    minorMultiplier,
    blockerMajorMultiplier: blockerMajor,
  };
}

/**
 * 一次完整计算。
 *
 * `roundingMode`:
 *   'staged' — dimension 层取 3 位，quality 用取整后的 dimension 再算，final 再取 3 位。
 *              **这是历史报告的写法**，复现历史分用这个。
 *   'exact'  — 全程不取整，只在最后取 3 位。
 * 两个都返回，因为它们的差就是取整策略的全部影响。
 */
export function scoreTotal({ criteria, weights, defects = [], unverified = [] }) {
  const offScale = Object.entries(criteria)
    .filter(([, score]) => !SCALE.includes(Number(score)))
    .map(([id, score]) => `${id}=${score}`);
  const missingWeight = Object.keys(criteria).filter(id => weights[id] == null);

  const dimensions = {};
  for (const [id, score] of Object.entries(criteria)) {
    const dimensionId = id.split('.')[0];
    const weight = weights[id];
    if (weight == null) continue;
    const bucket = (dimensions[dimensionId] ??= { raw: 0, criteria: 0, weightSum: 0 });
    bucket.raw += weight * Number(score);
    bucket.criteria += 1;
    bucket.weightSum += weight;
  }

  const exactDim = {};
  const stagedDim = {};
  for (const [id, bucket] of Object.entries(dimensions)) {
    exactDim[id] = bucket.raw;
    stagedDim[id] = round(bucket.raw);
  }

  const qualityFrom = source => Object.entries(QUALITY_WEIGHTS)
    .reduce((sum, [id, weight]) => sum + weight * (source[id] ?? 0), 0);
  const qualityExact = qualityFrom(exactDim);
  const qualityStaged = qualityFrom(stagedDim);

  const penalty = bugPenalty(defects);
  const d1Exact = exactDim.D1 ?? 0;
  const d1Staged = stagedDim.D1 ?? 0;

  // >=2 个 blocker 走特例。1 个 blocker **不走** —— 它走常规乘积乘 0.5。
  const multipleBlocker = penalty.counts.blocker >= MULTIPLE_BLOCKER_THRESHOLD;
  const finalExact = multipleBlocker
    ? d1Exact * 0.1
    : d1Exact * qualityExact * penalty.bug_penalty;
  const finalStaged = multipleBlocker
    ? d1Staged * 0.1
    : d1Staged * round(qualityStaged) * penalty.bug_penalty;

  // 两个口径差 0.001 时，这一题就落在取整边界上，**而历史报告在这个边界上不自洽**：
  // `internal-admin` 印的是 `0.894 × 0.836`（取整后相乘，得 0.747；全精度是 0.748），
  // `frappe-light-c-only-02` 印的是 `0.472223 * 0.632125`（全精度，得 0.299；
  // 取整后是 0.298）。同一批人、同一份 PROTOCOL、相隔一天，两道题用了相反的口径。
  //
  // 这不是谁算错了 —— `rounding: 3` 那一行**只规定了报几位，没规定在哪一层取整**。
  // 两道题的乘积恰好都落在 0.0005 之内（0.747576 与 0.298504），于是口径选择直接
  // 改变第三位。所以这里**不替历史选边**：两个都算、都报，并在落到边界上时点名。
  // 一个悄悄选一边的计算器会让另外那道题「重算不出来」，然后有人去改历史。
  const boundary = Math.abs(round(finalExact) - round(finalStaged)) >= 0.001;

  return {
    dimensions: Object.fromEntries(Object.entries(dimensions).map(([id, bucket]) => [id, {
      exact: bucket.raw,
      rounded: round(bucket.raw),
      criteria: bucket.criteria,
      weightSum: round(bucket.weightSum, 6),
    }])),
    quality_score: { exact: qualityExact, staged: round(qualityStaged) },
    d0: penalty,
    multiple_blocker_rule_applied: multipleBlocker,
    final_total: { exact: round(finalExact), staged: round(finalStaged) },
    // 不落在边界上时两者相同，这个字段就是那个唯一的数。落在边界上时它取 `staged`
    // （多数历史报告的写法），但 `rounding_boundary` 会同时为 true —— 报告必须
    // 把两个数都印出来，而不是假装只有一个。
    final_total_reported: round(finalStaged),
    rounding_boundary: boundary,
    rounding_note: boundary
      ? `这一题落在取整边界上：全精度 ${round(finalExact)} / 逐层取整 ${round(finalStaged)}。`
        + 'Rubric 的 `rounding: 3` 只规定报几位、未规定在哪一层取整，历史报告两种都用过。'
        + '报告必须同时印出两个数。'
      : null,
    warnings: [
      ...(offScale.length > 0
        ? [`off-scale scores (只能取 ${SCALE.join('/')}): ${offScale.join(', ')}`] : []),
      ...(missingWeight.length > 0
        ? [`no weight in rubric for: ${missingWeight.join(', ')}`] : []),
      // 缺证据不是缺陷：unverified 不得给 1.0（D1–D6）。这里只警告，不改分 ——
      // 改分是判断，而这个文件不做判断。
      ...unverified.filter(id => Number(criteria[id]) === 1 && /^D[1-6]\./u.test(id))
        .map(id => `${id} 标了 unverified 却给了 1.0，违反 unverified_rule`),
    ],
  };
}

// ---------------------------------------------------------------------------
// 历史复现
//
// 从 `reports/<id>/B.md` 与 `reports/<id>/R1[67].md` 把逐条分抽出来重算。
// **抽取器故意写得笨**：它只认表格行，认不出来的就报出来，绝不猜。一个会猜的
// 抽取器在复现不出来的时候会告诉你「历史错了」，而任务书写得很清楚 ——
// 复现不出来是处方错了。
// 分数单元格的五种历史写法，一个都不能少：
//   `| D1.1 | **1.0** | …`                 最常见
//   `| D1.1 首页费用 | **0** | …`            id 后跟中文标题（light-web / frappe-complex）
//   `| **D1.1** | **0.6** ⬆ | …`            id 与分数都加粗，分数后跟变动箭头（R16 Lane D）
//   `| D1.8 | unverified(0.6) | …`          frappe-complex-03
//   `| D1.8 | **0.3** **[unverified]** | …` complex-saas-01
//
// 分数之后到列尾之间允许任何东西（`⬆`、`**[unverified]**`、注脚），因为那些标记
// 是**给人看的**，历史上每一轮都换一种写法。少认一种的代价是实测过的：`⬆` 那一种
// 不认，`frappe-light-c-only-02` 的 D1.1 会读到 R13 的 0.0 而不是 R16 的 0.6，
// final 停在 0.233 —— 那正是这道题的 R13 基线，看起来像「R16 没有效果」。
const SCORE_CELL = '\\s*\\*{0,2}\\s*(?:unverified\\s*\\()?\\s*([0-9]+(?:\\.[0-9]+)?)'
  + '\\s*\\)?\\s*\\*{0,2}[^|]*\\|';
const ID_CELL = '^\\|\\s*\\*{0,2}`?(D\\d+\\.\\d+(?:\\.\\d+)?)`?\\*{0,2}[^|]*?\\|';

const CRITERION_ROW = new RegExp(ID_CELL + SCORE_CELL, 'u');

// `light-web-b-plus-c-03` 的 D8 表**多一列权重**：`| D8.1 … | 0.15 | **0.3** | …`。
// 不认这一种，权重就被当成分数读走 —— 实测 D8 读成 0.130 而历史是 0.540，final
// 差 0.006。**这不是历史错了，是抽取器少认一种表格形状。**
//
// 判别靠 scale 而不是靠列位：第二列若不在 `[1,0.85,0.6,0.3,0]` 里，它就不可能是
// 分数（scale 只有五个值），于是真分数在第三列。反过来用「数值像权重」当判据会在
// `0.3` 上撞车 —— 0.3 既是合法分数也是合法权重。
const CRITERION_ROW_WEIGHTED = new RegExp(
  `${ID_CELL}\\s*\\*{0,2}([0-9]+(?:\\.[0-9]+)?)\\*{0,2}\\s*\\|${SCORE_CELL}`, 'u',
);

export function criteriaFromMarkdown(text) {
  const criteria = {};
  const unverified = [];
  for (const line of text.split('\n')) {
    const plain = CRITERION_ROW.exec(line);
    if (!plain) continue;
    const id = plain[1];
    // 首次出现优先：同一 id 在后面的「说明表」里会再出现一次，那一行不是评分行。
    if (id in criteria) continue;
    let score = Number(plain[2]);
    if (!SCALE.includes(score)) {
      const weighted = CRITERION_ROW_WEIGHTED.exec(line);
      if (weighted) score = Number(weighted[3]);
    }
    criteria[id] = score;
    if (/unverified/iu.test(line)) unverified.push(id);
  }
  return { criteria, unverified };
}

// 每道题的历史结论，连同它的**来源文件**。分数不是抄在这里的常量，是从这些
// 文件里抽出来的；写在这里的只有「该抽哪个文件」和「该得什么」。
const HISTORY = [
  {
    instance: 'internal-admin-system-base',
    round: 'R16',
    // R16 只动了 6 条，其余沿用 B.md —— 所以基线读 B.md，再用 R16 的改动覆盖。
    baseline: 'B.md',
    overrides: { 'D8.4.3': 1.0, 'D2.3': 0.6, 'D4.3': 0.85, 'D1.2': 0.85, 'D1.16': 1.0, 'D7.1': 0.85 },
    expect: { D1: 0.894, D2: 0.792, D3: 0.800, D4: 0.950, D5: 0.860, D6: 0.863, D8: 0.740, quality: 0.836, final: 0.747 },
    defects: [],
  },
  {
    instance: 'frappe-light-c-only-02',
    round: 'R16',
    baseline: 'B.md',
    // R16 报告的六维：D2 0.575 / D3 0.825 / D4 0.675 / D5 0.950 / D6 0.300 / D8 0.6525
    overrides: null,   // 从 R16.md 直接抽（它重列了全部 39 条）
    from: 'R16.md',
    expect: { quality: 0.632, final: 0.299 },
    defects: [],
  },
  {
    instance: 'complex-saas-01',
    round: 'R17',
    baseline: 'B.md',
    overrides: { 'D8.6': 0.85 },
    expect: { D1: 0.347, D2: 0.850, D3: 0.725, D4: 0.650, D5: 0.641, D6: 0.146, D8: 0.762, quality: 0.616, final: 0.214 },
    defects: [],
  },
  {
    instance: 'light-web-b-plus-c-03',
    round: 'R17',
    baseline: 'B.md',
    overrides: {},
    expect: { D1: 0.092, D2: 0.800, D3: 0.600, D4: 0.438, D5: 0.650, D6: 0.500, D8: 0.540, quality: 0.588, final: 0.054 },
    defects: [],
  },
  {
    instance: 'frappe-complex-03',
    round: 'R17',
    baseline: 'B.md',
    overrides: { 'D1.2': 0.6 },
    expect: { D1: 0.205, D2: 0.583, D3: 0.725, D4: 0.542, D5: 0.350, D6: 0.150, D8: 0.535, quality: 0.475, final: 0.049 },
    // 1 个 blocker（9 个实体只有 10 个字段 / 7 个实体各 1 个字段）→ 乘子 0.5，
    // **不**走 `>=2` 特例。
    defects: [{ defect_key: 'entities-declared-with-one-field', severity: 'blocker' }],
  },
];

async function replayHistory(reportsDir, casesDir) {
  const rows = [];
  for (const entry of HISTORY) {
    const rubric = JSON.parse(await readFile(path.join(casesDir, entry.instance, 'rubrics.json'), 'utf8'));
    const { weights } = weightsFromRubric(rubric);
    const source = path.join(reportsDir, entry.instance, entry.from ?? entry.baseline);
    const extracted = criteriaFromMarkdown(await readFile(source, 'utf8'));
    const criteria = { ...extracted.criteria, ...(entry.overrides ?? {}) };
    const result = scoreTotal({
      criteria, weights, defects: entry.defects, unverified: extracted.unverified,
    });
    const deltas = {};
    for (const [key, want] of Object.entries(entry.expect)) {
      // `final` 在取整边界上有两个合法答案（见 `rounding_boundary`），所以这里比的是
      // 「历史那个数是否落在两个口径之一上」，并记下它用的是哪一个。**这不是放宽**：
      // 两个口径都是从同一份 criterion 表算出来的，差别只在 `rounding: 3` 没规定的
      // 那一层。放宽会是「差 0.001 就算对」，而这里差 0.001 必须由 `rounding_boundary`
      // 解释得通，否则仍然算复现失败。
      if (key === 'final') {
        const modes = { exact: result.final_total.exact, staged: result.final_total.staged };
        const matched = Object.entries(modes).find(([, value]) => value === want)?.[0] ?? null;
        deltas[key] = {
          expected: want,
          got: result.final_total_reported,
          both: modes,
          matchedMode: matched,
          delta: matched ? 0 : round(result.final_total_reported - want, 4),
        };
        continue;
      }
      const got = key === 'quality' ? result.quality_score.staged
        : result.dimensions[key]?.rounded ?? null;
      deltas[key] = { expected: want, got, delta: got == null ? null : round(got - want, 4) };
    }
    rows.push({
      instance: entry.instance,
      round: entry.round,
      source,
      criteriaExtracted: Object.keys(extracted.criteria).length,
      criteriaScored: Object.keys(criteria).length,
      overrides: Object.keys(entry.overrides ?? {}),
      unverified: extracted.unverified,
      result,
      check: deltas,
      reproduced: Object.values(deltas).every(row => row.delta === 0),
    });
  }
  return rows;
}

async function main() {
  const replay = arg('--replay-history', null);
  if (replay) {
    const casesDir = arg('--cases', path.join(replay, '..', 'cases'));
    const rows = await replayHistory(replay, casesDir);
    process.stdout.write(`${JSON.stringify({
      reproduced: rows.every(row => row.reproduced),
      rows,
    }, null, 2)}\n`);
    process.exit(rows.every(row => row.reproduced) ? 0 : 1);
  }
  const scoresFile = arg('--scores');
  if (!scoresFile) {
    process.stderr.write('usage: node bench/score-total.mjs --scores <scores.json> [--rubric <rubrics.json>]\n'
      + '       node bench/score-total.mjs --replay-history <reports-dir> [--cases <cases-dir>]\n');
    process.exit(2);
  }
  const scores = JSON.parse(await readFile(scoresFile, 'utf8'));
  let weights = scores.weights ?? null;
  const rubricFile = arg('--rubric', null);
  if (!weights && rubricFile) {
    weights = weightsFromRubric(JSON.parse(await readFile(rubricFile, 'utf8'))).weights;
  }
  if (!weights) {
    process.stderr.write('no weights: give `weights` in the scores file or `--rubric <rubrics.json>`\n');
    process.exit(2);
  }
  const result = scoreTotal({
    criteria: scores.criteria ?? {},
    weights,
    defects: scores.defects ?? [],
    unverified: scores.unverified ?? [],
  });
  process.stdout.write(`${JSON.stringify({ instance: scores.instance ?? null, ...result }, null, 2)}\n`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    process.stderr.write(`score-total failed: ${error?.stack ?? error}\n`);
    process.exit(1);
  });
}
