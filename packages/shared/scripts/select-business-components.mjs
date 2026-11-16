import { readFileSync } from 'node:fs';
import { planContractSurfaces } from './plan-contract-surfaces.mjs';

const DEFAULT_LIMIT = Number.POSITIVE_INFINITY;
const COMPILER_RENDERED_VIEW_TYPES = new Set([
  'BentoGridView', 'BookingView', 'CalendarView', 'CartView', 'CatalogView',
  'ComparisonView', 'DetailView', 'EntityDetail', 'EntityForm', 'EntityList',
  'FeatureComparisonView', 'GalleryView', 'LoginView', 'PageSection', 'ProfileView',
  'WorkflowView',
]);
const GENERIC_TERMS = new Set([
  'and',
  'before',
  'component',
  'data',
  'default',
  'for',
  'from',
  'into',
  'item',
  'items',
  'page',
  'record',
  'records',
  'the',
  'users',
  'view',
  'when',
  'with',
]);

function words(value) {
  return String(value ?? '')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word.length >= 3 && !GENERIC_TERMS.has(word));
}

function normalizeAliasTerm(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .trim();
}

function singularize(word) {
  if (word.length < 4 || !/^[a-z]+$/u.test(word)) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses') || word.endsWith('xes') || word.endsWith('zes')) return word.slice(0, -2);
  if (word.endsWith('ss')) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

// A missing or malformed registry falls back to plain lexical matching; the
// selection-recall regression tests fail loudly if the shipped file breaks.
function loadSemanticAliases() {
  try {
    const parsed = JSON.parse(
      readFileSync(new URL('../BusinessComponents/registry/semantic-aliases.json', import.meta.url), 'utf8'),
    );
    return {
      componentAliases: parsed?.componentAliases ?? {},
      synonymGroups: Array.isArray(parsed?.synonymGroups) ? parsed.synonymGroups : [],
    };
  } catch {
    return { componentAliases: {}, synonymGroups: [] };
  }
}

const SEMANTIC_ALIASES = loadSemanticAliases();
const CONCEPT_BY_TERM = new Map();
for (const [index, group] of SEMANTIC_ALIASES.synonymGroups.entries()) {
  for (const term of group) CONCEPT_BY_TERM.set(normalizeAliasTerm(term), index);
}

export function matchSemanticConcepts(entry, text) {
  const semanticTerms = new Set([
    ...words(entry.name),
    ...words(entry.description),
    ...words(entry.capabilities),
    ...words(entry.useWhen),
    ...words(entry.industryTags),
    ...words(entry.category),
  ]);
  const matched = [];
  const seenConcepts = new Set();
  for (const term of semanticTerms) {
    const singular = singularize(term);
    const concept = CONCEPT_BY_TERM.get(term) ?? CONCEPT_BY_TERM.get(singular);
    const conceptKey = concept ?? `term:${singular}`;
    if (seenConcepts.has(conceptKey)) continue;
    const variants = concept === undefined
      ? [term, singular]
      : [term, singular, ...SEMANTIC_ALIASES.synonymGroups[concept].map(normalizeAliasTerm)];
    const hit = [...new Set(variants)].find(variant => variant && text.includes(variant));
    if (hit === undefined) continue;
    seenConcepts.add(conceptKey);
    matched.push(hit);
  }
  return matched;
}

function componentAliasSurfaces(componentName, surfaces) {
  const aliases = SEMANTIC_ALIASES.componentAliases[componentName] ?? [];
  const compactAliases = aliases
    .map(alias => compactIdentifier(alias))
    .filter(alias => (/^[a-z0-9]+$/u.test(alias) ? alias.length >= 4 : alias.length >= 2));
  if (compactAliases.length === 0) return { surfaces: [], alias: undefined };
  let matchedAlias;
  const matched = surfaces.filter(surface => {
    const haystack = compactIdentifier(`${surface.type} ${surface.title ?? ''}`);
    const alias = compactAliases.find(candidate => haystack.includes(candidate));
    if (alias !== undefined && matchedAlias === undefined) matchedAlias = alias;
    return alias !== undefined;
  });
  return { surfaces: matched, alias: matchedAlias };
}

function reachableViewSurfaces(app) {
  const planned = planContractSurfaces(app).surfaces.map((surface, order) => ({
    id: surface.id,
    type: surface.type,
    order,
    ...(typeof surface.definition.title === 'string'
      ? { title: surface.definition.title }
      : {}),
    ...(typeof surface.entity === 'string' ? { entity: surface.entity } : {}),
  }));
  const plannedIds = new Set(planned.map(surface => surface.id));
  const compilerRenderedTopLevel = (app?.views ?? [])
    .filter(view => view?.id && COMPILER_RENDERED_VIEW_TYPES.has(view?.type) && !plannedIds.has(view.id))
    .map((view, index) => ({
      id: view.id,
      type: view.type,
      order: planned.length + index,
      ...(typeof view.title === 'string' ? { title: view.title } : {}),
      ...(typeof view.entity === 'string' ? { entity: view.entity } : {}),
    }));
  return [...planned, ...compilerRenderedTopLevel];
}

function compactIdentifier(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function surfaceMatchesComponent(surface, componentName) {
  const type = compactIdentifier(surface.type);
  const name = compactIdentifier(componentName);
  return (
    name === type ||
    name === `${type}view` ||
    (type.length >= 5 && name.endsWith(`${type}view`))
  );
}

function surfaceMatchQuality(surface, componentName) {
  const type = compactIdentifier(surface.type);
  const name = compactIdentifier(componentName);
  if (name === type) return 3;
  if (name === `${type}view`) return 2;
  if (type.length >= 5 && name.endsWith(`${type}view`)) return 1;
  return 0;
}

function deduplicateAutomaticSurfaceRenderers(candidates) {
  const claimedSurfaceIds = new Set();
  return candidates.filter(candidate => {
    const surfaceIds = candidate.suggestedSurfaces.map(surface => surface.id);
    if (surfaceIds.length === 0) return true;
    if (surfaceIds.every(id => claimedSurfaceIds.has(id))) return false;
    for (const id of surfaceIds) claimedSurfaceIds.add(id);
    return true;
  });
}

function requiredExactSurfaceComponents(surfaces, available) {
  const required = [];
  const seen = new Set();
  for (const surface of surfaces) {
    const match = [...available.values()]
      .map(entry => ({ entry, quality: surfaceMatchQuality(surface, entry.name) }))
      .filter(candidate => candidate.quality > 0)
      .sort(
        (left, right) =>
          right.quality - left.quality || left.entry.name.localeCompare(right.entry.name),
      )[0]?.entry;
    if (match && !seen.has(match.name)) {
      seen.add(match.name);
      required.push(match.name);
    }
  }
  return required;
}

function appSignals(appDefinition, pack) {
  const text = JSON.stringify(appDefinition ?? {})
    .normalize('NFKC')
    .toLocaleLowerCase('en');
  const app = appDefinition?.app ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const fields = entities.flatMap(entity => (Array.isArray(entity.fields) ? entity.fields : []));
  const actions = [
    ...(Array.isArray(app.actions) ? app.actions : []),
    ...entities.flatMap(entity => (Array.isArray(entity.actions) ? entity.actions : [])),
    ...planContractSurfaces(app).surfaces.flatMap(surface =>
      Array.isArray(surface.definition?.actions) ? surface.definition.actions : [],
    ),
  ];
  const surfaces = reachableViewSurfaces(app);
  const hasMutatingRecordAction = actions.some(action =>
    /create|update|edit|submit|add/iu.test(
      String(
        typeof action === 'string'
          ? action
          : action?.type ?? action?.id ?? action?.name ?? action?.label ?? '',
      ),
    ),
  );
  return {
    audience: pack?.audience ?? appDefinition?.audience ?? app.audience ?? 'tob',
    text,
    surfaces,
    hasEntities: entities.length > 0,
    hasFormSurface: surfaces.some(surface =>
      surfaceMatchesComponent(surface, 'EntityForm'),
    ),
    hasWritableFlow: hasMutatingRecordAction,
    hasTransitions: fields.some(
      field => Array.isArray(field?.transitions) && field.transitions.length > 0,
    ),
  };
}

function structuralReasons(name, signals) {
  const reasons = [];
  if (signals.audience !== 'toc' && signals.hasEntities && name === 'EntityList') {
    reasons.push('The app contract declares record entities.');
  }
  if (
    signals.audience !== 'toc' &&
    (signals.hasFormSurface || signals.hasWritableFlow) &&
    name === 'EntityForm'
  ) {
    reasons.push('The app contract declares a form surface or record mutation action.');
  }
  if (signals.audience !== 'toc' && signals.hasTransitions && name === 'KanbanBoard') {
    reasons.push('The app contract declares state transitions.');
  }
  return reasons;
}

function coreWorkflowPriority(name, signals) {
  if (signals.hasEntities && name === 'EntityList') return 3;
  if ((signals.hasFormSurface || signals.hasWritableFlow) && name === 'EntityForm') return 2;
  if (signals.hasTransitions && name === 'KanbanBoard') return 1;
  return 0;
}

export function selectBusinessComponents({
  requested,
  pack,
  appDefinition,
  catalog,
  limit = DEFAULT_LIMIT,
  allowedAutomaticComponents,
}) {
  const available = new Map((catalog ?? []).map(entry => [entry.name, entry]));
  const signals = appSignals(appDefinition, pack);
  if (Array.isArray(requested) && requested.length > 0) {
    const requiredSurfaceComponents = requiredExactSurfaceComponents(signals.surfaces, available)
      .filter(name => !requested.includes(name));
    const requiredWorkflowComponents = [
      ...(signals.audience !== 'toc' && signals.hasWritableFlow && available.has('EntityForm')
        ? ['EntityForm']
        : []),
    ].filter(name => !requested.includes(name) && !requiredSurfaceComponents.includes(name));
    const components = [...requested, ...requiredSurfaceComponents, ...requiredWorkflowComponents];
    return {
      mode: 'explicit',
      components,
      candidates: components.map(name => ({
        name,
        importPath: available.get(name)?.copyRoot
          ? `@/manus-business-components/${available.get(name).copyRoot}`
          : undefined,
        suggestedSurfaces: signals.surfaces.filter(surface =>
          surfaceMatchesComponent(surface, name),
        ),
        reasons: requested.includes(name)
          ? ['Explicitly selected by the app request.']
          : requiredSurfaceComponents.includes(name)
            ? ['Required by an exact declared View surface; explicit selection is additive.']
          : ['Required by a declared record mutation workflow.'],
      })),
    };
  }

  const recommendations = Array.isArray(pack?.recommendedComponents)
    ? pack.recommendedComponents
    : [];
  const recommendationOrder = new Map(recommendations.map((name, index) => [name, index]));
  const allowed = Array.isArray(allowedAutomaticComponents)
    ? new Set(allowedAutomaticComponents)
    : null;
  const rankedPool = [...available.values()]
    .filter(entry => !allowed || allowed.has(entry.name))
    .map(entry => {
      const order = recommendationOrder.get(entry.name);
      const reasons = [];
      const structure = structuralReasons(entry.name, signals);
      const matchingSurfaces = signals.surfaces.filter(surface =>
        surfaceMatchesComponent(surface, entry.name),
      );
      const bestSurfaceMatchQuality = Math.max(
        0,
        ...matchingSurfaces.map(surface => surfaceMatchQuality(surface, entry.name)),
      );
      const directSurfaces = matchingSurfaces.filter(
        surface => surfaceMatchQuality(surface, entry.name) === bestSurfaceMatchQuality,
      );
      // Alias-matched surfaces rank below exact View-type matches but still
      // pass the relevance gate, so declared Views phrased in synonyms or
      // Chinese still recall the component instead of falling to EntityList.
      const aliasMatch = directSurfaces.length > 0
        ? { surfaces: [], alias: undefined }
        : componentAliasSurfaces(entry.name, signals.surfaces);
      const suggestedSurfaces = directSurfaces.length > 0 ? directSurfaces : aliasMatch.surfaces;
      reasons.push(...structure);
      if (directSurfaces.length > 0) {
        reasons.push(
          `Directly implements declared View(s): ${directSurfaces
            .slice(0, 4)
            .map(surface => surface.id)
            .join(', ')}.`,
        );
      } else if (aliasMatch.surfaces.length > 0) {
        reasons.push(
          `Declared View(s) ${aliasMatch.surfaces
            .slice(0, 4)
            .map(surface => surface.id)
            .join(', ')} match component alias "${aliasMatch.alias}".`,
        );
      }
      const matchedTerms = matchSemanticConcepts(entry, signals.text);
      if (matchedTerms.length > 0) {
        reasons.push(`Matches app contract signals: ${matchedTerms.slice(0, 4).join(', ')}.`);
      }
      if (order !== undefined) {
        reasons.push('Recommended by the selected IndustryPack.');
      }
      return {
        name: entry.name,
        importPath: entry.copyRoot ? `@/manus-business-components/${entry.copyRoot}` : undefined,
        order: order ?? Number.MAX_SAFE_INTEGER,
        reasons,
        suggestedSurfaces,
        surfaceMatchQuality: bestSurfaceMatchQuality,
        surfaceOrder: suggestedSurfaces[0]?.order ?? Number.MAX_SAFE_INTEGER,
        coreWorkflowPriority: coreWorkflowPriority(entry.name, signals),
        relevanceScore:
          (directSurfaces.length > 0 ? 300 : aliasMatch.surfaces.length > 0 ? 200 : 0) +
          structure.length * 100,
        score:
          (directSurfaces.length > 0 ? 300 : aliasMatch.surfaces.length > 0 ? 200 : 0) +
          structure.length * 100 +
          matchedTerms.length * 10 +
          (order === undefined ? 0 : Math.max(1, recommendations.length - order)),
      };
    })
    .filter(candidate => candidate.relevanceScore > 0)
    .sort(
      (left, right) =>
        right.coreWorkflowPriority - left.coreWorkflowPriority ||
        Number(right.suggestedSurfaces.length > 0) - Number(left.suggestedSurfaces.length > 0) ||
        left.surfaceOrder - right.surfaceOrder ||
        right.surfaceMatchQuality - left.surfaceMatchQuality ||
        right.score - left.score ||
        left.order - right.order,
    );
  const ranked = deduplicateAutomaticSurfaceRenderers(rankedPool)
    .slice(0, Number.isFinite(limit) ? Math.max(1, limit) : undefined)
    .map(({ name, importPath, reasons, suggestedSurfaces }) => ({
      name,
      importPath,
      reasons,
      suggestedSurfaces,
    }));

  const candidates =
    ranked.length > 0
      ? ranked
      : recommendations
          .map(name => available.get(name))
          .filter(Boolean)
          .slice(0, 1)
          .map(entry => ({
            name: entry.name,
            importPath: entry.copyRoot
              ? `@/manus-business-components/${entry.copyRoot}`
              : undefined,
            suggestedSurfaces: [],
            reasons: [
              'Recommended by the selected IndustryPack as the closest available fallback.',
            ],
          }));

  return {
    mode: 'automatic',
    components: candidates.map(candidate => candidate.name),
    candidates,
  };
}
