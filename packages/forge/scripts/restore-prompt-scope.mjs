// Giving back the Views prompt-scope pruning took from entities the prompt named.
//
// The pruner's own rule is "Explicit prompt scope always wins: every view named by a
// requirement contract key is immutable." The rule is right; its notion of *explicit*
// is a requirement→view mapper that scores by substring overlap, and two-character
// tokens like 管理 or 记录 clear its threshold. So the anchors it finds are not the
// nouns the user typed.
//
// Measured, on a prompt naming 老人档案、护理计划、健康记录、家属探视预约、护工排班:
//
//   anchorViewIds:   ["visit-booking-management"]          ← one, out of five asks
//   retainedViewIds: shift-handover-list, visit-calendar, visit-booking-management
//   prunedViewIds:   … care-plan-board, bed-occupancy-board, assessment-risk-board,
//                    medication-round-board, care-plan-management …
//
// Three of the four entities the prompt named ended with no page at all, and the pack
// had a page for every one of them sitting in `prunedViewIds`. The product that
// shipped was about shift handovers and family visits, which is not what was asked
// for, and nothing in the flow said so: `forge extend` existed, but it made the author
// re-author what the pack already had.
//
// Forge knows the half the pruner is guessing at. `resolveDomain` marks every entity
// `prompt` or `pack-supplement` by matching the prompt's own words against the pack's
// labels -- that is the explicit scope, stated directly. So this restores, for each
// prompt-named entity that no retained View renders, the one pruned View that renders
// it, chosen by the pruner's own tie-break: fewest entities outside the closure, then
// smallest surface, then id.
//
// It restores a View the pack authored, never invents one. An entity the prompt named
// that the *pack* has no View for is a different problem, and `forge extend` is its
// answer.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

const PRUNING = 'industry/scope-pruning.json';
const PRE_PRUNING = 'industry/app-definition.json';
const SHIPPED = 'industry/final-app-definition.json';

// Every entity a View renders, including the ones nested in its regions. A composite
// surface (a Dashboard reading several entities at once) names them in a plural
// `entities` array with no singular `entity` -- see the same fix in
// `generation-governance.mjs`'s `ownEntityNamesOfView`, which this mirrors.
export function renderedEntities(view) {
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

// The pack generator's own name for a capability showcase. `--enterprise--` ids are
// the import wizard, the bulk editor, the global search, the AI record summary: pages
// about a *capability*, attached to whichever entity was handy. They appear in 50 of
// 60 pack projections, and the pruner's own doc lists "capability showcases" among the
// extras it exists to remove -- so restoring one is undoing the pruning that was right.
//
// Left in, they win: each renders exactly one entity and nothing outside the closure,
// which is the best possible score on the tie-break below. The first run of this
// restored `…--enterprise--airecord-summary` as the page for 长者档案.
const CAPABILITY_SHOWCASE = /--enterprise--/u;

// The View has to be *about* the entity, not merely mention it. `care-analytics`
// (ChartView) and `care-command-center` (CompositeView) both render Resident and
// neither declares a primary `entity` at all: they are a chart over three domains and
// a composite over six. Restoring one as the answer to "老人档案" ships a dashboard
// where a roster was asked for.
export function isRestorableSurface(view, entity) {
  return !CAPABILITY_SHOWCASE.test(String(view?.id ?? '')) && view?.entity === entity;
}

// Among what is left, the pruner's own coverage-guarantee tie-break, so a restored
// View is the one it would have kept had its anchor detection seen the entity: the
// smallest surface that shows it and drags in the least else.
export function pickRestorableView(candidates, entity, closure) {
  const outside = view => [...renderedEntities(view)].filter(name => !closure.has(name)).length;
  return [...candidates]
    .filter(view => isRestorableSurface(view, entity))
    .sort((left, right) => outside(left) - outside(right)
      || renderedEntities(left).size - renderedEntities(right).size
      || String(left.id).localeCompare(String(right.id)))[0] ?? null;
}

// The navigation entry pruning removed, rather than a fresh one built from the View's
// title. Both restore paths used to write `{ label, view }`, which is every key the rail
// needs except the one nothing downstream can recompute: `group`. The pre-pruning
// definition still holds the entry the payload authored — a PRD that states its own
// `导航：宴会管理 > 宴会订单管理；…` line reaches `navigation[].group` through
// `prd-payload`, `derive` and `projectContract`, and stopped here.
//
// Measured on the 59-module hotel console, from a prompt that summarised the PRD rather
// than repeating it: pruning took 49 of 62 Views and every one came back — 34 through
// `restorePromptScope`, 15 through `forge restore` — so the shipped rail carried **12
// grouped entries out of 61** and eleven business groups collapsed into one flat column.
// Every gate stayed green, because a key that is merely absent is a key no gate reads.
export function navigationEntryFor(view, preView) {
  const held = (preView?.app?.navigation ?? [])
    .find(entry => (entry?.view ?? entry?.viewId) === view?.id);
  return held ?? { label: view.title ?? view.label ?? view.id, view: view.id };
}

export function planRestoration({ pruning, preView, shipped, promptEntities }) {
  if (!pruning?.applied) return { restored: [], reason: 'pruning-not-applied' };
  const shippedViews = shipped?.app?.views ?? [];
  const covered = new Set();
  for (const view of shippedViews) for (const name of renderedEntities(view)) covered.add(name);

  const declared = new Set((shipped?.app?.entities ?? []).map(entity => entity.name));
  const missing = promptEntities.filter(name => declared.has(name) && !covered.has(name));
  if (missing.length === 0) return { restored: [], reason: 'every-prompt-entity-rendered' };

  const shippedIds = new Set(shippedViews.map(view => view.id));
  const prunedIds = new Set(pruning.prunedViewIds ?? []);
  const pool = (preView?.app?.views ?? []).filter(view => prunedIds.has(view.id) && !shippedIds.has(view.id));
  const closure = new Set(pruning.entityClosure ?? []);

  const restored = [];
  const taken = new Set();
  for (const entity of missing) {
    const view = pickRestorableView(pool.filter(item => !taken.has(item.id)), entity, closure);
    // No pruned View is *about* this entity: the pack has no page for it, only
    // showcases and composites that mention it. `forge extend` answers that and this
    // cannot -- inventing a surface is the author's job, and guessing one from a
    // capability showcase is how a roster becomes an import wizard.
    if (!view) continue;
    taken.add(view.id);
    restored.push({ view, entity });
  }
  return {
    restored,
    // Named rather than silently dropped: an entity the user asked for that neither
    // the shipped scope nor the pack can show is the one thing here worth a decision.
    unservable: missing.filter(entity => !restored.some(item => item.entity === entity)),
  };
}

export async function restorePromptScope(appRoot, { promptEntities = [], recompile }) {
  const root = path.resolve(appRoot);
  const [pruning, preView, shipped] = await Promise.all([
    readJson(path.join(root, PRUNING)),
    readJson(path.join(root, PRE_PRUNING)),
    readJson(path.join(root, SHIPPED)),
  ]);
  if (!pruning || !preView || !shipped) return null;

  const plan = planRestoration({ pruning, preView, shipped, promptEntities });
  if (plan.restored.length === 0) {
    return plan.unservable?.length > 0 ? { restored: [], unservable: plan.unservable } : null;
  }

  const navigated = new Set(
    (shipped.app.navigation ?? []).map(entry => entry.view ?? entry.viewId).filter(Boolean),
  );
  for (const { view } of plan.restored) {
    shipped.app.views = [...(shipped.app.views ?? []), view];
    if (navigated.has(view.id)) continue;
    // A restored View nobody can reach is the pruned one with extra steps: every
    // route-completion gate and the browser pass both read navigation, not routes.
    shipped.app.navigation = [
      ...(shipped.app.navigation ?? []),
      navigationEntryFor(view, preView),
    ];
  }
  await writeFile(path.join(root, SHIPPED), `${JSON.stringify(shipped, null, 2)}\n`);
  if (recompile) await recompile(root, shipped);

  return {
    restored: plan.restored.map(item => ({ view: item.view.id, for: item.entity })),
    ...unservableBlock(plan.unservable),
  };
}

// An entity the user named, that the product declares, and that nothing shows. Stating
// it without the next step is how it gets read as a note rather than as a decision.
function unservableBlock(unservable) {
  if (!unservable || unservable.length === 0) return {};
  return {
    unservable,
    WARNING: `${unservable.join(', ')} — named by the prompt, declared in the contract, `
      + 'and rendered by no View. The pack has no page for them, only capability '
      + 'showcases that mention them.',
    decide: 'Add one with `forge extend <root> --stdin` — `{"views":[{"id":"…","type":'
      + '"EntityList","title":"…","entity":"<Entity>","actions":["create","update"]}],'
      + '"navigation":[{"label":"…","view":"…"}]}` — or accept that the product will '
      + 'not show what was asked for.',
  };
}

// `forge restore <root> <Entity...>` -- the command behind the same machinery.
//
// `anchorPromptScope` steers pruning for the entities `resolveDomain` marked `prompt`,
// and that marking is a substring match against the pack's labels. It cannot bridge a
// synonym: a prompt that says 评论 against a pack whose entity is 悼念留言 leaves
// `MemorialComment` marked `pack-supplement`, its two pack-authored Views pruned, and
// the brief printing 评论 in the candidate list with nowhere to take it.
//
// `forge extend` was the only answer and it is the wrong one here: it makes the author
// write a new View for an entity whose View the pack already wrote, and throws the
// pack's own layout away. This restores what was cut instead. It is the reader closing
// the synonym gap in one glance -- the thing reconcile.mjs says nothing else can do --
// spent on one word rather than on a hand-authored payload.
export async function restoreEntities(appRoot, entityNames, { recompile } = {}) {
  const root = path.resolve(appRoot);
  const [pruning, preView, shipped] = await Promise.all([
    readJson(path.join(root, PRUNING)),
    readJson(path.join(root, PRE_PRUNING)),
    readJson(path.join(root, SHIPPED)),
  ]);
  if (!shipped) return { status: 'blocked', detail: `no ${SHIPPED} under ${root}. Run \`forge scaffold\` first.` };
  if (!pruning?.applied || !preView) {
    return { status: 'blocked', detail: 'nothing was pruned from this app; `forge extend` adds a View the pack never had.' };
  }

  const declared = new Set((shipped.app?.entities ?? []).map(entity => entity.name));
  const unknown = entityNames.filter(name => !declared.has(name));
  if (unknown.length > 0) {
    return {
      status: 'blocked',
      code: 'RESTORE_INVALID',
      problems: unknown.map(name => `${name} is not an entity in this contract`),
      declared: [...declared],
    };
  }

  const shippedIds = new Set((shipped.app?.views ?? []).map(view => view.id));
  const prunedIds = new Set(pruning.prunedViewIds ?? []);
  const pool = (preView.app?.views ?? []).filter(view => prunedIds.has(view.id) && !shippedIds.has(view.id));
  const closure = new Set(pruning.entityClosure ?? []);

  // Every pruned View about the entity, not just the smallest: this is an explicit
  // request for a named entity, and the pack's reading of it is usually a pair -- a
  // list and the form that feeds it. Restoring one of a pair produces a route whose
  // create button goes nowhere.
  const restored = [];
  for (const name of entityNames) {
    const own = pool.filter(view => isRestorableSurface(view, name) && !restored.some(item => item.view.id === view.id));
    for (const view of own) restored.push({ view, entity: name });
  }
  const missing = entityNames.filter(name => !restored.some(item => item.entity === name));
  if (restored.length === 0) {
    return {
      status: 'nothing-to-restore',
      detail: `no pruned View is about ${missing.join(', ')} — the pack has none, only showcases `
        + 'and composites that mention it. `forge extend` is that answer.',
    };
  }

  const navigated = new Set(
    (shipped.app.navigation ?? []).map(entry => entry.view ?? entry.viewId).filter(Boolean),
  );
  const stranded = new Set();
  const knownIds = new Set((preView.app?.views ?? []).map(view => view.id));
  for (const { view } of restored) {
    shipped.app.views = [...(shipped.app.views ?? []), view];
    shippedIds.add(view.id);
    if (!navigated.has(view.id)) {
      shipped.app.navigation = [
        ...(shipped.app.navigation ?? []),
        navigationEntryFor(view, preView),
      ];
      navigated.add(view.id);
    }
    for (const target of viewReferencesOf(view, knownIds)) {
      if (!shippedIds.has(target)) stranded.add(target);
    }
  }
  // A restored View whose `successTarget` points at something still pruned is the
  // failure that killed a whole run once: `CONTRACT_LAYER_INVALID`, out of the
  // compiler, with no way back. Refused here instead, before anything is written.
  if (stranded.size > 0) {
    const rescuable = [...stranded].filter(id => prunedIds.has(id));
    return {
      status: 'blocked',
      code: 'RESTORE_STRANDS_VIEW',
      problems: [...stranded].map(id => `the restored Views reference ${id}, which is not in the contract`),
      ...(rescuable.length > 0
        ? { fix: `Restore what they point at in the same call — the entities behind ${rescuable.join(', ')}.` }
        : {}),
    };
  }

  await writeFile(path.join(root, SHIPPED), `${JSON.stringify(shipped, null, 2)}\n`);
  if (recompile) await recompile(root, shipped);
  return {
    status: 'ok',
    restored: restored.map(item => ({ view: item.view.id, for: item.entity, title: item.view.title ?? null })),
    ...(missing.length > 0 ? { notRestored: missing } : {}),
    addTheseRoutes: restored.map(item => `<Route path="/${item.view.id}" component={/* the stub */} />`),
    next: 'The stubs and `@/contract` are regenerated; add the routes above to App.tsx, then author the pages.',
  };
}

// Same structural walk `anchor-prompt-scope` uses, kept here so `restore` does not
// import the module that imports it.
function viewReferencesOf(view, knownViewIds) {
  const found = new Set();
  const pending = [view];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /viewId$/iu.test(key) && knownViewIds.has(value)) found.add(value);
      else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && /viewIds$/iu.test(key) && knownViewIds.has(item)) found.add(item);
          else if (item && typeof item === 'object') pending.push(item);
        }
      } else if (value && typeof value === 'object') pending.push(value);
    }
  }
  found.delete(view?.id);
  return found;
}
