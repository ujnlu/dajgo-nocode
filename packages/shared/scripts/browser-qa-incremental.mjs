// Incremental browser QA (SOURCES.md): verified evidence is history, not a
// disposable byproduct. One full browser collection happens at final release;
// after a repair, only the failed and directly affected routes rerun, and
// everything else merges from the recorded observation. Safety invariant:
// the cache may only ever contribute PASSING evidence — every cached failure
// must be attributed to concrete views and those views must be in the rerun
// scope, otherwise the run widens to full. Shared-authority changes (shell,
// theme, runtime, server, anything not owned by one page family) always
// widen to full.

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { MOBILE_PENDING_STATUS, sourceFiles } from './browser-qa-evidence.mjs';

const FAILURE_ARRAY_FIELDS = [
  'hiddenCriticalControls',
  'duplicateSemanticSections',
  'chartFailures',
  'controlLayoutFailures',
  'inertActionFailures',
  'searchBindingFailures',
  'disclosureFailures',
  'identityFailures',
  'mapFailures',
  'formProjectionFailures',
  'pageHierarchyFailures',
  'periodFailures',
  'unnamedInteractiveControls',
  'undersizedTouchTargets',
  'visibleInertControls',
  'routeStateFailures',
];

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}

// Only the parts of the QA plan that change collection behavior. Score,
// visualReview, qualityGates, and featureStatuses are authored after
// collection and copied from the current plan on every run, so editing them
// must not force a full recollection.
export function collectionPlanDigest(plan) {
  return sha256(JSON.stringify(stable({
    operationMode: plan?.operationMode ?? 'create',
    desktopFlows: plan?.desktop?.primaryTaskFlows ?? [],
    mobileFlows: plan?.mobile?.primaryTaskFlows ?? [],
    mobileScope: {
      scopeStatus: plan?.mobile?.scopeStatus ?? null,
      scopeReason: plan?.mobile?.scopeReason ?? null,
    },
    changeContract: plan?.changeContract ?? null,
    regression: plan?.regression ?? null,
  })));
}

async function fileSha256IfExists(target) {
  try {
    return sha256(await readFile(target));
  } catch {
    return 'absent';
  }
}

async function readJsonIfExists(target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'));
  } catch {
    return null;
  }
}

// Family ownership: each page family owns its implementation module, an
// optional sibling sections module, and its declared family style. Every
// other source file is shared authority.
export async function familyOwnership(appRoot, knownViewIds = []) {
  const familyPlan = await readJsonIfExists(path.join(appRoot, 'industry/page-family-plan.json'));
  const styleArchitecture = await readJsonIfExists(path.join(appRoot, 'industry/style-architecture.json'));
  const families = Array.isArray(familyPlan?.families) ? familyPlan.families : [];
  const assignments = Array.isArray(familyPlan?.assignments) ? familyPlan.assignments : [];
  // No family plan is not the same as no ownership. A forge app has no families and
  // one authored module per View -- `client/src/pages/views/<viewId>.tsx` -- which is
  // the same relation a family has to the views it renders, one view wide. Returning
  // null here made `incrementalBrowserQaDecision` answer `no-recorded-evidence` on
  // every call, so every repair round of every forge run paid a full ~60s browser
  // pass to re-audit routes that had not changed. Everything outside those files is
  // still shared authority, so editing `App.tsx` or a shared component widens to a
  // full pass exactly as it does for a family.
  if (families.length === 0 || assignments.length === 0) return perViewOwnership(appRoot, knownViewIds);
  const viewsByFamily = {};
  for (const assignment of assignments) {
    if (!assignment?.viewId || !assignment?.familyId) continue;
    (viewsByFamily[assignment.familyId] ??= []).push(assignment.viewId);
  }
  const familyFiles = {};
  for (const family of families) {
    const files = new Set();
    if (typeof family.implementationPath === 'string' && family.implementationPath) {
      files.add(family.implementationPath);
      files.add(family.implementationPath.replace(/\.tsx?$/u, '.sections.tsx'));
    }
    const familyStyle = styleArchitecture?.familyStyles?.[family.id];
    if (typeof familyStyle === 'string' && familyStyle) files.add(familyStyle);
    familyFiles[family.id] = [...files].sort();
  }
  return ownershipDigests(appRoot, familyFiles, viewsByFamily);
}

// One View, one module, no plan: the forge layout.
//
// `knownViewIds` is the whole safety of this. The directory holds a module per View and
// also whatever the author factored out of them -- forge runs converge on a
// `views/shared.tsx` holding the EntityPage every page renders through. Keyed by
// filename alone, that file became a family owning a "view" called `shared`, so editing
// the component all fourteen pages share scoped the rerun to a route that does not
// exist and merged cached PASS evidence for all fourteen. Not a slow incremental run: a
// green verdict for pages nothing looked at after their shared component changed.
//
// A file that is not a declared View is not an owner, so it falls through to
// `sharedDigest` and any edit to it widens to a full pass -- which is what a file every
// page depends on should do.
async function perViewOwnership(appRoot, knownViewIds) {
  const known = new Set(knownViewIds ?? []);
  // Without the contract's own list there is no way to tell a View module from a helper,
  // and guessing is what produced the defect above. `null` means "no ownership", which
  // widens to a full collection.
  if (known.size === 0) return null;
  const viewsRoot = path.join(appRoot, 'client/src/pages/views');
  const entries = await readdir(viewsRoot).catch(() => []);
  const views = entries
    .filter(name => name.endsWith('.tsx') && known.has(name.replace(/\.tsx$/u, '')))
    .sort();
  if (views.length === 0) return null;
  const viewsByFamily = {};
  const familyFiles = {};
  for (const file of views) {
    const viewId = file.replace(/\.tsx$/u, '');
    viewsByFamily[viewId] = [viewId];
    familyFiles[viewId] = [path.join('client/src/pages/views', file)];
  }
  return ownershipDigests(appRoot, familyFiles, viewsByFamily);
}

// The digests both shapes return: one per owner, plus one over everything nobody owns.
async function ownershipDigests(appRoot, familyFiles, viewsByFamily) {
  const owned = new Set(Object.values(familyFiles).flat().map(file => path.normalize(file)));
  const sharedHash = createHash('sha256');
  for (const absolute of await sourceFiles(appRoot)) {
    const relative = path.relative(appRoot, absolute);
    if (owned.has(path.normalize(relative))) continue;
    sharedHash.update(relative);
    sharedHash.update(await readFile(absolute));
  }
  const familyDigests = {};
  for (const [familyId, files] of Object.entries(familyFiles)) {
    const hash = createHash('sha256');
    for (const file of files) {
      hash.update(file);
      hash.update(await fileSha256IfExists(path.join(appRoot, file)));
    }
    familyDigests[familyId] = hash.digest('hex');
  }
  return { sharedDigest: sharedHash.digest('hex'), familyDigests, viewsByFamily };
}

// A failure string is attributed when it names at least one known view id
// with a non-word boundary (or string edge) on both sides.
export function attributeFailureViews(message, knownViewIds) {
  const attributed = new Set();
  const text = String(message ?? '');
  for (const viewId of knownViewIds) {
    const index = text.indexOf(viewId);
    if (index === -1) continue;
    const before = index === 0 ? '' : text[index - 1];
    const after = index + viewId.length >= text.length ? '' : text[index + viewId.length];
    if (/[\w-]/u.test(before) || /[\w-]/u.test(after)) continue;
    attributed.add(viewId);
  }
  return attributed;
}

function flowViewId(flow, knownViewIds) {
  if (typeof flow?.viewId === 'string' && flow.viewId) return flow.viewId;
  const fromId = attributeFailureViews(flow?.id, knownViewIds);
  if (fromId.size === 1) return [...fromId][0];
  return null;
}

// Collect every view implicated by a cached viewport's failures. Returns
// null when any failure cannot be attributed — the caller must widen to a
// full collection because the cache could contribute non-passing evidence.
export function cachedFailureScope(viewportEvidence, knownViewIds) {
  if (!viewportEvidence || typeof viewportEvidence !== 'object') return null;
  if (viewportEvidence.scopeStatus === 'user-deferred') return new Set();
  // A viewport skipped because desktop failed was not audited at all, so there is no
  // evidence here to carry forward -- not passing evidence, and not attributable
  // failures either. `null` widens the next run to a full collection, which is the only
  // safe reading of "nothing was looked at": the alternative is an empty set, and an
  // empty set means "audited, nothing wrong".
  if (viewportEvidence.scopeStatus === MOBILE_PENDING_STATUS) return null;
  const scope = new Set();
  if ((viewportEvidence.consoleErrors ?? []).length > 0) return null;
  if (viewportEvidence.horizontalOverflow === true) return null;
  for (const field of FAILURE_ARRAY_FIELDS) {
    for (const finding of viewportEvidence[field] ?? []) {
      const views = attributeFailureViews(finding, knownViewIds);
      if (views.size === 0) return null;
      for (const viewId of views) scope.add(viewId);
    }
  }
  for (const target of viewportEvidence.unverifiedBusinessActionTargets ?? []) {
    const views = attributeFailureViews(target, knownViewIds);
    if (views.size === 0) return null;
    for (const viewId of views) scope.add(viewId);
  }
  const unverifiedLabels = viewportEvidence.unverifiedBusinessActionLabels ?? [];
  if (unverifiedLabels.length > 0) {
    // Labels are global strings; they are only attributable through the
    // matching route-scoped targets collected in the same run.
    const targetText = (viewportEvidence.unverifiedBusinessActionTargets ?? []).join('\n');
    for (const label of unverifiedLabels) {
      if (!targetText.includes(label)) return null;
    }
  }
  for (const flow of viewportEvidence.primaryTaskFlows ?? []) {
    if (flow?.status === 'passed') continue;
    const viewId = flowViewId(flow, knownViewIds);
    if (!viewId) return null;
    scope.add(viewId);
  }
  return scope;
}

export function incrementalBrowserQaDecision({
  cachedObservation,
  ledger,
  currentOwnership,
  currentContext,
  knownViewIds,
}) {
  const full = reason => ({ mode: 'full', reason });
  if (!cachedObservation || !ledger || !currentOwnership) return full('no-recorded-evidence');
  if (!Array.isArray(knownViewIds) || knownViewIds.length === 0) return full('no-known-views');
  for (const key of ['policyVersion', 'collectorDigest', 'targetUrl', 'collectionPlanDigest']) {
    if (ledger[key] !== currentContext[key]) return full(`${key}-changed`);
  }
  if (ledger.sharedDigest !== currentOwnership.sharedDigest) return full('shared-authority-changed');
  const previousFamilies = ledger.familyDigests ?? {};
  const scope = new Set();
  const familyIds = new Set([
    ...Object.keys(previousFamilies),
    ...Object.keys(currentOwnership.familyDigests),
  ]);
  for (const familyId of familyIds) {
    if (previousFamilies[familyId] === currentOwnership.familyDigests[familyId]) continue;
    const views = currentOwnership.viewsByFamily[familyId] ?? null;
    if (!views) return full('family-membership-changed');
    for (const viewId of views) scope.add(viewId);
  }
  // Attribution is per viewport, because reuse is per viewport. A viewport whose cached
  // evidence cannot be attributed has nothing safe to contribute and collects in full --
  // and that is a fact about that viewport's cache, not about the other one's.
  //
  // Widening the whole run on either answer is what deadlocked this. Mobile is skipped
  // on any round whose desktop failed, and a skipped viewport carries no evidence, so
  // `cachedFailureScope` answers `null` for it on every red round. The old loop read
  // that as "widen everything", which meant incremental collection could not engage
  // during a repair loop -- the one window it exists for. Measured on a two-app run:
  // 38 browser passes, 60-125s each, 100 minutes of them with desktop red, and
  // `collection.mode` was `full` every single time.
  //
  // Desktop reuses its own cache while it is red. Mobile pays one full pass on the
  // round it actually runs, which is the round desktop comes back clean -- so `passed`
  // still means both viewports were audited against the whole contract.
  const fullViewports = [];
  for (const viewport of ['desktop', 'mobile']) {
    const failed = cachedFailureScope(cachedObservation[viewport], knownViewIds);
    if (failed === null) {
      // Desktop is collected on every round; with no reusable desktop cache there is
      // nothing for an incremental run to be incremental about.
      if (viewport === 'desktop') return full('desktop-failures-unattributable');
      fullViewports.push(viewport);
      continue;
    }
    for (const viewId of failed) scope.add(viewId);
  }
  if (scope.size === 0) return full('no-affected-views');
  if (scope.size >= Math.max(2, Math.ceil(knownViewIds.length * 0.7))) {
    return full('scope-covers-most-views');
  }
  return {
    mode: 'affected-only',
    scopeViewIds: [...scope].sort(),
    ...(fullViewports.length > 0 ? { fullViewports } : {}),
  };
}

// Slices the per-view expectation lists to the rerun scope while preserving
// the full inventories the global checks compare against: the unexpected-
// reachable check and the navigation-count check need the complete picture,
// and the role audit keeps its full projections because it verifies the
// really rendered navigation.
export function sliceContractExpectations(expectations, scopeViewIds) {
  const scope = new Set(scopeViewIds);
  const inScope = item => scope.has(item?.viewId ?? item);
  return {
    ...expectations,
    navigationExpectedViewIds: expectations.navigation.map(item => item.viewId),
    navigationTotal: expectations.navigation.length,
    navigation: expectations.navigation.filter(inScope),
    mutationViews: (expectations.mutationViews ?? []).filter(inScope),
    temporalViews: (expectations.temporalViews ?? []).filter(inScope),
    geographicMapViewIds: (expectations.geographicMapViewIds ?? []).filter(id => scope.has(id)),
  };
}

function mergedFlows(cachedFlows, freshFlows, scope, knownViewIds) {
  const freshIds = new Set((freshFlows ?? []).map(flow => flow?.id).filter(Boolean));
  const kept = (cachedFlows ?? []).filter(flow => {
    if (flow?.id && freshIds.has(flow.id)) return false;
    const viewId = flowViewId(flow, knownViewIds);
    return viewId === null ? flow?.status === 'passed' : !scope.has(viewId);
  });
  return [...kept, ...(freshFlows ?? [])];
}

function targetViewScope(target, scope, routePathsToScopedViews) {
  const text = String(target ?? '');
  const prefix = text.split(':')[0] ?? '';
  if (scope.has(prefix)) return true;
  if (prefix.startsWith('route=')) {
    const route = prefix.slice('route='.length);
    return routePathsToScopedViews.has(route);
  }
  return false;
}

// Merge one viewport's evidence. The decision step guarantees the cache
// contributes only passing evidence: every cached failure's view is in
// scope, so the fresh sliced run re-audited it and the fresh failure arrays
// are authoritative alone.
export function mergeViewportEvidence({ cached, fresh, scopeViewIds, knownViewIds }) {
  if (fresh?.scopeStatus === 'user-deferred') return fresh;
  const scope = new Set(scopeViewIds);
  const cachedRoutePaths = cached?.verifiedRoutePathsByView ?? {};
  const routePathsToScopedViews = new Set(
    Object.entries(cachedRoutePaths)
      .filter(([viewId]) => scope.has(viewId))
      .map(([, routePath]) => routePath),
  );
  const keptRoutePaths = Object.fromEntries(
    Object.entries(cachedRoutePaths).filter(([viewId]) => !scope.has(viewId)),
  );
  const flows = mergedFlows(cached?.primaryTaskFlows, fresh?.primaryTaskFlows, scope, knownViewIds);
  const labels = [...new Set(flows
    .filter(flow => flow?.status === 'passed' && typeof flow?.businessActionLabel === 'string')
    .map(flow => flow.businessActionLabel.trim())
    .filter(Boolean))];
  const keptTargets = (cached?.verifiedBusinessActionTargets ?? [])
    .filter(target => !targetViewScope(target, scope, routePathsToScopedViews));
  return {
    ...fresh,
    primaryTaskFlows: flows,
    verifiedNavigationViewIds: [...new Set([
      ...(cached?.verifiedNavigationViewIds ?? []).filter(viewId => !scope.has(viewId)),
      ...(fresh?.verifiedNavigationViewIds ?? []),
    ])],
    verifiedRoutePathsByView: { ...keptRoutePaths, ...(fresh?.verifiedRoutePathsByView ?? {}) },
    verifiedBusinessActionLabels: labels,
    verifiedBusinessActionTargets: [...new Set([
      ...keptTargets,
      ...(fresh?.verifiedBusinessActionTargets ?? []),
    ])],
  };
}

export function mergeViewportArtifacts(cachedArtifacts, freshArtifacts) {
  const freshPaths = new Set((freshArtifacts ?? []).map(artifact => artifact?.path));
  return [
    ...(cachedArtifacts ?? []).filter(artifact => artifact?.path && !freshPaths.has(artifact.path)),
    ...(freshArtifacts ?? []),
  ];
}
