// What a *later* session needs to know about an app this skill already built.
//
// `forge/brief.md` is 13,649 tokens on a 9-entity product and it is not this: it is
// written for the model that is generating, and says so — its sections are `Views to
// build` and `What the scaffold leaves you`. 6,187 of those tokens are the same on every
// nocode app (`scaffold` reports that number itself, as `cacheablePrefixTokens`), and the
// project-specific half never carries the four things an edit actually turns on: which
// role may do what, which commands and state machines exist, which row-scoping rule makes
// a page open empty, and what this run pruned away. Measured on the same product, all of
// that projects into ~2k tokens.
//
// Everything here is derived from the contract on disk at the moment it is asked for. It
// costs no model turn, and a stale copy is a wrong answer rather than an old one — which
// is why `emit` refreshes it after every command rather than leaving it to be remembered.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const CRUD = ['read', 'create', 'update', 'delete'];

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// `access: '*'` is a whole-contract grant and carries no `entities` map — a reader that
// only walks `entities` reports that role as having no authority at all, which is the
// inversion that made delete look unauthorized on a delivered product.
function grantsOf(role) {
  if (role.access === '*') return '* (every entity, every verb)';
  const cells = Object.entries(role.entities ?? {}).map(([entity, grant]) => {
    const verbs = CRUD.filter(verb => grant[verb]).map(verb => verb[0]).join('') || '-';
    return `${entity}:${verbs}${grant.actions ? '+a' : ''}${grant.transitions ? '+t' : ''}`;
  });
  return cells.join(' ') || '(none)';
}

function fieldsOf(entity) {
  return entity.fields.map(field => {
    const options = field.options
      ? `{${field.options.map(option => option.value ?? option).join('|')}}`
      : '';
    return `${field.name}:${field.type}${field.required ? '!' : ''}${options}`;
  }).join(' ');
}

// Synchronous on purpose: `emit` is, and this runs from there after every command.
export function appSummary(root) {
  const appRoot = path.join(root, 'generated-app');
  const contractPath = path.join(appRoot, 'industry/final-app-definition.json');
  let raw = null;
  try {
    raw = readFileSync(contractPath, 'utf8');
  } catch {
    raw = null;
  }
  if (raw === null) {
    return { status: 'blocked', why: `no ${path.relative(root, contractPath)} — nothing has been scaffolded at ${root}` };
  }
  const app = JSON.parse(raw).app;
  // The contract file's own hash. `.manus/forge-contract-baseline.json` looks like the
  // digest to use and is not: measured on two roots, one of them extended with a field the
  // other does not have, both reported the same `bd7a3455…` — it is scaffold's baseline and
  // `extend` does not move it.
  const digest = createHash('sha256').update(raw).digest('hex').slice(0, 16);

  const roles = app.roles?.roles ?? {};
  const plan = readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  const pruning = readJson(path.join(appRoot, 'industry/scope-pruning.json'));
  const unfillable = readJson(path.join(root, 'forge/unfillable-fields.json'));

  const out = [];
  out.push(`<!-- derived from industry/final-app-definition.json@${digest} — rewritten by every`);
  out.push('     nocode command. Editing this file changes nothing about the app. Where it and');
  out.push('     forge/brief.md disagree, this one is current: the brief is the snapshot taken');
  out.push('     while the app was being generated. -->');
  out.push('');
  out.push(`# ${app.name} — what this app is now`);
  out.push('');
  out.push(`${app.entities.length} entities · ${app.views.length} views · ${Object.keys(roles).length} roles `
    + `· locale ${app.locale} · default role \`${app.roles?.defaultRole ?? '?'}\``);

  out.push('');
  out.push('## Entities — `name:type`, `!` required, `{}` closed set');
  for (const entity of app.entities) {
    out.push(`- \`${entity.name}\` 「${entity.label}」 pk=${entity.primaryField} · ${fieldsOf(entity)}`);
  }
  const relations = (app.relationships ?? [])
    .map(relation => `${relation.sourceEntity}.${relation.sourceField}→${relation.targetEntity}`);
  if (relations.length > 0) out.push(`- relations: ${relations.join(' ')}`);

  out.push('');
  out.push('## Views — one generated pass-through each, all drawn by ViewRenderer');
  for (const view of app.views) {
    out.push(`- \`${view.id}\` [${view.type}] ${view.entity ?? '—'} 「${view.title}」`);
  }
  const nav = (app.navigation ?? []).map(entry => entry.view ?? entry.label);
  if (nav.length > 0) out.push(`- nav order: ${nav.join(' → ')}`);

  out.push('');
  out.push('## Grants — `entity:rcud`, `+a` commands, `+t` state transitions');
  for (const [id, role] of Object.entries(roles)) {
    out.push(`- \`${id}\` 「${role.label ?? id}」: ${grantsOf(role)}`);
  }

  const actions = app.actions ?? [];
  const workflows = app.workflows ?? [];
  if (actions.length > 0 || workflows.length > 0) {
    out.push('');
    out.push('## Commands and automation');
    for (const action of actions) {
      out.push(`- action \`${action.id}\` [${action.type}] on ${action.entity} 「${action.label}」`);
    }
    for (const flow of workflows) {
      const steps = (flow.steps ?? []).map(step => step.type).join(',');
      out.push(`- workflow \`${flow.id}\` ← ${flow.trigger?.type}(${flow.trigger?.entity}) · ${steps}`);
    }
  }

  // The reason a page opens empty for one role and full for another, and the one a static
  // gate cannot see from the page: `row-visibility` counts it, this names the rule.
  const sharing = Object.values(app.rules?.sharing ?? {});
  if (sharing.length > 0) {
    const byCondition = new Map();
    for (const rule of sharing) {
      byCondition.set(rule.condition, [...(byCondition.get(rule.condition) ?? []), rule.entity]);
    }
    out.push('');
    out.push('## Row scoping — a page that opens empty for a role usually ends here');
    for (const [condition, entities] of byCondition) out.push(`- \`${condition}\` → ${entities.join(' ')}`);
  }

  // `industry/fixture-plan.json` carries `entities` as an array of
  // `{entity, mode, records, stateField}` — not a map of entity to rows. A run that reads
  // it as a map prints `0:0 1:0 2:0`, which is the array's own indices and says nothing.
  const planned = Array.isArray(plan?.entities) ? plan.entities : [];
  const pending = planned.filter(entry => entry.mode === 'pending').map(entry => entry.entity);
  const seeded = planned
    .filter(entry => entry.mode !== 'pending')
    .map(entry => `${entry.entity}:${(entry.records ?? []).length}`);
  // The other half of the same question, and the half a reader cannot answer from the line
  // above: an entity the contract declares that the plan has no entry for at all. It is not
  // `entity:0` — it is simply absent, so the only way to see it was to diff this list
  // against the entity list further up by eye, and the way that actually gets attempted is
  // to open `industry/fixture-plan.json` and guess its shape. Two pasted attempts at that
  // in one report, both `TypeError: Cannot read properties of undefined`: `plan.entities`
  // is an array keyed `entity`, not a map keyed by entity name and not `{name}`. Every
  // page over an absent entity renders its empty state with every gate green.
  const declared = (app.entities ?? []).map(entity => entity.name);
  const unplanned = declared.filter(name => !planned.some(entry => entry.entity === name));
  const unfillableFields = unfillable?.fields ?? [];
  if (planned.length > 0 || unfillableFields.length > 0) {
    out.push('');
    out.push('## Seed data');
    if (seeded.length > 0) out.push(`- rows per entity: ${seeded.join(' ')}`);
    if (pending.length > 0) {
      out.push(`- not seeded yet (\`nocode fixtures <root> --apply\`): ${pending.join(' ')}`);
    }
    if (unplanned.length > 0) {
      out.push(`- declared by the contract and **not in the plan at all**, so every page over `
        + `them opens empty: ${unplanned.join(' ')}`);
      out.push('  (`nocode fixtures <root> --apply` plans them; a required `email`/`phone`/'
        + '`sensitive` field is the usual reason one is refused — `nocode verify` names it.)');
    }
    if (unfillableFields.length > 0) {
      // A column over one of these renders a heading and a dash on every row, which reads
      // as a broken page rather than as an absent value.
      out.push('- no seed value exists for, so they are kept off the surfaces that declare '
        + `them: ${unfillableFields.map(field => field.field ?? field).join(' ')}`);
    }
  }

  if (pruning?.applied && (pruning.prunedViewIds ?? []).length > 0) {
    out.push('');
    out.push('## Dropped while generating — these were declared and are not in the product');
    out.push(`- ${pruning.prunedViewIds.join(' ')}`);
    out.push('- `nocode restore <root> <Entity...>` gives back the ones the product needs.');
  }

  out.push(`
## Changing this app — every page file is generated, a hand edit is reverted

| what you want to change | the way |
| --- | --- |
| a field, a whole entity, a view, a role's grants, a command | \`nocode extend <root> --stdin\` (\`--help\` for the payload shape) |
| the domain itself is wrong — a field's type, a \`primaryField\`, an entity split | \`nocode redomain <root> --stdin\` |
| a view's shape (List ↔ Board ↔ Calendar ↔ Dashboard …) | its \`type\`, through \`extend\` |
| seed values that do not read as this business's own | \`nocode fixtures <root> --review\` |
| density, emphasis, grouping for a \`role × kind\` pair | \`nocode compose <root> --review\` |
| business logic on save / on command | \`server/manus-domain/business-rules.ts\` — the one server file scaffold never rewrites |

Then \`nocode preview <root>\` for the URL, \`nocode verify <root>\` for the static gates,
and \`nocode smoke <root> --url <url>\` to see it move.
Do not hand-author a page: \`scaffold\` already rendered every view, \`verify\` counts
authored pages under \`capabilities.authored\`, and the next render reverts them.`);

  const body = out.join('\n');
  return {
    status: 'ok',
    path: 'forge/app-summary.md',
    digest,
    tokens: Math.ceil(Buffer.byteLength(body, 'utf8') / 3),
    body,
  };
}
