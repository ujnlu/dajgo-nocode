// The two-pipeline comparison.
//
// What it measures is every byte each pipeline *instructs the model to read* to get
// from a prompt to a scaffolded app ready for page authoring: the always-loaded
// Skill, plus each artifact the pipeline's own handoff names in `allowedReads` or
// tells the model to open.
//
// What it does not measure, and does not pretend to: what the model spends
// thinking. That number needs a real model run through both pipelines and gets
// recorded through `forge cost --input-tokens/--output-tokens`. Reporting a
// deterministic artifact count as if it were the whole bill is the mistake this
// file exists to avoid making.

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

async function tokensOf(target) {
  try {
    const info = await stat(target);
    if (!info.isFile()) return null;
    return { path: target, bytes: info.size, estimatedTokens: Math.ceil(info.size / 4) };
  } catch {
    return null;
  }
}

async function measure(label, entries) {
  const measured = (await Promise.all(entries.map(entry => tokensOf(entry.path))))
    .map((value, index) => (value ? { ...value, role: entries[index].role } : null))
    .filter(Boolean);
  return {
    pipeline: label,
    totalTokens: measured.reduce((sum, item) => sum + item.estimatedTokens, 0),
    artifacts: measured.map(item => ({
      role: item.role,
      file: path.basename(item.path),
      tokens: item.estimatedTokens,
    })),
  };
}

// The milestone is "ready to author the first page", not "scaffolded". Measured at
// "scaffolded" the compiler-led pipeline looks cheaper, because it defers almost
// everything to per-batch leases -- at that point it has handed over 8,513 tokens
// against forge's 10,425. The comparison only becomes meaningful one step later,
// where forge needs nothing further and a batch lease arrives with its four brief
// parts, the files it may write, and the source of every component it adopted.
//
// The asymmetry that matters is not in this number: forge's handoff covers every
// page of the product, and a batch lease covers one batch. The second batch pays
// again; forge does not.
export async function compareToAuthoring({ forgeRoot, mainRoot, forgeSkillRoot, mainSkillRoot, mainReads = [] }) {
  const forge = await measure('forge', [
    { role: 'always-loaded skill', path: path.join(forgeSkillRoot, 'SKILL.md') },
    { role: 'the one handoff (covers every page)', path: path.join(forgeRoot, 'forge/brief.md') },
  ]);
  const main = await measure('compiler-led', [
    { role: 'always-loaded skill', path: path.join(mainSkillRoot, 'SKILL.md') },
    { role: 'planning batch brief', path: path.join(mainRoot, '.manus/planning-batch-brief.json') },
    ...mainReads.map(file => ({
      role: 'first batch lease (this batch only)',
      path: path.join(mainRoot, 'generated-app', file),
    })),
  ]);

  // The cacheable share is the half of the comparison that only forge can claim,
  // because it is the only one whose largest block is byte-identical run to run.
  const invariant = await tokensOf(path.join(forgeSkillRoot, 'precomputed/component-menu.md'));
  return {
    schemaVersion: 1,
    milestone: 'prompt -> ready to author the first page',
    forge: {
      ...forge,
      cacheablePrefixTokens: invariant?.estimatedTokens ?? 0,
      firstRunTokens: forge.totalTokens,
      repeatRunTokens: forge.totalTokens - (invariant?.estimatedTokens ?? 0),
    },
    main,
    delta: {
      tokens: main.totalTokens - forge.totalTokens,
      ratio: forge.totalTokens > 0
        ? Number((main.totalTokens / forge.totalTokens).toFixed(2))
        : null,
    },
    notMeasured: [
      'Model reasoning tokens. Both pipelines need a real model run to fill that in; '
        + 'pass --input-tokens/--output-tokens to forge commands to record it.',
      'Batches after the first. The compiler-led pipeline pays a new lease per batch; '
        + "forge's handoff already covers every page, so its side of this number does "
        + 'not grow.',
    ],
  };
}
