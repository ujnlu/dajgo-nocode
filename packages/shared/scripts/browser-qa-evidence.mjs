import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const SOURCE_ROOTS = ['client/src', 'server', 'industry'];
const SOURCE_EXTENSIONS = new Set(['.css', '.js', '.jsx', '.json', '.mjs', '.ts', '.tsx']);
const MEDIA_ROLES = new Set(['hero', 'product', 'property', 'listing', 'content']);
const OPERATION_MODES = new Set(['create', 'targeted-improvement', 'redesign']);
const TERMINAL_KINDS = new Set(['surface', 'form', 'navigation', 'state', 'download', 'denial']);
const REFERENCE_DECISIONS = new Set(['adopt', 'adapt', 'ignore']);
export const BROWSER_QA_POLICY_VERSION = 25;
const TEXTAREA_FIELD_TYPES = new Set(['richtext', 'longtext']);

export function browserQaFieldSelector(field) {
  const name = String(field?.name ?? '').replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  const element = TEXTAREA_FIELD_TYPES.has(String(field?.type ?? '').toLowerCase())
    ? 'textarea'
    : 'input';
  return `${element}[name="${name}"]`;
}

// Reasoned viewport deferral (SOURCES.md): a non-desktop viewport carrying
// both scopeStatus 'user-deferred' and a concrete scopeReason is excluded
// from completion checks consistently across evidence, provenance, visual
// coverage, and release aggregation. Desktop can never be deferred, and an
// unexplained or malformed incomplete viewport remains blocking.
export function viewportDeferred(container, viewportName) {
  if (viewportName === 'desktop') return false;
  const viewport = container?.[viewportName];
  return viewport?.scopeStatus === 'user-deferred'
    && typeof viewport?.scopeReason === 'string'
    && viewport.scopeReason.trim().length >= 12;
}

// Not `user-deferred`. That status means a person decided this product does not need a
// mobile audit, and `viewportDeferred` excludes the viewport from the release verdict;
// writing it for a round the collector merely skipped for speed would put a decision
// nobody made into the receipt, and would let a green verdict be issued over a viewport
// nothing looked at. This one says only "not collected yet". It is never deferred, never
// a pass, and only ever appears on a round whose desktop already failed.
export const MOBILE_PENDING_STATUS = 'pending-desktop-pass';

export function mobileCollectionPending(container) {
  return container?.mobile?.scopeStatus === MOBILE_PENDING_STATUS;
}

function malformedDeferralProblems(container) {
  const problems = [];
  for (const viewportName of ['desktop', 'mobile']) {
    const scopeStatus = container?.[viewportName]?.scopeStatus;
    if (scopeStatus === undefined) continue;
    if (viewportName === 'mobile' && scopeStatus === MOBILE_PENDING_STATUS) continue;
    if (viewportName === 'desktop') {
      problems.push('desktop browser QA cannot be deferred');
    } else if (!viewportDeferred(container, viewportName)) {
      problems.push(
        `${viewportName} deferral requires scopeStatus 'user-deferred' and a concrete scopeReason`,
      );
    }
  }
  return problems;
}

const BLOCKER_FIELDS = [
  ['hiddenCriticalControls', 'hidden critical control'],
  ['visibleInertControls', 'visible inert control'],
  ['searchBindingFailures', 'fake search binding'],
  ['duplicateSemanticSections', 'duplicate semantic section'],
  ['chartFailures', 'chart data binding failure'],
  ['controlLayoutFailures', 'control layout failure'],
  ['disclosureFailures', 'disclosure control failure'],
  ['formProjectionFailures', 'form projection failure'],
  ['identityFailures', 'identity switching failure'],
  ['inertActionFailures', 'inert business action'],
  ['mapFailures', 'map readiness failure'],
  ['pageHierarchyFailures', 'page hierarchy failure'],
  ['periodFailures', 'period scope failure'],
  ['unnamedInteractiveControls', 'unnamed interactive control'],
  ['undersizedTouchTargets', 'undersized touch target'],
  ['unverifiedBusinessActionLabels', 'unverified business action'],
  ['unverifiedBusinessActionTargets', 'unverified route business action'],
  ['routeStateFailures', 'route state failure'],
];

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

// `roots` and `extensions` are parameters with the shipped values as defaults, so every
// existing caller digests exactly what it digested before. They exist for one caller:
// `compilerVerifyKey` in `stages.mjs` needs the same walk over a *different* set of
// directories, and a second copy of this walker is how the two would come to disagree
// about what a source file is.
export async function sourceFiles(root, { roots = SOURCE_ROOTS, extensions = SOURCE_EXTENSIONS } = {}) {
  const files = [];
  const wanted = extensions instanceof Set ? extensions : new Set(extensions);
  const visit = async directory => {
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch (error) {
      if (error?.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (wanted.has(path.extname(entry.name))) files.push(absolute);
    }
  };
  for (const relative of roots) await visit(path.join(root, relative));
  return files.sort();
}

export async function computeAppBuildDigest(appRoot, options) {
  const files = await sourceFiles(appRoot, options);
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(path.relative(appRoot, file));
    hash.update(await readFile(file));
  }
  return hash.digest('hex');
}

function imageProblems(observation) {
  const problems = [];
  for (const viewport of ['desktop', 'mobile']) {
    if (viewportDeferred(observation, viewport)) continue;
    // Nothing was collected, so there are no images to judge. The missing viewport is
    // reported once by `viewportProblems`, not again per image rule.
    if (viewport === 'mobile' && mobileCollectionPending(observation)) continue;
    const images = observation?.[viewport]?.images ?? [];
    const sourcesByRecord = new Map();
    for (const image of images) {
      if (!MEDIA_ROLES.has(image?.role)) continue;
      const minimumWidth = image.role === 'hero' ? 1200 : 600;
      if (!Number.isFinite(image.width) || image.width < minimumWidth) {
        problems.push(`${viewport} ${image.role} image is below ${minimumWidth}px: ${image.src}`);
      }
      if (/\/(?:property|product|listing|hero)[^/]*\.svg(?:$|\?)/iu.test(image.src ?? '')) {
        problems.push(`${viewport} placeholder media is not releasable: ${image.src}`);
      }
      if (image.recordId && image.src) {
        const records = sourcesByRecord.get(image.src) ?? new Set();
        records.add(image.recordId);
        sourcesByRecord.set(image.src, records);
      }
    }
    for (const [src, records] of sourcesByRecord) {
      if (records.size > 1) problems.push(`${viewport} heterogeneous records reuse one image: ${src}`);
    }
  }
  return problems;
}

function stringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0);
}

// The line the control was written on, appended to the finding that names it.
//
// Two audits report a business control by a key alone -- `restaurant-hub:update:编辑`,
// or the bare label `开始制作` -- and neither says where it is. The collector now
// records `data-loc` for exactly the controls it is about to report; this is where that
// reaches the reader. Findings whose text already carries `@ path:line:col` (everything
// `describe()` produces) are left alone.
function locate(finding, viewport) {
  if (finding.includes(' @ ')) return finding;
  const location = viewport?.businessActionSources?.[finding];
  return location ? `${finding} @ ${location}` : finding;
}

function viewportProblems(observation) {
  const problems = [...malformedDeferralProblems(observation)];
  for (const viewportName of ['desktop', 'mobile']) {
    if (viewportDeferred(observation, viewportName)) continue;
    // Said once, in the reader's terms. A viewport the collector skipped because desktop
    // failed is genuinely missing every blocker field, and enumerating them produces a
    // dozen `mobile is missing chartFailures evidence` lines that describe the skip
    // rather than the product. It still blocks: the round is not releasable, and the
    // reason is that half of it has not run yet.
    // Two shapes wear this status. A full round defers mobile outright and leaves a stub
    // with no finding arrays at all: enumerating them produces a dozen `mobile is missing
    // chartFailures evidence` lines that describe the skip rather than the product, so it
    // is said once and the viewport is skipped. An incremental round collects mobile over
    // the routes it reran, which is real findings without full coverage -- those are
    // reported like any other, and the coverage note stands beside them. Either way the
    // round is not releasable, and that is what the status means.
    if (viewportName === 'mobile' && mobileCollectionPending(observation)) {
      const partial = Array.isArray(observation?.mobile?.primaryTaskFlows);
      problems.push(partial
        ? `mobile was collected over this round's reran routes only (${
          observation.mobile.scopeReason ?? 'partial scope'
        }), so this observation cannot be released`
        : 'mobile was not collected on this round because desktop failed; it is collected '
          + 'once desktop is clean, so this observation cannot be released');
      if (!partial) continue;
    }
    const viewport = observation?.[viewportName];
    for (const [field, label] of BLOCKER_FIELDS) {
      if (!Array.isArray(viewport?.[field])) {
        problems.push(`${viewportName} is missing ${field} evidence`);
        continue;
      }
      for (const finding of viewport[field]) {
        problems.push(`${viewportName} ${label}: ${locate(String(finding), viewport)}`);
      }
    }
    if (!Array.isArray(viewport?.primaryTaskFlows) || viewport.primaryTaskFlows.length === 0) {
      problems.push(`${viewportName} is missing primary task flow evidence`);
      continue;
    }
    for (const flow of viewport.primaryTaskFlows) {
      const flowId = typeof flow?.id === 'string' && flow.id.trim() ? flow.id : 'unknown';
      if (
        flow?.status !== 'passed'
        || !stringArray(flow?.steps)
        || flow.steps.length < 2
        || !TERMINAL_KINDS.has(flow?.terminalKind)
        || typeof flow?.terminalResult !== 'string'
        || flow.terminalResult.trim().length < 20
      ) {
        problems.push(`primary task flow did not pass: ${viewportName} ${flowId}`);
      }
    }
    const derivedActionLabels = [...new Set(viewport.primaryTaskFlows
      .filter(flow => flow?.status === 'passed' && typeof flow?.businessActionLabel === 'string')
      .map(flow => flow.businessActionLabel.trim())
      .filter(Boolean))].sort();
    const declaredActionLabels = [...new Set(
      Array.isArray(viewport?.verifiedBusinessActionLabels) ? viewport.verifiedBusinessActionLabels : [],
    )].sort();
    if (JSON.stringify(derivedActionLabels) !== JSON.stringify(declaredActionLabels)) {
      problems.push(`${viewportName} verified business action labels do not match passing flows`);
    }
  }
  return problems;
}

function targetedImprovementProblems(observation) {
  if (observation?.operationMode !== 'targeted-improvement') return [];
  const problems = [];
  const contract = observation.changeContract;
  const regression = observation.regression;
  if (!stringArray(contract?.allowedSurfaces) || contract.allowedSurfaces.length === 0) {
    problems.push('change contract requires allowed surfaces');
  }
  if (!stringArray(contract?.preservedSurfaces) || contract.preservedSurfaces.length === 0) {
    problems.push('change contract requires preserved surfaces');
  }
  if (!Number.isFinite(contract?.baselineScore)) {
    problems.push('change contract requires a numeric baseline score');
  } else if (!Number.isFinite(observation?.score) || observation.score < contract.baselineScore) {
    problems.push(`candidate score ${String(observation?.score)} is below baseline ${contract.baselineScore}`);
  }
  if (!Number.isInteger(regression?.newP0) || regression.newP0 !== 0) {
    problems.push(`new P0 findings: ${String(regression?.newP0)}`);
  }
  if (!Number.isInteger(regression?.newP1) || regression.newP1 !== 0) {
    problems.push(`new P1 findings: ${String(regression?.newP1)}`);
  }
  if (!Array.isArray(regression?.preservedSurfaceRegressions)) {
    problems.push('preserved surface regressions are missing');
  } else if (regression.preservedSurfaceRegressions.length > 0) {
    problems.push(
      `preserved surface regressions: ${regression.preservedSurfaceRegressions.join(', ')}`,
    );
  }
  return problems;
}

function meaningfulText(value, minimum = 20) {
  return typeof value === 'string' && value.trim().length >= minimum;
}

function visualExecutionProblems(observation) {
  const review = observation?.visualReview;
  if (!review || typeof review !== 'object') return ['visual review is missing'];
  const problems = [];
  if (review.status !== 'passed') problems.push('visual review did not pass');
  // Score is a 0-15 diagnostic, not a threshold gate; objective defects
  // (unresolved issues, missing route reviews, incomplete coverage) block.
  if (!Number.isFinite(review.score) || review.score < 0 || review.score > 15) {
    problems.push(`visual execution score diagnostic must be between 0 and 15: ${String(review.score)}`);
  }
  if (!REFERENCE_DECISIONS.has(review.referenceDecision?.decision)) {
    problems.push('reference image decision must be adopt, adapt, or ignore');
  }
  if (!meaningfulText(review.referenceDecision?.reason)) {
    problems.push('reference image decision requires a concrete reason');
  }
  for (const field of ['signature', 'typography', 'color', 'responsiveTopology', 'mediaPolicy']) {
    if (!meaningfulText(review.strategy?.[field])) {
      problems.push(`visual strategy requires concrete ${field}`);
    }
  }
  const routeReviews = Array.isArray(review.routeReviews) ? review.routeReviews : [];
  const reviewedRoutes = new Set(routeReviews.map(item => item?.route));
  const reachableRoutes = new Set();
  for (const viewport of ['desktop', 'mobile']) {
    for (const route of Object.values(observation?.[viewport]?.verifiedRoutePathsByView ?? {})) {
      if (typeof route === 'string') reachableRoutes.add(route);
    }
  }
  for (const route of reachableRoutes) {
    if (!reviewedRoutes.has(route)) problems.push(`visual route review is missing: ${route}`);
  }
  for (const routeReview of routeReviews) {
    if (
      typeof routeReview?.route !== 'string'
      || !routeReview.route.startsWith('/')
      || !meaningfulText(routeReview.pageJob)
      || !meaningfulText(routeReview.composition)
      || !Array.isArray(routeReview.componentFamilies)
      || routeReview.componentFamilies.length === 0
    ) {
      problems.push(`visual route review is incomplete: ${String(routeReview?.route ?? 'unknown')}`);
    }
  }
  const coverage = Array.isArray(review.componentCoverage) ? review.componentCoverage : [];
  if (coverage.length === 0) problems.push('visual component coverage is missing');
  const mobileActive = !viewportDeferred(observation, 'mobile');
  for (const item of coverage) {
    const viewports = new Set(item?.viewports);
    if (
      !meaningfulText(item?.family, 2)
      || !Array.isArray(item?.states)
      || !item.states.includes('ready')
      || !viewports.has('desktop')
      || (mobileActive && !viewports.has('mobile'))
      || !Array.isArray(item?.evidenceSelectors)
      || item.evidenceSelectors.length === 0
    ) {
      problems.push(`visual component coverage is incomplete: ${String(item?.family ?? 'unknown')}`);
    }
  }
  if (!Array.isArray(review.rejectedPatterns) || review.rejectedPatterns.length < 2) {
    problems.push('visual review must name at least two rejected generic patterns');
  }
  if (!Array.isArray(review.unresolvedIssues) || review.unresolvedIssues.length > 0) {
    problems.push('visual review has unresolved issues');
  }
  return problems;
}

export function browserObservationProblems(observation) {
  const problems = [];
  if (observation?.schemaVersion !== 2) problems.push('browser observation schemaVersion must be 2');
  if (!OPERATION_MODES.has(observation?.operationMode)) {
    problems.push('operationMode must be create, targeted-improvement, or redesign');
  }
  problems.push(...viewportProblems(observation));
  return problems;
}

async function provenanceProblems(appRoot, observation) {
  const problems = [];
  const provenance = observation?.provenance;
  if (provenance?.collector !== 'manus-playwright-collector' || provenance?.collectorVersion !== BROWSER_QA_POLICY_VERSION) {
    problems.push(`evidence must come from manus-playwright-collector version ${BROWSER_QA_POLICY_VERSION}`);
  }
  if (!Number.isFinite(Date.parse(provenance?.capturedAt))) {
    problems.push('collector capturedAt is missing or invalid');
  }
  if (!/^https?:\/\//iu.test(provenance?.targetUrl ?? '')) {
    problems.push('collector targetUrl must be http or https');
  }
  if (typeof provenance?.observationDigest !== 'string' || provenance.observationDigest.length !== 64) {
    problems.push('collector observation digest is missing');
  } else {
    const unsignedObservation = {
      ...observation,
      provenance: { ...provenance, observationDigest: undefined },
    };
    delete unsignedObservation.issuer;
    delete unsignedObservation.buildDigest;
    delete unsignedObservation.evidenceDigest;
    delete unsignedObservation.provenance.observationDigest;
    if (provenance.observationDigest !== digest(unsignedObservation)) {
      problems.push('collector observation digest is invalid');
    }
  }
  const activeViewports = ['desktop', 'mobile'].filter(
    viewport => !viewportDeferred(observation, viewport),
  );
  if (!Array.isArray(provenance?.artifacts) || provenance.artifacts.length < activeViewports.length) {
    problems.push(`collector requires artifacts for: ${activeViewports.join(', ')}`);
    return problems;
  }
  const resolvedRoot = path.resolve(appRoot);
  const artifactPaths = new Set();
  for (const artifact of provenance.artifacts) {
    if (typeof artifact?.path !== 'string' || !artifact.path.trim()) {
      problems.push('collector artifact path is missing');
      continue;
    }
    const absolutePath = path.resolve(resolvedRoot, artifact.path);
    if (!absolutePath.startsWith(`${resolvedRoot}${path.sep}`)) {
      problems.push(`collector artifact escapes app root: ${artifact.path}`);
      continue;
    }
    if (artifactPaths.has(artifact.path)) {
      problems.push(`collector artifact path is duplicated: ${artifact.path}`);
      continue;
    }
    artifactPaths.add(artifact.path);
    try {
      const bytes = await readFile(absolutePath);
      const actualDigest = createHash('sha256').update(bytes).digest('hex');
      if (bytes.byteLength < 100) problems.push(`collector artifact is too small: ${artifact.path}`);
      if (artifact.sha256 !== actualDigest) problems.push(`collector artifact digest is stale: ${artifact.path}`);
    } catch (error) {
      problems.push(`collector artifact cannot be read: ${artifact.path} (${error?.code ?? 'unknown'})`);
    }
  }
  for (const viewport of activeViewports) {
    if (![...artifactPaths].some(artifactPath => artifactPath.includes(`/${viewport}.`))) {
      problems.push(`collector ${viewport} artifact is missing`);
    }
    if (![...artifactPaths].some(artifactPath => new RegExp(`/${viewport}-[^/]+\\.png$`, 'u').test(artifactPath))) {
      problems.push(`collector focused ${viewport} visual artifact is missing`);
    }
  }
  return problems;
}

export async function issueBrowserQaReceipt({ appRoot, observation }) {
  const observationProblems = browserObservationProblems(observation);
  if (observationProblems.length > 0) {
    throw new Error(`BROWSER_OBSERVATION_RELEASE_BLOCKED:\n${observationProblems.join('\n')}`);
  }
  const targetedProblems = targetedImprovementProblems(observation);
  if (targetedProblems.length > 0) {
    throw new Error(`TARGETED_IMPROVEMENT_RELEASE_BLOCKED:\n${targetedProblems.join('\n')}`);
  }
  const visualProblems = visualExecutionProblems(observation);
  if (visualProblems.length > 0) {
    throw new Error(`VISUAL_EXECUTION_RELEASE_BLOCKED:\n${visualProblems.join('\n')}`);
  }
  const problems = imageProblems(observation);
  if (problems.length > 0) throw new Error(`IMAGE_ASSET_RELEASE_BLOCKED:\n${problems.join('\n')}`);
  const provenanceIssues = await provenanceProblems(appRoot, observation);
  if (provenanceIssues.length > 0) {
    throw new Error(`BROWSER_PROVENANCE_RELEASE_BLOCKED:\n${provenanceIssues.join('\n')}`);
  }
  const buildDigest = await computeAppBuildDigest(appRoot);
  const payload = { ...observation, issuer: 'manus-browser-qa-tool', buildDigest };
  return { ...payload, evidenceDigest: digest(payload) };
}

export async function verifyIssuedBrowserQaReceipt({ appRoot, receipt }) {
  if (receipt?.issuer !== 'manus-browser-qa-tool') throw new Error('browser QA receipt was not tool-issued');
  const { evidenceDigest, ...payload } = receipt;
  if (evidenceDigest !== digest(payload)) throw new Error('browser QA evidence digest is invalid');
  if (receipt.buildDigest !== await computeAppBuildDigest(appRoot)) throw new Error('browser QA receipt has stale build digest');
  const observationProblems = browserObservationProblems(receipt);
  if (observationProblems.length > 0) {
    throw new Error(`BROWSER_OBSERVATION_RELEASE_BLOCKED:\n${observationProblems.join('\n')}`);
  }
  const targetedProblems = targetedImprovementProblems(receipt);
  if (targetedProblems.length > 0) {
    throw new Error(`TARGETED_IMPROVEMENT_RELEASE_BLOCKED:\n${targetedProblems.join('\n')}`);
  }
  const problems = imageProblems(receipt);
  if (problems.length > 0) throw new Error(`IMAGE_ASSET_RELEASE_BLOCKED:\n${problems.join('\n')}`);
  const provenanceIssues = await provenanceProblems(appRoot, receipt);
  if (provenanceIssues.length > 0) {
    throw new Error(`BROWSER_PROVENANCE_RELEASE_BLOCKED:\n${provenanceIssues.join('\n')}`);
  }
  return receipt;
}
