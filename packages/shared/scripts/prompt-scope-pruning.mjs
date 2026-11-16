// Prompt-scope pruning (SOURCES.md): a sparse prompt retains only the pack
// views that cover its explicitly mapped capabilities plus the smallest
// coherent operating loop — pack extras (adjacent modules, capability
// showcases, composite dashboards over unrelated domains) stay out of the
// generated product. Explicit prompt scope always wins: every view named by
// a requirement contract key is immutable. Entities, relationships, and
// roles keep their full schema; fixture and planning scope shrink
// automatically because they derive from rendered views.
//
// Deterministic local compilation: no model, tool, or network calls.

const MAX_SPARSE_PROMPT_CHARS = 600;
const MAX_SPARSE_REQUIREMENTS = 8;

function contractKeyAnchors(requirements) {
  const viewIds = new Set();
  const entities = new Set();
  const actionIds = new Set();
  for (const requirement of requirements ?? []) {
    for (const key of requirement?.contractKeys ?? []) {
      const text = String(key);
      if (text.startsWith('view:') || text.startsWith('navigation:')) {
        viewIds.add(text.slice(text.indexOf(':') + 1));
      } else if (text.startsWith('entity:')) {
        entities.add(text.slice('entity:'.length));
      } else if (text.startsWith('field:')) {
        const entity = text.slice('field:'.length).split('.')[0];
        if (entity) entities.add(entity);
      } else if (text.startsWith('action:')) {
        actionIds.add(text.slice('action:'.length));
      }
    }
  }
  return { viewIds, entities, actionIds };
}

// A composite surface (a Dashboard reading several entities at once) names them in a
// plural `entities` array with no singular `entity` -- see the same fix in
// `generation-governance.mjs`'s `ownEntityNamesOfView`, which this mirrors.
function nestedRenderedEntities(view) {
  const names = new Set();
  const pending = [view];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (typeof node.entity === 'string') names.add(node.entity);
    if (Array.isArray(node.entities)) {
      for (const name of node.entities) if (typeof name === 'string') names.add(name);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value.filter(item => item && typeof item === 'object'));
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  return names;
}

function relationTargets(entity) {
  const targets = new Set();
  for (const field of entity?.fields ?? []) {
    if (typeof field?.relationEntity === 'string') targets.add(field.relationEntity);
  }
  return targets;
}

// Transitive closure over outgoing relation references: an anchor entity
// pulls in the entities its records render (Loan → Patron, CopyItem →
// CatalogItem), while entities that merely reference an anchor (an
// acquisition request pointing at a catalog item) stay out.
function entityClosure(anchorEntities, app) {
  const byName = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
  const closure = new Set([...anchorEntities].filter(name => byName.has(name)));
  const queue = [...closure];
  while (queue.length > 0) {
    const entity = byName.get(queue.pop());
    if (!entity) continue;
    const outgoing = relationTargets(entity);
    for (const relation of app.relationships ?? []) {
      if (relation?.sourceEntity === entity.name && typeof relation?.targetEntity === 'string') {
        outgoing.add(relation.targetEntity);
      }
    }
    for (const target of outgoing) {
      if (!closure.has(target) && byName.has(target)) {
        closure.add(target);
        queue.push(target);
      }
    }
  }
  return closure;
}

export function promptScopePruning(
  appDefinition,
  { prompt, requirements, template, packScope = false } = {},
) {
  const app = appDefinition?.app ?? {};
  const views = Array.isArray(app.views) ? app.views : [];
  const notApplied = reason => ({ appDefinition, record: { schemaVersion: 1, applied: false, reason } });

  // Nothing to prune to. This whole function answers "the request named less than the
  // pack carries, so keep what was asked for" — and `packScope` is the case where there
  // is no request: the pack itself is the specification, scaffolded to exercise or
  // audit it rather than to answer somebody. Pruning a pack against a prompt nobody
  // wrote drops surfaces for the reason that they were not asked for, which is true and
  // useless. Measured while building a corpus run: a toc pack scaffolded from its own
  // description lost its home page, the one surface that pack exists to show.
  if (packScope) return notApplied('pack-scope');
  if (template && template !== 'web-db-user') return notApplied('template-not-covered');
  const promptText = String(prompt ?? '').trim();
  if (promptText.length === 0 || promptText.length > MAX_SPARSE_PROMPT_CHARS) {
    return notApplied('prompt-not-sparse');
  }
  const requirementList = Array.isArray(requirements) ? requirements : [];
  if (requirementList.length === 0 || requirementList.length > MAX_SPARSE_REQUIREMENTS) {
    return notApplied('requirements-not-sparse');
  }
  const anchors = contractKeyAnchors(requirementList);
  const viewsById = new Map(views.map(view => [view.id, view]));
  const anchorViews = new Set([...anchors.viewIds].filter(id => viewsById.has(id)));
  if (anchorViews.size === 0) return notApplied('no-view-anchors');

  const anchorEntities = new Set(anchors.entities);
  for (const viewId of anchorViews) {
    // `nestedRenderedEntities`, not `view.entity`. An anchored Dashboard names the several
    // entities it reads in a plural `entities` array — the shape this file already has a
    // helper for, twenty lines up, written for this exact reading and not called here.
    //
    // The singular read made the closure the anchor's *first* entity alone, and every
    // surface over the others was pruned. Measured on a two-entity cost console whose
    // request named two pages: `workspace` declared
    // `entities: ["MonthlyCostSummary", "ExpenseRecord"]`, the closure came out as
    // `["MonthlyCostSummary"]`, and 费用与成本 — the second page the request asked for by
    // name — was dropped. `prunedViewIds` recorded it; nothing else did, `droppedShowcases`
    // was empty and every static gate stayed green.
    //
    // Widening is the safe direction here: pruning is the step that deletes pages, and a
    // Dashboard that declares it reads an entity has anchored that entity as plainly as a
    // list over it would have.
    for (const name of nestedRenderedEntities(viewsById.get(viewId))) anchorEntities.add(name);
  }
  for (const action of app.actions ?? []) {
    if (anchors.actionIds.has(action?.id) && typeof action?.entity === 'string') {
      anchorEntities.add(action.entity);
    }
  }
  if (anchorEntities.size === 0) return notApplied('no-entity-anchors');
  const closure = entityClosure(anchorEntities, app);

  const navigationViewIds = new Set(
    (app.navigation ?? []).map(item => item?.view ?? item?.viewId).filter(Boolean),
  );
  const retained = new Set();
  for (const view of views) {
    if (anchorViews.has(view.id)) {
      retained.add(view.id);
      continue;
    }
    // Smallest coherent operating loop: every surface whose primary entity
    // is prompt-anchored stays (list + form + detail of the anchored
    // domain), and a navigated composite stays only when it renders at
    // least one anchored entity and nothing outside the entity closure.
    if (typeof view.entity === 'string' && anchorEntities.has(view.entity)) {
      retained.add(view.id);
      continue;
    }
    if (navigationViewIds.has(view.id)) {
      const nested = nestedRenderedEntities(view);
      if (nested.size > 0
        && [...nested].some(name => anchorEntities.has(name))
        && [...nested].every(name => closure.has(name))) {
        retained.add(view.id);
      }
    }
  }
  // Coverage guarantee: every anchor entity keeps at least one rendering
  // view — the smallest surface that shows it. Without this, a domain whose
  // interactions live only inside a composite workbench (借还登记 inside a
  // SplitView desk that also nests a reservation tab) would lose its core
  // capability to the closure rule.
  const renderedByRetained = () => {
    const names = new Set();
    for (const view of views) {
      if (!retained.has(view.id)) continue;
      for (const name of nestedRenderedEntities(view)) names.add(name);
    }
    return names;
  };
  for (const entityName of anchorEntities) {
    if (renderedByRetained().has(entityName)) continue;
    const rendersEntity = view => nestedRenderedEntities(view).has(entityName);
    const outOfClosure = view =>
      [...nestedRenderedEntities(view)].filter(name => !closure.has(name)).length;
    const navigated = views.filter(view =>
      !retained.has(view.id) && navigationViewIds.has(view.id) && rendersEntity(view),
    );
    const pool = navigated.length > 0
      ? navigated
      : views.filter(view => !retained.has(view.id) && rendersEntity(view));
    if (pool.length === 0) continue;
    pool.sort((left, right) =>
      outOfClosure(left) - outOfClosure(right)
      || nestedRenderedEntities(left).size - nestedRenderedEntities(right).size
      || String(left.id).localeCompare(String(right.id)));
    retained.add(pool[0].id);
  }

  if (retained.size === 0 || retained.size >= views.length) {
    return notApplied(retained.size === 0 ? 'no-retained-views' : 'nothing-to-prune');
  }
  if (![...retained].some(id => navigationViewIds.has(id))) {
    return notApplied('no-navigated-retained-view');
  }

  const retainedViews = views.filter(view => retained.has(view.id));
  const renderedAfter = new Set();
  for (const view of retainedViews) {
    for (const name of nestedRenderedEntities(view)) renderedAfter.add(name);
  }
  const keptNavigation = (app.navigation ?? []).filter(item =>
    retained.has(item?.view ?? item?.viewId),
  );
  const navigated = new Set(keptNavigation.map(item => item?.view ?? item?.viewId));
  for (const view of retainedViews) {
    // Every retained view must stay reachable, or route-completion gates
    // block the pruned product.
    if (navigated.has(view.id)) continue;
    keptNavigation.push({ label: view.title ?? view.label ?? view.name ?? view.id, view: view.id });
    navigated.add(view.id);
  }

  const keepByEntity = item =>
    typeof item?.entity !== 'string' || renderedAfter.has(item.entity);
  const prunedApp = {
    ...app,
    views: retainedViews,
    navigation: keptNavigation,
    actions: (app.actions ?? []).filter(keepByEntity),
    stateMachines: (app.stateMachines ?? []).filter(keepByEntity),
    workflows: (app.workflows ?? []).filter(workflow =>
      typeof workflow?.trigger?.entity !== 'string' || renderedAfter.has(workflow.trigger.entity),
    ),
    ...(Array.isArray(app.queries)
      ? {
          queries: app.queries.filter(query =>
            keepByEntity(query)
            && (typeof (query?.view ?? query?.viewId) !== 'string'
              || retained.has(query.view ?? query.viewId)),
          ),
        }
      : {}),
  };

  return {
    appDefinition: { ...appDefinition, app: prunedApp },
    record: {
      schemaVersion: 1,
      applied: true,
      anchorViewIds: [...anchorViews].sort(),
      anchorEntities: [...anchorEntities].sort(),
      entityClosure: [...closure].sort(),
      retainedViewIds: [...retained].sort(),
      prunedViewIds: views.map(view => view.id).filter(id => !retained.has(id)).sort(),
      renderedEntities: [...renderedAfter].sort(),
      prunedActionIds: (app.actions ?? [])
        .filter(item => !keepByEntity(item))
        .map(item => item.id)
        .sort(),
    },
  };
}
