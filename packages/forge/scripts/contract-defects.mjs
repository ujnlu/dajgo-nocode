// Failures the contract makes unsatisfiable, found before a browser is opened.
//
// The browser pass reports what it sees, and some of what it sees is not a defect in
// the page. `role-product-projection-did-not-change:admin,manager,tenant_admin` says
// three personas render the same product -- and they do, because their permission maps
// are identical in the contract. No arrangement of pixels makes two identical grants
// look different. It arrived as a page failure anyway, went into the repair plan
// grouped under `App.tsx`, and survived every round: two of the five rounds in a
// measured run made zero net progress, and this was part of why.
//
// A repair loop that cannot tell "you wrote this wrong" from "this cannot be written
// right" does not converge. So the contract is asked first, statically, and what it
// answers is subtracted from what the browser pass is allowed to blame on the author.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { actionStateEffects, isStateField, stateFieldOf } from './lib/contract-commands.mjs';

// Every entity a View puts on the page.
//
// Three places asked this question and one of them asked it differently: the two role
// projections below collect `children[].inline.entity` and
// `navigationClosedToDefaultRole` did not, so a composed View — a page whose entity
// content is an inline child rather than a top-level binding, which is how
// `PageSection`-style Views carry their data — read as entity-less to that check and as
// data-bearing to the other two. The disagreement is what made it worth extracting: the
// shape a View uses to hold an entity is not a judgment any one caller should be
// re-deriving, and the three had already drifted apart while nothing was reading them
// side by side.
export function viewEntities(view) {
  return [...new Set([
    view?.entity,
    ...(view?.entities ?? []),
    ...(view?.children ?? []).map(child => child?.inline?.entity),
  ].filter(Boolean))];
}

// What the browser pass compares per persona: the navigation it can reach, and the
// records and commands that follow from its grants. Reconstructed from the contract
// rather than the DOM, on the same three capabilities the product can actually show.
// `delete` is left out on purpose -- a product that renders no delete control is
// normal, and two roles differing only there really do look identical.
function roleProjection(roleId, definition, navigation, entities) {
  const reachable = navigation
    .filter(entry => (entry.roles ?? []).length === 0 || (entry.roles ?? []).includes(roleId))
    .map(entry => entry.view ?? entry.viewId)
    .filter(Boolean)
    .sort();
  const wildcard = definition?.access === '*';
  const grants = entities.map(name => {
    const entry = wildcard ? { read: true, create: true, update: true } : (definition?.entities?.[name] ?? {});
    // A row-scoped grant is an expression, not a boolean: two roles holding different
    // expressions see different records, so the expression itself is the value.
    const value = key => (typeof entry?.[key] === 'string' ? entry[key] : Boolean(entry?.[key]));
    return `${name}:${value('read')}/${value('create')}/${value('update')}`;
  });
  return JSON.stringify({ reachable, grants });
}

export function duplicateRoleProjections(contract) {
  const app = contract?.app ?? {};
  const source = app.roles?.roles ?? app.roles ?? {};
  const roleIds = Object.keys(source).filter(key => !['accessPolicy', 'defaultRole', 'roles'].includes(key));
  if (roleIds.length < 2) return [];
  const navigation = app.navigation ?? [];
  const entities = (app.entities ?? []).map(entity => entity.name).sort();

  const byProjection = new Map();
  for (const roleId of roleIds) {
    const key = roleProjection(roleId, source[roleId], navigation, entities);
    byProjection.set(key, [...(byProjection.get(key) ?? []), roleId]);
  }
  return [...byProjection.values()]
    .filter(group => group.length > 1)
    .map(group => group.sort());
}

// One navigation for every persona.
//
// `duplicateRoleProjections` above asks whether two roles are the same *product*, and
// it is a strict question: it compares the reachable views and every read/create/update
// grant together. A contract where five roles all read every entity and differ only in
// what they may write answers "no duplicates" -- correctly -- while rendering the same
// left-hand menu for all five, because `ViewNav` scopes navigation by the read grant
// and nothing else. Reported from a delivered app: seven roles, fifty-six pages, and
// switching persona changed nothing a reader could see.
//
// So this asks the narrower question directly, in the same terms `ViewNav` uses --
// `access: '*'` and `inherits` resolved the way `open-shell.mjs` and the QA collector
// resolve them, then a view is reachable when the role can read any entity it shows.
// A product whose roles really do all read everything is a real product, so this
// reports rather than fails; what it buys is that shipping one is a decision.
// A navigation entry that no role can project.
//
// "首页呢" — the home page. The request named four navigation items, the contract
// declared all four as Views, `app.navigation` listed all four, `App.tsx` routed all
// four, four page files were written, and every static gate passed. Then the browser
// pass reported `role-navigation-mismatch:visitor:expected=restaurant-menu,
// restaurant-reserve:actual=restaurant-home,restaurant-menu,restaurant-mine,
// restaurant-reserve` — the page was offering more than the contract grants — and the
// author did the only thing that clears that: deleted 首页 from the navigation. The
// product shipped without the home page it was asked for, sixty minutes in, and the
// gate that forced it was right about the contract every step of the way.
//
// The contract was the thing that was wrong. `navigationViewIdsForRole` admits an entry
// only when the role can read one of its View's entities, so a landing page over an
// entity nobody may read is in the navigation list and in nobody's navigation. Checked
// here rather than in the browser because it is decided entirely by the contract, and
// because reaching the browser with it costs a pass and then costs the feature.
//
// `routeReachability` looks like the gate for this and is not: it reconciles the raw
// `app.navigation` list against routes and files, and by that reading the entry is
// present and reachable. The projection is the part nothing read.
export function unprojectedNavigation(contract) {
  const app = contract?.app ?? {};
  const source = app.roles?.roles ?? app.roles ?? {};
  const roleIds = Object.keys(source).filter(key => !['accessPolicy', 'defaultRole', 'roles'].includes(key));
  const navigation = app.navigation ?? [];
  if (roleIds.length === 0 || navigation.length === 0) return [];

  const viewsById = new Map((app.views ?? []).map(view => [view.id, view]));
  const entitiesOf = viewId => viewEntities(viewsById.get(viewId));
  const parentsOf = definition => (Array.isArray(definition?.inherits)
    ? definition.inherits
    : definition?.inherits ? [definition.inherits] : []).map(String);
  const canRead = (roleId, entity, visiting = new Set()) => {
    if (visiting.has(roleId)) return false;
    const definition = source[roleId];
    if (!definition) return false;
    if (definition.access === '*' || definition.access === true) return true;
    if (definition.entities?.[entity]?.read) return true;
    const next = new Set(visiting).add(roleId);
    return parentsOf(definition).some(parent => canRead(String(parent), entity, next));
  };

  // A create-only form is reachable by the role that may *create*, and asking it for `read`
  // is the wrong question. Measured on an HR delivery: the candidate portal is an
  // `EntityForm` over JobApplication with `actions: ["create"]`, the public `candidate` role
  // holds `create: true` and no read (it must not browse other people's applications), and
  // this gate reported the page as projected to nobody — the run then had to invent a read
  // grant that matches no row (`record.id == '__public-none__'`) to get past it. The runtime
  // (`ViewRenderer` asks `canCreate` for a Form) and `navigationViewIdsForRole` both already
  // read `create` here; this gate was the one place still asking for `read`.
  const canCreate = (roleId, entity, visiting = new Set()) => {
    if (visiting.has(roleId)) return false;
    const definition = source[roleId];
    if (!definition) return false;
    if (definition.access === '*' || definition.access === true) return true;
    if (definition.entities?.[entity]?.create) return true;
    const next = new Set(visiting).add(roleId);
    return parentsOf(definition).some(parent => canCreate(String(parent), entity, next));
  };
  const createOnly = view => {
    const actions = (view?.actions ?? []).map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? ''));
    return /form/iu.test(String(view?.type ?? view?.archetype ?? ''))
      || (actions.length > 0 && actions.every(action => action === 'create'));
  };

  const orphans = [];
  for (const entry of navigation) {
    const viewId = entry.view ?? entry.viewId;
    if (!viewId) continue;
    const scoped = entry.roles ?? [];
    const entities = entitiesOf(viewId);
    const view = viewsById.get(viewId);
    // Chrome with no entity behind it is reachable by every role, same as in `ViewNav`.
    if (entities.length === 0 && scoped.length === 0) continue;
    const admitted = roleIds.filter(roleId => {
      if (scoped.length > 0 && !scoped.includes(roleId)) return false;
      if (entities.length === 0) return true;
      return entities.some(entity => canRead(roleId, entity))
        || (createOnly(view) && entities.some(entity => canCreate(roleId, entity)));
    });
    if (admitted.length === 0) {
      orphans.push({
        view: viewId,
        ...(entry.label ? { label: entry.label } : {}),
        ...(scoped.length > 0 ? { scopedToRoles: scoped } : {}),
        ...(entities.length > 0 ? { needsReadOn: entities } : {}),
        ...(createOnly(view) ? { orCreateOn: entities } : {}),
      });
    }
  }
  return orphans;
}

// Navigation the default role is shut out of, on entries that carry nothing to protect.
//
// The name says what is checked, which the first one did not: it read
// `defaultRoleLockedOut` and its comment described "the View the product opens on",
// while the loop walked every navigation entry. Those are different findings — the
// landing entry is decided by forge's own projection (`projected.views[0]`, after the
// `--enterprise--` showcases are dropped), and reconstructing that derivation here would
// be a fourth copy of it, wrong the first time it drifted. So the check keeps the wider
// scope it always had and now says so, and the landing case is the instance that matters
// most rather than the only one described.
//
// That instance, reproduced end to end on a real scaffold of `toc/toc-restaurant`:
// `defaultRole` is `visitor`, `/` redirects to `restaurant-home`, and that View's
// navigation entry reads `roles: ["admin"]`. Every visitor — the entire audience of a
// consumer product — landed on 无权访问, with the navigation beside it listing the three
// pages they could open. An acceptance review of the delivered product filed it as a P0
// blocker and could only describe it as "首页访问角色异常"; the cause is one array in the
// compiled contract.
//
// `unprojectedNavigation` above cannot catch it: that asks whether *any* role can reach
// the entry, and `admin` can. This asks the different question — whether the role the
// product opens as can — and only about entries with nothing to protect.
//
// Scoped to Views that carry **no entity**, deliberately. A View over an entity the
// default role may not read is a real permission decision and often correct (an operator
// console inside a consumer product). A View with no entity has no data to protect, so a
// role scope on it can only hide navigation — and `ViewNav` and `unprojectedNavigation`
// both already treat entity-less chrome as reachable by everyone when it is *unscoped*,
// which makes an explicit scope on one the anomaly rather than the rule.
//
// "Carries no entity" through `viewEntities`, which is the only reading of it in this
// file. Inlined here, it missed `children[].inline.entity` — so a composed page holding
// its records in an inline child counted as chrome, and an admin console built that way
// was reported as a mistake for being scoped to admin. The two role projections above
// had always counted those children; this is the same question, asked once.
//
// A warning rather than a blocker. The check is a judgment about intent — an entity-less
// admin console page scoped to admin is a legitimate product — and a gate that blocks on
// an unmeasured judgment is one that gets worked around.
//
// It has been measured now. This used to say the corpus could not be: "navigation is
// synthesized at compile time and the 416 precomputed packs do not carry any". They do —
// all 416, 1,974 entries, 343 packs with entries carrying explicit `roles` — so this
// function runs over the packs directly, no scaffolding involved. It fires on **11 of 416
// (3%)**, one entry each, every one of them tob.
//
// The rate is gate-shaped; the eleven are not. Read end to end they are one shape:
// `用量分析`, `预订分析`, `运营分析`, `效果复盘仪表盘`, `潮汐与气象窗口` — a management
// analytics page scoped to `admin`/`manager`/`auditor`/`super_admin` with a front-line
// default role (`operator`, `sales_rep`, `support-agent`) left out. That is the legitimate
// product this comment's first paragraph describes, eleven times, not a defect eleven
// times. So it stays a warning — for a reason that was checked rather than assumed, and
// against a population small enough that the next person can re-read all of it.
export function navigationClosedToDefaultRole(contract) {
  const app = contract?.app ?? {};
  const defaultRole = app.roles?.defaultRole ?? app.defaultRole;
  const navigation = app.navigation ?? [];
  if (typeof defaultRole !== 'string' || !defaultRole || navigation.length === 0) return [];
  const viewsById = new Map((app.views ?? []).map(view => [view.id, view]));
  const locked = [];
  for (const entry of navigation) {
    const viewId = entry.view ?? entry.viewId;
    if (!viewId) continue;
    const scoped = entry.roles ?? [];
    if (scoped.length === 0 || scoped.includes(defaultRole)) continue;
    const view = viewsById.get(viewId);
    if (viewEntities(view).length > 0) continue;
    locked.push({
      view: viewId,
      ...(entry.label ? { label: entry.label } : {}),
      scopedToRoles: scoped,
      ...(view?.type ? { viewType: view.type } : {}),
    });
  }
  return locked;
}

export function uniformRoleNavigation(contract) {
  const app = contract?.app ?? {};
  const source = app.roles?.roles ?? app.roles ?? {};
  const roleIds = Object.keys(source).filter(key => !['accessPolicy', 'defaultRole', 'roles'].includes(key));
  const navigation = app.navigation ?? [];
  if (roleIds.length < 2 || navigation.length === 0) return null;

  const viewsById = new Map((app.views ?? []).map(view => [view.id, view]));
  const entitiesOf = viewId => viewEntities(viewsById.get(viewId));
  const parentsOf = definition => (Array.isArray(definition?.inherits)
    ? definition.inherits
    : definition?.inherits ? [definition.inherits] : []).map(String);
  const canRead = (roleId, entity, visiting = new Set()) => {
    if (visiting.has(roleId)) return false;
    const definition = source[roleId];
    if (!definition) return false;
    if (definition.access === '*' || definition.access === true) return true;
    if (definition.entities?.[entity]?.read) return true;
    const next = new Set(visiting).add(roleId);
    return parentsOf(definition).some(parent => canRead(String(parent), entity, next));
  };

  const reachableFor = roleId => navigation
    .map(entry => entry.view ?? entry.viewId)
    .filter(Boolean)
    .filter(viewId => {
      const scoped = navigation.find(entry => (entry.view ?? entry.viewId) === viewId)?.roles ?? [];
      if (scoped.length > 0 && !scoped.includes(roleId)) return false;
      const entities = entitiesOf(viewId);
      // A view showing no entity is chrome every role reaches, same as in `ViewNav`.
      if (entities.length === 0) return true;
      return entities.some(entity => canRead(roleId, entity));
    })
    .sort();

  const byRole = roleIds.map(roleId => [roleId, reachableFor(roleId)]);
  const first = JSON.stringify(byRole[0][1]);
  if (!byRole.every(([, views]) => JSON.stringify(views) === first)) return null;
  return { roles: roleIds.sort(), views: byRole[0][1] };
}

// The messages the browser pass will emit for these groups, so `repair` can recognise
// them without re-deriving the reasoning.
export function unrepairableMessages(groups) {
  const messages = new Set();
  for (const group of groups) {
    messages.add('role-product-projection-did-not-change');
    messages.add(`role-product-projection-did-not-change:${group.join(',')}`);
  }
  return messages;
}

// An `EntityList` that declares no columns.
//
// The same argument as the role projections above, on a different axis. The browser
// pass turns on `exactFieldProjection` for every `EntityList` and compares what the
// page rendered against the View's declared columns. Declared none means the expected
// set is empty, and an empty expected set does not mean "anything goes" -- it means
// every column the page renders is unexpected, reported as
// `has unexpected visible fields:<every column>`. Rendering fewer does not help;
// rendering none fails the checks that want a domain result.
//
// No page satisfies it, so it is not the author's to fix. All 416 shipped packs
// declare columns on every list, so this only reaches a run through `forge derive` or
// a hand-written `extend`. A measured run met it, correctly diagnosed the empty list,
// and then hand-edited `industry/final-app-definition.json` -- the one file the Skill
// says never to edit -- which desynchronised `domainSignature` from the compiled
// `contract.ts` and cost five further browser passes at 4 minutes each.
export function listViewsWithoutColumns(contract) {
  const app = contract?.app ?? {};
  const routed = new Set((app.navigation ?? [])
    .map(item => item?.view ?? item?.viewId)
    .filter(Boolean));
  return (app.views ?? [])
    .filter(view => view?.id
      && view.type === 'EntityList'
      && view.entity
      && (routed.size === 0 || routed.has(view.id))
      && !(Array.isArray(view.columns) && view.columns.length > 0)
      && !(Array.isArray(view.config?.columns) && view.config.columns.length > 0))
    .map(view => view.id);
}

// A command that can only ever fail: it names a state change no machine on its entity
// can perform.
//
// The check the lifecycle inference made possible. `stateEffects` resolves everything
// each declared action does to the record -- through the workflows bound to it, or off
// its own `statusField`/`statusValue` -- and the entity's fields say which transitions
// exist. A
// target outside that set is a button whose only outcome is `400 Invalid action state
// transition`, and a field with no machine behind it is `400 No state machine for
// action`. Both are contract defects, and neither is visible until someone clicks.
//
// Reported, not repaired, and the command still compiles. Dropping it would hide the
// defect: the product would ship with the command silently missing, and the request that
// asked for 下架 would be answered by a page that never mentions it. The client's
// availability rule leaves this exact case offered for the same reason -- it hides what
// it can prove illegal, never what it merely cannot read.
export function unreachableCommandTargets(contract) {
  const app = contract?.app ?? {};
  const entities = new Map((app.entities ?? []).map(entity => [entity.name ?? entity.id, entity]));
  const problems = [];
  for (const action of app.actions ?? []) {
    const entity = entities.get(action.entity);
    if (!entity) continue;
    // Every effect is checked. A command that moves two columns fails on either one, and
    // the server stops at the first illegal step -- so a gate reading only the first
    // would pass a command whose second move nothing can perform.
    //
    // `stateEffects` is one entry per `set_state` step, so a workflow that declares the
    // same move twice reaches here twice. That repetition is a real defect -- the server
    // refuses the second -- but it is one thing to tell the author, not two identical
    // sentences, and this gate is about whether the target exists at all.
    const reported = new Set();
    for (const effect of actionStateEffects(action, app.workflows ?? [])) {
      const key = `${effect.field}\u0000${effect.to}`;
      if (reported.has(key)) continue;
      reported.add(key);
      // Resolved with the app, because the gate has to judge the column the *server*
      // will write. A step that names no field lands on the plan's lifecycle, and
      // reading the entity alone resolved it by declaration order instead -- so on an
      // entity with two machines this gate reported `400 No state machine` / `Invalid
      // transition` against a column the command never touches, while a genuinely
      // unreachable target on the real column went unnamed. A gate aimed at the wrong
      // column is worse than no gate: it costs an author a real fix to chase a defect
      // that is not there.
      const field = effect.field ?? stateFieldOf(entity, app);
      const declared = (entity.fields ?? []).find(candidate => candidate.name === field);
      if (!field || !declared || !isStateField(declared)) {
        problems.push(
          `action \`${action.id}\` sets \`${field ?? '(no field)'}\` on ${action.entity}, which `
          + 'declares no state machine for it, so the command can only answer '
          + '`400 No state machine for action`.',
        );
        continue;
      }
      const reachable = (declared.transitions ?? []).some(transition => String(transition.to) === effect.to);
      if (!reachable) {
        problems.push(
          `action \`${action.id}\` moves ${action.entity}.${field} to \`${effect.to}\`, which no `
          + `transition on that field declares (${(declared.transitions ?? []).map(t => t.to).join(', ') || 'none'}), `
          + 'so the command can only answer `400 Invalid action state transition`.',
        );
      }
    }
  }
  return problems;
}

// A command with nothing behind it: the server would find it, permit it, execute no step
// and answer 200 with the record unchanged.
//
// `runAction` executes exactly four things — a bound workflow's `set_state`,
// `update_record`, `create_record` and `approval_gate` steps (plus `navigate_view`, which
// only decides where to go next), an action's own `statusField`/`statusValue`, and a
// `create_related`'s `targetEntity`. An action that has none of them is a button whose
// press cannot change anything, and it is the worst shape a control can have: no error to
// point at, no console line, a row that re-renders identically. A delivered memorial portal
// shipped six of them and the report was "点击按钮没有反应".
//
// The renderer already declines to draw the CRUD-verb aliases (`create`/`update`/`delete`
// and their `_record` spellings) because those name dialogs the surface draws itself, so
// they are not reported here — hiding them is correct and complete. What is left is an
// action that asks to be a command and has no body: `restaurant-management` declares
// `transition-reservation` and `advance-waitlist` as `update_status` with no `statusValue`.
//
// Reported rather than repaired: what the command was meant to do is a question only the
// author can answer, and inventing a target state would be the renderer guessing at the
// domain.
const CRUD_VERB_ACTION_TYPES = new Set([
  'create', 'create_record', 'update', 'update_record', 'delete', 'delete_record',
]);


// An approval rule whose approvers do not exist in this product.
//
// `derive-domain.mjs` already reports this on a *payload* (`approval-rule-names-unknown-role`);
// nothing reported it on a *compiled* contract, so a product scaffolded straight from an
// industry pack never heard it. The corpus writes generic names into rules whose packs
// never declare them: `tob/smart-eldercare-platform` names `manager` / `admin` on three
// approval rules in a product whose roles are super_admin, facility_admin, clinician …
// `approvalRoleRefusal` refuses every role outside `approverRoles`, so the approval command
// exists, is drawn, is granted, and refuses everyone but whichever role holds `access: '*'`.
// Measured 2026-09-07 on the shipped corpus: 3 of 387 approval rules, all three survivable
// only through that wildcard role.
//
// Reported, not failed, for the same reason derive reports it: a spelling mismatch is a
// fact about the rule, and the product still compiles and routes around it.
export function approvalNamesUnknownRole(contract) {
  const app = contract?.app ?? {};
  const source = app.roles?.roles ?? app.roles ?? {};
  const roleIds = new Set(Object.keys(source)
    .filter(key => !['accessPolicy', 'defaultRole', 'roles'].includes(key)));
  if (roleIds.size === 0) return [];
  const unrestricted = [...roleIds].filter(id => source[id]?.access === '*');
  const findings = [];
  for (const [id, rule] of Object.entries(app.rules?.approval ?? {})) {
    if (rule?.type !== 'approval') continue;
    const approvers = rule.effect?.approverRoles ?? rule.roles;
    if (!Array.isArray(approvers) || approvers.length === 0) continue;
    const unknown = approvers.filter(role => typeof role === 'string' && !roleIds.has(role));
    if (unknown.length === 0) continue;
    findings.push({
      rule: id,
      entity: rule.entity ?? null,
      unknown,
      stranded: unknown.length === approvers.length,
      signers: unrestricted,
    });
  }
  return findings;
}

export function inertCommands(contract) {
  const app = contract?.app ?? {};
  const workflows = new Map((app.workflows ?? []).map(workflow => [workflow.id, workflow]));
  const EXECUTED = new Set([
    // `notify` 是第六种,而它必须在这张表上:一条只发通知的命令(「催办」「知会法务」)不改
    // 任何字段,少了这一行就会被判成「按下去什么都不做」的死按钮 —— 而它做的事恰恰是这个
    // 产品对外说的唯一一句话。
    'set_state', 'update_record', 'create_record', 'approval_gate', 'navigate_view', 'notify',
  ]);
  const problems = [];
  for (const action of app.actions ?? []) {
    if (CRUD_VERB_ACTION_TYPES.has(action.type)) continue;
    if (typeof action.statusValue === 'string') continue;
    if (action.type === 'create_related' && typeof action.targetEntity === 'string') continue;
    const bound = [
      ...(action.workflowId ? [workflows.get(action.workflowId)] : []),
      ...(app.workflows ?? []).filter(workflow => workflow.trigger?.type === 'record_command'
        && workflow.trigger.actionId === action.id),
    ].filter(workflow => workflow && workflow.enabled !== false);
    const steps = bound.flatMap(workflow => workflow.steps ?? []);
    // `navigate_view` alone is a real outcome — the client follows `navigateTo` — so a
    // workflow that only navigates is not inert.
    if (steps.some(step => EXECUTED.has(step?.type))) continue;
    problems.push(
      `action \`${action.id}\` on ${action.entity ?? '(no entity)'} declares `
      + `\`type: "${action.type}"\` and nothing the server executes — no bound workflow step, `
      + 'no `statusValue`, no `targetEntity` — so clicking it answers 200 with the record '
      + 'unchanged and reports nothing.',
    );
  }
  return problems;
}

// 一条对着空气发的通知,和一条盯着不存在的列的提醒。
//
// 两个都只有在**该响的时候没响**才看得出来,而那一刻没有人在看:一条 `notify` 指向没声明的
// integration,发件箱里会多一行 kind 为 mock 的记录,读起来像「发出去了(mock)」;一条提醒
// 盯着拼错的列名,`dueAtOf` 每次都读出 null,于是它一辈子不触发,一行日志都没有。
//
// 两种都在这里被说出来,而不是被修:该发给谁、该盯哪一列,只有作者答得上。
export function unwiredOutbound(contract) {
  const app = contract?.app ?? {};
  const declared = new Set((app.integrations ?? []).map(item => item?.id).filter(Boolean));
  const entities = new Map((app.entities ?? []).map(entity => [entity.name ?? entity.id, entity]));
  const problems = [];
  for (const workflow of app.workflows ?? []) {
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'notify') continue;
      if (typeof step.integration !== 'string' || !step.integration) {
        problems.push(`workflow \`${workflow.id}\` has a \`notify\` step naming no integration, `
          + 'so it can only ever reach the mock adapter.');
        continue;
      }
      if (!declared.has(step.integration)) {
        problems.push(`workflow \`${workflow.id}\` notifies \`${step.integration}\`, which `
          + `\`integrations\` does not declare (${[...declared].join(', ') || 'none declared'}) — `
          + 'the message lands in the outbox against the mock adapter and reads as delivered.');
      }
    }
  }
  for (const reminder of app.reminders ?? []) {
    const entity = entities.get(reminder?.entity);
    if (!entity) {
      problems.push(`reminder \`${reminder?.id}\` watches ${reminder?.entity}, which this `
        + 'contract declares no entity for, so it can never fire.');
      continue;
    }
    const field = (entity.fields ?? []).find(candidate => candidate.name === reminder.dateField);
    if (!field) {
      problems.push(`reminder \`${reminder.id}\` watches ${reminder.entity}.${reminder.dateField}, `
        + `which that entity does not declare (${(entity.fields ?? []).map(item => item.name).join(', ') || 'no fields'}) — `
        + 'the column reads as absent on every row and the reminder never fires.');
    } else if (!/date|time/iu.test(String(field.type ?? ''))) {
      problems.push(`reminder \`${reminder.id}\` watches ${reminder.entity}.${reminder.dateField}, `
        + `which is declared \`${field.type}\` rather than a date — a due date this product cannot read.`);
    }
    if (reminder.integration && !declared.has(reminder.integration)) {
      problems.push(`reminder \`${reminder.id}\` sends through \`${reminder.integration}\`, which `
        + '`integrations` does not declare, so it can only reach the mock adapter.');
    }
  }
  return problems;
}

export async function contractDefects(appRoot) {
  const contract = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!contract) return { gate: 'contract-defects', status: 'skip', detail: 'no shipped contract' };

  const app = contract.app ?? {};
  const groups = duplicateRoleProjections(contract);
  const columnless = listViewsWithoutColumns(contract);
  const uniform = uniformRoleNavigation(contract);
  const orphans = unprojectedNavigation(contract);
  const commands = unreachableCommandTargets(contract);
  const inert = inertCommands(contract);
  const closed = navigationClosedToDefaultRole(contract);
  const unwritable = unwritableWorkflowRecords(contract);
  const unresolvable = unresolvableWorkflowValues(contract);
  const outbound = unwiredOutbound(contract);
  const documents = documentLayoutDefects(contract);
  const recipients = malformedWorkflowRecipients(contract);
  const approvals = approvalNamesUnknownRole(contract);
  if (
    groups.length === 0 && columnless.length === 0 && !uniform && approvals.length === 0
    && orphans.length === 0 && commands.length === 0 && closed.length === 0
    && inert.length === 0 && unwritable.length === 0 && unresolvable.length === 0
    && outbound.length === 0 && documents.length === 0 && recipients.length === 0
  ) {
    return { gate: 'contract-defects', status: 'pass' };
  }
  // First, because it is the one defect here with no symptom. Every other finding in this
  // gate produces a visible error the moment somebody clicks; an inert command produces a
  // 200 and an unchanged row, which reads exactly like a control that worked.
  if (inert.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      inertCommands: inert,
      detail: `${inert.length} declared command(s) have nothing the server executes, so `
        + `clicking one changes nothing and says nothing: ${inert.join(' ')}`,
      decide:
        'Give the command a body: a `statusValue` (with `statusField`) for a state change, '
        + 'a workflow bound by `workflowId` or a `record_command` trigger for anything '
        + 'else, or `targetEntity` + `fieldMappings` for a `create_related`. If the command '
        + 'was not meant to exist, remove it — a button that cannot act is worse than an '
        + 'absent one, because nothing on the page says so.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Second, and for the same reason as the first: 一条对着空气发的通知没有症状。发件箱里
  // 多一行 `mock`,读起来像「发出去了」,而一条盯着拼错列名的提醒连那一行都没有 —— 它只是
  // 永远不响,而「永远不响」和「还没到期」在产品里长得一模一样。
  if (outbound.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      unwiredOutbound: outbound,
      detail: `${outbound.length} outbound declaration(s) point at nothing: ${outbound.join(' ')}`,
      decide:
        'Declare the integration the step or reminder names (`forge payload-help` carries '
        + 'the shape), or point it at one that exists. A reminder watching a column the '
        + 'entity does not declare needs the column added or the name corrected — it is not '
        + 'firing today and nothing says so.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Between the two, and closer to the first than it looks: an unresolvable addressee does
  // not lose a notification, it refuses the *move* — the server resolves `recipients`
  // inside the transaction of the transition that fired the workflow, so the record stays
  // put and the operator reads a sentence about workflow recipients on a dialog that was
  // about delivering a result.
  if (recipients.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      malformedWorkflowRecipients: recipients,
      detail: `${recipients.length} workflow recipient declaration(s) cannot be resolved, so `
        + `the move that fires each one is refused outright: ${recipients.join(' ')}`,
      decide:
        'Point `recipients.role` at a role that declares `subject: { entity, roleField }` '
        + '(the account table its holders live in), and `recipients.field` at a `relation` '
        + 'column on the created entity whose target is that subject entity. A role with no '
        + 'subject has no holders to address — give it one, or drop `recipients` and write '
        + 'the addressee into `values` from `$record.<relation>`.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Third, because the operator sees *something* -- but not the truth. The step fails at
  // the insert, `runAction`'s transaction takes the earlier steps back out, and the error
  // names a required field on an entity nobody was editing. Two delivered products shipped
  // it; measured over the 416-pack corpus and the eight evaluation contracts this reports
  // nothing, so it costs an author nothing to leave on.
  if (unwritable.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      unwritableWorkflowRecords: unwritable,
      detail: `${unwritable.length} workflow step(s) create a record the entity's own `
        + `required fields refuse: ${unwritable.join(' ')}`,
      decide:
        'Give the step every required field of its target — `$now` for a timestamp, '
        + '`$user.id` for an actor, `$record.<field>` to carry one over from the record the '
        + 'command runs on. If the column is not something a command can know, it is not '
        + 'required: drop `required` on the entity instead. Leaving it is the one option '
        + 'that does not work, because the command can then only ever fail.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Fourth: a value that resolves to nothing, or to something the column cannot be. The
  // symptom is an empty cell or a broken image on every record the step touches, and it
  // appears only on records made *through the product* — the seeded ones are written by a
  // different path and look right, which is why a delivered memorial portal shipped with
  // six working QR codes and every new one broken.
  if (unresolvable.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      unresolvableWorkflowValues: unresolvable,
      detail: `${unresolvable.length} workflow value(s) cannot be what the column they `
        + `write is declared to be: ${unresolvable.join(' ')}`,
      decide:
        'Build the value instead of naming one. A step\'s string may carry `{{ … }}` holes '
        + 'over `$record.<field>`, `$now`, `$user.id`, `$user.role`, `$tenant.id` and quoted '
        + 'literals, each optionally piped through `slug`, `upper`, `lower`, `trim`, '
        + '`urlencode`, `date`, `time`, `datetime` or `dmy` (day-first `DD/MM/YYYY`, for a '
        + 'request that writes the format down) — so a link identifier is '
        + '`"{{ $record.name | slug }}"` and an image address is a real URL with a hole in '
        + 'its query string.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // A printable layout the runtime cannot read. Reported before the three below because it
  // is the only finding in this gate whose symptom is an HTTP 500 rather than a wrong page.
  if (documents.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      documentLayoutDefects: documents,
      detail: `${documents.length} printable-document defect(s): ${documents.join(' ')}`,
      decide:
        '`summary` and `fields` are each a list of `{ label, field }` rows over the record\'s '
        + 'own columns (`from: "parent"` for the parent\'s). A sentence belongs in a field\'s '
        + 'own label, not here — the renderer maps these rows and a string makes the download '
        + 'answer 500.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Blocks, like the two below it and for the same reason: no page satisfies it. The
  // surface can only offer the command or withhold it, and both readings are wrong --
  // offering it ships a button whose single outcome is a 400, withholding it ships a
  // product missing a command the request asked for. The contract is where the edge is
  // declared, so the contract is where it is fixed.
  if (commands.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      unreachableCommandTargets: commands,
      detail: `${commands.length} declared command(s) move a record to a state no `
        + `transition reaches: ${commands.join(' ')}`,
      decide:
        'Declare the missing transition on the state field with `forge extend <root> '
        + '--stdin`, or point the command at a state the machine already reaches. Check '
        + 'the request first: a command with nowhere to go usually means the lifecycle '
        + 'is missing a step the product was asked for, not that the command is spurious.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  // Blocks, and blocks before the browser. The alternative is what happened: the pass
  // reports the page for offering more than the contract grants, and the cheapest way to
  // clear that is to delete the entry — so the feature the request named is what gets
  // spent to satisfy a contract that was wrong about it.
  if (orphans.length > 0) {
    return {
      gate: 'contract-defects',
      status: 'fail',
      unreachableNavigation: orphans,
      detail: `${orphans.length} navigation entr(y/ies) are in \`app.navigation\` and in no `
        + `role's projection: ${orphans.map(entry => entry.view).join(', ')}. `
        + 'A View is projected to a role only when that role can read one of its entities, '
        + 'so these render for nobody. The page that draws them anyway is reported by the '
        + 'browser pass as `role-navigation-mismatch` — the page offering more than the '
        + 'contract grants — and the cheapest way to clear that is to delete the entry, '
        + 'which is how a product ships without the page it was asked for.',
      decide:
        'Grant read on the entity behind each one, to the role that should see it, with '
        + '`forge extend <root> --stdin`. A landing page over an entity nobody may read is '
        + 'the usual shape: decide which role the page is for and grant that role read, or '
        + 'point the View at an entity that role already reads. If the entry genuinely '
        + 'belongs to nobody, remove it from `app.navigation` — but check the request '
        + 'first, because the request is where it came from.',
      next: 'forge extend <root> --stdin, then `forge verify <root> --static`.',
    };
  }
  if (columnless.length > 0) {
    // This one blocks. The role case is a legitimate product that QA reports anyway;
    // this is a contract no product can satisfy, and letting it reach the browser
    // spends a 60-second pass to be told so once per list.
    return {
      gate: 'contract-defects',
      status: 'fail',
      columnlessListViews: columnless,
      detail: `${columnless.length} EntityList View(s) declare no columns: ${columnless.join(', ')}. `
        + 'The browser pass compares every rendered column against the declared set, so an '
        + 'empty set fails whatever the page shows — `has unexpected visible fields:<every '
        + 'column>` — and no page satisfies it.',
      decide:
        'Declare the columns in the contract with `forge extend <root> --stdin`, which '
        + 'recompiles `@/contract` and the domain signature with them. Never hand-edit '
        + '`industry/final-app-definition.json`: `domainSignature` is derived from `columns` '
        + 'at scaffold time, so editing the JSON alone leaves the compiled contract behind '
        + 'and the pass reports `domain signature does not match the contract` instead.',
      ...(groups.length > 0 ? { duplicateRoleProjections: groups } : {}),
      ...(uniform ? { uniformRoleNavigation: uniform } : {}),
    };
  }
  return {
    gate: 'contract-defects',
    // A warning, not a blocker. The product is not wrong -- an industry whose manager
    // and tenant admin really do hold the same authority is a real industry -- and
    // failing a run over the pack's own role table would be forge blaming the author
    // for something they cannot reach.
    status: 'warn',
    ...(closed.length > 0
      ? {
        navigationClosedToDefaultRole: closed,
        navigationClosedToDefaultRoleDetail:
          `${closed.length} navigation entr(y/ies) carry no entity and are scoped away `
          + `from the default role \`${app.roles?.defaultRole ?? app.defaultRole}\`: `
          + `${closed.map(entry => `${entry.view} -> ${entry.scopedToRoles.join('/')}`).join(', ')}. `
          + 'A View with no entity has nothing to protect, so the scope hides navigation and '
          + 'nothing else -- and when one of them is the View the product opens on, the whole '
          + 'default audience lands on the refusal page. Measured on a delivered consumer '
          + 'product: `/` redirected to a `PageSection` home scoped to `admin`, so every '
          + 'visitor opened 无权访问 with the navigation beside it listing pages they could read.',
        navigationClosedToDefaultRoleDecide:
          'Drop `roles` from the entry (an absent or empty list is reachable by everyone, '
          + 'which is what entity-less chrome already means everywhere else), or add the '
          + 'default role to it. If the page really is operator-only, it is not chrome: give '
          + 'it the entity it operates on, so the scope becomes a permission decision the '
          + 'rest of the pipeline can read.',
      }
      : {}),
    ...(groups.length > 0 ? { duplicateRoleProjections: groups } : {}),
    ...(uniform ? { uniformRoleNavigation: uniform } : {}),
    ...(approvals.length > 0 ? { approvalUnknownRoles: approvals } : {}),
    detail: [
      ...groups.map(group => `${group.join(', ')} hold identical navigation and grants`),
      ...approvals.map(finding => `approval \`${finding.rule}\` on ${finding.entity} names `
        + `${finding.unknown.map(role => `\`${role}\``).join(', ')} as approver(s), and this product `
        + `declares no such role${finding.stranded
          ? (finding.signers.length > 0
            ? ` — only ${finding.signers.join('/')} (access: *) can sign it`
            : ' — nobody can sign it, and a record that reaches the approval state stops there')
          : ''}`),
      ...(uniform
        ? [`all ${uniform.roles.length} roles reach the same ${uniform.views.length} `
          + `View(s), so the navigation is identical for every persona: `
          + `${uniform.roles.join(', ')}`]
        : []),
    ].join('; '),
    note: [
      ...(groups.length > 0
        ? ['The browser pass will report `role-product-projection-did-not-change` for the '
          + 'duplicate groups and no page can answer it: two identical permission maps render '
          + 'the same product by definition. `forge repair` files it as not-yours.']
        : []),
      ...(uniform
        ? ['`ViewNav` scopes navigation by the read grant and nothing else, so roles that '
          + 'differ only in what they may write share one menu — switching persona changes '
          + 'the available commands and not the destinations. That is a real product if it '
          + 'is what the industry means; it is the wrong one if a role was meant to be kept '
          + 'out of a surface, and the read grant is where that is said.']
        : []),
      'To make the personas differ, the contract has to — `forge extend` can grant a role '
      + 'something the others lack, or withhold a read the others hold.',
    ].join(' '),
  };
}

// The value vocabulary a workflow step may use, mirrored from `workflow-values.ts` in the
// generated server. One list, because a gate that permits what the runtime drops -- or
// drops what the runtime permits -- is worse than no gate: it teaches the author the wrong
// grammar.
const WORKFLOW_SOURCES = new Set(['$now', '$user.id', '$user.role', '$tenant.id', '$app.publicUrl']);
const WORKFLOW_FUNCTIONS = new Set([
  'slug', 'upper', 'lower', 'trim', 'urlencode', 'date', 'time', 'datetime', 'dmy',
]);
const WORKFLOW_HOLE = /\{\{([^}]*)\}\}/gu;
// The field types whose whole job is to be an address a browser fetches or follows.
const ADDRESS_TYPES = new Set(['image', 'url', 'file', 'video']);

// `?data=` 那一截,和「它看起来像不像一个地址」。协议、百分号编码过的协议、以及一个绝对路径
// 都算;一串词不算。宽而不是窄:这道门要抓的是「编码了一个名字」,不是替作者审 URL。
const QR_DATA = /[?&]data=([^&"']*)/u;
const ADDRESS_LIKE = /^(?:https?(?::|%3A)|\/|%2F)/iu;

function entityFieldMap(app) {
  return new Map((app.entities ?? []).map(entity => [
    entity.name ?? entity.id,
    new Map((entity.fields ?? []).map(field => [field.name, field])),
  ]));
}

// The fields a record arrives with whether or not the step names them: an autonumber, a
// column with a declared default, and anything a `record_created` workflow on the target
// stamps after the insert. `projectContract`'s `createGeneratedFields` decides the last of
// those the same way, and a check that disagreed with it would report the field the
// product actually fills.
function suppliedWithoutAsking(app, entityName) {
  const supplied = new Set();
  const entity = (app.entities ?? []).find(item => (item.name ?? item.id) === entityName);
  for (const field of entity?.fields ?? []) {
    if (field.sourceType === 'autonumber' || field.type === 'autonumber') supplied.add(field.name);
    if (field.default !== undefined) supplied.add(field.name);
  }
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    if (workflow?.trigger?.type !== 'record_created') continue;
    if (workflow.trigger.entity !== entityName) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      for (const field of Object.keys(step.values)) supplied.add(field);
    }
  }
  // An assignment rule that fills a column at create time, which is how `owner` and
  // `createdBy` arrive without a form ever showing them.
  for (const rule of declaredRules(app)) {
    if (rule.definition?.type !== 'assignment' || rule.definition.entity !== entityName) continue;
    for (const field of Object.keys(rule.definition.effect?.set ?? {})) supplied.add(field);
  }
  return supplied;
}

// `rules` in three shapes, because the corpus writes all three: a flat array, a category
// map of rule maps (`{assignment: {stamp-recorder: {...}}}` -- what every derived contract
// in the evaluation set carries), and a category map of arrays. A reader that assumed one
// of them threw on the other two, which is how this check first failed on a real contract
// rather than on a missing key.
function declaredRules(app) {
  const rules = app.rules;
  if (Array.isArray(rules)) {
    return rules.map((definition, index) => ({ id: definition?.id ?? `rule-${index}`, definition }));
  }
  if (!rules || typeof rules !== 'object') return [];
  return Object.values(rules).flatMap(group => {
    if (Array.isArray(group)) {
      return group.map((definition, index) => ({ id: definition?.id ?? `rule-${index}`, definition }));
    }
    if (!group || typeof group !== 'object') return [];
    return Object.entries(group).map(([id, definition]) => ({ id, definition }));
  });
}

// A `create_record` step whose record the server will refuse to insert.
//
// The step's `values` are the whole of what the new record gets -- `createFromWorkflow`
// prepares them the way an ordinary create prepares a form submission and inserts. A
// required column the step does not name, and nothing else fills, fails validation at the
// insert. What the operator sees is not "the command failed": earlier steps have already
// run, so the state moved and the error names a field on an entity they were not editing.
//
// Two delivered products shipped exactly this. A dealer console's 标记为已交付 answered
// 「失败：ActivityLog.actor is required」 in red on a sale that had in fact moved to
// 已交付. A laboratory console's 删除患者档案 was recorded as 「半执行」: 状态迁移生效、
// 删除记录没写成, because `DeletionLog.deletedAt` is required and the step gave it nothing.
// The transaction in `runAction` makes the two halves agree; this stops the failure.
export function unwritableWorkflowRecords(contract) {
  const app = contract?.app ?? {};
  const fields = entityFieldMap(app);
  const problems = [];
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'create_record' || typeof step.entity !== 'string') continue;
      const target = fields.get(step.entity);
      if (!target) {
        problems.push(
          `workflow \`${workflow.id}\` creates a \`${step.entity}\`, which the contract `
          + 'declares no entity for.',
        );
        continue;
      }
      const given = new Set(Object.keys(step.values ?? {}));
      const supplied = suppliedWithoutAsking(app, step.entity);
      const missing = [...target.entries()]
        .filter(([name, field]) => field.required === true
          && !given.has(name) && !supplied.has(name))
        .map(([name]) => name);
      if (missing.length > 0) {
        problems.push(
          `workflow \`${workflow.id}\` creates a \`${step.entity}\` without `
          + `${missing.map(name => `\`${name}\``).join(', ')}, which the entity requires, so `
          + 'the step fails at the insert and the command reports a field the operator was '
          + 'not editing.',
        );
      }
    }
  }
  return problems;
}

// A workflow value that cannot be what the column it writes is declared to be.
//
// Two shapes, both provable from the contract alone:
//
//   - a `{{ … }}` hole naming a source or a function the runtime does not have. The hole
//     resolves to empty rather than to its own syntax, so the symptom is a blank column
//     nobody can trace back to a typo.
//   - a stamp into an `image` / `url` / `file` / `video` column that is not an address.
//     A delivered memorial portal wrote `qrCodeUrl: "$record.id"` on every deceased record
//     it created, because the vocabulary had no way to *build* an address -- so the QR
//     code on every memorial made through the form was a broken image, while the six
//     seeded by hand rendered. Its own note: 「新建记录的二维码会是坏图」.
//
// `slug: "$record.id"` beside it is the same cause and is not reported: a UUID is a
// perfectly valid `text`, just a useless link identifier, and no rule here can tell a
// deliberate id from a disappointing one. The address types can, because a UUID is not an
// address under any reading.
/**
 * A printable layout whose rows the runtime cannot read.
 *
 * `documents[]` is the whole of this stack's answer to 「生成 PDF」, and it is authored blind:
 * no View names a layout, so nothing before the button is pressed reads it. Two shapes are
 * plausible to write and neither compiles into anything a reader sees:
 *
 * - `summary` is a **list of `{label, field}` rows**, but the word reads like a sentence —
 *   a delivered console wrote one, and `buildRecordDocument` answered the 「下载 PDF」 button
 *   with `TypeError: (spec.summary ?? []).map is not a function`, HTTP 500, on every record.
 *   Every static gate was green and `scaffold` had installed pdf-lib for it.
 * - a `field` naming a column the entity does not declare prints an empty cell, silently.
 *
 * Both are decidable from the contract alone, which is why they belong here rather than in
 * a browser pass nobody runs before handing the product over.
 */
// 一条版式路径沿声明的关系逐段解析；解析得通答 null，断在哪一段就答那一句话。
// 与运行时 `document-model.ts` 的 `valueOf` 同一套规矩：每一段都得是当前实体的列，
// 非末段必须是 `relation`（否则路径走不下去），最多四段。
function relationTargetOf(app, entityName, fieldName) {
  const entity = (app?.entities ?? []).find(candidate => candidate?.name === entityName);
  const field = (entity?.fields ?? []).find(candidate => candidate?.name === fieldName);
  return field && field.type === 'relation' && typeof field.relationEntity === 'string' ? field.relationEntity : null;
}
export function unresolvedDocumentPath(app, fields, entityName, path) {
  const parts = String(path ?? '').split('.');
  if (parts.length > 4) return `the path is ${parts.length} segments deep and the runtime reads at most 4`;
  let current = entityName;
  for (let i = 0; i < parts.length; i += 1) {
    const owner = fields.get(current);
    if (!owner) return `${current} is not a declared entity`;
    if (!owner.has(parts[i])) return `${current} declares no such field${i > 0 ? ` (\`${parts[i]}\`)` : ''}`;
    if (i === parts.length - 1) return null;
    const target = relationTargetOf(app, current, parts[i]);
    if (!target) return `\`${parts[i]}\` on ${current} is not a relation, so the path cannot continue`;
    current = target;
  }
  return null;
}

export function documentLayoutDefects(contract) {
  const app = contract?.app ?? {};
  const fields = entityFieldMap(app);
  const problems = [];
  const rowsOf = (spec, key) => {
    const value = spec?.[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      problems.push(
        `document \`${spec?.id}\` declares \`${key}\` as ${typeof value}, and the renderer reads it `
        + 'as a list of `{ label, field }` rows — the download answers 500 rather than a PDF.',
      );
      return [];
    }
    return value;
  };
  for (const spec of app.documents ?? []) {
    const target = fields.get(spec?.entity);
    // `parent` names a relation field on the document's *own* entity, and the parent record
    // is that relation's target — the same resolution `document-model.ts` does at runtime
    // (`targetOf(rootEntity, spec.parent)`). It used to be "the first entity anywhere that
    // declares a field by that name": a Budget layout whose `parent` was `customer` resolved
    // to Event (declared earlier, also carrying a `customer` column), and every parent row
    // reading a column Event lacks was reported as printing empty while the PDF printed it.
    const parentField = typeof spec?.parent === 'string' ? target?.get(spec.parent) : null;
    const parentEntity = parentField?.relationEntity
      ?? parentField?.relation?.entity
      ?? parentField?.targetEntity
      ?? null;
    for (const key of ['fields', 'summary']) {
      for (const row of rowsOf(spec, key)) {
        if (!row || typeof row !== 'object' || typeof row.label !== 'string' || typeof row.field !== 'string') {
          problems.push(
            `document \`${spec?.id}\`.${key} carries a row that is not \`{ label, field }\`, `
            + 'so that line prints nothing.',
          );
          continue;
        }
        // `from: "parent"` reads the parent record's columns; without a resolvable parent
        // there is nothing to check it against, so it is left alone rather than guessed at.
        if (row.from === 'parent' && !parentEntity) continue;
        // 点路径沿声明的关系走：运行时 `document-model.ts` 的 `valueOf` 就是这样读的
        // （`customer.fullName`、`product.template.clause1`，最多四段），而这道门此前只查
        // 第一段是不是本实体的列 —— 一份写对了的版式被判「declares no such field」硬红，
        // 运行时那一行却填得好好的。逐段解析，只在真断掉的那一段上报。
        const ownerName = row.from === 'parent' ? parentEntity : spec?.entity;
        const unresolved = fields.has(ownerName) ? unresolvedDocumentPath(app, fields, ownerName, row.field) : null;
        if (unresolved) {
          problems.push(
            `document \`${spec?.id}\`.${key} reads \`${row.field}\`, and ${unresolved}, `
            + 'so the line prints empty.',
          );
        }
      }
    }
    // `barcode` 走的是同一条路而此前没人查它。
    //
    // 它不是一列，是**一个** `{ field }`（可带 `from: "parent"`），而最顺手的写法是把字段名
    // 直接写成一个字符串 —— `"barcode": "saleNo"`。运行时于是取 `spec.barcode.field` 得到
    // `undefined`，`valueOf` 第一句 `path.split('.')` 抛 `Cannot read properties of undefined`，
    // 记录页上那个「下载 PDF」按下去是 500。
    //
    // 上面 `rowsOf` 那段注释记的是同一个坑在 `summary` 上的一次：那次修完 `summary`，
    // 紧挨着的 `barcode` 原样留着 —— 豁免只写了一端。这次两端一起。
    if (spec?.barcode !== undefined && spec?.barcode !== null) {
      const barcode = spec.barcode;
      if (typeof barcode !== 'object' || Array.isArray(barcode) || typeof barcode.field !== 'string') {
        problems.push(
          `document \`${spec?.id}\` declares \`barcode\` as `
          + `${Array.isArray(barcode) ? 'a list' : typeof barcode}, and the runtime reads it as `
          + '`{ field }` — the download answers 500 rather than a PDF. Write '
          + '`"barcode": { "field": "<column>" }`.',
        );
      } else {
        const owner = barcode.from === 'parent' ? fields.get(parentEntity) : target;
        if (barcode.from === 'parent' && !parentEntity) {
          // 与上面同一条:没有可解析的父实体时不去猜。
        } else if (owner && !owner.has(barcode.field)) {
          problems.push(
            `document \`${spec?.id}\`.barcode reads \`${barcode.field}\`, and `
            + `${barcode.from === 'parent' ? parentEntity : spec?.entity} declares no such field, `
            + 'so the code prints nothing.',
          );
        }
      }
    }
  }
  return problems;
}

// A `create_record` step whose `recipients` the server cannot resolve.
//
// `createWorkflowRecords` in the adapter's `repository.ts` resolves `recipients` on every
// press, from three declarations: the named role must carry `subject: { entity, roleField }`,
// the step's target entity must declare the named field as a relation *into* that subject
// entity, and the subject entity must declare the role column. Short of any of them it
// throws `Workflow recipients must name an account role and a matching recipient relation`
// — deliberately, because the alternative was one sample account receiving everybody's mail.
//
// The throw lands inside the transaction of the move that fired the workflow, so the symptom
// is not "no notification": the *transition itself* answers 400 with a sentence about
// workflow recipients, and the record stays where it was. Measured on a delivered laboratory
// console: a `record_transitioned` notification on the 已完成 → 已交付 edge named a text
// column as its recipient, and the delivery step — the product's golden path — was scored a
// blocker (「指定医生审批并交付结果的黄金流程无法完成」) with that console line quoted as the
// evidence. Every static gate was green; nothing before the runtime had ever read
// `recipients`. Zero of the shipped packs declare the key, so this costs the catalogue
// nothing; every contract that does is an authored one.
export function malformedWorkflowRecipients(contract) {
  const app = contract?.app ?? {};
  const fields = entityFieldMap(app);
  const source = app.roles?.roles ?? app.roles ?? {};
  const roles = Array.isArray(source)
    ? new Map(source.map(role => [role?.id ?? role?.name, role]).filter(([id]) => id))
    : new Map(Object.entries(source)
      .filter(([id]) => !['accessPolicy', 'defaultRole', 'roles'].includes(id)));
  const problems = [];
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'create_record' || step.recipients === undefined) continue;
      const where = `workflow \`${workflow.id}\` step \`${step.id ?? 'create_record'}\``;
      const recipients = step.recipients;
      if (!recipients || typeof recipients !== 'object'
        || typeof recipients.role !== 'string' || typeof recipients.field !== 'string') {
        problems.push(
          `${where} declares \`recipients\` without both \`role\` and \`field\`, so the `
          + 'server refuses the move that fires it.',
        );
        continue;
      }
      const role = roles.get(recipients.role);
      if (!role || typeof role !== 'object') {
        problems.push(
          `${where} addresses role \`${recipients.role}\`, which the contract declares no `
          + 'role for.',
        );
        continue;
      }
      const subject = role.subject;
      if (!subject || typeof subject !== 'object'
        || typeof subject.entity !== 'string' || typeof subject.roleField !== 'string') {
        problems.push(
          `${where} addresses role \`${recipients.role}\`, which declares no `
          + '`subject: { entity, roleField }`, so there is no account table to find its '
          + 'holders in.',
        );
        continue;
      }
      const target = typeof step.entity === 'string' ? fields.get(step.entity) : undefined;
      if (!target) {
        problems.push(
          `${where} creates a \`${step.entity}\`, which the contract declares no entity for.`,
        );
        continue;
      }
      const field = target.get(recipients.field);
      if (!field) {
        problems.push(
          `${where} names recipient field \`${recipients.field}\`, which `
          + `\`${step.entity}\` does not declare.`,
        );
        continue;
      }
      const relationEntity = field.type === 'relation'
        ? (field.relationEntity ?? field.relation?.entity ?? field.entity)
        : undefined;
      if (relationEntity !== subject.entity) {
        const shape = field.type === 'relation'
          ? `a relation to \`${relationEntity}\``
          : `a \`${field.type}\` column`;
        problems.push(
          `${where} names recipient field \`${step.entity}.${recipients.field}\`, which is `
          + `${shape} and not a relation to \`${subject.entity}\`, the account entity of `
          + `role \`${recipients.role}\`.`,
        );
        continue;
      }
      const account = fields.get(subject.entity);
      if (!account?.has(subject.roleField)) {
        problems.push(
          `${where} addresses role \`${recipients.role}\`, whose subject entity `
          + `\`${subject.entity}\` declares no \`${subject.roleField}\` column to hold the role.`,
        );
      }
    }
  }
  return problems;
}

export function unresolvableWorkflowValues(contract) {
  const app = contract?.app ?? {};
  const fields = entityFieldMap(app);
  const problems = [];
  // 两个实体,不是一个。写进去的列名归**目标**实体(`create_record` 的 `step.entity`),
  // 而 `$record.<字段>` 读的是**命令按在哪条记录上**的那个实体 —— `repository.ts` 的
  // `createFromWorkflow` 自己写着「`$record.<field>` 和 `$user.id` resolve against the
  // record the action is running on」,那正是这一族步骤存在的理由:在 A 上按一下,建一条
  // 带着 A 自己字段的 B。从前这里只传一个实体,于是最常见的那一种跨实体工作流被判成
  // 「ReportGeneration declares no such field」,`verify` 硬红,而运行时那一列填得好好的。
  // 同一份文件里 `unwritable` 的提示语写的就是「`$record.<field>` to carry one over from
  // the record the command was pressed on」—— 一道门印出来的话会被照做,照做完另一道门拒绝。
  const check = (label, entityName, values, sourceEntityName = entityName) => {
    const target = fields.get(entityName);
    const sourceFields = fields.get(sourceEntityName);
    for (const [name, value] of Object.entries(values ?? {})) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(WORKFLOW_HOLE)) {
        const [source, ...pipes] = match[1].trim().split('|').map(part => part.trim());
        const quoted = /^'[^']*'$/u.test(source) || /^"[^"]*"$/u.test(source);
        if (!WORKFLOW_SOURCES.has(source) && !quoted && !source.startsWith('$record.')) {
          problems.push(
            `${label} writes \`${name}\` from \`${source}\`, which is not a value the server `
            + 'can resolve, so the column is written empty.',
          );
        } else if (source.startsWith('$record.') && sourceFields
          && !sourceFields.has(source.slice('$record.'.length))) {
          problems.push(
            `${label} writes \`${name}\` from \`${source}\`, and ${sourceEntityName} declares no `
            + 'such field, so the column is written empty.',
          );
        }
        for (const pipe of pipes.filter(item => item && !WORKFLOW_FUNCTIONS.has(item))) {
          problems.push(
            `${label} writes \`${name}\` through \`${pipe}\`, which is not one of the `
            + `functions a step may use (${[...WORKFLOW_FUNCTIONS].join(', ')}).`,
          );
        }
      }
      // 二维码扫出来的,得是一个能打开的地址。
      //
      // 上面那条判的是「这个值是不是地址」,而一个二维码服务的 URL **本身**永远是地址 ——
      // 它是 `https://api.qrserver.com/...` 开头的。被编码进去的东西藏在 `?data=` 后面,那
      // 一层从来没人看,于是一份交付的纪念门户两张二维码扫出来都是 `r1-同名纪念`:一个人名的
      // slug。验收把它记成 D0:「两张 QR 图片 URL 的 data 参数均为 r1-同名纪念,未包含公开
      // 页面 URL」。
      //
      // 这道门当时是绿的,而且比绿更糟 —— 上面那句提示给的配方就是
      // `?data={{ $record.<field> | slug | urlencode }}`,照着写出来的就是这个缺陷。一道门
      // 印出来的话是会被照做的,所以那句也一起改了。
      //
      // 静态判得出来的部分:`data=` 后面那一截,要么以协议开头(百分号编码过的也算),要么
      // 就只是一串从字段拼出来的文本。后者扫出来不是页面。
      const qr = QR_DATA.exec(value);
      const configuredPublicUrl = /^\{\{\s*\$app\.publicUrl\s*(?:\|\s*urlencode\s*)?\}\}/u;
      if (qr && !ADDRESS_LIKE.test(qr[1]) && !configuredPublicUrl.test(qr[1])) {
        problems.push(
          `${label} writes a code whose \`data=\` is \`${qr[1]}\`, which is not an address — `
          + 'scanning it yields that text instead of opening this record. Encode the record\'s '
          + 'own page: use `{{ $app.publicUrl | urlencode }}` plus the encoded route and identity. '
          + 'Declare a read-time `valueTemplate` when this link must follow deployment URL changes; '
          + 'configure APP_PUBLIC_URL for production and for split public/admin servers.',
        );
      }
      const declared = target?.get(name);
      if (!declared || !ADDRESS_TYPES.has(declared.type)) continue;
      if (value.includes('{{') || /^(https?:|data:|\/)/u.test(value)) continue;
      // A bare reference is only an address when it points at one.
      const referenced = value.startsWith('$record.')
        ? target.get(value.slice('$record.'.length))
        : null;
      if (referenced && ADDRESS_TYPES.has(referenced.type)) continue;
      problems.push(
        `${label} writes \`${value}\` into ${entityName}.${name}, a \`${declared.type}\` `
        + 'column, and that is not an address — the page renders a broken image or a dead '
        + 'link on every record the step touches. Build one with a template, and put a whole '
        + 'address in it: '
        + '`"https://…/?data=https%3A%2F%2F<this product\'s host>%2F<path>%2F{{ $record.<field> '
        + '| slug | urlencode }}"`.',
      );
    }
  };
  for (const entity of app.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (typeof field.valueTemplate === 'string') {
        const value = /^\$[\w.]+$/u.test(field.valueTemplate) ? `{{ ${field.valueTemplate} }}` : field.valueTemplate;
        check(`field template \`${entity.name}.${field.name}\``, entity.name, { [field.name]: value });
      }
    }
  }
  for (const workflow of app.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    for (const step of workflow.steps ?? []) {
      if (step?.type === 'update_record') {
        check(`workflow \`${workflow.id}\``, workflow.trigger?.entity, step.values);
      }
      if (step?.type === 'create_record' && typeof step.entity === 'string') {
        check(`workflow \`${workflow.id}\``, step.entity, step.values, workflow.trigger?.entity ?? step.entity);
      }
    }
  }
  // An assignment rule writes through the same vocabulary, in the same file
  // (`applyCreatePolicyValues` calls the same resolver), and a delivered memorial portal
  // declared its broken `qrCodeUrl` in *both* places. Checking only the workflow half
  // would have passed that contract.
  for (const rule of declaredRules(app)) {
    if (rule.definition?.type !== 'assignment') continue;
    check(`rule \`${rule.id}\``, rule.definition.entity, rule.definition.effect?.set);
  }
  return problems;
}
