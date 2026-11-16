const LEVELS = new Set(['lite', 'standard', 'full']);

const EXPLICIT_LITE = /(?:\blite\b|轻量(?:模式|构建|审计)?|快速原型|最小可用(?:站点|应用)|只做核心流程)/iu;
const EXPLICIT_FULL = /(?:\bfull\b(?:\s+(?:audit|mode|review))?|全量(?:审计|模式|验收)|完整深度审计|最高强度审计)/iu;

const COMMON_STAGE_LIMITS = {
  discovery: 1,
  contract: 1,
  scaffold: 1,
  planning: 1,
  'tabular-data': 1,
  implementation: 1,
  'component-integration': 1,
  visual: 1,
  install: 1,
  test: 1,
  build: 1,
  verify: 1,
  'browser-qa': 1,
  release: 1,
};

// `repeatedToolCallsPerStage` used to live here, and it was the only budget in this file
// that could stop a run: one repair call per category on standard, refused on the second
// regardless of what the first one fixed. It is gone. What replaced it does not count
// calls at all -- an unchanged failure fingerprint (`UNCHANGED_CHECK_LIMIT` in the
// workflow) and a category that will not shrink (`repair-rounds.mjs`) are both readings
// of whether the run is converging, and a run that is converging is never stopped.
// Everything below is an observability target: recorded, reported, never a gate.
function budgets(overrides) {
  return {
    discoveryPasses: 1,
    fullVerificationRuns: 1,
    browserQaRuns: 1,
    repairFullPrdReads: 0,
    repairDatabaseMigrationBatches: 1,
    repairDatabaseInspectionPasses: 1,
    maxCommandRuns: 4,
    maxRepairCycles: 2,
    maxBrowserQaRuns: 1,
    maxExpensiveModelCalls: 0,
    stageInvocationLimits: COMMON_STAGE_LIMITS,
    ...overrides,
  };
}

const PROFILE_BUDGETS = {
  lite: budgets({
    maxToolCalls: 18,
    maxLocalRepairToolCalls: 8,
    maxInputTokens: 80_000,
    maxOutputTokens: 20_000,
    maxAuthoredFiles: 24,
    maxRepairAuthoredFiles: 8,
    maxCommandRuns: 3,
    maxRepairCycles: 1,
    expensiveModelUse: 'named-hard-repair-only',
  }),
  standard: budgets({
    maxToolCalls: 30,
    maxLocalRepairToolCalls: 12,
    maxInputTokens: 140_000,
    maxOutputTokens: 40_000,
    maxAuthoredFiles: 40,
    maxRepairAuthoredFiles: 12,
    expensiveModelUse: 'mechanically-justified-escalation-only',
  }),
  full: budgets({
    maxToolCalls: 60,
    maxLocalRepairToolCalls: 20,
    maxInputTokens: 280_000,
    maxOutputTokens: 80_000,
    maxAuthoredFiles: 100,
    maxRepairAuthoredFiles: 40,
    maxCommandRuns: 8,
    maxRepairCycles: 3,
    maxBrowserQaRuns: 2,
    maxExpensiveModelCalls: 1,
    stageInvocationLimits: Object.fromEntries(
      Object.entries(COMMON_STAGE_LIMITS).map(([stage, limit]) => [stage, stage === 'scaffold' ? 1 : limit + 1]),
    ),
    expensiveModelUse: 'architecture-or-named-hard-repair',
  }),
};

const CROSS_CUTTING_INVARIANTS = new Set([
  'authentication',
  'authorization',
  'persistence',
  'routing',
  'runtime',
  'shared-component',
  'state-machine',
]);

export function resolveRiskEscalation({ invariantBreaks = [], targetedFailures = 0 } = {}) {
  if (invariantBreaks.some(value => CROSS_CUTTING_INVARIANTS.has(value))) {
    return { level: 'full', reasonCode: 'cross-cutting-invariant' };
  }
  if (Number.isInteger(targetedFailures) && targetedFailures >= 2) {
    return { level: 'full', reasonCode: 'repeated-targeted-failure' };
  }
  return { level: 'standard', reasonCode: null };
}

export function resolveExecutionProfile({ requested, prompt } = {}) {
  const level = requested ?? 'standard';
  if (!LEVELS.has(level)) {
    throw new Error(`EXECUTION_PROFILE_INVALID: expected lite, standard, or full; received ${level}`);
  }
  if (level === 'lite' && !EXPLICIT_LITE.test(String(prompt ?? ''))) {
    throw new Error('EXECUTION_PROFILE_DOWNGRADE_BLOCKED: lite requires explicit user authorization in the original prompt.');
  }
  if (level === 'full' && !EXPLICIT_FULL.test(String(prompt ?? ''))) {
    throw new Error('EXECUTION_PROFILE_ESCALATION_BLOCKED: full requires explicit user authorization in the original prompt.');
  }
  return {
    schemaVersion: 2,
    level,
    source: requested ? 'selection' : 'default',
    qualityGates: 'unchanged',
    visualAuthority: 'model',
    budgets: PROFILE_BUDGETS[level],
  };
}

// Who decides how the product looks. `model` is the default: the generated app's
// appearance is the model's call, and the gates that dictated it -- theme tokens,
// required component adoption, the product-slice cap, the shell topology the pack
// declared -- stop blocking. What stays is the plumbing browser QA reads
// (data-view-id, data-view-target, data-role-*, one pathname per View), the user's
// own style directives from the prompt, and the objective quality floors that are
// defects in any design (unreadable type, overflow, unreachable navigation).
// `contract` restores the previous behavior for a run that wants the pack's visual
// system enforced.
export const VISUAL_AUTHORITIES = new Set(['model', 'contract']);

export function resolveVisualAuthority(profile) {
  const requested = process.env.DAJGO_VISUAL_AUTHORITY ?? profile?.visualAuthority;
  return VISUAL_AUTHORITIES.has(requested) ? requested : 'model';
}

export function visualAuthorityIsModel(profile) {
  return resolveVisualAuthority(profile) === 'model';
}
