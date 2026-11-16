// Removing what the pack brought and the request never asked for.
//
// `extend` answers "the pack is missing something". This is the other direction, and
// it was promised without being built: the brief marks an entity `pack-supplement`
// and says in as many words that it "may be dropped for a reason", while
// `contractGate` fails any removal at all. A doctor's-appointment prompt gets
// `Appointment` it asked for and `MedicalRecord` it never mentioned, and there was no
// way to say so.
//
// The gate is not loosened. It fails removals because an author who deletes a state
// machine to stop a page failing is the thing it exists to catch, and that judgement
// does not change. What changes is that a *declared* removal goes through a command
// that re-records the baseline, so the gate never sees it. Undeclared removals still
// fail exactly as before.
//
// What may go is narrow: an entity the prompt never named, that nothing the prompt
// did name points at, and that no View renders. Everything else -- a field, a state,
// a transition, a role, a rule -- is not droppable at any provenance, because those
// are the pack's reading of how the business works rather than its guess at scope.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function entitiesOf(contract) {
  return contract?.app?.entities ?? [];
}

function relationsInto(contract, name) {
  const direct = (contract?.app?.relationships ?? [])
    .filter(relation => relation.targetEntity === name)
    .map(relation => relation.sourceEntity);
  const byField = entitiesOf(contract).flatMap(entity =>
    (entity.fields ?? [])
      .filter(field => field.type === 'relation' && field.relationEntity === name)
      .map(() => entity.name));
  return [...new Set([...direct, ...byField])];
}

function viewsRendering(contract, name) {
  return (contract?.app?.views ?? [])
    .filter(view => view.entity === name || (view.entities ?? []).includes(name))
    .map(view => view.id);
}

// The entities a reader should be asked about: supplied by the pack, named nowhere in
// the request, and holding nothing the request did name.
export function dropCandidates({ contract, promptNamed }) {
  const named = new Set(promptNamed);
  return entitiesOf(contract)
    .map(entity => entity.name)
    .filter(name => !named.has(name))
    .map(name => ({
      entity: name,
      label: entitiesOf(contract).find(item => item.name === name)?.label ?? name,
      referencedBy: relationsInto(contract, name).filter(source => named.has(source)),
      renderedIn: viewsRendering(contract, name),
    }))
    // An entity a prompt-named one points at is load-bearing whatever its provenance:
    // dropping `Farm` because the prompt said 田块 rather than 农场 breaks
    // `FieldPlot.farm`.
    .filter(item => item.referencedBy.length === 0);
}

export function dropProblems(contract, names) {
  const problems = [];
  const existing = new Set(entitiesOf(contract).map(entity => entity.name));
  const going = new Set(names);
  for (const name of names) {
    if (!existing.has(name)) { problems.push(`${name} is not in the contract`); continue; }
    // Relations from entities that are staying. Dropping the target would leave a
    // field pointing at nothing, which fails at scaffold rather than here.
    const holders = relationsInto(contract, name).filter(source => !going.has(source));
    if (holders.length > 0) {
      problems.push(`${name} is referenced by ${holders.join(', ')}; drop those first or keep it`);
    }
  }
  return problems;
}

export async function dropEntities(appRoot, names, { recompile }) {
  const contractPath = path.join(appRoot, 'industry/final-app-definition.json');
  const contract = JSON.parse(await readFile(contractPath, 'utf8'));
  const problems = dropProblems(contract, names);
  if (problems.length > 0) return { status: 'blocked', code: 'DROP_INVALID', problems };

  const going = new Set(names);
  const app = contract.app;
  const removed = {
    entities: names,
    views: (app.views ?? [])
      .filter(view => going.has(view.entity) || (view.entities ?? []).some(item => going.has(item)))
      .map(view => view.id),
    actions: (app.actions ?? []).filter(action => going.has(action.entity)).map(action => action.id),
  };

  app.entities = (app.entities ?? []).filter(entity => !going.has(entity.name));
  app.relationships = (app.relationships ?? [])
    .filter(relation => !going.has(relation.sourceEntity) && !going.has(relation.targetEntity));
  app.actions = (app.actions ?? []).filter(action => !going.has(action.entity));
  app.workflows = (app.workflows ?? [])
    .filter(workflow => !going.has(workflow.triggerEntity ?? workflow.entity));
  app.rules = Object.fromEntries(Object.entries(app.rules ?? {}).map(([type, group]) => [
    type,
    Object.fromEntries(Object.entries(group ?? {}).filter(([, rule]) => !going.has(rule?.entity))),
  ]));
  const goneViews = new Set(removed.views);
  app.views = (app.views ?? []).filter(view => !goneViews.has(view.id));
  app.navigation = (app.navigation ?? [])
    .filter(entry => !goneViews.has(entry.view ?? entry.viewId));

  await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`);
  await recompile(appRoot, contract);

  // Re-recorded here, which is the whole mechanism: `contractGate` keeps failing every
  // removal it sees, and a declared one is not one it sees.
  const { recordBaseline } = await import('./contract-integrity.mjs');
  const baseline = await recordBaseline(appRoot);
  return { status: 'ok', removed, remaining: app.entities.map(entity => entity.name), baseline };
}
