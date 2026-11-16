// Which of the 230 business components carry structure a primitive does not.
//
// Measured, not assumed. The declared capability vocabulary cannot answer this: 230
// components carry 504 distinct capabilities, 1.2 each, written one-per-component,
// so no two overlap and nothing looks redundant. The source says otherwise.
//
//   23 primitives across all 230; 68% use one of four combinations
//   389 pairs are >=75% identical once names and strings are normalised
//   FunnelView and GanttView are 97.3% identical and differ in three places:
//     data-content="funnel-stage" vs "gantt-bar", <output> vs <time>,
//     h-3 bg-primary vs h-2 rounded bg-primary
//   Neither renders a funnel or a Gantt chart. Both render a shared frame with one
//   card per record and a coloured div.
//   80% are thin wrappers over BusinessSurface or BatchBCard
//   Median unique native markup outside the frame: 3 tags. 43 contribute none.
//
// So the question a component has to answer is: what does an author get from you
// that `@/components/ui` plus JSX does not already give? Two things count. Own
// markup -- enough of it to be a structure rather than a label swap. And reach for a
// primitive that is rare across the set, because that is a surface someone had to
// solve (a table, a chart, a command palette) rather than a card with a badge.

import { readFile } from 'node:fs/promises';
import path from 'node:path';

const NATIVE = /<(?:div|span|p|ul|ol|li|table|thead|tbody|tr|td|th|form|input|label|select|option|button|h[1-6]|section|article|nav|time|output|img|a|dl|dt|dd|pre|code)\b/gu;
const FRAME = /<([A-Z][A-Za-z0-9]*(?:Frame|Surface|Shell|Card))\b/gu;

// A primitive used by a handful of components is a solved surface; one used by 220
// is punctuation.
const RARE_PRIMITIVE_CEILING = 40;

function normalize(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/gu, 'S')
    .replace(/\b[A-Z][A-Za-z0-9]*(?:View|Props)\b/gu, 'C')
    .replace(/\s+/gu, ' ')
    .trim();
}

function similarity(left, right) {
  // Character-bigram cosine: close enough to the sequence ratio that produced the
  // 389 pairs, and fast enough to run over every pair without a five-minute wait.
  const grams = text => {
    const counts = new Map();
    for (let index = 0; index < text.length - 1; index += 1) {
      const gram = text.slice(index, index + 2);
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
    }
    return counts;
  };
  const a = grams(left);
  const b = grams(right);
  let dot = 0;
  for (const [gram, count] of a) dot += count * (b.get(gram) ?? 0);
  const mag = map => Math.sqrt([...map.values()].reduce((sum, value) => sum + value * value, 0));
  const denominator = mag(a) * mag(b);
  return denominator === 0 ? 0 : dot / denominator;
}

export async function triage({ businessComponentsRoot, entries, threshold = 0.9 }) {
  const primitiveUse = new Map();
  for (const entry of entries) {
    for (const primitive of entry.baseComponents ?? []) {
      primitiveUse.set(primitive, (primitiveUse.get(primitive) ?? 0) + 1);
    }
  }

  const measured = [];
  for (const entry of entries) {
    const source = await readFile(
      path.join(businessComponentsRoot, entry.copyRoot, 'index.tsx'),
      'utf8',
    ).catch(() => null);
    if (source === null) continue;
    const stripped = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '');
    const body = stripped.includes('return (') ? stripped.slice(stripped.indexOf('return (')) : stripped;
    const own = (body.match(NATIVE) ?? []).length;
    const frames = [...stripped.matchAll(FRAME)].map(match => match[1]);
    const rare = (entry.baseComponents ?? [])
      .filter(primitive => (primitiveUse.get(primitive) ?? 0) <= RARE_PRIMITIVE_CEILING);
    measured.push({
      name: entry.name,
      category: entry.category,
      own,
      rare,
      frame: frames.length > 0 ? frames[0] : null,
      normalized: normalize(source),
      bytes: source.length,
    });
  }

  // A component earns its place by contributing markup or by reaching a rare
  // primitive. Everything else is a label on a shared frame.
  const structural = measured.filter(item => item.own >= 4);

  // The rare-primitive escape needs its own deduplication, or it lets in the exact
  // redundancy this triage is for: ten components -- AnomalyDetection, CampaignROI,
  // RiskRadar, SLAMonitor and the rest -- contribute no markup at all and pass
  // solely because they render a `Chart`. They are one component with ten names, and
  // `ChartView` is already it. So among the components that pass on a primitive
  // rather than on structure, one survives per primitive combination: the one that
  // does the most with it.
  const byPrimitiveSet = new Map();
  for (const item of measured) {
    if (item.own >= 4 || item.rare.length === 0) continue;
    // Keyed on the single rarest primitive, not the whole set. `Chart` and
    // `Chart+ScrollArea` are the same surface with one extra wrapper, and keying on
    // the set let ChartView and ResourceUtilizationView both through as if they were
    // different things.
    const key = [...item.rare].sort((left, right) =>
      (primitiveUse.get(left) ?? 0) - (primitiveUse.get(right) ?? 0))[0];
    const held = byPrimitiveSet.get(key);
    if (!held || item.own > held.own || (item.own === held.own && item.bytes > held.bytes)) {
      byPrimitiveSet.set(key, item);
    }
  }
  const primitiveOnly = [...byPrimitiveSet.values()];
  const candidates = [...structural, ...primitiveOnly];

  // Then deduplicate: within a cluster of near-identical sources, one survives and
  // the rest are variants of it. Largest own-markup wins, ties by size, so the
  // representative is the most complete member rather than the first alphabetically.
  const ranked = [...candidates].sort((left, right) => right.own - left.own || right.bytes - left.bytes);
  const kept = [];
  const folded = new Map();
  const rareKey = item => [...item.rare].sort().join('+');
  for (const item of ranked) {
    // Similar source is not the same component when they render through different
    // primitives. `EntityList` and `Timeline` are both thin `BusinessSurface`
    // wrappers and read 88% alike, but one draws a `Table` and the other does not --
    // folding the table away because the timeline had more markup lost the single
    // most-used surface in the set.
    const into = kept.find(candidate => rareKey(candidate) === rareKey(item)
      && similarity(candidate.normalized, item.normalized) >= threshold);
    if (into) {
      folded.set(into.name, [...(folded.get(into.name) ?? []), item.name]);
      continue;
    }
    kept.push(item);
  }

  return {
    total: measured.length,
    droppedAsLabelOnly: measured.length - candidates.length,
    candidates: candidates.length,
    kept: kept
      .map(item => ({
        name: item.name,
        category: item.category,
        ownMarkup: item.own,
        rarePrimitives: item.rare,
        foldedIn: (folded.get(item.name) ?? []).sort(),
      }))
      .sort((left, right) => right.ownMarkup - left.ownMarkup || left.name.localeCompare(right.name)),
  };
}
