// Commands the page declares that the contract does not, and entities the contract
// declares that the product cannot reach.
//
// The two are the same failure seen from either end, and a delivered memorial product
// shipped both halves of it. `MemorialTribute` — the candles and flowers — is in the
// contract with no View rendering it and no action declared on it, so the author, who
// had the entity in the brief and no surface for it, wrote `Acender vela` as a button
// that opened a toast. Nothing objected: `markers` counts that `data-business-action`
// exists somewhere, `fields` checks field names against the contract and no gate ever
// asked the same question about an action id, and the browser pass only collects a
// command whose label matches a verb it knows in English or Chinese.
//
// So this asks both:
//
//   `strayActions` — a control marked with an action the contract does not declare. The
//   marker is the promise `@/contract` is supposed to back, and an id nothing declares
//   is a command the product cannot run.
//
//   `unreachableEntities` — an entity no View renders and no page reads or writes. It
//   is real in the schema, real in the API, and invisible in the product. Reported as a
//   warning rather than a failure: a supplement entity a request never asked for is a
//   legitimate thing to leave alone, and the run should be told what it is leaving.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { authoredFiles } from './inert-controls.mjs';

// The literal marker forms only, like `authored-fields`: an id computed at runtime is
// not resolvable here and guessing at one fails pages that are correct.
const USES = [
  /data-business-(?:action|capability)\s*=\s*["']([^"']+)["']/gu,
  /\bactionProps\(\s*['"]([^'"]+)['"]/gu,
  /<ActionButton[^>]*?\baction\s*=\s*["']([^"']+)["']/gsu,
];

// What the runtime and the browser pass address by name rather than through the
// contract. `open-form` and `transition` are collector selectors; the CRUD verbs are
// what a View declares its actions as; `navigate`, `search`, `filter` and `export` are
// commands whose result is a route, a query or a file rather than a declared action.
const CONVENTIONAL = new Set([
  'create', 'add', 'update', 'edit', 'delete', 'remove', 'transition', 'open-form',
  'navigate', 'search', 'filter', 'export', 'submit', 'save', 'cancel', 'view',
]);

// Every way a page can reach an entity without rendering a View for it. A command that
// writes a tribute from the deceased's page is exactly this, and it is the answer to
// most of what the second half of this file reports.
const REACHES = name => new RegExp(
  `\\buse(?:Records?|CreateRecord|UpdateRecord|RemoveRecord|RunAction|TransitionRecord|Transitions|DeclaredQuery)`
  + `\\(\\s*['"\`]${name}['"\`]`,
  'u',
);

export function actionIdsIn(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
  const ids = new Map();
  for (const pattern of USES) {
    for (const match of code.matchAll(pattern)) {
      if (!ids.has(match[1])) ids.set(match[1], code.slice(0, match.index).split('\n').length);
    }
  }
  return ids;
}

export function declaredActions(contract) {
  const app = contract?.app ?? {};
  const ids = new Set();
  for (const view of app.views ?? []) {
    for (const action of view.actions ?? []) {
      const id = typeof action === 'string' ? action : action?.id;
      if (id) ids.add(id);
    }
  }
  // The app-level list, which is where the compiler declares them: `app.actions[]`,
  // each with an `id`, a `type` and the `entity` it writes. This function read only
  // the view and entity copies, and a memorial contract declares
  // `create_memorial_deceased` and `delete_memorial_photo` in `app.actions` alone —
  // so this gate called five declared ids stray, its own `decide` text swore "the
  // entity's actions[].id are the whole vocabulary", and the run spent eight browser
  // rounds swapping every marker between the id one gate demanded and the capability
  // word the other accepted.
  for (const action of app.actions ?? []) {
    const id = typeof action === 'string' ? action : action?.id;
    if (id) ids.add(id);
    if (action?.type) ids.add(action.type);
  }
  for (const entity of app.entities ?? []) {
    for (const action of entity.actions ?? []) {
      if (action?.id) ids.add(action.id);
      if (action?.type) ids.add(action.type);
    }
  }
  return ids;
}

export function unreachableEntities(contract, sources) {
  const app = contract?.app ?? {};
  const rendered = new Set((app.views ?? [])
    .flatMap(view => [view.entity, ...(view.entities ?? [])])
    .filter(Boolean));
  return (app.entities ?? [])
    .map(entity => entity.name ?? entity.id)
    .filter(Boolean)
    .filter(name => !rendered.has(name))
    .filter(name => !sources.some(source => REACHES(name).test(source)));
}

export async function strayActionGate(appRoot) {
  const contract = await readFile(
    path.join(appRoot, 'industry/final-app-definition.json'), 'utf8',
  ).then(text => JSON.parse(text)).catch(() => null);
  if (!contract) return { gate: 'actions', status: 'skip', detail: 'no contract yet' };
  const files = await authoredFiles(appRoot);
  if (files.length === 0) return { gate: 'actions', status: 'skip', detail: 'no authored files yet' };

  const declared = declaredActions(contract);
  const sources = [];
  const stray = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8').catch(() => '');
    sources.push(source);
    for (const [id, line] of actionIdsIn(source)) {
      if (declared.has(id) || CONVENTIONAL.has(id)) continue;
      stray.push({ file: path.relative(appRoot, file), line, action: id });
    }
  }
  const unreachable = unreachableEntities(contract, sources);
  if (stray.length === 0 && unreachable.length === 0) {
    return { gate: 'actions', status: 'pass', checked: files.length };
  }
  return {
    gate: 'actions',
    // An id nothing declares is a command the product cannot run; an entity nothing
    // reaches may be a decision. One blocks, the other is said out loud.
    status: stray.length > 0 ? 'fail' : 'warn',
    ...(stray.length > 0
      ? {
        strayActions: {
          detail: `${stray.length} control(s) are marked with an action \`@/contract\` does not `
            + 'declare. The marker is what tells QA this is a business command and what result '
            + 'to expect from it; an id the contract never declared has no result to expect, '
            + 'and the page is promising something the product cannot do.',
          decide: 'Use the declared id — the View\'s own `actions` and the entity\'s `actions[].id` '
            + 'are the whole vocabulary, and they are in the brief. If the product genuinely '
            + 'needs this command, `forge extend <root> --stdin` declares it on the entity it '
            + 'writes to and then the marker is true. If it needs neither, the control is the '
            + 'thing to remove.',
          problems: stray.slice(0, 40),
          ...(stray.length > 40 ? { omitted: stray.length - 40 } : {}),
        },
      }
      : {}),
    ...(unreachable.length > 0
      ? {
        unreachableEntities: {
          entities: unreachable,
          detail: `${unreachable.length} entit(ies) are in the contract and in the domain API, and `
            + 'no View renders them and no page reads or writes them. They exist in the schema '
            + 'and not in the product.',
          why: 'This is where invented controls come from. A delivered memorial product had '
            + '`MemorialTribute` — the candles and the flowers — declared with no View and no '
            + 'action, and its page answered that with an `Acender vela` button that opened a '
            + 'toast and wrote nothing.',
          decide: 'Three honest answers. Write to it from a page that already exists — '
            + '`useCreateRecord(\'<Entity>\')` and `useRecords(\'<Entity>\')` need no View of its '
            + 'own, which is usually what a counter or a guestbook wants. Give it a surface with '
            + '`forge extend <root> --stdin`, and route the View it stubs. Or leave it: a pack '
            + 'supplement the request never asked for is allowed to stay unused. What is not an '
            + 'answer is a control that pretends to reach it.',
        },
      }
      : {}),
  };
}
