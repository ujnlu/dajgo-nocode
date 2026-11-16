#!/usr/bin/env node
// 把 261 条 criterion 分成「机器能判」和「必须人看」两堆，并算出各自扛多少权重。
//
// 为什么这个数字重要：它是**每轮复评的人工下限**。现在的做法是一整条 lane 过 261 条，
// 而如果 86% 的权重能由 `bench/score-evidence.mjs` 的输出机械判定，那条 lane 的
// 时间应该花在剩下 14% 上，而不是均匀摊在 261 条上。R16 Lane E 的 4 条口径纠错
// **全部落在自动那一堆**（D1.2 源码 grep 判渲染、D1.16 探针写错、D4.3 工具假 blocker、
// D8.4.3 才是真效果）—— 也就是说人工在机器该管的地方犯错，而机器管不了的地方
// 反倒没人复核。这个脚本存在的目的就是把这条界线画出来。
//
// 判据**不是关键词计数**，第一版是，被自己的数字否掉了：按动词表分类有 78 条落进
// 「两边都不像」，而它们几乎全是「创建两条记录、刷新、逐字段核对」这种完全可自动的
// 交互序列 —— 动词表把「要动手」误读成「要人判断」。
//
// 真判据是**结论落在什么上**：
//
//   AUTO   —— 结论是一次数值比较。行数、字段数、404 标记、exit code、对比度比值、
//             哈希是否相同、越界行数。两个人独立量会得到同一个数，分歧只可能在阈值上，
//             而阈值写在 `bench/SCORING-RECIPE.md` 里，是可以争论并且一次争完的。
//   MANUAL —— 结论是一次审美或语言判断，**没有任何断言能表达它**。「信息层次是否
//             清晰」「文案是否地道」「配色是否克制」「是否有纪念产品的性格」。
//             换个人就换个答案，而这不是缺陷，是这类判断的性质。
//
// 三条硬性归入 MANUAL 的，理由各自独立：
//
//   1. **`D8.4.*` 四条设计子分**（Unity and Order / Pleasant Variety and Rhythm /
//      Color Composition / Craftsmanship and Distinctiveness）。名字本身就是审美范畴。
//      注意 `D8.4.3` 恰好是 R16 唯一那条真代码效果 —— 它能被**证伪**（声明 positive
//      渲染成粉红是客观错误），但不能被**证成**（三块看板颜色都对不等于配色好）。
//      可证伪不可证成的条目归 MANUAL，因为分档要的是后者。
//   2. **`D7` 全部**（自由评价，weight 0）。它本来就是自由评，且不进 final_total。
//   3. **`evidence_required` / `requirement` / `name` 里出现审美或语言词汇的**。
//      词表只用来**识别**，不用来打分 —— 它命中就归 MANUAL，命不中就看前两条。
//
// 权重口径两种，都报，因为它们回答不同的问题：
//   - `influence`：这条 criterion 对 `final_total` 的影响份额。D1 是乘数（份额 = 自身
//     权重），D2–D8 经 quality 进入（份额 = 自身权重 × 该维在 quality 里的权重）。
//   - `qualityShare`：只看 quality 那一半。D1 是独立乘数，把它和 quality 里的条目
//     加在一个分母上会把 D1 的 17 条稀释掉 —— 而 D1 恰好是压住四道题的那一维。
//
// 用法:
//   node bench/score-coverage.mjs --cases /tmp/nocode-eval-r13/cases [--json]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const QUALITY_WEIGHTS = { D2: 0.20, D3: 0.15, D4: 0.18, D5: 0.12, D6: 0.20, D8: 0.15 };

// 三条判据，按优先级从上往下试。**顺序有意义**：`D8.4.*` 的名字里带 `配色`，
// 而它归 MANUAL 的理由是「它是设计子分」，不是「它提到配色」—— 让身份判据先开火，
// 词表就不必背负解释责任。
//
// 词表本身收窄过一次，否掉第一版的是自己的数字：`录屏` 曾在表里，于是
// `internal-admin` 的 D8 十条全被判 MANUAL，包括 `D8.6 Content & Data Credibility`
// —— 而那一条的结论是「`acceptedRowCount = parsedRowCount − rejectedRowCount` 在
// 10/10 批次上都是 −90,909」，一个纯算术事实。**`录屏` 说的是证据取什么形式，
// 不是结论落在什么上。**
//
// 反向也错过一次：收窄之后 261 条只剩 43 条 MANUAL，而 `light-web-b-plus-c-03` 的
// `D2.3 庄重商业视觉`（「整体优雅、现代、直观、快速且视觉愉悦，同时保持纪念场景应有的
// 尊重与宁静」）差点落进 AUTO。没有任何断言能表达「宁静」。所以词表要覆盖**形容词性的
// 品质要求**，而不只是设计术语。
const SUBJECTIVE = new RegExp([
  // 设计与审美
  '观感', '美感', '审美', '配色', '色彩', '排版', '质感', '风格', '优雅', '愉悦',
  '宁静', '尊重', '庄重', '克制', '现代', '简洁', '辨识度', '性格', '叙事',
  // 语言品质
  '地道', '措辞', '语气', '文风',
  // product-ui-score 的英文小标题
  'Typography', 'Spacing and Containers', 'Craftsmanship', 'Distinctiveness',
  // 企业视觉语言这一类整体印象要求
  '视觉语言', '视觉系统', '视觉愉悦', '企业视觉',
].join('|'), 'u');

// 「层级」要看限定词：`信息层级`/`视觉层级`/`重点层级` 是视觉主次（MANUAL），而
// `数据层级`/`地区层级`/`上下级` 是结构关系（AUTO）。两类在这批 Rubric 里都出现过，
// 不区分就会把 `frappe-complex-03` 的地区上下级筛选判成审美题。
const VISUAL_HIERARCHY = /(信息|视觉|页面|重点|内容)层级|层级和信息分组|页面层级和|信息分组/u;

// 「可读 / 可辨认 / 不重叠 / 无遮挡」这一族是**混合**的：溢出与对比度可以量
// （`judge` 就在量），而「仍可辨认」在临界处要人看。归 MIXED —— 采集器给出客观那一半，
// 人只需要在采集器说「临界」时才介入。把它们算成 AUTO 会低估人工，算成 MANUAL 会
// 高估人工，两个方向都会让「每轮至少要花多少人工」这个数字失真。
const MIXED = /可读|可辨认|不重叠|遮挡|错位|裁切|溢出|可触达|完成度/u;

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

export function classify(criterion) {
  const id = String(criterion?.id ?? criterion?.criterion_id ?? '');
  const dimension = id.split('.')[0];
  const blob = [
    criterion?.evidence_required ?? '', criterion?.requirement ?? '', criterion?.name ?? '',
  ].join(' ');
  // 身份判据先开火，见词表上方那段注释。
  if (dimension === 'D7') return { bucket: 'manual', why: 'D7 自由评价，weight 0，本就是人的判断' };
  if (id.startsWith('D8.4')) {
    return { bucket: 'manual', why: `${id} 是 product-ui-score 的设计子分（统一/变化/配色/做工），审美范畴` };
  }
  if (dimension === 'D0') {
    return { bucket: 'manual', why: 'D0 是 severity 分级策略，blocker/major/minor 的定级是人的判断' };
  }
  const subjective = SUBJECTIVE.exec(blob) ?? VISUAL_HIERARCHY.exec(blob);
  if (subjective) {
    return { bucket: 'manual', why: `结论是审美或语言品质判断（命中「${subjective[0]}」），没有断言能表达它` };
  }
  const mixed = MIXED.exec(blob);
  if (mixed) {
    return {
      bucket: 'mixed',
      why: `客观那一半可量（命中「${mixed[0]}」：溢出/对比度/裁切由 judge 给数），`
        + '临界处仍要人看 —— 采集器说「临界」时人才介入',
    };
  }
  return { bucket: 'auto', why: '结论是一次数值比较，采集器可给出该数值' };
}

async function main() {
  const casesDir = arg('--cases', '/tmp/nocode-eval-r13/cases');
  const instances = (await readdir(casesDir, { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const rows = [];
  for (const instance of instances) {
    const rubric = JSON.parse(await readFile(path.join(casesDir, instance, 'rubrics.json'), 'utf8'));
    for (const dimension of rubric?.dimensions ?? []) {
      for (const criterion of dimension?.criteria ?? []) {
        const id = String(criterion?.id ?? criterion?.criterion_id ?? '');
        const dimensionId = id.split('.')[0];
        const weight = Number(criterion?.weight ?? 0);
        const verdict = classify(criterion);
        rows.push({
          instance, id, dimension: dimensionId, weight,
          // D1 是乘数：它的份额就是自身权重。D2–D8 经 quality：乘上该维在 quality 里的权重。
          influence: dimensionId === 'D1' ? weight : weight * (QUALITY_WEIGHTS[dimensionId] ?? 0),
          inQuality: dimensionId in QUALITY_WEIGHTS,
          ...verdict,
        });
      }
    }
  }

  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  const pick = (list, bucket) => list.filter(row => row.bucket === bucket);

  // 「至少要花多少人工」有一个下限和一个上限，两个都报：
  //   下限 = manual 独扛的权重（mixed 全部由采集器判掉）
  //   上限 = manual + mixed（mixed 全部要人看）
  // 真实成本落在两者之间，而它落在哪儿取决于产物有多少条踩在临界上 —— 那个数每轮不同，
  // 所以这里给区间而不给点估计。给点估计会让人以为它是个常数。
  const summarise = (list) => {
    const manual = pick(list, 'manual');
    const mixed = pick(list, 'mixed');
    const auto = pick(list, 'auto');
    const quality = list.filter(row => row.inQuality);
    const total = sum(list, 'influence');
    const qualityTotal = sum(quality, 'influence');
    const share = (subset, denominator) => (denominator > 0
      ? Number(((sum(subset, 'influence') / denominator) * 100).toFixed(1)) : 0);
    return {
      criteria: list.length,
      autoCount: auto.length,
      mixedCount: mixed.length,
      manualCount: manual.length,
      autoInfluence: Number(sum(auto, 'influence').toFixed(4)),
      mixedInfluence: Number(sum(mixed, 'influence').toFixed(4)),
      manualInfluence: Number(sum(manual, 'influence').toFixed(4)),
      humanFloorPct: share(manual, total),
      humanCeilingPct: share([...manual, ...mixed], total),
      humanFloorOfQualityPct: share(quality.filter(row => row.bucket === 'manual'), qualityTotal),
      humanCeilingOfQualityPct: share(
        quality.filter(row => row.bucket !== 'auto'), qualityTotal,
      ),
    };
  };

  const perInstance = instances.map(instance => ({
    instance, ...summarise(rows.filter(row => row.instance === instance)),
  }));
  const totals = summarise(rows);

  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify({ totals, perInstance, rows }, null, 2)}\n`);
    process.exit(0);
  }

  const pad = (value, width) => String(value).padStart(width);
  const line = (label, row) => process.stdout.write(
    `${label.padEnd(30)}${pad(row.criteria, 5)}${pad(row.autoCount, 6)}${pad(row.mixedCount, 6)}`
    + `${pad(row.manualCount, 6)}${pad(row.autoInfluence.toFixed(4), 11)}`
    + `${pad(row.manualInfluence.toFixed(4), 11)}`
    + `${pad(`${row.humanFloorPct}-${row.humanCeilingPct}%`, 13)}`
    + `${pad(`${row.humanFloorOfQualityPct}-${row.humanCeilingOfQualityPct}%`, 14)}\n`,
  );
  process.stdout.write('题目                            条数  自动  混合  人工   自动权重   人工权重     人工占比    占quality\n');
  for (const row of perInstance) line(row.instance, row);
  line('合计', totals);
  process.stdout.write('\n人工占比是区间：下限 = manual 独扛，上限 = manual + mixed 全部要人看。\n');

  process.stdout.write('\n人工那一堆按维度分布：\n');
  const byDimension = {};
  for (const row of rows.filter(entry => entry.bucket === 'manual')) {
    (byDimension[row.dimension] ??= []).push(row.id);
  }
  for (const [dimension, ids] of Object.entries(byDimension).sort()) {
    process.stdout.write(`  ${dimension}: ${ids.length} 条\n`);
  }
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    process.stderr.write(`score-coverage failed: ${error?.stack ?? error}\n`);
    process.exit(1);
  });
}
