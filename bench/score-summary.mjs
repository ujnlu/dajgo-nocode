#!/usr/bin/env node
// 评分结果的确定性汇总。ALL-101-SCORES.md 曾是手工抄的：2026-09-07 一次更正就发现 21 题把 D1
// 抄成了 Final、10 题引了旧轮。这里从 results/*.json 直接算，不经手抄。
//
//   node bench/score-summary.mjs [dir ...]        默认 temp/justice-run/results
//   node bench/score-summary.mjs --json           机器可读
//
// 每题只取最新一次（同 case 多份按 round 再按 date 取最大）。`final10` 与 D0×D1×Quality 对不上
// 的题单独列出来 —— 那正是抄错的形状。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const dirs = args.filter(arg => !arg.startsWith('--'));
if (dirs.length === 0) dirs.push(resolve('temp/justice-run/results'));

const THEMES = [
  ['自动触发/公式', /定时|每日|每月|每周|自动触发|自动更新|自动生成|到期自动|公式|计算|formula|rollup|合计|auto/iu],
  ['外部 API/接口', /REST|OpenAPI|swagger|webhook|接口|endpoint|API\b/iu],
  ['文件/图片', /文件|file|附件|upload|上传|图片|image|照片|photo|预览|preview|下载|download/iu],
  ['导出/打印', /导出|export|CSV|XLSX|Excel|打印|print/iu],
  ['通知/提醒', /推送|push|通知|notif|提醒|reminder|收件箱|inbox/iu],
  ['审批', /审批|approval|审核|aprova|onay/iu],
  ['语言切换', /语言|language|i18n|idioma|Sprache|언어|bilingual|翻译|多语/iu],
  ['角色/权限', /角色|role|权限|permission|越权|scope|租户|tenant|403/iu],
  ['支付', /支付|payment|Stripe|PIX|pagamento|checkout|网关/iu],
  ['视觉手艺', /自定义|定制|手艺|Handschrift|品牌|brand|视觉|design|风格|节奏|rhythm/iu],
  ['留白/密度', /留白|空白|whitespace|Weissraum|视口|viewport|密度|density|fill/iu],
  ['种子真实性', /占位|placeholder|待补充|initial-|id 串|显示 id|种子|seed|fixture/iu],
];

const latest = new Map();
for (const dir of dirs) {
  let names;
  try { names = readdirSync(dir).filter(name => name.endsWith('.json')); } catch { continue; }
  for (const name of names) {
    const path = join(dir, name);
    if (!statSync(path).isFile()) continue;
    let row;
    try { row = JSON.parse(readFileSync(path, 'utf8')); } catch { continue; }
    const score = Number(row.final10 ?? row.score ?? row.final);
    if (!Number.isFinite(score) || typeof row.case !== 'string') continue;
    const key = row.case;
    const prior = latest.get(key);
    const rank = [Number(row.round ?? 0), String(row.date ?? '')];
    if (!prior || rank[0] > prior.rank[0] || (rank[0] === prior.rank[0] && rank[1] > prior.rank[1])) {
      latest.set(key, { rank, path, row, score });
    }
  }
}

const rows = [...latest.values()].sort((a, b) => a.score - b.score);
const scores = rows.map(r => r.score);
const q = p => scores.length ? scores[Math.min(scores.length - 1, Math.floor((scores.length - 1) * p))] : null;
const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
const bands = { '≥8': 0, '6–8': 0, '4–6': 0, '<4': 0 };
for (const s of scores) bands[s >= 8 ? '≥8' : s >= 6 ? '6–8' : s >= 4 ? '4–6' : '<4'] += 1;

// 抄错的形状：final10 与 D0 × D1 × quality 对不上。
const mismatched = rows.filter(({ row, score }) => {
  const d = row.dimensions ?? {};
  const d0 = Number(d.D0), d1 = Number(d.D1), quality = Number(row.quality);
  if (![d0, d1, quality].every(Number.isFinite)) return false;
  return Math.abs(d0 * d1 * quality * 10 - score) > 0.15;
});

// 低分判据（≤0.6）的主题频次，按题数计，一题一主题最多记一次。
const themeCases = new Map(THEMES.map(([name]) => [name, new Set()]));
let lowCriteria = 0;
for (const { row } of rows) {
  for (const [id, criterion] of Object.entries(row.criteria ?? {})) {
    const s = Number(criterion?.score);
    if (!Number.isFinite(s) || s > 0.6) continue;
    lowCriteria += 1;
    const text = `${id} ${criterion?.why ?? ''}`;
    for (const [name, re] of THEMES) if (re.test(text)) themeCases.get(name).add(row.case);
  }
}
const themes = [...themeCases.entries()].map(([name, set]) => [name, set.size]).sort((a, b) => b[1] - a[1]);

const out = {
  dirs, cases: rows.length, mean: mean === null ? null : Number(mean.toFixed(2)),
  median: q(0.5), p25: q(0.25), p75: q(0.75), min: scores[0] ?? null, max: scores.at(-1) ?? null,
  bands, lowCriteria, themes,
  mismatched: mismatched.map(({ row, score }) => ({ case: row.case, final10: score, product: Number((row.dimensions.D0 * row.dimensions.D1 * row.quality * 10).toFixed(2)) })),
  lowest: rows.slice(0, 10).map(({ row, score }) => ({ case: row.case, final10: score, round: row.round })),
};

if (asJson) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
console.log(`# 评分汇总（${out.cases} 题，每题取最新一轮）\n`);
console.log(`来源：${dirs.join(', ')}\n`);
console.log(`| 指标 | 值 |\n|---|---|\n| 平均 | ${out.mean} |\n| 中位 | ${out.median} |\n| p25 / p75 | ${out.p25} / ${out.p75} |\n| 最低 / 最高 | ${out.min} / ${out.max} |\n`);
console.log(`| 区间 | 题数 |\n|---|---|\n${Object.entries(bands).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}\n`);
console.log(`## 低分判据（≤0.6，共 ${lowCriteria} 条）按主题计题数\n\n| 主题 | 题数 |\n|---|---|\n${themes.map(([n, c]) => `| ${n} | ${c} |`).join('\n')}\n`);
if (mismatched.length) {
  console.log(`## final10 与 D0×D1×Quality 对不上的题（抄错的形状）\n\n| 题 | final10 | 乘出来 |\n|---|---|---|\n${out.mismatched.map(m => `| ${m.case} | ${m.final10} | ${m.product} |`).join('\n')}\n`);
}
console.log(`## 最低 10 题\n\n| 分 | 题 | 轮 |\n|---|---|---|\n${out.lowest.map(l => `| ${l.final10} | ${l.case} | ${l.round ?? ''} |`).join('\n')}`);
