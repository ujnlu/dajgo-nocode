import path from 'node:path';
import { planContractSurfaces } from './plan-contract-surfaces.mjs';

export const LARGE_APP_LEAF_VIEW_COUNT = 13;
export const LARGE_APP_FAMILY_RANGE = { min: 6, max: 10 };
const TASK_TOPOLOGIES = new Set([
  'analytics',
  'calendar',
  'configuration',
  'record-dossier',
  'resource-matrix',
  'risk-worklist',
  'workflow-queue',
]);

const FAMILY_CATALOG = [
  { id: 'narrative-landing', useWhen: 'A public or brand-led page must establish meaning, trust, and a clear next action.' },
  { id: 'catalog-discovery', useWhen: 'People compare a visual or structured collection before opening one item.' },
  { id: 'service-conversion', useWhen: 'A public journey moves from explanation to an inquiry, booking, application, or purchase.' },
  { id: 'operations-command', useWhen: 'Operators need workload, exceptions, decisions, and next actions in one workspace.' },
  { id: 'queue-workbench', useWhen: 'The primary task is triage and progression through an ordered or filtered queue.' },
  { id: 'record-dossier', useWhen: 'One business object needs context, evidence, history, and authorized actions together.' },
  { id: 'scheduling-capacity', useWhen: 'Time, resources, assignments, or availability drive the main decision.' },
  { id: 'reconciliation-ledger', useWhen: 'Users compare expected and actual values, find discrepancies, and resolve them.' },
  { id: 'configuration-studio', useWhen: 'Users deliberately edit rules, structures, mappings, or reusable configuration.' },
  { id: 'analytics-observatory', useWhen: 'Trends, comparisons, drivers, and drill-down evidence lead the task.' },
];

function leafViews(appDefinition) {
  const contractPlan = planContractSurfaces(appDefinition?.app);
  if (contractPlan.routes.length > 0) {
    return contractPlan.routes.map(route => ({
      viewId: route.id,
      viewType: route.type,
      ...(typeof route.definition?.entity === 'string'
        ? { entity: route.definition.entity }
        : {}),
      ...(typeof route.definition?.config?.semanticVariant === 'string'
        ? { semanticVariant: route.definition.config.semanticVariant }
        : {}),
    }));
  }
  const surfaces = contractPlan.surfaces;
  const parentIds = new Set(surfaces.map(surface => surface.parentId).filter(Boolean));
  return surfaces
    .filter(surface => !parentIds.has(surface.id))
    .map(surface => ({
      viewId: surface.id,
      viewType: surface.type,
      ...(typeof surface.entity === 'string' ? { entity: surface.entity } : {}),
      ...(typeof surface.definition?.config?.semanticVariant === 'string'
        ? { semanticVariant: surface.definition.config.semanticVariant }
        : {}),
    }));
}

export const APP_SHELL_PATH = 'client/src/pages/Home.tsx';

// An authored plan gives every family its own product slice. Pointing them all at
// the shared shell caps a 6-10 family app at PRODUCT_SLICE_MAX_BYTES total, which no
// real page family fits, so PRODUCT_SLICE_TOO_LARGE became the default outcome
// instead of an edge case. The compiled plan already allocates per-family files;
// this keeps the authored plan on the same rule.
export function familyImplementationPath(familyId) {
  return `client/src/pages/families/${familyId}.tsx`;
}

// A compiled family could only pick from 2 tones x 3 densities x 2 header layouts —
// twelve layouts for every industry the catalog covers. The business surface must
// stay compiled, but the presentation around it does not have to be a dropdown, so
// each family also owns a chrome module it may author freely.
export function familyChromePath(implementationPath) {
  const extension = path.extname(implementationPath);
  return `${implementationPath.slice(0, -extension.length || undefined)}.chrome.tsx`;
}

export function createPageFamilyPlan({ appDefinition, audience }) {
  const views = leafViews(appDefinition);
  return {
    schemaVersion: 1,
    mode: 'ai-authored',
    // Who owns the shell: an authored plan leaves it to the model, a compiled plan
    // holds deterministic UI there and freezes it. Missing means a plan written
    // before this field existed, and those were all compiled.
    authoring: 'ai-authored',
    audience: audience ?? appDefinition?.audience ?? 'toc',
    thresholds: {
      largeAppLeafViewCount: LARGE_APP_LEAF_VIEW_COUNT,
      largeAppFamilyRange: LARGE_APP_FAMILY_RANGE,
    },
    familyCatalog: FAMILY_CATALOG,
    families: [],
    assignments: [],
    pendingViewIds: views.map(view => view.viewId),
    views,
  };
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`PAGE_FAMILY_PLAN_INVALID: ${label} is required`);
  }
}

export function validatePageFamilyPlan(plan, appDefinition) {
  if (plan?.mode !== 'ai-authored') {
    throw new Error('PAGE_FAMILY_PLAN_INVALID: mode must be ai-authored');
  }
  const expectedViews = leafViews(appDefinition);
  const expectedViewIds = expectedViews.map(view => view.viewId);
  const expectedViewById = new Map(expectedViews.map(view => [view.viewId, view]));
  const families = Array.isArray(plan?.families) ? plan.families : [];
  const assignments = Array.isArray(plan?.assignments) ? plan.assignments : [];
  const largeApp = expectedViewIds.length >= LARGE_APP_LEAF_VIEW_COUNT;
  const minimumFamilyCount = largeApp ? 6 : expectedViewIds.length > 0 ? 1 : 0;
  const maximumFamilyCount = largeApp ? 10 : Math.max(1, expectedViewIds.length);
  if (families.length < minimumFamilyCount || families.length > maximumFamilyCount) {
    throw new Error(
      largeApp
        ? 'PAGE_FAMILY_PLAN_INVALID: large apps require 6-10 page families'
        : `PAGE_FAMILY_PLAN_INVALID: expected ${minimumFamilyCount}-${maximumFamilyCount} page families`,
    );
  }
  const familyIds = new Set();
  for (const family of families) {
    for (const key of ['id', 'name', 'pageJob', 'topology', 'responsiveTransformation', 'componentStrategy', 'industrySignature', 'implementationPath', 'renderKey']) {
      requireText(family?.[key], `family.${key}`);
    }
    if (!Array.isArray(family?.reusableRegions) || family.reusableRegions.length === 0) {
      throw new Error('PAGE_FAMILY_PLAN_INVALID: family.reusableRegions is required');
    }
    if (familyIds.has(family.id)) {
      throw new Error(`PAGE_FAMILY_PLAN_INVALID: duplicate family ${family.id}`);
    }
    familyIds.add(family.id);
  }
  const assignedViewIds = new Set();
  const assignedVariantsByFamily = new Map();
  for (const assignment of assignments) {
    requireText(assignment?.viewId, 'assignment.viewId');
    requireText(assignment?.familyId, 'assignment.familyId');
    requireText(assignment?.semanticVariant, 'assignment.semanticVariant');
    if (!familyIds.has(assignment.familyId)) {
      throw new Error(`PAGE_FAMILY_PLAN_INVALID: unknown family ${assignment.familyId}`);
    }
    if (!expectedViewIds.includes(assignment.viewId)) {
      throw new Error(`PAGE_FAMILY_PLAN_INVALID: unknown View ${assignment.viewId}`);
    }
    if (assignedViewIds.has(assignment.viewId)) {
      throw new Error(`PAGE_FAMILY_PLAN_INVALID: duplicate View assignment ${assignment.viewId}`);
    }
    const family = families.find(candidate => candidate.id === assignment.familyId);
    const semanticVariants = Array.isArray(family?.semanticVariants)
      ? family.semanticVariants
      : [];
    const declaredVariant = semanticVariants.find(
      variant => variant?.id === assignment.semanticVariant,
    );
    if (!declaredVariant) {
      throw new Error(
        `PAGE_FAMILY_PLAN_INVALID: family ${assignment.familyId} does not declare semantic variant ${assignment.semanticVariant}`,
      );
    }
    requireText(
      declaredVariant.businessQuestion,
      `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.businessQuestion`,
    );
    requireText(
      declaredVariant.primaryResult,
      `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.primaryResult`,
    );
    requireText(
      declaredVariant.taskTopology,
      `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.taskTopology`,
    );
    if (!TASK_TOPOLOGIES.has(declaredVariant.taskTopology)) {
      throw new Error(
        `PAGE_FAMILY_PLAN_INVALID: unsupported taskTopology ${declaredVariant.taskTopology}`,
      );
    }
    requireText(
      declaredVariant.primaryDecision,
      `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.primaryDecision`,
    );
    requireText(
      declaredVariant.primaryAction,
      `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.primaryAction`,
    );
    if (!Array.isArray(declaredVariant.decisionSignals) || declaredVariant.decisionSignals.length < 2) {
      throw new Error(
        `PAGE_FAMILY_PLAN_INVALID: family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.decisionSignals requires at least two signals`,
      );
    }
    for (const [signalIndex, signal] of declaredVariant.decisionSignals.entries()) {
      requireText(
        signal,
        `family.${assignment.familyId}.semanticVariant.${assignment.semanticVariant}.decisionSignals.${signalIndex}`,
      );
    }
    const assignedVariants = assignedVariantsByFamily.get(assignment.familyId) ?? new Set();
    if (assignedVariants.has(assignment.semanticVariant)) {
      throw new Error(
        `PAGE_FAMILY_PLAN_INVALID: semantic variant ${assignment.semanticVariant} is reused inside family ${assignment.familyId}`,
      );
    }
    assignedVariants.add(assignment.semanticVariant);
    assignedVariantsByFamily.set(assignment.familyId, assignedVariants);
    const contractVariant = expectedViewById.get(assignment.viewId)?.semanticVariant;
    if (contractVariant !== assignment.semanticVariant) {
      throw new Error(
        `PAGE_FAMILY_PLAN_INVALID: View ${assignment.viewId} must persist semanticVariant ${assignment.semanticVariant} in final-app-definition.json`,
      );
    }
    assignedViewIds.add(assignment.viewId);
  }
  const missing = expectedViewIds.filter(viewId => !assignedViewIds.has(viewId));
  if (missing.length > 0 || (plan?.pendingViewIds ?? []).length > 0) {
    throw new Error(`PAGE_FAMILY_PLAN_INVALID: unassigned Views ${missing.join(', ')}`);
  }
  return plan;
}

const PAGE_FAMILY_PRESENTATION_KEYS = [
  'id', 'name', 'pageJob', 'topology', 'responsiveTransformation', 'industrySignature', 'viewIds',
];

export function isPageFamilyPresentationModule(source) {
  return /export\s+const\s+pageFamily\s*=/u.test(String(source ?? ''));
}

// The module's identity keys are generated and the family may not drop them: their type
// lives in a file the batch cannot write, so a dropped key surfaced as "not assignable
// to type 'PageFamilyPresentation'" two stages later, against code the model does not
// own. Check the shape where the edit happens and name the key. Presentation itself is
// not checked here — the family renders its own page, so there is no bounded recipe to
// validate.
export function pageFamilyPresentationDefects(source) {
  const text = String(source ?? '');
  if (!isPageFamilyPresentationModule(text)) return [];
  const defects = [];
  const parsed = parsePageFamilyPresentation(text);
  if (!parsed) {
    // An unparseable literal is not automatically wrong -- the author may have used
    // TypeScript the JSON reader cannot take -- so fall back to key presence and let
    // typecheck judge the rest.
    for (const key of PAGE_FAMILY_PRESENTATION_KEYS) {
      if (!new RegExp(`["']?${key}["']?\\s*:`, 'u').test(text)) {
        defects.push(`pageFamily.${key} is missing`);
      }
    }
    return defects;
  }
  for (const key of PAGE_FAMILY_PRESENTATION_KEYS) {
    if (parsed[key] === undefined) defects.push(`pageFamily.${key} is missing`);
  }
  return defects;
}

function parsePageFamilyPresentation(text) {
  const start = text.indexOf('{', text.search(/export\s+const\s+pageFamily\s*=/u));
  if (start < 0) return null;
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
