// The promise SKILL.md makes and nothing was keeping.
//
// "The entities, their fields, the state machines and their transitions, the
// actions, and the roles with their entity permissions ... do not silently drop or
// invent them." Measured: a scaffolded app had three state machines cut from six
// transitions to one, every option set halved and a role deleted, and `markers`,
// `library`, `coverage` and `build` all passed. The contract file is writable and
// nothing looked at it.
//
// The compiler-led pipeline protects this with hashes -- `complete-batch` rejects a
// changed hash on entities, roles, permissions, actions and state authority. Forge
// deleted that along with the batch machinery and kept the sentence.
//
// This is not the adoption or theme enforcement forge dropped on purpose: those were
// about how a product looks, and looks are the model's. This is about whether the
// product is still the one the brief described.
//
// It checks for *loss*, not for change. An earlier version failed on any digest
// mismatch, which made the offline industry knowledge a ceiling: a prompt naming an
// entity the pack does not carry could not get one, because adding it moved the
// digest and failed the gate. The pack's own `authorityGuard` disagrees with that in
// so many words -- "if the explicit user prompt requests business changes, the
// generation AI may update entities, fields, relationships, statuses, transitions,
// workflows, authentication, owner scope, role permissions and Action authority" --
// and it is right. The knowledge is a floor the product stands on, not a lid.
//
// So: a state that was declared and is now gone is still a failure, and always will
// be. Something the pack never had and the product now does is `forge extend`
// working as intended.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const BASELINE = '.manus/forge-contract-baseline.json';

// Business truth, projected to exactly the facts the brief promises are immutable.
// Deliberately narrower than the whole file: `views` and `navigation` are scope, and
// prompt-scope pruning legitimately rewrites them, so a diff over the raw file would
// cry wolf on every rerun.
export function businessTruth(contract) {
  const app = contract?.app ?? {};
  return {
    entities: (app.entities ?? []).map(entity => ({
      name: entity.name,
      primaryField: entity.primaryField ?? null,
      stateField: entity.stateField ?? null,
      fields: (entity.fields ?? []).map(field => ({
        name: field.name,
        type: field.type,
        required: Boolean(field.required),
        options: (field.options ?? []).map(option => option?.value ?? option),
        transitions: (field.transitions ?? []).map(transition => ({
          from: Array.isArray(transition.from) ? [...transition.from].sort() : [transition.from],
          to: transition.to,
        })),
      })),
    })),
    actions: (app.actions ?? []).map(action => ({
      id: action.id, entity: action.entity, type: action.type,
    })),
    roles: Object.entries(app.roles?.roles ?? {}).map(([id, role]) => ({
      id, access: role?.access ?? null, entities: role?.entities ?? {},
    })),
    rules: Object.entries(app.rules ?? {}).flatMap(([type, group]) =>
      Object.keys(group ?? {}).map(id => `${type}:${id}`)).sort(),
    workflows: (app.workflows ?? []).map(workflow => workflow.id).filter(Boolean).sort(),
  };
}

export function digestOf(contract) {
  return createHash('sha256').update(JSON.stringify(businessTruth(contract))).digest('hex');
}

export async function recordBaseline(appRoot) {
  const contract = JSON.parse(
    await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'),
  );
  const truth = businessTruth(contract);
  const target = path.join(appRoot, BASELINE);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(
    target,
    `${JSON.stringify({ schemaVersion: 1, digest: digestOf(contract), truth }, null, 2)}\n`,
  );
  return { digest: digestOf(contract), entities: truth.entities.length };
}

// What changed, named. A digest mismatch alone says "something moved" and leaves the
// reader to diff a 60KB file; the point of a gate is to say which promise broke.
export function truthDifferences(baseline, current) {
  const problems = [];
  const index = list => new Map((list ?? []).map(item => [item.name ?? item.id, item]));

  const wasEntities = index(baseline.entities);
  const nowEntities = index(current.entities);
  for (const [name, was] of wasEntities) {
    const now = nowEntities.get(name);
    if (!now) { problems.push(`entity ${name} was removed`); continue; }
    const nowFields = index(now.fields);
    for (const [field, wasField] of index(was.fields)) {
      const nowField = nowFields.get(field);
      if (!nowField) { problems.push(`${name}.${field} was removed`); continue; }
      const lostOptions = (wasField.options ?? [])
        .filter(option => !(nowField.options ?? []).includes(option));
      if (lostOptions.length > 0) {
        problems.push(`${name}.${field} lost declared state(s): ${lostOptions.join(', ')}`);
      }
      const key = transition => `${transition.from.join('/')}->${transition.to}`;
      const nowKeys = new Set((nowField.transitions ?? []).map(key));
      const lost = (wasField.transitions ?? []).map(key).filter(item => !nowKeys.has(item));
      if (lost.length > 0) problems.push(`${name}.${field} lost transition(s): ${lost.join(', ')}`);
    }
  }
  for (const [key, label] of [['actions', 'action'], ['roles', 'role']]) {
    const now = new Set((current[key] ?? []).map(item => item.id));
    for (const item of baseline[key] ?? []) {
      if (!now.has(item.id)) problems.push(`${label} ${item.id} was removed`);
    }
  }
  for (const key of ['rules', 'workflows']) {
    const now = new Set(current[key] ?? []);
    for (const item of baseline[key] ?? []) {
      if (!now.has(item)) problems.push(`${key.slice(0, -1)} ${item} was removed`);
    }
  }
  return problems;
}

export async function contractGate(appRoot) {
  const baselinePath = path.join(appRoot, BASELINE);
  const baseline = await readFile(baselinePath, 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!baseline) {
    // Said rather than passed. A gate that reports clean because it had nothing to
    // compare against is the shape of failure this whole file exists to answer.
    return { gate: 'contract', status: 'skip', detail: `no baseline at ${BASELINE}` };
  }
  const contract = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!contract) {
    return { gate: 'contract', status: 'fail', detail: 'the contract file is gone' };
  }
  if (digestOf(contract) === baseline.digest) return { gate: 'contract', status: 'pass' };
  const current = businessTruth(contract);
  const problems = truthDifferences(baseline.truth, current);
  if (problems.length > 0) {
    return {
      gate: 'contract',
      status: 'fail',
      detail: problems.slice(0, 10).join('\n'),
      note: 'Business truth is not the product surface. Render it any way you like, and '
        + 'add to it with `forge extend`; do not drop what the brief declared.',
    };
  }
  // Nothing was lost, so the digest moved because something was added. Reported
  // rather than passed silently: the contract is the file the domain API is compiled
  // from, and a run should be able to see that its own shape grew.
  return { gate: 'contract', status: 'pass', added: additions(baseline.truth, current) };
}

// What the product has that the baseline did not. Names, not counts: "3 entities
// added" is indistinguishable from a bug, and `MemorialTribute` is not.
export function additions(baseline, current) {
  const added = {};
  const names = list => new Set((list ?? []).map(item => item.name ?? item.id ?? item));
  const wasEntities = new Map((baseline.entities ?? []).map(entity => [entity.name, entity]));
  const entities = [];
  const fields = [];
  for (const entity of current.entities ?? []) {
    const was = wasEntities.get(entity.name);
    if (!was) { entities.push(entity.name); continue; }
    const wasFields = names(was.fields);
    for (const field of entity.fields ?? []) {
      if (!wasFields.has(field.name)) fields.push(`${entity.name}.${field.name}`);
    }
  }
  if (entities.length > 0) added.entities = entities;
  if (fields.length > 0) added.fields = fields;
  for (const [key, list] of [['actions', 'actions'], ['roles', 'roles']]) {
    const was = names(baseline[key]);
    const now = (current[key] ?? []).map(item => item.id).filter(id => !was.has(id));
    if (now.length > 0) added[list] = now;
  }
  for (const key of ['rules', 'workflows']) {
    const was = new Set(baseline[key] ?? []);
    const now = (current[key] ?? []).filter(item => !was.has(item));
    if (now.length > 0) added[key] = now;
  }
  return added;
}
