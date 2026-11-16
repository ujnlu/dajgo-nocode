// Token accounting, wired to the main skill's ledger.
//
// The design claims the handoff costs ~8.7k tokens instead of the 10.2M the raw
// corpus measures. A claim like that is worth nothing unmeasured, and it is only
// half the account anyway: what forge puts into context is deterministic and
// knowable here, while what the model spends thinking is not. So this records both
// halves separately and never guesses the half it cannot see.
//
// `projected` — bytes forge actually emitted into context, measured, per command.
// `platform`  — the model's own input/output tokens, only when the caller reports
//               them via --input-tokens / --output-tokens.
//
// Both land in the same `.manus/cost-report.json` the compiler-led pipeline uses,
// so a forge run and a main-skill run of the same prompt compare directly.

import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';

async function ledger() {
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'cost-audit.mjs'));
}

export function projectedTokens(text) {
  const bytes = typeof text === 'string' ? Buffer.byteLength(text) : Buffer.byteLength(JSON.stringify(text));
  return { bytes, estimatedTokens: Math.ceil(bytes / 4) };
}

// Recorded against the same stage names the main skill uses, so `byStage` lines up
// across the two pipelines instead of needing a translation table.
export async function record(appRoot, { stage, type = 'command', status = 'passed', projected, platform = {}, ...rest }) {
  const { recordCostEvent } = await ledger();
  return recordCostEvent(
    appRoot,
    {
      stage,
      type,
      status,
      pipeline: 'forge',
      ...(projected
        ? { projectedBytes: projected.bytes, projectedTokens: projected.estimatedTokens }
        : {}),
      ...rest,
    },
    platform,
  );
}

export async function report(appRoot) {
  const { readCostReport, compactCostSummary } = await ledger();
  const raw = await readCostReport(appRoot);
  const forgeEvents = raw.events.filter(event => event.pipeline === 'forge');
  const projectedByStage = {};
  for (const event of forgeEvents) {
    if (!Number.isFinite(event.projectedTokens)) continue;
    projectedByStage[event.stage] = (projectedByStage[event.stage] ?? 0) + event.projectedTokens;
  }
  const projectedTotal = Object.values(projectedByStage).reduce((sum, value) => sum + value, 0);
  return {
    schemaVersion: 1,
    // What forge put in front of the model. Deterministic, measured, complete.
    projected: {
      totalTokens: projectedTotal,
      byStage: projectedByStage,
      commands: forgeEvents.length,
    },
    // What the model spent. Zero unless the caller reported it -- stated rather
    // than inferred, because an unreported zero and a real zero look identical and
    // only one of them is a fact.
    platform: {
      ...compactCostSummary(raw),
      reported: raw.inputTokens > 0 || raw.outputTokens > 0,
      note: raw.inputTokens > 0 || raw.outputTokens > 0
        ? null
        : 'No model usage reported. Pass --input-tokens/--output-tokens on forge '
          + 'commands to make the second half of this account real.',
    },
    byStage: raw.byStage,
  };
}
