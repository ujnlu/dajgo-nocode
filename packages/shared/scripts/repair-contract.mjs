import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const AFFECTED_KINDS = ['surfaces', 'entities', 'actions', 'queries', 'workflows'];
const LOCAL_LIMITS = { surfaces: 4, entities: 3, actions: 6, queries: 4, workflows: 2 };
const INVARIANT_BREAKS = new Set([
  'authentication',
  'authorization',
  'persistence',
  'routing',
  'runtime',
  'shared-component',
  'state-machine',
]);
const ORDINARY_BATCH_SIZE = 20;
const IMMEDIATE_STOP_PATTERN = /(?:BUILD_FAILED|STARTUP_FAILED|CORE_TASK_UNREACHABLE|DATABASE_CAPABILITY_REQUIRED|REQUIREMENT_SOURCE_GAP|REQUIREMENT_SOURCE_NOT_ACCEPTED|CONTRACT_(?:CORRUPTION|DIGEST_MISMATCH)|(?:PERMISSION|AUTHORIZATION|SECURITY)_(?:BYPASS|LEAK|VIOLATION)|(?:FALSE|FAKE)_(?:PERSISTENCE|COMPLETION)|PERSISTENCE_(?:FALSE_SUCCESS|DATA_LOSS))/iu;
const CONFIRMED_COST_LOOP_PATTERN = /(?:HIGH_COST_LOOP[\s\S]*(?:3\s*times|三次|3次|repeated\s*3|rerun\s*3|scanned[\s\S]*3)|(?:same|相同|同类)[\s\S]*(?:failed|失败)[\s\S]*(?:3\s*times|三次|3次))/iu;

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([key, item]) => [key, stableValue(item)]),
  );
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function normalizedIds(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .filter(value => typeof value === 'string' && value.trim().length > 0)
    .map(value => value.trim()))].sort((left, right) => left.localeCompare(right, 'en'));
}

function normalizedIssue(value) {
  if (typeof value === 'string') return { code: value.trim(), message: value.trim() };
  return {
    code: String(value?.code ?? '').trim(),
    message: String(value?.message ?? value?.code ?? '').trim(),
  };
}

function mergeAffected(...values) {
  return Object.fromEntries(AFFECTED_KINDS.map(kind => [
    kind,
    normalizedIds(values.flatMap(value => value?.[kind] ?? [])),
  ]));
}

export function classifyRepairIssues({
  issues = [],
  affectedSurfaceExhausted = false,
  validationCampaignComplete = false,
} = {}) {
  const unique = [...new Map((Array.isArray(issues) ? issues : [])
    .map(normalizedIssue)
    .filter(issue => issue.code || issue.message)
    .map(issue => [issue.code || issue.message, issue])).values()];
  const immediate = unique.filter(issue => {
    const evidence = `${issue.code} ${issue.message}`;
    return IMMEDIATE_STOP_PATTERN.test(evidence) || CONFIRMED_COST_LOOP_PATTERN.test(evidence);
  });
  const ordinary = unique.filter(issue => !immediate.includes(issue));
  return {
    schemaVersion: 1,
    immediate,
    ordinary,
    ordinaryTarget: ORDINARY_BATCH_SIZE,
    affectedSurfaceExhausted: Boolean(affectedSurfaceExhausted),
    validationCampaignComplete: Boolean(validationCampaignComplete),
    decision: immediate.length > 0
      ? 'stop-immediately'
      : ordinary.length >= ORDINARY_BATCH_SIZE || (validationCampaignComplete && ordinary.length > 0)
        ? 'repair-batch'
        : 'continue-collecting',
    remaining: Math.max(0, ORDINARY_BATCH_SIZE - ordinary.length),
  };
}

// Workflow gates state their causes in `problems`; a repair request built by
// copying that list was rejected as a missing `issue`, so the reader accepts the
// vocabulary the workflow itself prints.
function repairIssueBatch(request) {
  for (const key of ['issues', 'problems']) {
    const value = request?.[key];
    if (Array.isArray(value) && value.length > 0) return value;
  }
  return [];
}

// `issue` is the human-readable summary; `issues`/`problems` carry the batch.
// Reporting a wrong-typed field as a missing one sent readers looking for a key that
// was right there, so say which of the two happened and show the shape that works.
function repairIssueSummary(request) {
  if (typeof request?.issue === 'string' && request.issue.trim()) return request.issue.trim();
  const batch = repairIssueBatch(request);
  // A caller that already supplied the batch should not also have to restate one of
  // its entries as a scalar.
  for (const entry of batch) {
    const derived =
      typeof entry === 'string'
        ? entry
        : (entry?.description ?? entry?.message ?? entry?.code ?? '');
    if (typeof derived === 'string' && derived.trim()) return derived.trim();
  }
  const received =
    request?.issue === undefined
      ? 'absent'
      : `${Array.isArray(request.issue) ? 'array' : typeof request.issue}`;
  throw new Error(
    `REPAIR_REQUEST_INVALID: issue must be a non-empty string summarizing the failure (received ${received}). Use {"issue":"missing-active-role-projection:admin,content_manager"}, or supply the batch as {"issues":[{"code":"...","message":"..."}]} or as the gate's own {"problems":["desktop.identityFailures: ..."]} and the summary is taken from the first entry.`,
  );
}

export function createRepairContract({ scopeIndex, request }) {
  const issue = repairIssueSummary(request);
  const batch = repairIssueBatch(request);
  const issueBatch = classifyRepairIssues({
    issues: batch.length > 0 ? batch : [issue],
    affectedSurfaceExhausted: request?.affectedSurfaceExhausted,
    validationCampaignComplete: request?.validationCampaignComplete,
  });
  if (issueBatch.decision === 'stop-immediately') {
    throw new Error(`REPAIR_IMMEDIATE_STOP: ${issueBatch.immediate.map(item => item.code || item.message).join(', ')}`);
  }
  if (issueBatch.decision === 'continue-collecting') {
    return {
      schemaVersion: 1,
      status: 'collecting',
      repairAuthorized: false,
      issue: issue.slice(0, 500),
      issueBatch,
      qualityGates: 'unchanged',
    };
  }
  const targetedFailures = Number.isInteger(request?.targetedFailures)
    ? request.targetedFailures
    : 0;
  const invariantBreaks = normalizedIds(request?.invariantBreaks);
  const requestedAffected = Object.fromEntries(AFFECTED_KINDS.map(kind => [
    kind,
    normalizedIds(request?.affected?.[kind]),
  ]));
  const exceedsLocalScope = AFFECTED_KINDS.some(
    kind => requestedAffected[kind].length > LOCAL_LIMITS[kind],
  );
  const escalationReason = invariantBreaks.length > 0
    ? 'cross-cutting-invariant'
    : targetedFailures >= 2
      ? 'repeated-targeted-failure'
      : issueBatch.ordinary.length >= ORDINARY_BATCH_SIZE && exceedsLocalScope
        ? 'batched-multi-surface'
      : null;
  if (request?.mode === 'local' && escalationReason) {
    throw new Error(`REPAIR_MODE_UNSAFE: local cannot contain ${escalationReason}`);
  }
  const mode = request?.mode ?? (escalationReason ? 'cross-cutting' : 'local');
  if (!['local', 'cross-cutting'].includes(mode)) {
    throw new Error(`REPAIR_MODE_INVALID: ${mode}`);
  }
  if (mode === 'cross-cutting') {
    if (!escalationReason) {
      throw new Error(
        'REPAIR_INVARIANT_REQUIRED: cross-cutting repair needs a named invariant break or two failed targeted checks',
      );
    }
    const invalid = invariantBreaks.filter(value => !INVARIANT_BREAKS.has(value));
    if (invalid.length > 0) {
      throw new Error(`REPAIR_INVARIANT_INVALID: ${invalid.join(', ')}`);
    }
  }

  const affected = {};
  for (const kind of AFFECTED_KINDS) {
    const ids = requestedAffected[kind];
    const known = new Set(scopeIndex?.keys?.[kind] ?? []);
    const unknown = ids.filter(id => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(`REPAIR_SCOPE_UNKNOWN: ${kind} ${unknown.join(', ')}`);
    }
    if (mode === 'local' && ids.length > LOCAL_LIMITS[kind]) {
      throw new Error(`REPAIR_SCOPE_EXCEEDED: ${kind} ${ids.length}/${LOCAL_LIMITS[kind]}`);
    }
    affected[kind] = ids;
  }
  if (AFFECTED_KINDS.every(kind => affected[kind].length === 0)) {
    throw new Error('REPAIR_SCOPE_REQUIRED: select at least one affected contract key');
  }

  const contract = {
    schemaVersion: 1,
    mode,
    issue: issue.slice(0, 500),
    issueBatch,
    scopeDigest: digest(scopeIndex),
    affected,
    invariantBreaks,
    ...(escalationReason ? { escalationReason } : {}),
    qualityGates: 'unchanged',
    contextPolicy: {
      readScopeIndexFirst: true,
      useBoundedDomainAndSurfaceSlices: true,
      prohibitFullPrdReplay: true,
      prohibitFullSourceTreeReplay: true,
    },
    budgets: {
      maxToolCalls: mode === 'cross-cutting' ? 20 : 12,
      discoveryPasses: 0,
      fullPrdReads: 0,
      fullSourceTreeReads: 0,
      databaseMigrationBatches: 1,
      databaseInspectionPasses: 1,
      expensiveModelEscalations: mode === 'cross-cutting' ? 1 : 0,
    },
    editBatch: {
      aggregateDiagnosticsBeforeWrite: true,
      maxRepairPhasesPerFileAndFingerprint: 1,
      retryOnlyAfterBatchComplete: true,
      prohibitStaleFingerprintMicroEdits: true,
    },
    verification: {
      fullSuite: mode === 'cross-cutting',
      targetedRoutes: affected.surfaces,
      targetedActions: affected.actions,
      adjacentInvariantReplay: true,
      desktopAndMobileAffectedFlows: true,
    },
    gates: {
      must: [
        'affected-business-contract',
        'affected-persistence-and-permissions',
        'affected-actions',
        'affected-desktop-mobile',
      ],
      conditional: ['full-suite', 'unaffected-invariant-replay', 'expensive-model-review'],
      optional: ['unrelated-route-scan', 'unrelated-browser-qa', 'full-source-reread'],
    },
  };
  return { ...contract, sha256: digest(contract) };
}

export async function issueRepairContract({ appRoot, request }) {
  const resolvedRoot = path.resolve(appRoot);
  const scopeIndex = JSON.parse(
    await readFile(path.join(resolvedRoot, 'industry/scope-index.json'), 'utf8'),
  );
  const poolPath = path.join(resolvedRoot, '.manus/repair-issue-pool.json');
  let previousPool = { issues: [] };
  try {
    previousPool = JSON.parse(await readFile(poolPath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const incomingBatch = repairIssueBatch(request);
  const incomingIssues = incomingBatch.length > 0 ? incomingBatch : [request?.issue];
  const combinedIssues = [...new Map([
    ...(Array.isArray(previousPool?.issues) ? previousPool.issues : []),
    ...incomingIssues,
  ]
    .map(normalizedIssue)
    .filter(issue => issue.code || issue.message)
    .map(issue => [issue.code || issue.message, issue])).values()];
  const combinedAffected = mergeAffected(previousPool?.affected, request?.affected);
  const contract = createRepairContract({
    scopeIndex,
    request: { ...request, issues: combinedIssues, affected: combinedAffected },
  });
  await mkdir(path.dirname(poolPath), { recursive: true });
  if (contract.status === 'collecting') {
    const pool = {
      schemaVersion: 1,
      status: 'collecting',
      ordinaryTarget: ORDINARY_BATCH_SIZE,
      issues: contract.issueBatch.ordinary,
      affected: combinedAffected,
      remaining: contract.issueBatch.remaining,
    };
    await writeFile(poolPath, `${JSON.stringify(pool, null, 2)}\n`);
    return { status: 'collecting', poolPath, issueBatch: contract.issueBatch };
  }
  const target = path.join(resolvedRoot, '.manus/active-repair.json');
  await writeFile(target, `${JSON.stringify(contract, null, 2)}\n`);
  await writeFile(poolPath, `${JSON.stringify({
    schemaVersion: 1,
    status: 'batched',
    ordinaryTarget: ORDINARY_BATCH_SIZE,
    issues: [],
    remaining: ORDINARY_BATCH_SIZE,
    batchedContractSha256: contract.sha256,
  }, null, 2)}\n`);
  return { status: 'repair-scoped', contractPath: target, contract };
}
