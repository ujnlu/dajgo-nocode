import { createHash } from 'node:crypto';
import { repairRoundVerdict } from './repair-rounds.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// "$SKILL_ROOT" only exists inside the bootstrap shell block; emitted
// commands serialize absolute paths (SOURCES.md: absolute command handoff).
const WORKFLOW_CLI = `${JSON.stringify(process.execPath)} ${JSON.stringify(
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'manus-app-workflow.mjs'),
)}`;

// `horizontalOverflow` is a plain boolean (`viewport.horizontalOverflow`, set from
// `document.documentElement.scrollWidth > clientWidth`), not an array of finding
// strings like its neighbours -- `concreteBrowserProblems`'s `value === true` branch
// exists for exactly this shape. Without it here, `viewportFailed` (browser-qa-collector.mjs)
// already fails a build on overflow alone, but this list -- the one `begin-repair`/
// `context-brief`'s iterative loop actually reads a diagnosis from -- had no entry for
// it, so `detailed` came back empty and every overflow-only round fell through to the
// generic `'automated browser QA found release blockers'` fallback with no mention of
// what actually broke. `manus-app-workflow.mjs`'s `browserQaProblems()` already named it
// correctly, but that function only runs at `finalizeManusApp()`, after the loop this
// list feeds has already spent its rounds guessing.
const BROWSER_FAILURE_CATEGORIES = [
  'consoleErrors', 'hiddenCriticalControls', 'duplicateSemanticSections', 'chartFailures',
  'controlLayoutFailures', 'inertActionFailures', 'searchBindingFailures',
  'disclosureFailures', 'formProjectionFailures', 'identityFailures', 'mapFailures',
  'pageHierarchyFailures', 'periodFailures', 'unnamedInteractiveControls',
  'undersizedTouchTargets', 'visibleInertControls', 'unverifiedBusinessActionLabels',
  'unverifiedBusinessActionTargets', 'routeStateFailures', 'horizontalOverflow',
];

function concreteBrowserProblems(observation) {
  const detailed = ['desktop', 'mobile'].flatMap(viewport =>
    BROWSER_FAILURE_CATEGORIES.flatMap(category => {
      const value = observation?.[viewport]?.[category];
      if (value === true) return [`${viewport}.${category}`];
      if (!Array.isArray(value)) return [];
      return value.map(problem => `${viewport}.${category}: ${String(problem).slice(0, 240)}`);
    }));
  if (detailed.length > 0) return detailed;
  return observation?.problems ?? observation?.failures ?? [];
}

function failureFingerprint(diagnostics, repairDigest) {
  const normalized = diagnostics.map(item => [item.code, item.category, item.message]);
  return createHash('sha256')
    .update(JSON.stringify({ diagnostics: normalized, repairDigest: repairDigest ?? null }))
    .digest('hex');
}

// A 320-character cap was harmless while each diagnostic named one defect. Now that
// the gates aggregate — one message listing every missing anchor or evidence trait —
// a blind slice cuts the last item mid-word ("...for navi") and the repair phase
// never learns what it was. Keep the budget, but spend it on whole items and say
// how many were dropped, so the reader knows the list continues.
export function boundedDiagnosticMessage(message, limit) {
  const text = String(message ?? '');
  const lines = text.split('\n');
  // A single-line diagnostic still gets the old tight budget. An aggregated list is
  // the payload the repair phase acts on -- truncating it to two of four items just
  // buys back the extra round the aggregation was meant to remove.
  const budget = limit ?? (lines.length > 1 ? 900 : 320);
  if (text.length <= budget) return text;
  if (lines.length === 1) return text.slice(0, budget);
  const kept = [];
  let used = 0;
  for (const line of lines) {
    const cost = used === 0 ? line.length : line.length + 1;
    if (used + cost > budget && kept.length > 0) break;
    kept.push(line);
    used += cost;
  }
  const dropped = lines.length - kept.length;
  if (dropped === 0) return kept.join('\n').slice(0, budget);
  const suffix = `\n(+${dropped} more of the same kind; run the category check to list them all)`;
  while (kept.length > 1 && kept.join('\n').length + suffix.length > budget) kept.pop();
  return `${kept.join('\n')}${suffix}`;
}

export function createContextBrief(report, activeRepair, browserObservation, repairRounds) {
  // The fingerprint below cannot end a loop whose diagnostics keep rewording; the round
  // ledger can, so its verdict outranks the ordinary repair instruction.
  const repairBudget = repairRoundVerdict(repairRounds);
  const browserQaErrors = browserObservation?.status === 'failed'
    ? concreteBrowserProblems(browserObservation).slice(0, 20).map(message => ({
        category: 'browser-qa',
        code: 'BROWSER_QA_FAILED',
        message,
      }))
    : [];
  const currentErrors = browserQaErrors.length > 0 ? browserQaErrors : (report?.errors ?? []);
  const budgetBlocker = currentErrors.find(error => error?.code === 'EXECUTION_BUDGET_EXCEEDED');
  const actionableErrors = budgetBlocker && (report?.rootCauseErrors?.length ?? 0) > 0
    ? report.rootCauseErrors
    : currentErrors;
  const firstFailure = actionableErrors[0];
  const browserQaRequired = report?.status === 'browser-qa-required' && !firstFailure;
  const category = firstFailure?.category ?? (browserQaRequired ? null : 'verify');
  const checkableCategories = new Set([
    'planning', 'implementation', 'component-integration', 'visual', 'verify', 'test', 'build',
  ]);
  const nextCommand = !browserQaRequired && checkableCategories.has(category)
    ? `${WORKFLOW_CLI} check ${category} ./generated-app`
    : null;
  const diagnostics = actionableErrors.slice(0, 20).map(error => ({
    code: String(error?.code ?? 'UNKNOWN').slice(0, 80),
    category: String(error?.category ?? category).slice(0, 80),
    message: boundedDiagnosticMessage(error?.message),
  }));
  return {
    schemaVersion: 1,
    status: report?.status ?? 'unknown',
    category,
    diagnostics,
    failureFingerprint: failureFingerprint(diagnostics, activeRepair?.sha256),
    repairInstruction: repairBudget
      ? repairBudget.instruction
      : 'Aggregate all diagnostics for this fingerprint before writing. Use one aggregated repair phase per affected file. Do not retry between edits. Run the retry only after the whole bounded batch is complete; if the same fingerprint remains, regroup the root cause before another edit.',
    ...(repairBudget ? { repairBudget } : {}),
    ...(budgetBlocker
      ? {
          budgetBlocker: {
            code: String(budgetBlocker.code).slice(0, 80),
            category: String(budgetBlocker.category ?? 'execution').slice(0, 80),
            message: boundedDiagnosticMessage(budgetBlocker.message),
          },
        }
      : {}),
    ...(activeRepair
      ? {
          repair: {
            digest: activeRepair.sha256,
            mode: activeRepair.mode,
            surfaces: activeRepair.affected?.surfaces ?? [],
            entities: activeRepair.affected?.entities ?? [],
            actions: activeRepair.affected?.actions ?? [],
            queries: activeRepair.affected?.queries ?? [],
            workflows: activeRepair.affected?.workflows ?? [],
            mustGates: activeRepair.gates?.must ?? [],
            conditionalGates: activeRepair.gates?.conditional ?? [],
            maxToolCalls: activeRepair.budgets?.maxToolCalls ?? null,
            editBatch: activeRepair.editBatch ?? null,
          },
        }
      : {}),
    ...(browserQaErrors.length > 0
      ? {
          allowedReads: [
            'industry/scope-index.json',
            '.manus/active-repair.json',
            '.manus/browser-observation.json',
          ],
        }
      : {}),
    nextAction: repairBudget
      ? 'stop-and-report-repair-residue'
      : browserQaRequired
        ? 'issue-browser-qa'
        : nextCommand
          ? 'repair-reported-slice-then-check'
          : 'repair-reported-slice-then-finalize',
    nextCommand: repairBudget ? null : nextCommand,
  };
}
