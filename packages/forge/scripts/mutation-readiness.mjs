// Which declared commands the browser pass will not be able to verify, and why —
// asked of the contract, before a browser is opened.
//
// `unverifiedBusinessActionTargets: <view>:create:<label>` means QA clicked the
// command, filled what it could, submitted, and could not read the result back. It is
// the largest single category in a real run: 6 of 9 author-owned findings on the
// measured eldercare app, one per View, and every one of them cost a 70-second browser
// pass to discover.
//
// Most of them are not page defects at all. QA fills a form by walking the entity's
// declared fields and, for a relation, opening the picker and taking the first option:
//
//   } else if (controlMode === 'combobox') {
//     await control.click();
//     const option = page.locator('[role="option"]:visible').first();
//     if (comboboxSelectionMode(await option.count()) === 'select-first') { … }
//     else { await page.keyboard.press('Escape'); }
//
// An empty picker leaves the field empty. A *required* field left empty fails the
// submit, nothing persists, and the command reports as unverified — on a page whose
// form is correct. The picker is empty because the related entity shipped no records,
// which is a fixture decision made two stages earlier and knowable there.
//
// So this reads the contract and the fixture plan together and names the pairs. It
// warns rather than blocks: an entity that genuinely opens empty is a legitimate
// design, and the run should be told what that costs rather than stopped.

import path from 'node:path';
import { readJson } from './read-json.mjs';
import { subjectEntityFor } from './actor-subject.mjs';

// The field types QA can supply a value for unaided. A relation is not among them: its
// value has to already exist.
//
// Every type `payload-help.mjs` tells a model to declare belongs here except `relation`,
// which the branch below handles on its own -- and a test pins that, because this list
// drifted from that vocabulary by two names and nothing caught it. `longText` was the
// expensive one: `entity-form.tsx` renders `richtext / longtext / textarea / markdown`
// identically, as one `<Textarea>`, and `mutationControlMode` answers a `<textarea>` with
// `fill`, which is precisely what Playwright fills. So the pass QA can run was reported as
// a pass QA cannot run, and the advice was to drop `required` -- degrading the product to
// satisfy a gate that was wrong about it.
//
// The shipped packs hid it for as long as it existed: they spell the family `richText`
// (1,494 fields) and never write `longText` at all, so the corpus false-positive rate was
// 3 of 3,267 required fields, while the derive path -- the only one that writes `longText`,
// because `payload-help` tells it to -- ran at 2 of 33 on the measured run.
//
// Compared case-insensitively for the same reason: `richText` sat here in camel case beside
// all-lowercase neighbours, so a contract spelling it `richtext` (which the renderer's own
// set uses) decided differently from one spelling it `richText`, on nothing but the shape of
// a letter.
const SELF_SERVING = new Set([
  'text', 'longtext', 'richtext', 'textarea', 'markdown', 'number', 'date', 'datetime',
  'time', 'email', 'phone', 'url', 'select', 'status', 'boolean', 'checkbox', 'image',
  'file', 'video', 'currency', 'percent',
]);

export function selfServing(type) {
  return SELF_SERVING.has(String(type ?? '').trim().toLowerCase());
}

/**
 * Whether a role holds a verb on an entity — truthiness, not `=== true`.
 *
 * The same predicate `actor-subject.mjs` documents at length: a grant is *either* a
 * boolean *or* a record-scope expression (`"read": "record.ownerId == user.id"`), and a
 * scoped read is a read. Compared against `true`, every row-scoped role would read as
 * denied here and the check below would report a picker that in fact works.
 */
const granted = (role, entity, verb) => Boolean(((role?.entities ?? {})[entity] ?? {})[verb]);

/**
 * The roles a create form is actually drawn for, each with the entity it *is*.
 *
 * `access: '*'` is skipped: it reads everything, so no relation of its is ever denied.
 * `subjectEntityFor` is imported rather than restated because it is the predicate the
 * runtime binds with — a role the contract says is the target has its own record written
 * server-side and sees no control at all, which is `relationState.kind === 'bound'` and
 * not a defect. Restating it here would give the two a chance to disagree, and this gate
 * exists to catch exactly the products where two readings of one grant drift apart.
 */
function creatingRoles(app) {
  const declared = app?.roles?.roles ?? app?.roles ?? null;
  if (!declared || typeof declared !== 'object' || Array.isArray(declared)) return [];
  const entities = app.entities ?? [];
  const roles = [];
  for (const [id, role] of Object.entries(declared)) {
    if (!role || typeof role !== 'object' || role.access === '*') continue;
    roles.push({ id, label: role.label ?? id, role, subject: subjectEntityFor(role, entities, id).entity });
  }
  return roles;
}

export function unfillableRequirements({ definition, fixturePlan }) {
  const app = definition?.app ?? {};
  const entities = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
  const seeded = new Map(
    (fixturePlan?.entities ?? []).map(entry => [
      entry.entity,
      entry.mode === 'empty-state' ? 0 : (entry.records ?? []).length,
    ]),
  );
  const roles = creatingRoles(app);
  const problems = [];
  for (const view of app.views ?? []) {
    const actions = (view.actions ?? []).map(action => (typeof action === 'string' ? action : action?.id));
    if (!actions.includes('create')) continue;
    const entity = entities.get(view.entity);
    if (!entity) continue;
    for (const field of entity.fields ?? []) {
      if (field.required !== true) continue;
      // The plan marks a required field an assignment rule fills at create time as
      // nullable; the form never shows it and the server supplies it.
      if (field.assignedOnCreate === true || field.type === 'user') continue;
      // Nor is a field the create form does not draw: `createFormFieldsFor` drops both
      // before rendering, so neither can be the reason a submit fails. `filledBy` names
      // the role that fills it *after* the record exists, through the update form;
      // `derived` is recomputed by the server on every save. Reporting either as
      // unfillable would advise dropping `required` from a field nobody is being asked
      // for — the shape of the `longText` false positive this gate already carries a
      // paragraph about.
      if (typeof field.filledBy === 'string' && field.filledBy.trim() !== '') {
        // ...with one combination that is not merely undrawn but impossible, and it is
        // the one a reader of `payload-help` arrives at unaided: `filledBy` says the
        // creator does not supply this, `required` says the create is refused without
        // it, and both halves execute. `createFormFieldsFor` drops the field, then
        // `repository.ts` checks `!field.nullable && data[field.name] == null` and
        // refuses — and `nullable` is `field.required !== true`, decided in `derive` with
        // no reference to `filledBy`. So every create of this entity 400s, from every
        // role, on a form that looks complete.
        //
        // No heuristic and no corpus rate: the two keys are read straight off the
        // contract and the conflict is total. The shipped packs declare `filledBy`
        // nowhere, so this can only ever fire on the derive path, which is the path the
        // key exists for.
        if (field.required === true) {
          problems.push({
            view: view.id,
            field: `${entity.name}.${field.name}`,
            reason: `declared \`filledBy: ${field.filledBy.trim()}\` and \`required\` at once — the `
              + 'create form drops it because somebody else fills it, and the server then refuses '
              + 'the create because it arrived unset. Every create of this entity fails',
            fix: `Drop \`required\` from ${field.name} and keep \`filledBy\`: the field stays on the `
              + 'update form for that role to fill, and the record can exist before they do.',
          });
        }
        continue;
      }
      if (field.derived === true) continue;
      if (field.type === 'relation') {
        const target = field.relationEntity;
        const count = seeded.get(target);
        if (count === undefined || count === 0) {
          problems.push({
            view: view.id,
            field: `${entity.name}.${field.name}`,
            reason: `required relation to ${target}, which ships no records — the picker opens `
              + 'empty, QA leaves the field blank, the submit fails validation, and `create` '
              + 'reports as unverified on a form that is correct',
            fix: `Give ${target} initial records in \`forge fixtures\`, or drop \`required\` from `
              + `${field.name} if a ${entity.label ?? entity.name} really can exist without one.`,
          });
        }
        // Whose form this is — the question every check above this line omits.
        //
        // A relation control is empty for a role the contract refuses `read` on the
        // target whatever the fixture stage seeded: `useRelationStates` decides `denied`
        // from `permissions[target].canRead` alone, and `entity-form.tsx` draws a dashed
        // note reading 当前角色无权选择<label> where the picker would be. On an
        // *optional* field that is a degraded control and the sentence beside it is true.
        // On a *required* one it is a form that role can never submit, and every gate in
        // this file stayed green through it, because each reads the contract without ever
        // asking who is looking at it.
        //
        // Reported off a delivered HR console: `candidate`, the self-service applicant,
        // holds `create` on JobApplication, whose required `recruiter` and
        // `hiringManager` both point at Employee — an entity that role has no grant on at
        // all. The applicant met two dashed boxes above a 保存 button that cannot succeed,
        // and the run shipped with 24 static gates passing.
        //
        // Measured over the 416 shipped packs before it was written: **9 role×field cases
        // in 2 packs, against 4,896 role/entity pairs a View grants `create` on.** Both
        // packs are the real defect — a cinema whose `manager`/`operator`/`tenant_admin`
        // must set `CinemaTicketOrder.seat` without reading `CinemaSeat`, and a CRM whose
        // `sales_rep` must set `Lead.tenant` without reading `Tenant`. Sharp enough to
        // name every one of them, so it names them.
        const denied = roles.filter(entry => granted(entry.role, entity.name, 'create')
          && !granted(entry.role, target, 'read')
          && entry.subject !== target);
        if (denied.length > 0) {
          const who = denied.map(entry => `${entry.label} (${entry.id})`).join(', ');
          problems.push({
            view: view.id,
            field: `${entity.name}.${field.name}`,
            roles: denied.map(entry => entry.id),
            reason: `required relation to ${target}, which ${who} may create this record without `
              + 'being able to read — the picker renders as `当前角色无权选择` for them, the field '
              + 'stays required, and the form cannot be submitted by that role at all',
            fix: `Grant read on ${target}, or bind ${field.name} server-side, or drop \`required\` `
              + `from it. A role that is *meant* to be the ${target} is a different answer: say so `
              + 'in the contract and the runtime writes its own record into the field instead of '
              + 'drawing a control for it.',
          });
        }
        continue;
      }
      if (!selfServing(field.type)) {
        problems.push({
          view: view.id,
          field: `${entity.name}.${field.name}`,
          reason: `required field of type \`${field.type}\`, which the browser pass has no way to `
            + 'fill; the submit will fail and `create` will report as unverified',
          fix: 'Give the field a default, drop `required`, or fill it server-side on create.',
        });
      }
    }
  }
  return problems;
}

// The Views that will render nothing, named before a browser opens.
//
// `empty-state` is a legitimate answer and this does not refuse it. What it refuses is
// the answer being invisible: the mode is chosen in `fixtures`, one entity at a time,
// and what it costs is a page -- sometimes a whole console of them -- that a person
// opens and finds bare. Routed Views only, because the browser pass walks
// `app.navigation` and so does the user.
export function emptySurfaces({ definition, fixturePlan }) {
  const app = definition?.app ?? {};
  const seeded = new Map(
    (fixturePlan?.entities ?? []).map(entry => [
      entry.entity,
      entry.mode === 'empty-state' ? 0 : (entry.records ?? []).length,
    ]),
  );
  const routed = new Set((app.navigation ?? [])
    .map(item => item?.view ?? item?.viewId)
    .filter(Boolean));
  const found = [];
  for (const view of app.views ?? []) {
    if (!view?.id || (routed.size > 0 && !routed.has(view.id))) continue;
    const names = [...new Set([view.entity, ...(view.entities ?? [])].filter(Boolean))];
    if (names.length === 0) continue;
    // A composite reading four entities is empty only when all four are.
    if (!names.every(name => seeded.get(name) === 0)) continue;
    found.push(`${view.id} (${names.join(', ')})`);
  }
  return found;
}

export async function mutationReadiness(appRoot) {
  const root = path.resolve(appRoot);
  const [definition, fixturePlan] = await Promise.all([
    readJson(path.join(root, 'industry/final-app-definition.json')),
    readJson(path.join(root, 'industry/fixture-plan.json')),
  ]);
  if (!definition) return { gate: 'mutation-readiness', status: 'skip', detail: 'no shipped contract' };
  // The name list and the entries can disagree, and the entries are the record of truth:
  // a `pendingEntityNames` entry whose own `entities[]` row already holds `initial-data`
  // records is a stale list, not an unanswered entity. Measured (2026-09-07, a
  // multi-tenant donation CRM): a redomain carried 85 authored records back over the fresh
  // plan and left the fresh plan's five names in the list, so this gate failed three
  // verify runs in a row while every page had rows. An entity the list names that the
  // entries do not know at all is still pending -- nothing has answered for it.
  const settledByEntries = new Map((fixturePlan?.entities ?? [])
    .map(entry => [String(entry?.entity ?? ''), entry]));
  const pending = fixturePlan
    ? (fixturePlan.pendingEntityNames ?? []).filter(name => {
      const entry = settledByEntries.get(String(name));
      return !entry || !entry.mode || entry.mode === 'pending';
    })
    : [];
  if (!fixturePlan || pending.length > 0) {
    // Blocking, not skipping. This used to skip so that a run mid-fixtures did not get
    // one warning per view about a decision nobody had made yet -- but `verify` reads
    // `skip` as "carry on", so the ~50s browser pass ran against a database with no
    // rows in it.
    //
    // Every list is then empty, and empty lists are identical: a measured run got
    // `order-kanban rendered the same domain result as reservation-calendar`,
    // `restaurant-guest-workspace ... as restaurant-hub` and
    // `kitchen-ticket-builder ... as reservation-calendar` across three consecutive
    // browser passes on seven unseeded entities. None of those was a defect in a page.
    // The run spent three passes and three repair rounds on the shape of `[]`.
    //
    // `pending` is the unanswered state, so this is the same argument as the typecheck
    // gate one layer out: the cheap check already knows the expensive one has nothing
    // to look at.
    return {
      gate: 'mutation-readiness',
      status: 'fail',
      detail: fixturePlan
        ? `${pending.length} entit${pending.length === 1 ? 'y is' : 'ies are'} still `
          + `\`pending\` in the fixture plan: ${pending.join(', ')}. The browser pass reads `
          + 'rendered records, so every View over these opens empty — and two empty lists '
          + 'render the same domain result, which the pass reports as a duplicate surface '
          + 'on pages that are correct.'
        : 'no fixture plan; `forge fixtures <root>` has not run.',
      decide: 'Answer the fixtures question first: `forge fixtures <root>` for the plan, '
        + 'then `forge fixtures <root> --apply`. An entity that should genuinely open '
        + 'empty is `empty-state`, which passes this gate; `pending` means unanswered.',
    };
  }

  const problems = unfillableRequirements({ definition, fixturePlan });
  const empty = emptySurfaces({ definition, fixturePlan });
  if (problems.length === 0 && empty.length === 0) return { gate: 'mutation-readiness', status: 'pass' };
  return {
    gate: 'mutation-readiness',
    status: 'warn',
    ...(empty.length > 0
      ? {
        emptySurfaces: {
          views: empty.slice(0, 12),
          ...(empty.length > 12 ? { omitted: empty.length - 12 } : {}),
          detail: `${empty.length} routed View(s) render an entity the plan seeds with no records, `
            + 'so they open on their empty state and stay there for anyone who only reads the '
            + 'product.',
          why: 'Usually not a decision anybody made. The plan validator refuses `initial-data` for '
            + 'a private or transactional entity in a `toc` product -- `Reservation is a private '
            + 'or transactional ToC entity that the local provider does not seed; use '
            + 'empty-state` -- and a back-office console for a consumer product is made almost '
            + 'entirely of those entities. A delivered 服务订单 console shipped three such pages, '
            + 'all reading 当前没有记录, and the user reported the product as broken.',
          decide: 'If these pages are the operator\'s workspace rather than the visitor\'s, the '
            + 'audience is what is wrong, not the fixtures: `forge derive <root> --stdin` with '
            + '`"audience": "tob"` seeds them, and it has to happen before `scaffold`. If the '
            + 'product really is consumer-facing and these records are the visitors\' own, the '
            + 'empty state is correct -- and then it is the page that has to earn it: the create '
            + 'control the View declares is what fills it, and the empty state should name that '
            + 'action rather than print 暂无数据.',
        },
      }
      : {}),
    ...(problems.length > 0 ? { problems: problems.slice(0, 12) } : {}),
    ...(problems.length > 12 ? { omitted: problems.length - 12 } : {}),
    ...(problems.length > 0
      ? {
        note: 'The browser pass will report `unverifiedBusinessActionTargets` for the Views under '
          + '`problems`. It is not the page: the form cannot be completed by anything that does '
          + 'not already know the business. Fix it here, in the contract or the fixtures, rather '
          + 'than in the pages.',
      }
      : {}),
  };
}
