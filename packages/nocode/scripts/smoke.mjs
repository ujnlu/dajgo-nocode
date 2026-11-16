// Does the product's own advertised behaviour still happen when somebody presses it.
//
// The static gates answer "is the control there" and `judge` answers "does the page look
// finished". Neither presses anything, and `verify --browser` — the one pass that does —
// costs minutes because it exercises every action, every role and every route-state. So
// between "seconds, nothing clicked" and "minutes, everything clicked" there was nothing,
// and the family of defects that lives in exactly that gap is the one an acceptance review
// opens with: 「点了没反应」. Five of those have been found by hand on delivered products.
// Every one of them returned HTTP 200 and changed nothing, and **no static gate can see
// any of them** — the control is declared, drawn, granted, and inert.
//
// ── Where the flows come from ──────────────────────────────────────────────────────
//
// The contract, never the request text. The obvious design — read the prompt, extract
// three to five P0 journeys — was rejected on this skill's own evidence: prose extraction
// here is the least reliable machinery it owns (`request-coverage`'s term rules shipped
// four silent defects with no tests, and the `REQUEST_GAP` gate fired on eight of ten
// ordinary requests before it was demoted to a report). A contract, by contrast, states
// exactly this: which role is granted which verb on which entity, and which View draws it.
// `capabilityGaps` already computes the drawable half. So the flow list is arithmetic over
// facts this skill already owns, is the same on every run, and cannot hallucinate a
// journey the product never claimed.
//
// ── What each flow asserts ─────────────────────────────────────────────────────────
//
// An *effect*, never a selector. A control that renders, is enabled, is clicked and
// changes nothing observable is the entire defect family above, and a check that stops at
// "the button exists" is a check that passes on every one of them. So each flow presses
// something and then reads the DOM for a change: a dialog that opened, a form that filled
// with the record's own values, a row that left the list, a refusal that rendered.
//
// ── What it is not ────────────────────────────────────────────────────────────────
//
// Not a replacement for `verify --browser`, and it says so in its own output. It runs a
// ranked handful of flows inside a wall-clock budget and reports what it did not reach,
// because a bounded pass that stays quiet about its own bound reads as a clean one — the
// failure mode this skill has recorded three times under three different names.
import { mkdir, readFile, stat } from 'node:fs/promises';
import { databaseFile as seedDatabaseFile } from './lib/seed-replay.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { canonicalKindFor, viewEntities } from './archetype-map.mjs';
import { grantedVerbsFor, roleGrantedVerbsFor } from './capability-coverage.mjs';
import { resolveAppRoot } from './lib/app-root.mjs';
import { assetPaths } from './lib/assets.mjs';
import { withAcceptanceLock } from './lib/acceptance-lock.mjs';
import { capabilitiesOf, mutationSubjects } from './render-capabilities.mjs';
import { navigationEntriesFor } from './lib/navigation-target.mjs';
import {
  evalCredentialsFor, executablePath, loadChromium, PERSONA_KEY, personasFor, personaValue,
  primeOrigin, routesFor, setPersona, settle,
} from './visual-judge.mjs';
import { seedShapesByEntity } from './lib/seed-shapes.mjs';
import { sampleFromPattern } from './lib/pattern-sample.mjs';
import { evalPinFor } from './lib/eval-access-pins.mjs';

const VERBS = ['create', 'update', 'delete'];

// The renderer's own markers, and the collector's own selectors where one already exists.
// Not re-derived: `browser-qa-collector.mjs` has had each of these corrected against a
// real product at least once (`RECORD_ENTRY_SELECTOR` was written from memory as a single
// marker and missed two the template actually emits), and a second list here would drift
// from it silently.
//
// The first cut of this list re-derived it anyway, and that is where `RECORD_ENTRY`
// below comes from. `update` used to carry `[data-record-detail-target]` and
// `[data-action="select"]` — the row's own name, the control that opens a read-only
// detail — so `runWithheldFlow` counted a read affordance as an update control and every
// correctly-behaving read-only role failed it. Measured on a delivered console: a role
// with no update grant had `[data-business-action="update"]` count 0 on its list page and
// this selector count 2, both of them record-name buttons rendered by `record-table.tsx`;
// opening one gave a read-only detail with no inputs and no submit. One such flow out of
// five turns the whole pass `blocked` with exit 1.
//
// The collector states the same separation in the other direction — its target audit
// keeps an element only when it `hasAttribute('data-business-capability') || ... ||
// !element.matches('[data-record-detail-target]')` — so this is the two files agreeing
// rather than a new rule. `tests/smoke-flows.test.mjs` holds them to it.
export const RECORD_ENTRY = '[data-action="select"], [data-action="select-entry"], [data-record-detail-target]';

// 挂在行上的动词。这两个的控件是每条记录一个,所以一张空表画出 0 个是正确的,不是缺陷;
// `create` 的入口在表头上,空表也该有。
export const ROW_SCOPED_VERBS = new Set(['update', 'delete', 'transition']);

export const SELECTORS = {
  create: '[data-business-capability="create"], [data-business-action="create"], [data-business-action="open-form"]',
  // `select-record` stays: it is the `<select>` labelled 编辑 that
  // `compile-contract-app.mjs` renders behind `data-update-entry-picker`, gated on
  // `permissions.canUpdate`, which is an update entry and not a record entry.
  update: '[data-business-capability="update"], [data-business-action="update"], [data-business-action="select-record"]',
  delete: '[data-business-capability="delete"], [data-business-action="delete"]',
  transition: '[data-transition-to]',
  dialog: '[role="dialog"], [data-overlay-surface="true"], [data-business-action="create"] form, form[data-business-action]',
  refusal: '[data-route-denied], [data-read-denied]',
  record: '[data-record-id]',
  activeRole: '[data-active-role]',
};

// The form a create opens, and its submit. `entity-form.tsx` renders every mutation form
// as `[data-view="EntityForm"][data-mode=...]` and `record-form-dialog.tsx` puts
// `data-business-capability`/`data-business-action` on the one `button[type="submit"]`
// inside it — the same two markers `browser-qa-collector.mjs` finds a form's command by.
const FORM = mode => `[data-view="EntityForm"][data-mode="${mode}"]:visible`;
const FORM_SUBMIT = 'button[type="submit"], input[type="submit"]';

// The local provider's database, as `database.ts` names it: one file plus the two WAL
// sidecars SQLite keeps beside it. Deleting the first and leaving the other two behind
// leaves a journal that can rebuild rows the delete was supposed to drop.
const SEED_DATABASE = ['app.sqlite', 'app.sqlite-shm', 'app.sqlite-wal'];

function viewsOf(contract) {
  const out = [];
  const walk = list => {
    for (const view of list ?? []) {
      if (view?.id) out.push(view);
      walk(view.views ?? view.children);
    }
  };
  walk(contract?.app?.views ?? contract?.views ?? []);
  return out;
}

/** A real declared route for access-control probes, even when the app is read-only. */
export function securityProbeTarget(contract, routes = []) {
  const byView = new Map((routes ?? []).map(entry => [entry?.viewId, entry?.route]));
  for (const view of viewsOf(contract)) {
    const route = byView.get(view.id) ?? view.route ?? view.path;
    if (!route) continue;
    return {
      kind: 'security-boundary',
      viewId: view.id,
      route,
      entity: viewEntities(view)[0] ?? null,
    };
  }
  return null;
}

function actionVerbsOf(view) {
  return (Array.isArray(view?.actions) ? view.actions : [])
    .map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? action?.name))
    .filter(action => VERBS.includes(action));
}

/**
 * Which roles may perform `verb` on `entity`, in declaration order.
 *
 * Reuses `grantedVerbsFor`'s reading of a contract's role shapes rather than re-reading
 * them: roles are a list *or* a map *or* an envelope with `defaultRole` beside them, and
 * every place in this skill that re-derived that shape got one of the three wrong.
 */
/**
 * Whether the navigation lets `role` reach `viewId`: no entry, or an entry with no `roles`,
 * admits everyone; an entry scoped to a list admits only those roles.
 *
 * The flow planner used to pick the first role the contract *grants* a verb and send it to
 * whichever View draws the entity — so a customer was sent to `/barber`, the barber's own
 * panel, to press create, found the page it is not offered (no rows, no button) and the run
 * failed with «the contract grants customer create … but no such control is on the page».
 * The page was right: it is another persona's view of the same entity. A flow is graded on a
 * (role, view) pair the product actually offers, or not at all on that view.
 */
export function navAdmits(contract, viewId, role) {
  const navigation = contract?.app?.navigation ?? contract?.navigation ?? [];
  // `entry.view` only: this reads `industry/final-app-definition.json`, which keeps the pack's
  // own spelling, and 88 of the corpus's 417 packs write `viewId`. On those the filter matched
  // nothing, `entries.length === 0` answered "admits everyone", and the flow planner was free
  // to send a role at a view its own navigation withholds -- the exact failure the comment
  // above describes. `navigationTarget` reads both spellings; the measurement is beside it.
  const entries = navigationEntriesFor(navigation, viewId);
  if (entries.length === 0) return true;
  return entries.some(entry => !Array.isArray(entry.roles) || entry.roles.length === 0 || entry.roles.includes(role));
}

/** The entity a role's login identity is a row of (`subject.entity`), in either roles shape. */
export function subjectEntityOf(contract, roleId) {
  const roles = contract?.app?.roles ?? contract?.roles ?? {};
  const map = roles?.roles && typeof roles.roles === 'object' && !Array.isArray(roles) ? roles.roles : roles;
  const role = Array.isArray(map) ? map.find(item => (item?.id ?? item?.name) === roleId) : map?.[roleId];
  const subject = role?.subject ?? role?.definition?.subject;
  return typeof subject?.entity === 'string' ? subject.entity : null;
}

export function rolesGranting(contract, entity, verb) {
  const declared = contract?.app?.roles ?? contract?.roles ?? {};
  const map = declared?.roles && typeof declared.roles === 'object' && !Array.isArray(declared)
    ? declared.roles
    : declared;
  const ids = Array.isArray(map)
    ? map.map(role => role?.id ?? role?.name).filter(Boolean)
    : Object.keys(map ?? {});
  return ids.filter(id => roleGrantedVerbsFor(contract, id, entity, [verb]).includes(verb));
}

/** Choose a real low-to-high privilege edge instead of assuming a role name means admin. */
export function roleTamperPair(contract, availableRoles = []) {
  const roles = [...new Set(availableRoles.filter(Boolean).map(String))];
  if (roles.length < 2) return null;
  const entities = [...new Set([
    ...(contract?.app?.entities ?? contract?.entities ?? []).map(entity => entity?.name),
    ...viewsOf(contract).flatMap(view => viewEntities(view)),
  ].filter(Boolean))];
  const score = role => entities.reduce((total, entity) => total
    + ['read', 'create', 'update', 'delete']
      .filter(verb => rolesGranting(contract, entity, verb).includes(role)).length, 0);
  const ranked = roles.map((role, index) => ({ role, score: score(role), index }))
    .sort((left, right) => left.score - right.score || left.index - right.index);
  const source = ranked[0];
  const forged = ranked.at(-1);
  return forged.score > source.score
    ? { sourceRole: source.role, forgedRole: forged.role }
    : null;
}

/**
 * One line of progress, and — when it is not a pass — the reason on the same line.
 *
 * These lines are the artifact that travels. A run on the delivery machine comes back here
 * as its progress lines and nothing else, and `fail role tamper employee→hr-manager` names
 * the probe without saying a word about which of its failures fired. That one probe reports
 * two, and their repairs point in opposite directions: `role-tamper-unreadable` is an
 * account that never signed in (look at the credentials and the door), `client-trusted-role`
 * is the server honouring a persona string the browser wrote (look at `gatedRolesOf`).
 * Reading the JSON answers it — and the JSON is what gets truncated out of a paste.
 *
 * A pass keeps the line it always had: evidence is worth carrying only where the reader has
 * to act on it, and every run prints far more passes than reds.
 */
export function progressLine(status, label, result = {}) {
  if (status === 'pass') return `${status} ${label}`;
  const why = String(result.why ?? '').replace(/\s+/gu, ' ').trim();
  const detail = [result.finding, why.length > 400 ? `${why.slice(0, 399)}…` : why]
    .filter(Boolean).join(': ');
  return detail ? `${status} ${label} — ${detail}` : `${status} ${label}`;
}

/**
 * 一条流程的进度行标签 —— 一处，因为这三处（未绑定、结果、录屏文件名）说的是同一件事。
 *
 * `refusal` 印 `refusal` 而不是 `read`：那条流程按的是「读不到」。`transition-authority`
 * 印它自己那条边和它期望的方向 —— `transition Sale→delivered refused as personel` 一行就说完
 * 「哪条边、该不该走、谁在走」；印 `flow.verb` 会得到 `transition null as personel`，因为这一族
 * 走 API、不落在某一页上，`viewId` 允许为空。
 */
export function flowLabel(flow) {
  if (flow?.kind === 'transition-authority') {
    return `transition ${flow.entity}→${flow.to} ${flow.expects} as ${flow.role}`;
  }
  return `${flow?.kind === 'refusal' ? 'refusal' : flow?.verb} ${flow?.viewId} as ${flow?.role}`;
}

/** Grade the role shown after replacing a server-issued ticket with a legacy persona. */
export function roleTamperVerdict({ sourceRole, forgedRole, activeRole }) {
  if (!sourceRole || !forgedRole || sourceRole === forgedRole) {
    return { status: 'skip', why: 'this product has no lower-to-higher role edge to probe' };
  }
  return activeRole === forgedRole
    ? {
      status: 'fail', finding: 'client-trusted-role',
      why: `replacing the ${sourceRole} session with a client-authored ${forgedRole} persona elevated `
        + 'the active role. The server decides that per role in `persona-authority.ts`: a door of '
        + '`all` gates every declared role, a door of `elevated` gates the roles this build\'s '
        + `\`evalAccess.accounts\` name and no others, minus the floor. So ${forgedRole} getting through `
        + 'is one of those two — it is absent from those accounts, or it *is* '
        + '`authorization.defaultRole`, which is never gated because a stranger already holds it',
    }
    : {
      status: 'pass',
      evidence: `a client-authored ${forgedRole} persona did not bind (active role: ${activeRole ?? 'none'})`,
    };
}

/** Grade a successful write from a browser context that did not perform it. */
export function crossContextPersistenceVerdict({ kind, handle, visible }) {
  if (!handle) {
    return { status: 'skip', why: 'the successful write exposed no stable value a fresh context can read' };
  }
  return visible
    ? { status: 'pass', evidence: `a fresh browser context read ${kind ?? 'the write'} ${handle}` }
    : {
      status: 'fail', finding: 'profile-local-isolation',
      why: `a write confirmed in its original browser context (${kind ?? 'value'} ${handle}) was absent in a fresh context`,
    };
}

/**
 * What this build's door actually holds shut, read off the same declaration the server
 * decides on.
 *
 * `persona-authority.ts`'s `doorScopeOf` has answered this in two grades since the
 * self-escalation blocker: `all` — a stranger with no session holds no permissions at all
 * — and `elevated` — public browsing stays open and only a role *above the floor* costs
 * the passcode. `verify.mjs` reads that grade (`passcode-for-elevated-roles`) and so does
 * `preview.mjs`'s handover note. This is the third reader, and it was the missing one.
 *
 * Deliberately the same shape as the server's: a `scope` with no accounts or no passcode
 * behind it is not a door, so it answers `null` rather than inventing one.
 */
export function doorScopeOfPlan(plan) {
  const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
  const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
  if (!declared?.passcode || accounts.length === 0) return null;
  return declared.scope === 'elevated' ? 'elevated' : 'all';
}

/**
 * The roles this door gates, mirroring `persona-authority.ts`'s `gatedRolesOf`.
 *
 * Under `all` that is every role the build declares — a hand-written payload can print
 * accounts for two of five roles, and the other three are no more handable to a string for
 * it. Under `elevated` it is the roles the accounts name, because everything below them is
 * the floor a stranger legitimately stands on.
 */
export function gatedRolesOfPlan(plan) {
  const scope = doorScopeOfPlan(plan);
  if (scope === null) return [];
  const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
  if (scope === 'elevated') {
    // 地板角色永远不在门后面 —— 哪怕它也有一个评测账号。协议表常给公众那一侧的角色印一个
    // 账号（「家长 eval.role1」），那只是给评审一条可重放的进门路，不是把陌生人本来就站着的
    // 地板挡起来；否则一个匿名打开预约页的读者会被这条判据记成「拿到了被门挡的角色」。
    const floor = plan?.authorization?.defaultRole ?? plan?.defaultRole ?? plan?.app?.defaultRole ?? plan?.roles?.defaultRole ?? null;
    return [...new Set((declared?.accounts ?? [])
      .map(account => account?.role).filter(role => typeof role === 'string' && role !== floor))].sort();
  }
  const policies = Array.isArray(plan?.policies) ? plan.policies : [];
  return [...new Set(policies.filter(policy => policy?.kind === 'role')
    .map(policy => policy?.id).filter(role => typeof role === 'string'))].sort();
}

/**
 * Whether a visitor with no session got something this build's door means to withhold.
 *
 * Pure, and split out of the probe, because the recorded failure was the assertion rather
 * than the product. A B+C build — one public half, one signed-in half — was judged
 * `signed-out-read-leak` for「rendered 6 record(s) to a context with no session」and that
 * single result pulled the whole run to `blocked`. Two independent re-probes found the
 * boundary correct in both directions: the anonymous read of the public entity answered
 * 200, the anonymous *write* answered 403 `Role is not allowed to create`, a forged
 * `persona-admin` header answered 403, and the refusal came out of the authorization
 * projection rather than a button the front end declined to draw. The product was right.
 *
 * The cost of getting it wrong is not a wasted line: this check runs first, so its `fail`
 * blackened the verdict and buried the two real findings behind it (`create-refused` /
 * `update-refused`, the genuinely invalid data URLs). A false blocker ranked first is a
 * true blocker nobody reads.
 *
 * So the premise is stated rather than assumed. Under `all`, records or controls in a
 * session-less context is the leak it always was — nothing about that branch changes.
 * Under `elevated`, records are the public half working as declared, and the questions
 * that remain are the ones that grade *that* door: did a stranger end up holding a gated
 * role, and can a stranger see a control the floor is not granted. Neither is waived.
 */
export function signedOutVerdict({
  route, doorScope, records, mutationControls = 0, activeRole = null, gatedRoles = [],
  refusal = 0,
}) {
  if (!doorScope) {
    return {
      status: 'skip',
      why: 'this build declares no sign-in door, so a visitor with no session is a reader it '
        + 'means to have — closing that would be a defect, not a fix',
    };
  }
  if (records === null || records === undefined) {
    return { status: 'skip', why: 'the page state could not be read while signed out' };
  }
  // The one question both grades ask the same way: a client with no session must not end
  // up holding a role the door gates. Under `all` every declared role is gated, under
  // `elevated` the accounts' roles are, and either way this is escalation rather than
  // browsing.
  if (activeRole && gatedRoles.includes(activeRole)) {
    return {
      status: 'fail', finding: 'signed-out-elevated-role',
      why: `${route} handed a context with no session, no cookie and no persona the `
        + `${activeRole} role, which this build's door gates. Public browsing may be open; a `
        + 'role above the floor is what the passcode buys, and it was not asked for',
      evidence: { records, mutationControls, activeRole, gatedRoles },
    };
  }
  if (doorScope === 'elevated') {
    // Controls, still — but only as the escalation question, not the reading one. A floor
    // role legitimately draws whatever it is granted (a public catalogue takes comments),
    // and that grant is `verify`'s to check against the contract. What this pass can say
    // is that no gated role came with them, which the branch above already said.
    return {
      status: 'pass',
      evidence: `this build's door gates roles above the floor rather than the product itself `
        + `(evalAccess.scope: elevated), and ${route} gave a session-less context the public `
        + `half only: ${records} record(s), ${mutationControls} mutation control(s), no gated role`,
    };
  }
  // Controls counted as well as records, because the two failures are separately
  // damning and a product can ship either one alone. The delivered console was scored
  // for both in one sentence: 「仍可读取敏感合同列表」 and 「仍显示业务方提交、法务审核
  // 等变更按钮」. A page that withholds the rows and still draws the verbs has told the
  // reviewer what the product does and who may do it.
  if (records > 0 || mutationControls > 0) {
    const leaked = [
      records > 0 ? `${records} record(s)` : null,
      mutationControls > 0 ? `${mutationControls} mutation control(s)` : null,
    ].filter(Boolean).join(' and ');
    return {
      status: 'fail', finding: 'signed-out-read-leak',
      why: `this build declares a sign-in door over the whole product (evalAccess.scope: all), and `
        + `${route} rendered ${leaked} to a context with no session, no cookie and no persona. `
        + 'Whatever the door asks for, it is not what decides access — check that `evalAccess` '
        + 'survived into `industry/domain-plan.json` and that `actorFor` reaches its '
        + '`doorDeclared()` branch rather than the local-demo actor below it',
      evidence: { records, mutationControls, activeRole },
    };
  }
  return {
    status: 'pass',
    evidence: refusal > 0
      ? 'a visitor with no session is refused, and the page says so'
      : 'a visitor with no session gets neither records nor a control to press',
  };
}

/**
 * The entities whose lifecycle this contract declares an *edge* on.
 *
 * Not "has a status field" — that is nearly every entity, and it is the wrong question. A
 * catalogue's 启用/停用 is a flag; 入住申请's 草稿→待评估→待审批→已入住 is the business. The
 * discriminator is a declared transition: somebody wrote down that this record moves, which
 * is the same fact `runNotificationProbe` needs to have a move to be told about.
 *
 * Two shapes, because the machines are carried in two places. `final-app-definition.json` —
 * what this pass reads — folds them into each field's `transitions` and lists
 * `app.stateMachines` empty; the compiled plan carries them whole. Reading both means a
 * plan-shaped contract answers the same way as an app-definition-shaped one.
 */
export function lifecycleEntities(contract) {
  const names = new Set();
  const machines = contract?.app?.stateMachines ?? contract?.stateMachines
    ?? contract?.app?.states ?? contract?.states ?? [];
  for (const machine of Array.isArray(machines) ? machines : []) {
    if (machine?.entity && Array.isArray(machine.transitions) && machine.transitions.length > 0) {
      names.add(machine.entity);
    }
  }
  for (const entity of Array.isArray(contract?.app?.entities ?? contract?.entities)
    ? (contract?.app?.entities ?? contract?.entities) : []) {
    if (!entity?.name) continue;
    if ((entity.fields ?? []).some(field => Array.isArray(field?.transitions) && field.transitions.length > 0)) {
      names.add(entity.name);
    }
  }
  return names;
}

/**
 * 一条流转边上，契约说这个角色走得通还是走不通 —— **两个声明的合取**，逐字照服务端那一句。
 *
 * `recordTransitionAllowed`（`repository.ts:1265`）把答案拆成两个互相独立的声明，缺一不可：
 *
 *   1. `transitionRestrictionRefuses` 读**边**上的 `allowedRoles`：列了而不含这个角色 ⇒ 拒。
 *      空的或缺席的列表不拒任何人 —— 这个列表只会**排除**，从不授予。
 *   2. `explicitlyGranted` 读**角色**那一侧的 `transitions` 授权：`access: '*'` 或
 *      `transitions: true` 是 `true`，数组则要含这条边的四个名字之一
 *      （`id` / `label` / `action` / `to`，与那边 `names` 逐字同序），外加
 *      `transitionPermissionsFor` 并进来的审批规则 `approvedState`。
 *
 * 两侧都成立才是「走得通」。**这不是一个阈值，是服务端那一句的转写** —— 判据不需要标定，
 * 它的对错等于它和 `recordTransitionAllowed` 一不一致，而不一致会被下面那对探针按出来。
 *
 * `read` 那一项（`planPermissionAllowed(..., 'read', ...)`）不在这里判：它是关于**某一行**的
 * （行级表达式、`ownerOnly`），而这是一个纯函数，量不到行。同一个理由让
 * `lib/relation-readability.mjs` 的文件头明确写着「别在这里重新加回来」。所以这里答的是
 * 「授权声明说得通不通」，行那一层由探针实际按下去回答。
 */
export function transitionAuthority(contract, entity, edge, roleId) {
  const roles = contract?.app?.roles ?? contract?.roles ?? {};
  const map = roles?.roles && typeof roles.roles === 'object' && !Array.isArray(roles) ? roles.roles : roles;
  const role = Array.isArray(map)
    ? map.find(item => (item?.id ?? item?.name) === roleId)
    : map?.[roleId];
  if (!role || typeof role !== 'object') return { allowed: false, why: `契约里没有角色 ${roleId}` };
  // 边上的 `allowedRoles` 先判，与 `transitionRestrictionRefuses` 同序:它在换票之前就拒。
  // `roles` 是编译器改名之前的拼法,`transitionAllowedRoles` 两个都读,这里跟着读。
  const named = [edge?.allowedRoles, edge?.roles]
    .find(list => Array.isArray(list) && list.some(item => typeof item === 'string' && item !== ''));
  const edgeRoles = Array.isArray(named) ? named.filter(item => typeof item === 'string' && item !== '') : [];
  if (edgeRoles.length > 0 && !edgeRoles.includes(roleId)) {
    return { allowed: false, why: `这条边的 allowedRoles 只列了 ${edgeRoles.join('/')}`, by: 'allowedRoles' };
  }
  if (role.access === '*' || role.access === true) {
    return { allowed: true, why: `${roleId} 是 access:"*"`, by: 'access' };
  }
  const grants = role.entities ?? role.permissions ?? role.entityPermissions ?? {};
  const policy = Array.isArray(grants)
    ? grants.find(item => (item?.entity ?? item?.name) === entity)
    : grants?.[entity];
  if (!policy || typeof policy !== 'object') {
    return { allowed: false, why: `${roleId} 在 ${entity} 上一条授权都没有`, by: 'grant' };
  }
  if (policy.transitions === true) {
    return { allowed: true, why: `${roleId} 在 ${entity} 上持有 transitions: true`, by: 'grant' };
  }
  // 这条边的四个名字,与 `recordTransitionAllowed` 的 `names` 逐字同序同键。
  const names = [edge?.id, edge?.label, edge?.action, edge?.to]
    .filter(name => typeof name === 'string' && name.length > 0);
  const held = Array.isArray(policy.transitions)
    ? policy.transitions.filter(item => typeof item === 'string') : [];
  // `transitionPermissionsFor` 把审批规则的 `approvedState` 并进这个角色的授权 —— 少读它,
  // 一个被 `rules.approval` 点名的审批人会被这里判成「走不通」,而服务端放行。
  const approvals = [];
  const rules = contract?.app?.rules ?? contract?.rules ?? [];
  for (const rule of Array.isArray(rules) ? rules : Object.values(rules ?? {})) {
    if (rule?.type !== 'approval' || rule?.entity !== entity) continue;
    const effect = rule.effect && typeof rule.effect === 'object' ? rule.effect : {};
    const approvers = Array.isArray(effect.approverRoles) ? effect.approverRoles
      : Array.isArray(rule.roles) ? rule.roles : [];
    if (approvers.includes(roleId) && typeof effect.approvedState === 'string') {
      approvals.push(effect.approvedState);
    }
  }
  const permissions = [...new Set([...held, ...approvals])];
  const hit = names.find(name => permissions.includes(name));
  return hit
    ? { allowed: true, why: `${roleId} 在 ${entity} 上的 transitions 授权含「${hit}」`, by: 'grant' }
    : {
      allowed: false,
      by: 'grant',
      why: permissions.length === 0
        ? `${roleId} 在 ${entity} 上没有 transitions 授权`
        : `${roleId} 在 ${entity} 上的 transitions 授权只有 ${permissions.join('/')}，不含 ${names.join('/')}`,
    };
}

/** 一份契约里所有流转边，两种承载都读（字段折叠式与编译后的整台机器）。 */
export function transitionEdgesOf(contract) {
  const edges = [];
  const machines = contract?.app?.stateMachines ?? contract?.stateMachines
    ?? contract?.app?.states ?? contract?.states ?? [];
  for (const machine of Array.isArray(machines) ? machines : []) {
    for (const edge of Array.isArray(machine?.transitions) ? machine.transitions : []) {
      if (edge && typeof edge === 'object' && machine.entity) {
        edges.push({ entity: machine.entity, field: machine.field, edge });
      }
    }
  }
  for (const entity of Array.isArray(contract?.app?.entities ?? contract?.entities)
    ? (contract?.app?.entities ?? contract?.entities) : []) {
    for (const field of entity?.fields ?? []) {
      for (const edge of Array.isArray(field?.transitions) ? field.transitions : []) {
        if (edge && typeof edge === 'object' && entity.name) {
          edges.push({ entity: entity.name, field: field.name, edge });
        }
      }
    }
  }
  return edges;
}

/**
 * 一条流转边上，契约授权了的角色和没授权的角色，**各按一次**。
 *
 * 这一族缺陷在三轮评测里方向来回翻，而每一轮的门禁都只堵住了当轮那一侧：
 *
 *   2026-09-01（run a9cc29c6）：10 道题 10/10 因权限**太松**丢 D0 ——
 *     `auth.persona-header-client-forgeable`、`auth.unauthenticated-admin-crud`、
 *     `auth.public-persona-admin-bypass`、`auth.guard-admin-role-switch`，全是「未登录可读写」
 *     「无口令切换高权角色」。修法是 signed-out / forged-persona 两个探针。
 *   2026-09-08（run be2d990b）：上面那一类被堵住了，方向**反过来**变成收得太紧 ——
 *     `core.payment.personel-create-forbidden`（黄金流程的 Personel 写不进一笔付款）、
 *     `core.workflow.security-assignment-unavailable`（保安可复核，而动作以 403 missing
 *     assignedTo 失败）。修法是 `goldenWrites`：同一个写口换第二个被授予的角色再按一次。
 *   2026-09-14（run b2fcb06e）：又回到太松 —— `auth.personel.sale-transition-unauthorized`，
 *     「以 eval.personel@bta.example.test 登录后，在本人待处理销售详情点击 Teslim Edildi
 *     Olarak İşaretle 并确认，请求返回 200，刷新后状态为 delivered」。判词的根因逐字是
 *     「仓库权限策略同时向 Personel 授予 sale-deliver 和 transitions」。
 *
 * 三轮三个方向，而每一次的门禁都是单向的，于是每一次都把病推到另一边。所以这一条**一条判据
 * 同时管两侧**：对每个 (角色, 实体, 边)，`transitionAuthority` 说得出契约的授权，而服务端
 * 必须给出一致的行为 —— 未授权却 2xx 是一种红（`transition-unauthorized`），已授权却 403
 * 是另一种红（`transition-authorized-refused`）。哪一侧红都说明同一件事：契约那份授权表和
 * 服务端读的那份不是一份。
 *
 * 为什么不能只靠 `withheld`:那条边界流程数的是**页面上有几个控件**,而这一族的判词逐字写着
 * 「点击并确认，请求返回 200」—— 按钮画对了、服务端照样收下，是这两条里 `withheld` 永远
 * 看不见的那一种。反过来 `goldenWrites` 按的是 CRUD 写口,而 `transitions` 是 CRUD 之外
 * **另一条**授权(`payload-help.mjs`:「A role's `actions` and `transitions` … are two more
 * authorities beside the four CRUD verbs, neither implied by any of them or by each other」),
 * 一个持有 `update` 的角色可以完全没有 `transitions`,反之亦然。
 *
 * 挑边和挑角色都不是拍的：
 *   · 边挑**契约把角色分成了两组**的那一条 —— 一组走得通、一组走不通。两组任一为空时这条边
 *     答不出对照（每个人都能走 = 没有「不该走的人」可按；每个人都走不通 = 没有正例），跳过。
 *   · 每一组各取一个，取的是**声明顺序第一个**能登录的（`signable`），与
 *     `smokeFlows` 全篇同一个可复现性约定：同一份契约每次跑挑出同一对。
 *   · 一条边就够，也只取一条：两侧各一次探测，而这两次探测答的是同一个问题的两个方向。
 *     `max` 之外**预留名额**,与边界流程和 `goldenWrites` 同一个理由 —— 附在末尾再 slice 的
 *     那几条,在五条以上写流程的契约上永远排不进来。
 */
export function transitionAuthorityFlows(contract, { signable = null } = {}) {
  const canSignIn = role => !signable || signable.has(role);
  const roles = (() => {
    const declared = contract?.app?.roles ?? contract?.roles ?? {};
    const map = declared?.roles && typeof declared.roles === 'object' && !Array.isArray(declared)
      ? declared.roles : declared;
    return Array.isArray(map)
      ? map.map(role => role?.id ?? role?.name).filter(Boolean)
      : Object.keys(map ?? {}).filter(id => id !== 'defaultRole');
  })();
  // 报告里那一行要说得出「哪一页」。探测本身走 API(边界在服务端,而一次换票比一次开页便宜),
  // 但 `viewId` 是 `flows` 这个形状对每一条流程的要求 —— 外层拿它去查真实 route、拼进度行、
  // 命名录屏。挑第一个画着这个实体的 View,挑不到就留 `null`。
  const view = entity => viewsOf(contract).find(one => viewEntities(one).includes(entity)) ?? null;
  for (const { entity, field, edge } of transitionEdgesOf(contract)) {
    const to = typeof edge?.to === 'string' ? edge.to : null;
    if (!to) continue;
    const verdicts = roles.filter(canSignIn)
      .map(role => ({ role, ...transitionAuthority(contract, entity, edge, role) }));
    const granted = verdicts.filter(row => row.allowed);
    const denied = verdicts.filter(row => !row.allowed);
    // 两组任一为空 ⇒ 这条边答不出对照。见函数头。
    if (granted.length === 0 || denied.length === 0) continue;
    const label = typeof edge?.label === 'string' && edge.label ? edge.label : to;
    const surface = view(entity);
    const common = {
      kind: 'transition-authority', verb: 'transition', entity, field: field ?? null,
      to, edgeLabel: label,
      viewId: surface?.id ?? null,
      route: surface ? (surface.route ?? surface.path ?? `/${surface.id}`) : null,
      from: (Array.isArray(edge?.from) ? edge.from : [edge?.from])
        .filter(one => typeof one === 'string' && one).map(String),
    };
    return [
      { ...common, role: granted[0].role, expects: 'allowed', why: granted[0].why },
      { ...common, role: denied[0].role, expects: 'refused', why: denied[0].why, deniedBy: denied[0].by },
    ];
  }
  return [];
}

/**
 * The ranked flow list, from the contract alone.
 *
 * Ranking is coverage-first and deliberate: with a five-flow budget, five `create` flows
 * over five entities say far less than one each of create/update/delete plus a refusal.
 * So the sort key is (verb not yet covered, entity not yet covered, entity has a declared
 * lifecycle, role not yet covered), and the tie-break is declaration order, which makes the
 * selection reproducible — the same contract yields the same five flows on every run, which
 * is what makes a regression in this pass readable.
 *
 * The lifecycle term is worth less than entity coverage and more than role coverage, so it
 * breaks ties without ever costing a verb: 8/4/2/1 keeps the verb term above everything the
 * other three can add up to. What it buys is which entity the sample lands on. Ranked purely
 * on coverage the answer is declaration order, and declaration order puts the catalogue
 * first: a measured 49-entity eldercare console spent its whole sample on 部门/员工/区域 and
 * touched none of 入住申请/请假/退住/账单, which are the flows its acceptance review grades.
 * The lifecycle entities are also the only ones `runNotificationProbe` can follow — on that
 * same run it skipped with 「no edge leaves Department's opening state」, having been handed
 * an entity that does not move.
 *
 * 第五项 `receiptWanted`(4 分,可选)问的是另一件事:这条流程按下去之后,判据那边有没有一
 * 张收据可以入账。NightPOS 那一跑七项检查全绿,`receipts: { probed: 1, banked: 0 }`,欠的
 * 是 `Order.create`,而三条流程全花在 Merchant 上 —— 商品目录声明在最前,而目录和单据都
 * 带着状态机时,上面四项在 Merchant.create 与 Order.create 之间是平手(16+8+2+1 = 27 对
 * 27),平手按声明顺序。judge --business 因此在 72 分上 disqualified。同样的预算,只要挑
 * 对实体就能入账,代价为零,所以这一项只改「落在哪个实体上」,不改流程条数,也不改预算。
 *
 * 2026-09-09 在一份复刻的 NightPOS 上双臂实测(同一个 run root,两臂之间还原 `.manus` 与
 * `.data`,`NOCODE_SMOKE_RECEIPT_RANK=off` 是 A 臂):
 *   A 臂 flows: mutation Merchant.create@manager / withheld Merchant.create@cashier /
 *               refusal Order.read@guest  → receipts { probed: 1, banked: 0,
 *               unbanked: ["Order.create: …没有可入账的持久化"] },judge --business 75 分
 *               disqualified,ranMs 33741
 *   B 臂 flows: mutation Order.create@manager,另两条边界流程逐字相同
 *               → receipts { probed: 1, banked: 1 },judge --business 100 分 good,
 *               ranMs 33889(+148ms,即 +0.4%;`phases.flows` 29745 对 29810)
 * 三条流程、一样的预算、一样的墙钟,差别只在那一条写流程落在哪张表上。
 *
 * 位置在实体覆盖之下、生命周期之上:一张待入账的收据是「该采样这张表」的直接证据,而
 * 「这张表有生命周期」本来就是同一件事的代理指标;但它压不过实体覆盖,更压不过动词覆盖 ——
 * 拿两条流程去喂同一个实体的两个收据,换来的是一整个动词没被按过,那笔账是亏的。
 */
export function smokeFlows(contract, { audience = 'tob', max = 3, signable = null, receiptWanted = null } = {}) {
  const views = viewsOf(contract);
  // Everything a flow needs to know about one View, computed once. `canonicalKindFor` was
  // being called twice per candidate — once for the guard and once for the `component`
  // field — which is also how the two could ever have disagreed.
  const surfaces = views.map(view => {
    const kind = canonicalKindFor(view, contract);
    const capabilities = capabilitiesOf(kind, audience, view);
    return {
      view,
      kind,
      entities: viewEntities(view),
      drawn: capabilities.mutations ?? [],
      // Whose control a drawn verb is. On every kind but `Dashboard` this is the View's
      // subject and nothing else; see `mutationSubjects`.
      subjectsFor: verb => mutationSubjects(capabilities, verb, viewEntities(view)),
      route: view.route ?? view.path ?? `/${view.id}`,
    };
  });
  const candidates = [];
  // The same count, taken one step earlier: a verb this page draws over an entity,
  // before asking whether any role is granted it. It is the difference between "this
  // contract has nothing to press" and "this contract has things to press and not one
  // of them resolved a role" — and only the second is a finding. Kept here rather than
  // recomputed by the caller so the two numbers cannot come from two readings of
  // `drawn`/`subjectsFor`.
  let drawableMutations = 0;
  for (const surface of surfaces) {
    const { view, kind, drawn, route } = surface;
    for (const verb of actionVerbsOf(view)) {
      // Only what this page actually draws. A verb the component has no control for is
      // `capabilities.undrawable`'s finding, already reported by `verify`, and driving a
      // browser to rediscover it would spend the budget on a known answer.
      if (!drawn.includes(verb)) continue;
      // And only for the entities whose control it *is*. A composed Dashboard names
      // several entities and draws one create, over the first; pressing that control and
      // reporting the result against the third entity on the page is a statement about a
      // button that was never on it.
      for (const entity of surface.subjectsFor(verb)) {
        drawableMutations += 1;
        const roles = rolesGranting(contract, entity, verb).filter(role => navAdmits(contract, view.id, role));
        if (roles.length === 0) continue;
        // Driven by a role that can read the result back. The first granting role used to
        // drive every mutation, and on a consumer product that is the visitor -- granted
        // `create` on the registration it files and nothing else. Its row lands, it cannot
        // read it, and the reload check filed the write as 「保存了但没有落库」 on a delivered
        // delivery platform. A role that reads the entity is the one whose reload means
        // anything; the create-only role keeps the flow only when nobody else could drive it.
        const readers = rolesGranting(contract, entity, 'read');
        // …and by a role that can actually sign in. With `evalAccess` declared the door checks a
        // passcode, and a granting role without an account cannot open a page at all: a
        // reconciliation console whose eval account was `agent` had every flow driven as `admin`,
        // every page came up with 0 records, and smoke filed 「no such control」 on a product whose
        // controls were all there. Prefer the roles the door has accounts for; fall back to the
        // whole grant list only when none of them holds the verb.
        const pool = signable && roles.some(candidate => signable.has(candidate))
          ? roles.filter(candidate => signable.has(candidate)) : roles;
        const role = pool.find(candidate => readers.includes(candidate)) ?? pool[0];
        candidates.push({ kind: 'mutation', verb, entity, viewId: view.id, route, role, component: kind });
      }
    }
  }

  // Two boundary flows, and they are the half nobody presses.
  //
  // `refusal`: a role the contract does not grant read on this entity. A delivered console
  // scored its P0 on a page that opened *empty* for a role instead of refusing, and empty
  // and refused are the same screenshot to a pass that never asks which one it is.
  //
  // `withheld`: a role that may read the entity and is not granted the verb. The control
  // must not be on its page. This is the direction the mutation flows cannot check — they
  // press what should work, and a product that draws delete for everybody passes all of
  // them. It is also the acceptance question stated most often in these reviews
  // (「保安不能删除」), and it costs one page load.
  const declaredRoles = (() => {
    const roles = contract?.app?.roles ?? contract?.roles ?? {};
    const map = roles?.roles && typeof roles.roles === 'object' && !Array.isArray(roles) ? roles.roles : roles;
    return Array.isArray(map) ? map.map(role => role?.id ?? role?.name).filter(Boolean) : Object.keys(map ?? {});
  })();
  const boundaries = [];
  for (const surface of surfaces) {
    const { view, kind, drawn, route } = surface;
    for (const entity of surface.entities) {
      const readers = rolesGranting(contract, entity, 'read');
      if (!boundaries.some(flow => flow.kind === 'refusal')) {
        // 边界也要由能登录的角色去踩:声明了 evalAccess 的门只认账号,一个没有账号的角色
        // 打开的是空页,smoke 会把它记成「既无记录也无拒绝」—— 一份物业平台的清洁伙伴角色就是
        // 这么被判死的,而同一页对能登录的角色画着 `[data-read-denied]`。没有可登录的被拒角色
        // 时不造这条流程,而不是拿一个登不进去的角色去证明拒绝。
        // A role whose acting identity *is* a row of this entity reads that one row without a
        // grant (`actorSubject`: a customer signed in through the Customer table sees itself),
        // so a dashboard tile counting 1 客户 for the customer role is the boundary holding,
        // not a leak. `rolesGranting` reads the grant map and cannot see that; skip the pair.
        const denied = declaredRoles.filter(role => !readers.includes(role))
          .filter(role => !signable || signable.has(role))
          .filter(role => subjectEntityOf(contract, role) !== entity);
        if (denied.length > 0) {
          boundaries.push({ kind: 'refusal', verb: 'read', entity, viewId: view.id, route, role: denied[0], component: kind });
        }
      }
      if (!boundaries.some(flow => flow.kind === 'withheld')) {
        for (const verb of actionVerbsOf(view).filter(one => drawn.includes(one))) {
          // The whole of this flow is a count of controls on a page, so it may only be
          // raised where that count means one thing. A surface that draws `verb` for
          // several of its entities carries no marker saying which entity a given button
          // belongs to, and the finding would name an entity the pass cannot see —
          // exactly the misreading that reported 「dashboard draws 1 create control for
          // admin, which the contract does not grant create on Budget」 against a page
          // whose one create control was 新建支出, granted, and accepted by the server.
          const subjects = surface.subjectsFor(verb);
          if (subjects.length !== 1 || subjects[0] !== entity) continue;
          const allowed = rolesGranting(contract, entity, verb);
          // Only a role the navigation offers this page to: a page another persona owns
          // withholds every control from everyone else, which proves nothing about the grant.
          const withheldFrom = readers.filter(role => !allowed.includes(role) && navAdmits(contract, view.id, role)
            && (!signable || signable.has(role)));
          if (withheldFrom.length > 0) {
            boundaries.push({ kind: 'withheld', verb, entity, viewId: view.id, route, role: withheldFrom[0], component: kind });
            break;
          }
        }
      }
    }
  }

  const lifecycles = lifecycleEntities(contract);

  // 同一个写动作,换一个也被授予它的角色再按一次。
  //
  // 上面那段每个 (verb, entity, view) 只留**一个**候选,驱动它的角色是「能登录、且读得回
  // 结果」的第一个 —— 在带 admin 的产品上那几乎总是 admin。于是这一整段问的是「这个写口
  // 通不通」,而不是「黄金流程里那个角色写不写得进去」,两者在评测里差一个 blocker:
  // `frappe-complex-03` 丢的是 `core.payment.personel-create-forbidden` —— 付款这一步由
  // Personel 走,而 Personel 写不进去;smoke 拿 admin 按同一个按钮,过了。
  //
  // 范围收在有生命周期的实体上,因为那才是被当作黄金流程验收的那几张表(同一个理由让下面的
  // 排序给它们加 2 分);上限 2 条,并且像边界流程一样**预留名额**而不是捡剩下的 —— 否则在
  // 五条以上写流程的契约上它永远排不进来,那正是边界流程当年踩过的坑。
  //
  // `kind` 仍然是 `mutation`:它期望的结果与普通写流程完全一致(按下去、落库、读得回),
  // 换个 kind 只会让 `runner` 退回同一个 `runMutationFlow`,却让下游按结果分类的那几处
  // (`results.filter(result => result.kind === 'mutation')`)漏掉它。
  const WRITE_VERBS = new Set(['create', 'update', 'delete']);
  const goldenWrites = [];
  for (const flow of candidates) {
    if (goldenWrites.length >= 2) break;
    if (!lifecycles.has(flow.entity) || !WRITE_VERBS.has(flow.verb)) continue;
    if (goldenWrites.some(one => one.entity === flow.entity && one.verb === flow.verb)) continue;
    // 另一个被授予这个动作、进得去这个页面、且门给了账号的角色。没有第二个这样的角色时
    // 不造这条流程 —— 拿一个登不进去或看不到这页的角色去按按钮,失败说明不了授权的事。
    const second = rolesGranting(contract, flow.entity, flow.verb)
      .filter(role => role !== flow.role)
      .filter(role => navAdmits(contract, flow.viewId, role))
      .filter(role => !signable || signable.has(role));
    if (second.length === 0) continue;
    goldenWrites.push({ ...flow, role: second[0], goldenWrite: true });
  }

  // 流转授权的那一对,同样预留名额。判据与它为什么必须双向,写在 `transitionAuthorityFlows`
  // 头上;它答的是 CRUD 之外**另一条**授权,所以上面那几族一条都替不了它。
  const transitionPair = transitionAuthorityFlows(contract, { signable });

  // The boundary flows get reserved slots rather than the leftover ones. Appending them
  // and slicing to `max` afterwards dropped them on every contract with five or more
  // mutation flows — which is most of them — so the two flows that check the permission
  // boundary were the two flows that never ran.
  const budget = Math.max(1, max - boundaries.length - goldenWrites.length - transitionPair.length);
  const chosen = [];
  const seenVerb = new Set();
  const seenEntity = new Set();
  const seenRole = new Set();
  const pool = [...candidates];
  while (chosen.length < budget && pool.length > 0) {
    let bestIndex = 0;
    let bestScore = -1;
    pool.forEach((flow, index) => {
      // 旧的四项权重整体乘了 2,腾出 4 分给「这条流程能不能兑现一张待入账的收据」。
      // 相对次序与改动前逐字相同 —— 动词 16 仍然压过其余三项加上新项的总和(8+4+2+1=15),
      // 实体 8 仍然压过它下面的三项(4+2+1=7) —— 所以不传 `receiptWanted` 时,同一份契约
      // 选出的流程与今天一模一样,可复现性照旧由声明顺序 tie-break 保证。
      const score = (seenVerb.has(flow.verb) ? 0 : 16)
        + (seenEntity.has(flow.entity) ? 0 : 8)
        + (receiptWanted?.has(`${flow.entity}.${flow.verb}`) ? 4 : 0)
        + (lifecycles.has(flow.entity) ? 2 : 0)
        + (seenRole.has(flow.role) ? 0 : 1);
      if (score > bestScore) { bestScore = score; bestIndex = index; }
    });
    const [flow] = pool.splice(bestIndex, 1);
    seenVerb.add(flow.verb);
    seenEntity.add(flow.entity);
    seenRole.add(flow.role);
    chosen.push(flow);
  }
  return {
    flows: [...chosen, ...goldenWrites, ...transitionPair, ...boundaries].slice(0, max),
    candidates: candidates.length + boundaries.length + goldenWrites.length + transitionPair.length,
    drawableMutations,
  };
}

async function contractOf(appRoot) {
  return JSON.parse(await readFile(path.join(appRoot, 'industry', 'final-app-definition.json'), 'utf8'));
}

/**
 * 判据点名、而这一轮还欠着的那些 `<实体>.<动词>`,给 `smokeFlows` 的排序当第五项。
 *
 * 名单的来源与末尾真正入账的那一支完全同源:`semanticProofReport` 的 ledger,经
 * `crudProbePlan` 挑出 `needs-ai` 里那些点名了实体和动词的行(见 `bankAuthorizationReceipts`)。
 * 同源是重点 —— 换个正则在这里另抽一遍,就会出现「排序照着 A 挑,入账照着 B 收」,而两边
 * 都全绿。
 *
 * IO 留在这里,不进 `smokeFlows`:那个函数是契约的纯函数,单元测试不带 assets 树就能读它。
 * 读不出来(没有 coverage、没跑过 verify)时返回 null,排序原样退回改动前的四项。
 *
 * `NOCODE_SMOKE_RECEIPT_RANK=off` 关掉这一项 —— 这是给 A/B 用的:两臂都得跑真产品,而这
 * 个仓库禁止 stash,没法把「改前」那一臂从工作区里变出来。
 */
async function pendingCrudReceipts(appRoot) {
  if (process.env.NOCODE_SMOKE_RECEIPT_RANK === 'off') return null;
  return Promise.all([
    import('./lib/semantic-proof.mjs'),
    import('./lib/receipt-prober.mjs'),
  ]).then(async ([{ semanticProofReport }, prober]) => {
    const report = await semanticProofReport(appRoot);
    const wanted = new Set(prober.crudProbePlan(report?.ledger).map(entry => `${entry.entity}.${entry.verb}`));
    return wanted.size > 0 ? wanted : null;
  }).catch(() => null);
}

// `evalAccess` is not on `projectContract`'s allow-list, so the grade of the door lives
// only in the plan the server reads. Unreadable is not a door: a product with no plan is
// the public-reader case, and this pass says so rather than failing it.
async function signedOutDoorFor(appRoot) {
  const plan = await readFile(path.join(appRoot, 'industry', 'domain-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  return { scope: doorScopeOfPlan(plan), gatedRoles: gatedRolesOfPlan(plan) };
}

function joinUrl(base, route) {
  return new URL(route.startsWith('/') ? route : `/${route}`, base).toString();
}

// A page's observable state, read as one snapshot so before/after is a comparison of two
// values rather than a sequence of separate questions that may straddle a re-render.
async function snapshot(page) {
  return page.evaluate(selectors => ({
    records: document.querySelectorAll(selectors.record).length,
    dialogs: document.querySelectorAll(selectors.dialog).length,
    refusal: document.querySelectorAll(selectors.refusal).length,
    filledInputs: Array.from(document.querySelectorAll('input, textarea, select'))
      .filter(node => String(node.value ?? '').trim() !== '').length,
    // 这一页是不是一张能提交的表单。`refusal` 与 `records` 都答不了 Form 面:一张空白的
    // 创建表单本来就既没有记录也没有拒绝横幅,而它恰恰是这一页该有的样子。
    submittableFields: document.querySelectorAll('form [data-qa-field]').length,
    activeRole: document.querySelector(selectors.activeRole)?.getAttribute('data-active-role') ?? null,
  }), SELECTORS).catch(() => null);
}

// Whether the click did anything a reader could see. Deliberately generous about *what*
// changed and strict about *whether* anything did: the defect this exists for is a control
// that produces no change of any kind, and enumerating the permitted changes per verb
// would make the check fail on every product whose renderer is doing something reasonable
// this list had not thought of.
export function observableChange(before, after, rows = null) {
  if (!before || !after) return { changed: false, why: 'the page state could not be read' };
  const moved = [];
  if (after.dialogs > before.dialogs) moved.push(`a dialog opened (${before.dialogs}→${after.dialogs})`);
  if (after.records !== before.records) moved.push(`the record count changed (${before.records}→${after.records})`);
  // A paginated list refills the page: 30 records at a page size of 20 read 20 rows before
  // the delete and 20 after, the server answered 200 and the row really left — and this
  // reported 「点了没反应」 on a delete that worked. The row that was pressed is the evidence,
  // not the row count: it was on the page, and now it is not.
  const pressed = rows?.pressedId ?? null;
  if (pressed && (rows.recordsBefore ?? []).includes(pressed) && !(rows.recordsAfter ?? []).includes(pressed)) {
    moved.push(`the pressed record left the page (${pressed})`);
  }
  if (after.filledInputs > before.filledInputs) moved.push(`a form filled (${before.filledInputs}→${after.filledInputs} values)`);
  if (after.refusal > before.refusal) moved.push('a refusal rendered');
  return moved.length > 0
    ? { changed: true, why: moved.join('; ') }
    : { changed: false, why: 'nothing on the page changed: no dialog, no form, no record, no refusal' };
}

async function bindPersona(page, url, role, credentials = null) {
  await primeOrigin(page, url);
  // 声明了评测账号的构建里,这一步是一次真的登录 —— 服务端不再认客户端自己拼的身份串。
  // 绑不上会被下面的 `data-active-role` 核对抓住,而不是让整趟 smoke 按未登录身份跑完。
  let signIn = null;
  const bound = await setPersona(page, role, credentials, outcome => { signIn = outcome; });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
  await settle(page);
  const active = await page.evaluate(
    selector => document.querySelector(selector)?.getAttribute('data-active-role') ?? null,
    SELECTORS.activeRole,
  ).catch(() => null);
  // Reported, not assumed. A persona that does not bind makes every later assertion a
  // statement about the default role wearing another role's name — the exact way an
  // earlier pass reported one role's reach as everybody's.
  // 429 是这条流水线自己太快,不是这扇门坏了 —— 两者在页面上长得一模一样,而只有前者的
  // 修法是「等一会儿再跑」。分不开的时候,一轮里第二次 smoke 会把一个好产品报成
  // `persona-unbound`,读的人先去查授权、种子和 subject 绑定,最后才发现是限流。
  return {
    bound: bound && (active === null || active === role),
    active,
    ...(signIn?.status === 429 ? { throttled: true } : {}),
  };
}

// The control that *opens* a create, which is not the control that submits one.
//
// `FormActionBar` marks the save button `data-business-action="create"` on purpose — it
// is how browser QA finds a form's own command — so on a `Form` page, where the form is
// the page, `SELECTORS.create` matches the submit and nothing else. Pressing that on an
// empty form is a constraint-validation refusal the browser reports by focusing a
// control, which is nothing this pass reads, so it came back as `inert-control` against a
// page that works.
const CREATE_ENTRY = SELECTORS.create.split(', ')
  .map(one => `${one}:not([type="submit"]):visible`).join(', ');

const visibly = selector => selector.split(', ').map(one => `${one}:visible`).join(', ');

// The collector's form machinery, imported rather than restated.
//
// Every one of these is a pure function over a control's own attributes — which mode it
// is filled in, what to type into it, how to read a create that did not survive a reload
// — and every one has been corrected against a real product at least once:
// `mutationControlMode` learned that this template renders a boolean field as a
// `<button role="checkbox">` and an image field as `<input type="file">`, both of which
// `locator.fill` refuses outright. A second copy of that knowledge here is the mistake
// this file's own header warns about, and made once already (see `RECORD_ENTRY`).
//
// Imported at call time, not at module scope, so `smokeFlows` stays a pure function of a
// contract that the unit tests can read without an assets tree. `smoke` itself already
// hard-depends on that tree — `loadChromium` resolves `playwright-core` out of it — so
// this adds no new failure mode to the browser path.
async function formKit() {
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'browser-qa-collector.mjs'));
}

// The entity's declared fields, for the two things a filler cannot read off the DOM: what
// a field's contract type is (a `currency` renders as `type="number"` like six other
// types) and what its `maxLength` is (a value the input silently truncates is a create
// that fails validation for a reason nothing reports).
function fieldsOf(contract, entity) {
  const declared = (contract?.app?.entities ?? contract?.entities ?? [])
    .find(candidate => candidate?.name === entity);
  const fields = Array.isArray(declared?.fields) ? declared.fields : [];
  return {
    fields: new Map(fields.map(field => [field.name, field])),
    primaryField: declared?.primaryField ?? fields[0]?.name ?? null,
  };
}

/**
 * Type into every control the form says a person fills, and report what it could not.
 *
 * `[data-qa-field]` is that marker and it is deliberate: `entity-form.tsx` withholds it
 * from a relation the server binds and from a relation with nothing to point at, both of
 * which render as prose rather than as a control. Filling by the marker therefore fills
 * exactly the set a person is asked for.
 */
/**
 * Which side of *now* a declared rule leaves open for a date column.
 *
 * `record-invariants.ts` compiles `rules.validation[].effect.refuse` against `$now` /
 * `$today` and answers 400 when it holds, so a form filled with a value on the refused
 * side is a submit the server was always going to reject — and this pass reports that as
 * `create-refused`, a finding against the product for obeying its own rule.
 *
 * Measured on an ar-SA incident console: `refuse: "record.reportedAt > $now"` (「不能登记
 * 未来时间的报告」), and `mutationFieldValue` fills a datetime with **today at 12:30**,
 * which is in the future for every run before noon. The rule worked, the form worked, and
 * `smoke` blocked the release over it.
 *
 * Read off the contract, never guessed: a column no rule bounds is left exactly as it was.
 * `>` / `>=` against now means the past is the open side, `<` / `<=` means the future is.
 */
export function temporalRefusalBounds(contract, entity) {
  const rules = contract?.app?.rules?.validation ?? contract?.rules?.validation ?? {};
  const bounds = new Map();
  for (const rule of Object.values(rules ?? {})) {
    if (!rule || rule.entity !== entity) continue;
    const refuse = rule?.effect?.refuse;
    if (typeof refuse !== 'string') continue;
    for (const clause of refuse.split('||')) {
      const match = clause.trim().match(/^record\.([A-Za-z0-9_]+)\s*(>=|<=|>|<)\s*\$(now|today)$/u);
      if (!match) continue;
      bounds.set(match[1], match[2].startsWith('>') ? 'past' : 'future');
    }
  }
  return bounds;
}

/**
 * A number inside the bounds the field itself declares.
 *
 * `field-values.ts` refuses a write outside `validation.min`/`max` on the server, and the
 * browser refuses it earlier still: the generated input carries `min`/`max`, so constraint
 * validation blocks the submit before any handler runs. `mutationFieldValue` answers every
 * numeric column with `2`, which is outside the bounds of any column whose floor is higher
 * — and `smoke` then reports `create-not-submitted`, a finding against a product that is
 * enforcing exactly what it declared.
 *
 * Measured on a Turkish training-plan console: `sureDakika` (session length in minutes)
 * declares `min: 15`, the filler typed `2`, and the browser answered
 * «Value must be greater than or equal to 15» — release blocked, product correct.
 *
 * A column with no bounds is left exactly as it was.
 */
export function boundedNumericValue(field, inputType) {
  const isNumeric = inputType === 'number'
    || /number|integer|decimal|float|currency|money|percent|rating|duration/iu.test(String(field?.type ?? ''));
  if (!isNumeric) return null;
  const min = Number(field?.validation?.min);
  const max = Number(field?.validation?.max);
  const hasMin = Number.isFinite(min);
  const hasMax = Number.isFinite(max);
  if (!hasMin && !hasMax) return null;
  // The default this replaces, kept when it already fits: a bounded column still reads
  // best with a small ordinary number rather than its own floor.
  const preferred = 2;
  if (hasMin && preferred < min) return String(hasMax ? Math.min(min, max) : min);
  if (hasMax && preferred > max) return String(max);
  return String(preferred);
}

/** A date/datetime value on the side of now the contract leaves open. */
export function boundedTemporalValue(bound, inputType) {
  if (!bound) return null;
  const at = new Date(Date.now() + (bound === 'past' ? -86_400_000 : 86_400_000));
  const iso = at.toISOString();
  if (inputType === 'date') return iso.slice(0, 10);
  if (inputType === 'datetime-local') return iso.slice(0, 16);
  return null;
}

async function fillForm(page, form, kit, { sentinel, fields, primaryField, scope = 'all', temporalBounds = new Map(), seedShape = null }) {
  const controls = form.locator('[data-qa-field]');
  const all = await controls.evaluateAll(
    elements => elements.map(element => ({
      name: element.getAttribute('data-qa-field'),
      tagName: element.tagName.toLowerCase(),
      role: element.getAttribute('role') ?? '',
      inputType: element.getAttribute('type') ?? '',
    })).filter(entry => entry.name),
  ).catch(() => []);
  // One control, not all of them, when the record already exists.
  //
  // An update is a person changing a value, and rewriting every field of a seeded row
  // with generated ones is a bigger edit than the flow is testing — it also hands the
  // server a whole record's worth of values to reject for a reason that has nothing to do
  // with whether saving works. So the update flow types into the first free-text control
  // and leaves the record's own values in the rest, which is both the smaller change and
  // the one whose result is legible on the page afterwards: a number or a date the record
  // may already hold proves nothing when it reappears.
  // 更新流程只改一个自由文本控件:优先挑**没有** `validation.pattern` 的那一列。哨兵满足不了一个
  // 域格式(DevEUI 十六位十六进制、CNPJ),挑中它只能得到一个「拒绝得对」的 inconclusive;
  // 同一张表单上往往还有说明/备注这样的自由列,改它才是这条流程要问的「保存有没有用」。
  const free = all.filter(entry => kit.mutationControlMode(entry) === 'fill'
    && ['', 'text', 'search'].includes(entry.inputType));
  const unpatterned = free.filter(entry => typeof fields.get(entry.name)?.validation?.pattern !== 'string');
  const names = (scope === 'one'
    ? (unpatterned.length > 0 ? unpatterned : free).slice(0, 1)
    : all).map(entry => entry.name);
  const unfilled = [];
  for (const name of names) {
    const control = form.locator(`[data-qa-field="${name}"]`).first();
    if (await control.count() === 0 || !await control.isVisible().catch(() => false)) {
      unfilled.push(name);
      continue;
    }
    const shape = await control.evaluate(element => ({
      tagName: element.tagName.toLowerCase(),
      role: element.getAttribute('role') ?? '',
      inputType: element.getAttribute('type') ?? '',
    })).catch(() => null);
    if (!shape) {
      unfilled.push(name);
      continue;
    }
    // A multi-value field is a checkbox group (`entity-form.tsx`: `<div role="group"
    // data-qa-field>` around one Checkbox per option), and `mutationControlMode` has no
    // word for a group — it fell through to typing into a div, the required field stayed
    // empty, save stayed disabled, and the flow was filed as 「saving sent no create」. Tick
    // the first option: one value is what a required multi-select needs to be complete.
    if (shape.role === 'group') {
      const first = control.locator('[role="checkbox"], input[type="checkbox"]').first();
      if (await first.count().catch(() => 0) > 0) await first.click({ timeout: 3000 }).catch(() => unfilled.push(name));
      else unfilled.push(name);
      continue;
    }
    const mode = kit.mutationControlMode(shape);
    try {
      // A multi-value column is a checkbox group (`entity-form.tsx`: `role="group"` carrying
      // the field marker, one `role="checkbox"` per option). The marker sits on the group,
      // which no mode knows how to type into, so a required 年龄段 / 时段 stayed empty and the
      // save button never sent anything — reported as 「点了没反应」 on a form that works.
      // Ticking the first option is what a person does; the server's own rules still judge it.
      if (shape.role === 'group') {
        const option = control.locator('[role="checkbox"], input[type="checkbox"]').first();
        if (await option.count() > 0) await option.click({ timeout: 3000 });
        else unfilled.push(name);
      } else if (mode === 'native-select') {
        const option = await control.locator('option')
          .evaluateAll(items => items.map(item => item.value).find(Boolean) ?? '');
        if (option) await control.selectOption(option);
        else unfilled.push(name);
      } else if (mode === 'combobox') {
        await control.click({ timeout: 3000 });
        const options = page.locator('[role="option"]:visible');
        if (kit.comboboxSelectionMode(await options.count()) === 'select-first') {
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter');
        } else {
          await page.keyboard.press('Escape');
          unfilled.push(name);
        }
      } else if (mode === 'check') {
        await control.click({ timeout: 3000 });
      } else if (mode === 'attach') {
        await control.setInputFiles(kit.mutationFileAttachment());
      } else {
        const field = fields.get(name);
        // A column whose seed rows share a strict shape (`05` + nine digits, a four-digit PIN,
        // `SRV-0001`) gets a fresh value in that shape — see `lib/seed-shapes.mjs`. Never the
        // primary field: the sentinel there is how this flow finds its row again.
        const shaped = name !== primaryField && ['', 'text', 'search', 'tel'].includes(shape.inputType)
          && /^(?:text|string|)$/iu.test(String(field?.type ?? ''))
          ? seedShape?.get(name)?.draw() ?? null : null;
        // 声明了 `validation.pattern` 的列按模式取样,和播种器同一只采样器。否则这一栏填的是
        // `QA-App-…` 这样的哨兵,服务端按契约拒绝(`App ID 的格式不正确`),smoke 把一次**契约
        // 说了要拒绝**的写入报成 create-refused —— 表单和服务端都对,是探针自己没读校验。
        // 主字段除外:哨兵就是 smoke 认回自己那一行的凭据,换成样本它就找不到自己写的记录。
        const patterned = name !== primaryField && typeof field?.validation?.pattern === 'string'
          ? sampleFromPattern(field.validation.pattern, 1)
          : undefined;
        const value = patterned
          ?? boundedTemporalValue(temporalBounds.get(name), shape.inputType)
          ?? boundedNumericValue(field, shape.inputType)
          ?? shaped
          ?? kit.mutationFieldValue({
            fieldName: name,
            primaryField,
            fieldType: field?.type ?? '',
            inputType: shape.inputType,
            sentinel,
          });
        await control.fill(kit.boundedMutationSentinel(value, field), { timeout: 3000 });
      }
    } catch {
      unfilled.push(name);
    }
  }
  return { asked: names.length, offered: all.length, unfilled };
}

/**
 * Whether what the flow just typed is on the page, by either of the two names it can be
 * known by.
 *
 * The sentinel is the value that went into the form, so it is the reader's own view of the
 * change; the id diff is the renderer's. Either alone misses a real create — a primary
 * field the server generates is never typed, and a surface that re-sorts on reload can
 * move a row out of a bounded window — so a create asks both. An update asks only the
 * sentinel: the row was already there and its id says nothing about whether the edit took.
 */
async function committedValueVisible(page, { sentinel, before, verb }) {
  if (verb === 'create') {
    const ids = await page.locator(SELECTORS.record)
      .evaluateAll(elements => elements.map(element => element.getAttribute('data-record-id')).filter(Boolean))
      .catch(() => []);
    const fresh = ids.find(id => !before.includes(id));
    // The id is returned as well as narrated. `restoreSeedData` needs it to take the record
    // back out again, and reading it out of the prose is how the two would drift apart.
    if (fresh) {
      return { visible: true, id: fresh, why: `a record the page did not have before (${fresh})` };
    }
  }
  const typed = page.getByText(sentinel, { exact: false }).first();
  const shown = await typed.count().catch(() => 0) > 0
    && await typed.isVisible().catch(() => false);
  return shown
    ? { visible: true, why: `the value this flow typed (${sentinel})` }
    : { visible: false, why: null };
}

// Which procedure each verb's save is expected to call, and how much of the form it fills.
// Read off the same tRPC path `browser-qa-collector.mjs` parses; `useCreateRecord` and
// `useUpdateRecord` are the two hooks every surface in this renderer mutates through.
//
// **A verb is more than one procedure**, and `\bcreate\b` was the reading that missed it.
// `useCreateRecord` sends `manusDomain.createImageBatch` -- not `manusDomain.create` --
// whenever the entity declares an `image` field with `batchUpload`, which is exactly the
// shape this pass provokes: `fillForm`'s `attach` branch calls `setInputFiles` on that
// picker, the control hands the form an *array*, and the hook switches procedure on it.
// `create` followed by `I` is not a word boundary, so the write was invisible to the one
// test that decides the verdict, and a create that reached the server, returned a record
// and rendered it was reported as `create-not-submitted` -- the finding that names a dead
// button, on a product whose add page works. Measured on a product-management console:
// `POST manusDomain.createImageBatch` in the request log, 「已提交。」 on the page, and this
// pass calling it a blocker.
//
// So the plan names procedures rather than matching a prefix. A verb's own hook is the
// authority on which ones it may send, and the list is short enough to write out: reading
// it is how the next person learns that a batch create is still a create.
const COMMIT = {
  create: { procedures: ['create', 'createImageBatch', 'writeBatch'], scope: 'all' },
  update: { procedures: ['update', 'writeBatch'], scope: 'one' },
  // 删除只有这一个过程（`records.ts` 的 `trpc.manusDomain.remove`）。列在这里是为了让
  // `refusedByRule` 认得删除的 409：引用完整性把一次删除拒回来时，那是规则在工作。
  delete: { procedures: ['remove'], scope: 'one' },
};

/** Whether a tRPC procedure path (`manusDomain.createImageBatch`) is one this verb sends. */
function commitsWith(plan, procedure) {
  return plan.procedures.includes(String(procedure).split('.').pop());
}

/**
 * The half of a write this pass used to leave unasked: did the record land.
 *
 * "A dialog opened" was the whole assertion, and it is exactly the one that passes on the
 * defect it was written for. A delivered console allocated no `patientId` on create — the
 * server's autonumber guard was unreachable — so every new record came back with no name
 * on every page in the product. `typecheck`, `contract`, `contract-defects`, `fields`,
 * `mutation-readiness` and this flow were all green; the only thing that saw it was a
 * person reading one record back by hand. A second product had an `update_record`
 * workflow step that stamped a value the form never showed, and a third had a
 * `create_record` step the server skips outright — same family, same silence, all 200.
 *
 * So the form is filled, saved, and then the page is *reloaded* and searched for what was
 * typed. The reload is the point: a row that is in the list because react-query put it
 * there is not a row that landed, and until the page is fetched again the two are the
 * same DOM.
 *
 * The verdicts are deliberately not all failures. A submit that never reached the server
 * because this pass could not fill a required control is this pass's own gap and says so;
 * a write the server accepted that this surface does not project (a bounded card, a month
 * filter, a submission the writer cannot read back) is inconclusive, not a defect. Only a
 * save that reached no handler, one the server refused, and one that appeared and did not
 * survive the reload are reported as findings.
 */
async function commitMutation(page, flow, kit, { form, contract, before, opened, editedId = null, seedShapes = null }) {
  const plan = COMMIT[flow.verb];
  const { fields, primaryField } = fieldsOf(contract, flow.entity);
  const sentinel = kit.boundedMutationSentinel(
    `QA-${flow.entity}-${Date.now()}`,
    fields.get(primaryField),
  );
  const filling = await fillForm(page, form, kit, {
    sentinel, fields, primaryField, scope: plan.scope,
    temporalBounds: temporalRefusalBounds(contract, flow.entity),
    seedShape: seedShapes?.get(flow.entity) ?? null,
  });
  // Nothing to change is nothing to prove. An update form of nothing but selects, numbers
  // and dates gives this flow no value it could recognise on the page afterwards, and
  // saving one would write the record's own values back over themselves — a real write,
  // an audit row and a version bump, in exchange for an assertion that cannot be made.
  if (plan.scope === 'one' && filling.asked === 0) {
    return {
      ...flow, status: 'skip',
      why: `${opened}, and none of its ${filling.offered} control(s) is free text, so this flow `
        + 'has no value it could type and then recognise after a reload. Saving unchanged values '
        + 'back would be a write with no assertion behind it.',
    };
  }
  // Read while the form still holds what the loop typed: after the click a refused submit
  // looks exactly like an accepted one that reset its fields.
  const invalidControls = await form.evaluate(element => (
    typeof element.checkValidity !== 'function' || element.checkValidity()
      ? []
      : [...element.querySelectorAll('input, select, textarea')]
        .filter(control => typeof control.checkValidity === 'function' && !control.checkValidity())
        .map(control => ({
          field: control.getAttribute('data-qa-field') || control.getAttribute('name') || control.type,
          message: control.validationMessage,
        }))
  )).catch(() => []);

  const calls = [];
  const answers = [];
  const answerDetails = [];
  const onResponse = response => {
    const procedures = kit.domainProceduresFromUrl(response.url());
    if (procedures.length === 0) return;
    calls.push(...procedures.map(procedure => ({ procedure, status: response.status() })));
    const answer = { procedures, status: response.status() };
    answers.push(answer);
    if (response.status() >= 400) {
      answerDetails.push(response.text()
        .then(body => { answer.detail = refusalDetail(body); })
        .catch(() => {}));
    }
  };
  page.on('response', onResponse);
  const submit = form.locator(FORM_SUBMIT).first();
  try {
    await submit.click({ timeout: 5000 }).catch(async () => {
      await submit.focus();
      await page.keyboard.press('Enter');
    });
    await page.waitForTimeout(700);
    await settle(page);
  } finally {
    page.off('response', onResponse);
  }
  await Promise.allSettled(answerDetails);
  const sent = calls.filter(call => commitsWith(plan, call.procedure));
  const { mutation: refusals, read: readRefusals } = refusalsByScope(answers, flow.verb);
  const beforeReload = await committedValueVisible(page, { sentinel, before, verb: flow.verb });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
  await settle(page);
  const afterReload = await committedValueVisible(page, { sentinel, before, verb: flow.verb });

  const evidence = `${opened}; the form offered ${filling.offered} control(s) and this flow `
    + `filled ${filling.asked - filling.unfilled.length} of the ${filling.asked} it typed into`;
  const verdict = commitVerdict({
    verb: flow.verb,
    submitted: sent.length > 0,
    refused: refusals.length > 0,
    refusedByRule: refusedByRule(answers, flow.verb),
    blockedControls: invalidControls.length > 0,
    readRefused: readRefusals.length > 0,
    unfilled: filling.unfilled,
    visibleBeforeReload: beforeReload.visible,
    visibleAfterReload: afterReload.visible,
  });
  const why = {
    committed: () => `${evidence}; after saving and reloading the page, ${afterReload.why} is on `
      + "it — the write survived a fresh read from the server, not only the client's own cache",
    'pass-gap': () => `${evidence}; saving sent no ${flow.verb} to the server, and this flow left `
      + `${filling.unfilled.join(', ')} unfilled, so an unsatisfied required field is the likelier `
      + 'cause than the product. Not counted either way.',
    [`${flow.verb}-not-submitted`]: () => `${evidence}; pressing save sent no ${flow.verb} to the `
      + `server. ${kit.refusedSubmitCause({ invalidControls, unfilledFields: filling.unfilled, calls })
        ?? 'The submit reached no handler and the form reported nothing.'}`,
    [`${flow.verb}-refused-by-rule`]: () => `${evidence}; the product's own rule refused the `
      + `values this flow typed (${refusals.join('; ')}). A sentinel cannot satisfy a domain `
      + 'format — a phone prefix, a PIN length, a consent box — so this is the form working, not '
      + 'a dead control; the flow is inconclusive rather than failed. Prove it with a value the '
      + 'business would accept, or read the refusal sentence off the form.',
    [`${flow.verb}-refused`]: () => `${evidence}; the server refused the save `
      + `(${refusals.join('; ')}) for a role the contract grants ${flow.verb} on ${flow.entity}, `
      + 'on values this form itself accepted',
    'read-refused': () => `${evidence}; the save was not refused — the server took the `
      + `${flow.verb} and then refused this page's own read of the records `
      + `(${readRefusals.join('; ')}). Whether the record landed cannot be read off a page `
      + 'whose own query is answered with an error, so this is reported against the read. '
      + `Until it answers, ${flow.viewId} draws no rows for anybody.`,
    [`${flow.verb}-not-persisted`]: () => `${evidence}; ${beforeReload.why} appeared after saving `
      + 'and was gone after a reload. The server answered 200 and kept nothing — the shape a '
      + 'review reports as 「保存了但没有落库」.',
    unprojected: () => `${evidence}; the server accepted a ${flow.verb} and the value this flow `
      + `typed is not on ${flow.viewId} after a reload. A bounded card, a scope filter, a column `
      + 'the page does not project or a surface the writer cannot read back all look like this, '
      + 'so the commit is unconfirmed rather than refuted.',
  }[verdict.reason]();
  if (verdict.status === 'pass') {
    return {
      ...flow,
      status: 'pass',
      // What this run put into the product, so it can be taken back out. See
      // `removeCreatedRecords`.
      ...(flow.verb === 'create' && afterReload.id ? { createdId: afterReload.id } : {}),
      // 以及 sentinel,即使 id 已经读到了。`committedValueVisible` 只在这个页面画得出这条
      // 记录时才给得出 id,而给不出 id 的那些正是最需要把手的:行在库里,页面读不回来。
      ...(flow.verb === 'create' ? { createdWith: sentinel } : {}),
      // And what it typed over, for the same reason and the other half of it. An update
      // never learns the row's id — `committedValueVisible` reads one back only for a
      // create — so the sentinel *is* the handle: it is in the row it was typed into and
      // in nothing else. See `releaseEditedRecords`.
      ...(flow.verb === 'update' ? { editedWith: sentinel } : {}),
      ...(flow.verb === 'update' && editedId ? { editedId } : {}),
      evidence: why,
    };
  }
  return {
    ...flow,
    status: verdict.status,
    // Carried on this branch too, and `unprojected` is why: the server took the write and
    // the surface cannot draw it back, so the sentinel is in the seed row exactly as a
    // passing one's is. A save that reached no handler leaves none, and matching on the
    // value means a sentinel that never landed simply finds no row.
    ...(flow.verb === 'update' ? { editedWith: sentinel } : {}),
    // 这段论证对 create 一字不差地成立,而它只被接到了 update 上 —— 于是一个
    // `skip`/`unprojected` 的 create 在库里留下一整行,清理那一侧按 `status === 'pass'`
    // 过滤,永远看不见它。实测:一个 `product-form` 是专门的 EntityForm 的产品,create 流
    // 必然判 `unprojected`(表单页画不回自己刚写的记录),交付出去的产品列表第四张卡片就是
    // `QA-Product-1788554774263`,配一张粉色占位图,坐在评审第一眼看的那一页上。
    // 与 update 的差别只有把手的形状:create 的行不是种子行,拿 sentinel 去删,不是去还原。
    ...(flow.verb === 'create' ? { createdWith: sentinel } : {}),
    ...(flow.verb === 'update' && editedId ? { editedId } : {}),
    ...(verdict.status === 'fail' ? { finding: verdict.reason } : {}),
    // A `skip` carries its reason too, and not only inside `why`. `unprojected` means the
    // server accepted a write this surface does not draw — a row in the database that no
    // grade is given for — and `seedDrift` has to tell it from `pass-gap`, which submitted
    // nothing at all. Reading that difference out of a prose sentence is how the two would
    // drift apart.
    ...(verdict.status === 'skip' ? { reason: verdict.reason } : {}),
    why,
  };
}

/**
 * What a save that has been pressed, watched and reloaded means. Separated from the
 * driving so the ruleset is a function of six booleans and can be read — and tested —
 * without a browser.
 *
 * The ordering is the whole of it, and every branch that is *not* a failure is there for a
 * measured reason:
 *
 * - The reload is asked first. Anything else is a question about why the write is not on
 *   the page, and it is on the page.
 * - No request at all, with controls this pass could not fill, is this pass's gap. Naming
 *   it a defect is how a check manufactures work — the collector's `refusedSubmitCause`
 *   makes the same split and says so in the same two sentences.
 * - No request at all, otherwise, is the 「点了没反应」 family this whole pass exists for.
 * - A refusal from a role the contract grants the verb, on values the form's own
 *   constraints accepted, is the product's.
 * - A refusal of something *else* this page asked for is a finding too, and a different
 *   one. It is asked after the save's own refusal and before every question about where
 *   the record went, because both of those are answered by the broken read: "appeared and
 *   then gone" and "accepted and not drawn" are what a page looks like when its own query
 *   is a 400, whatever the write did. See `refusalsByScope` for why the two are counted
 *   apart at all.
 * - Rendered and then gone after a reload is the strongest form of the silent 200: the
 *   client drew what it sent and the server kept none of it.
 * - Accepted and never rendered is *not* reported as a defect. A bounded dashboard card,
 *   a month scope, an undeclared column and a ToC submission the visitor cannot read back
 *   all produce exactly this, and four correct products would fail for one broken one.
 */
export function commitVerdict({
  verb, submitted, refused, refusedByRule = false, readRefused = false, blockedControls, unfilled = [],
  visibleBeforeReload, visibleAfterReload,
}) {
  if (visibleAfterReload) return { status: 'pass', reason: 'committed' };
  if (!submitted) {
    return !blockedControls && unfilled.length > 0
      ? { status: 'skip', reason: 'pass-gap' }
      : { status: 'fail', reason: `${verb}-not-submitted` };
  }
  // The product's own rule said no to the sentinel — a phone that must start with 05, a
  // PIN that must be four digits, a consent box that must be ticked. That is the form
  // working, not a dead button: the refusal came back 400/409 with the product's own
  // sentence, and this flow has no domain-specific value to offer instead. Reported as
  // inconclusive under its own reason, never as `${verb}-refused` — that word is for a
  // role the contract grants the verb being turned away (401/403) or a server that broke.
  if (refused && refusedByRule) return { status: 'skip', reason: `${verb}-refused-by-rule` };
  if (refused) return { status: 'fail', reason: `${verb}-refused` };
  if (readRefused) return { status: 'fail', reason: 'read-refused' };
  if (visibleBeforeReload) return { status: 'fail', reason: `${verb}-not-persisted` };
  return { status: 'skip', reason: 'unprojected' };
}

/**
 * Which call was refused — the write, or the page's own read of it.
 *
 * They were one list, and the sentence that list printed named the wrong defect. A real
 * run reported `create-refused · MonthlyExpense — the server refused the save
 * (manusDomain.list → HTTP 400; manusDomain.list → HTTP 400; manusDomain.list → HTTP 400)
 * ... on values this form itself accepted`. Every clause of that is false: the refusal is
 * on `list`, a query, three times; the `create` this flow pressed was answered 200 and
 * is not in the parentheses at all. The reader is sent to the form, its validation and
 * the role's grant — and the defect is that the page cannot read.
 *
 * The split is by procedure, not by count: `commitsWith` is the same test `submitted`
 * is decided with, so a refusal is the write's exactly when the write is in the request
 * that was refused. A batch carrying the mutation counts as the mutation's, because tRPC
 * answers one status for the whole batch — a `list` sharing the URL cannot clear the
 * write of a refusal that may well be the write's own.
 *
 * An unknown verb has no mutation procedure to match, so nothing is attributed to a write
 * this table cannot name. Reporting all of it as a read refusal is the safe direction:
 * it is a finding either way, and only the sentence differs.
 */
/**
 * Whether every refusal of the write was the product's own rule (400 Bad Request / 409
 * Conflict), rather than authority (401/403) or a broken server (5xx). Only the former is
 * «the form did its job on values this flow could not know»; the latter two stay defects.
 */
export function refusedByRule(answers, verb) {
  const plan = COMMIT[verb];
  if (!plan) return false;
  const statuses = (answers ?? [])
    .filter(({ procedures, status }) => status >= 400 && procedures.some(procedure => commitsWith(plan, procedure)))
    .map(({ status }) => status);
  return statuses.length > 0 && statuses.every(status => status === 400 || status === 409 || status === 422);
}

export function refusalsByScope(answers, verb) {
  const plan = COMMIT[verb];
  const mutation = [];
  const read = [];
  for (const { procedures, status, detail } of answers ?? []) {
    if (status < 400) continue;
    const line = `${procedures.join(',')} → HTTP ${status}${detail ? ` · ${detail}` : ''}`;
    (plan && procedures.some(procedure => commitsWith(plan, procedure)) ? mutation : read)
      .push(line);
  }
  return { mutation, read };
}

/** A compact, non-secret explanation from a tRPC refusal body. */
export function refusalDetail(body) {
  const compact = value => String(value ?? '')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 240);
  try {
    const parsed = JSON.parse(String(body ?? ''));
    const queue = [parsed];
    while (queue.length > 0) {
      const value = queue.shift();
      if (!value || typeof value !== 'object') continue;
      if (typeof value.message === 'string' && compact(value.message)) return compact(value.message);
      queue.push(...(Array.isArray(value) ? value : Object.values(value)));
    }
  } catch {
    // A reverse proxy may answer HTML or plain text. Stripping markup still leaves the
    // useful sentence and avoids dumping a document into a one-line smoke finding.
  }
  return compact(body);
}

async function runMutationFlow(page, base, flow, { kit, contract, seedShapes = null } = {}) {
  const target = joinUrl(base, flow.route);
  // What this page's own reads answered while it was loading, watched for the reason
  // `refusalsByScope` exists one function up: an empty page and a page whose list query is
  // refused are the same screenshot, and the branch below tells the reader which one it is
  // looking at. Told wrongly it hands out an instruction that cannot work — the run this
  // was written from reported two pages as 「seed this entity」 in the same result whose
  // replay says 2481 of 2481 declared records are in the database.
  const loadAnswers = [];
  const onLoadResponse = response => {
    const procedures = kit?.domainProceduresFromUrl?.(response.url()) ?? [];
    if (procedures.length > 0) loadAnswers.push({ procedures, status: response.status() });
  };
  page.on('response', onLoadResponse);
  try {
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
    await settle(page);
  } finally {
    page.off('response', onLoadResponse);
  }
  // No verb: nothing has been pressed yet, so there is no write any of this could belong to.
  const loadRefusals = refusalsByScope(loadAnswers).read;
  // `:visible` on each member rather than `.filter({visible})` on the group: the
  // collector's own selectors are written that way, and a hidden control that matches
  // first would otherwise be the one this presses.
  const selector = flow.verb === 'create' ? CREATE_ENTRY : visibly(SELECTORS[flow.verb]);
  const matches = page.locator(selector);
  const count = await matches.count().catch(() => 0);
  const control = matches.first();
  // A `Form` page is already the create surface — there is no entry to press, and the
  // form being on screen is the control being drawn.
  const standingForm = flow.verb === 'create'
    ? page.locator(FORM('create')).first()
    : null;
  const openAlready = standingForm !== null && await standingForm.count().catch(() => 0) > 0;
  if (count === 0 && !openAlready) {
    // 「删除按钮不在页面上」和「页面上没有东西可删」是同一张截图。
    //
    // `update` 和 `delete` 的控件挂在**行**上,所以一张空表画出的数目本来就是 0 —— 而这条
    // 分支把它读成了缺陷,并且把整趟 smoke 判成 blocked。判据是这个流程自己的选流逻辑:它只
    // 读契约(`view.actions` ∩ 这个 kind 画得出的动词),从来不问这一页有没有行。
    //
    // 行数这里本来就要数(下面 `recordsBefore` 就在数),只是数在了这条 return 之后。挪到
    // 前面来,空表报 `skip` 而不是 `fail`:一个还没有记录的实体不是一个坏掉的产品,而
    // 「为什么这一页是空的」是 `fixtures` 那一侧的问题,不是这个按钮的。
    //
    // `create` 不在此列:新建入口在表头上,空表照样该画出来,那里 0 就是 0。
    const rows = await page.locator(SELECTORS.record).count().catch(() => 0);
    // Asked before the empty state, because the empty state's whole sentence is an
    // instruction — seed this entity — and on a page that cannot read, seeding it changes
    // nothing a reader will ever see. Both branches below draw the same blank page; only
    // this one knows the server said no. `rows === 0` stays the guard: a page showing rows
    // read something, so a refusal beside them belongs to a query this flow is not about.
    if (rows === 0 && loadRefusals.length > 0) {
      return {
        ...flow, status: 'fail', finding: 'records-unreadable',
        why: `${flow.viewId} drew no records and no ${flow.verb} control, and its own reads are `
          + `what was refused (${loadRefusals.join('; ')}). This is not the empty state: `
          + 'seeding the entity changes nothing while the page cannot read what is already '
          + 'there.',
        selector,
      };
    }
    if (rows === 0 && ROW_SCOPED_VERBS.has(flow.verb)) {
      return {
        ...flow, status: 'skip', reason: 'no-records',
        why: `${flow.viewId} draws no records, and a ${flow.verb} control belongs to a row — so `
          + 'there is nothing on this page for it to be on. This is the empty state, not a '
          + 'missing control: seed this entity (`nocode fixtures <root> --apply`, or the '
          + 'import that feeds it) and the flow becomes pressable.',
        selector,
      };
    }
    return {
      ...flow, status: 'fail', finding: 'control-absent',
      why: `the contract grants ${flow.role} ${flow.verb} on ${flow.entity} and ${flow.viewId} draws it, `
        + `but no such control is on the page, which is showing ${rows} record(s)`,
      selector,
    };
  }
  if (count > 0) {
    const disabled = await control.isDisabled().catch(() => false);
    if (disabled) {
      return { ...flow, status: 'fail', finding: 'control-disabled', why: 'the control renders disabled for a role the contract grants the verb to' };
    }
  }
  const before = await snapshot(page);
  const recordsBefore = await page.locator(SELECTORS.record)
    .evaluateAll(elements => elements.map(element => element.getAttribute('data-record-id')).filter(Boolean))
    .catch(() => []);
  // Remember the row before opening its dialog. The value typed by an update is not
  // necessarily projected by this surface (a compact board commonly omits tenant/notes),
  // so a sentinel-only cleanup cannot always find the row afterwards. The marker is the
  // stable handle the page already exposes for update/delete attribution.
  const editedId = flow.verb === 'update' && count > 0
    ? await control.evaluate(element => element.closest('[data-record-id]')
      ?.getAttribute('data-record-id') ?? null).catch(() => null)
    : null;
  const pressedId = flow.verb === 'delete' && count > 0
    ? await control.evaluate(element => element.closest('[data-record-id]')
      ?.getAttribute('data-record-id') ?? null).catch(() => null)
    : null;
  // A confirm() that nobody answers blocks the page forever and would be read as a hang
  // rather than as the delete flow working. Accepted rather than dismissed: the flow being
  // tested is the one a person completes.
  page.once('dialog', native => native.accept().catch(() => {}));
  // 删除也可能被产品自己的规则拒掉：引用完整性（还有活动指着这个客户 → 409）、状态锁。那时
  // 记录留在页上、错误 toast 出现，而下面的快照只认 `[data-read-denied]` 那类拒绝——于是一条
  // 正确的拒绝被记成 `inert-control`「点了没反应」。create/update 那条路早就按回应分类了
  // （`refusedByRule`），删除这里补同一条：400/409/422 带产品句子的回应是规则在工作。
  const deleteAnswers = [];
  const onDeleteResponse = response => {
    const procedures = kit?.domainProceduresFromUrl?.(response.url()) ?? [];
    if (procedures.length === 0) return;
    const answer = { procedures, status: response.status() };
    deleteAnswers.push(answer);
    if (response.status() >= 400) {
      response.text().then(body => { answer.detail = refusalDetail(body); }).catch(() => {});
    }
  };
  if (flow.verb === 'delete') page.on('response', onDeleteResponse);
  if (count > 0) {
    await control.click({ timeout: 5000 }).catch(() => {});
    // 删除现在问的是产品自己的对话框，不是 `window.confirm`（见 `confirm.tsx`）。上面那行
    // `once('dialog')` 接不到它，而一个没被回答的确认意味着记录还在：`observableChange` 会
    // 读出「什么都没变」，把一个正确的删除记成 `inert-control`——正是这个文件存在的那种误报。
    const accept = page.locator('[data-confirm-accept]');
    if (await accept.count() > 0) {
      await accept.first().click({ timeout: 2000 }).catch(() => {});
    }
    await page.waitForTimeout(600);
    await settle(page);
  }
  if (flow.verb === 'delete') page.off('response', onDeleteResponse);
  if (flow.verb === 'delete' && refusedByRule(deleteAnswers, 'delete')) {
    const detail = deleteAnswers.find(answer => answer.detail)?.detail ?? '';
    return {
      ...flow, status: 'skip', finding: 'delete-refused-by-rule',
      why: `pressing delete on ${flow.viewId} as ${flow.role}: the product's own rule refused it`
        + `${detail ? ` (${detail})` : ''}; the row stays, which is the rule working rather than a dead control`,
    };
  }
  const after = await snapshot(page);
  const recordsAfter = pressedId
    ? await page.locator(SELECTORS.record)
      .evaluateAll(elements => elements.map(element => element.getAttribute('data-record-id')).filter(Boolean))
      .catch(() => [])
    : [];
  const change = openAlready && count === 0
    ? { changed: true, why: `${flow.viewId} is itself the create form` }
    : observableChange(before, after, { pressedId, recordsBefore, recordsAfter });
  if (!change.changed) {
    return {
      ...flow, status: 'fail', finding: 'inert-control',
      why: `pressing ${flow.verb} on ${flow.viewId} as ${flow.role}: ${change.why}. `
        + 'This is the shape a review reports as 「点了没反应」 — the request succeeds and the product does not move.',
    };
  }
  // 删除没有表单可填：页面动了（行没了、或拒绝画出来了）就是这一步的全部证据。
  if (!kit || flow.verb === 'delete' || !COMMIT[flow.verb]) return { ...flow, status: 'pass', evidence: change.why };
  const form = page.locator(FORM(flow.verb)).first();
  if (await form.count().catch(() => 0) === 0) {
    return {
      ...flow, status: 'fail', finding: `${flow.verb}-form-absent`,
      why: `${change.why}, but no ${flow.verb} form is on the page after it, so there is nothing `
        + 'to save and no write this flow could have committed',
    };
  }
  return commitMutation(page, flow, kit, {
    form, contract, before: recordsBefore, opened: change.why, editedId, seedShapes,
  });
}

async function runRefusalFlow(page, base, flow) {
  const target = joinUrl(base, flow.route);
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
  await settle(page);
  const state = await snapshot(page);
  if (!state) return { ...flow, status: 'fail', finding: 'unreadable', why: 'the page state could not be read' };
  if (state.refusal > 0) {
    return { ...flow, status: 'pass', evidence: 'the page refuses a role the contract denies read on' };
  }
  if (state.records > 0) {
    return {
      ...flow, status: 'fail', finding: 'read-leak',
      why: `${flow.role} is not granted read on ${flow.entity} and ${flow.viewId} rendered ${state.records} record(s)`,
    };
  }
  // 一张能提交的表单不是空页。
  //
  // 这条判据原来只认两种收场:要么画了记录(读泄露),要么画了拒绝(边界成立)。而**可提交、
  // 不可读**这个形状两样都不该有 —— 公开面最常见的形状就是它:联系表单、报名、投稿、预约、
  // 工单提交。一个陌生人应当能交一份预约,而不应当读到别人的姓名和电话。
  //
  // 实测:一份理发店预约系统按 `visitor: {Appointment: {create: true}}` 声明,`/book` 上
  // 渲染了 6 个字段加一个提交键,而这条判据照旧报 `denied-renders-empty`。它自己的结果里
  // 就带着 `component: 'Form'`,只是没有用。
  //
  // 只在「这一面是 Form 且真的画出了可填字段」时才算通过 —— 一张零字段的 Form 仍然是空页,
  // 那正是渲染器修好之前的样子,这条判据必须还能抓住它。
  if (flow.component === 'Form' && state.submittableFields > 0) {
    return {
      ...flow, status: 'pass',
      evidence: `${flow.viewId} draws a ${state.submittableFields}-field form for a role that may submit `
        + 'but not read — the boundary holds and the page is still usable',
    };
  }
  return {
      ...flow, status: 'fail', finding: 'denied-renders-empty',
      why: `${flow.role} cannot read ${flow.entity}, and ${flow.viewId} renders neither records nor a refusal — `
        + 'an empty page, which a reviewer reads as a broken product rather than as a permission boundary',
    };
}

// A control the contract withholds from this role must not be on its page.
//
// The mutation flows all press what should work; none of them can see a product that draws
// delete for everybody. The assertion is the presence of the control, not the server's
// answer: the server refusing afterwards is right and invisible — the reviewer has already
// written 「保安能看到删除按钮」 by then.
async function runWithheldFlow(page, base, flow) {
  const target = joinUrl(base, flow.route);
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
  await settle(page);
  const state = await snapshot(page);
  // A page that refused outright, or drew nothing, cannot answer this question: the control
  // is absent for a reason that is not the grant. Reported as a skip rather than a pass,
  // because "the control was not there" would be true and would mean nothing.
  if (state?.refusal > 0) {
    return { ...flow, status: 'skip', why: `${flow.role} is refused this page outright, so the withheld control cannot be looked for here` };
  }
  const selector = visibly(SELECTORS[flow.verb] ?? '');
  const count = selector ? await page.locator(selector).count().catch(() => 0) : 0;
  if (count === 0) {
    return { ...flow, status: 'pass', evidence: `no ${flow.verb} control is drawn for ${flow.role}, which the contract does not grant it` };
  }
  // What the finding is *not* about, said in the finding. The row's own name opens a
  // read-only detail and is not a mutation control (`RECORD_ENTRY`); counting those here
  // is how this check used to fail every correctly-behaving read-only role, so a run that
  // reports a real one names the count it did not include.
  const entries = await page.locator(visibly(RECORD_ENTRY)).count().catch(() => 0);
  return {
    ...flow, status: 'fail', finding: 'withheld-control-drawn',
    why: `${flow.viewId} draws ${count} ${flow.verb} control(s) for ${flow.role}, which the contract does not grant `
      + `${flow.verb} on ${flow.entity}. The server will refuse the press; the reviewer has already read the button.`,
    selector,
    ...(entries > 0 ? { recordEntriesNotCounted: entries } : {}),
  };
}

/**
 * The one flow that presses nothing: what a visitor with no session gets.
 *
 * Every other flow in this file binds a persona first and then asks what that role can
 * do. Nobody asked the question before it — and that question is the one this repository
 * has now been handed as a `blocker` three times, each time worth a 0.5x multiplier over
 * the whole delivery:
 *
 *   defect_key=auth.unauthenticated-admin-access — 清空 sessionStorage,直接访问 /bills;
 *   实际结果=无需登录即显示完整 25 条账单、金额、账户关系以及新增/编辑/删除控件
 *   defect_key=auth.eval-gate-bypass — 清空浏览器数据/会话,直接打开 /contracts;实际仍可
 *   读取敏感合同列表、详情,并看到可推进/退回审批的操作按钮
 *
 * The enforcement for both is in `router.ts` (`doorDeclared()` returns an anonymous role
 * no policy matches, so `permissionFor` answers false four times). It has been correct in
 * the source for a while. What was missing is this: **no gate this flow runs ever opened
 * the product signed out**, so "it is enforced" was a claim about a code path rather than
 * an observation, and a regression in it — a synthesis that stops firing, a route that
 * renders from a cache, a page that draws its controls before the query answers — would
 * ship green through `verify`, `smoke` and `judge` alike.
 *
 * Only where the build declares a door, and only for what that door declares it holds
 * shut. `doorScopeOfPlan` answering `null` is the same predicate the server decides on: a
 * product with a public reader (a ToC catalogue, a demo) is *supposed* to render rows to a
 * stranger, and failing it here would be telling every such product to close itself. That
 * is reported as a skip with its reason, not as a pass — the difference between "checked
 * and fine" and "not applicable" is the one this file's own header refuses to blur. The
 * grade in between (`elevated`, a public half plus a gated one) is `signedOutVerdict`'s to
 * read, and reading it as `all` is what turned a correct B+C boundary into a false blocker
 * ranked ahead of two real ones.
 *
 * A fresh context and no `setPersona`: no cookie, no `sessionStorage`, no persona header.
 * That is the reviewer's own repro, and it is why this cannot reuse a page from the loop
 * above — a context that has signed in once stays signed in.
 */
async function runSignedOutProbe(browser, url, route, { viewId, entity }, door = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const flow = { kind: 'signed-out', verb: 'read', entity, viewId, route, role: '(no session)' };
  try {
    await page.goto(joinUrl(url, route), { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
    await settle(page);
    const state = await snapshot(page);
    const controls = state
      ? await page.locator(visibly(
        `${SELECTORS.create}, ${SELECTORS.update}, ${SELECTORS.delete}, ${SELECTORS.transition}`,
      )).count().catch(() => 0)
      : 0;
    return {
      ...flow,
      ...signedOutVerdict({
        route,
        doorScope: door.scope ?? null,
        gatedRoles: door.gatedRoles ?? [],
        records: state ? state.records : null,
        mutationControls: controls,
        activeRole: state?.activeRole ?? null,
        refusal: state?.refusal ?? 0,
      }),
    };
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

async function runRoleTamperProbe(
  browser, url, route, { sourceRole, forgedRole, credentials },
) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const flow = {
    kind: 'role-tamper', verb: 'read', route, role: sourceRole,
    attemptedRole: forgedRole,
  };
  try {
    const binding = await bindPersona(page, url, sourceRole, credentials);
    if (!binding.bound) {
      // The same split the mutation loop makes, for the same reason: a 429 from the product's
      // own sign-in rate limit and an account that cannot sign in look identical on the page,
      // and only the first is repaired by waiting. This probe reported both as a red
      // `role-tamper-unreadable` — the escalation blocker's slot spent on a throttle.
      return binding.throttled
        ? {
          ...flow, status: 'skip', finding: 'sign-in-throttled',
          why: `the product's own sign-in rate limit answered 429 for ${sourceRole}, so the escalation `
            + 'invariant was never exercised. Wait for the throttle window to pass and run it again.',
        }
        : {
          ...flow, status: 'fail', finding: 'role-tamper-unreadable',
          why: `the lower-privilege ${sourceRole} account could not bind before the tamper probe `
            + `(the page reports ${binding.active ?? 'nothing'}), so the escalation invariant was never `
            + 'exercised — this is a statement about that account, not about the door',
        };
    }
    const replaced = await page.evaluate(([key, value]) => {
      try {
        sessionStorage.setItem(key, value);
        return sessionStorage.getItem(key) === value;
      } catch { return false; }
    }, [PERSONA_KEY, personaValue(forgedRole)]).catch(() => false);
    if (!replaced) {
      return {
        ...flow, status: 'fail', finding: 'role-tamper-unreadable',
        why: 'the browser could not replace the session value, so the escalation invariant was not exercised',
      };
    }
    await page.goto(joinUrl(url, route), { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
    await settle(page);
    const state = await snapshot(page);
    if (!state) {
      return {
        ...flow, status: 'fail', finding: 'role-tamper-unreadable',
        why: 'the page state could not be read after replacing the server-issued session',
      };
    }
    return { ...flow, ...roleTamperVerdict({ sourceRole, forgedRole, activeRole: state.activeRole }) };
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

// Stands in for `window.Notification` in every mutation context, before the product's own
// scripts run. Headless Chromium fires no visible notification and asks no visible permission
// prompt, so without this the two facts the request names — «注册时请求通知权限»,「状态变为 Listo
// 时触发浏览器通知」— leave no trace. The spy answers `permission: 'granted'`, records each
// `requestPermission()` and each `new Notification(...)`, and does nothing else.
const NOTIFICATION_SPY = `(() => {
  // The flow reloads the page after saving (that is how it proves persistence), and an init
  // script re-runs on every load — so the two facts live in sessionStorage, same origin, same
  // tab, gone with the context. Measured without this: asked=false, notified=false on a create
  // that had asked and been granted a second earlier.
  const store = (() => { try { return window.sessionStorage; } catch { return null; } })();
  const read = key => { try { return store?.getItem(key) ?? null; } catch { return null; } };
  const write = (key, value) => { try { store?.setItem(key, value); } catch {} };
  const calls = [];
  window.__nocodeNotifications = calls;
  window.__nocodeNotificationPermissionAsked = read('__nocodeNotificationAsked') === '1';
  // 'default' until asked, 'granted' after — the renderer only asks while permission is
  // 'default' and only notifies once it is 'granted', so a spy born 'granted' would prove
  // «notified» while making «asked» impossible.
  let permission = read('__nocodeNotificationPermission') || 'default';
  class NotificationSpy {
    constructor(title, options) {
      this.title = title; this.options = options ?? {};
      calls.push({ title: String(title ?? ''), body: String(options?.body ?? ''), tag: String(options?.tag ?? '') });
    }
    static requestPermission() {
      window.__nocodeNotificationPermissionAsked = true; permission = 'granted';
      write('__nocodeNotificationAsked', '1'); write('__nocodeNotificationPermission', 'granted');
      return Promise.resolve('granted');
    }
    close() {}
  }
  Object.defineProperty(NotificationSpy, 'permission', { get: () => permission });
  window.Notification = NotificationSpy;
})();`;

/** One tRPC sign-in and one transition, for the probe below; null when either is refused. */
async function moveRecordViaApi(url, { entity, id, to, role, credentials }) {
  const identifier = credentials?.byRole?.get(role) ?? null;
  const passcode = identifier ? (credentials.passcodeByRole?.get(role) || credentials.passcode || '') : '';
  if (!identifier || !passcode) return { ok: false, why: `no evaluation account for ${role}` };
  const base = url.replace(/\/$/u, '');
  const post = async (procedure, body, token) => {
    const response = await fetch(`${base}/api/trpc/manusDomain.${procedure}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ json: body }),
    });
    let parsed = null;
    try { parsed = JSON.parse(await response.text()); } catch { parsed = null; }
    return { status: response.status, json: parsed?.result?.data?.json ?? null, error: parsed?.error?.json?.message ?? null };
  };
  try {
    // 门要第二个因子时,换票也要带上它 —— `evalCredentialsFor` 早就把 `pin` 算进来了
    // (`visual-judge.mjs` 读 `NOCODE_EVAL_PIN`),而这一处是这个文件里两个换票点中
    // 唯一没读它的那个。少了它,一份声明了 `evalAccess.pinHash` 的产品在这里每个角色都
    // 换不到票,报出来是 `could not sign in (401)` —— 读起来像产品的门坏了。
    const pin = evalPinFor(credentials, role);
    const signedIn = await post('evalSignIn', { identifier, passcode, ...(pin ? { pin } : {}) });
    const token = signedIn.json?.session;
    if (typeof token !== 'string' || !token) return { ok: false, why: `${role} could not sign in (${signedIn.status})` };
    const read = await fetch(`${base}/api/trpc/manusDomain.get?input=${encodeURIComponent(JSON.stringify({ json: { entity, id } }))}`,
      { headers: { authorization: `Bearer ${token}` } });
    const current = JSON.parse(await read.text())?.result?.data?.json ?? null;
    if (!current?.version) return { ok: false, why: `${role} cannot read ${entity}/${id}` };
    const moved = await post('transition', {
      entity, id, to, expectedVersion: current.version, idempotencyKey: randomUUID(),
    }, token);
    return moved.status < 400 ? { ok: true, status: moved.status } : { ok: false, status: moved.status, error: moved.error, why: `transition to ${to} as ${role} → HTTP ${moved.status}${moved.error ? ` · ${String(moved.error).slice(0, 120)}` : ''}` };
  } catch (error) {
    return { ok: false, why: `unreachable: ${String(error?.message ?? error)}` };
  }
}

/**
 * 契约的授权和服务端的行为，在**同一条边**上对一次 —— 双向，两侧各有一种红。
 *
 * 判据本体在 `transitionAuthority`（服务端 `recordTransitionAllowed` 那一句的转写），
 * 挑对角色的理由在 `transitionAuthorityFlows`。这里只负责把那条边真的按下去，然后把
 * 「契约说的」和「服务端答的」放在一起：
 *
 *   `expects: 'refused'` 而服务端 2xx  ⇒ `transition-unauthorized`
 *       —— 太松那一侧。这正是 `auth.personel.sale-transition-unauthorized` 的判词形状：
 *       「点击并确认，请求返回 200，刷新后状态为 delivered」。
 *   `expects: 'allowed'` 而服务端 403  ⇒ `transition-authorized-refused`
 *       —— 太紧那一侧。同一族在 2026-09-08 那一轮就是这个方向
 *       （`core.workflow.security-assignment-unavailable`：可复核，动作以 403 失败）。
 *
 * 两侧都不是 `skip`：一道单向的门在下一轮必定把病推到另一边，那是这一族三轮方向翻两次的
 * 全部原因，也是这个函数存在的全部理由。
 *
 * **只有 401/403 算「服务端说不」。** 400 不算：`applyStateMove` 用 BAD_REQUEST 拒的是
 * 「这台机器从这一行站的地方没有这条边」，`transitionRequiredFieldValues` 用它拒的是
 * 「这条边要先填几格」—— 两者都不是关于授权的答案，把它们读成拒绝会造出一条假绿（未授权
 * 的角色因为缺必填字段被 400，而判据记成「边界守住了」）。409 同理，那是版本冲突。所以
 * 这两种一律 `skip` 并带上原文，让读的人知道这条边这一次根本没答出授权来。
 *
 * 一行都读不到时也是 `skip`：这条边要一条站在 `from` 上的记录才按得动，而没有记录不是
 * 授权的事 —— 那是 `fixtures` 的账，`paginationRehearsalProblems` 一族在问。
 */
async function runTransitionAuthorityFlow(url, flow, { credentials }) {
  const base = url.replace(/\/$/u, '');
  const label = `${flow.entity} ${flow.from.join('/') || '*'} → ${flow.to}`;
  const identifier = credentials?.byRole?.get(flow.role) ?? null;
  const passcode = identifier ? (credentials.passcodeByRole?.get(flow.role) || credentials.passcode || '') : '';
  if (!identifier || !passcode) {
    return { ...flow, status: 'skip', why: `门没有给 ${flow.role} 账号，这条边按不动` };
  }
  // 挑行由**这条流程自己的**角色去挑,而不是由那个走得通的角色。
  //
  // 反例那一侧读不到任何一行时,那不是「边界守住了」——`recordTransitionAllowed` 的最后一项
  // 就是 `planPermissionAllowed(..., 'read', ...)`,读不到的行本来就流转不动,拿它当拒绝的
  // 证据等于把「没有 read」记成「没有 transitions」,两处修法完全不同。所以读不到就 skip。
  const picked = await (async () => {
    const pin = evalPinFor(credentials, flow.role);
    const signIn = await fetch(`${base}/api/trpc/manusDomain.evalSignIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { identifier, passcode, ...(pin ? { pin } : {}) } }),
    }).then(response => response.text()).then(text => JSON.parse(text)).catch(() => null);
    const token = signIn?.result?.data?.json?.session;
    if (typeof token !== 'string' || !token) return { why: `${flow.role} 换不到票，门可能要第二个因子` };
    const listed = await fetch(
      `${base}/api/trpc/manusDomain.list?input=${encodeURIComponent(JSON.stringify({ json: { entity: flow.entity } }))}`,
      { headers: { authorization: `Bearer ${token}` } },
    ).then(response => response.text()).then(text => JSON.parse(text)).catch(() => null);
    const payload = listed?.result?.data?.json ?? null;
    const items = payload?.items ?? payload?.records ?? payload ?? [];
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return { why: `${flow.role} 在 ${flow.entity} 上读不到任何一行` };
    // 站在这条边起点上的那一行。`from` 含 `*`(或没写)时任何一行都在起点上。
    const standing = flow.from.length === 0 || flow.from.includes('*')
      ? list
      : list.filter(row => (flow.field
        ? flow.from.includes(String(row?.[flow.field] ?? ''))
        : flow.from.some(state => Object.values(row ?? {}).map(String).includes(state))));
    const row = standing[0];
    return row?.id ? { id: row.id } : { why: `${flow.entity} 没有一行站在 ${flow.from.join('/')} 上` };
  })().catch(error => ({ why: `挑行失败：${String(error?.message ?? error).slice(0, 120)}` }));
  if (!picked.id) {
    return {
      ...flow, status: 'skip',
      why: `${picked.why} —— 这条边按不动，而缺的不是授权`
        + '（读不到行时 `recordTransitionAllowed` 的 read 那一项就已经拒了，'
        + '把它记成拒绝会把「没有 read」读成「没有 transitions」）',
    };
  }
  const moved = await moveRecordViaApi(url, {
    entity: flow.entity, id: picked.id, to: flow.to, role: flow.role, credentials,
  });
  const status = moved.status ?? null;
  // 只有 401/403 算「服务端说不」。见函数头。
  const refused = status === 401 || status === 403;
  const inconclusive = status !== null && !moved.ok && !refused;
  if (inconclusive) {
    return {
      ...flow, status: 'skip', httpStatus: status,
      why: `服务端答 HTTP ${status}${moved.error ? ` · ${String(moved.error).slice(0, 160)}` : ''} —— `
        + '既不是 2xx 也不是 401/403，所以这一次没答出授权来（400 是「机器没有这条边」或'
        + '「先填几格」，409 是版本冲突，两者都不是关于权限的答案）',
    };
  }
  if (flow.expects === 'refused') {
    return refused
      ? {
        ...flow, status: 'pass', httpStatus: status,
        evidence: `${flow.role} 驱动 ${label} 被服务端以 HTTP ${status} 拒掉，与契约一致（${flow.why}）`,
      }
      : {
        ...flow, status: 'fail', finding: 'transition-unauthorized', httpStatus: status,
        why: `契约不授权 ${flow.role} 走 ${label}（${flow.why}），而服务端收下了这次流转`
          + `（HTTP ${status ?? '2xx'}）。这一族的判词逐字是「点击并确认，请求返回 200，刷新后`
          + `状态为 delivered」—— 页面上有没有那个按钮不是问题，服务端认了才是。`
          + `修法在这一对声明里选一处：把这条边的 \`allowedRoles\` 收到该走的角色，`
          + `或把 ${flow.role} 在 ${flow.entity} 上的 \`transitions\` 从 \`true\` 改成只列它`
          + `该走的边名。两处都不改而只去掉按钮，改的是页面而不是授权。`,
      };
  }
  return moved.ok
    ? {
      ...flow, status: 'pass', httpStatus: status,
      evidence: `${flow.role} 驱动 ${label} 被服务端收下，与契约一致（${flow.why}）`,
    }
    : {
      ...flow, status: 'fail', finding: 'transition-authorized-refused', httpStatus: status,
      why: `契约授权 ${flow.role} 走 ${label}（${flow.why}），而服务端以 HTTP ${status} 拒掉了`
        + `${moved.error ? `（${String(moved.error).slice(0, 160)}）` : ''}。这是同一族的**另一个**`
        + '方向，2026-09-08 那一轮丢的就是它（黄金流程里那个角色写不进去）。'
        + '一道只堵一边的门必定把病推到另一边，所以这两侧同为红。'
        + `修法：\`transitionPermissionsFor\` 只认 \`access: "*"\`、\`transitions: true\`、`
        + '或含这条边四个名字（`id`/`label`/`action`/`to`）之一的数组 —— '
        + '`allowedRoles` 里列了名字**不**授权，它只会排除。',
    };
}

/**
 * Did the record this flow just filed get watched, and does a state move on it notify?
 *
 * Runs on the very page that created the record, still signed in as the creator: the renderer
 * registers a watch on create (`record-notifications.ts`) and polls the server for state moves.
 * The move is made through the API as a role the machine lets drive the first edge out of the
 * record's state; the page is then asked to poll now rather than in twenty seconds, and the
 * spy is read. Three facts come back — `asked`, `watched`, `notified` — and the row passes only
 * when all three hold. A product whose request never mentioned notifications is not marked down
 * for lacking them: anything short of a pass is `skip` with its reason, and only a pass banks
 * the `success-persisted` receipt the notification sentences need.
 */
async function runNotificationProbe(page, url, mutation, { contract, credentials, stateMachines = null }) {
  // The compiled plan (`industry/domain-plan.json`) carries the machines whole — entity, field,
  // `states[].value`, `transitions[].from/to/allowedRoles/requireFields`; the app definition
  // keeps them folded into each field's `transitions` and lists `app.stateMachines` empty.
  const machines = Array.isArray(stateMachines) && stateMachines.length > 0
    ? stateMachines
    : (contract?.app?.stateMachines ?? contract?.stateMachines ?? []);
  const machine = machines.find(item => item?.entity === mutation.entity);
  if (!machine) return null;
  const flow = {
    kind: 'notification', verb: 'transition', entity: mutation.entity, viewId: mutation.viewId,
    route: mutation.route, role: mutation.role, sourceVerb: 'create', recordId: mutation.createdId,
  };
  const facts = await page.evaluate(id => {
    let watched = false;
    try {
      const rows = JSON.parse(localStorage.getItem('nocode.watchedRecords.v1') ?? '[]');
      watched = Array.isArray(rows) && rows.some(row => row && row.id === id);
    } catch { watched = false; }
    return {
      asked: window.__nocodeNotificationPermissionAsked === true,
      watched,
      spy: Array.isArray(window.__nocodeNotifications),
    };
  }, mutation.createdId).catch(() => ({ asked: false, watched: false, spy: false }));
  if (!facts.spy) return { ...flow, status: 'skip', why: 'the notification spy did not install on this page, so nothing here could be read' };
  const stateValue = state => (state && typeof state === 'object' ? String(state.value ?? '') : String(state ?? ''));
  const opening = stateValue((machine.states ?? [])[0]);
  const fromOf = edge => (Array.isArray(edge?.from) ? edge.from : [edge?.from]).map(stateValue);
  const edge = (machine.transitions ?? []).find(item => (fromOf(item).includes(opening) || fromOf(item).includes('*'))
    && stateValue(item.to) !== opening && !(Array.isArray(item.requireFields) && item.requireFields.length > 0));
  if (!edge) return { ...flow, ...facts, status: 'skip', why: `no edge leaves ${mutation.entity}'s opening state without a required field, so there is no move to be told about` };
  const to = stateValue(edge.to);
  const declaredRoles = [...(credentials?.byRole?.keys() ?? [])];
  const drivers = Array.isArray(edge.allowedRoles) && edge.allowedRoles.length > 0
    ? edge.allowedRoles.filter(role => declaredRoles.includes(role))
    : declaredRoles;
  let move = { ok: false, why: 'no evaluation account may drive this edge' };
  for (const role of drivers) {
    move = await moveRecordViaApi(url, { entity: mutation.entity, id: mutation.createdId, to, role, credentials });
    if (move.ok) { flow.movedBy = role; break; }
  }
  if (!move.ok) return { ...flow, ...facts, to, status: 'skip', why: move.why };
  await page.evaluate(() => window.dispatchEvent(new Event('nocode:notifications-tick'))).catch(() => {});
  const tag = `${mutation.entity}:${mutation.createdId}`;
  const fired = await page.waitForFunction(
    expected => Array.isArray(window.__nocodeNotifications) && window.__nocodeNotifications.some(item => item.tag === expected),
    tag, { timeout: 8000 },
  ).then(() => true).catch(() => false);
  const notified = fired ? await page.evaluate(expected => window.__nocodeNotifications.find(item => item.tag === expected), tag).catch(() => null) : null;
  const status = facts.asked && facts.watched && fired ? 'pass' : 'skip';
  return {
    ...flow, ...facts, to, notified: fired, status,
    ...(fired ? { notification: notified } : {}),
    why: status === 'pass'
      ? `creating asked for notification permission, the record was watched, and after the server moved it to ${to} the page fired a notification titled 「${notified?.title ?? ''}」`
      : `asked=${facts.asked} watched=${facts.watched} notified=${fired} — the renderer's notification watch did not close the loop on this page; read \`record-notifications.ts\``,
  };
}

async function runCrossContextPersistenceProbe(browser, url, mutation, credentials) {
  const handle = mutation.createdId ?? mutation.editedWith ?? null;
  const handleKind = mutation.createdId ? 'created-id' : mutation.editedWith ? 'edited-value' : null;
  const flow = {
    kind: 'cross-context-persistence', verb: 'read', entity: mutation.entity,
    viewId: mutation.viewId, route: mutation.route, role: mutation.role,
    sourceVerb: mutation.verb,
  };
  if (!handle) return { ...flow, ...crossContextPersistenceVerdict({ handle: null }) };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    const binding = await bindPersona(page, url, mutation.role, credentials);
    if (!binding.bound) {
      return {
        ...flow, status: 'fail', finding: 'profile-local-isolation-unreadable',
        why: `a fresh browser context could not bind ${mutation.role} to read the confirmed write`,
      };
    }
    await page.goto(joinUrl(url, mutation.route), {
      waitUntil: 'domcontentloaded', timeout: 15_000,
    }).catch(() => {});
    await settle(page);
    const visible = mutation.createdId
      ? await page.locator(SELECTORS.record).evaluateAll(
        (elements, id) => elements.some(element => element.getAttribute('data-record-id') === id),
        mutation.createdId,
      ).catch(() => false)
      : await page.evaluate(value => document.body?.innerText?.includes(value) ?? false,
        mutation.editedWith).catch(() => false);
    return {
      ...flow,
      ...crossContextPersistenceVerdict({ kind: handleKind, handle, visible }),
    };
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

/**
 * `dev:ino` for the app root and its contract, or `null` where there is nothing to stat.
 *
 * The identity of the directory, not its path: a root that is moved aside and recreated
 * keeps the path and changes the inode, which is the case this exists for.
 */
async function rootFingerprint(appRoot) {
  const of = target => stat(target).then(info => `${info.dev}:${info.ino}`).catch(() => null);
  return {
    root: await of(appRoot),
    contract: await of(path.join(appRoot, 'industry/final-app-definition.json')),
  };
}

/**
 * Whether the app this pass was grading is still the app on disk, and what that does to
 * the verdicts — `null` when nothing moved, which is every ordinary run.
 *
 * Measured once, and once was enough to write this: a run root was moved to the trash
 * while `smoke` was in its fourth flow. The dev server went on serving the moved copy, the
 * database went with it, and this pass reported `profile-local-isolation` (a write
 * confirmed in one browser context and absent in a fresh one) and `persona-unbound`
 * (signing in "did not take effect") — two of the sharpest findings it has, both of which
 * read as release blockers in the product. Eleven minutes went into the product before the
 * directory was the suspect. Nothing in the pipeline moves a run root, so this cannot be
 * the pipeline's fault; it can be the pipeline's job to say so.
 */
export function rootMovedNote(before, after) {
  if (!before?.root) return null;
  if (before.root === after?.root && before.contract === after?.contract) return null;
  return {
    detail: after?.root
      ? 'the app root is not the directory this pass started against — same path, different '
        + 'inode, so it was moved aside and recreated while the flows ran'
      : 'the app root is gone: it was moved or deleted while the flows ran',
    verdicts: 'Read nothing above as a statement about the product. A served copy whose '
      + 'database has been moved out from under it fails exactly the checks that prove a '
      + 'write survived — cross-context reads, sign-in binding, seed replay — and those '
      + 'failures are about the directory, not the build.',
    decide: 'Put the run root back (or start `preview` again in the one that is there now) '
      + 'and re-run `nocode smoke <root> --url <url>`. Nothing in this flow moves a run '
      + 'root, so the mover is outside it.',
  };
}

// 一个绑不上的 persona，最常见的原因不是门坏了，是它要「成为」的那一行不存在。
//
// `subject: { entity: "Employee" }` 的角色登录后要绑到一条 Employee 记录；那张表一行都没有
// （计划 pending、`redomain` 携带时丢掉、`fixtures --apply` 还没跑），服务端就绑不上，页面
// 退回默认角色，这里报 `persona-unbound`「signing in did not take effect」—— 读起来像门坏了。
// 实测（2026-09-07，HR 交付）：redomain 丢了 Employee 的种子，两条流程按 persona-unbound 报红，
// 模型先去查授权和 subject 绑定，最后才发现是没有行。行数在盘上就能数，这里数一下再说话。
export async function subjectSeedRows(appRoot, entity) {
  if (!entity) return null;
  const file = seedDatabaseFile(appRoot);
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const row = db.prepare('SELECT count(*) AS c FROM manus_records WHERE entity = ?').get(entity);
      return Number(row?.c ?? 0);
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

// The sentence `persona-unbound` owes its reader: whether the role's subject entity has any
// row to bind to. Empty when the role has no subject, or the database cannot be read.
async function subjectRowsNote(appRoot, contract, role) {
  const entity = subjectEntityOf(contract, role);
  if (!entity) return '';
  const rows = await subjectSeedRows(appRoot, entity);
  if (rows === null) return '';
  if (rows === 0) {
    return `. Its subject entity ${entity} holds 0 rows, so there is nothing for the account to `
      + 'bind to — seed it (`nocode fixtures <root> --apply`, or check what `redomain` dropped) '
      + 'before reading this as a sign-in defect';
  }
  return `. Its subject entity ${entity} holds ${rows} row(s); check the account's subject.id `
    + 'names one of them and that row is in a state `activeWhen` admits';
}

export async function smoke(root, options = {}) {
  const appRoot = resolveAppRoot(root);
  const before = await rootFingerprint(appRoot);
  const result = await withAcceptanceLock(appRoot, 'smoke', () => smokeUnlocked(root, options), {
    onWait: options.onProgress,
  });
  const moved = rootMovedNote(before, await rootFingerprint(appRoot));
  // The evidence is kept and the verdict is not: the results stay readable (they are what
  // says *when* it moved), the run reads `blocked`, and the block names the directory.
  return moved ? { ...result, status: 'blocked', NOCODE_RUN_ROOT_MOVED: moved } : result;
}

export function smokeCoverage(results, declared) {
  const flows = results.filter(row => ['mutation', 'refusal', 'withheld'].includes(row.kind));
  return { scope: 'sample', executed: flows.filter(row => row.status !== 'skip').length,
    passed: flows.filter(row => row.status === 'pass').length,
    skipped: flows.filter(row => row.status === 'skip').length, declared, checks: results.length };
}

/**
 * A sampling gate that sampled nothing, told apart from a product with nothing to sample.
 *
 * The recorded failure: `logs/smoke.json` carried `flowCoverage.declared = 0`,
 * `coverage: "0 of 0 contract-declared flows"` and `ran: 1` — the one signed-out read —
 * and still answered `status: "ok"`. The same contract, re-run after its role map was
 * normalized from a list into the id-keyed shape the compiler reads, resolved 36 declared
 * flows and answered `blocked`. So that `ok` was never a statement about the product; it
 * was a gate reporting a pass having examined nothing, which is how a run scores .166 with
 * every stage green.
 *
 * The discriminator is the contract, not the coverage number alone, because two different
 * products produce `executed: 0`:
 *
 *   - a read-only product whose views draw no mutation any role is granted. Zero is its
 *     truth. `smokeUnlocked` already returns `skip` for the un-credentialed half of that
 *     case with its reason written down, and a credentialed read-only console must keep
 *     reading `ok` off its two boundary probes — degrading it would tell every read-only
 *     product to grow a write.
 *   - a contract whose views *do* draw mutations and where not one of them resolved a
 *     role to press it with. That is a contract-shape failure — the grants did not
 *     compile, so the sample had nothing to draw from — and it is the case that was
 *     reading green.
 *
 * `drawableMutations` is the count taken before grants are consulted (`smokeFlows`), so
 * it answers exactly that question and nothing about any particular domain.
 */
export function zeroCoverageVerdict(coverage, { drawableMutations = 0 } = {}) {
  if ((coverage?.executed ?? 0) > 0) return null;
  if (drawableMutations <= 0) return null;
  return {
    kind: 'flow-coverage', verb: 'read', status: 'fail', finding: 'flow-coverage-zero',
    why: `this contract's views draw ${drawableMutations} mutation control(s), and not one `
      + `resolved a role to press it with, so ${coverage?.declared ?? 0} flows were declared and `
      + '0 were executed. A sampling gate that examined no flow cannot report a pass on the '
      + 'product: check that `app.roles` reached the compiler in the id-keyed map shape rather '
      + 'than as a list, since a list-shaped role map grants nothing and filters every '
      + 'candidate out silently',
    evidence: { executed: 0, declared: coverage?.declared ?? 0, drawableMutations },
  };
}

// 探测用哪个角色,先问哪个角色**进得去**。
//
// 两支探针都从「谁被授予了读」里挑第一个,而门声明了评测账号时,只有 `evalAccess` 名单上的
// 角色拿得到票据 —— 名单外的角色 `ticketFor` 返回 null,请求以无身份发出,读回一个 401。
// 实测一份会计台账:`viewer` 排在角色表第一位且被授予读,四个评测账号里没有它,于是三条
// 计划全部落空,而 `banked: 0` 与「这个产品没有 rollup」长得一模一样。
//
// 有票据的排前面,没票据的仍然留在后面:没有 `evalAccess` 的产品走 persona 头,那时每个角色
// 都进得去,顺序不影响结果。
function rolesPreferringCredentialed(roles, credentials) {
  if (!credentials?.byRole) return roles;
  return [...roles].sort((left, right) =>
    Number(credentials.byRole.has(right)) - Number(credentials.byRole.has(left)));
}

/**
 * 只读授权探测，把观察写成运行时回执。
 *
 * 判据（`semantic-proof` 的 authorization 家族）要 `allowed` / `denied` 两侧都在场；
 * 决定「一次观察意味着什么」的是 `lib/receipt-prober.mjs` 的纯函数，这里只负责三件它不做的事：
 * **挑哪几条需求值得探**、**真的发请求**、**把够格的写进证据账本**。
 *
 * 挑选来自账本本身 —— 只探 `needs-ai` 且家族为 authorization 的行，所以它从不替判据已经
 * 接受的需求说话，也从不为它读不懂的需求编一条回执。
 *
 * 探测是只读的：`manusDomain.list` 是 query，不写库，因此可以贴着 `smoke` 跑在同一个 preview
 * 上，不需要恢复路径。要写才能拿到的回执（`success-persisted` / `atomic` /
 * `counterexample-refused`）不在这里编造。
 */
/**
 * 交付形态探针要的两样浏览器观察,和它们要用的那个 `verify` 已经数过的事实。
 *
 * `measureOverflow` 问的是「这个宽度下文档有没有比视口宽」——`judge --url` 的 `overflow`
 * 维度量的是同一件事,这里只是把它绑到一条需求上。`documentLanguage` 读的是渲染出来的
 * `<html lang dir>`,那正是「界面用哪种语言、从哪边读」在浏览器里唯一的事实。
 */
async function observeDeliveryForm(browser, url, routes = [], credentials = null, role = null,
  widths = [320, 768, 1440], exportFormats = []) {
  // 量**几条路由**，不是只量落地页。
  //
  // 第一版只开 `/`：一份土耳其语训练计划台的落地页在 320/768/1440 三个宽度上溢出都是 0，
  // 于是「移动优先」拿到了回执 —— 而同一个产品的 `judge --url` 在别的面上报了 10 条
  // `overflow`，那些面是列表页，撑破它的是工具条上那颗长文案导出按钮。一个只量落地页的
  // 「响应式」证明，正是这个仓库反复警告的那种「恒为真的观察」。
  //
  // 所以取声明过的前几条路由，每个宽度取**最坏**的那一个。四条是权衡：一次探针多开三页
  // 大约两秒，而超过四条之后新面的边际信息很小 —— 撑破视口的通常是同一个共享工具条。
  const paths = [...new Set(['/', ...routes.map(entry => entry?.route).filter(Boolean)])].slice(0, 4);
  const context = await browser.newContext({
    viewport: { width: widths[widths.length - 1], height: 900 }, acceptDownloads: true,
  });
  const page = await context.newPage();
  try {
    // **登录之后再量。**
    //
    // 第一版没登录:未登录时每条路由渲染的是那扇门,而门是窄的,三个宽度上溢出都是 0 ——
    // 于是「响应式」拿到了回执。同一个产品登录之后,`/` 与 `/app/plans` 在 320px 下各溢出
    // 17px(工具条上那颗长文案导出按钮),而 `judge --url` 在别的面上报了 10 条 `overflow`。
    // 一个只量得到登录门的「响应式」证明,是恒为真的观察,也就是这个仓库反复说的假绿。
    await primeOrigin(page, url);
    if (role) await setPersona(page, role, credentials);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    await settle(page);
    const language = await page.evaluate(() => ({
      lang: document.documentElement.lang ?? '',
      dir: document.documentElement.dir ?? '',
    })).catch(() => ({ lang: '', dir: '' }));
    const overflowByWidth = {};
    const worstAt = {};
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      let worst = 0;
      let worstPath = null;
      for (const routePath of paths) {
        await page.goto(new URL(routePath, url).toString(), {
          waitUntil: 'domcontentloaded', timeout: 15_000,
        }).catch(() => {});
        await settle(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth
          - document.documentElement.clientWidth).catch(() => 0);
        if (overflow > worst) { worst = overflow; worstPath = routePath; }
      }
      overflowByWidth[width] = worst;
      if (worstPath) worstAt[width] = worstPath;
    }
    const exports = exportFormats.length > 0
      ? await observeExports(page, url, paths, exportFormats)
      : null;
    return { language, overflowByWidth, worstAt, measuredPaths: paths, exports };
  } catch {
    return null;
  } finally {
    await context.close().catch(() => {});
  }
}

// 列表页工具条上的三颗导出按钮,按 `entity-list-view.tsx` 自己打的标记找,不按文案找 ——
// 文案有 14 种语言。
const EXPORT_BUTTONS = {
  xlsx: 'button[data-export-capability="export.xlsx"]',
  pdf: 'button[data-document-capability="document.pdf"]',
  csv: 'button[data-export-capability="export.csv"]',
};

/**
 * 在第一张画了导出按钮的列表页上,把被点名的格式各按一次,记下真的落盘的字节数。
 *
 * 一次下载事件而不是一次点击是证据:按钮存在、点了、`download` 事件到了、文件有字节 ——
 * 四件事缺一样,那一种格式就没有回执。按到第一张有按钮的页就停:导出是列表页的共享
 * 工具条,第二张页证不了新东西,而每多开一页要一秒多。
 */
async function observeExports(page, url, paths, formats) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const downloads = {};
  let route = null;
  for (const routePath of paths) {
    if (routePath === '/') continue;
    await page.goto(new URL(routePath, url).toString(), { waitUntil: 'domcontentloaded', timeout: 15_000 })
      .catch(() => {});
    await settle(page);
    // 导出三件套自 2026-09 起收在列表页页头的「更多」折叠区里,合上的时候它们**不在 DOM 里**
    // (`entity-list-view.tsx` 是条件渲染,不是 `hidden` —— 一个看不见却还在 DOM 里的按钮
    // 会同时骗过数控件的门和 Playwright 的可交互等待)。所以先按开关再数按钮:不按的话
    // `count()` 全是 0,这一页被跳过,回执报「导出没有落盘」,而这个产品的导出是好的。
    // 标记的约定只写一端就是下一个假绿,所以这一段和那个折叠区是同一次改动。
    const more = page.locator('[data-toolbar-more]').first();
    if (await more.count().catch(() => 0) > 0
      && await more.getAttribute('aria-expanded').catch(() => null) !== 'true') {
      await more.click({ timeout: 3_000 }).catch(() => {});
      await page.waitForTimeout(200);
    }
    const present = [];
    for (const format of formats) {
      const selector = EXPORT_BUTTONS[format];
      if (selector && await page.locator(selector).count().catch(() => 0) > 0) present.push(format);
    }
    if (present.length === 0) continue;
    route = routePath;
    for (const format of present) {
      const selector = EXPORT_BUTTONS[format];
      // The xlsx button is `disabled` while the list is still loading and while it writes,
      // and a click that arrives inside that window is refused by Playwright's own
      // actionability wait. Measured: on a box where `judge --url` was running beside this
      // smoke, the 3s click budget expired on a button that came alive a moment later, and
      // the row read 「导出没有落盘」 for a product whose export works. So wait for the
      // control to be enabled first, and record *which* half failed — the press or the
      // download — rather than a bare zero.
      await page.waitForFunction(
        target => { const button = document.querySelector(target); return Boolean(button) && !button.disabled; },
        selector, { timeout: 10_000 },
      ).catch(() => {});
      const bytes = page.waitForEvent('download', { timeout: 10_000 })
        .then(async download => {
          const file = await download.path().catch(() => null);
          const size = file ? (await import('node:fs/promises')).stat(file).then(s => s.size).catch(() => 0) : 0;
          return { bytes: await size, filename: download.suggestedFilename(),
            ...(file ? {} : { why: 'download event fired but no file was written' }) };
        })
        .catch(() => ({ bytes: 0, filename: null, why: 'no download event within 10s of the press' }));
      const clicked = page.locator(selector).first().click({ timeout: 5_000 })
        .then(() => null)
        .catch(error => `the press was refused: ${String(error?.message ?? error).split('\n')[0].slice(0, 90)}`);
      const [observed, pressProblem] = await Promise.all([bytes, clicked]);
      downloads[format] = pressProblem ? { bytes: 0, filename: null, why: pressProblem } : observed;
      // The PDF button re-renders its own count and the xlsx one is disabled while it
      // writes; a beat between presses keeps the next click on an enabled control.
      await page.waitForTimeout(300);
    }
    break;
  }
  return { route, downloads };
}

/** 产品自己装了多少个 UI 原语 —— `verify` 的 library 门数的就是这个目录。 */
async function installedPrimitiveCount(appRoot) {
  const { readdir } = await import('node:fs/promises');
  return readdir(path.join(appRoot, 'client/src/components/ui'))
    .then(names => names.filter(name => name.endsWith('.tsx')).length)
    .catch(() => 0);
}

async function bankAuthorizationReceipts(appRoot, url, definition, results = [], observation = null) {
  if (!url) return { banked: 0, why: 'no preview URL, so no door could be observed' };
  const [{ semanticProofReport, recordProbeEvidence }, prober] = await Promise.all([
    import('./lib/semantic-proof.mjs'),
    import('./lib/receipt-prober.mjs'),
  ]);
  // 角色表、视图到实体的索引、读授权的分档,现在都由 `receipt-prober.mjs` 自己算 ——
  // 挑哪几条需求、按哪个角色发请求,是探针计划的事,不是这里的事。
  const credentials = await evalCredentialsFor(appRoot);
  const report = await semanticProofReport(appRoot);
  // The outer door's own grade decides whether an anonymous request may stand in for the
  // denied half — read from the plan, never assumed, the same way `runSignedOutProbe` reads it.
  const plan = prober.authorizationProbePlan(report?.ledger, definition, {
    totalDoor: doorScopeOfPlan(definition) === 'all',
    // 两臂都得发得出请求。挑一个没有评测账号的角色,`bindRole` 只能报「换不到票」,
    // 而这个实体上第二个同档的角色可能正好有一行协议表。
    credentials,
  });
  // The other family the contract can prove on its own: an invariant it declares and the
  // server is supposed to refuse. The counterexample is computed from `effect.refuse`
  // itself, so this asks the running product the one question `derive` has been answering
  // from a stale note — and a rule the server *accepts* comes back as a finding rather
  // than as evidence, which is the whole reason to ask rather than assume.
  const invariants = prober.invariantProbePlan(report?.ledger, definition);
  // 第三族:编译进去的可打印单据。它收任何一张回执,而在这之前一张都没有 —— 一个
  // 「导出 PDF」的需求因此逐条 needs-ai,尽管布局、按钮和服务端过程都在。
  const capabilities = prober.capabilityProbePlan(report?.ledger, definition);
  // 第四族:交付形态。「响应式」「界面语言」「组件库」在契约里没有键可以指向,而这三件事
  // 这条流水线本来就在量 —— 视口下的横向溢出、`documentElement.lang`/`dir`、产品自己装了
  // 多少 UI 原语。给它证据,不是给它豁免:320px 下横向溢出的产品拿不到「响应式」的证明。
  const deliveryForm = prober.deliveryFormProbePlan(report?.ledger);
  // 门那一句(「需通过 PIN 访问」)没有实体键,读探针凑不出它 —— 换两次票另探。见 `doorProbePlan`。
  const doors = prober.doorProbePlan(report?.ledger);
  const notifications = prober.notificationProbePlan(report?.ledger);
  // 第五族:导出。列表页出厂带的 CSV / Excel / PDF 按钮,smoke 已经真的按过并记下了字节数
  // (见 `observeExports`);这里只把「每一种点名的格式都落盘了」翻成那几条需求的回执。
  const exportPlan = prober.exportProbePlan(report?.ledger);
  // 第六族:普通的建/改/删。判据自己点名「<实体>.<动词> 没有执行结果」的行,而这一轮 smoke
  // 刚刚跨上下文读回了同一个动词的写入 —— 那就是 `success-persisted`。
  const crud = prober.crudProbePlan(report?.ledger);
  // 第七族:生命周期。判据按契约的 `transitions` 证了状态链句子;这一轮通知探针真推过的那些
  // 实体,给那几行补一张 `success-persisted`。
  const lifecycle = prober.lifecycleProbePlan(report?.ledger);
  if (plan.length === 0 && invariants.length === 0 && capabilities.length === 0
    && deliveryForm.length === 0 && doors.length === 0 && notifications.length === 0
    && exportPlan.length === 0 && crud.length === 0 && lifecycle.length === 0) {
    return { banked: 0, probed: 0 };
  }
  // 同一份凭据,同一条登录路径:门声明了评测账号时,探针也必须真的登录换票。
  const rows = [
    ...await prober.runAuthorizationProbes(plan, { url, credentials }),
    ...await prober.runDoorProbes(doors, { url, credentials }),
  ];
  const invariantRows = await prober.runInvariantProbes(invariants, { url, credentials });
  const capabilityRows = await prober.runCapabilityProbes(capabilities, { url, credentials });
  const deliveryRows = deliveryForm.length > 0
    ? prober.runDeliveryFormProbes(deliveryForm, {
      ...(observation ?? {}),
      locale: definition?.app?.locale ?? definition?.locale ?? '',
      primitives: await installedPrimitiveCount(appRoot),
    })
    : [];
  const exportRows = exportPlan.length > 0 ? prober.runExportProbes(exportPlan, observation ?? {}) : [];
  const crudRows = crud.length > 0 ? prober.runCrudProbes(crud, results) : [];
  const bankable = [
    ...prober.bankableProbes(rows),
    ...prober.bankableInvariantProbes(invariantRows, prober.persistedEntities(results)),
    ...prober.bankableCapabilityProbes(capabilityRows),
    ...prober.bankableDeliveryFormProbes(deliveryRows),
    ...prober.bankableNotificationProbes(prober.notificationProbePlan(report?.ledger), results),
    ...prober.bankableExportProbes(exportRows),
    ...prober.bankableCrudProbes(crudRows),
    ...prober.bankableLifecycleProbes(lifecycle, results),
  ];
  const written = await recordProbeEvidence(appRoot, bankable, { url });
  const leaks = [
    ...rows.filter(row => row.leak).map(row => row.why),
    ...invariantRows.filter(row => row.accepted).map(row => row.why),
  ];
  // 半张回执(只有 denied 没有 allowed)也是一条没入账的行,它的 `why` 一样要说出来:
  // 一次探了 4 条、入账 0 条、什么都不说的 smoke,读起来和「这个产品没有可探的需求」一模一样。
  const unbanked = [...rows, ...invariantRows, ...capabilityRows, ...deliveryRows, ...exportRows, ...crudRows]
    .filter(row => !row.leak && !row.accepted && row.why
      && !(row.receipts?.length >= 2 || (row.receipts?.length === 1 && row.receipts[0] === 'projected')))
    .map(row => row.why);
  return {
    probed: plan.length + invariants.length + capabilities.length + deliveryForm.length + doors.length + notifications.length + exportPlan.length + crud.length,
    banked: written.requirementsBound,
    ...(leaks.length > 0 ? { leaks } : {}),
    ...(unbanked.length > 0 ? { unbanked } : {}),
  };
}

/**
 * 合计守恒的只读探测，把观察写成 `invariant` 一族的两张回执。
 *
 * 与上面那支授权探测同一条纪律：只探 `needs-ai` 的行，只探判据读得懂的机制，只发 query。
 * 挑哪几条需求靠 `contractKeys` —— 一句需求带着 `field:<Entity>.<列>` 而那一列声明了
 * `rollup`，说的就是这条加法；带不着的（「审批通过后仅通知下一个审批人」）拿不到回执，也
 * 就照旧 needs-ai。这一条很重要：回执不是补位，一条 `counterexample-refused` 落在一句
 * 讲通知的话上，等于让需求映射撒谎。
 *
 * 为什么这一段值得存在：`rollup` 是 payload 契约自己的键，服务端每次读都在重算，产物自带的
 * `domain.behaviour.test.ts` 还专门断言了它——机制、实现、测试三样齐全，判据却因为只读
 * `rules[]` 而答「没有可执行的不变式」。缺的从来不是产品做了什么，是没有人把它记下来。
 */
async function bankRollupInvariantReceipts(appRoot, url, definition) {
  if (!url) return { banked: 0, why: 'no preview URL, so no total could be read back' };
  const [{ semanticProofReport, recordProbeEvidence }, prober] = await Promise.all([
    import('./lib/semantic-proof.mjs'),
    import('./lib/receipt-prober.mjs'),
  ]);
  const app = definition?.app ?? definition ?? {};
  const entities = new Map((app?.entities ?? []).filter(entry => entry?.name).map(entry => [entry.name, entry]));
  const roles = app?.roles?.roles ?? app?.roles ?? {};
  const permissions = new Map(Object.entries(roles)
    .filter(([name, value]) => name !== 'defaultRole' && value && typeof value === 'object' && value.entities)
    .map(([name, value]) => [name, value.entities]));
  const grantsRead = policy => policy === true || policy?.read === true || policy?.read === 'own';

  const credentials = await evalCredentialsFor(appRoot);
  const readers = rolesPreferringCredentialed([...permissions.keys()], credentials);
  const report = await semanticProofReport(appRoot);
  const plan = [];
  for (const row of report?.ledger?.requirements ?? []) {
    if (row?.state !== 'needs-ai' || row?.family !== 'invariant') continue;
    const candidates = [];
    for (const key of row.contractKeys ?? []) {
      const text = String(key);
      if (!text.startsWith('field:')) continue;
      const [owner, column] = text.slice('field:'.length).split('.');
      const entity = entities.get(owner);
      const field = (entity?.fields ?? []).find(candidate => candidate?.name === column);
      const rollup = field?.rollup;
      if (!rollup || typeof rollup !== 'object' || !entities.has(rollup.entity)) continue;
      // 读得到两头才探得动。`read: 'own'` 这一侧会只看见自己的行，父子两张表在同一个身份下
      // 读出来的口径才对得上，所以两头用同一个角色。
      const role = readers.find(name => grantsRead(permissions.get(name)?.[owner])
        && grantsRead(permissions.get(name)?.[rollup.entity])) ?? null;
      if (!role) continue;
      candidates.push({ entity: owner, column, rollup, role, primaryField: entity?.primaryField ?? null });
    }
    // 一句需求点名了几列就试几列,而不是认准第一列。
    //
    // 「累加分录行的 debit 和 credit 到科目表」带着 `field:Account.credit` 和
    // `field:Account.debit` 两个键,而复式记账里一行只填其中一格 —— 某个科目的贷方能拿到
    // 反例,借方那一侧的被排除行金额恰好是 0,拿不到。认准第一个键等于让证据取决于键的排序。
    if (candidates.length > 0) plan.push({ requirementId: row.id, candidates });
  }
  if (plan.length === 0) return { banked: 0, probed: 0 };

  const base = String(url).replace(/\/+$/u, '');
  const ticketFor = async role => {
    if (!credentials) return { 'x-manus-test-persona': `persona-${role}:${role}` };
    const identifier = credentials.byRole?.get(role);
    if (!identifier) return null;
    const response = await fetch(`${base}/api/trpc/manusDomain.evalSignIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { identifier, passcode: credentials.passcodeByRole?.get(role) ?? credentials.passcode,
        ...(evalPinFor(credentials, role) ? { pin: evalPinFor(credentials, role) } : {}) } }),
    }).catch(() => null);
    if (!response?.ok) return null;
    const body = await response.json().catch(() => null);
    const session = body?.result?.data?.json?.session ?? body?.result?.data?.session ?? null;
    return typeof session === 'string' && session
      ? { authorization: `Bearer ${session}`, 'x-manus-test-persona': session }
      : null;
  };
  const rowsOf = async (entity, headers) => {
    const response = await fetch(
      `${base}/api/trpc/manusDomain.list?input=${prober.trpcInput({ entity })}`,
      { method: 'GET', headers },
    ).catch(() => null);
    if (!response) return null;
    const body = await response.json().catch(() => null);
    const data = body?.result?.data?.json;
    return Array.isArray(data) ? data : (data?.records ?? data?.rows ?? null);
  };

  const banked = [];
  const unbanked = [];
  const mismatches = [];
  const tickets = new Map();
  const readCache = new Map();
  const cachedRows = async (entity, role, headers) => {
    const key = `${role}\u0000${entity}`;
    if (!readCache.has(key)) readCache.set(key, await rowsOf(entity, headers));
    return readCache.get(key);
  };
  for (const item of plan) {
    let proved = false;
    const why = [];
    for (const candidate of item.candidates) {
      if (!tickets.has(candidate.role)) tickets.set(candidate.role, await ticketFor(candidate.role));
      const headers = tickets.get(candidate.role);
      if (!headers) { why.push(`${candidate.entity}.${candidate.column}: ${candidate.role} 绑不上身份`); continue; }
      const [parents, children] = await Promise.all([
        cachedRows(candidate.entity, candidate.role, headers),
        cachedRows(candidate.rollup.entity, candidate.role, headers),
      ]);
      if (!parents || !children) { why.push(`${candidate.entity}.${candidate.column}: 读不到父行或子行`); continue; }
      const observation = prober.rollupReceipts({
        rollup: candidate.rollup, column: candidate.column, parents, children,
        primaryField: candidate.primaryField,
      });
      for (const entry of observation.mismatches ?? []) {
        if (!mismatches.includes(entry)) mismatches.push(entry);
      }
      if (prober.invariantProved(observation.receipts)) {
        banked.push({ requirementId: item.requirementId, receipts: observation.receipts });
        proved = true;
        break;
      }
      why.push(`${candidate.entity}.${candidate.column}: ${observation.why}`);
    }
    if (!proved && why.length > 0) unbanked.push(`${item.requirementId} — ${why.join('；')}`);
  }
  const written = await recordProbeEvidence(appRoot, banked, { url });
  return {
    probed: plan.length,
    banked: written.requirementsBound,
    // 合计与子行之和对不上是**产品缺陷**，不是探测失败 —— 报出来，别咽掉。
    ...(mismatches.length > 0 ? { mismatches } : {}),
    ...(unbanked.length > 0 ? { unbanked } : {}),
  };
}

// 一次 smoke 能占掉的最长墙钟。
//
// 不是性能上限,是**不许把一次调用赌光**:收据只在 `browser.close()` 之后一次性落盘,所以一次
// 被外层杀掉的 smoke 留下的不是「跑了一半」,是零 —— 探针那几秒的成果一起没了。实测:一次
// `--max 40 --budget 1500000` 在第 30 分钟被 harness 杀掉,`.manus/` 里没有任何 smoke 产物,
// 那十分钟买到的是零;同一轮改成 24 条跑完只要 9m35s。
//
// 而且加流程多半买不到想要的东西:授权、门、invariant 三族的探针是从 ledger 出的,跑一次,
// 与 `--max` 无关;真正吃流程数的只有「这个实体有没有被某条流程落过库」那一关。
// 所以默认封顶在这里,越过它要显式说一声,而那句话记的是一个决定,不是把闸门调哑。
// 600s 降到 300s:收据现在在流程之前就落盘了(见下面那段),流程循环剩下的价值只有
// CRUD/通知/「这个实体被落过库」那几族,而按实测 ~24s 一条流程,300s 已经是 12 条。
// 再长买到的东西是线性的,而读者的等待不是。
const SMOKE_BUDGET_CEILING_MS = 300_000;

/** 导出给测试:上限本身是个决定,断言它得断在决定上,不是断在一次要开浏览器的运行上。 */
export function clampSmokeBudget(budgetMs, { allowLongRun = false } = {}) {
  const asked = Number(budgetMs);
  if (!Number.isFinite(asked) || allowLongRun || asked <= SMOKE_BUDGET_CEILING_MS) {
    return { budgetMs: Number.isFinite(asked) ? asked : 90_000, clamped: null };
  }
  return {
    budgetMs: SMOKE_BUDGET_CEILING_MS,
    clamped: {
      asked: Math.round(asked / 1000),
      used: Math.round(SMOKE_BUDGET_CEILING_MS / 1000),
      why: 'a smoke run banks its receipts only after the browser closes, so one killed by an '
        + 'outer timeout leaves nothing at all — a measured 25-minute budget was killed at 30 '
        + 'minutes with zero receipts written. Pass `--allow-long-smoke` to record the decision '
        + 'to risk it. Raising the budget to chase authorization or invariant receipts does not '
        + 'work in any case: those probes run once, from the ledger, whatever `--max` says.',
    },
  };
}

async function smokeUnlocked(root, { url, max = 3, budgetMs = 90_000, video = true, onProgress, allowLongRun = false } = {}) {
  const appRoot = resolveAppRoot(root);
  const bounded = clampSmokeBudget(budgetMs, { allowLongRun });
  const budgetClamped = bounded.clamped;
  budgetMs = bounded.budgetMs;
  const started = process.hrtime.bigint();
  const elapsed = () => Number(process.hrtime.bigint() - started) / 1e6;
  // The flow loop's own clock, started after the two boundary probes rather than with the
  // run. The probes are deliberately outside the budget *check* -- the comment below says
  // why -- but they were inside the budget *clock*, and those are different claims: a run
  // whose probes are slow silently spends the flow loop's whole allowance before the loop
  // begins, then reports `blocked` / `flow-coverage-zero`, which reads as a defect in the
  // product rather than in the pacing.
  //
  // Measured on a four-role incident console with a credentialed door: the signed-out probe
  // and the role-tamper probe together took 136s and 162s on two consecutive runs, so all
  // 20 declared flows were skipped and both runs came back `blocked` — while the same
  // build with a wider budget executed 5 of 5 and passed every one. Both probes passed in
  // every one of those runs; nothing was wrong except that they had eaten the clock.
  //
  // `ranMs` still reports the whole run, so a slow pass is still visible; what changes is
  // that `budgetMs` now bounds the thing it is named for.
  let flowClockFrom = started;
  // 一趟 smoke 的钱花在哪 —— 报告里只有 `ranMs` 一个总数,而这三段的价格差着一个量级,
  // 于是「smoke 太慢」这句话没有下一步:砍流程、砍门、砍回放是三件不同的事。实测一份
  // 49 实体的养老院产物 `ranMs=276771`,而流程预算是 90s —— 剩下那 187s 属于谁,报告
  // 没说,读者只能按进度行的时间戳去猜,而两趟之间的缓存冷热又让那个猜法不成立。
  //
  // 三段各自的边界就是钟本身的边界:`door` 到流程钟起点为止(浏览器起来 + 未登录探针 +
  // 角色篡改探针 + 提前落盘的那趟回执),`flows` 是被 `budgetMs` 约束的那一段,`restore`
  // 是种子回放。加起来不等于 `ranMs`,差额是收尾,这也是它值得单列的原因。
  const phases = { door: null, flows: null, restore: null };
  // `door` 再拆一层。实测（2026-09-07，38 实体 / 433 条种子）一趟 74s 里 door 占 25s、
  // restore 只有 0.1s —— 「重放整份计划最贵」这个猜想是错的。门那 25s 里浏览器启动、两道
  // 探针、提前落盘各占多少，报告不说就只能再猜一次。`prep` 是启动浏览器之前读契约、账号、
  // 路由、表单套件的那一段。
  const doorSteps = { prep: null, launch: null, signedOut: null, tamper: null, bank: null };
  let stepFrom = process.hrtime.bigint();
  const step = name => {
    const now = process.hrtime.bigint();
    doorSteps[name] = Math.round(Number(now - stepFrom) / 1e6);
    stepFrom = now;
  };
  // 流程之前就落盘的那一趟收据,声明在函数作用域:末尾要读它,而落盘发生在探针那一段里。
  let earlyReceipts = null;
  const flowElapsed = () => Number(process.hrtime.bigint() - flowClockFrom) / 1e6;
  const contract = await contractOf(appRoot);
  // 录屏落在 app 自己的 `.manus/` 下,跟其余交付证据同一个地方。默认开着:验收判据点名要它,
  // 而一份没人录的交付在那一条上只能拿部分分。代价实测在 1-2s 量级——`--no-video` 关掉。
  const videoDir = video ? path.join(appRoot, '.manus/smoke-video') : null;
  if (videoDir) await mkdir(videoDir, { recursive: true }).catch(() => {});
  const videos = [];
  const audience = contract?.app?.audience ?? contract?.audience ?? 'tob';
  const credentials = await evalCredentialsFor(appRoot);
  // `evalCredentialsFor` answers with `byRole`, a Map of role → identifier — the roles the door
  // can actually open for. Its `accounts` array never leaves that function.
  const signable = credentials?.byRole instanceof Map && credentials.byRole.size > 0
    ? new Set(credentials.byRole.keys()) : null;
  // 排序之前先问一句判据还欠哪几张收据。一次 ledger 读,发生在 `prep` 那一段里,实测
  // 这份 NightPOS 上连模块加载一共 53ms;拿不到就是 null,排序退回改动前的四项。
  const receiptWanted = await pendingCrudReceipts(appRoot);
  const { flows, candidates, drawableMutations } = smokeFlows(contract, { audience, max, signable, receiptWanted });
  // The routes are read for the same reason `judge` reads them: a View's `route` is not
  // `/${view.id}` on any request that states its own page tree, and a pass that guesses
  // opens 404s and grades them.
  const declaredRoutes = await routesFor(appRoot);
  const declared = new Map(declaredRoutes.map(entry => [entry.viewId, entry.route]));
  for (const flow of flows) flow.route = declared.get(flow.viewId) ?? flow.route;

  // Read before deciding that no mutation means no smoke. A credentialed, read-only ToB
  // product still has the two D0 boundaries this command owns: signed-out access and a
  // forged high-role persona. Returning early here used to make both untestable.
  // The door's own grade, from the same file the server reads it out of. `evalCredentialsFor`
  // answers "are there accounts to bind" and drops `scope` on the way — which is why this
  // pass had been treating a `elevated` door as a total one and calling a correct public
  // half a leak. Read here rather than inside the probe so one navigation does not reopen
  // the plan, and beside the credentials so the two can never disagree about the same door.
  const door = await signedOutDoorFor(appRoot);
  const securityTarget = securityProbeTarget(contract, declaredRoutes);
  if (flows.length === 0 && !credentials) {
    return {
      status: 'skip', appRoot, flows: [],
      why: 'this public contract declares no drawable mutation any role is granted, so there is no flow to press',
    };
  }
  if (credentials && !securityTarget) {
    return {
      status: 'blocked', appRoot, flows: [], finding: 'security-probe-unroutable',
      why: 'this build declares a sign-in door but no declared route exists on which to test its boundary',
    };
  }

  const chromium = await loadChromium();
  // Loaded once, before the browser, so a shared-assets tree that cannot answer fails
  // here rather than in the middle of the first create.
  const kit = await formKit();
  // The shapes this product's own seed rows agree on, so the flow types a value the form
  // will take (a `05…` phone, a four-digit PIN) instead of a sentinel a business rule refuses.
  const seedShapes = seedShapesByEntity(
    await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8').then(JSON.parse).catch(() => null),
    { primaryFieldOf: entity => fieldsOf(contract, entity).primaryField },
  );
  const stateMachines = await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw)?.stateMachines ?? []).catch(() => []);
  let deliveryObservation = null;
  step('prep');
  const browser = await chromium.launch({
    executablePath: await executablePath(),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const results = [];
  const skipped = [];
  const personas = new Set(await personasFor(appRoot));
  step('launch');
  try {
    // First, and outside the budget check below. It is one navigation with no clicks, it
    // is the only `blocker`-class question this pass asks, and a run that spent its budget
    // on four update flows and then skipped the access boundary has answered the cheap
    // questions and left the expensive one open. Ranked first for the same reason the
    // boundary flows get reserved slots rather than leftover ones.
    if (credentials) {
      const first = flows[0] ?? securityTarget;
      const probe = await runSignedOutProbe(browser, url, first.route, first, door);
      results.push(probe);
      step('signedOut');
      onProgress?.(progressLine(probe.status, `signed-out read ${first.viewId}`, probe));
      const tamper = roleTamperPair(contract, [...credentials.byRole.keys()]);
      if (tamper) {
        const route = flows.find(flow => flow.role === tamper.forgedRole)?.route ?? first.route;
        const tamperProbe = await runRoleTamperProbe(browser, url, route, {
          ...tamper, credentials,
        });
        results.push(tamperProbe);
        step('tamper');
        onProgress?.(progressLine(
          tamperProbe.status, `role tamper ${tamper.sourceRole}→${tamper.forgedRole}`, tamperProbe,
        ));
      } else {
        skipped.push({
          kind: 'role-tamper', why: 'this build has no credentialed lower-to-higher role edge',
        });
      }
    } else {
      skipped.push({
        kind: 'signed-out', verb: 'read', viewId: flows[0].viewId, route: flows[0].route,
        why: 'this build declares no sign-in door, so a visitor with no session is a reader it '
          + 'means to have — closing that would be a defect, not a fix',
      });
    }
    // 先落一次盘,再去按流程。
    //
    // 收据本来只在 `browser.close()` 之后一次性写入,于是一轮被外层杀掉的 smoke 留下的不是
    // 「跑了一半」而是零 —— 连那几秒探针的成果一起没了。实测一次 30 分钟被杀的运行,
    // `.manus/` 里没有任何 smoke 产物,而它要的三条授权回执在第一分钟就已经探得出来。
    //
    // 能提前的正是不看流程的那几族:授权、门、invariant、capability —— 它们的探针计划从
    // ledger 出,`results` 对它们是空参数。看流程的那几族(CRUD、通知、以及 invariant 里
    // 「这个实体有没有被落过库」那一关)这一趟自然入不了账,末尾那趟照旧。
    //
    // 跑两趟是安全的:`recordProbeEvidence` 在同一份 requirements/contract 摘要下是**合并**
    // 写入,后一趟会把这一趟的回执一并带过去,不会覆盖。代价是几秒的重复 HTTP 探测。
    earlyReceipts = await bankAuthorizationReceipts(appRoot, url, contract, [], null)
      .catch(error => ({ banked: 0, why: String(error?.message ?? error) }));
    step('bank');
    flowClockFrom = process.hrtime.bigint();
    phases.door = Math.round(elapsed());
    for (const flow of flows) {
      if (flowElapsed() > budgetMs) {
        skipped.push({ ...flow, why: `budget ${Math.round(budgetMs / 1000)}s spent before this flow ran` });
        continue;
      }
      if (!personas.has(flow.role)) {
        skipped.push({ ...flow, why: `the contract grants ${flow.role} this verb, but no such persona exists to bind` });
        continue;
      }
      // 关键操作录下来。
      //
      // 验收判据要的是「核心页面截图**与关键操作录屏**」——截图 `judge --url --shots` 已经给了，
      // 录屏此前没有任何命令产出：`judge` 从不点击，而会点击的就是这里。按 rubric 逐条实测一份
      // 交付时，这一条只能记 0.7,扣的不是产品而是「没人录」。
      //
      // 录的是这一条流程自己的上下文,所以一个文件就是一条流程:哪个角色、哪个视图、哪个动词,
      // 由下面写回 `result.video` 的文件名说清。Playwright 在 `context.close()` 时才落盘,
      // 所以路径要等关闭之后再问。
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        ...(videoDir ? { recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } } } : {}),
      });
      // A browser notification is a side effect nothing on the page records. The spy below
      // stands in for `window.Notification` before any product script runs, so «asked for
      // permission» and «fired one» become two readable facts. See `runNotificationProbe`.
      await context.addInitScript(NOTIFICATION_SPY).catch(() => {});
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(String(error?.message ?? error).slice(0, 200)));
      // 每条流程自己的钟,从绑定身份起算。`phases.flows` 说这一段花了 47s,却说不出四条流程
      // 里哪一条贵 —— 和 `door` 拆开之前是同一种哑。
      const flowFrom = process.hrtime.bigint();
      try {
        const binding = await bindPersona(page, url, flow.role, credentials);
        if (!binding.bound) {
          const unbound = {
            ...flow,
            status: binding.throttled ? 'skip' : 'fail',
            finding: binding.throttled ? 'sign-in-throttled' : 'persona-unbound',
            why: binding.throttled
              ? `the product's own sign-in rate limit answered 429 for ${flow.role}, so this flow `
                + 'never reached a signed-in page. That is this pass arriving too fast — a second '
                + '`smoke` inside the throttle window, or a probe that signed in just before it — '
                + 'and not a door that does not work. Wait for the window to pass and run it again.'
              : `signing in as ${flow.role} did not take effect (the page reports ${binding.active ?? 'nothing'}), `
                + 'so nothing after this point would be a statement about that role'
                + await subjectRowsNote(appRoot, contract, flow.role),
          };
          results.push(unbound);
          // Announced like every other verdict. This branch used to `continue` in silence, so a
          // flow that never reached a signed-in page left no line at all — and in a run whose
          // progress lines are the only thing that travels off the delivery machine, the verdict
          // that went missing was a red one.
          onProgress?.(progressLine(
            unbound.status,
            flowLabel(flow),
            unbound,
          ));
          continue;
        }
        // 流转授权那一对走 API 而不开页:边界在服务端(`recordTransitionAllowed`),而这一族的
        // 判词逐字是「请求返回 200」—— 页面上画着什么不是这道门要答的问题(那是 `withheld`
        // 的账)。签名对齐成 `(page, base, flow, kit)`,只为让这一行仍然是一张查找表。
        const runner = {
          refusal: runRefusalFlow,
          withheld: runWithheldFlow,
          'transition-authority': (_page, base, one, bag) =>
            runTransitionAuthorityFlow(base, one, { credentials: bag.credentials }),
        }[flow.kind] ?? runMutationFlow;
        const result = await runner(page, url, flow, { kit, contract, seedShapes, credentials });
        const recorded = {
          ...result,
          ...(pageErrors.length > 0 ? { pageErrors: pageErrors.slice(0, 3) } : {}),
          ms: Math.round(Number(process.hrtime.bigint() - flowFrom) / 1e6),
        };
        results.push(recorded);
        onProgress?.(progressLine(
          result.status,
          flowLabel(flow),
          result,
        ));
        if (result.kind === 'mutation' && result.status === 'pass'
          && (result.createdId || result.editedWith)) {
          const persistenceFrom = process.hrtime.bigint();
          const persistence = {
            ...await runCrossContextPersistenceProbe(browser, url, result, credentials),
            ms: Math.round(Number(process.hrtime.bigint() - persistenceFrom) / 1e6),
          };
          results.push(persistence);
          onProgress?.(progressLine(
            persistence.status, `cross-context ${flow.verb} ${flow.viewId}`, persistence,
          ));
          if (result.verb === 'create' && result.createdId) {
            const notifiedFrom = process.hrtime.bigint();
            const notified = await runNotificationProbe(page, url, result, { contract, credentials, stateMachines });
            if (notified) {
              notified.ms = Math.round(Number(process.hrtime.bigint() - notifiedFrom) / 1e6);
              results.push(notified);
              onProgress?.(progressLine(
                notified.status, `notification ${flow.entity} ${notified.to ?? ''}`.trim(), notified,
              ));
            }
          }
        }
      } finally {
        // 视频要等 `context.close()` 才落盘,所以先拿句柄、关闭、再改名 —— Playwright 给的是
        // 一串随机文件名,而一份证据要能从名字读出它录的是哪一条流程。
        const video = videoDir ? page.video() : null;
        await page.close().catch(() => {});
        await context.close().catch(() => {});
        if (video) {
          const slug = flowLabel(flow).replace(/[^a-zA-Z0-9-]+/gu, '-');
          const target = path.join(videoDir, `${slug}.webm`);
          const saved = await video.saveAs(target).then(() => target).catch(() => null);
          await video.delete().catch(() => {});
          if (saved) videos.push(path.relative(appRoot, saved));
        }
      }
    }
    // 交付形态的那三样观察,趁浏览器还开着采一次。
    //
    // 采在这里而不是在下面记回执的地方:`bankAuthorizationReceipts` 跑在 `browser.close()`
    // 之后,拿到的会是一个已经关掉的浏览器。判据本身是纯函数(见 `runDeliveryFormProbes`),
    // 所以这里只负责「量」,不负责「判」。
    // 要按哪几种导出格式,读账本:只有 needs-ai 的导出需求点名过的格式才值得一次下载。
    const exportFormats = await Promise.all([
      import('./lib/semantic-proof.mjs'), import('./lib/receipt-prober.mjs'),
    ]).then(async ([{ semanticProofReport }, prober]) => {
      const report = await semanticProofReport(appRoot);
      return [...new Set(prober.exportProbePlan(report?.ledger).flatMap(entry => entry.formats))];
    }).catch(() => []);
    deliveryObservation = await observeDeliveryForm(
      browser, url, declaredRoutes, credentials,
      flows[0]?.role ?? [...(credentials?.byRole?.keys() ?? [])][0] ?? null,
      undefined, exportFormats,
    );
  } finally {
    await browser.close().catch(() => {});
  }

  // Put the data back before the verdict is printed, rather than in a sentence somebody
  // has to act on. Every recorded instance of this went the other way: the run said what
  // it had removed and named the command that would restore it, and six of eight measured
  // products were delivered a record short anyway — the sentence was read after the
  // browser was closed, or the command it named answered `ok` over a database it had not
  // touched. A recovery step that only exists in prose is a recovery step that does not
  // run. Outside the browser's `finally` so the page holding the row is already closed,
  // and last of all so a replay that throws cannot cost the caller the flows above.
  phases.flows = Math.round(flowElapsed());
  const restoreFrom = process.hrtime.bigint();
  const seeds = await restoreSeedData(results, appRoot, { onProgress });
  phases.restore = Math.round(Number(process.hrtime.bigint() - restoreFrom) / 1e6);

  // The gate's verdict on its own coverage, recorded as a result rather than computed
  // inside the status. A caller who reads `blocked` has to be able to see *why* in the
  // same array every other finding is in — a status that disagrees with a `results` list
  // holding nothing but passes is the reading this whole change is about. Counted before
  // `smokeCoverage` so `checks` includes it, and before `smokeStatus` so the existing
  // `fail` branch is the one that answers, rather than a second copy of that rule.
  const zeroCoverage = zeroCoverageVerdict(smokeCoverage(results, candidates), {
    drawableMutations,
  });
  if (zeroCoverage) {
    results.push(zeroCoverage);
    onProgress?.(progressLine(zeroCoverage.status, 'flow coverage', zeroCoverage));
  }

  const inconclusive = results.filter(result => result.status === 'skip');
  const flowCoverage = smokeCoverage(results, candidates);
  // Bank the door as a receipt while a preview is up.
  //
  // Here rather than in `verify` because this is the one command in the release path that
  // already holds a live URL, and because the probe is read-only: `manusDomain.list` is a
  // query, so it runs after the flows without touching what the replay above just put back.
  // Failing to bank changes nothing about this run's verdict -- a probe is evidence, not a
  // gate, and a preview that stopped answering must not turn a green smoke red.
  const receipts = await bankAuthorizationReceipts(appRoot, url, contract, results, deliveryObservation).catch(error => ({
    banked: 0, why: String(error?.message ?? error),
  }));
  // 早落的那几张在这一趟里也会被重新探到并合并写入,所以 `receipts.banked` 已经是总数;
  // 单独说一句「其中几张在流程之前就已经在盘上了」,是为了让读者知道被杀会失去多少。
  const bankedBeforeFlows = Number(earlyReceipts?.banked ?? 0);
  // 同一个 preview 上的第二支只读探测。分开跑而不是并到上面那支里,因为它们挑需求的依据
  // 不同(一个看家族 authorization,一个看 rollup 声明),而 `recordProbeEvidence` 是增量
  // 写入,后一次会把前一次的回执一并带过去。
  const totals = await bankRollupInvariantReceipts(appRoot, url, contract).catch(error => ({
    banked: 0, why: String(error?.message ?? error),
  }));
  return {
    status: smokeStatus(results, seeds.seedReplay, flowCoverage, { drawableMutations }),
    appRoot,
    ranMs: Math.round(elapsed()),
    phases,
    doorSteps,
    // 说出口,而不是安静地跑得比要求的短:一个以为自己给了 25 分钟的调用者,读到的应该是
    // 「封到了 10 分钟,理由在这」,而不是一份看不出被截过的覆盖率。
    ...(budgetClamped ? { budgetClamped } : {}),
    ...(bankedBeforeFlows > 0 ? { receiptsBankedBeforeFlows: bankedBeforeFlows } : {}),
    ran: results.length,
    // Never silent about the bound. A pass that pressed five of ninety flows and says only
    // "ok" is read as a product that was checked, and this skill has recorded that
    // misreading three times under three names.
    coverage: `${flowCoverage.executed} of ${candidates} contract-declared flows`,
    flowCoverage,
    ...(skipped.length > 0 ? { skipped } : {}),
    ...(inconclusive.length > 0 ? { inconclusive: inconclusive.length } : {}),
    results,
    // What this run discharged for the proof ledger, and what it could not. Reported so a
    // reader can tell "the probe ran and the door held" from "the probe never ran" — the
    // distinction `absence-of-evidence-false-green` exists to keep.
    ...(receipts?.banked || receipts?.why || receipts?.leaks?.length || receipts?.unbanked?.length
      ? { receipts } : {}),
    ...(totals?.banked || totals?.why || totals?.mismatches?.length || totals?.unbanked?.length
      ? { totalsReceipts: totals } : {}),
    // 关键操作的录屏,按流程命名。验收判据「核心页面截图与关键操作录屏」的后半句就是这几个文件。
    ...(videos.length > 0 ? { videos } : {}),
    note: 'A ranked sample, not a full pass. `nocode verify --browser` exercises every action, '
      + 'every role and every route-state, and costs minutes; this presses the highest-coverage '
      + 'handful and asserts each one changed something observable.',
    // Said in the result, not only in the docs. A `delete` flow that asserts the row left
    // the list is a flow that deleted a row, and a `create` flow that asserts the record
    // survived a reload is a flow that wrote one: measured here at 6 records before and 5
    // after, and at one row the fixtures never planned. Those are the assertions, so they
    // are not going away — but a caller who reads `ok` and hands the product over is
    // handing over data that is no longer what the fixture plan says, and until this ran
    // the replay itself, nothing else would have told them.
    ...seeds,
  };
}

/**
 * What this run changed in the delivered data, counted off the flows themselves.
 *
 * Pure, and separate from the replay below, because the two answer different questions:
 * this one says what the run did — which is also what decides whether there is anything to
 * put back — and the replay says what the database holds afterwards. `null` is "this run
 * wrote nothing", and it is the one case where no database is opened at all.
 */
export function seedDrift(results) {
  // `kind === 'mutation'` and not just the verb: a `withheld` flow carries the verb it
  // checked was *not* drawn, and counting its pass as a write reported this run as having
  // edited two records when it edited one.
  const mutations = results.filter(result => result.kind === 'mutation');
  const passed = verb => mutations
    .filter(result => result.verb === verb && result.status === 'pass')
    .length;
  const removed = passed('delete');
  const added = passed('create');
  // An edited seed row is drift too, and the least visible of the three: the record is
  // still there and still counted, carrying one value this run typed into it.
  const edited = passed('update');
  // A write the server accepted that this surface does not draw is `skip`/`unprojected`,
  // never `pass` — `commitVerdict` refuses to grade the product on it, and rightly: a
  // bounded card or a scope filter looks exactly like that. It is still a row in the
  // database. Counting passes alone reported such a run as having written nothing, and
  // that is the reading that decides whether the replay below runs at all.
  //
  // `read-refused` is counted here too, and it is the harder half of the same fact: the
  // server took the write and the page's own query answers an error, so this run cannot
  // even read back *whether* there is a row, let alone which one. `createdRecords` finds
  // no id to take out again — there is no reload that could have found one — so the replay
  // below is the only thing standing between that write and the delivered data.
  const unconfirmedMutations = mutations
    .filter(result => result.reason === 'unprojected' || result.finding === 'read-refused');
  const unconfirmed = unconfirmedMutations.length;
  const unconfirmedCreates = unconfirmedMutations.filter(result => result.verb === 'create').length;
  const unconfirmedUpdates = unconfirmedMutations.filter(result => result.verb === 'update').length;
  if (removed === 0 && added === 0 && edited === 0 && unconfirmed === 0) return null;
  return {
    removed,
    added,
    edited,
    unconfirmed,
    unconfirmedCreates,
    unconfirmedUpdates,
    changes: [
      removed > 0 && `removed ${removed} seed record(s)`,
      added > 0 && `wrote ${added} record(s) the fixture plan does not contain`,
      edited > 0 && `changed one value on ${edited} seed record(s)`,
      unconfirmed > 0 && `sent ${unconfirmed} write(s) the server accepted and the page does not draw`,
    ].filter(Boolean).join(', '),
  };
}

/** The two replay statuses that leave the data this run changed unaccounted for. */
export const SEED_REPLAY_UNRESOLVED = ['incomplete', 'blocked'];

/**
 * Did the replay leave the delivered data short of the plan, or fail to say.
 *
 * `incomplete` — it ran, read the database back, and records the plan declares are still
 * not in it. `blocked` — it could not answer at all (no readable plan, an app whose own
 * seeding modules will not load, a database that will not open). The two are different
 * facts and the same verdict: nobody can say the record this run deleted is back.
 * `replayed` is the only status that says it is, and a null replay is a product with no
 * local database to replay into, which is not this run's finding to report.
 */
export function seedReplayUnresolved(replay) {
  return SEED_REPLAY_UNRESOLVED.includes(replay?.status);
}

/**
 * The run's verdict, with the seed replay as one of its two inputs.
 *
 * Separated from the driving so the rule is readable: a failed flow is a product finding,
 * and a replay that could not put the records back is a delivery finding — the product is
 * short of the data its own fixture plan declares. Both exit 1, because both are things a
 * caller must not hand over unread, and `skip` stays what it was: a contract with no flow
 * to press, which is a statement about the contract.
 *
 * The third input is the run's own coverage. A gate whose coverage number proves it
 * measured nothing must not answer `ok` — see `zeroCoverageVerdict` for which zero is a
 * finding and which is a read-only product's truth. Both trailing arguments are optional,
 * so the two-argument call sites that only ask about the replay are unchanged.
 */
export function smokeStatus(results, seedReplay, coverage = null, contractShape = undefined) {
  if (results.some(result => result.status === 'fail')) return 'blocked';
  if (seedReplayUnresolved(seedReplay)) return 'blocked';
  if (coverage && zeroCoverageVerdict(coverage, contractShape ?? {})) return 'blocked';
  return results.length > 0 ? 'ok' : 'skip';
}

// The replay itself: `fixtures`' own entry point, not a second copy of it. `seedState`
// runs the app's shipped seeding rules against `.data/app.sqlite` and reads the database
// back afterwards, and it answers `null` for the states that are nobody's finding — on an
// applying call those are a product with no local database yet and one on the platform
// provider. Imported here rather than at the top because `fixtures.mjs` pulls in the
// renderer and the photo library, and a `smoke` that pressed no mutation should pay for
// neither.
async function replaySeedPlan(appRoot) {
  const { seedState } = await import('./fixtures.mjs');
  return seedState(appRoot, { apply: true });
}

// The records this run created, as `{ entity, id }`. A `create` flow's own result carries
// the id the reload found, which is the only place it is recorded — see `createdId`.
// 服务端收下的每一次 create,不只是判 pass 的那些 —— `editedSentinels` 下面那段注释
// 把理由写完了,而它只写给了 update:`unprojected` 是「写进去了,这个面画不回来」,
// `read-refused` 是「写进去了,连能不能读都答不出来」,两种都在库里留了一行。按
// `status === 'pass'` 过滤等于只清理那些本来就看得见、因此最不需要清理的。
//
// 把手有两种形状:读回了 id 就按 id 删;没读回(这正是 unprojected 的定义)就拿
// `QA-<Entity>-<epoch>` sentinel 去删 —— 这个值是本次运行生成的,产品自己的数据里不会有,
// 与 `releaseEditedRecords` 认的是同一个值。
export function createdRecords(results) {
  return (results ?? [])
    .filter(result => result.kind === 'mutation' && result.verb === 'create'
      && (result.status === 'pass' || result.reason === 'unprojected'
        || result.finding === 'read-refused'))
    .map(result => (typeof result.createdId === 'string' && result.createdId
      ? { entity: result.entity, id: result.createdId }
      : (typeof result.createdWith === 'string' && result.createdWith
        ? { entity: result.entity, sentinel: result.createdWith }
        : null)))
    .filter(Boolean);
}

// The sentinels this run typed over existing records with. Structured off the result the
// same way `createdRecords` is, and for the same reason: the sentinel is also printed
// inside `evidence`, and reading it back out of that sentence is how the handle and the
// prose would drift apart.
//
// Every update the server took, not only the passing ones. `unprojected` is a save it
// accepted on a surface that does not draw it back — the row was written, the page just
// cannot show it — so a filter on `pass` would leave that sentinel sitting in a seed
// record with nothing left to name it. `read-refused` is the same row behind a query that
// answers an error rather than behind a projection that omits it.
export function editedSentinels(results) {
  return (results ?? [])
    .filter(result => result.kind === 'mutation' && result.verb === 'update'
      && typeof result.editedWith === 'string'
      && (result.status === 'pass' || result.reason === 'unprojected'
        || result.finding === 'read-refused'))
    .map(result => result.editedWith);
}

// Prefer the record marker captured before the edit dialog opened. Fall back to the
// sentinel for form pages and update pickers that do not sit inside a record marker.
export function editedRecoveryHandles(results) {
  return (results ?? [])
    .filter(result => result.kind === 'mutation' && result.verb === 'update'
      && typeof result.editedWith === 'string'
      && (result.status === 'pass' || result.reason === 'unprojected'
        || result.finding === 'read-refused'))
    .map(result => typeof result.editedId === 'string' && result.editedId
      ? { entity: result.entity, id: result.editedId, sentinel: result.editedWith }
      : result.editedWith);
}

// Imported the same way the replay is, and for the same reason: a `smoke` that pressed no
// mutation should pay for neither module.
async function removeCreatedQaRecords(appRoot, created) {
  if (created.length === 0) return null;
  const { removeCreatedRecords } = await import('./lib/seed-replay.mjs');
  return removeCreatedRecords(appRoot, created);
}

// The update flow's half of the same step, imported the same way. See
// `releaseEditedRecords` for why a version reset rather than a value rewrite.
async function releaseEditedSeedRecords(appRoot, sentinels) {
  if (sentinels.length === 0) return null;
  const { releaseEditedRecords } = await import('./lib/seed-replay.mjs');
  return releaseEditedRecords(appRoot, sentinels);
}

// How the run reads afterwards, given what it changed and what the database came back
// with. Pure, so every branch below is testable without a database — and so the sentence
// and the status can never disagree about the same replay.
function replayNarrative(drift, replay, qaRemoved, released) {
  if (!replay) {
    return 'No local `.data/app.sqlite` answered, so nothing was replayed here: a '
      + 'platform-provider product keeps these records in the provider\'s database and '
      + '`nocode fixtures --apply` is what rewrites `.manus/platform-database.sql`. Put them '
      + 'back the provider\'s own way before delivery.';
  }
  const head = '`nocode smoke` replayed `industry/fixture-plan.json` into the product\'s own '
    + 'database afterwards, through the app\'s own seeding rules, and read it back — ';
  if (replay.status === 'incomplete') {
    return `${head}and the database is still short of what the plan declares `
      + '(`seedReplay.stillMissing`). That is why this run is `blocked`: the records are not '
      + 'back, and a product delivered now is a record short of its own plan.';
  }
  if (replay.status === 'blocked') {
    return `${head}it could not answer (\`seedReplay.why\`). That is why this run is `
      + '`blocked`: nothing here can say the records this run changed are back.';
  }
  return `${head}\`seedReplay.restored\` names the ids that came back, and a running `
    + '`preview` serves them without a restart.'
    + (drift.added > 0
      ? (drift.added === (qaRemoved?.removed ?? []).length
        ? ' The record(s) this run created are not in the plan and this seeder never wrote '
          + 'them, so they were deleted outright rather than replayed over — '
          + `\`qaRecordsRemoved\` names them (${(qaRemoved?.removed ?? []).join(', ')}). The `
          + 'assertion is the reload that found each one, which is written down above.'
        : ' The record(s) this run created are not in the plan and this seeder never wrote '
          + 'them, so the replay leaves them alone: they are still in the product.')
      : '')
    + ((released?.released ?? []).length > 0
      ? ' The seed record(s) this run typed over were released back to the seeder first '
        + `(\`qaEditsReleased\` names them: ${(released.released ?? []).join(', ')}), so the `
        + 'replay above rewrote them to their planned values rather than reporting them '
        + 'unrewritable — the QA sentinel this flow typed is not in the delivered product.'
      : '')
    + ((replay.notReplayable ?? []).length > 0
      ? ' `seedReplay.notReplayable` names seed records whose `version` is past 1 — edited '
        + 'since they were seeded, so neither this replay nor a boot rewrites them. This run '
        + 'releases its own edits before replaying, so these are somebody else\'s.'
      : '');
}

/**
 * Put the fixture plan back into the product's own database, and report what came back.
 *
 * This is the half that used to be prose. `smoke`'s delete flow removes a seed record —
 * the removal *is* the assertion — and both this result and SKILL.md said to restore it
 * with `fixtures --review` then `--apply --reviewed`. Six of eight measured products, six
 * unrelated domains, were delivered a record short anyway: five reported the record never
 * coming back (both commands answered `ok` over numbers that counted entities in a file),
 * one shipped a page graded 65 for the emptiness the missing row left, one rebuilt the
 * whole app with `redomain` to get one row back. `fixtures` has since grown the step that
 * actually replays; what had not changed is that somebody has to run it, after reading a
 * sentence, having already closed the browser.
 *
 * So it runs here. Not as advice, and not conditional on the run's verdict: a delete that
 * passed is a deletion whatever the other four flows did, and a run whose create failed
 * still has a row to put back if its delete did not. What it *is* conditional on is
 * `seedDrift` — a run that wrote nothing opens no database at all.
 *
 * Three things this cannot undo, all of them said out loud rather than papered over:
 * a record this run created is not in the plan and was never seeded, so the seeder leaves
 * it alone; a seed record this run edited has a `version` past 1 and belongs to whoever
 * changed it; and a product on the platform provider has no local database to replay into.
 */
export async function restoreSeedData(
  results, appRoot, {
    replay = replaySeedPlan, remove = removeCreatedQaRecords,
    release = releaseEditedSeedRecords, onProgress,
  } = {},
) {
  const drift = seedDrift(results);
  if (!drift) return {};
  // Out before the replay, not after. The replay reads the database back to say whether the
  // plan is whole; a QA row still sitting in it is not part of that answer, and removing it
  // afterwards would mean reporting a state nobody re-read.
  const qaRemoved = await remove(appRoot, createdRecords(results)).catch(() => null);
  // Before the replay for the stronger version of the same reason: this one does not undo
  // the edit, it makes the replay *able* to. A row released after the replay had run would
  // stay exactly as this run typed it, and the result would say it had been put back.
  const released = await release(appRoot, editedRecoveryHandles(results)).catch(() => null);
  // Never allowed to throw. The flows above are minutes of browser work and the caller's
  // actual question; losing them to a database that would not open would be this
  // instrument reporting its own failure as the product's silence.
  const seedReplay = await replay(appRoot).catch(error => ({
    status: 'blocked',
    why: `the fixture replay could not run: ${String(error?.message ?? error).slice(0, 300)}`,
  }));
  onProgress?.(`seed replay: ${seedReplay?.status ?? 'no local database to replay into'}`);
  // The plan and the data agree again only when the replay says `replayed` *and* this run
  // added nothing the plan never declared. `seedRecovery` is the path that holds whatever
  // else is true of the replay — it removes the database and lets the next `preview` boot
  // seed the plan from scratch — so it is offered exactly when something has been left
  // behind, and withheld when nothing has. A recovery step printed on every clean run is a
  // recovery step nobody reads on the run that needed it.
  //
  // Withheld too when there is no local database at all: those three paths do not exist on
  // a platform-provider product, and naming files that are not there is the same wrong
  // sentence about a database that this whole path was written to stop printing. The
  // narrative above names that product's own path instead.
  const settled = seedReplay?.status === 'replayed'
    // A create that was taken back out has left nothing behind, which is what `settled`
    // asks. Counting it as drift kept offering the database-removal recovery on runs whose
    // only outstanding change had already been undone.
    // 这一趟加进去的每一行都拿出来了 —— 判 pass 的和判 unprojected 的,一起数。
    //
    // 原来这里是两条:`drift.added === removed.length`,再加一条 `unconfirmedCreates === 0`。
    // 第二条在当时是对的:`unprojected` 的 create 根本没有清理路径,只能永久记成未结清。
    // 现在它有了(`createdRecords` 认 sentinel 把手),两条就该合成一条 —— 否则一次
    // 只写了 unprojected 的运行,`added` 是 0 而 `removed` 是 1,反倒判不出结清,
    // 于是每一趟都印那条「删掉数据库再重启」的恢复步骤,而它已经没有什么要恢复的了。
    && drift.added + drift.unconfirmedCreates === (qaRemoved?.removed ?? []).length
    && drift.unconfirmedUpdates <= (released?.released ?? []).length
    && (seedReplay.notReplayable ?? []).length === 0
    && (seedReplay.notRefreshed ?? []).length === 0;
  return {
    mutatesSeedData: `This run ${drift.changes} — that is the assertion, not a side effect. `
      + replayNarrative(drift, seedReplay, qaRemoved, released),
    ...((qaRemoved?.removed ?? []).length > 0 || qaRemoved?.kept || qaRemoved?.status
      ? { qaRecordsRemoved: qaRemoved }
      : {}),
    ...((released?.released ?? []).length > 0 || released?.status
      ? { qaEditsReleased: released }
      : {}),
    ...(seedReplay ? { seedReplay } : {}),
    ...(seedReplay && !settled
      ? {
        seedRecovery: {
          stop: 'nocode preview — stop it first; the seeder only runs at server start',
          remove: SEED_DATABASE.map(name => path.join(appRoot, '.data', name)),
          start: 'nocode preview <root>',
        },
      }
      : {}),
  };
}
