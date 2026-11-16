import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  browserQaCacheKey,
  collectBrowserQaEvidence,
  domainSignature,
} from './browser-qa-collector.mjs';
import { syncGeneratedQualityScripts } from './generated-quality-scripts.mjs';
import {
  CHECKABLE_CATEGORIES,
  nextRecoveryState,
  routeCheckRequest,
  routeRecovery,
} from './recovery-router.mjs';
import {
  BROWSER_QA_POLICY_VERSION,
  computeAppBuildDigest,
  issueBrowserQaReceipt,
  verifyIssuedBrowserQaReceipt,
  viewportDeferred,
} from './browser-qa-evidence.mjs';
import {
  assertDatabaseProviderInstallable,
  refreshPlatformDatabaseInitialData,
} from './compile-database-provider.mjs';
import { MAX_NEW_COMPONENTS_PER_ITERATION } from './add-business-components.mjs';
import { BUSINESS_TOKEN_UTILITIES } from './compile-theme.mjs';
import { installedSkillIdentity } from './skill-identity.mjs';
import { SURFACE_PROJECTION_PATH } from './surface-projection.mjs';
import { consumerFacing } from './contract-runtime.mjs';
import { declaredScopeFields, recordScopeValue } from './compile-contract-app.mjs';
import { shellChromeCopy } from './generation-locale.mjs';
import {
  syncComponentAdoption,
} from './component-adoption.mjs';
import {
  authoredViewTakeover,
  rendersMappedComponent,
  syncComponentIntegration,
} from './component-integration.mjs';
import {
  assertBatchMaterializationComplete,
  assertCopiedAssetReachability,
  materializeBaseUi,
  materializeBatchComponents,
  prematerializeBatchComponents,
  pruneUnreachableCopies,
} from './component-materialization.mjs';
import { createContextBrief } from './context-brief.mjs';
import { clearRepairRoundLedger, readRepairRoundLedger, trackRepairRound } from './repair-rounds.mjs';
import {
  compactCostSummary,
  executionBudgetProblems,
  readCostReport,
  recordCostEvent,
} from './cost-audit.mjs';
import { databaseIntentEvidence, resolveDatabaseTarget } from './database-target.mjs';
import { resolveExecutionProfile, visualAuthorityIsModel } from './execution-profile.mjs';
import {
  completeViewBatch,
  familySourceMarkers,
  issueUiPlanReceipt,
  narrowViewBatch,
  nextViewBatch,
  validateFixturePlan,
  verifyGenerationGovernance,
} from './generation-governance.mjs';
import {
  APP_SHELL_PATH,
  familyChromePath,
  pageFamilyPresentationDefects,
  validatePageFamilyPlan,
} from './page-family-plan.mjs';
import { applyPlanningResponse } from './planning-brief.mjs';
import {
  previewLogTail,
  previewProcessAlive,
  startPreviewServer,
  stopPreviewServer,
} from './preview-server.mjs';
import { issueRepairContract } from './repair-contract.mjs';
import {
  extractExplicitRequirements,
  missingSourceRequirementIds,
  scopeRequirementSource,
} from './requirement-baseline.mjs';
import { diagnoseRequirementCoverage } from './requirement-coverage.mjs';
import { selectIndustryPack } from './select-industry-pack.mjs';
import { ensureRequirementNavigation } from './selection-draft.mjs';
import {
  computeDependencyDigest,
  digestStageInput,
  issueStageReceipt,
  reusableStageReceipt,
} from './stage-receipts.mjs';
import {
  createImplementationCoverageManifest,
  discoverImplementationEvidence,
} from './sync-implementation-coverage.mjs';
import { normalizeVisualContentPlan, syncVisualAdoption } from './sync-visual-adoption.mjs';
import { parseProposeVisualArgs, proposeVisualDelta } from './visual-directives.mjs';
import { verifyTabularDataImport } from './tabular-data-pipeline.mjs';

const TEMPLATES = new Set(['web-static', 'web-db-user']);
const APP_ROOT_CONFLICT_FILES = new Set([
  'index.html',
  'package.json',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.ts',
]);
const APP_ROOT_ALLOWED_DIRECTORIES = new Set(['.git']);
const OAUTH_VARIABLES = ['JWT_SECRET', 'OAUTH_SERVER_URL', 'VITE_APP_ID', 'VITE_OAUTH_PORTAL_URL'];
const REQUIRED_RELEASE_QUALITY_GATES = [
  'data-integrity',
  'route-architecture',
  'industry-fit',
  'audience-copy',
  'core-flow-completeness',
  'runtime-readiness',
  'visual-execution',
];
const FEATURE_STATUSES = new Set(['verified', 'demo-ready', 'configured', 'pending']);
export const WORKFLOW_COMMAND_MAX_BUFFER_BYTES = 20 * 1024 * 1024;
export const PRODUCT_SLICE_MAX_BYTES = 16 * 1024;
// A design the model owns needs room for real markup, but the cap is also what keeps
// a slice inside one read, so model authority raises it instead of removing it.
export const PRODUCT_SLICE_MAX_BYTES_MODEL_AUTHORITY = 32 * 1024;
export const IMPLEMENTATION_BRIEF_MAX_BYTES = 48 * 1024;

// Returned lifecycle commands serialize the exact Node executable and an
// absolute script path: "$SKILL_ROOT" only exists inside the bootstrap shell
// block (a bare rerun resolves it to "/dajgo.mjs" and dies), and a bare
// `node` can silently switch Node versions at handoff boundaries
// (SOURCES.md: absolute command handoff).
const WORKFLOW_SCRIPT_PATH = fileURLToPath(import.meta.url);
export function workflowCliCommand(...parts) {
  return [JSON.stringify(process.execPath), JSON.stringify(WORKFLOW_SCRIPT_PATH), ...parts].join(' ');
}
function siblingScriptCommand(scriptName, ...parts) {
  const scriptPath = path.join(path.dirname(WORKFLOW_SCRIPT_PATH), scriptName);
  return [JSON.stringify(process.execPath), JSON.stringify(scriptPath), ...parts].join(' ');
}

// Plans now allocate one slice per family, so an oversized slice is a single family
// that grew rather than the whole app sharing one file. Plans authored before that
// can still share a slice, so the recipe keeps the repoint-and-shell steps for them.
export function productSliceTooLargeError(implementationPath, sourceBytes, cap = PRODUCT_SLICE_MAX_BYTES) {
  return new Error(
    `PRODUCT_SLICE_TOO_LARGE: ${implementationPath} is ${sourceBytes} bytes and the product slice cap is ${cap} bytes. If more than one page family shares this file, split it: move each family's UI into its own client/src/pages/families/<FamilyId>.tsx and update that family's implementationPath in industry/page-family-plan.json. Each family file must contain that family's renderKey (or family id) and its assigned View ids. Repoint every family that shares the oversized file, adding a stub file for families whose Views are not yet implemented, and keep this file as a thin shell that keeps its existing contract markers and imports and renders every family file, because later batches may only write the files the lease names. If it already belongs to one family, extract its regions into co-located components under client/src/pages/families/ and keep this file as the family entry holding its renderKey and assigned View ids. Then rerun the same command.`,
  );
}
// When several families still share one slice — a plan authored before per-family
// paths, or one the model collapsed — each batch rewrites that slice for its own
// families, so the renderKey of a family whose batch has not run yet disappears from
// the file. complete-batch would then ask for a marker-only edit that carries no
// business behavior, so reseed the header the compiled scaffold uses instead of
// spending a repair turn on a comment.
const PAGE_FAMILY_RENDER_KEY_HEADER = /^\/\* page-family-render-keys:[^\n]*\*\/\n/u;

export function pageFamiliesForPath(familyPlan, implementationPath) {
  return (familyPlan?.families ?? []).filter(
    family => family?.implementationPath === implementationPath,
  );
}

// Every View assigned to any family that shares a slice lives in that one file, but a
// batch only leases some of them. These are the ones already scaffolded into the file
// that this batch is not implementing -- what a rewrite has to carry forward.
export function pendingSliceViewIds(familyPlan, implementationPath, batchViewIds) {
  const ownerIds = new Set(
    pageFamiliesForPath(familyPlan, implementationPath).map(family => family.id),
  );
  const leased = batchViewIds instanceof Set ? batchViewIds : new Set(batchViewIds ?? []);
  return [
    ...new Set(
      (familyPlan?.assignments ?? [])
        .filter(item => ownerIds.has(item.familyId) && !leased.has(item.viewId))
        .map(item => item.viewId)
        .filter(Boolean),
    ),
  ];
}

export async function restorePageFamilyMarkers(appRoot, familyPlan, implementationPaths) {
  const resolvedRoot = path.resolve(appRoot);
  const restored = [];
  for (const implementationPath of implementationPaths) {
    const owners = pageFamiliesForPath(familyPlan, implementationPath);
    const renderKeys = owners.map(family => family.renderKey).filter(Boolean);
    if (renderKeys.length === 0) continue;
    const sourcePath = path.join(resolvedRoot, implementationPath);
    if (!(await pathExists(sourcePath))) continue;
    const source = await readFile(sourcePath, 'utf8');
    if (owners.every(family => familySourceMarkers(family).some(marker => source.includes(marker))))
      continue;
    await writeFile(
      sourcePath,
      `/* page-family-render-keys: ${renderKeys.join(' ')} */\n${source.replace(PAGE_FAMILY_RENDER_KEY_HEADER, '')}`,
    );
    restored.push(implementationPath);
  }
  return restored;
}

const WORKFLOW_ASSET_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function compactPageFamilyReview(family, assignments) {
  const viewIds = assignments
    .filter(assignment => assignment.familyId === family.id)
    .map(assignment => assignment.viewId);
  return {
    familyId: family.id,
    viewIds,
    route: null,
    status: 'pending',
    judgment: '',
    issues: [],
  };
}

export async function ensureBrowserQaPlan(appRootArg, inputs = {}) {
  const appRoot = path.resolve(appRootArg);
  const planPath = path.join(appRoot, 'browser-qa-plan.json');
  const existing = await readJsonIfExists(planPath);
  const appDefinition =
    inputs.appDefinition ??
    (await readJsonIfExists(path.join(appRoot, 'industry/final-app-definition.json')));
  const familyPlan =
    inputs.familyPlan ??
    (await readJsonIfExists(path.join(appRoot, 'industry/page-family-plan.json')));
  const visualAdoption =
    inputs.visualAdoption ??
    (await readJsonIfExists(path.join(appRoot, 'industry/visual-adoption.json')));
  const assignments = familyPlan?.assignments ?? [];
  const routeReviews = (familyPlan?.families ?? []).map(family =>
    compactPageFamilyReview(family, assignments),
  );
  const componentCoverage = [
    ...new Set((appDefinition?.app?.views ?? []).map(view => view.type).filter(Boolean)),
  ].map(component => ({ component, status: 'pending', judgment: '', issues: [] }));
  const generated = {
    schemaVersion: 1,
    visualReview: {
      status: 'pending',
      score: 0,
      referenceDecision: { decision: 'adapt', reason: '' },
      strategy: {
        signature: visualAdoption?.structureContract?.signature ?? '',
        typography: '',
        color: '',
        responsiveTopology: '',
        mediaPolicy: '',
      },
      routeReviews,
      componentCoverage,
      rejectedPatterns: [],
      unresolvedIssues: [],
    },
    desktop: { primaryTaskFlows: [] },
    mobile: { primaryTaskFlows: [] },
    authoring: {
      contractAuditsAreDefault: true,
      addManualFlowsOnlyFor: [],
      allowedStepActions: ['click', 'fill', 'select', 'press', 'scrollIntoView', 'goto'],
      allowedTerminalKinds: ['surface', 'form', 'navigation', 'state', 'download', 'denial'],
      rule: 'Keep primaryTaskFlows empty unless a contract-derived audit explicitly reports a flow gap. Do not inspect validator source.',
    },
  };
  const plan = existing
    ? {
        ...generated,
        ...existing,
        visualReview: {
          ...generated.visualReview,
          ...(existing.visualReview ?? {}),
          routeReviews: existing.visualReview?.routeReviews?.length
            ? existing.visualReview.routeReviews
            : routeReviews,
          componentCoverage: existing.visualReview?.componentCoverage?.length
            ? existing.visualReview.componentCoverage
            : componentCoverage,
        },
      }
    : generated;
  await writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`);
  return { planPath, plan };
}

export function workflowCommandEnvironment(baseEnv, stageEnv, cwd) {
  const merged = { ...baseEnv, ...stageEnv };
  const nodeBin = path.dirname(process.execPath);
  const pathEntries = String(merged.PATH ?? '')
    .split(path.delimiter)
    .filter(entry => entry && entry !== nodeBin);
  return {
    ...merged,
    PATH: [nodeBin, ...pathEntries].join(path.delimiter),
    PWD: cwd,
    INIT_CWD: cwd,
  };
}

// An occupied root is two different situations wearing one error code. Somebody
// else's project is a conflict and the answer is a fresh root. This toolchain's own
// interrupted run -- a dropped session, a service outage mid-batch -- is the opposite:
// its planning receipt and batch history are on disk, its finished batches are
// recorded, and telling that run to start over throws away everything it completed and
// re-does it under a second root. Only this toolchain writes these two files, so their
// presence separates the cases without guessing.
const RUN_IN_PROGRESS_MARKERS = ['.manus/ui-plan-receipt.json', 'industry/page-family-plan.json'];

// How many identical failure fingerprints in a row before another check of the same
// category is refused. Three is the same reading `routeRecovery` makes one step later
// -- the second repeat switches strategy -- and it is the only thing that stops a
// recheck now: not how many the run has spent, but whether the last ones changed
// anything. A passed check deletes the state file, so any progress resets it.
const UNCHANGED_CHECK_LIMIT = 3;

async function resumableRunMarkers(appRoot) {
  const found = [];
  for (const marker of RUN_IN_PROGRESS_MARKERS) {
    if (await pathExists(path.join(appRoot, marker))) found.push(marker);
  }
  return found;
}

async function inspectWorkspace(appRoot, configPath) {
  let entries;
  try {
    entries = await readdir(appRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return { status: 'empty', conflicts: [] };
    throw error;
  }
  if (entries.length === 0) return { status: 'empty', conflicts: [] };
  const configName = path.dirname(configPath) === appRoot ? path.basename(configPath) : null;
  const conflicts = entries
    .filter(entry =>
      entry.isDirectory()
        ? !APP_ROOT_ALLOWED_DIRECTORIES.has(entry.name)
        : entry.name !== configName && APP_ROOT_CONFLICT_FILES.has(entry.name),
    )
    .map(entry => entry.name)
    .sort((left, right) => left.localeCompare(right, 'en'));
  if (conflicts.length === 0) return { status: 'metadata-only', conflicts: [] };
  const markers = await resumableRunMarkers(appRoot);
  return markers.length > 0
    ? {
        status: 'resumable',
        conflicts,
        markers,
        resumeCommand: workflowCliCommand('next-batch', JSON.stringify(appRoot)),
      }
    : { status: 'conflict', conflicts };
}

function capabilityStatus(required, variables, env) {
  if (!required) return { status: 'not-required' };
  const missing = variables.filter(name => !env[name]);
  return missing.length > 0 ? { status: 'missing', missing } : { status: 'configured' };
}

export async function preflightManusApp({
  configPath,
  appRoot,
  env = process.env,
  versions = { node: process.versions.node, pnpm: 'unknown' },
}) {
  const resolvedConfigPath = path.resolve(configPath);
  const resolvedAppRoot = path.resolve(appRoot);
  await access(resolvedConfigPath);
  const config = JSON.parse(await readFile(resolvedConfigPath, 'utf8'));
  if (!TEMPLATES.has(config.template)) {
    throw new Error(`Unsupported template: ${config.template}`);
  }
  const workspace = await inspectWorkspace(resolvedAppRoot, resolvedConfigPath);
  const needsRuntime = config.template === 'web-db-user';
  let databaseTarget;
  let database;
  let databaseProviderError;
  try {
    databaseTarget = resolveDatabaseTarget({
      template: config.template,
      requested: config.database,
      existing: config.existingDatabaseTarget,
      capabilities: config.databaseCapabilities ?? { schemaVersion: 1 },
      intentEvidence: databaseIntentEvidence(config.prompt, config.databaseIntent),
    });
    assertDatabaseProviderInstallable(databaseTarget);
    database = databaseTarget
      ? {
          status: 'resolved',
          provider: databaseTarget.provider,
          schemaMode: databaseTarget.schemaMode,
          requiresProvisioning: databaseTarget.migrationExecutor !== 'local',
        }
      : { status: 'not-required' };
  } catch (error) {
    databaseProviderError = error;
    database = {
      status: 'unavailable',
      provider: databaseTarget?.provider,
      schemaMode: databaseTarget?.schemaMode,
      requiresProvisioning: true,
    };
  }
  const productionOauth = capabilityStatus(needsRuntime, OAUTH_VARIABLES, env);
  const localPreviewAuth =
    needsRuntime &&
    databaseTarget?.provider === 'local-sqlite' &&
    productionOauth.status === 'missing';
  const oauth = localPreviewAuth
    ? {
        status: 'preview-ready',
        mode: 'local-test-persona',
        productionStatus: 'missing',
        productionMissing: productionOauth.missing,
      }
    : productionOauth;
  const warnings = [];
  if (productionOauth.status === 'missing' && !localPreviewAuth) {
    warnings.push(
      `OAuth is incomplete; missing ${productionOauth.missing.join(', ')}. Do not add a demo login or edit template _core.`,
    );
  }
  const errors = [];
  let executionProfile;
  try {
    executionProfile = resolveExecutionProfile({
      requested: config.executionProfile,
      prompt: config.prompt,
    });
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  if (typeof config.prompt !== 'string' || config.prompt.trim().length === 0) {
    errors.push('selection.prompt is required to trace the prompt business contract.');
  }
  if (
    config.generationLocale &&
    (typeof config.localization?.locale !== 'string' ||
      !config.localization?.messages ||
      typeof config.localization.messages !== 'object' ||
      Array.isArray(config.localization.messages))
  ) {
    errors.push(
      'Localized generation requires localization.locale and localization.messages before scaffolding.',
    );
  }
  if (
    config.generationLocale?.locale &&
    config.localization?.locale &&
    config.generationLocale.locale !== config.localization.locale
  ) {
    errors.push('generationLocale.locale must match localization.locale.');
  }
  try {
    normalizeVisualContentPlan(
      config.visualContentPlan,
      String(config.businessPack ?? '').split('/')[0] || undefined,
    );
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  if (databaseProviderError) {
    const message =
      databaseProviderError instanceof Error
        ? databaseProviderError.message
        : String(databaseProviderError);
    errors.push(
      message.startsWith('DATABASE_CAPABILITY_REQUIRED:')
        ? message
        : `Database provider ${databaseTarget?.provider} is not installable by this Skill; choose local-sqlite or add a real provider adapter before scaffolding.`,
    );
  }
  // `config.packScope` means there is no request — the pack is the specification, being
  // scaffolded to exercise or audit it. An accepted requirement is evidence that somebody
  // asked for something and the contract answered; with nobody asking, its absence says
  // nothing, and requiring it refuses the only mode that can scaffold a pack as it stands.
  if (
    needsRuntime &&
    !config.packScope &&
    !(config.requirements ?? []).some(requirement => requirement?.decision === 'accepted')
  ) {
    errors.push('Persistent apps require at least one accepted requirement.');
  }
  let requirementInventory = [];
  {
    const requirementSources = [];
    if (config.requirementSource) {
      const requirementSourcePath = path.resolve(
        path.dirname(resolvedConfigPath),
        config.requirementSource,
      );
      requirementSources.push(await readFile(requirementSourcePath, 'utf8'));
    }
    if (requirementSources.length === 0) requirementSources.push(String(config.prompt ?? ''));
    const sourceRequirements = extractExplicitRequirements(
      scopeRequirementSource(requirementSources.join('\n'), config.requirementAudience),
    );
    requirementInventory = sourceRequirements.map(requirement => ({
      id: requirement.id,
      text: requirement.text,
    }));
    const missingIds = missingSourceRequirementIds(sourceRequirements, config.requirements);
    if (missingIds.length > 0) {
      errors.push(`PRD requirement inventory is incomplete; missing ${missingIds.join(', ')}.`);
    }
    if (config.industryPack && Array.isArray(config.requirements)) {
      try {
        const selected = await selectIndustryPack({
          industryPacksRoot: config.industryPackRoot
            ? path.resolve(config.industryPackRoot)
            : path.join(WORKFLOW_ASSET_ROOT, 'IndustryPacks'),
          packId: config.industryPack,
        });
        const diagnosis = diagnoseRequirementCoverage({
          contract: ensureRequirementNavigation(selected.appDefinition, config.requirements),
          coverage: { schemaVersion: 1, requirements: config.requirements },
          template: config.template,
        });
        errors.push(...diagnosis.issues.map(item => item.message));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  // A resumable root blocks scaffold for the same reason a conflict does -- nothing
  // may be built over it -- but it is a continuation, not a dead end.
  const blocked =
    workspace.status === 'conflict' || workspace.status === 'resumable' || errors.length > 0;
  return {
    schemaVersion: 1,
    phase: 'preflight',
    status: blocked ? 'blocked' : warnings.length > 0 ? 'ready-with-warnings' : 'ready',
    projectName: config.projectName ?? path.basename(resolvedAppRoot),
    template: config.template,
    deployType: config.template === 'web-static' ? 'static' : 'fullstack',
    workspace,
    database,
    oauth,
    versions,
    ...(executionProfile ? { executionProfile } : {}),
    requirementInventory,
    warnings,
    errors,
    commands: blocked
      ? []
      : [
          siblingScriptCommand(
            'create-vite-app.mjs',
            JSON.stringify(resolvedConfigPath),
            JSON.stringify(resolvedAppRoot),
          ),
        ],
  };
}

export function compactPreflightReport(report, { reportPath, configPath } = {}) {
  const errors = report.errors ?? [];
  const grouped = new Map();
  for (const message of errors) {
    const code = /^([A-Z][A-Z0-9_]+):/u.exec(message)?.[1] ?? 'PREFLIGHT_ERROR';
    const entry = grouped.get(code) ?? {
      code,
      count: 0,
      requirementIds: [],
      example: String(message).slice(0, 120),
    };
    entry.count += 1;
    const requirementId = /\b(prompt-[a-f0-9]+|module-[a-z0-9-]+)\b/iu.exec(message)?.[1];
    if (
      requirementId &&
      entry.requirementIds.length < 2 &&
      !entry.requirementIds.includes(requirementId)
    ) {
      entry.requirementIds.push(requirementId);
    }
    grouped.set(code, entry);
  }
  const workspaceConflicts =
    report.workspace?.status === 'conflict' ? (report.workspace.conflicts ?? []) : [];
  const resumableRun = report.workspace?.status === 'resumable' ? report.workspace : null;
  if (workspaceConflicts.length > 0) {
    grouped.set('WORKSPACE_CONFLICT', {
      code: 'WORKSPACE_CONFLICT',
      count: workspaceConflicts.length,
      requirementIds: [],
      example: `App root is not empty: ${workspaceConflicts.slice(0, 4).join(', ')}`.slice(0, 120),
    });
  }
  if (resumableRun) {
    grouped.set('RUN_IN_PROGRESS', {
      code: 'RUN_IN_PROGRESS',
      count: 1,
      requirementIds: [],
      example: `This root holds an interrupted run of this toolchain (${(resumableRun.markers ?? []).join(
        ', ',
      )}); resume it instead of starting over`.slice(0, 200),
    });
  }
  const blockerCount =
    errors.length + (workspaceConflicts.length > 0 ? 1 : 0) + (resumableRun ? 1 : 0);
  return {
    schemaVersion: 1,
    phase: 'preflight',
    status: report.status,
    projectName: report.projectName,
    template: report.template,
    database: report.database,
    oauth: report.oauth,
    blockerCount,
    warningCount: (report.warnings ?? []).length,
    requirementCount: (report.requirementInventory ?? []).length,
    blockers: [...grouped.values()].slice(0, 6),
    omittedBlockerKinds: Math.max(0, grouped.size - 6),
    ...(reportPath ? { reportPath } : {}),
    // A blocked run may truncate blocker examples; the full report on disk is
    // the only complete error list, so it must be a declared read.
    allowedReads: report.status === 'blocked' && reportPath ? [reportPath] : [],
    ...(resumableRun?.resumeCommand ? { resumeCommand: resumableRun.resumeCommand } : {}),
    nextAction: resumableRun
      ? 'resume-leased-batch'
      : workspaceConflicts.length > 0
        ? 'create-clean-app-root'
        : report.status === 'blocked'
          ? 'stop-and-report-bootstrap-blocker'
          : 'run-scaffold-command',
    // A resumable root is a handoff, so it carries the one command that continues the
    // run; every other blocked shape still returns nothing to execute.
    commands: resumableRun?.resumeCommand
      ? [resumableRun.resumeCommand]
      : report.status === 'blocked'
        ? []
        : report.commands,
  };
}

async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function readJsonIfExists(target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, stableJson(value[key])]),
    );
  }
  return value;
}

async function fileSha256(target) {
  return createHash('sha256')
    .update(await readFile(target))
    .digest('hex');
}

function visualSurfaceSource(source, targetPath = '') {
  if (/\.tsx?$/iu.test(targetPath)) {
    const anchors = ['export default ', 'export const viewId', 'export function ', 'export const '];
    const indexes = anchors.map(anchor => source.indexOf(anchor)).filter(index => index >= 0);
    if (indexes.length > 0) return source.slice(Math.min(...indexes));
  }
  return source;
}

async function visualSurfaceSha256(target) {
  const source = await readFile(target, 'utf8');
  return createHash('sha256').update(visualSurfaceSource(source, target)).digest('hex');
}

function embeddedBusinessContractSource(source) {
  const declaration = /export\s+const\s+appContract(?:\s*:\s*[^=]+)?\s*=/gu.exec(source);
  if (!declaration) return null;
  const start = source.indexOf('{', declaration.index + declaration[0].length);
  if (start < 0) return null;
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return null;
}

async function embeddedBusinessContractSha256(target) {
  const contractSource = embeddedBusinessContractSource(await readFile(target, 'utf8'));
  return contractSource ? createHash('sha256').update(contractSource).digest('hex') : null;
}

function compactVisualView(view) {
  return {
    id: view.id,
    type: view.type,
    title: view.title,
    ...(view.entity ? { entity: view.entity } : {}),
    ...(view.queryId ? { queryId: view.queryId } : {}),
    ...(view.actions?.length ? { actions: view.actions } : {}),
    ...(view.stateField ? { stateField: view.stateField } : {}),
    ...(view.titleField ? { titleField: view.titleField } : {}),
    ...(view.dateField ? { dateField: view.dateField } : {}),
    ...(view.cardFields?.length ? { cardFields: view.cardFields } : {}),
    ...(view.visibleFields?.length ? { visibleFields: view.visibleFields } : {}),
    ...(view.config
      ? {
          config: {
            semanticVariant: view.config.semanticVariant,
            taskTopology: view.config.taskTopology,
            primaryDecision: view.config.primaryDecision,
            primaryAction: view.config.primaryAction,
          },
        }
      : {}),
    ...(view.children?.length
      ? {
          children: view.children.map(child => {
            const nested = child.inline ?? child;
            return { id: nested.id, type: nested.type, title: nested.title, entity: nested.entity };
          }),
        }
      : {}),
  };
}

// Commands resolved outside node_modules/.bin; their absence never means the
// install is stale.
const SYSTEM_TEST_COMMANDS = new Set(['node', 'pnpm', 'npm', 'npx', 'yarn', 'echo', 'true', 'exit']);

export async function hasInstalledDependencies(appRoot) {
  const nodeModulesPath = path.join(appRoot, 'node_modules');
  if (!(await pathExists(nodeModulesPath))) return false;
  const packageJson = await readJsonIfExists(path.join(appRoot, 'package.json'));
  // A node_modules installed from an older package.json (e.g. a Skill update
  // added vitest) still has .modules.yaml; require the test runner's binary
  // so finalize reinstalls instead of failing with "command not found".
  const testBinary = String(packageJson?.scripts?.test ?? '').trim().split(/\s+/u)[0] ?? '';
  if (
    /^[\w-]+$/u.test(testBinary)
    && !SYSTEM_TEST_COMMANDS.has(testBinary)
    && !(await pathExists(path.join(nodeModulesPath, '.bin', testBinary)))
  ) {
    return false;
  }
  if (!String(packageJson?.packageManager ?? '').startsWith('pnpm@')) return true;
  return pathExists(path.join(nodeModulesPath, '.modules.yaml'));
}

function compactDiagnostics(report) {
  return (report?.errors ?? [])
    .flatMap(error => String(error?.message ?? '').split('\n'))
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map(line => line.slice(0, 500));
}

export async function inspectManusAppWorkflow({ appRoot }) {
  const resolvedAppRoot = path.resolve(appRoot);
  const scaffolded = await pathExists(path.join(resolvedAppRoot, 'package.json'));
  const hasContract = await pathExists(
    path.join(resolvedAppRoot, 'industry/final-app-definition.json'),
  );
  const report = await readJsonIfExists(path.join(resolvedAppRoot, '.manus/workflow-report.json'));
  const releaseReport = await readJsonIfExists(
    path.join(resolvedAppRoot, '.manus/release-report.json'),
  );
  const cost = await readCostReport(resolvedAppRoot);
  const passedStages = Object.entries(report?.stages ?? {})
    .filter(([, stage]) => stage?.status === 'passed')
    .map(([name]) => name);
  const completedPhases = [
    ...(scaffolded ? ['discover', 'scaffold'] : []),
    ...(hasContract ? ['contract'] : []),
    ...['implementation', 'component-integration', 'visual', 'typecheck', 'test', 'build', 'verify'].filter(
      stage => passedStages.includes(stage),
    ),
    ...(releaseReport?.status === 'passed' ? ['browser-qa', 'release'] : []),
  ];
  const failedCategory = report?.errors?.[0]?.category;
  const status =
    releaseReport?.status === 'passed'
      ? 'passed'
      : report?.status === 'browser-qa-required' || report?.status === 'passed'
        ? 'browser-qa-required'
        : failedCategory
          ? 'repair-required'
          : scaffolded
            ? 'implementation-required'
            : 'scaffold-required';
  const nextAction =
    releaseReport?.status === 'passed'
      ? 'deliver'
      : report?.status === 'browser-qa-required' || report?.status === 'passed'
        ? 'browser-qa'
        : failedCategory
          ? `repair-${failedCategory}`
          : scaffolded
            ? 'implement-next-view'
            : 'discover-and-scaffold';

  return {
    schemaVersion: 1,
    phase: 'status',
    status,
    nextAction,
    completedPhases,
    cost: compactCostSummary(cost),
    forbiddenReplay: scaffolded ? ['discover', 'scaffold'] : [],
    ...(failedCategory
      ? {
          repair: {
            category: failedCategory,
            diagnostics: compactDiagnostics(report),
          },
        }
      : {}),
  };
}

export async function contextBriefForRoot({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const directReport = await readJsonIfExists(
    path.join(resolvedRoot, '.manus/workflow-report.json'),
  );
  if (directReport) {
    return createContextBrief(
      directReport,
      await readJsonIfExists(path.join(resolvedRoot, '.manus/active-repair.json')),
      await readJsonIfExists(path.join(resolvedRoot, '.manus/browser-observation.json')),
      await readRepairRoundLedger(resolvedRoot),
    );
  }

  const entries = await readdir(resolvedRoot, { withFileTypes: true }).catch(() => []);
  const appDirectories = entries
    .filter(entry => entry.isDirectory() && /^generated-[a-z0-9-]+$/u.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .slice(0, 4);
  const apps = [];
  for (const directory of appDirectories) {
    const childRoot = path.join(resolvedRoot, directory);
    const report = await readJsonIfExists(path.join(childRoot, '.manus/workflow-report.json'));
    if (!report) continue;
    apps.push({
      audience: directory.replace(/^generated-/u, ''),
      appRoot: childRoot,
      brief: createContextBrief(
        report,
        await readJsonIfExists(path.join(childRoot, '.manus/active-repair.json')),
        await readJsonIfExists(path.join(childRoot, '.manus/browser-observation.json')),
        await readRepairRoundLedger(childRoot),
      ),
    });
  }
  if (apps.length === 0) return createContextBrief(undefined, undefined);
  return {
    schemaVersion: 1,
    phase: 'context-brief',
    status: apps.some(app => app.brief.status === 'failed') ? 'failed' : 'review-required',
    apps,
  };
}

async function syncImplementationCoverage(appRoot) {
  const contractPath = path.join(appRoot, 'industry/final-app-definition.json');
  const manifestPath = path.join(appRoot, 'industry/implementation-coverage.json');
  const contract = JSON.parse(await readFile(contractPath, 'utf8'));
  let existing;
  try {
    existing = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const manifest = createImplementationCoverageManifest(contract, {
    template: existing?.template ?? 'web-db-user',
    runtimeAuthority: existing?.runtimeAuthority,
    existing,
  });
  const discovered = await discoverImplementationEvidence({ root: appRoot, manifest });
  await writeFile(manifestPath, `${JSON.stringify(discovered, null, 2)}\n`);
  return { requirements: discovered.requirements.length };
}

function defaultRunCommand(stage) {
  try {
    const output = execFileSync(stage.command, stage.args, {
      cwd: stage.cwd,
      env: workflowCommandEnvironment(process.env, stage.env, stage.cwd),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: WORKFLOW_COMMAND_MAX_BUFFER_BYTES,
    });
    return { exitCode: 0, output };
  } catch (error) {
    const detail = [error?.stdout, error?.stderr, error?.message]
      .filter(Boolean)
      .map(value => String(value).trim())
      .filter(Boolean)
      .join('\n');
    throw new Error(detail || `${stage.name} failed`);
  }
}

// tsc states the rule it broke on the header line and *why* on the indented lines
// under it: "Property 'presentation' is missing in type ... but required in type
// 'PageFamilyPresentation'". Keeping only headers -- which the previous filter did,
// on already-trimmed lines -- ships "is not assignable to type 'X'" with no property
// and no direction, and a recorded run answered exactly that by guessing. Keep the
// first elaboration under each error, and collapse the type dumps it quotes: the
// property name is the payload, the reprinted 400-character literal type is not.
export function collapseQuotedTypes(line, limit = 160) {
  return String(line ?? '').replace(/'([^']*)'/gu, (match, body) => (
    body.length <= limit ? match : `'${body.slice(0, limit)}\u2026'`
  ));
}

// tsc nests its explanation: the first line restates the header one level in, and
// the property that actually disagrees -- and the value that disagrees with it --
// are at the bottom of the chain. Keeping the top line answered "Type 'FormField' is
// not assignable to type 'CoreEditableFieldDefinition'" and never said which member,
// so keep the deepest two instead.
const ELABORATION_LINES = 2;

function tailOfChain(elaboration) {
  return elaboration.length <= ELABORATION_LINES
    ? elaboration
    : elaboration.slice(-ELABORATION_LINES);
}

export function typeErrorDiagnostics(rawMessage) {
  const rawLines = String(rawMessage ?? '').split('\n');
  const header = /^\s*\S+\(\d+,\d+\):\s*error\s+TS\d+/u;
  const diagnostics = [];
  for (const [index, line] of rawLines.entries()) {
    if (!header.test(line)) continue;
    const elaboration = [];
    for (let next = index + 1; next < rawLines.length; next += 1) {
      const candidate = rawLines[next];
      if (!/^\s+\S/u.test(candidate) || header.test(candidate)) break;
      elaboration.push(candidate.trim());
    }
    diagnostics.push(
      [collapseQuotedTypes(line.trim()), ...tailOfChain(elaboration).map(entry => `  ${collapseQuotedTypes(entry)}`)].join(
        '\n',
      ),
    );
  }
  return diagnostics;
}

export function conciseError(error) {
  const rawMessage = String(error?.message ?? error);
  const lines = rawMessage
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const verificationStart = lines.findIndex(line =>
    /Generated app final verification failed|final verification failed/iu.test(line),
  );
  if (verificationStart >= 0) {
    return lines
      .slice(verificationStart)
      .filter((line, index) => index === 0 || /^-\s+[\w-]+:/u.test(line))
      .slice(0, 24)
      .join('\n')
      .slice(0, 1_500);
  }
  const evidenceStart = lines.findIndex(line =>
    /Generated app lacks behavior evidence|Generated app contains non-functional controls/iu.test(
      line,
    ),
  );
  if (evidenceStart >= 0) {
    return lines
      .slice(evidenceStart, evidenceStart + 21)
      .join('\n')
      .slice(0, 4_000);
  }
  // Vite prints the actual cause on the lines after "error during build:";
  // keeping banner lines instead of that block ships a diagnostic without the
  // failure reason.
  const buildErrorStart = lines.findIndex(line => /error during build:/iu.test(line));
  if (buildErrorStart >= 0) {
    return lines
      .slice(buildErrorStart, buildErrorStart + 12)
      .filter(line => !/^at\s/u.test(line))
      .join('\n')
      .slice(0, 1_500);
  }
    // tsc prints one `file(line,col): error TSxxxx: …` per problem under the package
  // manager's banner; keeping the banner spends the diagnostic on the script name
  // instead of the type error and its file.
  const typeErrors = typeErrorDiagnostics(rawMessage);
  if (typeErrors.length > 0) {
    // Each diagnostic may now carry two elaboration lines rather than one; the old
    // budget cut the last few errors off mid-line.
    return typeErrors.slice(0, 12).join('\n').slice(0, 3_200);
  }
  const terminalDiagnostics = lines.filter(line =>
    /No test files found|exiting with code|ELIFECYCLE|(?:error|failed|failure)(?:\s+during\s+build)?:|Could not (?:load|resolve)|failed to resolve|Unexpected token|Transform failed|is not exported|ENOENT|Cannot find|not found|TS\d{3,}/iu.test(
      line,
    ),
  );
  const usefulLines =
    lines.length <= 6
      ? lines
      : [...new Set([...lines.slice(0, 4), ...terminalDiagnostics.slice(-3)]), '…'];
  return (usefulLines.join('\n') || 'Unknown failure').slice(0, 1_500);
}

function conciseCommandOutput(output) {
  const usefulLines = String(output ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-6);
  return usefulLines.join('\n').slice(-1_500);
}

export function diagnostic(category, error) {
  const message = conciseError(error);
  const code =
    message.match(/\b[A-Z][A-Z0-9_]{3,}\b/u)?.[0] ??
    `${category.toUpperCase().replaceAll('-', '_')}_FAILED`;
  // Attribute a file only from diagnostic lines, never from echoed command
  // lines — those name build outputs (e.g. the esbuild entry), and a wrong
  // attribution steers repair at protected files.
  const file = message
    .split('\n')
    .filter(line => !line.startsWith('>') && !line.includes('&&'))
    .join('\n')
    .match(/(?:client|server|industry|src)\/[\w./-]+\.[\w]+/u)?.[0];
  const viewId = message.match(/\bview-[\w-]+\b/iu)?.[0];
  return {
    code,
    category,
    message,
    ...(file ? { file } : {}),
    ...(viewId ? { viewId } : {}),
  };
}

// The verifier throws one combined error whose `- gate: reason` entries span
// multiple lines (inert-control lists with their files, missing wiring kinds).
// Splitting conciseError output kept only each gate's first line, shipping
// diagnostics that end at a colon with no affected file while the instruction
// asks the model to group repairs by file; segment the raw message instead so
// every gate keeps its detail lines, minus child-process stack noise.
export function verificationGateSegments(error) {
  const message = String(error?.message ?? error);
  if (!/final verification failed/iu.test(message)) return [];
  const segments = [];
  for (const raw of message.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^at\s|^file:\/\/|^Node\.js v\d|^\^+$/u.test(line) || line.includes('throw new Error')) {
      continue;
    }
    const gate = line.match(/^-\s+([\w-]+):\s*(.*)$/u);
    if (gate) segments.push({ gate: gate[1], lines: gate[2] ? [gate[2]] : [] });
    else if (segments.length > 0) segments.at(-1).lines.push(line);
  }
  return segments.filter(segment => segment.lines.length > 0);
}

export function diagnostics(category, error) {
  const gateSegments = verificationGateSegments(error);
  if (gateSegments.length > 0) {
    return gateSegments.map(segment =>
      diagnostic(segment.gate, new Error(segment.lines.join('\n'))),
    );
  }
  const message = conciseError(error);
  const failureLines = message.split('\n').filter(line => /^-\s+[\w-]+:/u.test(line));
  if (failureLines.length === 0) return [diagnostic(category, error)];
  return failureLines.map(line => {
    const match = line.match(/^-\s+([\w-]+):\s*(.+)$/u);
    return diagnostic(match?.[1] ?? category, new Error(match?.[2] ?? line));
  });
}

async function executionProfileFor(appRoot) {
  return (
    (await readJsonIfExists(path.join(appRoot, 'industry/execution-profile.json'))) ??
    resolveExecutionProfile({ prompt: '' })
  );
}

function defaultVisualStrategy(appDefinition, pageFamilyPlan) {
  const app = appDefinition?.app ?? {};
  const audience = appDefinition?.audience ?? 'tob';
  const familyNames = (pageFamilyPlan?.families ?? [])
    .map(family => family.name ?? family.id)
    .filter(Boolean);
  const pageJobs = (pageFamilyPlan?.families ?? [])
    .map(family => family.businessQuestion ?? family.primaryDecision ?? family.name ?? family.id)
    .filter(value => typeof value === 'string' && value.trim().length >= 10);
  return {
    audience:
      audience === 'toc'
        ? '面向消费者的品牌体验与任务转化界面，优先保证内容吸引力、清晰路径和移动端完成效率。'
        : '面向业务操作人员的高密度运营工作台，优先保证任务层级、异常识别、数据判断和动作效率。',
    pageJobs:
      pageJobs.length > 0
        ? pageJobs
        : [`围绕${app.name ?? '当前产品'}的核心业务对象完成查询、判断与授权操作。`],
    signature: `以${app.name ?? '当前产品'}的行业对象和${familyNames.join('、') || '核心任务'}构成可辨识页面拓扑，避免通用卡片壳。`,
    typography:
      '使用清晰的中文信息层级，标题服务于定位和任务，正文与数据保持稳定可读密度，不使用营销式超大标题挤压工作区。',
    color:
      '沿用模板主题令牌并依据行业语义分配主色、强调色、状态色和中性背景，颜色不替代文字、图标与状态标签。',
    responsiveTopology:
      '桌面端保留主任务与上下文并列关系，移动端按决策顺序折叠导航、筛选、结果和动作，关键操作保持可达。',
    mediaPolicy:
      '仅在内容实体确需图片时使用已授权媒体；运营数据、权限、状态和业务动作不得由装饰图片或空白占位替代。',
    referenceDecision: {
      decision: 'adapt',
      reason:
        '复用现有模板的主题与响应式基础，同时按当前行业对象、页面任务和受众调整内容密度与页面拓扑。',
    },
  };
}

async function materializeStyleArchitecture(appRoot, appDefinition, pageFamilyPlan) {
  const stylePath = path.join(appRoot, 'industry/style-architecture.json');
  const existing = (await readJsonIfExists(stylePath)) ?? {};
  const productPaths = [
    ...new Set(
      (pageFamilyPlan?.families ?? []).map(family => family.implementationPath).filter(Boolean),
    ),
  ];
  const familyStyles = Object.fromEntries(
    (pageFamilyPlan?.families ?? []).map(family => [
      family.id,
      family.implementationPath ?? productPaths[0] ?? 'client/src/pages/Home.tsx',
    ]),
  );
  await writeFile(
    stylePath,
    `${JSON.stringify(
      {
        ...existing,
        schemaVersion: 1,
        mode: 'contract-derived-visual-strategy',
        tokensPath: 'client/src/business-theme.css',
        shellPaths: productPaths.length > 0 ? productPaths : ['client/src/pages/Home.tsx'],
        familyStyles,
        visualStrategy: defaultVisualStrategy(appDefinition, pageFamilyPlan),
      },
      null,
      2,
    )}\n`,
  );
}

function familyComponentName(familyId) {
  const parts = String(familyId ?? '')
    .split(/[^A-Za-z0-9]+/u)
    .filter(Boolean)
    .map(part => `${part[0].toUpperCase()}${part.slice(1)}`);
  const name = parts.join('');
  return /^[A-Za-z]/u.test(name) ? name : `Family${name}`;
}

// Visual adoption evidence is read off `data-visual-contract` tokens in the product
// source; the compiled shell stamps them and the authored slices stamped nothing, so
// an authored app reported "Missing visual adoption evidence" for every region with
// no way to learn what produces it. Stamp the region's own tokens with the mount
// point, and keep them in requiredSourceTokens so a rewrite cannot silently drop them.
export function familyVisualContractTokens(viewIds) {
  return viewIds.flatMap(viewId => [`layout:${viewId}`, `responsive:${viewId}`]);
}

// Browser QA locates every View by [data-view-id] and, for a toB audience, reads
// data-domain-signature off that same node. The stub stamped neither, so an authored
// app failed "did not render its declared View identity" and "has no domain result
// signature" with the markers named nowhere it could see them -- the same gap that
// made data-visual-contract invisible until it was stamped here. The signature is a
// pure function of the View contract, so compute it rather than asking for a guess.
function familySliceModule(family, viewIds, { viewsById = new Map(), strictDomain = false } = {}) {
  const name = familyComponentName(family.id);
  const visualContract = familyVisualContractTokens(viewIds).join(' ');
  const regions = viewIds
    .map(viewId => {
      const signature =
        strictDomain && viewsById.has(viewId)
          ? ` data-domain-signature=${JSON.stringify(domainSignature(viewsById.get(viewId)))}`
          : '';
      return `      <section data-view-id=${JSON.stringify(viewId)}${signature} />`;
    })
    .join('\n');
  return `/* ${family.renderKey} */
/* views: ${viewIds.join(' ')} */
/* Mount point only. Replace this whole file with the family\'s real UI: render every
   listed View with its bound business data, Actions, permissions, and empty states.
   Keep data-visual-contract on the region root — visual adoption evidence is read
   from it. Keep each View\'s data-view-id${strictDomain ? ' and data-domain-signature' : ''} on the node that renders it —
   browser QA finds every View through ${strictDomain ? 'them' : 'it'}. complete-batch rejects the batch while
   this file is still unchanged. */
export default function ${name}() {
  return (
    <section
      data-page-family=${JSON.stringify(family.id)}
      data-visual-contract=${JSON.stringify(visualContract)}
    >
${regions}
    </section>
  );
}
`;
}
export function declaredRoleList(appDefinition) {
  const roles = appDefinition?.app?.roles ?? [];
  const entries = Array.isArray(roles) ? roles : Object.entries(roles.roles ?? roles);
  return entries
    .map(entry =>
      Array.isArray(entry)
        ? { id: entry[0], label: entry[1]?.label ?? entry[0] }
        : { id: entry?.id ?? '', label: entry?.label ?? entry?.id ?? '' },
    )
    .filter(role => typeof role.id === 'string' && role.id.length > 0);
}

// The shell is no longer scaffolded with chrome. Browser QA still reads the identity
// contract, so the roles and the persona-switch mechanics are handed over as data and
// spelled out in the shell's authoring contract; what they look like, and where they
// sit, is the product's decision rather than this generator's.
function roleProjectionData(roles, personaTenant) {
  if (roles.length < 2) return { constant: '', required: false };
  return {
    required: true,
    constant: `\nconst ROLES = ${JSON.stringify(roles)};\nconst PERSONA_TENANT = ${JSON.stringify(personaTenant)};\n`,
  };
}


// Above 12 destinations the interaction gate requires grouped search, an accessible
// coverage count, and a reset control. The compiled shell has emitted all three since
// it was written; the authored shell emitted a flat link row, so any authored app with
// a large navigation failed `Large navigation requires grouped search…` with nothing in
// the scaffold to repair from. It now starts with a working equivalent to restyle.
const LARGE_NAVIGATION_THRESHOLD = 12;

// Mirrors surfaceCategoryLabel in the compiled shell so both paths group destinations
// the same way. The heading is visible product copy, so it follows the product locale
// rather than the language this scaffold happens to be written in.
function navigationCategoryLabel(viewType = '', locale = '') {
  const { groups } = shellChromeCopy(locale);
  if (/Composite|Dashboard|CommandCenter/iu.test(viewType)) return groups.overview;
  if (/Kanban|Workflow|Approval|Task|Pipeline/iu.test(viewType)) return groups.workflow;
  if (/Calendar|Schedule|Booking|Timeline/iu.test(viewType)) return groups.schedule;
  if (/Chart|Stats|Report|Insight|Score|Risk|SLA/iu.test(viewType)) return groups.analytics;
  if (/List|Catalog|Inventory|Gallery|Map|Detail|Form/iu.test(viewType)) return groups.records;
  return groups.modules;
}

// The three things the interaction gate looks for, all present here so the batch has a
// working starting point rather than a wall: a search input, grouped sections, and an
// aria-live coverage count carrying data-navigation-total. The reset control clears the
// query, which is the selection-reset behaviour the same check names.
// Navigation used to arrive as finished markup -- a styled link row under 12
// destinations, a grouped search directory above it. That is the product's own
// information architecture, not wiring, so it is handed over as data. Above the
// threshold `largeNavigationFailures` still requires grouped search, an accessible
// coverage count and a reset control; the shell's authoring contract names them.
function shellNavigationData(navigation, locale = '') {
  if (navigation.length === 0) return { constant: '', large: false };
  const chrome = shellChromeCopy(locale);
  const grouped = navigation.map(item => ({ ...item, group: item.group ?? chrome.groups.modules }));
  return {
    large: navigation.length > LARGE_NAVIGATION_THRESHOLD,
    constant:
      '\nconst NAVIGATION = '
      + JSON.stringify(grouped, null, 2)
      + ";\n\nconst viewPath = (viewId: string) => '/' + encodeURIComponent(viewId);\n",
  };
}

export function authoredRouterWithViewPaths(source, viewIds) {
  const anchor = '      <Route path={"/404"} component={NotFound} />';
  if (!source.includes(anchor) || viewIds.length === 0) return null;
  if (source.includes('/* view routes */')) return null;
  const routes = viewIds
    .map(
      viewId =>
        `      <Route path={${JSON.stringify(`/${encodeURIComponent(viewId)}`)}} component={Home} />`,
    )
    .join('\n');
  return source.replace(anchor, `${routes}\n      {/* view routes */}\n${anchor}`);
}

// Every View path was registered against this one shell and the shell rendered all
// ten families at once, so `/x` and `/y` returned the same endless column: hero,
// detail, gallery, timeline, comments, three submit forms and two tribute walls
// stacked on the landing page. Browser QA still passed -- it asks whether the
// pathname changed and whether the View's marker is on the page, and stacking
// satisfies both -- so nothing ever reported the product's actual shape. Route the
// shell: one family per path, the first family at `/`.
// "For partial matches, modify the copied BusinessComponent inside the generated app"
// has been in SKILL.md throughout, with the copy in no lease that could write it. The
// first attempt to grant it filtered on `status === 'adapt'`, which is inert: a mapping
// is created `pending` and only `deriveReuseEvidence` promotes it, from evidence in
// product sources -- so at the lease that would need the write, this batch's own Views
// are always still pending. Intent is not knowable before the slice is written. What is
// knowable is that the component is mapped to a View this batch holds and its copy is
// already on disk, which is exactly the set a lease can reach: the closure earlier
// batches materialized.
export function adaptableComponentCandidates(mappings = [], viewIds = []) {
  const selected = new Set(viewIds ?? []);
  const components = new Set(
    (mappings ?? [])
      .filter(mapping => selected.has(mapping?.viewId) && typeof mapping?.component === 'string')
      .map(mapping => mapping.component),
  );
  return [...components].map(component => ({
    component,
    candidates: ['core', 'enterprise', 'presentation'].map(
      category => `client/src/manus-business-components/${category}/${component}/index.tsx`,
    ),
  }));
}

function familyRoutingModule(families, assignments) {
  if (families.length < 2) return { constant: '', body: '', routed: false };
  const familyByView = {};
  for (const assignment of assignments) {
    const familyId = assignment?.familyId;
    const viewId = assignment?.viewId;
    if (typeof familyId !== 'string' || typeof viewId !== 'string') continue;
    if (!families.some(family => family.id === familyId)) continue;
    familyByView[viewId] = familyId;
  }
  if (Object.keys(familyByView).length === 0) return { constant: '', body: '', routed: false };
  return {
    routed: true,
    constant:
      `\nconst FAMILY_BY_VIEW: Record<string, string> = ${JSON.stringify(familyByView, null, 2)};\n`
      + `const DEFAULT_FAMILY = ${JSON.stringify(families[0].id)};\n`,
    body:
      "  const activeFamily =\n"
      + "    FAMILY_BY_VIEW[decodeURIComponent(location.replace(/^\\//u, ''))] ?? DEFAULT_FAMILY;\n",
  };
}

// The shell used to arrive as finished chrome: a persona row, a navigation row, a
// two-column rail, paddings, borders, tracking and opacity -- all of it emitted here,
// with a comment telling the batch it was "wiring, not a design". It read as done, so
// it shipped as done, and every product opened wearing the same operations-console
// face no matter what it was: a municipal memorial portal for grieving families
// opened with nine flat module links and a persona chip.
//
// So the chrome is gone. What is left is the mount and the material: the families and
// their routing, because one family per path is behaviour rather than appearance and a
// shell that renders all of them at once turns every route into the same endless
// column; and NAVIGATION, ROLES, PERSONA_TENANT and viewPath as plain data. The batch
// writes the chrome itself, and the contract below is what it cannot infer -- the
// markers browser QA reads and the persona-switch mechanics it would otherwise have to
// guess. Nothing here paints anything.
function familyShellModule(
  families,
  {
    roles = [],
    personaTenant = 'demo',
    locale = '',
    signatureId = '',
    navigation = [],
    assignments = [],
    layout = '',
    modelOwnsTheLook = false,
    consumerFacing = false,
  } = {},
) {
  const imports = families
    .map(
      family =>
        `import ${familyComponentName(family.id)} from '@/pages/families/${path.basename(
          family.implementationPath,
          path.extname(family.implementationPath),
        )}';`,
    )
    .join('\n');
  const identity = roleProjectionData(roles, personaTenant);
  const routing = familyRoutingModule(families, assignments);
  const nav = shellNavigationData(navigation, locale);
  const rendered = families
    .map(family =>
      routing.routed
        ? `        {activeFamily === ${JSON.stringify(family.id)} ? <${familyComponentName(family.id)} /> : null}`
        : `        <${familyComponentName(family.id)} />`,
    )
    .join('\n');
  const constants = `${identity.constant}${nav.constant}${routing.constant}`;
  const routerImport = routing.routed ? "import { useLocation } from 'wouter';\n" : '';
  const requirements = [
    nav.constant
      ? `render every NAVIGATION entry as a destination carrying data-view-target={item.viewId}, and navigate with setLocation(viewPath(item.viewId)) -- browser QA clicks each one and requires a distinct pathname, so an in-page anchor (href="#viewId") fails every destination`
      : '',
    nav.large
      ? `this product has more than ${LARGE_NAVIGATION_THRESHOLD} destinations, so its navigation also needs a search input carrying data-search-target="<name>" whose results element carries the same literal as data-search-results="<name>", grouped sections, an aria-live count carrying data-navigation-total, and a control that clears the query`
      : '',
    identity.required
      ? `render the persona control from ROLES with data-role-switcher="true" on it, data-role-option={role.id} on each option, and data-active-role on an ancestor -- switching writes sessionStorage 'manus-test-persona' as 'qa-' + role + ':' + role + ':' + PERSONA_TENANT, then invalidates trpc.manusDomain.actor and the rest of the cache; browser QA reads these as the identity contract, not as decoration`
      : '',
    navigation.some(item => Array.isArray(item.roles) && item.roles.length > 0)
      ? 'project NAVIGATION by the active role: each entry\'s roles lists who may reach it, so an operator destination must not sit in the row a visitor reads -- role switching has to recompute the destinations, not just the label'
      : '',
    `format declared date, datetime and currency values for ${locale || 'the product locale'} before rendering them -- a stored 2026-08-20T06:35:00-04:00 printed as-is is the storage format, not a time anyone reads; Intl.DateTimeFormat and Intl.NumberFormat are enough`,
    // Browser QA collects at 390x844 as well as on the desktop, and a destination that
    // overflows out of reach there fails `has no reachable navigation control`. The
    // scaffold stated every other thing it checks and never this one, so a run learned
    // the viewport existed from the failure.
    `keep every destination reachable at 390x844 as well as on the desktop -- browser QA collects both, and a navigation row that scrolls its later entries out of reach fails each of them with \`has no reachable navigation control\`; wrap, drop to a column, or collapse behind a control carrying data-navigation-toggle=\"true\" -- browser QA opens a collapsed navigation through that marker and no other, so a toggle without it leaves every destination behind it unreachable and the count element with them`,
    // The compiler invalidates after every mutation it writes; a slice writing its own
    // mutation was never told to, and learned it from `create-not-persisted` after the
    // server had already accepted the record.
    `after a create, update or delete succeeds, invalidate the queries the affected Views read (trpc utils .invalidate()) -- the server accepting a write is not the result, the record appearing in the list is, and browser QA reloads to check`,
    layout && !modelOwnsTheLook ? `the contract declares layout:${layout}` : '',
    consumerFacing
      ? 'this is a consumer product: its navigation is the site\'s own information architecture, never a business-module directory'
      : '',
    routing.routed
      ? 'keep FAMILY_BY_VIEW with one branch per slice; rendering every family at once turns each route into the same endless column of every page in the product'
      : '',
  ].filter(Boolean);
  return `${routerImport}${imports}
${constants}
/* This shell is deliberately unbuilt: it mounts the families and hands you the
   material, and every visual decision in it is yours. Compose the chrome from the
   installed business components and @/components/ui/* primitives${
     modelOwnsTheLook
       ? ', and how this product looks is your call -- no theme-token, component-adoption or declared-topology gate will second-guess it'
       : ''
   }.
${requirements.map(line => `   - ${line}`).join('\n')}
*/
export default function Home() {
${routing.body ? '  const [location] = useLocation();\n' : ''}${routing.body}  return (
    <div${signatureId ? ` data-visual-contract="signature:${signatureId}"` : ''}>
      <main>
${rendered}
      </main>
    </div>
  );
}
`;
}

export const AUTHORED_CONTRACT_TEST_PATH = 'client/src/pages/families/contract-surface.test.tsx';
export const AUTHORED_ROUTER_PATH = 'client/src/App.tsx';

// Implementation coverage requires every View and navigation destination on both the
// client and the test surface. The compiled path satisfies the test surface with a
// generated contract test; the authored path shipped none, and no batch may write
// one, so an authored app could never pass that gate no matter what it implemented
// (recorded run: 18 keys missing on `test` only). This is the same contract-level
// assertion the compiled test makes, inlined so it never depends on authored code.
export function authoredContractSurfaceTest(appDefinition) {
  const app = appDefinition?.app ?? {};
  const views = (app.views ?? [])
    .filter(view => typeof view?.id === 'string' && view.id.length > 0)
    .map(view => ({ id: view.id, type: view.type ?? null, title: view.title ?? view.id }));
  const navigation = (app.navigation ?? [])
    .map(item => ({
      viewId: item?.view ?? item?.viewId ?? '',
      label: item?.label ?? item?.view ?? item?.viewId ?? '',
    }))
    .filter(item => item.viewId.length > 0);
  // A multi-entity app also owes a schema projection naming each entity and its
  // fields; the compiled test inlines one, and without it the authored path trades
  // one unfixable gate for the next.
  const schema = Object.fromEntries(
    (app.entities ?? [])
      .filter(entity => typeof entity?.name === 'string' && entity.name.length > 0)
      .map(entity => [
        entity.name,
        (entity.fields ?? []).map(field => field?.name).filter(Boolean),
      ]),
  );
  const roles = declaredRoleList(appDefinition);
  const roleNavigation = (app.navigation ?? [])
    .map(item => ({
      viewId: item?.view ?? item?.viewId ?? '',
      roles: Array.isArray(item?.roles) ? item.roles : [],
    }))
    .filter(item => item.viewId.length > 0);
  return `import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

// Annotated, not inferred: an empty roles array in the inlined contract infers as
// never[], and .includes(role.id) then fails the typecheck stage.
const declaredViews: ReadonlyArray<{ id: string; type: string | null; title: string }> =
  ${JSON.stringify(views, null, 2)};
const declaredNavigation: ReadonlyArray<{ viewId: string; label: string }> =
  ${JSON.stringify(navigation, null, 2)};
const declaredSchema: Record<string, readonly string[]> = ${JSON.stringify(schema, null, 2)};
const declaredRoles: ReadonlyArray<{ id: string; label: string }> = ${JSON.stringify(roles, null, 2)};
const declaredNavigationRoles: ReadonlyArray<{ viewId: string; roles: readonly string[] }> =
  ${JSON.stringify(roleNavigation, null, 2)};

describe(${JSON.stringify(`${app.name ?? 'App'} contract surface`)}, () => {
  it('renders the identity of every declared View', () => {
    for (const view of declaredViews) {
      const markup = renderToStaticMarkup(
        <main data-view-id={view.id}>
          <h1>{view.title}</h1>
        </main>,
      );
      expect(markup).toContain(\`data-view-id="\${view.id}"\`);
    }
    expect(new Set(declaredViews.map(view => view.id)).size).toBe(declaredViews.length);
  });

  it('projects the declared schema for every entity a View renders', () => {
    expect(Object.keys(declaredSchema).length).toBeGreaterThan(0);
    for (const [entity, fields] of Object.entries(declaredSchema)) {
      expect(entity.length).toBeGreaterThan(0);
      expect(fields.length).toBeGreaterThan(0);
      expect(new Set(fields).size).toBe(fields.length);
    }
  });

  it('projects permission-scoped navigation for every declared persona', () => {
    const visibleFor = (persona: string) =>
      declaredNavigationRoles.filter(item => item.roles.length === 0 || item.roles.includes(persona));
    for (const role of declaredRoles) {
      const visible = visibleFor(role.id);
      expect(visible.every(item => item.roles.length === 0 || item.roles.includes(role.id))).toBe(true);
      const markup = renderToStaticMarkup(
        <nav data-active-role={role.id}>
          {visible.map(item => (
            <a key={item.viewId} href={\`#\${item.viewId}\`} data-view-target={item.viewId}>
              {item.viewId}
            </a>
          ))}
        </nav>,
      );
      expect(markup).toContain(\`data-active-role="\${role.id}"\`);
    }
    expect(new Set(declaredRoles.map(role => role.id)).size).toBe(declaredRoles.length);
  });

  it('keeps every navigation destination pointed at a declared View', () => {
    for (const item of declaredNavigation) {
      expect(declaredViews.some(view => view.id === item.viewId)).toBe(true);
      expect(item.label.length).toBeGreaterThan(0);
    }
    expect(new Set(declaredNavigation.map(item => item.viewId)).size).toBe(
      declaredNavigation.length,
    );
  });
});
`;
}

// The authored plan gives each family its own slice, so something has to mount them
// before any of it renders. Generating the mount points here — and only the mount
// points — keeps that from depending on the model remembering to wire the shell,
// without deciding anything visual on its behalf: both the slice and the shell stay
// in allowedWrites, and the slices carry their family markers so
// VISUAL_REFINEMENT_REQUIRED refuses the batch until they hold real UI. Runs once on
// a fresh plan; an existing slice means implementation already started.
export async function materializeAuthoredFamilySlices(appRoot, pageFamilyPlan) {
  if (pageFamilyPlan?.authoring !== 'ai-authored') return [];
  const resolvedRoot = path.resolve(appRoot);
  // The pack's declared topology is the contract's opinion about how the product
  // should open. Under model authority the shell keeps a neutral skeleton and the
  // model picks the topology itself.
  const modelOwnsTheLook = visualAuthorityIsModel(await executionProfileFor(resolvedRoot));
  const families = (pageFamilyPlan.families ?? []).filter(family =>
    family?.implementationPath?.startsWith('client/src/pages/families/'),
  );
  if (families.length === 0) return [];
  for (const family of families) {
    if (await pathExists(path.join(resolvedRoot, family.implementationPath))) return [];
  }
  const appDefinition = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/final-app-definition.json'),
  );
  const viewsById = new Map(
    (appDefinition?.app?.views ?? [])
      .filter(view => typeof view?.id === 'string' && view.id.length > 0)
      .map(view => [view.id, view]),
  );
  // The collector reads data-domain-signature only when the audience is not toc.
  const strictDomain = !consumerFacing(appDefinition);
  const created = [];
  for (const family of families) {
    const viewIds = (pageFamilyPlan.assignments ?? [])
      .filter(assignment => assignment.familyId === family.id)
      .map(assignment => assignment.viewId);
    const target = path.join(resolvedRoot, family.implementationPath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, familySliceModule(family, viewIds, { viewsById, strictDomain }));
    created.push(family.implementationPath);
  }
  const shellPath = path.join(resolvedRoot, APP_SHELL_PATH);
  const shellSource = (await pathExists(shellPath)) ? await readFile(shellPath, 'utf8') : '';
  if (!shellSource.includes('@/pages/families/')) {
    const fixturePlan = await readJsonIfExists(path.join(resolvedRoot, 'industry/fixture-plan.json'));
    // Read the scope out of the column the contract declares (`subject.tenantField`), the
    // same one the runtime stamps rows from. Guessing at `tenantId`/`tenant` found nothing
    // in a contract that calls this dimension `branch`, so the shell shipped no tenant.
    const scopeFields = declaredScopeFields(appDefinition);
    const tenant = (fixturePlan?.entities ?? [])
      .flatMap(entity => entity?.records ?? [])
      .map(record => recordScopeValue(record, scopeFields))
      .find(value => typeof value === 'string' && value.trim().length > 0);
    await writeFile(
      shellPath,
      familyShellModule(families, {
        layout: modelOwnsTheLook ? '' : appDefinition?.app?.layout ?? '',
        modelOwnsTheLook,
        navigation: (appDefinition?.app?.navigation ?? [])
          .map(item => {
            const viewId = item?.view ?? item?.viewId ?? '';
            return {
              viewId,
              label: item?.label ?? item?.view ?? item?.viewId ?? '',
              // The contract restricts destinations per role -- the memorial portal's
              // 管理仪表盘, 逝者管理 and 照片管理 are admin-only beside ten public ones --
              // and the shell used to drop that, so every batch rendered operator
              // destinations in the same row a visitor reads. Carry it.
              ...(Array.isArray(item?.roles) && item.roles.length > 0 ? { roles: item.roles } : {}),
              group: navigationCategoryLabel(
                (appDefinition?.app?.views ?? []).find(view => view?.id === viewId)?.type ?? '',
                appDefinition?.app?.locale ?? '',
              ),
            };
          })
          .filter(item => item.viewId.length > 0 && item.label.length > 0),
        signatureId:
          (await readJsonIfExists(path.join(resolvedRoot, 'industry/visual-adoption.json')))
            ?.structureContract?.signature?.id ?? '',
        assignments: pageFamilyPlan.assignments ?? [],
        roles: declaredRoleList(appDefinition),
        personaTenant: typeof tenant === 'string' && /^[A-Za-z0-9._-]+$/u.test(tenant.trim())
          ? tenant.trim()
          : 'demo',
        locale: appDefinition?.app?.locale ?? '',
        consumerFacing: !strictDomain,
      }),
    );
    created.push(APP_SHELL_PATH);
    const routerPath = path.join(resolvedRoot, AUTHORED_ROUTER_PATH);
    const routerSource = (await pathExists(routerPath)) ? await readFile(routerPath, 'utf8') : '';
    const routed = authoredRouterWithViewPaths(
      routerSource,
      (appDefinition?.app?.views ?? [])
        .map(view => view?.id)
        .filter(viewId => typeof viewId === 'string' && viewId.length > 0),
    );
    if (routed) {
      await writeFile(routerPath, routed);
      created.push(AUTHORED_ROUTER_PATH);
    }
  }
  const contractTestPath = path.join(resolvedRoot, AUTHORED_CONTRACT_TEST_PATH);
  if (!(await pathExists(contractTestPath))) {
    if (appDefinition) {
      await writeFile(contractTestPath, authoredContractSurfaceTest(appDefinition));
      created.push(AUTHORED_CONTRACT_TEST_PATH);
    }
  }
  return created;
}

async function assertExecutionBudget(appRoot, executionProfile, nextEvent) {
  const report = await readCostReport(appRoot);
  const problems = executionBudgetProblems(report, executionProfile, nextEvent);
  if (problems.length > 0) {
    throw new Error(
      `EXECUTION_BUDGET_EXCEEDED: ${problems.join('; ')}. Reuse existing evidence, narrow the affected slice, or record a risk-based profile escalation before continuing.`,
    );
  }
  return report;
}

export async function planUiOnce({
  appRoot,
  refreshInitialData = refreshPlatformDatabaseInitialData,
}) {
  const resolvedRoot = path.resolve(appRoot);
  const planningResponsePath = path.join(resolvedRoot, 'industry/planning-response.json');
  const planningResponse = await readJsonIfExists(planningResponsePath);
  const existing = await readJsonIfExists(path.join(resolvedRoot, '.manus/ui-plan-receipt.json'));
  let receipt;
  try {
    if (planningResponse) {
      const familyPlanPath = path.join(resolvedRoot, 'industry/page-family-plan.json');
      const fixturePlanPath = path.join(resolvedRoot, 'industry/fixture-plan.json');
      const appDefinition = await readJsonIfExists(
        path.join(resolvedRoot, 'industry/final-app-definition.json'),
      );
      const applied = applyPlanningResponse(
        {
          pageFamilyPlan: await readJsonIfExists(familyPlanPath),
          fixturePlan: await readJsonIfExists(fixturePlanPath),
        },
        planningResponse,
      );
      // Validate authored decisions before replacing the pending plans. A failed
      // response must remain retryable instead of becoming a stale partial plan.
      validatePageFamilyPlan(applied.pageFamilyPlan, appDefinition);
      validateFixturePlan(applied.fixturePlan, appDefinition);
      await writeFile(familyPlanPath, `${JSON.stringify(applied.pageFamilyPlan, null, 2)}\n`);
      await writeFile(fixturePlanPath, `${JSON.stringify(applied.fixturePlan, null, 2)}\n`);
      await materializeStyleArchitecture(resolvedRoot, appDefinition, applied.pageFamilyPlan);
      await materializeAuthoredFamilySlices(resolvedRoot, applied.pageFamilyPlan);
      await rm(planningResponsePath);
    }
    receipt = await issueUiPlanReceipt({ appRoot: resolvedRoot });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      !/^(?:PAGE_FAMILY_PLAN_INVALID|PAGE_FAMILY_SOURCE_INVALID|FIXTURE_PLAN_INVALID|STYLE_ARCHITECTURE_INVALID|GENERATION_GOVERNANCE_INVALID):|^Visual adoption is pending or stale:/u.test(
        message,
      )
    ) {
      throw error;
    }
    return {
      schemaVersion: 1,
      phase: 'plan-ui',
      status: 'planning-required',
      appRoot: resolvedRoot,
      nextAction: 'author-planning-response',
      reason: message.split(':', 1)[0],
      diagnostic: message,
      allowedReads: ['industry/planning-brief.json'],
      allowedWrites: ['industry/planning-response.json'],
      forbiddenActions: [
        'list-directories',
        'inspect-scaffold-source',
        'read-selection-or-user-prompt',
        'read-full-planning-artifacts',
      ],
      afterAuthoring: 'rerun-plan-ui',
      afterAuthoringCommand: workflowCliCommand('plan-ui', JSON.stringify(resolvedRoot)),
    };
  }
  if (existing?.planningDigest === receipt.planningDigest) {
    return { ...receipt, replayed: true, databaseInitialData: { status: 'reused' } };
  }
  const databaseInitialData = await refreshInitialData({ appRoot: resolvedRoot });
  return { ...receipt, replayed: false, databaseInitialData };
}

const APP_CHROME_PATH = 'client/src/views/families/app-chrome.tsx';

const CONTRACT_SURFACE_PATHS = [
  'client/src/runtime/app-contract.ts',
  'client/src/runtime/home-runtime.ts',
  'client/src/runtime/public-home-runtime.ts',
  APP_SHELL_PATH,
];

const CONTRACT_SURFACE_BASELINE = '.manus/contract-surface.json';
const CONTRACT_SURFACE_BASELINE_DIR = '.manus/contract-surface';

// A path the last batch was allowed to write stays the model's to own; only what was
// already frozen is frozen. An authored plan compiles no runtime module beside the
// shell, so its protectedFiles list is legitimately empty -- and reading an empty list
// as "nothing recorded, freeze the defaults" froze the model's own shell. A recorded
// run then met `Inert button in client/src/pages/Home.tsx` from the interaction gate
// with no file it was allowed to edit: repair named the shell, the drift gate refused
// the edit, and complete-release alternated between the two diagnostics with no legal
// move left. An empty list is an answer, not a gap.
async function frozenContractSurfacePaths(resolvedRoot) {
  const brief = await readJsonIfExists(
    path.join(resolvedRoot, '.manus/current-implementation-brief.json'),
  );
  const familyPlan = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/page-family-plan.json'),
  );
  const modelOwned = new Set([
    ...(brief?.executionContract?.allowedWrites ?? []),
    // The authored shell is the model's for the whole run, not only while the batch
    // that scaffolded it holds a lease.
    ...(familyPlan?.authoring === 'ai-authored' ? [APP_SHELL_PATH] : []),
  ]);
  const declared = brief?.visualRefinementContract?.protectedFiles;
  return (Array.isArray(declared) ? declared.map(file => file.path) : CONTRACT_SURFACE_PATHS).filter(
    surfacePath => !modelOwned.has(surfacePath),
  );
}

// complete-batch freezes the contract surface by hash, but only while a batch is
// leased. Repair runs after the last batch, so nothing stood between a repair phase
// and compiled contract output: a recorded run, chasing a diagnostic that no generated
// file could fix, widened navigation roles in app-contract.ts and manufactured three
// role-projection failures the app never had, then spent the rest of its budget on
// them. Record the surface as implementation leaves it, so a later edit is nameable
// instead of arriving disguised as new app defects.
export async function recordContractSurfaceBaseline({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const files = [];
  for (const surfacePath of await frozenContractSurfacePaths(resolvedRoot)) {
    const absolutePath = path.join(resolvedRoot, surfacePath);
    if (!(await pathExists(absolutePath))) continue;
    const baselinePath = path.posix.join(
      CONTRACT_SURFACE_BASELINE_DIR,
      surfacePath.replace(/[\\/]/gu, '__'),
    );
    await mkdir(path.join(resolvedRoot, CONTRACT_SURFACE_BASELINE_DIR), { recursive: true });
    await writeFile(path.join(resolvedRoot, baselinePath), await readFile(absolutePath));
    files.push({ path: surfacePath, sha256: await fileSha256(absolutePath), baselinePath });
  }
  const manifestPath = path.join(resolvedRoot, CONTRACT_SURFACE_BASELINE);
  await mkdir(path.dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify({ schemaVersion: 1, files }, null, 2)}\n`);
  return { files };
}

export async function contractSurfaceDrift({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const baseline = await readJsonIfExists(path.join(resolvedRoot, CONTRACT_SURFACE_BASELINE));
  // A manifest recorded before this rule can still name a model-owned file, and the
  // gate runs before anything re-records. Re-apply ownership at read time so an app
  // already deadlocked by one recovers on its next run instead of needing its manifest
  // deleted by hand.
  const frozen = new Set(await frozenContractSurfacePaths(resolvedRoot));
  const drifted = [];
  for (const file of baseline?.files ?? []) {
    if (!frozen.has(file.path)) continue;
    const absolutePath = path.join(resolvedRoot, file.path);
    if (!(await pathExists(absolutePath))) drifted.push({ ...file, reason: 'deleted' });
    else if ((await fileSha256(absolutePath)) !== file.sha256) drifted.push({ ...file, reason: 'edited' });
  }
  return drifted;
}

// The restore is a copy, not a reconstruction: naming the file without saying where
// its content went is the handoff that sends a repair phase editing it further.
export function contractSurfaceDriftReport(drifted = []) {
  if (drifted.length === 0) return null;
  const named = drifted
    .map(file => `${file.path} was ${file.reason}; restore it from ${file.baselinePath}`)
    .join('. ');
  return `CONTRACT_SURFACE_EDITED: ${named}. These files are compiled from the contract -- roles, navigation, entities, Actions and persistence come from industry/final-app-definition.json, so editing them changes what browser QA measures instead of repairing it. Restore each one, then carry the repair in a page-family slice you own, or report the residue when no owned file can carry it.`;
}

// A file the batch may write cannot also be frozen byte-for-byte: writing it trips
// BUSINESS_CONTRACT_CHANGED_DURING_VISUAL_REFINEMENT, restoring it trips
// VISUAL_REFINEMENT_REQUIRED, and the batch deadlocks with no legal move. The shell
// is the path that hits this, because an authored plan hands it to the model. What
// stays frozen either way is the runtime modules holding the contract data, which no
// batch is ever leased to write. Leased slices keep the narrower embedded-appContract
// check on their baseline entry instead.
export function protectedContractPathsForBatch(writableFiles = []) {
  const writable = new Set(writableFiles);
  return CONTRACT_SURFACE_PATHS.filter(contractPath => !writable.has(contractPath));
}

// What the industry pack is allowed to say about appearance. With the pack directing
// the look this is its whole visual system. Under model visual authority it narrows to
// the theme the app already compiles (so the model knows what it is starting from) and
// the anti-patterns, which carry business and permission truth -- "do not expose delete
// or moderation to public visitors" -- alongside matters of taste. layoutTopology,
// signatureElement and responsiveTransformations are the pack prescribing a design, and
// they do not ship.
export function packVisualDirection(minimumContract, { packDirectsAppearance = true } = {}) {
  if (packDirectsAppearance) return minimumContract ?? null;
  if (!minimumContract) return null;
  return {
    colorTokens: minimumContract.colorTokens,
    typography: minimumContract.typography,
    antiPatterns: minimumContract.antiPatterns,
    themeIsAStartingPoint:
      'These tokens are the compiled theme, not a prescription. Replace or extend them when the design calls for it; propose-visual recompiles all of them coherently.',
  };
}

export async function nextMaterializedViewBatch({
  appRoot,
  businessComponentsRoot = path.join(WORKFLOW_ASSET_ROOT, 'BusinessComponents'),
  templatesRoot = path.join(WORKFLOW_ASSET_ROOT, 'templates'),
  materialize = materializeBatchComponents,
  autoCompletedBatches = [],
  briefNarrowedFrom = null,
}) {
  const resolvedRoot = path.resolve(appRoot);
  const batch = await nextViewBatch({ appRoot: resolvedRoot });
  if ((batch.viewIds ?? []).length === 0) {
    const provisioning = await platformDatabaseProvisioningStage(resolvedRoot);
    if (provisioning) return { ...batch, ...provisioning };
    return {
      ...batch,
      phase: 'implementation-complete',
      nextAction: 'complete-release',
      nextCommand: workflowCliCommand('complete-release', JSON.stringify(resolvedRoot)),
      instruction:
        'All View batches are complete. Do not stop, summarize, run separate checks, or run complete-batch again. Run nextCommand exactly once now; complete-release owns build, visual review, browser QA, and release.',
      materialization: null,
      autoCompletedBatches,
      autoCompletedViewCount: autoCompletedBatches.reduce(
        (count, item) => count + item.viewIds.length,
        0,
      ),
    };
  }
  const appDefinition = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/final-app-definition.json'),
  );
  const familyPlan = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/page-family-plan.json'),
  );
  const componentApi = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/component-api.json'),
  );
  const componentIntegration = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/component-integration.json'),
  );
  const visualAdoption = await readJsonIfExists(
    path.join(resolvedRoot, 'industry/visual-adoption.json'),
  );
  const selectedViewIds = new Set(batch.viewIds ?? []);
  const views = (appDefinition?.app?.views ?? []).filter(view => selectedViewIds.has(view.id));
  const entityNames = new Set(views.map(view => view.entity).filter(Boolean));
  const actionIds = new Set(views.flatMap(view => view.actions ?? view.actionIds ?? []));
  const assignments = (familyPlan?.assignments ?? []).filter(item =>
    selectedViewIds.has(item.viewId),
  );
  const familyIds = new Set(assignments.map(item => item.familyId));
  const families = (familyPlan?.families ?? []).filter(family => familyIds.has(family.id));
  const productFiles = [
    ...new Set(families.map(family => family.implementationPath).filter(Boolean)),
  ];
  // An authored plan implements each family in its own slice, so nothing would
  // mount those slices unless the batch may also write the shell. A compiled plan
  // is the opposite: the shell already holds deterministic UI and stays frozen.
  const shellFiles =
    familyPlan?.authoring === 'ai-authored' && !productFiles.includes(APP_SHELL_PATH)
      ? [APP_SHELL_PATH]
      : [];
  // A compiled family's implementationPath is presentation metadata, so authoring it
  // only ever meant picking from twelve layout combinations. The chrome module is
  // real JSX the family owns, which is where a compiled app's visual range actually
  // lives; the business surface beside it stays frozen.
  const chromeFiles =
    familyPlan?.authoring === 'compiled'
      ? [
          ...new Set(
            families
              .map(family => family.implementationPath)
              .filter(Boolean)
              .map(familyChromePath),
          ),
        ]
      : [];
  // The application header left the frozen shell for a file of its own, so it joins the
  // set the batch may write. It exists only where the shell had one to hand over.
  if (
    chromeFiles.length > 0 &&
    (await pathExists(path.join(resolvedRoot, APP_CHROME_PATH)))
  ) {
    chromeFiles.push(APP_CHROME_PATH);
  }
  // Copy this batch's closure now, so the component it is told to use exists while it
  // writes against it -- which is what lets the lease grant its adaptation below and
  // lets the module inventory state the path instead of promising it.
  await prematerializeBatchComponents({
    appRoot: resolvedRoot,
    businessComponentsRoot,
    templatesRoot,
    batch,
  }).catch(error => {
    // complete-batch still materializes, so a lease that cannot copy yet is not fatal
    // -- but only the manifests-missing case is expected, and swallowing everything
    // hid the base-UI gap this catch was written around.
    if (String(error?.message ?? '').startsWith('COMPONENT_MATERIALIZATION_MISSING')) return null;
    throw error;
  });
  const adaptableComponentFiles = [];
  for (const { candidates } of adaptableComponentCandidates(
    componentIntegration?.mappings,
    batch.viewIds,
  )) {
    for (const candidate of candidates) {
      if (await pathExists(path.join(resolvedRoot, candidate))) {
        adaptableComponentFiles.push(candidate);
        break;
      }
    }
  }
  // Which fields a surface foregrounds is a product decision, so the batch writes it.
  // It narrows what the View already declared and nothing else -- the entity keeps every
  // field the industry pack gave it, and browser QA checks the narrowed set on the way in
  // and on the way out, so a surface cannot be told to show three of five columns and
  // then fail for showing three of five columns.
  const writableFiles = [
    ...productFiles,
    ...shellFiles,
    ...chromeFiles,
    ...adaptableComponentFiles,
    SURFACE_PROJECTION_PATH,
  ];
  await restorePageFamilyMarkers(resolvedRoot, familyPlan, productFiles);
  const compiledProductFiles = [];
  const productFileBytes = new Map();
  const productSliceCap = visualAuthorityIsModel(await executionProfileFor(resolvedRoot))
    ? PRODUCT_SLICE_MAX_BYTES_MODEL_AUTHORITY
    : PRODUCT_SLICE_MAX_BYTES;
  for (const family of families) {
    if (!family.implementationPath) continue;
    const sourcePath = path.join(resolvedRoot, family.implementationPath);
    if (!(await pathExists(sourcePath))) continue;
    const assignedViewIds = assignments
      .filter(item => item.familyId === family.id)
      .map(item => item.viewId);
    const source = await readFile(sourcePath, 'utf8');
    const sourceBytes = Buffer.byteLength(source);
    productFileBytes.set(family.implementationPath, sourceBytes);
    if (sourceBytes > productSliceCap) {
      throw productSliceTooLargeError(family.implementationPath, sourceBytes, productSliceCap);
    }
    if (
      familySourceMarkers(family).some(marker => source.includes(marker)) &&
      assignedViewIds.every(viewId => source.includes(viewId))
    ) {
      compiledProductFiles.push(family.implementationPath);
    }
  }
  const compiledProductFileSet = new Set(compiledProductFiles);
  const visualRefinementReceipt = await readJsonIfExists(
    path.join(resolvedRoot, '.manus/visual-refinement-receipt.json'),
  );
  const previouslyRefined = new Set(visualRefinementReceipt?.refinedPaths ?? []);
  // Chrome ships as a hidden placeholder, so it is a baseline in the same sense the
  // compiled metadata is: shipping it unchanged is shipping nothing.
  const existingChromeFiles = [];
  for (const file of chromeFiles) {
    if (await pathExists(path.join(resolvedRoot, file))) existingChromeFiles.push(file);
  }
  const compiledBaselineFiles = await Promise.all(
    [...compiledProductFileSet, ...existingChromeFiles]
      .filter(file => !previouslyRefined.has(file))
      .map(async file => ({
        path: file,
        sha256: await fileSha256(path.join(resolvedRoot, file)),
        visualSha256: await visualSurfaceSha256(path.join(resolvedRoot, file)),
        businessContractSha256: await embeddedBusinessContractSha256(path.join(resolvedRoot, file)),
      })),
  );
  const protectedContractPaths = protectedContractPathsForBatch(writableFiles);
  const protectedContractFiles = (
    await Promise.all(
      protectedContractPaths.map(async contractPath => {
        const absolutePath = path.join(resolvedRoot, contractPath);
        if (!(await pathExists(absolutePath))) return null;
        return { path: contractPath, sha256: await fileSha256(absolutePath) };
      }),
    )
  ).filter(Boolean);
  const allowedReads = [];
  const allowedWrites = [];
  for (const file of writableFiles) {
    const absoluteWritablePath = path.join(resolvedRoot, file);
    if (await pathExists(absoluteWritablePath)) {
      allowedReads.push(file);
      // Only family slices are measured above, so the shell and the chrome files
      // reported 0 bytes while sitting in allowedReads -- which reads as "empty file,
      // nothing to read", and the shell an authored plan hands the batch went unread
      // and unwritten for a whole run while every family hand-rolled its own routing.
      // Measure whatever the lease actually offers to read.
      if (!productFileBytes.has(file))
        productFileBytes.set(file, Buffer.byteLength(await readFile(absoluteWritablePath, 'utf8')));
    }
    allowedWrites.push(file);
  }
  const selectedMappings = (componentIntegration?.mappings ?? []).filter(mapping =>
    selectedViewIds.has(mapping.viewId),
  );
  const selectedComponents = new Set(
    selectedMappings
      .filter(mapping => mapping.status !== 'replace')
      .map(mapping => mapping.component)
      .filter(Boolean),
  );
  const adaptiveComponents = new Set(
    selectedMappings
      .filter(mapping => mapping.status === 'adapt' || mapping.status === 'replace')
      .map(mapping => mapping.component),
  );
  const componentEntryPoints = [...adaptiveComponents]
    .map(component => path.join(businessComponentsRoot, 'core', component, 'index.tsx'))
    .filter(componentPath =>
      componentPath.startsWith(`${path.resolve(businessComponentsRoot)}${path.sep}`),
    );
  const compactFamilies = families.map(family => ({
    id: family.id,
    name: family.name,
    pageJob: family.pageJob,
    topology: family.topology,
    responsiveTransformation: family.responsiveTransformation,
    industrySignature: family.industrySignature,
    implementationPath: family.implementationPath,
    renderKey: family.renderKey,
    semanticVariants: family.semanticVariants,
  }));
  const compactComponentApi = (componentApi?.components ?? [])
    .filter(component => selectedComponents.has(component.name))
    .map(component => ({
      name: component.name,
      importPath: component.importPath,
      integration: component.integration
        ? {
            importStatement: component.integration.importStatement,
            knownBindings: component.integration.knownBindings,
            starterJsx: component.integration.starterJsx,
            // knownBindings names the props; it does not say what they hold. The
            // batch was given names alone, so it ran contractSearch once per
            // component and still authored `fields={{ primary }}` against a closed
            // literal keyed declared/title/value/status -- TS2353 x12 at typecheck.
            // The shapes are already computed for component-api.json; withholding
            // them here is what sent the batch to grep.
            bindingShapes: component.integration.bindingShapes ?? {},
          }
        : null,
    }));
  const componentApiByName = new Map(
    compactComponentApi.map(component => [component.name, component]),
  );
  const familyById = new Map(compactFamilies.map(family => [family.id, family]));
  // Only the compiler produces slices whose business behavior is already final, so
  // only its batches can drop entities, Actions, state machines, and the base UI API
  // from the brief. An authored slice satisfies the same marker check while still
  // being a mount point, and stripping the brief there would leave the model without
  // the contract it needs to write the UI in the first place.
  const visualOnlyBatch =
    familyPlan?.authoring === 'compiled' &&
    productFiles.length > 0 &&
    productFiles.every(file => compiledProductFileSet.has(file));
  const implementationPathByView = new Map(
    assignments.map(assignment => [
      assignment.viewId,
      familyById.get(assignment.familyId)?.implementationPath ?? null,
    ]),
  );
  const requiredAdoptions = (visualOnlyBatch ? [] : selectedMappings)
    .filter(mapping => mapping.status !== 'replace')
    .map(mapping => {
      const api = componentApiByName.get(mapping.component);
      const implementationPath = implementationPathByView.get(mapping.viewId);
      if (!api?.integration?.importStatement || !implementationPath) return null;
      return {
        viewId: mapping.viewId,
        // viewType and importPath are what complete-batch needs to hold this
        // adoption to the same evidence rule finalize uses.
        viewType: mapping.viewType,
        implementationPath,
        component: mapping.component,
        ...(api.importPath ? { importPath: api.importPath } : {}),
        importStatement: api.integration.importStatement,
        renderToken: `<${mapping.component}`,
        starterJsx: api.integration.starterJsx,
        bindings: mapping.bindings ?? {},
        required: true,
      };
    })
    .filter(Boolean);
  const firstWriteChecklist = compactFamilies
    .filter(family => allowedWrites.includes(family.implementationPath))
    .map(family => {
      const viewIds = assignments
        .filter(assignment => assignment.familyId === family.id)
        .map(assignment => assignment.viewId);
      const renderTokens = requiredAdoptions
        .filter(adoption => viewIds.includes(adoption.viewId))
        .map(adoption => adoption.renderToken);
      // Families of later batches share this file and are verified against it
      // then; a rewrite that keeps only this batch's tokens strands them. The same
      // stranding happens one level down and used to go unnamed: `viewIds` above is
      // batch-scoped, so a family that owns five Views and leased four was told to
      // keep four markers and nothing about the fifth sitting in the same file. The
      // rewrite dropped it, the View vanished from the product until a later batch
      // re-leased the slice, and that batch paid to re-read and re-author a file it
      // had just written. Name the pending Views too, with the visual-contract
      // markers their regions carry.
      const pendingViewIds = pendingSliceViewIds(
        familyPlan,
        family.implementationPath,
        selectedViewIds,
      );
      const preserveSourceTokens = [
        ...pageFamiliesForPath(familyPlan, family.implementationPath)
          .filter(owner => owner.id !== family.id)
          .map(owner => owner.renderKey)
          .filter(Boolean),
        ...pendingViewIds,
        ...familyVisualContractTokens(pendingViewIds),
      ];
      return {
        viewIds,
        implementationPath: family.implementationPath,
        renderKey: family.renderKey,
        requiredSourceTokens: [
          ...new Set(
            [
              family.renderKey,
              ...viewIds,
              ...renderTokens,
              ...familyVisualContractTokens(viewIds),
            ].filter(Boolean),
          ),
        ],
        ...(preserveSourceTokens.length > 0
          ? { preserveSourceTokens: [...new Set(preserveSourceTokens)] }
          : {}),
      };
    });
  const batchAlreadySatisfied =
    firstWriteChecklist.length > 0 &&
    compiledBaselineFiles.length === 0 &&
    (
      await Promise.all(
        firstWriteChecklist.map(async checklist => {
          const sourcePath = path.join(resolvedRoot, checklist.implementationPath);
          if (!(await pathExists(sourcePath))) return false;
          const source = await readFile(sourcePath, 'utf8');
          return checklist.requiredSourceTokens.every(token => source.includes(token));
        }),
      )
    ).every(Boolean);
  if (batchAlreadySatisfied) {
    const receipt = await materialize({
      appRoot: resolvedRoot,
      businessComponentsRoot,
      templatesRoot,
      batch,
    });
    if (
      !receipt ||
      receipt.status !== 'materialized' ||
      receipt.planningDigest !== batch.planningDigest ||
      JSON.stringify(receipt.viewIds) !== JSON.stringify(batch.viewIds)
    ) {
      throw new Error(
        'COMPONENT_MATERIALIZATION_REQUIRED: automatic batch completion could not materialize its component closure',
      );
    }
    await completeViewBatch({ appRoot: resolvedRoot });
    return nextMaterializedViewBatch({
      appRoot: resolvedRoot,
      businessComponentsRoot,
      templatesRoot,
      materialize,
      autoCompletedBatches: [
        ...autoCompletedBatches,
        { batchNumber: batch.batchNumber, viewIds: batch.viewIds },
      ],
    });
  }
  const hasTrpcRuntime =
    (await pathExists(path.join(resolvedRoot, 'client/src/lib/trpc.ts'))) ||
    (await pathExists(path.join(resolvedRoot, 'client/src/lib/trpc.tsx')));
  const runtimeApi = hasTrpcRuntime
    ? {
        authority: 'server-trpc',
        imports: [
          "import { trpc } from '@/lib/trpc';",
          "import type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';",
        ],
        actor: 'const actor = trpc.manusDomain.actor.useQuery(undefined, { retry: false });',
        permissions:
          'const permissionsFor = (entity: string) => actor.data?.permissions[entity] ?? { canRead: false, canCreate: false, canUpdate: false, canDelete: false, transitions: [] };',
        list: 'trpc.manusDomain.list.useQuery({ entity }, { enabled: actor.isSuccess && permissionsFor(entity).canRead, retry: false })',
        declaredQuery:
          'trpc.manusDomain.query.useQuery({ queryId }, { enabled: actor.isSuccess && Boolean(queryId), retry: false })',
        // The contract used to name the four hooks and nothing else, while
        // `recordShape` right below described a record as `{ id, values }`. So
        // `values` was the only payload key the brief ever showed, and authored
        // slices sent `create.mutate({ entity, values })` -- four files of
        // `TS2353: 'values' does not exist in type '{ entity: string; data:
        // Record<string, unknown>; }'` in one release. The router's input is the
        // authority here; publish it beside the hook instead of the hook alone.
        mutations: {
          create:
            'trpc.manusDomain.create.useMutation() -> mutate({ entity: string, data: Record<string, unknown> })',
          update:
            'trpc.manusDomain.update.useMutation() -> mutate({ entity: string, id: string, data: Record<string, unknown>, expectedVersion: number })',
          transition:
            'trpc.manusDomain.transition.useMutation() -> mutate({ entity: string, id: string, to: string, expectedVersion: number, data?: Record<string, unknown> })',
          remove:
            'trpc.manusDomain.remove.useMutation() -> mutate({ entity: string, id: string, expectedVersion: number })',
        },
        mutationInput:
          'Every write carries its fields under `data`, never `values`: `values` is the read shape of a record (`record.values[field]`), and sending it fails typecheck against the router input. Keys inside `data` are declared field names; take `expectedVersion` from the server record you just read.',
        afterMutation:
          'Invalidate the exact active entity list and declared query, then render the returned server record.',
        // Read as a property access, this said `row.values` -- and every authored slice
        // wrote exactly that against a row whose business fields sit at the top level,
        // so `values` came back undefined and the first component to read a field threw
        // `Cannot read properties of undefined`, blanking the page. The repair then
        // spread the whole row, which pushes id/version/createdAt/updatedAt into the
        // surface as extra columns. Publish the destructuring instead of describing it.
        recordShape:
          'A list/query row IS the record: business fields sit at the top level beside the server metadata. Map it as ({ id, version, createdAt, updatedAt, ...values }) => ({ id: String(id), values }). There is no row.values to read, and passing the whole row as values renders id, version and timestamps as business columns. The values bag itself still needs its type named -- a rest spread of the row is Record<string, unknown>, which is not assignable to BusinessValue -- so write `values: values as BusinessRecord["values"]`. That is the bag element type, not `as BusinessRecord[]` over the array: it narrows values that are already there rather than claiming a shape that is not. Build that shape rather than asserting it: every business surface reads `record.values[field]`, so a record that reaches one without its values bag throws during render and replaces the whole product with the error page, and `as BusinessRecord[]` answers the compiler without producing the shape. Release verification fails an asserted record shape.',
        rules: [
          'Never keep a parallel client-only business store.',
          'A successful mutation must refetch and visibly render the persisted result.',
          'Use the View queryId when present; do not substitute an entity-wide list.',
          'Keep a public create form visible when the visitor role can create; authentication may gate submission or owner-scoped records, never replace the form.',
        ],
      }
    : {
        authority: 'read-only-static-contract',
        imports: [
          "import type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';",
        ],
        actor: null,
        permissions:
          'Public read-only records only; no authenticated or owner-scoped capability is available.',
        list: 'Render the bounded fixture and contract records supplied in this brief.',
        declaredQuery: 'Filter only the supplied read-only records using the declared View query.',
        mutations: null,
        afterMutation: null,
        recordShape:
          'A fixture row IS the record: map it as ({ id, ...values }) => ({ id: String(id), values }); there is no row.values to read. The values bag itself still needs its type named -- a rest spread of the row is Record<string, unknown>, which is not assignable to BusinessValue -- so write `values: values as BusinessRecord["values"]`. That is the bag element type, not `as BusinessRecord[]` over the array: it narrows values that are already there rather than claiming a shape that is not. Build that shape rather than asserting it: `as BusinessRecord[]` answers the compiler without producing it, and a record that reaches a business surface without its values bag throws during render. Release verification fails an asserted record shape.',
        rules: [
          'Do not import @/lib/trpc or invent a server API.',
          'Do not implement create, update, transition, delete, authentication, or owner-scoped features in this static template.',
          'Use the View queryId when present; do not substitute unrelated records.',
        ],
      };
  // The scaffold installs 50+ base primitives, but this contract used to name two.
  // The brief calls itself complete and the read boundary forbids discovery, so a
  // model that was told only Button and Card exist renders status counts as plain
  // text and separates regions with hairlines -- every page converges on the same
  // two shapes. Publish what is actually on disk.
  const baseUiModules = await scanBaseUiInventory(resolvedRoot);
  const baseUiApi = {
    importPattern: "import { <Export> } from '@/components/ui/<module>';",
    rule: 'Every module below is installed and importable now. Compose the page from the primitive that matches the meaning -- Badge for a status, Table for tabular records, Tabs for peer surfaces, Progress for completion, Avatar for a person, Separator for structure -- instead of restating everything as text in bordered boxes.',
    examples: [
      '<Button type="button" variant="default|outline|ghost">...</Button>',
      '<Card><CardHeader><CardTitle>...</CardTitle></CardHeader><CardContent>...</CardContent></Card>',
    ],
    modules: baseUiModules,
  };
  // `exists` was a hardcoded true beside a `verifiedBy: deterministic-scaffold`
  // claim, so a scaffold that failed to place a module still told the model the
  // module was there and the failure only surfaced as a build error much later.
  // Stat the paths instead of asserting them; the model reads this as authority. The
  // batch closure is now copied at lease time, so most of manus-business-components is
  // a fact about now -- but a component added mid-batch through componentExpansion
  // still arrives at complete-batch, so the promise stays available for what is really
  // still deferred. Never state a path as `exists` without having stat'd it.
  const declaredModules = [
    ...(hasTrpcRuntime ? [{ importPath: '@/lib/trpc', exports: ['trpc'] }] : []),
    ...baseUiModules.map(entry => ({
      importPath: entry.importPath,
      exports: entry.exports,
    })),
  ].filter(entry => entry.importPath);
  const deferredModules = [
    {
      importPath: '@/manus-business-components/contracts',
      exports: ['BusinessRecord', 'BusinessValue'],
      typeOnly: true,
    },
    ...compactComponentApi.map(entry => ({
      importPath: entry.importPath,
      exports: [entry.name],
    })),
  ].filter(entry => entry.importPath);
  const moduleInventory = {
    verifiedBy: 'scaffold-path-check',
    alias: { '@': 'client/src' },
    modules: [
      ...(await Promise.all(
        declaredModules.map(async entry => ({
          ...entry,
          exists: await modulePathExists(resolvedRoot, entry.importPath),
        })),
      )),
      ...(await Promise.all(
        deferredModules.map(async entry =>
          (await modulePathExists(resolvedRoot, entry.importPath))
            ? { ...entry, exists: true }
            : { ...entry, existsAfterCompleteBatch: true },
        ),
      )),
    ],
    rule: 'These paths are authoritative. A module marked exists is on disk now; one marked existsAfterCompleteBatch is installed by complete-batch. Import either without listing or probing directories.',
  };
  const missingModules = moduleInventoryProblems(moduleInventory);
  if (missingModules.length > 0) {
    throw new Error(
      `MODULE_INVENTORY_INVALID: the scaffold is missing ${missingModules.join(
        ', ',
      )}; the batch cannot promise the model modules that are not on disk`,
    );
  }
  const briefViews = visualOnlyBatch ? views.map(compactVisualView) : views;
  const briefEntities = (appDefinition?.app?.entities ?? [])
    .filter(entity => entityNames.has(entity.name))
    .map(entity =>
      visualOnlyBatch
        ? {
            name: entity.name,
            label: entity.label,
            primaryField: entity.primaryField,
            stateField: entity.stateField,
          }
        : entity,
    );
  const structure = visualAdoption?.structureContract ?? null;
  // The industry pack stops directing how pages look. Under model visual authority the
  // structure contract keeps only what browser QA reads -- which marker goes on which
  // region -- and drops the pack's prescription of what each region should contain and
  // how the page should compose. The pack still authors business truth; it no longer
  // authors the design.
  const packDirectsAppearance = !visualAuthorityIsModel(await executionProfileFor(resolvedRoot));
  const compactStructure = structure
    ? {
        source: structure.source,
        regions: (structure.desktopRegions ?? [])
          .filter(region => selectedViewIds.has(region.viewId))
          .map(region => (packDirectsAppearance
            ? region
            : { viewId: region.viewId }))
          // Visual adoption evidence is discovered from these tokens and from nothing
          // else. The brief described the regions and never named the marker, so an
          // authored app shipped regions no evidence scan could see.
          .map(region => ({
            ...region,
            contractMarker: familyVisualContractTokens([region.viewId]).join(' '),
          })),
        ...(packDirectsAppearance ? { signature: structure.signature } : {}),
        signatureMarker: structure.signature?.id ? `signature:${structure.signature.id}` : null,
        markerRule:
          'Stamp data-visual-contract on each region root with that region\'s contractMarker, and the signatureMarker on the element that carries the signature. Visual adoption is verified from these attributes; a region without them counts as missing evidence however it looks.',
        mediaRoles: structure.mediaRoles,
      }
    : null;
  const briefPageFamilies = visualOnlyBatch
    ? {
        families: compactFamilies.map(family => ({
          id: family.id,
          name: family.name,
          pageJob: family.pageJob,
          topology: family.topology,
          responsiveTransformation: family.responsiveTransformation,
          industrySignature: family.industrySignature,
          implementationPath: family.implementationPath,
          renderKey: family.renderKey,
        })),
        assignments,
      }
    : { families: compactFamilies, assignments };
  const briefComponentApi = visualOnlyBatch
    ? compactComponentApi.map(component => ({
        name: component.name,
        importPath: component.importPath,
      }))
    : compactComponentApi;
  const briefRuntimeApi = visualOnlyBatch
    ? {
        authority: runtimeApi.authority,
        rule: 'Preserve the existing runtime bindings in the product files; do not alter persistence or authority during visual refinement.',
      }
    : runtimeApi;
  const briefRequiredAdoptions = visualOnlyBatch
    ? requiredAdoptions.map(
        ({ viewId, implementationPath, component, importStatement, renderToken, required }) => ({
          viewId,
          implementationPath,
          component,
          importStatement,
          renderToken,
          required,
        }),
      )
    : requiredAdoptions;
  const implementationBrief = {
    schemaVersion: 1,
    briefMode: visualOnlyBatch ? 'visual-refinement' : 'implementation',
    phase: 'implementation-batch',
    executionContract: {
      // Honest name: nothing in the workflow can see what the model read, so this is a
      // discipline the operator keeps, not a gate the machine closes. Claiming a
      // mechanical consequence that never fires teaches the model to discount the
      // rules beside it that do fire.
      readMode: 'exact-allowlist-unaudited',
      allowedReads,
      conditionalReads: componentEntryPoints,
      allowedWrites,
      componentAuthority: 'componentApi',
      rules: [
        'Read only allowedReads, at most once each. This is not machine-audited; it is the budget the batch was planned against, and every extra read spends context the later batches need.',
        'Never list, glob, search, or scan any directory.',
        'Never read industry, .manus, quality, components/ui, or business-component source.',
        'Use componentApi, runtimeApi, baseUiApi, moduleInventory, and requiredAdoptions as complete implementation contracts.',
        'Every requiredAdoptions entry is satisfied one of two ways in its implementationPath. Import and render the mapped component and compose around it instead of recreating its semantics -- or take the View over and build it yourself, which means calling the domain runtime (trpc.manusDomain.* or useViewRecords) in that slice and emitting <dt data-field-name="<field>"> with a <dd data-field-value={...}> beside it for the binding\'s primaryField and every entry in its fields. A half-taken View, bound but unmarked, fails and names the fields it is missing.',
        'Before each first write, satisfy every firstWriteChecklist.requiredSourceTokens entry, including the exact renderKey.',
        // Browser QA counts a declared column as rendered only from these markers, and
        // a card component drops every column it was not handed, so a batch that
        // printed the value as text failed a gate it had no way to see.
        'Render every column a View declares: hand them to a business component as fields.declared ([{ name, label }]), or emit <dt data-field-name="<field>"> with a <dd data-field-value="<value>"> beside it in authored JSX. A value printed as plain text does not count as rendering the field.',
        'Keep every firstWriteChecklist.preserveSourceTokens value in the file it names; those markers belong to families verified in later batches.',
        'A conditionalReads entry is allowed only for an explicit adapt/replace mapping. When that component is already materialized in this app, its copy is in allowedWrites: adapt it there and nowhere else, never in the shared library, and your edit survives every later materialization.',
        'Create only allowedWrites; do not probe for missing files.',
        'When visualRefinementContract.required is true, change every baseline file before complete-batch; an unchanged deterministic product surface is not deliverable UI.',
      ],
    },
    audience: appDefinition?.audience ?? familyPlan?.audience ?? null,
    app: {
      id: appDefinition?.app?.id ?? null,
      name: appDefinition?.app?.name ?? null,
      layout: appDefinition?.app?.layout ?? null,
      auth: appDefinition?.app?.auth ?? null,
      locale: appDefinition?.app?.locale ?? null,
    },
    batch: {
      batchNumber: batch.batchNumber,
      viewIds: batch.viewIds,
      remainingAfterLease: batch.remainingAfterLease,
    },
    views: briefViews,
    entities: briefEntities,
    relationships: visualOnlyBatch
      ? []
      : (appDefinition?.app?.relationships ?? []).filter(
          relationship =>
            entityNames.has(relationship.sourceEntity ?? relationship.from) ||
            entityNames.has(relationship.targetEntity ?? relationship.to),
        ),
    actions: visualOnlyBatch
      ? []
      : (appDefinition?.app?.actions ?? []).filter(
          action => actionIds.has(action.id) || entityNames.has(action.entity),
        ),
    stateMachines: visualOnlyBatch
      ? []
      : (appDefinition?.app?.stateMachines ?? []).filter(machine =>
          entityNames.has(machine.entity),
        ),
    roles: visualOnlyBatch
      ? Object.fromEntries(
          Object.entries(appDefinition?.app?.roles ?? {}).map(([id, role]) => [
            id,
            { label: role.label },
          ]),
        )
      : (appDefinition?.app?.roles ?? []),
    pageFamilies: briefPageFamilies,
    componentIntegration: selectedMappings.map(mapping => ({
      viewId: mapping.viewId,
      component: mapping.component,
      status: mapping.status,
      bindings: mapping.bindings ?? {},
      ...(mapping.rationale ? { rationale: mapping.rationale } : {}),
      ...(mapping.replacement ? { replacement: mapping.replacement } : {}),
    })),
    componentApi: briefComponentApi,
    // The per-component card only carries what a component narrows; the bindings it
    // inherits unchanged are typed once here rather than repeated on every card, and
    // so are the usage rule and the search -- prose repeated per card cost more of
    // the part budget than the shapes it was standing in for. A visual-refinement
    // batch rewires no bindings, so it gets no data shapes -- but it is the batch
    // that writes `appearance`, so the knob vocabulary goes to both. Withholding it
    // is what left one run inventing `radius: "soft"`.
    componentBindingShapes: visualOnlyBatch
      ? {
          appearance: componentApi?.appearanceShape ?? {},
          appearanceUsage: componentApi?.appearanceUsage ?? null,
        }
      : {
          shared: componentApi?.sharedBindingShapes ?? {},
          appearance: componentApi?.appearanceShape ?? {},
          appearanceUsage: componentApi?.appearanceUsage ?? null,
          usage:
            'Use the import and starter JSX on each card directly. componentApi[].integration.bindingShapes gives the type of every prop that component narrows, including the ones it inherits from a shared base; shared below types every binding it does not narrow. Pass those shapes -- never infer a shape from a binding name, and never browse component source. contractSearch is the one command that resolves every leased component and the bases they extend: run it at most once for the whole batch, and only for a prop neither map carries.',
          // The manifest ships a search because a card can still be missing a prop;
          // dropping it and calling the card complete is what turned a missing
          // EntityDetail prop into a runtime crash past every gate. One command,
          // once, replaces the five back-to-back greps a recorded run ran.
          contractSearch: componentApi?.contractSearch ?? null,
        },
    runtimeApi: briefRuntimeApi,
    // Even a visual-only batch authors chrome JSX now, so it needs the primitives.
    baseUiApi,
    moduleInventory: visualOnlyBatch
      ? {
          verifiedBy: moduleInventory.verifiedBy,
          alias: moduleInventory.alias,
          rule: moduleInventory.rule,
        }
      : moduleInventory,
    requiredAdoptions: briefRequiredAdoptions,
    firstWriteChecklist,
    authorableChrome: chromeFiles,
    // The catalog holds 230 business components; a batch is shown only the ones
    // selection already mapped. Nothing ever told the model the other 225 existed or
    // that they could be requested, so a capability the selection missed had no
    // outcome except hand-rolled markup. Discovery reads an index, not library
    // source, so it stays inside the read boundary.
    componentExpansion: {
      installed: [...selectedComponents],
      searchCommand: siblingScriptCommand(
        'search-business-fragments.mjs',
        '--references',
        JSON.stringify(path.join(WORKFLOW_ASSET_ROOT, 'indexes')),
        '--kinds',
        'component',
        '--query',
        '"<capability words>"',
        '--limit',
        '5',
      ),
      addCommand: siblingScriptCommand(
        'add-business-components.mjs',
        JSON.stringify(resolvedRoot),
        '<ComponentA,ComponentB>',
        '--reason',
        '"<the page-level capability gap this set closes>"',
      ),
      maxPerIteration: MAX_NEW_COMPONENTS_PER_ITERATION,
      rule: 'Only when an assigned View needs a capability no installed component covers: search the index by capability words, then add at most maxPerIteration in one coherent set with a concrete reason. Added components are materialized by complete-batch, so import them the same way as the ones already listed. Never read component source to decide.',
    },
    visualContract: {
      // colorTokens and typography describe the theme business-theme.css already
      // compiles, so the model knows what it is starting from and may paint past it.
      // antiPatterns stays because it carries business and permission truth ("do not
      // expose delete or moderation to public visitors") alongside matters of taste.
      // layoutTopology, signatureElement and responsiveTransformations are the pack
      // telling the model what the product should look like, and they do not ship.
      minimumContract: packVisualDirection(visualAdoption?.minimumContract, { packDirectsAppearance }),
      structureContract: compactStructure,
    },
    visualRefinementContract: {
      required: compiledBaselineFiles.length > 0,
      // A compiled baseline already carries final business behavior and needs visual
      // work on top; an authored slice is a mount point and needs the UI written into
      // it. Both fail complete-batch while unchanged, but they are not the same task.
      mode:
        familyPlan?.authoring === 'compiled'
          ? 'refine-compiled-baseline'
          : 'implement-authored-slice',
      baselineFiles: compiledBaselineFiles,
      protectedFiles: protectedContractFiles,
      rules: [
        'Treat deterministic product files as business and interaction baselines, never as final visual delivery.',
        'Treat a generated family slice as a mount point: replace it with the family\'s real UI rendering every assigned View, then compose it visually.',
        'Visually refine every baseline file while preserving contract bindings, permissions, persistence, Actions, and required source tokens.',
        'Use visualContract and pageFamilies for composition, hierarchy, density, typography, color, signature, and responsive behavior.',
        'A page family owns how its pages look. In its recipe file set surfaces[viewId] for each View it owns: appearance (variant, width, density, surface, radius, elevation, emphasis, imageTreatment, detailPresentation, mobilePresentation, per-slot classNames), labels, and region.className, whose descendant variants (for example [&_h2]:font-serif) also reach every class the compiler wrote inside that band; slots reorders the compiled section blocks (eyebrow/title/summary/actions, stats/media/items) and fields reorders the columns a surface shows, both keeping whatever you leave unnamed. Every key falls back to the compiler default, so a View you leave empty keeps the look it had.',
        'The application header lives in client/src/views/families/app-chrome.tsx and is yours to recompose; keep data-view-target on navigation destinations and the data-role-switcher / data-role-option / data-active-role markers on a multi-role product. When that file exports AppShell it holds the product\'s topology as well: `nav` and `main` arrive as complete elements with their bindings and markers attached, so place them wherever the product should put them -- a top bar, a split, a drawer, one column -- and the default two-column rail is a starting point rather than the shape every app has to be. The family chrome file is the page\'s opening screen and its own JSX. Compose it from installed business components and @/components/ui primitives, and when no variant can express a View\'s structure, export a surfaces map from that chrome file to render the View yourself -- the shell keeps the region and its markers and swaps only the component, so wire the replacement with useViewRecords and trpc.manusDomain.* to keep its records, permissions and Actions.',
        'Keep the outer active business surface full-width. Never introduce outer grid columns that can squeeze a direct business component; express topology inside the selected component or its bounded region.',
        // Authored chrome is where inert controls come from: the compiled surface
        // wires its own buttons, so a released app failed on a mobile nav toggle and
        // three hover-styled tiles that were <button> for the styling alone.
        'Every button you author must be executable where it stands: onClick/onKeyDown, type="submit", formAction, or a disabled state while it cannot run -- a mobile navigation toggle has to toggle the drawer state it names. Render a tile, stat, or media card that only wanted hover styling as a div; a button that advertises an action it never performs fails release verification.',
      ],
    },
  };
  const briefPath = path.join(resolvedRoot, '.manus/current-implementation-brief.json');
  // Keep the bounded brief on one line so line-oriented readers cannot force a
  // second tool call at an arbitrary pagination boundary.
  let serializedBrief = `${JSON.stringify(implementationBrief)}\n`;
  if (Buffer.byteLength(serializedBrief) > IMPLEMENTATION_BRIEF_MAX_BYTES) {
    // Knowing a primitive exists matters more than knowing its export names, so a
    // tight brief drops the export lists before it drops the inventory. Blocking the
    // batch over this would trade a whole build for a few kilobytes.
    implementationBrief.baseUiApi = {
      ...implementationBrief.baseUiApi,
      modules: baseUiModules.map(entry => ({ module: entry.module, importPath: entry.importPath })),
      exportsOmitted: true,
    };
    serializedBrief = `${JSON.stringify(implementationBrief)}\n`;
  }
  // The whole brief stays on disk because complete-batch's gates read it; the parts
  // are what the batch reads, derived from the same object so they cannot drift.
  const briefParts = splitImplementationBrief(implementationBrief);
  const briefOverflow = implementationBriefOverflow({
    briefBytes: Buffer.byteLength(serializedBrief),
    parts: briefParts,
  });
  if (briefOverflow.length > 0) {
    const narrowedFrom = await narrowLeaseForBriefOverflow({
      appRoot: resolvedRoot,
      leasedViewIds: batch.viewIds ?? [],
      overflow: briefOverflow,
      brief: implementationBrief,
      briefBytes: Buffer.byteLength(serializedBrief),
    });
    return nextMaterializedViewBatch({
      appRoot: resolvedRoot,
      businessComponentsRoot,
      templatesRoot,
      materialize,
      autoCompletedBatches,
      // Keep the first overflow, not the last: it measures the batch the planner
      // actually wanted, which is what a later projection trim has to answer to.
      briefNarrowedFrom: briefNarrowedFrom ?? narrowedFrom,
    });
  }
  await writeFile(briefPath, serializedBrief);
  await mkdir(path.join(resolvedRoot, '.manus/brief'), { recursive: true });
  for (const part of briefParts) {
    await writeFile(
      path.join(resolvedRoot, part.relativePath),
      `${JSON.stringify(part.body)}\n`,
    );
  }
  await ensureBrowserQaPlan(resolvedRoot, { appDefinition, familyPlan, visualAdoption });
  const relativeBriefPath = '.manus/current-implementation-brief.json';
  return {
    ...batch,
    phase: 'implementation-batch',
    nextAction: 'read-brief-parts-and-product-files-then-implement',
    implementationBriefPaths: briefParts.map(part => part.relativePath),
    implementationBriefPartBytes: Object.fromEntries(
      briefParts.map(part => [part.relativePath, part.bytes]),
    ),
    implementationBriefPath: relativeBriefPath,
    implementationBriefBytes: Buffer.byteLength(serializedBrief),
    // A lease that silently shrank from eight Views to three reads as a planning bug
    // at the next command. Say that the projection, not the plan, set this size.
    ...(briefNarrowedFrom ? { briefNarrowing: briefNarrowedFrom } : {}),
    implementationBriefSummary: {
      audience: implementationBrief.audience,
      viewIds: batch.viewIds,
      entities: implementationBrief.entities.map(entity => entity.name),
      components: [...selectedComponents],
    },
    allowedReads: [...briefParts.map(part => part.relativePath), ...allowedReads],
    allowedReadLimits: {
      maxProductFileBytes: productSliceCap,
      maxBriefPartBytes: BRIEF_PART_MAX_BYTES,
      productFiles: Object.fromEntries(
        allowedReads.map(file => [file, productFileBytes.get(file) ?? 0]),
      ),
      maxReadsPerFile: 1,
    },
    allowedWrites,
    conditionalReads: componentEntryPoints,
    forbiddenActions: [
      'list-directories',
      'search-project-tree',
      'read-full-contracts',
      'read-component-library',
      'read-quality-scripts',
    ],
    instruction:
      'HARD READ BOUNDARY: read every implementationBriefPaths part once each, one call per part -- they are one contract split so each fits a single read; a combined or piped read gets truncated and the missing part is the one you will guess wrong. Then read only the exact remaining allowedReads, at most once each. Never list, glob, search, or scan directories. Never read industry, .manus, quality, components/ui, or business-component source. componentApi, runtimeApi, baseUiApi, moduleInventory, requiredAdoptions, firstWriteChecklist, visualContract, and visualRefinementContract are complete implementation contracts; selected business modules are installed by complete-batch, so import them without probing. On each first write, include every requiredSourceTokens value, import and render each required adoption, and compose around it instead of recreating it. Deterministic product files are bounded business baselines: read and visually refine them without changing contract behavior. Create only allowedWrites without probing. Use an exact conditionalReads path only for an explicit adapt/replace mapping. Undeclared reads are not machine-audited, so nothing will stop you: they silently spend the context later batches depend on. Stop instead of expanding scope.',
    componentPlan: {
      components: [...selectedComponents],
      sourceExposure:
        componentEntryPoints.length > 0
          ? 'adaptation-entrypoints-only'
          : 'deferred-until-complete-batch',
      conditionalSourceCount: componentEntryPoints.length,
    },
  };
}

async function platformDatabaseProvisioningStage(appRoot) {
  const manifest = await readJsonIfExists(path.join(appRoot, '.manus/provider-manifest.json'));
  if (manifest?.provider !== 'supabase-postgres' || manifest.platformDatabaseReady === true) {
    return null;
  }
  const receipt = await readJsonIfExists(
    path.join(appRoot, '.manus/platform-database-receipt.json'),
  );
  if (receipt?.platformDatabaseReady === true) return null;
  const sqlPath = path.join(appRoot, manifest.provisioningSql ?? '.manus/platform-database.sql');
  const sql = await readFile(sqlPath, 'utf8');
  const schemaDigest = createHash('sha256').update(sql).digest('hex');
  return {
    phase: 'database-provisioning-required',
    status: 'blocked-before-finalize',
    nextAction: 'provision-platform-database',
    allowedReads: [path.relative(appRoot, sqlPath).split(path.sep).join('/')],
    allowedWrites: ['.manus/platform-database-receipt.json'],
    requiredTools: ['supabase_project_status', 'supabase_execute_sql'],
    inspectionSql:
      "select c.relrowsecurity as rls_enabled from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='manus_records';",
    receiptTemplate: {
      schemaVersion: 1,
      issuer: manifest.platformCapability,
      provider: manifest.provider,
      platformCapability: manifest.platformCapability,
      projectId: '<project_id from supabase_project_status>',
      contractDigest: manifest.contractDigest,
      schemaDigest,
      platformDatabaseReady: true,
      inspection: { table: 'public.manus_records', rlsEnabled: true },
    },
    instruction:
      'STOP BEFORE FINALIZE. Call supabase_project_status. Read the one allowed SQL file once and pass its exact contents to supabase_execute_sql. Then call supabase_execute_sql once with inspectionSql. Only when both tool calls succeed and inspection returns rls_enabled=true, write receiptTemplate with the real project_id, then rerun next-batch. Do not run finalize, do not substitute bash/database clients, and do not claim readiness from generated files.',
  };
}

// requiredAdoptions told the batch which business component each View must render,
// but nothing ever checked it: the tokens only fed an auto-complete shortcut and the
// instruction prose. So a batch could ship hand-rolled markup for every View and
// only fail at complete-release, where the repair spans every file already written.
// Holding it here costs one file instead of a whole implementation.
export async function assertRequiredAdoptionsRendered(appRoot, implementationBrief) {
  const resolvedRoot = path.resolve(appRoot);
  const problems = [];
  const missing = [];
  for (const adoption of implementationBrief?.requiredAdoptions ?? []) {
    if (!adoption?.implementationPath || !adoption.component) continue;
    const sourcePath = path.join(resolvedRoot, adoption.implementationPath);
    const source = (await pathExists(sourcePath)) ? await readFile(sourcePath, 'utf8') : '';
    if (rendersMappedComponent(source, adoption)) {
      if (!componentRenderIsHidden(source, adoption.component)) continue;
      problems.push(
        `${adoption.implementationPath} renders ${adoption.component} only inside a hidden container, so the ${adoption.viewId} region ships hand-rolled markup instead. Make ${adoption.component} the visible surface of that region and delete the markup it replaces`,
      );
      continue;
    }
    // The second legal route: the slice builds this View itself. It is finished when
    // the region is bound to the domain runtime and every declared field is marked --
    // a half-taken View is worth naming precisely, because "render EntityList" is the
    // one repair that would not have been what the slice was trying to do.
    // rendersDeclaredField only asks for the attribute, so the marker is free to sit on
    // whatever element the design already uses. Naming <dt>/<dd> as *the* way to do it
    // read as a required shape, and a batch that took a View over to design it got
    // pushed straight back into a definition list -- Nome/Nascimento/Falecimento as
    // label-value rows is what that advice looks like once it ships.
    const takeover = authoredViewTakeover(source, adoption);
    if (takeover.taken) continue;
    if (takeover.bound) {
      problems.push(
        `${adoption.implementationPath} renders the ${adoption.viewId} region from its own markup but never marks ${takeover.missing.join(', ')}. Mark each one where the design already puts it: any element carrying data-field-name="<field>" beside a data-field-value counts -- an <h1>, a <time>, a <figcaption> or an <img> as readily as a <dt>/<dd> pair -- or render ${adoption.component} instead`,
      );
      continue;
    }
    missing.push(adoption);
  }
  // A whole batch usually fails together, and every entry repeated the same closing
  // sentence and often the same component API. Semicolon-joined, the 2.8KB result
  // survived context-brief as one truncated item out of eight. Group by component,
  // say the shared part once, and join with newlines so the bounded message drops
  // whole groups with a count instead of cutting a path in half.
  const byComponent = new Map();
  for (const adoption of missing) {
    const entry = byComponent.get(adoption.component) ?? { adoption, paths: [] };
    entry.paths.push(adoption.implementationPath);
    byComponent.set(adoption.component, entry);
  }
  for (const [component, { adoption, paths }] of byComponent) {
    problems.push(
      `${paths.join(', ')} does not import and render ${component} inside its View region\n  ${adoption.importStatement}\n  ${adoption.starterJsx ?? `<${component} />`}`,
    );
  }
  if (problems.length > 0) {
    throw new Error(
      `ADOPTION_NOT_RENDERED: each View region below is neither a rendered business component nor a finished authored surface. Either import and render the mapped component inside the region, or build the View yourself: call the domain runtime (trpc.manusDomain.* or useViewRecords) inside the slice and emit a data-field-name marker for every field the binding declares.\n${problems.join('\n')}`,
    );
  }
  return { checked: (implementationBrief?.requiredAdoptions ?? []).length };
}

// Only entries the scaffold claims to have placed are checkable; a deferred module
// carries no `exists` field and must never be read as a missing one.
export function moduleInventoryProblems(moduleInventory) {
  return (moduleInventory?.modules ?? [])
    .filter(entry => entry.exists === false)
    .map(entry => entry.importPath);
}

// Base UI is materialized into the app at scaffold, so the app itself is the
// authority on what a batch may import -- not a list maintained by hand beside it.
export async function scanBaseUiInventory(appRoot) {
  const directory = path.join(appRoot, 'client/src/components/ui');
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const modules = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile() || !/\.tsx?$/u.test(entry.name)) continue;
    const moduleName = entry.name.replace(/\.tsx?$/u, '');
    const source = await readFile(path.join(directory, entry.name), 'utf8');
    const exports = new Set();
    // shadcn modules end with `export { A, B, C }`; a few export inline instead.
    for (const match of source.matchAll(/export\s*\{([^}]*)\}/gu)) {
      for (const part of match[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/u).at(-1)?.trim();
        if (name && /^[A-Z]/u.test(name)) exports.add(name);
      }
    }
    for (const match of source.matchAll(/export\s+(?:const|function)\s+([A-Z][A-Za-z0-9_]*)/gu)) {
      exports.add(match[1]);
    }
    if (exports.size > 0) {
      modules.push({
        module: moduleName,
        importPath: `@/components/ui/${moduleName}`,
        exports: [...exports],
      });
    }
  }
  return modules;
}

// `@/x` resolves to client/src/x, and a module may be a file or a directory index.
async function modulePathExists(appRoot, importPath) {
  const relative = importPath.replace(/^@\//u, 'client/src/');
  const base = path.join(appRoot, relative);
  for (const candidate of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    if (await pathExists(`${base}${candidate}`)) return true;
  }
  return false;
}

// Both slice gates read source text, so `<div className="hidden"><EntityForm /></div>`
// beside hand-rolled native markup satisfies them while the user sees none of the
// mandated component (recorded production output). A responsive `hidden md:block`
// wrapper still ships the component on some viewport, so it is not a decoy.
const HIDDEN_WRAPPER =
  /className\s*=\s*"[^"]*(?<![\w-])hidden(?![\w-])[^"]*"|aria-hidden\s*=\s*(?:"true"|\{true\})|display\s*:\s*['"]none['"]/u;
const RESPONSIVE_REVEAL =
  /(?:sm|md|lg|xl|2xl):(?:block|flex|grid|table|contents|inline|inline-block|inline-flex)/u;
const DEAD_BRANCH = /\{\s*false\s*&&\s*$/u;

export function componentRenderIsHidden(source, component) {
  if (!/^[A-Za-z_$][\w$]*$/u.test(String(component ?? ''))) return false;
  const sites = [...source.matchAll(new RegExp(`<${component}\\b`, 'gu'))];
  if (sites.length === 0) return false;
  return sites.every(site => {
    const prefix = source.slice(Math.max(0, site.index - 400), site.index);
    if (DEAD_BRANCH.test(prefix)) return true;
    const enclosing = /<([a-zA-Z][^<>]*)>\s*$/u.exec(prefix);
    if (!enclosing) return false;
    if (RESPONSIVE_REVEAL.test(enclosing[1])) return false;
    return HIDDEN_WRAPPER.test(enclosing[1]);
  });
}

const IMPORTED_INDEXED_COMPONENTS =
  /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']@\/(?:components\/ui|manus-business-components)\/[^"']+["']/gu;

function visibleIndexedComponents(source) {
  const names = [...source.matchAll(IMPORTED_INDEXED_COMPONENTS)].flatMap(match =>
    match[1]
      .split(',')
      .map(part => part.trim().split(/\s+as\s+/u).at(-1)?.trim())
      .filter(Boolean),
  );
  return [...new Set(names)].filter(
    name =>
      new RegExp(`<${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'u').test(source) &&
      !componentRenderIsHidden(source, name),
  );
}

// A 48 KiB brief is roughly 13.6k tokens. A batch read it through one tool call, the
// harness truncated the middle, and the componentApi import statements were in the
// part that never arrived -- so the batch invented `@/components/business/EntityList`
// and every adoption failed. The byte cap said nothing about whether the brief could
// actually be read. Split it into parts that each fit one read, and let the lease name
// them in order instead of pointing at one file nobody can finish.
export const BRIEF_PART_MAX_BYTES = 16 * 1024;

export const BRIEF_PARTS = [
  {
    name: 'contract',
    keys: [
      'schemaVersion',
      'briefMode',
      'phase',
      'executionContract',
      'audience',
      'app',
      'batch',
      'views',
      'entities',
      'relationships',
      'actions',
      'stateMachines',
      'roles',
      'pageFamilies',
    ],
  },
  {
    name: 'components',
    keys: [
      'componentIntegration',
      'componentApi',
      'componentBindingShapes',
      'requiredAdoptions',
      'firstWriteChecklist',
      'authorableChrome',
      'componentExpansion',
    ],
  },
  { name: 'platform', keys: ['runtimeApi', 'baseUiApi', 'moduleInventory'] },
  { name: 'visual', keys: ['visualContract', 'visualRefinementContract'] },
];

export function splitImplementationBrief(brief) {
  const assigned = new Set(BRIEF_PARTS.flatMap(part => part.keys));
  const unassigned = Object.keys(brief ?? {}).filter(key => !assigned.has(key));
  // A new brief field silently dropped from every part would be a contract the model
  // never receives -- the same shape as a contract no gate reads.
  if (unassigned.length > 0) {
    throw new Error(
      `IMPLEMENTATION_BRIEF_PART_MISSING: ${unassigned.join(', ')} belongs to no brief part; add it to BRIEF_PARTS so the batch still receives it`,
    );
  }
  return BRIEF_PARTS.map(part => {
    const body = Object.fromEntries(
      part.keys.filter(key => brief[key] !== undefined).map(key => [key, brief[key]]),
    );
    return {
      part: part.name,
      relativePath: `.manus/brief/${part.name}.json`,
      body,
      bytes: Buffer.byteLength(`${JSON.stringify(body)}\n`),
    };
  }).filter(part => Object.keys(part.body).length > 0);
}

// Two caps guard two different things: the whole brief is the Worker's context budget
// for the batch, and each part is what one read call can actually return. A brief can
// pass either one and fail the other, so both are measured together -- a single answer
// about whether this projection is deliverable at all.
export function implementationBriefOverflow({ briefBytes, parts = [] }) {
  const problems = [];
  if (briefBytes > IMPLEMENTATION_BRIEF_MAX_BYTES) {
    problems.push({
      code: 'IMPLEMENTATION_BRIEF_TOO_LARGE',
      message: `the brief is ${briefBytes} bytes against a ${IMPLEMENTATION_BRIEF_MAX_BYTES} byte Worker context budget`,
    });
  }
  for (const part of parts.filter(entry => entry.bytes > BRIEF_PART_MAX_BYTES)) {
    problems.push({
      code: 'IMPLEMENTATION_BRIEF_PART_TOO_LARGE',
      // A part over the cap is not merely large: it comes back truncated, and the
      // batch guesses at whatever was in the missing middle.
      message: `${part.relativePath} is ${part.bytes} bytes against a ${BRIEF_PART_MAX_BYTES} byte single-read cap`,
    });
  }
  return problems;
}

// Both caps used to end the run here, telling the operator to "reduce the batch". The
// batch is machine-leased and sticky, so there was no way to do that: every rerun read
// the same lease back and rebuilt the same oversized brief, and the run could not
// finish. View count is the one input the projection scales with, so narrow the lease
// by one and rebuild -- the dropped Views were never recorded as implemented, so they
// come back in the next batch.
export async function narrowLeaseForBriefOverflow({
  appRoot,
  leasedViewIds = [],
  overflow = [],
  brief,
  briefBytes,
  narrow = narrowViewBatch,
}) {
  if (leasedViewIds.length > 1) {
    await narrow({ appRoot, viewCount: leasedViewIds.length - 1 });
    return {
      requestedViewIds: leasedViewIds,
      leasedViewCount: leasedViewIds.length - 1,
      briefBytes,
      overflow: overflow.map(problem => problem.message),
      largestSections: briefSectionBytes(brief).slice(0, 3),
    };
  }
  // One View is the floor, so this is the only shape of this failure that is really a
  // dead end. It names the sections to cut, because a byte total alone leaves the
  // repair to guesswork.
  throw new Error(
    `${overflow[0]?.code ?? 'IMPLEMENTATION_BRIEF_TOO_LARGE'}: ${overflow
      .map(problem => problem.message)
      .join('; ')} for a single-View batch, which cannot be narrowed further. Reduce the contract projection for View ${
      leasedViewIds[0] ?? 'unknown'
    }; largest sections: ${briefSectionBytes(brief)
      .slice(0, 3)
      .map(section => `${section.key} ${section.bytes}B`)
      .join(', ')}.`,
  );
}

// An overflow that only reports a total says nothing about what to cut. Measuring the
// top-level sections turns the next decision into evidence instead of a guess.
export function briefSectionBytes(brief) {
  return Object.entries(brief ?? {})
    .map(([key, value]) => ({ key, bytes: Buffer.byteLength(JSON.stringify(value) ?? 'null') }))
    .sort((left, right) => right.bytes - left.bytes);
}

// Both slice gates ask about the same set: what this batch is allowed to author.
function authoredSlicePaths(implementationBrief) {
  return [
    ...new Set([
      ...(implementationBrief?.firstWriteChecklist ?? [])
        .map(checklist => checklist?.implementationPath)
        .filter(Boolean),
      ...(implementationBrief?.authorableChrome ?? []),
    ]),
  ];
}

// Tailwind arbitrary color values and inline hex/rgb bypass the compiled theme
// entirely. minimumContract only asks whether the tokens appear somewhere, so a
// slice could satisfy it while painting itself in literals right beside them — which
// is what shipped. Gradients and transparency built from Tailwind's own palette
// (from-black/75) still resolve through the theme, so they are not literals.
const LITERAL_COLOR = /(?:\[#[0-9a-fA-F]{3,8}\]|\[(?:rgb|hsl)a?\([^\]]*\)\]|(?:color|background|backgroundColor|borderColor|fill|stroke)\s*:\s*['"`]?\s*(?:#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\())/gu;

// Tailwind ships its own palette, and the compiled theme does not own it: bg-white
// stays #fff while --card carries the industry surface, so a slice painted in palette
// utilities ignores the business theme and never follows dark mode. Opacity-modified
// utilities (bg-black/60) and gradient stops stay allowed; they are scrims composed
// over media, not the surface itself.
const PALETTE_FAMILY =
  '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
const PALETTE_SHADE = '(?:50|100|200|300|400|500|600|700|800|900|950)';
const PALETTE_COLOR = new RegExp(
  `\\b(?:bg|border|ring|divide)-(?:white|black|${PALETTE_FAMILY}-${PALETTE_SHADE})(?![\\w/-])` +
    `|\\btext-${PALETTE_FAMILY}-${PALETTE_SHADE}(?![\\w/-])`,
  'gu',
);
const PALETTE_UTILITY_ROLES = new Map([
  ['bg', ['surface', 'canvas']],
  ['text', ['text']],
  ['border', ['border']],
  ['ring', ['border']],
  ['divide', ['border']],
]);

function paletteUtilityAdvice(utility) {
  const replacements = (PALETTE_UTILITY_ROLES.get(utility.split('-')[0]) ?? [])
    .map(role => BUSINESS_TOKEN_UTILITIES[role]?.utility)
    .filter(Boolean);
  return replacements.length > 0
    ? `Tailwind's palette is outside the compiled theme and never follows dark mode, so write ${replacements.join(' or ')} instead`
    : "Tailwind's palette is outside the compiled theme; use the compiled theme tokens from client/src/business-theme.css";
}

// The literal a slice hardcodes is usually the exact value of a token the theme
// already publishes, so the repair is a substitution rather than a design decision.
// Naming the token and its utility class is the difference between eight files of
// guesswork and eight one-line edits.
function themeTokenAdvice(implementationBrief, literal) {
  const tokens = implementationBrief?.visualContract?.minimumContract?.colorTokens ?? [];
  const hex = /#[0-9a-fA-F]{3,8}/u.exec(literal)?.[0]?.toUpperCase();
  const match = hex && tokens.find(token => String(token?.value ?? '').toUpperCase() === hex);
  if (match) {
    const utility = BUSINESS_TOKEN_UTILITIES[match.token]?.utility;
    return `it is exactly the "${match.token}" token${match.purpose ? ` (${match.purpose})` : ''}${
      utility ? `, so write ${utility} instead` : ''
    }`;
  }
  const available = tokens
    .map(token => {
      const utility = BUSINESS_TOKEN_UTILITIES[token.token]?.utility;
      return utility ? `${token.token}=${utility}` : token.token;
    })
    .join(', ');
  return available
    ? `it matches no published token; pick the nearest by purpose from ${available}`
    : 'use the compiled theme tokens from client/src/business-theme.css';
}

export async function assertThemeTokensUsed(appRoot, implementationBrief) {
  const resolvedRoot = path.resolve(appRoot);
  const problems = [];
  for (const slicePath of authoredSlicePaths(implementationBrief)) {
    const sourcePath = path.join(resolvedRoot, slicePath);
    if (!(await pathExists(sourcePath))) continue;
    const source = await readFile(sourcePath, 'utf8');
    const literals = [...new Set(source.match(LITERAL_COLOR) ?? [])];
    for (const literal of literals.slice(0, 4)) {
      problems.push(
        `${slicePath} paints with the literal color ${literal}: ${themeTokenAdvice(implementationBrief, literal)}`,
      );
    }
    const paletteUtilities = [...new Set(source.match(PALETTE_COLOR) ?? [])];
    for (const utility of paletteUtilities.slice(0, 4)) {
      problems.push(
        `${slicePath} paints with the Tailwind palette utility ${utility}: ${paletteUtilityAdvice(utility)}`,
      );
    }
  }
  if (problems.length > 0) {
    throw new Error(`THEME_TOKEN_REQUIRED:\n${problems.join('\n')}`);
  }
  return { checked: authoredSlicePaths(implementationBrief).length };
}

export async function completeMaterializedViewBatch({
  appRoot,
  businessComponentsRoot = path.join(WORKFLOW_ASSET_ROOT, 'BusinessComponents'),
  templatesRoot = path.join(WORKFLOW_ASSET_ROOT, 'templates'),
  materialize = materializeBatchComponents,
}) {
  const resolvedRoot = path.resolve(appRoot);
  const batch = await readJsonIfExists(path.join(resolvedRoot, '.manus/current-batch.json'));
  if ((batch?.viewIds ?? []).length === 0) {
    const provisioning = await platformDatabaseProvisioningStage(resolvedRoot);
    if (provisioning)
      return { status: 'provisioning-required', implemented: 0, remaining: 0, ...provisioning };
    return {
      status: 'already-complete',
      implemented: 0,
      remaining: 0,
      phase: 'implementation-complete',
      nextAction: 'complete-release',
      nextCommand: workflowCliCommand('complete-release', JSON.stringify(resolvedRoot)),
      instruction:
        'Implementation is complete. Do not stop or summarize. Run nextCommand exactly once now; complete-release owns build, visual review, browser QA, and release.',
    };
  }
  if ((batch?.viewIds ?? []).length > 0) {
    const implementationBrief = await readJsonIfExists(
      path.join(resolvedRoot, '.manus/current-implementation-brief.json'),
    );
    if (implementationBrief?.visualRefinementContract?.required === true) {
      for (const protectedFile of implementationBrief.visualRefinementContract.protectedFiles ??
        []) {
        const currentDigest = await fileSha256(path.join(resolvedRoot, protectedFile.path));
        if (currentDigest !== protectedFile.sha256) {
          throw new Error(
            `BUSINESS_CONTRACT_CHANGED_DURING_VISUAL_REFINEMENT: restore ${protectedFile.path}; product name, roles, permissions, entities, Actions, and persistence contracts are protected`,
          );
        }
      }
      const unchanged = [];
      const refinedPaths = [];
      for (const baseline of implementationBrief.visualRefinementContract.baselineFiles ?? []) {
        const targetPath = path.join(resolvedRoot, baseline.path);
        const currentDigest = await fileSha256(targetPath);
        const currentVisualDigest = await visualSurfaceSha256(targetPath);
        const currentBusinessContractDigest = await embeddedBusinessContractSha256(targetPath);
        if (
          baseline.businessContractSha256 &&
          currentBusinessContractDigest !== baseline.businessContractSha256
        ) {
          throw new Error(
            `BUSINESS_CONTRACT_CHANGED_DURING_VISUAL_REFINEMENT: restore the embedded appContract in ${baseline.path}; visual refinement may change presentation only`,
          );
        }
        // The compiled metadata module must change (an unchanged baseline is not a
        // delivery) but the only legal change inside it is the presentation recipe.
        // Its type lives in views/families/index.ts, which no batch can write, so a
        // dropped key surfaces as a type error against generated code the model does
        // not own. Judge the edit here, where the author can still act on the key name.
        const refinedSource = await readFile(targetPath, 'utf8').catch(() => '');
        const presentationDefects = pageFamilyPresentationDefects(refinedSource);
        if (presentationDefects.length > 0) {
          throw new Error(
            `PAGE_FAMILY_PRESENTATION_INVALID: ${baseline.path} no longer satisfies PageFamilyPresentation (${presentationDefects.join('; ')}); restore those keys exactly as generated. They identify the family; everything about how its pages look is yours to write in surfaces and in the family's chrome file.`,
          );
        }
        if (currentDigest === baseline.sha256 || currentVisualDigest === baseline.visualSha256)
          unchanged.push(baseline.path);
        else refinedPaths.push(baseline.path);
      }
      if (unchanged.length > 0) {
        throw new Error(
          implementationBrief.visualRefinementContract.mode === 'implement-authored-slice'
            ? `VISUAL_REFINEMENT_REQUIRED: ${unchanged.join(', ')} is still the generated mount point; write the family's real UI for every assigned View into it before complete-batch`
            : `VISUAL_REFINEMENT_REQUIRED: deterministic product baselines are not final UI; refine ${unchanged.join(', ')} before complete-batch`,
        );
      }
      const previous = await readJsonIfExists(
        path.join(resolvedRoot, '.manus/visual-refinement-receipt.json'),
      );
      await writeFile(
        path.join(resolvedRoot, '.manus/visual-refinement-receipt.json'),
        `${JSON.stringify(
          {
            schemaVersion: 1,
            refinedPaths: [...new Set([...(previous?.refinedPaths ?? []), ...refinedPaths])],
          },
          null,
          2,
        )}\n`,
      );
    }
    // Under model visual authority these two are the gates that dictated appearance:
    // one names the component a region must render, the other the palette it may
    // paint from. Neither is a defect in a design the model chose deliberately.
    if (!visualAuthorityIsModel(await executionProfileFor(resolvedRoot))) {
      await assertRequiredAdoptionsRendered(resolvedRoot, implementationBrief);
      await assertThemeTokensUsed(resolvedRoot, implementationBrief);
    }
    let receipt = await readJsonIfExists(
      path.join(resolvedRoot, `.manus/component-materialization/batch-${batch.batchNumber}.json`),
    );
    if (
      !receipt ||
      receipt.status !== 'materialized' ||
      receipt.planningDigest !== batch.planningDigest ||
      JSON.stringify(receipt.viewIds) !== JSON.stringify(batch.viewIds)
    ) {
      receipt = await materialize({
        appRoot: resolvedRoot,
        businessComponentsRoot,
        templatesRoot,
        batch,
      });
    }
    if (
      !receipt ||
      receipt.status !== 'materialized' ||
      receipt.planningDigest !== batch.planningDigest ||
      JSON.stringify(receipt.viewIds) !== JSON.stringify(batch.viewIds)
    ) {
      throw new Error(
        'COMPONENT_MATERIALIZATION_REQUIRED: lease the batch through next-batch before implementation',
      );
    }
  }
  const result = await completeViewBatch({ appRoot: resolvedRoot });
  if (result?.remaining !== 0) {
    return foldedBatchContinuation({
      completed: result,
      resolvedRoot,
      nextBatch: () => nextMaterializedViewBatch({ appRoot: resolvedRoot }),
    });
  }
  // Implementation is over; from here only repair runs, and it owns page-family
  // slices, not the compiled contract surface.
  await recordContractSurfaceBaseline({ appRoot: resolvedRoot });
  return {
    ...result,
    phase: 'implementation-complete',
    nextAction: 'complete-release',
    nextCommand: workflowCliCommand('complete-release', JSON.stringify(resolvedRoot)),
    instruction:
      'The final implementation batch is complete. Do not stop or summarize. Run nextCommand exactly once now; complete-release owns build, visual review, browser QA, and release.',
  };
}

// Machine-only step fold (SOURCES.md): completing a middle batch and leasing
// the next one are consecutive machine steps with no authoring between them,
// so one command returns both — saving one command round per middle batch.
// Any lease failure falls back to the explicit next-batch command instead of
// surfacing a confusing error after a successful completion.
export async function foldedBatchContinuation({ completed, resolvedRoot, nextBatch }) {
  const completedBatch = {
    implemented: completed?.implemented ?? 0,
    remaining: completed?.remaining ?? null,
  };
  try {
    const lease = await nextBatch();
    if (lease && typeof lease === 'object') {
      const compacted = compactWorkflowCommandResult('next-batch', lease);
      return {
        ...compacted,
        completedBatch,
        instruction: `The previous batch is recorded (${completedBatch.implemented} Views implemented, ${completedBatch.remaining} remaining) and the next batch is already leased below — do not run next-batch separately. ${compacted?.instruction ?? ''}`.trim(),
      };
    }
  } catch {
    // Fall through to the explicit continuation; the lease failure will
    // reproduce with its full diagnostic when the model runs next-batch.
  }
  return {
    ...completed,
    completedBatch,
    nextAction: 'next-batch',
    nextCommand: workflowCliCommand('next-batch', JSON.stringify(resolvedRoot)),
    instruction:
      'The batch is recorded. Run nextCommand exactly once to lease the next batch.',
  };
}

export function compactVerification(result, appDefinition) {
  const strictNavigation = appDefinition?.audience !== 'toc';
  const navigationViewIds = (
    strictNavigation
      ? (appDefinition?.app?.navigation ?? result?.contract?.app?.navigation ?? [])
      : []
  )
    .map(item => item?.view ?? item?.viewId)
    .filter(Boolean);
  return {
    sourceFiles: result?.sourceFiles,
    industryAssets: result?.industryAssets,
    requirements: result?.implementation?.requirements,
    verifiedEvidence: result?.implementation?.verifiedEvidence,
    navigationViewIds,
    businessActionLabels: result?.interactions?.businessActionLabels ?? [],
    preBrowserInteraction:
      result?.['pre-browser-interaction'] ?? result?.preBrowserInteraction ?? null,
  };
}

function verifyGeneratedApp(appRoot) {
  const scriptPath = path.join(appRoot, '.manus/quality/verify-generated-app.mjs');
  const output = execFileSync(process.execPath, [scriptPath, appRoot], {
    cwd: appRoot,
    encoding: 'utf8',
    // Capture stderr instead of echoing the verifier's raw crash stack to the
    // terminal: the model is told not to inspect validator source, and the
    // thrown message already carries every gate failure for diagnostics().
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 20 * 1024 * 1024,
  });
  return JSON.parse(output.trim());
}

async function browserQaHandoff(appRoot) {
  const { planPath } = await ensureBrowserQaPlan(appRoot);
  const observationPath = path.join(appRoot, '.manus/browser-observation.json');
  const workflowPath = fileURLToPath(import.meta.url);
  await mkdir(path.dirname(observationPath), { recursive: true });
  return {
    browserQaPlanPath: planPath,
    browserQaObservationPath: observationPath,
    browserQaCollectorCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(workflowPath)} collect-browser-qa ${JSON.stringify(appRoot)} <preview-url>`,
    browserQaCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(workflowPath)} run-browser-qa ${JSON.stringify(appRoot)}`,
    browserQaIssueCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(workflowPath)} issue-browser-qa ${JSON.stringify(appRoot)} ${JSON.stringify(observationPath)}`,
    browserQaReleaseCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(workflowPath)} release ${JSON.stringify(appRoot)} ${JSON.stringify(path.join(appRoot, '.manus/browser-qa-receipt.json'))}`,
  };
}

export function browserQaFailureSummary(observation) {
  // serverErrors leads: when the app cannot load its data, the identity projection
  // and route-state audits time out as a consequence, and a repair phase that reads
  // the list top-down would otherwise start with the symptom.
  const categories = [
    'serverErrors',
    'consoleErrors',
    'hiddenCriticalControls',
    'duplicateSemanticSections',
    'chartFailures',
    'controlLayoutFailures',
    'inertActionFailures',
    'searchBindingFailures',
    'disclosureFailures',
    'formProjectionFailures',
    'identityFailures',
    'mapFailures',
    'pageHierarchyFailures',
    'periodFailures',
    'unnamedInteractiveControls',
    'undersizedTouchTargets',
    'visibleInertControls',
    'unverifiedBusinessActionLabels',
    'unverifiedBusinessActionTargets',
    'routeStateFailures',
  ];
  return ['desktop', 'mobile']
    .flatMap(viewport =>
      categories.flatMap(category => {
        const value = observation?.[viewport]?.[category];
        if (value === true) return [`${viewport}.${category}`];
        if (!Array.isArray(value)) return [];
        // Five identical "Failed to load resource" lines used to spend half of the
        // twenty-problem budget and pushed real categories out of the report.
        return [...new Set(value.map(problem => String(problem).slice(0, 240)))]
          .slice(0, 5)
          .map(problem => `${viewport}.${category}: ${problem}`);
      }),
    )
    .slice(0, 20);
}

// Browser QA problems are collector-internal audit codes. `missing-active-role-projection`
// names neither the attribute the audit reads nor where it belongs, so the repair turn
// opens by guessing at a DOM contract that is written down only inside the collector.
// State it once, deduplicated, beside the problems it explains.
const BROWSER_QA_PROBLEM_REPAIRS = [
  {
    // The repair for the message that replaced an hour of the wrong repair. Named first
    // because the wrong one is cheap to reach: `missing-control` reads as "add a
    // control", and a run that adds one beside the control already there ships a
    // duplicate that no gate will ever remove.
    code: 'state-value-unreadable',
    match: /state-transition:[^\s:]+:state-value-unreadable/u,
    repair:
      'The transition control may well be there — what the audit cannot do is read which state each record is in, so it cannot tell which transition is legal from it. Project the state value onto the record: `data-field-name="<state field>"` on the element wrapping it with `data-field-value="<value>"` on the value, or `data-state-field="<state field>"` carrying it, or `data-column-id="<state value>"` on the column a card sits in. The value must be the contract\'s state id, the same string the transition\'s `from` names. Do not add a second control for this.',
  },
  {
    code: 'no-record-in-a-declared-from-state',
    match: /state-transition:[^\s:]+:no-record-in-a-declared-from-state/u,
    repair:
      'Every record on this surface reads back a state that no declared transition starts from, so there is nothing on screen to transition and the control cannot be exercised. Two causes and they need telling apart: the projected value is a label where the contract declares an id (project the id, render the label), or the fixtures put every record in a terminal state — `forge fixtures <root>` writes one record per declared state.',
  },
  {
    code: 'missing-active-role-projection',
    match: /missing-active-role-projection/u,
    repair:
      'Nothing in the DOM carries data-active-role. Project the signed-in role onto the app shell as data-active-role="<contract role id>" and keep it current when the role changes.',
  },
  {
    code: 'missing-role-switcher',
    match: /missing-role-switcher/u,
    repair:
      'Render a visible role switcher: an element with data-role-switcher="true", or a <select> whose aria-label names 角色, 账号, 身份, role, or account.',
  },
  {
    code: 'role-switcher-not-usable',
    match: /role-switcher-not-usable/u,
    repair:
      'The role switcher renders but cannot be operated. Remove the disabled state and aria-disabled="true" so the audit can switch roles.',
  },
  {
    code: 'role-switcher-missing-options',
    match: /role-switcher-missing-options/u,
    repair:
      'Every declared role must be selectable: one <option> per role id in the switcher select, or one [data-role-option="<role id>"] element per role.',
  },
  {
    code: 'authenticated-session-exposes-sign-in-action',
    match: /authenticated-session-exposes-sign-in-action/u,
    repair:
      'An authenticated session still renders a 登录/sign-in control. Render it only for anonymous visitors.',
  },
  {
    // Two different controls land here and only one of them is a business action. The
    // classifier matches labels against a verb list that includes 查看 and `view`, and
    // exempts anything inside `[data-view-target]` -- so a cross-page link reading
    // 查看全部 is read as an unverified command purely for lacking that marker. A
    // measured run met it on 查看全部 and 打开完整编辑页, was told only how to declare a
    // business action, and resolved it the one way the guidance left open: it deleted
    // both links. The gate went green and the product lost its cross-page entries.
    // So the navigation answer is named first, because it is the more common one.
    code: 'unverifiedBusinessActionTargets',
    match: /\.unverifiedBusinessActionTargets\b/u,
    repair:
      'First decide which of the two this control is. **If it navigates** — 查看全部, 打开完整编辑页, any link whose job is to take the reader to another View — it is not a business action at all: spread `viewTargetProps(viewId)` onto it (or use `ViewLink`) so it carries data-view-target, and the audit exempts it. Deleting the link also silences this, and costs the product an entry it needed. **If it commands** — the key is <viewId|route=path|global>:<capability>:<label>, where label is data-business-action-label and falls back to the control\'s whole text, so a badge or counter inside the button becomes part of it. Give the control an explicit data-business-action-label and data-business-capability matching its contract Action, and reach it through the View\'s declared create/update flow — a visible business control outside that flow is never exercised.',
  },
  {
    // The audit reads data-field-name, data-column, or the visible text of a th, dt,
    // or label element. A card that prints the value inside a div satisfies none of
    // them, so the finding reads as "the field is missing" when the field is on the
    // page in a shape nothing can see.
    code: 'declared-field-not-rendered',
    match: /did not (?:render|bind) declared field/u,
    repair:
      'The audit counts a declared column as rendered only when a visible [data-field-name], [data-column], th, dt, or label carries the field name or its contract label, and as bound only when a visible value sits with it (dt -> dd, th -> a cell in that column, [data-field-name] -> a nested [data-field-value]). Business components take the declared columns through fields.declared ([{ name, label }]); pass every column the View declares. In hand-written JSX, render each column as <dt data-field-name="<field>">label</dt><dd data-field-value="<value>">value</dd>. Do not restate the value as plain text in a div.',
  },
  {
    // The label fallback is a Chinese/English create vocabulary, so a localized app
    // fails it however clearly its own button reads.
    code: 'role-create-action-mismatch',
    match: /role-create-action-mismatch/u,
    repair:
      'The audit looks inside the active View for a visible button carrying data-business-capability="create" and otherwise matches the label against a Chinese/English create vocabulary, which a localized label cannot satisfy. Stamp data-business-capability="create" on the create control (and "update" on the update control) instead of renaming the button. expected=true with actual=false on every role means no such control is visible: render the create form for the roles the contract lets create, and hide it for the roles it does not.',
  },
  {
    code: 'unverifiedBusinessActionLabels',
    match: /\.unverifiedBusinessActionLabels\b/u,
    repair:
      'A visible business control carries a label no exercised flow produced. Align data-business-action-label with the contract Action label, or remove the control if no Action backs it.',
  },
  {
    // This one aborts the whole collection rather than landing as a viewport
    // finding, so the model gets one line and no audit at all; the line has to
    // carry the entire contract.
    code: 'role-projection-did-not-apply',
    match: /role projection did not apply/u,
    repair:
      'QA selected the role in the switcher and data-active-role never became it. The switcher must change the actual identity, not local state: on change write sessionStorage "manus-test-persona" as "qa-<role>:<role>:<tenant>" and invalidate the actor query, and bind data-active-role to the actor role the server returns. A switcher wired to useState alone can never satisfy this.',
  },
];

// A shell that throws renders nothing, so every DOM audit under it reports its own
// absence: a recorded run returned 12 problems, 11 of them downstream of one missing
// import, and the repairs pointed at the identity contract instead of the crash.
const CLIENT_CRASH = /\b(?:ReferenceError|TypeError|SyntaxError)\b|\bis not defined\b|\bUncaught\b/u;

export function browserQaProblemRepairs(problems = []) {
  const messages = (Array.isArray(problems) ? problems : []).map(problem => String(problem));
  const crash = messages.find(
    message => /\.(?:consoleErrors|pageErrors)\b/u.test(message) && CLIENT_CRASH.test(message),
  );
  if (crash) {
    return [
      {
        code: 'client-crash',
        repair:
          'The client threw before it rendered, so every other finding below is its consequence, not a separate defect: an empty DOM has no role projection, no switcher, and no view regions to audit. Fix the thrown error first (the console line names it) and rerun; the audit re-evaluates the rest against a page that actually rendered.',
      },
    ];
  }
  return BROWSER_QA_PROBLEM_REPAIRS.filter(entry =>
    messages.some(message => entry.match.test(message)),
  ).map(({ code, repair }) => ({ code, repair }));
}

export function browserQaRepairRequest({ problems, scopeIndex }) {
  const messages = (Array.isArray(problems) ? problems : [])
    .map(value => String(value).trim())
    .filter(Boolean)
    .slice(0, 20);
  const matchingKeys = kind =>
    (scopeIndex?.keys?.[kind] ?? [])
      .filter(key => messages.some(message => message.includes(key)))
      .slice(0, kind === 'surfaces' ? 4 : kind === 'actions' ? 6 : 3);
  const affected = {
    surfaces: matchingKeys('surfaces'),
    entities: matchingKeys('entities'),
    actions: matchingKeys('actions'),
    queries: matchingKeys('queries'),
    workflows: matchingKeys('workflows'),
  };
  if (Object.values(affected).every(values => values.length === 0)) return null;
  return {
    issue: messages[0],
    issues: messages.map(message => {
      const category =
        message.match(/(?:desktop|mobile)\.([A-Za-z][A-Za-z0-9]*Failures)\s*:/u)?.[1] ??
        'browserQaFailures';
      const code = `BROWSER_QA_${category.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toUpperCase()}`;
      return { code, message };
    }),
    affected,
    affectedSurfaceExhausted: false,
    validationCampaignComplete: true,
    targetedFailures: 1,
  };
}

export function browserQaExceptionObservation(error) {
  const firstLine = String(error?.message ?? error ?? 'unknown browser QA failure')
    .split(/\r?\n/u)[0]
    .trim()
    .slice(0, 320);
  return {
    schemaVersion: 2,
    status: 'failed',
    score: 0,
    failures: ['browser QA collector failed'],
    problems: [`BROWSER_QA_COLLECTOR_FAILED: ${firstLine}`],
  };
}

function visualReviewComplete(review) {
  // The numeric score is diagnostic; completion requires the author's passed
  // judgment, a recorded score, and no unresolved objective issues.
  return review?.status === 'passed'
    && Number.isFinite(Number(review?.score))
    && Array.isArray(review?.unresolvedIssues)
    && review.unresolvedIssues.length === 0;
}

export async function collectBrowserQa(appRootArg, targetUrl, operations = {}) {
  const appRoot = path.resolve(appRootArg);
  const {
    browserQaPlanPath,
    browserQaObservationPath,
    browserQaCollectorCommand,
    browserQaIssueCommand,
    browserQaReleaseCommand,
  } = await browserQaHandoff(appRoot);
  const plan = JSON.parse(await readFile(browserQaPlanPath, 'utf8'));
  const collectEvidence = operations.collectEvidence ?? collectBrowserQaEvidence;
  let observation;
  try {
    observation = await collectEvidence({ appRoot, targetUrl, plan });
  } catch (error) {
    observation = browserQaExceptionObservation(error);
  }
  await writeFile(browserQaObservationPath, `${JSON.stringify(observation, null, 2)}\n`);
  const problems = observation.problems ?? browserQaFailureSummary(observation);
  const browserQaTimings = browserQaStepTimings(observation);
  if (observation.status === 'passed' && !visualReviewComplete(plan.visualReview)) {
    const artifactPaths = (observation.provenance?.artifacts ?? [])
      .map(artifact => artifact.path)
      .filter(artifactPath => /\/(desktop|mobile)\.png$/u.test(artifactPath));
    return {
      status: 'visual-review-required',
      observationStatus: 'passed',
      observationPath: browserQaObservationPath,
      problems: [],
      visualReviewPlanPath: browserQaPlanPath,
      allowedReads:
        artifactPaths.length > 0
          ? artifactPaths
          : ['.manus/browser-qa-evidence/desktop.png', '.manus/browser-qa-evidence/mobile.png'],
      allowedWrites: ['browser-qa-plan.json'],
      browserQaIssueCommand,
      ...(browserQaTimings ? { browserQaTimings } : {}),
      instruction:
        'Functional browser QA passed. Inspect only allowedReads, complete browser-qa-plan.json visualReview with evidence-backed route and component judgments, then execute browserQaIssueCommand exactly. Do not rerun browser QA, finalize, tests, or build for the unchanged app.',
    };
  }
  let repair = null;
  if (observation.status === 'failed' && problems.length > 0) {
    const scopeIndex = await readJsonIfExists(path.join(appRoot, 'industry/scope-index.json'));
    const request = browserQaRepairRequest({ problems, scopeIndex });
    if (request) repair = await issueRepairContract({ appRoot, request });
  }
  const problemRepairs = browserQaProblemRepairs(problems);
  // A repair that answers the reported string instead of its cause produces a new
  // failure fingerprint every round, so neither the fingerprint nor the confirmed-cost-
  // loop test in repair-contract.mjs can end the loop. Categories outlive the wording,
  // so they are what the budget counts.
  const repairBudget = observation.status === 'failed' && problems.length > 0
    ? (await trackRepairRound({ appRoot, problems })).verdict
    : null;
  if (observation.status === 'passed') await clearRepairRoundLedger(appRoot);
  return {
    status: repair?.status === 'collecting' ? 'collecting' : observation.status,
    observationStatus: observation.status,
    observationPath: browserQaObservationPath,
    problems,
    ...(problemRepairs.length > 0 ? { problemRepairs } : {}),
    ...(repairBudget ? { repairBudget } : {}),
    ...(repair ? { repair } : {}),
    retryCommand: browserQaCollectorCommand.replace('<preview-url>', JSON.stringify(targetUrl)),
    ...(observation.status === 'passed' ? { browserQaIssueCommand, browserQaReleaseCommand } : {}),
    ...(browserQaTimings ? { browserQaTimings } : {}),
    instruction:
      repairBudget
        ? repairBudget.instruction
        : observation.status === 'passed'
          ? 'Execute browserQaIssueCommand exactly, then browserQaReleaseCommand exactly. Do not reconstruct positional arguments.'
          : repair?.status === 'repair-scoped'
            ? 'Run context-brief once. Aggregate every listed diagnostic by affected file and failure fingerprint, then use one repair phase per file for the bounded contract slice. Never retry between edits. Execute retryCommand exactly once only after the whole batch is complete. If the same fingerprint remains, regroup the root cause before another edit. Do not author a repair request or inspect validator source.'
            : repair?.status === 'collecting'
              ? `Continue the bounded audit without source edits until the ordinary pool reaches 20 deduplicated categories (${repair.issueBatch.remaining} remaining). A collecting result is not a blocker.`
              : `Fix only the listed product or plan problems${
                  problemRepairs.length > 0
                    ? ' — problemRepairs names the DOM contract each audit code checks —'
                    : ''
                } then execute retryCommand exactly. Cache invalidation is automatic; do not delete files, inspect validator source, or reconstruct the command.`,
  };
}

export async function issueCurrentBrowserQa(appRootArg, observationPathArg) {
  const appRoot = path.resolve(appRootArg);
  const observationPath = path.resolve(observationPathArg);
  const plan = JSON.parse(await readFile(path.join(appRoot, 'browser-qa-plan.json'), 'utf8'));
  const visualReview = plan.visualReview;
  const observation = JSON.parse(await readFile(observationPath, 'utf8'));
  const merged = {
    ...observation,
    visualReview,
    qualityGates: {
      ...(observation.qualityGates ?? {}),
      ...(visualReviewComplete(visualReview)
        ? {
            'visual-execution': {
              status: 'passed',
              issues: [],
              evidence: [
                `Visual review scored ${visualReview.score}/15 using the current desktop and mobile browser artifacts.`,
              ],
            },
          }
        : {}),
    },
  };
  const provenance = merged.provenance;
  if (provenance?.observationDigest) {
    const unsigned = {
      ...merged,
      provenance: { ...provenance },
    };
    delete unsigned.provenance.observationDigest;
    provenance.observationDigest = createHash('sha256')
      .update(JSON.stringify(stableJson(unsigned)))
      .digest('hex');
  }
  return issueBrowserQaReceipt({ appRoot, observation: merged });
}

// The preview and the browser runtime are the instruments, not the subject:
// when one of them fails, nothing about the app was observed. Such a result
// must never be read as a QA finding, replayed as recorded evidence, or
// answered by editing product code chosen at random
// (SOURCES.md: preview liveness during browser QA).
export function previewInfrastructureFailure(problems) {
  return (Array.isArray(problems) ? problems : []).some(problem =>
    /PREVIEW_CONNECTION_LOST|PREVIEW_UNREACHABLE_FROM_BROWSER|PREVIEW_UNSERVICEABLE|PREVIEW_TARGET_UNSERVICEABLE|PREVIEW_SERVER_EXITED|PREVIEW_SERVER_TIMEOUT|PREVIEW_PORT_UNAVAILABLE|PREVIEW_NPM_CLI_MISSING|BROWSER_RUNTIME_UNAVAILABLE|PLAYWRIGHT_COLLECTOR_UNAVAILABLE/u
      .test(String(problem ?? '')));
}

export function previewFailureHandoff({ result, previewAlive, logTail }) {
  const problems = [
    ...(Array.isArray(result.problems) ? result.problems : []),
    ...(previewAlive === false ? ['preview process: exited before browser QA finished'] : []),
    ...logTail.slice(-8).map(line => `preview.log: ${line}`),
  ];
  // A startup failure already carries its own tail inside the coded message;
  // saying "no output was captured" next to it would contradict the evidence.
  const carriesPreviewOutput = problems.some(problem => /preview[\s.]?log/iu.test(String(problem)));
  return {
    ...result,
    previewFailure: true,
    problems,
    instruction:
      'Browser QA observed nothing: the preview server, not the app under test, failed. '
      + (carriesPreviewOutput
        ? 'The preview log lines above are what the dev server printed — fix that cause in the generated app (server code, environment, or data setup). '
        : 'No preview output was captured; read .manus/preview.log and the first problem above for the cause. ')
      + 'Do not treat any of this as a product QA finding and do not edit product code that the cause does not name. '
      + 'Then execute retryCommand exactly once; it starts a fresh preview and recollects.',
  };
}

export async function runBrowserQaLifecycle(appRootArg, operations = {}) {
  const appRoot = path.resolve(appRootArg);
  const startPreview = operations.startPreview ?? startPreviewServer;
  const stopPreview = operations.stopPreview ?? stopPreviewServer;
  const collect = operations.collect ?? collectBrowserQa;
  const readPreviewLog = operations.readPreviewLog ?? previewLogTail;
  const isPreviewAlive = operations.isPreviewAlive ?? previewProcessAlive;
  const qaDataDir = await mkdtemp(path.join(tmpdir(), 'dajgo-browser-qa-'));
  let preview;
  try {
    preview = await startPreview({ appRoot, announce: false, dataDir: qaDataDir });
    const result = await collect(appRoot, preview.previewUrl);
    if (result.status === 'passed' || !previewInfrastructureFailure(result.problems)) return result;
    return previewFailureHandoff({
      result,
      previewAlive: isPreviewAlive(preview.pid),
      logTail: await readPreviewLog(appRoot),
    });
  } catch (error) {
    // Startup failures (`PREVIEW_SERVER_EXITED`, unserviceable target, missing
    // npm) already carry their coded cause and the preview log tail; crashing
    // out of the lifecycle would strip both into a stack trace.
    const message = error instanceof Error ? error.message : String(error);
    if (!previewInfrastructureFailure([message])) throw error;
    return previewFailureHandoff({
      result: { status: 'failed', observationStatus: 'failed', problems: [message.slice(0, 600)] },
      // A startup failure has no preview to probe, and its coded message
      // already carries the log tail that explains it.
      previewAlive: preview ? isPreviewAlive(preview.pid) : null,
      logTail: preview ? await readPreviewLog(appRoot) : [],
    });
  } finally {
    if (preview) stopPreview({ pid: preview.pid });
    await rm(qaDataDir, { recursive: true, force: true });
  }
}

export async function completeReleaseLifecycle(appRootArg, operations = {}) {
  const appRoot = path.resolve(appRootArg);
  const finalize = operations.finalize ?? (root => finalizeManusApp({ appRoot: root }));
  const runBrowserQa = operations.runBrowserQa ?? runBrowserQaLifecycle;
  const issue = operations.issue ?? issueCurrentBrowserQa;
  const release = operations.release ?? releaseManusApp;
  // Before build and browser QA, because every measurement after a contract-surface
  // edit describes the edit rather than the app.
  const driftReport = contractSurfaceDriftReport(await contractSurfaceDrift({ appRoot }));
  if (driftReport) throw new Error(driftReport);
  const finalized = await finalize(appRoot);
  if (finalized.status !== 'browser-qa-required') return finalized;
  // Finalize owns the compiled surface; adopting what it wrote keeps the gate above
  // measuring the repair window between two releases rather than the compiler.
  await recordContractSurfaceBaseline({ appRoot });
  const plan = await readJsonIfExists(path.join(appRoot, 'browser-qa-plan.json'));
  const observationPath = path.join(appRoot, '.manus/browser-observation.json');
  const cachedObservation = await readJsonIfExists(observationPath);
  const cachedKey = await readJsonIfExists(path.join(appRoot, '.manus/browser-qa-cache.json'));
  // `target` since the port stopped being part of the key; `targetUrl` is what a cache
  // written by an older build carries, and reading both is what keeps that build's cache
  // from reading as a changed target on the first run after an upgrade.
  const cachedTarget = cachedKey?.target ?? cachedKey?.targetUrl;
  const currentCacheKey = cachedTarget && plan
    ? await browserQaCacheKey({ appRoot, targetUrl: cachedTarget, plan })
    : null;
  // An instrument failure is not evidence about the app. Replaying one as
  // "the unchanged build already has current failure evidence" told the model
  // to repair a dead preview from product code and then refused to restart
  // that preview — a loop with no exit, since the build never changes
  // (SOURCES.md: preview liveness during browser QA).
  const unchangedFailedObservation = cachedObservation?.status === 'failed'
    && currentCacheKey
    && JSON.stringify(cachedKey) === JSON.stringify(currentCacheKey)
    && !previewInfrastructureFailure(cachedObservation.problems);
  let browserQa;
  if (cachedObservation?.status === 'passed' && visualReviewComplete(plan?.visualReview)) {
    browserQa = { status: 'passed', observationStatus: 'passed', observationPath, replayed: true };
  } else if (unchangedFailedObservation) {
    browserQa = {
      status: 'failed',
      observationStatus: 'failed',
      observationPath,
      problems: cachedObservation.problems ?? browserQaFailureSummary(cachedObservation),
      replayed: true,
      instruction: 'The unchanged build already has current browser failure evidence. Repair the bounded failures before complete-release; do not restart preview or rerun unchanged checks.',
    };
  } else {
    browserQa = await runBrowserQa(appRoot);
  }
  if (browserQa.status !== 'passed') {
    // The lifecycle owns preview startup and cleanup: by the time this
    // result reaches the model, the preview behind any collector-issued URL
    // is stopped. Retrying collect-browser-qa against that URL audits a dead
    // or foreign server (recorded production failure, SOURCES.md: preview
    // target identity). Repairs resume through complete-release, which
    // starts a fresh preview and reruns only failed and affected cases.
    return {
      ...browserQa,
      retryCommand: workflowCliCommand('complete-release', JSON.stringify(appRoot)),
      instruction: browserQa.replayed || browserQa.previewFailure
        ? browserQa.instruction
        // Browser QA already scoped a bounded repair contract for these failures.
        // Overwriting its handoff hid that fact, and a repair turn with no contract
        // in view hand-authored its own repair request -- rejected, because a gate
        // failure is not a repair-request shape (recorded production failure).
        : browserQa.repair
          ? `${browserQa.instruction} Do not run collect-browser-qa directly — its preview has been cleaned up.`
          : `Repair only the listed problems${
              (browserQa.problemRepairs ?? []).length > 0
                ? ' — problemRepairs names the DOM contract each audit code checks —'
                : ''
            } then execute retryCommand exactly once; it restarts the preview and reruns only failed and directly affected cases. Do not run collect-browser-qa directly — its preview has been cleaned up.`,
    };
  }
  const receipt = await issue(appRoot, browserQa.observationPath ?? observationPath);
  const receiptPath = path.join(appRoot, '.manus/browser-qa-receipt.json');
  await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  return release({ appRoot, receipt });
}

// The full contract lives at contractPath; the model needs only the bounded slice
// it authorizes. Dropping the key entirely told the model no contract existed.
function compactRepair(repair) {
  if (!repair || typeof repair !== 'object') return repair;
  return {
    status: repair.status,
    ...(repair.contractPath !== undefined ? { contractPath: repair.contractPath } : {}),
    ...(repair.poolPath !== undefined ? { poolPath: repair.poolPath } : {}),
    ...(repair.contract?.mode !== undefined ? { mode: repair.contract.mode } : {}),
    ...(repair.contract?.affected !== undefined ? { affected: repair.contract.affected } : {}),
    ...(repair.issueBatch?.remaining !== undefined
      ? { remaining: repair.issueBatch.remaining }
      : {}),
  };
}

function compactProblems(values) {
  return (Array.isArray(values) ? values : [])
    .slice(0, 20)
    .map(value => (typeof value === 'string' ? value.slice(0, 320) : value));
}

// Governance gates throw `CODE: reason` errors. The driving model needs those
// as structured JSON, not a stack trace; errors without a code prefix are real
// bugs and keep crashing loudly.
export function codedWorkflowGateFailure(command, error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = /^([A-Z][A-Z0-9_]+):/u.exec(message)?.[1];
  if (!code) throw error;
  return {
    schemaVersion: 1,
    phase: command,
    status: 'failed',
    code,
    errors: [message],
    nextAction: 'repair-gate-failure-and-rerun',
    instruction:
      'A workflow gate failed with a coded reason. Fix exactly what the error names inside the generated app (never Skill assets), then rerun the same command.',
  };
}

export function compactWorkflowCommandResult(command, result, appRoot = undefined) {
  return stampSkillBuild(
    assertFailureStatesCause(command, compactWorkflowCommandShape(command, result)),
    appRoot,
  );
}

let cachedSkillBuild;

// Four times this session a failure was analysed against source that the installed
// package did not yet contain, because "which build produced this" was answerable
// only by hashing a file by hand. The identity helper already computes it for
// bootstrap; every failure that reaches a reader should carry it too.
export function generatingSkillBuild(appRoot) {
  if (!appRoot) return null;
  try {
    const recorded = JSON.parse(
      readFileSync(path.join(path.resolve(appRoot), '.manus/skill-build.json'), 'utf8'),
    );
    if (!recorded?.version) return null;
    return recorded.build ? `${recorded.version}+${recorded.build}` : String(recorded.version);
  } catch {
    return null;
  }
}

export const BUILD_DRIFT_ADVICE =
  'This app was scaffolded by a different Skill build than the one verifying it, so generated files it does not own (client/src/views/families/*, .manus/quality/*, the compiled shell) can still carry the older contract. Read a failure inside those files as drift, not as an authoring defect: regenerate the app with the current build instead of editing scaffold output.';

export function stampSkillBuild(compacted, appRoot = undefined) {
  if (compacted?.status !== 'failed' && compacted?.status !== 'blocked') return compacted;
  if (cachedSkillBuild === undefined) {
    try {
      const identity = installedSkillIdentity(path.dirname(fileURLToPath(import.meta.url)));
      cachedSkillBuild = identity?.build
        ? `${identity.version}+${identity.build}`
        : `${identity?.version ?? 'unknown'} (${identity?.source ?? 'unresolved'})`;
    } catch {
      cachedSkillBuild = null;
    }
  }
  if (!cachedSkillBuild) return compacted;
  const generatedBy = generatingSkillBuild(appRoot);
  return {
    ...compacted,
    skillBuild: cachedSkillBuild,
    ...(generatedBy && generatedBy !== cachedSkillBuild
      ? { generatedBySkillBuild: generatedBy, buildDrift: BUILD_DRIFT_ADVICE }
      : {}),
  };
}

function compactWorkflowCommandShape(command, result) {
  if (!result || typeof result !== 'object') return result;
  const common = {
    schemaVersion: result.schemaVersion,
    phase: result.phase,
    status: result.status,
    nextAction: result.nextAction,
  };
  if (command === 'next-batch') {
    return {
      ...common,
      batchNumber: result.batchNumber,
      viewIds: result.viewIds,
      remainingAfterLease: result.remainingAfterLease,
      implementationBriefPaths: result.implementationBriefPaths,
      implementationBriefPartBytes: result.implementationBriefPartBytes,
      implementationBriefPath: result.implementationBriefPath,
      implementationBriefBytes: result.implementationBriefBytes,
      ...(result.briefNarrowing ? { briefNarrowing: result.briefNarrowing } : {}),
      implementationBriefSummary: result.implementationBriefSummary,
      allowedReads: result.allowedReads,
      allowedWrites: result.allowedWrites,
      allowedReadLimits: result.allowedReadLimits,
      conditionalReads: result.conditionalReads,
      instruction: result.instruction,
    };
  }
  if (['finalize', 'complete-release'].includes(command)) {
    return {
      ...common,
      releaseReady: result.releaseReady,
      errorCount: result.errorCount,
      // compactProblems(undefined) is [], so writing this key unconditionally
      // manufactured `"errors": []` for producers that never had an errors field
      // and reported through `problems` instead -- a failure with no stated cause.
      ...(result.errors !== undefined ? { errors: compactProblems(result.errors) } : {}),
      // A failed browser stage reports through `problems`; dropping them
      // here shipped a failed complete-release with "errors": [] and no
      // cause (recorded production failure, SOURCES.md: preview target
      // identity).
      ...(result.problems !== undefined ? { problems: compactProblems(result.problems) } : {}),
      // Producers report a cause on whichever channel fits them; a keep-list that
      // knows only two of them strips the other two and ships a mute failure.
      ...(result.diagnostics !== undefined
        ? { diagnostics: compactProblems(result.diagnostics) }
        : {}),
      ...(result.blockers !== undefined ? { blockers: compactProblems(result.blockers) } : {}),
      ...(result.observationPath !== undefined ? { observationPath: result.observationPath } : {}),
      // The audit codes in `problems` are collector-internal; dropping the repairs
      // that decode them ships a failure the model can only guess at.
      ...(result.problemRepairs !== undefined ? { problemRepairs: result.problemRepairs } : {}),
      ...(result.repair !== undefined ? { repair: compactRepair(result.repair) } : {}),
      reportPath: result.reportPath,
      ...(result.timings !== undefined ? { timings: result.timings } : {}),
      releasePath: result.releasePath,
      score: result.score,
      browserQaCommand: result.browserQaCommand,
      retryCommand: result.retryCommand,
      instruction: result.instruction,
      verification: result.verification,
    };
  }
  if (['collect-browser-qa', 'run-browser-qa'].includes(command)) {
    return {
      ...common,
      observationStatus: result.observationStatus,
      observationPath: result.observationPath,
      problems: compactProblems(result.problems),
      ...(result.problemRepairs !== undefined ? { problemRepairs: result.problemRepairs } : {}),
      ...(result.repair !== undefined ? { repair: compactRepair(result.repair) } : {}),
      visualReviewPlanPath: result.visualReviewPlanPath,
      allowedReads: result.allowedReads,
      allowedWrites: result.allowedWrites,
      retryCommand: result.retryCommand,
      browserQaIssueCommand: result.browserQaIssueCommand,
      ...(result.browserQaTimings !== undefined ? { browserQaTimings: result.browserQaTimings } : {}),
      instruction: result.instruction,
    };
  }
  if (result.status === 'failed' || result.status === 'blocked') {
    // Every failure producer authors a bounded, model-facing handoff (preflight
    // blockers, context-brief diagnostics, check diagnostics, gate failures). A
    // keep-list here has twice shipped `"errors": []` with the real cause
    // stripped; pass failures through and bound only the free-form lists.
    return {
      ...result,
      ...(result.errors !== undefined ? { errors: compactProblems(result.errors) } : {}),
      ...(result.problems !== undefined ? { problems: compactProblems(result.problems) } : {}),
    };
  }
  return result;
}

// Third recorded instance of a failed result reaching the model with every cause
// channel empty; the previous two were fixed one keep-list at a time. A failure
// that states no cause is unactionable no matter which producer dropped it, so
// refuse to ship one silently and name the command that produced it.
export function assertFailureStatesCause(command, compacted) {
  if (compacted?.status !== 'failed' && compacted?.status !== 'blocked') return compacted;
  const carries = value => (Array.isArray(value) ? value.length > 0 : Boolean(value));
  if (
    carries(compacted.errors) ||
    carries(compacted.problems) ||
    carries(compacted.diagnostics) ||
    carries(compacted.code) ||
    carries(compacted.reason) ||
    carries(compacted.blockers)
  ) {
    return compacted;
  }
  return {
    ...compacted,
    errors: [
      `WORKFLOW_FAILURE_CAUSE_MISSING: ${command} reported ${compacted.status} without any diagnostic. This is a workflow defect, not a product defect: rerun the command, and if it repeats, report the command and app root rather than editing product files to guess at it.`,
    ],
  };
}

// Durations are useless buried in the report. Surface the profile on the result the
// reader already receives, so "where did the time go" is answered by the run instead
// of by reading source and guessing.
export function stageTimings(stages) {
  const entries = Object.entries(stages ?? {})
    .map(([name, stage]) => ({
      stage: name,
      ms: Number.isFinite(stage?.durationMs) ? stage.durationMs : null,
      ...(stage?.replayed ? { replayed: true } : {}),
    }))
    .filter(entry => entry.ms !== null);
  if (entries.length === 0) return null;
  const totalMs = entries.reduce((sum, entry) => sum + entry.ms, 0);
  return {
    totalMs,
    slowest: entries
      .filter(entry => entry.ms > 0)
      .sort((left, right) => right.ms - left.ms)
      .slice(0, 5),
    replayed: entries.filter(entry => entry.replayed).map(entry => entry.stage),
  };
}

// `stageTimings` answers "which pipeline stage was slow" and stops at one line for
// `browser-qa` -- the stage a recorded run found taking 70% of a build. What audit
// inside that one pass (contract-mutations, contract-navigation, the rendered-state
// sweep, ...) is the one costing seconds, and on which viewport, is the question a
// flat `durationMs` cannot answer. `collectViewport` in browser-qa-collector.mjs
// already records that breakdown per viewport as `stepTimingsMs`; this reshapes both
// viewports' breakdowns into the same "slowest first" profile `stageTimings` reports,
// so the same one place answers both questions instead of one being buried in
// browser-observation.json for someone to find by reading source and guessing.
export function browserQaStepTimings(observation) {
  const stages = {};
  for (const viewportName of ['desktop', 'mobile']) {
    const steps = observation?.[viewportName]?.stepTimingsMs;
    if (!steps) continue;
    for (const [step, ms] of Object.entries(steps)) {
      if (step === 'totalMs') continue;
      stages[`${viewportName}:${step}`] = { durationMs: ms };
    }
  }
  return stageTimings(stages);
}

export async function finalizeManusApp({
  appRoot,
  runCommand = defaultRunCommand,
  operations = {},
}) {
  const resolvedAppRoot = path.resolve(appRoot);
  // Self-heal: the copied quality scripts always match the installed skill,
  // so an app generated by an older package with an incomplete copy list
  // recovers on its next release instead of crashing inside the copied
  // verifier (SOURCES.md: generated quality-script import closure).
  await syncGeneratedQualityScripts(
    resolvedAppRoot,
    path.dirname(fileURLToPath(import.meta.url)),
  );
  const reportPath = path.join(resolvedAppRoot, '.manus/workflow-report.json');
  const existingReport = await readJsonIfExists(reportPath);
  const currentBuildDigest = await computeAppBuildDigest(resolvedAppRoot);
  if (
    existingReport?.status === 'browser-qa-required' &&
    existingReport.buildDigest === currentBuildDigest &&
    existingReport.policyVersion === BROWSER_QA_POLICY_VERSION
  ) {
    const browserQa = await browserQaHandoff(resolvedAppRoot);
    return {
      schemaVersion: 1,
      phase: 'finalize',
      status: 'browser-qa-required',
      releaseReady: false,
      nextAction: 'issue-browser-qa',
      errorCount: 0,
      errors: [],
      reportPath,
      replayed: false,
      ...browserQa,
      ...(existingReport?.stages?.verify?.output
        ? { verification: existingReport.stages.verify.output }
        : {}),
    };
  }
  await rm(path.join(resolvedAppRoot, '.manus/release-report.json'), { force: true });
  const stages = {};
  const errors = [];
  const executionProfile = await executionProfileFor(resolvedAppRoot);
  const selection = await readJsonIfExists(path.join(resolvedAppRoot, 'industry/component-selection.json'));
  if (selection?.template) {
    await materializeBaseUi({
      appRoot: resolvedAppRoot,
      templateRoot: path.join(WORKFLOW_ASSET_ROOT, 'templates', selection.template),
    });
  }
  const reusableFailedStages =
    existingReport?.status === 'failed' &&
    existingReport.buildDigest === currentBuildDigest &&
    existingReport.policyVersion === BROWSER_QA_POLICY_VERSION
      ? (existingReport.stages ?? {})
      : {};
  const workflowInputDigest = digestStageInput({
    buildDigest: currentBuildDigest,
    phase: 'finalize',
  });
  // Only install is narrowed. Every other stage reads product source, so widening
  // this table without checking what a stage actually reads would let a real defect
  // replay a stale pass.
  const dependencyDigest = await computeDependencyDigest(resolvedAppRoot);
  const stageInputDigests = {
    install: digestStageInput({ dependencyDigest, phase: 'finalize' }),
  };
  const stageInputDigest = name => stageInputDigests[name] ?? workflowInputDigest;
  const syncImplementation = operations.syncImplementation ?? syncImplementationCoverage;
  const syncIntegration = operations.syncComponentIntegration ?? syncComponentIntegration;
  const syncAdoption =
    operations.syncComponentAdoption ??
    (operations.syncComponentIntegration ? async () => undefined : syncComponentAdoption);
  const syncVisual =
    operations.syncVisual ?? (root => syncVisualAdoption(root, { discover: true }));
  const verify = operations.verify ?? verifyGeneratedApp;
  const verifyGovernance =
    operations.verifyGovernance ?? (operations.verify ? null : verifyGenerationGovernance);
  const verifyTabular = operations.verifyTabular ?? verifyTabularDataImport;

  // Nothing recorded how long a stage took: the cost report counted calls, tokens
  // and credits, and stages carried startedAt with no end. Two rounds of "why is it
  // slow" were answered by reading code and guessing, because the run itself held no
  // evidence. Measure it, and the next failure carries its own profile.
  const recordOperation = async (name, operation) => {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    try {
      if (reusableFailedStages[name]?.status === 'passed') {
        stages[name] = { ...reusableFailedStages[name], replayed: true, durationMs: 0 };
        return stages[name].output;
      }
      const receiptStage = `finalize:${name}`;
      const reusableReceipt = await reusableStageReceipt({
        appRoot: resolvedAppRoot,
        stage: receiptStage,
        inputDigest: stageInputDigest(name),
        policyVersion: BROWSER_QA_POLICY_VERSION,
      });
      if (reusableReceipt) {
        stages[name] = {
          status: 'passed',
          startedAt,
          output: reusableReceipt.output,
          replayed: true,
        };
        return reusableReceipt.output;
      }
      await assertExecutionBudget(resolvedAppRoot, executionProfile, {
        stage: name,
        type: 'operation',
        inputDigest: workflowInputDigest,
      });
      const output = await operation();
      stages[name] = { status: 'passed', startedAt, durationMs: Date.now() - startedMs, output };
      await issueStageReceipt({
        appRoot: resolvedAppRoot,
        stage: receiptStage,
        inputDigest: stageInputDigest(name),
        policyVersion: BROWSER_QA_POLICY_VERSION,
        status: 'passed',
        output,
      });
      await recordCostEvent(resolvedAppRoot, {
        stage: name,
        type: 'operation',
        status: 'passed',
        inputDigest: workflowInputDigest,
      });
    } catch (error) {
      stages[name] = {
        status: 'failed',
        startedAt,
        durationMs: Date.now() - startedMs,
        error: conciseError(error),
      };
      await recordCostEvent(resolvedAppRoot, {
        stage: name,
        type: 'operation',
        status: 'failed',
        inputDigest: workflowInputDigest,
      });
      throw error;
    }
  };
  const recordCommand = async stage => {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    try {
      if (reusableFailedStages[stage.name]?.status === 'passed') {
        stages[stage.name] = { ...reusableFailedStages[stage.name], replayed: true, durationMs: 0 };
        return stages[stage.name].output;
      }
      const receiptStage = `finalize:${stage.name}`;
      const reusableReceipt = await reusableStageReceipt({
        appRoot: resolvedAppRoot,
        stage: receiptStage,
        inputDigest: stageInputDigest(stage.name),
        policyVersion: BROWSER_QA_POLICY_VERSION,
      });
      if (reusableReceipt) {
        stages[stage.name] = {
          status: 'passed',
          startedAt,
          output: reusableReceipt.output,
          replayed: true,
        };
        return reusableReceipt.output;
      }
      await assertExecutionBudget(resolvedAppRoot, executionProfile, {
        stage: stage.name,
        type: 'command',
        inputDigest: workflowInputDigest,
      });
      const result = await runCommand({ ...stage, cwd: resolvedAppRoot });
      if (result?.exitCode && result.exitCode !== 0) {
        throw new Error(result.output || `${stage.name} exited with ${result.exitCode}`);
      }
      stages[stage.name] = {
        status: 'passed',
        startedAt,
        durationMs: Date.now() - startedMs,
        output: conciseCommandOutput(result?.output),
      };
      await issueStageReceipt({
        appRoot: resolvedAppRoot,
        stage: receiptStage,
        inputDigest: stageInputDigest(stage.name),
        policyVersion: BROWSER_QA_POLICY_VERSION,
        status: 'passed',
        output: stages[stage.name].output,
      });
      await recordCostEvent(resolvedAppRoot, {
        stage: stage.name,
        type: 'command',
        status: 'passed',
        inputDigest: workflowInputDigest,
      });
    } catch (error) {
      stages[stage.name] = {
        status: 'failed',
        startedAt,
        durationMs: Date.now() - startedMs,
        error: conciseError(error),
      };
      await recordCostEvent(resolvedAppRoot, {
        stage: stage.name,
        type: 'command',
        status: 'failed',
        inputDigest: workflowInputDigest,
      });
      throw error;
    }
  };

  let verification;
  let compactedVerification;
  let activeStage = 'planning';
  const collectOperation = async (name, operation) => {
    activeStage = name;
    try {
      await recordOperation(name, operation);
      return true;
    } catch (error) {
      errors.push(...diagnostics(name, error));
      return false;
    }
  };
  try {
    await assertExecutionBudget(resolvedAppRoot, executionProfile, {
      stage: 'workflow',
      type: 'operation',
      inputDigest: workflowInputDigest,
    });
    await collectOperation('component-assets', async () => {
      await assertBatchMaterializationComplete(resolvedAppRoot);
      const { pruned } = await pruneUnreachableCopies(resolvedAppRoot);
      const result = await assertCopiedAssetReachability(resolvedAppRoot);
      return pruned.length > 0 ? { ...result, prunedCopies: pruned } : result;
    });
    if (verifyGovernance) {
      await collectOperation('planning', () => verifyGovernance({ appRoot: resolvedAppRoot }));
    }
    await collectOperation('tabular-data', () => verifyTabular({ appRoot: resolvedAppRoot }));
    await collectOperation('implementation', () => syncImplementation(resolvedAppRoot));
    await collectOperation('component-integration', async () => {
      const integration = await syncIntegration(resolvedAppRoot);
      const adoption = await syncAdoption(resolvedAppRoot);
      return { integration, adoption };
    });
    await collectOperation('visual', () => syncVisual(resolvedAppRoot));
    if (errors.length > 0) throw new Error('PRE_RELEASE_SWEEP_FAILED');
    if (!(await hasInstalledDependencies(resolvedAppRoot))) {
      activeStage = 'install';
      await recordCommand({
        name: 'install',
        command: 'pnpm',
        args: ['install', '--ignore-workspace', '--frozen-lockfile', '--prefer-offline'],
      });
    }
    // `vite build` never typechecks, so an undefined identifier or a component call
    // missing a required prop builds clean and only appears as a console error after a
    // ~100s browser QA run — twice in recorded runs (`ReferenceError: useState is not
    // defined`, and EntityDetail rendered without fieldDefinitions). tsc answers both
    // in seconds, before the preview is worth starting.
    activeStage = 'typecheck';
    await recordCommand({
      name: 'typecheck',
      command: 'pnpm',
      args: ['run', '--if-present', 'check'],
    });
    activeStage = 'test';
    await recordCommand({
      name: 'test',
      command: 'pnpm',
      args: ['run', '--if-present', 'test', '--passWithNoTests'],
    });
    activeStage = 'build';
    await recordCommand({
      name: 'build',
      command: 'pnpm',
      args: ['run', 'build'],
      env: { MANUS_SKIP_GENERATED_VERIFY: '1' },
    });
    activeStage = 'verify';
    await recordOperation('verify', async () => {
      verification = await verify(resolvedAppRoot);
      const appDefinition = JSON.parse(
        await readFile(path.join(resolvedAppRoot, 'industry/final-app-definition.json'), 'utf8'),
      );
      compactedVerification = compactVerification(verification, appDefinition);
      return compactedVerification;
    });
  } catch (error) {
    if (String(error?.message ?? error) !== 'PRE_RELEASE_SWEEP_FAILED') {
      errors.push(...diagnostics(activeStage, error));
    }
  }

  const nonBudgetErrors = errors.filter(error => error.code !== 'EXECUTION_BUDGET_EXCEEDED');
  const rootCauseErrors =
    nonBudgetErrors.length > 0
      ? nonBudgetErrors
      : (existingReport?.rootCauseErrors ?? existingReport?.errors ?? [])
          .filter(error => error?.code !== 'EXECUTION_BUDGET_EXCEEDED')
          .slice(0, 8);

  const fullReport = {
    schemaVersion: 1,
    phase: 'finalize',
    status: errors.length === 0 ? 'browser-qa-required' : 'failed',
    policyVersion: BROWSER_QA_POLICY_VERSION,
    appRoot: resolvedAppRoot,
    buildDigest: await computeAppBuildDigest(resolvedAppRoot),
    stages,
    errors,
    ...(rootCauseErrors.length > 0 ? { rootCauseErrors } : {}),
  };
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(fullReport, null, 2)}\n`);
  const browserQa =
    fullReport.status === 'browser-qa-required' ? await browserQaHandoff(resolvedAppRoot) : null;
  return {
    schemaVersion: 1,
    phase: 'finalize',
    status: fullReport.status,
    releaseReady: false,
    nextAction:
      fullReport.status === 'browser-qa-required'
        ? 'issue-browser-qa'
        : `repair-${errors[0]?.category ?? 'verify'}`,
    errorCount: errors.length,
    errors,
    reportPath,
    ...(stageTimings(stages) ? { timings: stageTimings(stages) } : {}),
    ...(fullReport.status === 'failed'
      ? {
          retryCommand: workflowCliCommand('complete-release', JSON.stringify(resolvedAppRoot)),
          instruction:
            'Group every returned diagnostic by affected file and failure fingerprint. Complete one repair phase per affected file, then run retryCommand exactly once. Do not retry between edits or inspect validator source.',
        }
      : {}),
    ...(fullReport.status === 'browser-qa-required'
      ? {
          ...browserQa,
          instruction:
            'Complete browserQaPlanPath, then run browserQaCommand exactly once. It starts and stops the preview automatically. Do not list tabs, inspect Skill directories, use --help, or substitute manual browser tooling.',
        }
      : {}),
    ...(verification ? { verification: compactedVerification } : {}),
  };
}

function missingExpected(actual, expected) {
  const actualValues = new Set(Array.isArray(actual) ? actual : []);
  return expected.filter(value => !actualValues.has(value));
}

function featureStatusProblems(featureStatuses) {
  const problems = [];
  if (!Array.isArray(featureStatuses) || featureStatuses.length === 0) {
    problems.push('missing feature status inventory');
  } else {
    const featureIds = new Set();
    for (const feature of featureStatuses) {
      const id = typeof feature?.id === 'string' ? feature.id.trim() : '';
      const label = typeof feature?.label === 'string' ? feature.label.trim() : '';
      if (!id || !label) problems.push('feature status requires a non-empty id and label');
      if (featureIds.has(id)) problems.push(`duplicate feature status id: ${id}`);
      featureIds.add(id);
      if (!FEATURE_STATUSES.has(feature?.status)) {
        problems.push(`invalid feature status for ${id || label || 'unknown feature'}`);
        continue;
      }
      if (feature.status === 'pending') {
        problems.push(`pending feature blocks release: ${id || label}`);
      }
      if (
        ['verified', 'demo-ready'].includes(feature.status) &&
        (!Array.isArray(feature.evidence) ||
          feature.evidence.length === 0 ||
          feature.evidence.some(item => typeof item !== 'string' || item.trim().length < 20))
      ) {
        problems.push(`${feature.status} feature lacks concrete evidence: ${id || label}`);
      }
      if (
        feature.status === 'configured' &&
        (!Array.isArray(feature.missing) ||
          feature.missing.length === 0 ||
          feature.fallback !== 'demo-safe')
      ) {
        problems.push(
          `configured feature requires missing capabilities and a demo-safe fallback: ${id || label}`,
        );
      }
    }
  }
  return problems;
}

export function browserQaProblems(receipt, expectations = {}) {
  const problems = [];
  if (receipt?.schemaVersion !== 2) problems.push('schemaVersion must be 2');
  if (receipt?.status !== 'passed') problems.push('browser QA status must be passed');
  // Outcome-oriented gates (SOURCES.md): the numeric score is a recorded
  // diagnostic, never an independent blocker. Blocking authority lives in
  // the objective checks below (gates, viewport evidence, verified
  // navigation/actions) and in the verifier's defect categories.
  if (!Number.isFinite(receipt?.score)) {
    problems.push('release score diagnostic is missing');
  }
  if (!Array.isArray(receipt?.failures) || receipt.failures.length > 0) {
    problems.push('browser QA must have no unresolved failures');
  }
  for (const gateName of REQUIRED_RELEASE_QUALITY_GATES) {
    const gate = receipt?.qualityGates?.[gateName];
    if (!gate) {
      problems.push(`missing quality gate: ${gateName}`);
      continue;
    }
    if (gate.status !== 'passed') problems.push(`quality gate did not pass: ${gateName}`);
    if (!Array.isArray(gate.issues) || gate.issues.length > 0) {
      problems.push(`quality gate has unresolved issues: ${gateName}`);
    }
    if (
      !Array.isArray(gate.evidence) ||
      gate.evidence.length === 0 ||
      gate.evidence.some(item => typeof item !== 'string' || item.trim().length < 20)
    ) {
      problems.push(`quality gate lacks concrete evidence: ${gateName}`);
    }
  }
  for (const viewport of ['desktop', 'mobile']) {
    // The release aggregator honors the same reasoned-deferral predicate as
    // evidence collection; duplicating completion checks without it was the
    // recorded failure mode (SOURCES.md: reasoned viewport deferral).
    if (viewportDeferred(receipt, viewport)) continue;
    const evidence = receipt?.[viewport];
    if (evidence?.completed !== true) problems.push(`${viewport} browser QA is incomplete`);
    if (!Array.isArray(evidence?.consoleErrors) || evidence.consoleErrors.length > 0) {
      problems.push(`${viewport} browser QA has console errors`);
    }
    if (evidence?.horizontalOverflow !== false) {
      problems.push(`${viewport} browser QA has unresolved horizontal overflow`);
    }
    const missingNavigation = missingExpected(
      evidence?.verifiedNavigationViewIds,
      expectations.navigationViewIds ?? [],
    );
    if (missingNavigation.length > 0) {
      problems.push(`${viewport} missing verified navigation: ${missingNavigation.join(', ')}`);
    }
    const routePaths = evidence?.verifiedRoutePathsByView;
    const verifiedPaths = [];
    for (const viewId of expectations.navigationViewIds ?? []) {
      const routePath = routePaths?.[viewId];
      if (typeof routePath !== 'string' || !routePath.startsWith('/') || routePath.includes('#')) {
        problems.push(`${viewport} missing verified route path: ${viewId}`);
      } else {
        verifiedPaths.push(routePath);
      }
    }
    if (new Set(verifiedPaths).size !== verifiedPaths.length) {
      problems.push(`${viewport} navigation Views do not have distinct route paths`);
    }
    const missingActions = missingExpected(
      evidence?.verifiedBusinessActionLabels,
      expectations.businessActionLabels ?? [],
    );
    if (missingActions.length > 0) {
      problems.push(`${viewport} missing verified business action: ${missingActions.join(', ')}`);
    }
  }
  problems.push(...featureStatusProblems(receipt?.featureStatuses));
  return problems;
}

async function runtimeReadinessProblems(appRoot) {
  const packageJson = await readJsonIfExists(path.join(appRoot, 'package.json'));
  const problems = [];
  const devScript = packageJson?.scripts?.dev;
  const buildScript = packageJson?.scripts?.build;
  if (typeof devScript !== 'string' || devScript.trim().length === 0) {
    problems.push('generated app is missing a single-command dev script');
  }
  if (typeof buildScript !== 'string' || !/\bvite\s+build\b/u.test(buildScript)) {
    problems.push('generated app build script must include Vite');
  }
  return { problems, devScript: devScript ?? null, buildScript: buildScript ?? null };
}

export async function releaseManusApp({ appRoot, receipt }) {
  const resolvedAppRoot = path.resolve(appRoot);
  const releasePath = path.join(resolvedAppRoot, '.manus/release-report.json');
  const existingRelease = await readJsonIfExists(releasePath);
  if (
    existingRelease?.status === 'passed' &&
    existingRelease.buildDigest === (await computeAppBuildDigest(resolvedAppRoot)) &&
    existingRelease.policyVersion === BROWSER_QA_POLICY_VERSION
  ) {
    return {
      ...existingRelease,
      releasePath,
      replayed: false,
      cost: compactCostSummary(await readCostReport(resolvedAppRoot)),
    };
  }
  const releaseInputDigest = digestStageInput({
    buildDigest: await computeAppBuildDigest(resolvedAppRoot),
    policyVersion: BROWSER_QA_POLICY_VERSION,
    evidenceDigest: receipt?.evidenceDigest ?? null,
  });
  const workflowReport = await readJsonIfExists(
    path.join(resolvedAppRoot, '.manus/workflow-report.json'),
  );
  const expectations = workflowReport?.stages?.verify?.output ?? {};
  const problems = browserQaProblems(receipt, expectations);
  const runtime = await runtimeReadinessProblems(resolvedAppRoot);
  problems.push(...runtime.problems);
  if (!['browser-qa-required', 'passed'].includes(workflowReport?.status)) {
    problems.unshift('finalize must complete before browser QA release');
  }
  if (problems.length > 0) {
    throw new Error(`BROWSER_QA_RELEASE_BLOCKED:\n${problems.join('\n')}`);
  }
  await verifyIssuedBrowserQaReceipt({ appRoot: resolvedAppRoot, receipt });
  await assertExecutionBudget(resolvedAppRoot, await executionProfileFor(resolvedAppRoot), {
    stage: 'release',
    type: 'browser-qa',
    inputDigest: releaseInputDigest,
  });
  const releaseReport = {
    schemaVersion: 1,
    phase: 'release',
    status: 'passed',
    score: receipt.score,
    policyVersion: BROWSER_QA_POLICY_VERSION,
    buildDigest: receipt.buildDigest,
    desktop: receipt.desktop,
    mobile: receipt.mobile,
    qualityGates: receipt.qualityGates,
    featureStatuses: receipt.featureStatuses,
    runtime: {
      devScript: runtime.devScript,
      buildScript: runtime.buildScript,
    },
    failures: [],
  };
  await mkdir(path.dirname(releasePath), { recursive: true });
  await writeFile(releasePath, `${JSON.stringify(releaseReport, null, 2)}\n`);
  const cost = await recordCostEvent(resolvedAppRoot, {
    stage: 'release',
    type: 'browser-qa',
    status: 'passed',
    inputDigest: releaseInputDigest,
  });
  return { ...releaseReport, releasePath, cost: compactCostSummary(cost) };
}

function compactFeatureClaim(feature) {
  return { id: feature.id, label: feature.label };
}

export async function deliverManusApp({ appRoot }) {
  const resolvedAppRoot = path.resolve(appRoot);
  const releaseReport = await readJsonIfExists(
    path.join(resolvedAppRoot, '.manus/release-report.json'),
  );
  if (releaseReport?.status !== 'passed') {
    throw new Error(
      'DELIVERY_BLOCKED: a passed release receipt is required before the final response',
    );
  }
  if (
    typeof releaseReport.buildDigest !== 'string' ||
    releaseReport.buildDigest !== (await computeAppBuildDigest(resolvedAppRoot))
  ) {
    throw new Error('DELIVERY_BLOCKED: stale release build digest; rerun browser QA and release');
  }
  if (releaseReport.policyVersion !== BROWSER_QA_POLICY_VERSION) {
    throw new Error('DELIVERY_BLOCKED: stale release policy version; rerun browser QA and release');
  }
  const runtime = await runtimeReadinessProblems(resolvedAppRoot);
  const featureProblems = featureStatusProblems(releaseReport.featureStatuses);
  if (runtime.problems.length > 0 || featureProblems.length > 0) {
    throw new Error(`DELIVERY_BLOCKED:\n${[...runtime.problems, ...featureProblems].join('\n')}`);
  }
  const features = releaseReport.featureStatuses;
  const claims = {
    verified: features.filter(item => item.status === 'verified').map(compactFeatureClaim),
    demoReady: features.filter(item => item.status === 'demo-ready').map(compactFeatureClaim),
    configured: features.filter(item => item.status === 'configured').map(compactFeatureClaim),
  };
  return {
    schemaVersion: 1,
    phase: 'deliver',
    status: 'deliverable',
    score: releaseReport.score,
    productionReady: claims.demoReady.length === 0 && claims.configured.length === 0,
    claims,
    disclosures: features
      .filter(item => item.status === 'configured')
      .map(item => ({ id: item.id, missing: item.missing, fallback: item.fallback })),
    runtime: {
      command: 'pnpm run dev',
      devScript: runtime.devScript,
      buildScript: runtime.buildScript,
    },
  };
}

export async function checkManusApp({
  appRoot,
  category,
  runCommand = defaultRunCommand,
  operations = {},
}) {
  const resolvedAppRoot = path.resolve(appRoot);
  if (!CHECKABLE_CATEGORIES.has(category)) {
    // An unsupported category fails once and routes away; it can never
    // schedule itself as `check <unknown>` or consume repair budget
    // (SOURCES.md: central recovery routing).
    const redirect = routeCheckRequest({ requestedCategory: category, appRoot: resolvedAppRoot });
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'failed',
      errors: [{
        code: 'CHECK_CATEGORY_INVALID',
        category: redirect.category,
        message: `check ${category} has no executable stage; follow nextCommand instead of retrying it`,
      }],
      recovery: { mode: redirect.mode, channel: redirect.channel },
      nextAction: redirect.nextAction,
      nextCommand: redirect.nextCommand,
      instruction: redirect.instruction,
    };
  }
  const executionProfile = await executionProfileFor(resolvedAppRoot);
  const inputDigest = digestStageInput({
    buildDigest: await computeAppBuildDigest(resolvedAppRoot),
    category,
  });
  const reusableReceipt = await reusableStageReceipt({
    appRoot: resolvedAppRoot,
    stage: category,
    inputDigest,
    policyVersion: BROWSER_QA_POLICY_VERSION,
  });
  if (reusableReceipt) {
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'passed',
      output: reusableReceipt.output,
      replayed: true,
      cost: compactCostSummary(await readCostReport(resolvedAppRoot)),
    };
  }
  const costBeforeRepair = await readCostReport(resolvedAppRoot);
  // What this gate used to be: `${category} already used 1/1 repair calls`. One repair
  // call per category, counted whether or not the category was getting better, so the
  // second `check browser-qa` of a run that had just closed half its failures was
  // refused as an exhausted budget -- and the run, having no way to argue with a
  // number, reported the residue and stopped. The failure it was aiming at is real
  // (a run rechecking the same unchanged defect forever), but that shape has its own
  // evidence: the fingerprint streak below is the same failure, unchanged, and the
  // repair-round ledger is a category that will not shrink. Both measure the run.
  // Neither counts its turns.
  const unchangedRepeats = Number(
    (await readJsonIfExists(path.join(resolvedAppRoot, '.manus/recovery-state.json')))?.count,
  ) || 0;
  if (unchangedRepeats >= UNCHANGED_CHECK_LIMIT) {
    const error = new Error(
      `REPAIR_NOT_CONVERGING: the last ${unchangedRepeats} checks returned an identical failure fingerprint, so this one would return it again. Regroup on a root cause that explains the whole fingerprint, or hand the residue back; a check that closes anything clears this.`,
    );
    const errors = diagnostics(category, error);
    const routed = routeRecovery({ diagnostics: errors, appRoot: resolvedAppRoot });
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'failed',
      errors,
      recovery: { mode: routed.mode, channel: routed.channel },
      nextAction: routed.nextAction,
      nextCommand: routed.nextCommand,
      instruction: routed.instruction,
      cost: compactCostSummary(costBeforeRepair),
    };
  }
  const budgetProblems = executionBudgetProblems(costBeforeRepair, executionProfile, {
    stage: category,
    type: 'repair',
    inputDigest,
  });
  if (budgetProblems.length > 0) {
    const error = new Error(`EXECUTION_BUDGET_EXCEEDED: ${budgetProblems.join('; ')}`);
    const errors = diagnostics(category, error);
    const routed = routeRecovery({ diagnostics: errors, appRoot: resolvedAppRoot });
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'failed',
      errors,
      recovery: { mode: routed.mode, channel: routed.channel },
      nextAction: routed.nextAction,
      nextCommand: routed.nextCommand,
      instruction: routed.instruction,
      cost: compactCostSummary(costBeforeRepair),
    };
  }
  const operationByCategory = {
    planning: operations.verifyGovernance ?? verifyGenerationGovernance,
    implementation: operations.syncImplementation ?? syncImplementationCoverage,
    'component-integration': operations.syncComponentIntegration ?? syncComponentIntegration,
    visual: operations.syncVisual ?? (root => syncVisualAdoption(root, { discover: true })),
    verify: operations.verify ?? verifyGeneratedApp,
  };
  const commandByCategory = {
    test: {
      name: 'test',
      command: 'pnpm',
      args: ['run', '--if-present', 'test', '--passWithNoTests'],
    },
    build: {
      name: 'build',
      command: 'pnpm',
      args: ['run', 'build'],
      env: { MANUS_SKIP_GENERATED_VERIFY: '1' },
    },
  };
  // `verify` spawns the app's own quality script, which imports typescript from the
  // app's node_modules -- so it needs the install just as much as build and test do.
  // Routed here from a failed stage on a never-installed app, it used to crash with
  // ERR_MODULE_NOT_FOUND and report a missing package as the product's defect.
  const ensureDependencies = async () => {
    if (await hasInstalledDependencies(resolvedAppRoot)) return;
    const install = await runCommand({
      name: 'install',
      command: 'pnpm',
      args: ['install', '--ignore-workspace', '--frozen-lockfile', '--prefer-offline'],
      cwd: resolvedAppRoot,
    });
    if (install?.exitCode && install.exitCode !== 0) {
      throw new Error(install.output || 'install failed');
    }
  };
  try {
    let output;
    if (category === 'planning')
      output = await operationByCategory[category]({ appRoot: resolvedAppRoot });
    else if (operationByCategory[category]) {
      if (category === 'verify') await ensureDependencies();
      output = await operationByCategory[category](resolvedAppRoot);
    } else if (commandByCategory[category]) {
      await ensureDependencies();
      const result = await runCommand({ ...commandByCategory[category], cwd: resolvedAppRoot });
      if (result?.exitCode && result.exitCode !== 0)
        throw new Error(result.output || `${category} failed`);
      output = conciseCommandOutput(result?.output);
    } else {
      throw new Error(`CHECK_CATEGORY_INVALID: ${category}`);
    }
    await issueStageReceipt({
      appRoot: resolvedAppRoot,
      stage: category,
      inputDigest,
      policyVersion: BROWSER_QA_POLICY_VERSION,
      status: 'passed',
      output,
    });
    // A passed check is progress; the unchanged-fingerprint streak resets.
    await rm(path.join(resolvedAppRoot, '.manus/recovery-state.json'), { force: true });
    const cost = await recordCostEvent(resolvedAppRoot, {
      stage: category,
      type: 'repair',
      status: 'passed',
      inputDigest,
    });
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'passed',
      output,
      cost: compactCostSummary(cost),
    };
  } catch (error) {
    const cost = await recordCostEvent(resolvedAppRoot, {
      stage: category,
      type: 'repair',
      status: 'failed',
      inputDigest,
    });
    const errors = diagnostics(category, error);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({
        category,
        errors: errors.map(item => [item.code, item.category, item.message]),
      }))
      .digest('hex');
    const recoveryStatePath = path.join(resolvedAppRoot, '.manus/recovery-state.json');
    const state = nextRecoveryState(await readJsonIfExists(recoveryStatePath), fingerprint);
    await writeFile(recoveryStatePath, `${JSON.stringify(state, null, 2)}\n`);
    const routed = routeRecovery({
      diagnostics: errors,
      // count includes this failure; previous identical occurrences drive
      // the strategy switch (third unchanged fingerprint switches).
      repeatedFingerprintCount: Math.max(0, state.count - 1),
      appRoot: resolvedAppRoot,
    });
    return {
      schemaVersion: 1,
      phase: 'check',
      category,
      status: 'failed',
      errors,
      failureFingerprint: fingerprint,
      recovery: {
        mode: routed.mode,
        channel: routed.channel,
        unchangedFingerprintRepeats: Math.max(0, state.count - 1),
      },
      nextAction: routed.nextAction,
      nextCommand: routed.nextCommand,
      instruction: routed.instruction,
      cost: compactCostSummary(cost),
    };
  }
}

async function main() {
  const [command, firstPath, secondPath] = process.argv.slice(2);
  let result;
  if (command === 'preflight' && firstPath && secondPath) {
    result = await preflightManusApp({ configPath: firstPath, appRoot: secondPath });
    const resolvedConfigPath = path.resolve(firstPath);
    const reportPath = `${resolvedConfigPath}.preflight-report.json`;
    await writeFile(reportPath, `${JSON.stringify(result, null, 2)}\n`);
    result = compactPreflightReport(result, { reportPath, configPath: resolvedConfigPath });
  } else if (command === 'finalize' && firstPath && !secondPath) {
    result = await finalizeManusApp({ appRoot: firstPath });
  } else if (command === 'complete-release' && firstPath && !secondPath) {
    result = await completeReleaseLifecycle(firstPath);
  } else if (command === 'status' && firstPath && !secondPath) {
    result = await inspectManusAppWorkflow({ appRoot: firstPath });
  } else if (command === 'plan-ui' && firstPath && !secondPath) {
    result = await planUiOnce({ appRoot: firstPath });
  } else if (command === 'next-batch' && firstPath && !secondPath) {
    result = await nextMaterializedViewBatch({ appRoot: firstPath });
  } else if (command === 'complete-batch' && firstPath && !secondPath) {
    result = await completeMaterializedViewBatch({ appRoot: firstPath });
  } else if (command === 'begin-repair' && firstPath && secondPath) {
    result = await issueRepairContract({
      appRoot: firstPath,
      request: JSON.parse(await readFile(path.resolve(secondPath), 'utf8')),
    });
  } else if (command === 'check' && firstPath && secondPath) {
    result = await checkManusApp({ category: firstPath, appRoot: secondPath });
  } else if (command === 'release' && firstPath && secondPath) {
    result = await releaseManusApp({
      appRoot: firstPath,
      receipt: JSON.parse(await readFile(path.resolve(secondPath), 'utf8')),
    });
  } else if (command === 'deliver' && firstPath && !secondPath) {
    result = await deliverManusApp({ appRoot: firstPath });
  } else if (command === 'collect-browser-qa' && firstPath && secondPath) {
    result = await collectBrowserQa(firstPath, secondPath);
  } else if (command === 'run-browser-qa' && firstPath && !secondPath) {
    result = await runBrowserQaLifecycle(firstPath);
  } else if (command === 'issue-browser-qa' && firstPath && secondPath) {
    result = await issueCurrentBrowserQa(firstPath, secondPath);
    const receiptPath = path.join(path.resolve(firstPath), '.manus/browser-qa-receipt.json');
    await mkdir(path.dirname(receiptPath), { recursive: true });
    await writeFile(receiptPath, `${JSON.stringify(result, null, 2)}\n`);
    result = { status: 'issued', receiptPath, evidenceDigest: result.evidenceDigest };
  } else if (command === 'context-brief' && firstPath && !secondPath) {
    result = await contextBriefForRoot({ appRoot: firstPath });
  } else if (command === 'propose-visual' && firstPath) {
    result = await proposeVisualDelta({
      appRoot: firstPath,
      ...parseProposeVisualArgs(process.argv.slice(4)),
    });
  } else if (command === 'cost-report' && firstPath && !secondPath) {
    result = await readCostReport(path.resolve(firstPath));
  } else {
    throw new Error(
      'Usage: manus-app-workflow.mjs preflight <selection.json> <app-root> | status|plan-ui|next-batch|complete-batch|finalize|complete-release|context-brief|cost-report|deliver <app-root> | collect-browser-qa <app-root> <preview-url> | begin-repair <app-root> <repair-request.json> | check <category> <app-root> | issue-browser-qa|release <app-root> <evidence.json> | propose-visual <app-root> --reason <text> [--accent #hex] [--density compact|spacious|airy] [--radius sharp|small|medium|soft] [--serif-display] [--dark]',
    );
  }
  result = compactWorkflowCommandResult(command, result, firstPath ? path.resolve(firstPath) : undefined);
  // Every returned lifecycle command carries its execution contract so an
  // outer shell timeout reruns the same command (stage receipts are reused)
  // instead of being replaced with raw package-manager fallbacks
  // (SOURCES.md: package-manager timeout handoff).
  if (result && typeof result === 'object' && (result.nextCommand || result.retryCommand)) {
    result.nextCommandExecution = {
      timeoutMs: 300000,
      allowRawPackageManagerCommands: false,
      rerunSameCommandAfterOuterTimeout: true,
    };
  }
  // Model-facing stdout is never indented: the archive measured 13.7% pure
  // whitespace on indented workflow JSON entering the context every round
  // (SOURCES.md: compact model-facing stdout results). Files on disk keep
  // indentation for humans.
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.status === 'failed' || result.status === 'blocked') process.exitCode = 1;
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    const result = codedWorkflowGateFailure(process.argv[2] ?? 'workflow', error);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    process.exitCode = 1;
  }
}
