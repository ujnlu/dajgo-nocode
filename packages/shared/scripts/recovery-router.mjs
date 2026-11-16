// Central recovery routing (SOURCES.md): every failure envelope passes
// through one pure policy with stable channels instead of per-failure
// handlers. Unknown diagnostic categories use the bounded verify route and
// can never create `check <unknown>`; browser findings return to
// complete-release; a repeated unchanged failure fingerprint switches
// strategy instead of retrying. Divergence from the reviewed archive: this
// repo keeps its execution-profile budgets as hard ceilings — budget
// exhaustion routes to aggregate delivery, it never renews repair quota.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHANNEL_PRIORITY = ['source', 'runtime', 'business', 'planning', 'product', 'release'];

// Commands serialize the exact Node executable and the absolute sibling
// workflow script: "$SKILL_ROOT" only exists inside the bootstrap shell
// block (SOURCES.md: absolute command handoff).
const WORKFLOW_SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'manus-app-workflow.mjs',
);

const CATEGORY_CHANNEL = new Map([
  ['source', 'source'],
  ['input', 'source'],
  ['bootstrap', 'source'],
  ['tabular-data', 'source'],
  ['planning', 'planning'],
  ['governance', 'planning'],
  ['contract', 'planning'],
  ['requirements', 'planning'],
  ['explicit-requirement', 'product'],
  ['implementation', 'product'],
  ['component-integration', 'product'],
  ['component-assets', 'product'],
  ['visual', 'product'],
  ['ui', 'product'],
  ['test', 'runtime'],
  ['typecheck', 'runtime'],
  ['build', 'runtime'],
  ['runtime', 'runtime'],
  ['install', 'runtime'],
  ['verify', 'business'],
  ['interaction', 'business'],
  ['pre-browser-interaction', 'business'],
  ['permission', 'business'],
  ['security', 'business'],
  ['authority', 'business'],
  ['action', 'business'],
  ['persistence', 'business'],
  ['state', 'business'],
  ['browser-qa', 'release'],
  ['release', 'release'],
  ['delivery', 'release'],
]);

// Only concrete external or safety boundaries terminate without a command;
// internal counters, validator failures, and attachment defects stay
// repair, quarantine, or delivery conditions.
const TERMINAL_CODES = new Set([
  'TASK_PROMPT_UNAVAILABLE',
  'EXTERNAL_EXECUTION_CAPACITY_UNAVAILABLE',
  'EXTERNAL_AUTHORITY_REQUIRED',
  'DATABASE_CAPABILITY_REQUIRED',
  'UNSAFE_CONTINUATION',
  'DATA_LOSS_RISK',
]);

export const CHECKABLE_CATEGORIES = new Set([
  'planning', 'implementation', 'component-integration', 'visual', 'verify', 'test', 'build',
]);

function normalizeDiagnostic(item) {
  return {
    code: String(item?.code ?? 'UNKNOWN').slice(0, 80),
    category: String(item?.category ?? 'verify').slice(0, 80),
    message: String(item?.message ?? '').slice(0, 240),
  };
}

export function uniqueRecoveryDiagnostics(diagnostics = []) {
  const seen = new Set();
  const result = [];
  for (const item of diagnostics) {
    const normalized = normalizeDiagnostic(item);
    const key = JSON.stringify([normalized.code, normalized.category, normalized.message]);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
    if (result.length >= 8) break;
  }
  return result;
}

function channelForDiagnostic(diagnostic) {
  if (diagnostic.code === 'TABULAR_IMPORT_RECEIPT_INVALID') return 'planning';
  return CATEGORY_CHANNEL.get(diagnostic.category) ?? 'business';
}

function selectedChannel(diagnostics) {
  const present = new Set(diagnostics.map(channelForDiagnostic));
  return CHANNEL_PRIORITY.find(channel => present.has(channel)) ?? 'business';
}

function terminalBoundary(diagnostics) {
  const boundary = diagnostics.find(item => TERMINAL_CODES.has(item.code));
  return boundary ? `${boundary.code}: ${boundary.message}` : null;
}

function checkCategory(channel, diagnostics) {
  if (channel === 'planning') return 'planning';
  if (channel === 'product') {
    if (diagnostics.some(item => item.category === 'visual')) return 'visual';
    if (diagnostics.some(item => item.category === 'component-integration')) {
      return 'component-integration';
    }
    return 'implementation';
  }
  if (channel === 'runtime') {
    if (diagnostics.some(item => item.category === 'build')) return 'build';
    if (diagnostics.some(item => item.category === 'test')) return 'test';
    return 'build';
  }
  return 'verify';
}

function defaultCommandContext(appRoot) {
  const cli = `${JSON.stringify(process.execPath)} ${JSON.stringify(WORKFLOW_SCRIPT)}`;
  const quoted = JSON.stringify(appRoot ?? './generated-app');
  return {
    check: category => `${cli} check ${category} ${quoted}`,
    completeRelease: () => `${cli} complete-release ${quoted}`,
  };
}

export function routeRecovery({
  diagnostics = [],
  repeatedFingerprintCount = 0,
  appRoot,
  commandContext,
} = {}) {
  const commands = commandContext ?? defaultCommandContext(appRoot);
  const normalized = uniqueRecoveryDiagnostics(diagnostics);

  const boundary = terminalBoundary(normalized);
  if (boundary) {
    return {
      mode: 'terminal',
      channel: normalized.length > 0 ? selectedChannel(normalized) : 'business',
      diagnostics: normalized,
      nextAction: 'report-terminal-boundary',
      nextCommand: null,
      instruction: `Stop this recovery loop: ${boundary}. Preserve the aggregated diagnostics and name the concrete missing source, external authority/capacity, safety boundary, or unchanged root cause plus the single action that can restore progress. Never report a generic internal budget ceiling.`,
    };
  }

  // A run that will not converge is told so and asked to change what it is doing --
  // never that it is out of turns. `EXECUTION_BUDGET_EXCEEDED` now reaches here from one
  // place only: a stage that already *passed* on this exact app state, where rerunning
  // it can only re-report cached evidence. `REPAIR_NOT_CONVERGING` is the other half,
  // and it is a measurement of the last few rounds rather than a count of them.
  const spentDiagnostics = normalized.filter(item => item.code === 'EXECUTION_BUDGET_EXCEEDED');
  const nonBudgetDiagnostics = normalized.filter(item => item.code !== 'EXECUTION_BUDGET_EXCEEDED');
  if (spentDiagnostics.length > 0 && nonBudgetDiagnostics.length === 0) {
    return {
      mode: 'deliver',
      channel: 'release',
      diagnostics: spentDiagnostics,
      nextAction: 'enter-delivery-mode',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'This stage already passed on this exact app state, so replaying it can only re-report the evidence already recorded for it. Do not replay the category. Preserve the implemented product and resume complete-release exactly once so remaining failures are reported honestly in the aggregate release result.',
    };
  }

  const nonConverging = normalized.filter(item => item.code === 'REPAIR_NOT_CONVERGING');
  if (nonConverging.length > 0) {
    return {
      mode: 'strategy-switch',
      channel: selectedChannel(normalized),
      diagnostics: normalized,
      nextAction: 'switch-recovery-strategy',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'The failures are not getting smaller: the same fingerprint, or a category that has not shrunk across the whole no-progress window. Nothing here limits how many repairs a run may make -- what has run out is evidence that this one is working. Regroup on a root cause that explains every wording of the reported category and fix that, or, if no such cause can be named, resume the aggregate delivery lifecycle exactly once and report the residue honestly. A round that closes anything clears this verdict.',
    };
  }

  if (repeatedFingerprintCount >= 2) {
    return {
      mode: 'strategy-switch',
      channel: normalized.length > 0 ? selectedChannel(normalized) : 'release',
      diagnostics: normalized,
      nextAction: 'switch-recovery-strategy',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'The unchanged failure fingerprint has repeated. Stop repeating the same check and edits: regroup the root cause across every diagnostic sharing this fingerprint, choose a different repair strategy for the shared source of the defect, then resume the aggregate delivery lifecycle exactly once. Do not rerun the identical check between edits.',
    };
  }

  const routed = nonBudgetDiagnostics.length > 0 ? nonBudgetDiagnostics : normalized;
  if (routed.length === 0) {
    return {
      mode: 'resume',
      channel: 'release',
      diagnostics: routed,
      nextAction: 'complete-release',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'No repair diagnostics remain. Resume the cached release lifecycle exactly once.',
    };
  }

  const channel = selectedChannel(routed);
  if (channel === 'source') {
    return {
      mode: 'repair',
      channel,
      category: 'verify',
      diagnostics: routed,
      nextAction: 'quarantine-source-defect-and-continue',
      nextCommand: commands.check?.('verify') ?? null,
      instruction: 'Quarantine only the unreadable or invalid attachment slice, preserve the original upload and every readable record, normalize deterministic defects, and continue all unaffected requirements. Do not ask the user to rewrite source data or stop the whole task.',
    };
  }
  if (channel === 'release') {
    return {
      mode: 'repair',
      channel,
      diagnostics: routed,
      nextAction: 'repair-reported-slice-then-resume',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'Repair every diagnostic in one bounded product edit, then resume complete-release exactly once; do not create or invoke a browser-qa check category.',
    };
  }

  const category = checkCategory(channel, routed);
  return {
    mode: 'repair',
    channel,
    category,
    diagnostics: routed,
    nextAction: 'repair-reported-slice-then-check',
    nextCommand: commands.check?.(category) ?? null,
    instruction: 'Aggregate and repair every diagnostic in one bounded edit phase. Do not stop between repairable findings. Run only the routed check exactly once after the whole batch; do not add a new gate for an unknown error name.',
  };
}

export function routeCheckRequest({ requestedCategory, appRoot, commandContext } = {}) {
  const commands = commandContext ?? defaultCommandContext(appRoot);
  if (requestedCategory === 'browser-qa') {
    return {
      mode: 'redirect',
      channel: 'release',
      category: 'browser-qa',
      nextAction: 'resume-complete-release',
      nextCommand: commands.completeRelease?.() ?? null,
      instruction: 'Browser QA is owned by complete-release. Resume that lifecycle exactly once without a repair or a new check category.',
    };
  }
  return {
    mode: 'redirect',
    channel: 'business',
    category: 'verify',
    nextAction: 'run-routed-check',
    nextCommand: commands.check?.('verify') ?? null,
    instruction: 'This check name has no executable stage. Route it to the existing bounded verify channel exactly once; do not create a new gate or repair finding.',
  };
}

// Durable fingerprint memory for strategy switching, stored per app root by
// the caller as .manus/recovery-state.json. Pure state transition: the same
// fingerprint increments the streak, a new fingerprint resets it.
export function nextRecoveryState(previousState, fingerprint) {
  if (typeof fingerprint !== 'string' || fingerprint.length === 0) {
    return { fingerprint: null, count: 0 };
  }
  if (previousState?.fingerprint === fingerprint) {
    return { fingerprint, count: (Number(previousState.count) || 0) + 1 };
  }
  return { fingerprint, count: 1 };
}
