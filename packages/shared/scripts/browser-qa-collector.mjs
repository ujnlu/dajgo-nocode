import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { projectedColumns, SURFACE_PROJECTION_PATH } from './surface-projection.mjs';
import { frameFill } from './frame-fill.mjs';
import { inspectVisualFloor } from './visual-floor-signal.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BROWSER_QA_POLICY_VERSION,
  MOBILE_PENDING_STATUS,
  computeAppBuildDigest,
  viewportDeferred,
} from './browser-qa-evidence.mjs';
import { previewRootServiceable } from './preview-server.mjs';
import {
  collectionPlanDigest,
  familyOwnership,
  incrementalBrowserQaDecision,
  mergeViewportArtifacts,
  mergeViewportEvidence,
  sliceContractExpectations,
} from './browser-qa-incremental.mjs';
import { browserRuntimePreflight } from './browser-runtime.mjs';
import { contractRequiresRoleSwitcher, readCompiledNavigation } from './contract-runtime.mjs';
import { declaredScopeFields, recordScopeValue } from './compile-contract-app.mjs';

export { browserRuntimePreflight } from './browser-runtime.mjs';
export { MOBILE_PENDING_STATUS, mobileCollectionPending } from './browser-qa-evidence.mjs';

const VIEWPORTS = {
  desktop: { width: 1280, height: 720, isMobile: false, hasTouch: false },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true },
};

const TERMINAL_KINDS = new Set(['surface', 'form', 'navigation', 'state', 'download', 'denial']);
const MAP_PROVIDER_READY_TIMEOUT_MS = 10_000;

export const INTERACTIVE_CONTROL_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"]):not([aria-hidden="true"])',
  'select:not([aria-hidden="true"])',
  'textarea:not([aria-hidden="true"])',
  '[role="button"]:not([aria-hidden="true"])',
  '[role="link"]:not([aria-hidden="true"])',
  '[tabindex]:not([tabindex="-1"]):not([aria-hidden="true"])',
].join(', ');
export const RECORD_DETAIL_LINK_SELECTOR = 'a[href]:not([href^="mailto:"]):not([href^="tel:"])';

// A surface that invites a click and cannot take one.
//
// `inertActionFailures` reads *text*: a bare `<div>处理</div>` is caught because the
// label looks like a command. `visibleInertControls` reads `[inert]`. Neither sees the
// shape a generated app actually shipped -- a 通知中心 panel of 待处理提醒 cards,
// bordered, hover-lit, cursor-pointer, one of them reading `合同待办 / 飞书待办将在
// 审批节点变化后自动推送` -- because the labels are nouns and the cards are plain divs.
// Clicking them did nothing, and every check passed.
//
// `cursor: pointer` on a non-interactive element is the signal, and it is the author's
// own statement of intent: the style says "this is clickable" in the one place a
// browser can read it. Cheap to satisfy honestly -- make it a button, or stop styling
// it as one -- and it is exactly what the reader of the page believed.
//
// The exclusions are the places `cursor: pointer` is correct without a handler on the
// element itself: a `label` clicks its input, a `summary` opens its `details`, and a
// wrapper whose child is the real control.
export function pointerInertControl({ tagName, role, cursor, insideInteractive, hasHandlerHint }) {
  if (cursor !== 'pointer') return false;
  if (insideInteractive || hasHandlerHint) return false;
  if (['label', 'summary', 'option'].includes(String(tagName).toLowerCase())) return false;
  return !['button', 'link', 'menuitem', 'option', 'tab', 'checkbox', 'radio', 'switch']
    .includes(String(role ?? ''));
}
const ROLE_SWITCHER_SELECTOR = [
  '[data-role-switcher="true"]',
  'select[aria-label*="角色"]',
  'select[aria-label*="账号"]',
  'select[aria-label*="身份"]',
  'select[aria-label*="account" i]',
  'select[aria-label*="role" i]',
].join(',');
export const ROLE_NAVIGATION_TARGET_SELECTOR = 'nav [data-view-target], [role="navigation"] [data-view-target], [data-result-selector-group="business-navigation"] [data-view-target]';
const ROLE_NAVIGATION_VISIBLE_TARGET_SELECTOR = ROLE_NAVIGATION_TARGET_SELECTOR
  .split(', ')
  .map(selector => `${selector}:visible`)
  .join(', ');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

async function readJsonIfExists(target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// The identity of what is being audited, with the port left out of it.
//
// The port is not a property of the app. Forge starts the preview, and `startPreview`
// shifts to the next free port whenever the one it asked for is busy -- which, on a run
// building two products, is most rounds. Keyed on the whole URL, every shift read as "a
// different target" and invalidated both the replay cache and the incremental ledger.
//
// Measured on an 86-minute two-app run: the preview alternated 4310 / 4311 / 4325 and
// `incrementalBrowserQaDecision` answered `full` on all 23 browser passes -- one of them
// 118 seconds -- because `ledger.targetUrl` never matched twice in a row. Incremental
// collection has never once engaged in a recorded run, and this is why.
//
// What the port was standing in for is served by the checks that actually do it:
// `previewRootServiceable` refuses a target that is not serving this app's client shell,
// the ledger lives inside the app's own `.manus/`, and `buildDigest` covers the source.
// A different host or path is still a different target and still invalidates.
export function targetIdentity(targetUrl) {
  try {
    const url = new URL(String(targetUrl));
    return `${url.protocol}//${url.hostname}${url.pathname.replace(/\/$/u, '')}`;
  } catch {
    return String(targetUrl ?? '');
  }
}

export async function browserQaCacheKey({ appRoot, targetUrl, plan, collectorSource }) {
  return {
    schemaVersion: 2,
    policyVersion: BROWSER_QA_POLICY_VERSION,
    collectorDigest: sha256(collectorSource ?? await readFile(fileURLToPath(import.meta.url))),
    buildDigest: await computeAppBuildDigest(path.resolve(appRoot)),
    target: targetIdentity(targetUrl),
    planDigest: sha256(JSON.stringify(stable(plan))),
  };
}

function declaredRoles(app) {
  const source = app?.roles?.roles ?? app?.roles ?? {};
  if (Array.isArray(source)) {
    return source.map(role => typeof role === 'string' ? role : role?.id).filter(Boolean);
  }
  return Object.keys(source).filter(role => !['accessPolicy', 'defaultRole', 'roles'].includes(role));
}

export function mutationCapabilityRoles(roleContract, entityName, capability) {
  const source = roleContract?.roles ?? roleContract ?? {};
  if (Array.isArray(source)) return [];
  return Object.entries(source)
    .filter(([role]) => !['accessPolicy', 'defaultRole', 'roles'].includes(role))
    .filter(([, definition]) => definition?.access === '*' || definition?.access === true
      || Boolean(definition?.entities?.[entityName]?.[capability]))
    .map(([role]) => role);
}

export function persistenceVerificationRoles(roleContract, entityName, capability) {
  const capableRoles = mutationCapabilityRoles(roleContract, entityName, capability);
  const readableRoles = new Set(mutationCapabilityRoles(roleContract, entityName, 'read'));
  return [
    ...capableRoles.filter(role => readableRoles.has(role)),
    ...capableRoles.filter(role => !readableRoles.has(role)),
  ];
}

export function navigationViewIdsForRole(navigation, role, roleContract) {
  const roles = roleContract?.roles ?? {};
  const allowsEntityCapability = (roleId, entityName, capability = 'read', visiting = new Set()) => {
    if (!entityName) return true;
    if (visiting.has(roleId)) return false;
    const definition = roles[roleId];
    if (definition?.access === '*' || definition?.access === true) return true;
    if (definition?.entities?.[entityName]?.[capability]) return true;
    const parents = Array.isArray(definition?.inherits)
      ? definition.inherits
      : definition?.inherits
        ? [definition.inherits]
        : [];
    const nextVisiting = new Set(visiting).add(roleId);
    return parents.some(parent => allowsEntityCapability(String(parent), entityName, capability, nextVisiting));
  };
  const allowedByInheritance = (declaredRoles, roleId, visiting = new Set()) => {
    if (declaredRoles.includes(roleId)) return true;
    if (visiting.has(roleId)) return false;
    const definition = roles[roleId];
    if (definition?.access === '*') {
      const declaresPeerWildcardRole = declaredRoles.some(declaredRole =>
        declaredRole !== roleId && roles[declaredRole]?.access === '*',
      );
      if (declaresPeerWildcardRole) return false;
      return !declaredRoles.includes(roleContract?.defaultRole);
    }
    const parents = Array.isArray(definition?.inherits)
      ? definition.inherits
      : definition?.inherits
        ? [definition.inherits]
        : [];
    const nextVisiting = new Set(visiting).add(roleId);
    return parents.some(parent =>
      allowedByInheritance(declaredRoles, String(parent), nextVisiting),
    );
  };
  return navigation
    .filter(item => {
      if (!(item.roles.length === 0 || allowedByInheritance(item.roles, role))) return false;
      // A multi-entity view is reachable if the role can exercise its capability on
      // ANY of the entities it renders -- not only `entityName`, which is first-entity-
      // only and would read a role as unauthorized for a view whose other entities it
      // legitimately reads. `entityNames` is absent only from navigation objects this
      // module didn't build itself; falling back to the single name there is exact,
      // not an approximation.
      const names = Array.isArray(item.entityNames) && item.entityNames.length > 0
        ? item.entityNames
        : [item.entityName];
      // A navigation entry is legitimate when the role can exercise ANY capability the
      // view offers it, so `entityCapability` reads as a list. A string -- what every
      // caller outside this module's own `navigation.map` passes -- is that list with one
      // member, so nothing about those callers changes.
      //
      // The single capability it used to be was `read`, and that is the wrong question
      // for a role holding `create` and not `read`. Measured on a generated consumer app:
      // `visitor` holds `Tasting: {read: false, create: true}`, the booking page is an
      // `EntityList` (so the `EntityForm` branch below never applied), and the renderer
      // serves that role a working booking form -- one `create` control, no records, no
      // denial. This check called it `role-navigation-mismatch` and blocked the release,
      // naming the navigation as the thing to fix when the navigation was the one part
      // that was right: removing the entry would have taken away the only route to a
      // grant the contract makes.
      const capabilities = Array.isArray(item.entityCapability)
        ? item.entityCapability
        : [item.entityCapability];
      return names.some(name =>
        capabilities.some(capability => allowsEntityCapability(role, name, capability)));
    })
    .map(item => item.viewId)
    .sort();
}

// A navigation item may deliberately put its subject persona before an administrator:
// `我的库存` lists consignor before admin because the scoped portal must be audited as
// the consignor, not as the wildcard role that sees the same rows as the back office.
// Capability filtering still decides who is eligible; this only restores the order the
// contract author gave those eligible roles after the global role walk reordered them.
export function prioritizeAuditRoles(eligibleRoles, declaredOrder) {
  const priority = new Map((declaredOrder ?? []).map((role, index) => [role, index]));
  return [...(eligibleRoles ?? [])].sort((left, right) =>
    (priority.get(left) ?? Number.MAX_SAFE_INTEGER)
      - (priority.get(right) ?? Number.MAX_SAFE_INTEGER));
}

export function auditRoleNeedsActivation(activeRole, auditRoles) {
  const preferred = Array.isArray(auditRoles) ? auditRoles[0] : null;
  return Boolean(preferred && activeRole !== preferred);
}

function contractViews(app) {
  const views = [];
  const visit = view => {
    if (!view || typeof view !== 'object') return;
    if (typeof view.id === 'string') views.push(view);
    for (const child of view.children ?? []) visit(child?.inline ?? child);
  };
  for (const view of app?.views ?? []) visit(view);
  return views;
}

function firstViewEntity(view) {
  if (!view || typeof view !== 'object') return '';
  if (typeof view.entity === 'string' && view.entity.trim()) return view.entity;
  for (const child of Object.values(view)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const entity = firstViewEntity(item?.inline ?? item);
        if (entity) return entity;
      }
    } else if (child && typeof child === 'object') {
      const entity = firstViewEntity(child.inline ?? child);
      if (entity) return entity;
    }
  }
  return '';
}

// A multi-entity Dashboard renders every one of `view.entities`, not only the first --
// `view.entity` is a compiler-synthesized convenience equal to `entities[0]`, useful as
// a default when only one name is needed, wrong wherever "can this role reach this
// view" is the actual question. A role with read on `entities[1]` but not `entities[0]`
// legitimately belongs on the page; gating navigation on `firstViewEntity` alone reads
// that role as unauthorized for a view it correctly renders content from. Found via a
// role-scoped 8-role/59-view app where `service-manager` reads `BanquetOrder` and
// `DiningTable` but not `SalesOpportunity` (entities[0]) on `banquet-booking-desk`: the
// role legitimately sees the page, and this function's single-name callers disagreed.
function viewEntityNames(view) {
  if (Array.isArray(view?.entities) && view.entities.length > 0) {
    return view.entities.filter(name => typeof name === 'string' && name.trim());
  }
  const entity = firstViewEntity(view);
  return entity ? [entity] : [];
}

export function entityProjectionViewIds(views, entityName) {
  return views
    .filter(view => firstViewEntity(view) === entityName)
    .map(view => view.id)
    .filter(Boolean);
}

export function prioritizedProjectionViewIds(views, entityName, activeViewId) {
  return [
    activeViewId,
    ...entityProjectionViewIds(views, entityName).filter(viewId => viewId !== activeViewId),
  ].filter(Boolean);
}

// The two element shapes a lifecycle state is drawn in, and the two things
// `data-field-value` means.
//
// `[data-field-name="X"] [data-field-value]` reads a value *nested* under its field
// marker. The generated template does not nest them: `record-fields.tsx`,
// `record-cards.tsx` and the board card in `entity-view-adapters.tsx` all draw a
// `dt`/`dd` pair, so the value is the field marker's *sibling* and this selector reached
// none of them. The adjacent-sibling arm and the `[data-field-value="${stateField}"]`
// arm are the same pair read the two ways it is actually written.
//
// `[data-field-value="${stateField}"]` looks wrong until you know what that attribute
// holds. In `assets/manus-web-dev/BusinessComponents` it holds the value
// (`data-field-value={String(record.values[fields.status])}`); in the generated template
// it holds the *field name* (`data-field-value={field.name}`) and the value is the text
// inside. Both families are in this repo and both are read by this collector, so the
// attribute is treated here as what it reliably is in both -- a marker naming the field
// -- and never as the value. `stateValueFromMarkers` below is where that rule lives.
export function stateValueSelector(stateField) {
  return `[data-field-name="${stateField}"] [data-field-value], [data-field-name="${stateField}"][data-field-value], [data-field="${stateField}"][data-field-value], [data-state-field="${stateField}"], [data-field-value="${stateField}"], [data-field-name="${stateField}"] + [data-field-value]`;
}

// Which of an element's readings is the state, given only what the page shows.
//
// Split out of `readState` (inspectStateTransitionControls) so the rule can be tested
// against both marker families without a browser. The old order asked for
// `data-field-value` *first* and returned it whenever it was present, which on every
// generated app read back the string `taskState` -- the field's own name -- as if it
// were the record's state. That is worse than reading nothing: it is a confident wrong
// answer, it can never equal a declared transition's `from`, and the run is told the
// state is unreadable while the value sits in plain text one attribute away. Measured on
// `lane-prd-3-tob-content-studio`: seven board columns of cards, every one of them
// carrying its state as text, reported as
// `state-transition:task-board:state-value-unreadable:taskState`.
//
// So: a control is authoritative through its `value`, static content through its visible
// text, and the attribute is a last resort that is refused outright when it merely
// echoes the field name.
export function stateValueFromMarkers(observed, stateField) {
  if (!observed || typeof observed !== 'object') return null;
  const trimmed = value => typeof value === 'string' ? value.trim() : '';
  // A select/input/textarea shows a label and *holds* a value; its text is the option
  // list, not the selection. Asking such an element for `textContent` returns every
  // state at once.
  if (observed.isControl) {
    const control = trimmed(observed.controlValue);
    return control === '' ? null : control;
  }
  const text = trimmed(observed.text);
  if (text !== '') return text;
  const attribute = trimmed(observed.fieldValueAttr);
  // The counter-example this whole function exists for. An empty static element whose
  // `data-field-value` is the field's own name has not told us the state.
  if (attribute === '' || attribute === stateField) return null;
  return attribute;
}

function viewActionIds(view) {
  if (!view || typeof view !== 'object') return [];
  const actions = Array.isArray(view.actions)
    ? view.actions.map(action => typeof action === 'string' ? action : action?.type ?? action?.id ?? action?.name).filter(Boolean)
    : [];
  for (const value of Object.values(view)) {
    if (!Array.isArray(value)) continue;
    for (const child of value) actions.push(...viewActionIds(child?.inline ?? child));
  }
  return [...new Set(actions)];
}

// The two ways a contract says "records are created here", and only one of them was read.
//
// `actions: ['create']` is the shape a list with a create dialog declares, and it is what
// this asked for. A View whose *type* is `EntityForm` with `mode: 'create'` declares the
// same thing more directly -- the whole page is the create form -- and carries no actions
// array at all, so it was filtered out of `mutationViews` and never exercised. Measured on
// a generated coffee brand: three standalone submission pages (提交订单, 提交会员订阅,
// 提交到店预约), each with a working form and a `data-business-capability="create"` submit,
// reported as `unverifiedBusinessActionTargets` for the whole run. The navigation audit
// could see the control; nothing ever pressed it.
export function viewDeclaresCreate(view) {
  if (!view || typeof view !== 'object') return false;
  if (viewActionIds(view).some(action => /create|add|submit/iu.test(action))) return true;
  return view.type === 'EntityForm' && (view.mode ?? 'create') === 'create';
}

// The lifecycle field a create form seeds instead of asking for, or null.
//
// A booking page does not ask the person booking to pick 待确认 -- it opens there, and the
// renderer drops the field from the form for exactly that reason.
//
// "Lifecycle" is the compiled contract's own rule -- a state field with declared
// transitions -- rather than a second definition that could disagree with it. A `status`
// field with options and no transitions (a payment state, a log level) is a category the
// form must still ask for.
//
// `view` selects between two machines on one entity and nothing more. It used to gate the
// answer as well: only a View that *was* an EntityForm seeded its state, "a create dialog
// over a list keeps it". That was true of the renderer at the time and it was the defect --
// the dialog is the create surface on every list, board, gallery and dashboard there is, and
// it offered a new 事件报告 the whole eight-state machine including 已关闭. Both halves moved
// together: `record-form-dialog.tsx` now drops it everywhere, and this is the expectation
// that has to say the same thing or every one of those surfaces reports
// `missing create fields:<state>` for a control it is right not to draw.
export function seededLifecycleField({ view, entity }) {
  // An update form seeds nothing: the record already has a state, and the control that moves
  // it is the point of the page. Only `EntityForm` carries `mode`, so every other surface
  // falls through to the create reading, which is the one it has.
  if ((view?.mode ?? 'create') !== 'create') return null;
  const withTransitions = (entity?.fields ?? [])
    .filter(field => field?.name && Array.isArray(field.transitions) && field.transitions.length > 0);
  const declared = view?.stateField ?? entity?.stateField ?? null;
  if (declared) return withTransitions.some(field => field.name === declared) ? declared : null;
  return withTransitions[0]?.name ?? null;
}

/**
 * The declared fields a *create* form does not address, and is right not to.
 *
 * Three of them, and every one reads a declaration rather than guessing at intent — which is
 * why this can be an expectation at all. `filledBy` names the role that fills a field in
 * *after* the record exists (客户提问 and 教练评语 are both optional longText on one record;
 * no rule could tell them apart, so the contract says which is which). A closed field
 * offering one option is not a question. And a lifecycle opens where the machine says it
 * opens.
 *
 * Update is untouched: all three are ordinary controls on a record that exists, and an
 * update form that dropped them would be a different defect.
 */
export function createFormOmittedFields({ view, entity }) {
  const omitted = new Set();
  for (const field of entity?.fields ?? []) {
    if (!field?.name) continue;
    if (typeof field.filledBy === 'string' && field.filledBy.trim() !== '') omitted.add(field.name);
    if (Array.isArray(field.options) && field.options.length === 1) omitted.add(field.name);
  }
  const seeded = seededLifecycleField({ view, entity });
  if (seeded) omitted.add(seeded);
  return omitted;
}

export function requiresUpdateFormProjection({ view, entity, form }) {
  const actions = viewActionIds(view);
  if (!actions.some(action => /update|edit/iu.test(action))) return false;
  const hasDeclaredUpdateForm = form?.mode === 'update';
  const stateField = entity?.stateField;
  const stateDefinition = (entity?.fields ?? []).find(field => field?.name === stateField);
  const hasDeclaredTransitions = Array.isArray(stateDefinition?.transitions)
    && stateDefinition.transitions.length > 0;
  const isOwnerScopedStateRegister = view?.type === 'EntityList'
    && typeof view?.where === 'string'
    && /owner/iu.test(view.where)
    && Boolean(stateField)
    && hasDeclaredTransitions;
  return hasDeclaredUpdateForm || !isOwnerScopedStateRegister;
}

export function domainSignature(view) {
  const columns = Array.isArray(view?.columns) ? view.columns : [];
  const cardFields = Array.isArray(view?.cardFields) ? view.cardFields : [];
  const actions = Array.isArray(view?.actions) ? view.actions : [];
  const signature = [
    firstViewEntity(view),
    view?.query ?? view?.queryId ?? '',
    view?.type ?? '',
    ...columns,
    ...cardFields,
    view?.stateField ?? '',
    ...actions.map(action => typeof action === 'string'
      ? action
      : action?.type ?? action?.id ?? action?.name ?? ''),
  ].join('|');
  const childTopology = (view?.children ?? []).map(child => {
    const nested = child?.inline ?? child;
    return `${nested?.id ?? ''}:${nested?.type ?? ''}:${firstViewEntity(nested)}`;
  }).join(',');
  return childTopology ? `${signature}|children:${childTopology}` : signature;
}

// A screenshot is not an action, and it must not inherit the action budget.
//
// `page.setDefaultTimeout(plan.actionTimeoutMs ?? 5_000)` sizes clicks and waits, and
// `page.screenshot` silently inherits it -- but a screenshot waits for web fonts and
// for a stable frame, and a landing page carrying a Google Fonts stylesheet and remote
// images needs more than five seconds on a cold cache. A recorded run lost two whole
// browser passes to `page.screenshot: Timeout 5000ms exceeded` and got no product
// finding either time: the collector died before it could report one, so the run went
// reading this file to work out what had happened.
//
// `animations: 'disabled'` is the second half of the fix and pays for itself twice: it
// finishes a running CSS animation at its end state, which removes the compositor wait
// *and* makes the sha256 the caller records stable between runs.
const SCREENSHOT_TIMEOUT_MS = 20_000;
const SCREENSHOT_OPTIONS = { fullPage: false, animations: 'disabled', caret: 'hide', timeout: SCREENSHOT_TIMEOUT_MS };

async function captureViewport(page, absolutePath) {
  try {
    return await page.screenshot({ ...SCREENSHOT_OPTIONS, path: absolutePath });
  } catch (error) {
    if (!/timeout/iu.test(String(error?.message ?? error))) throw error;
    // One retry, because the usual cause is a subresource that was still arriving.
    // A second failure is a real one and is reported as it always was.
    await page.waitForTimeout(750);
    return page.screenshot({ ...SCREENSHOT_OPTIONS, path: absolutePath });
  }
}

export function updateEntryRequired({ allowEmptyUpdate, hasVisibleEmptyState }) {
  return !(allowEmptyUpdate && hasVisibleEmptyState);
}

// `mutationRole` is chosen once per view, prioritizing `createRoles[0]` -- correct for
// the create branch by construction (`mutationRole` IS `createRoles[0]` whenever
// `createRoles` is non-empty), but the update branch is not guaranteed the same role
// even has update. A role that can create but not update (a real, valid split: a
// front-desk role logs new records, only a back-office role edits them) fails this
// unconditionally otherwise, for every view where that split happens to put a
// create-only role first. `updateRoles.length === 0` -- no reachable role has update at
// all -- is a different, real problem and still requires an update entry; only "some
// other role can, this one legitimately can't" is exempted.
export function updateRoleCoversMutation({ updateRoles, mutationRole }) {
  return updateRoles.length === 0 || updateRoles.includes(mutationRole);
}

// A role the contract denies `read` on this entity, navigated straight to the View's own
// URL rather than through its nav menu -- the vector `inspectContractRoles`'s
// click-through-nav loop cannot see, since a role's own navigation never lists a View it
// is not meant to reach in the first place, and a menu correctly hiding a link says
// nothing about what typing the URL directly still returns. Report-only: this asks a
// different, newer question than the existing role/navigation checks, and nothing here
// yet knows whether the platform's own domain API already refuses the read server-side --
// see `explain "read access leak"`.
// The two refusal surfaces a denied route can render, and they are not the same one.
// `ReadGate` (actor.tsx) marks an entity this role may not read with `data-read-denied`;
// `ViewRenderer`'s `RouteDenied` marks a whole page this role may not open with
// `data-route-denied`. A check that knows only the first cannot see the second.
export const READ_REFUSAL_SELECTOR = '[data-route-denied], [data-read-denied]';

// The controls that mean "open this record", as the record-interaction probe below
// accepts them (see the `recordIsSafeTarget`/`target` pair in the walk). Exported
// because `bench/flows.mjs` walks the same records from outside this file, and it
// listed only `[data-action="select"]` from memory -- a marker the template
// deliberately stopped putting on rows and cards, because it is also the first entry
// in `UPDATE_ENTRY_SELECTOR` and made the update probe click a read-only detail
// dialog. `record-table.tsx` and `record-cards.tsx` both carry
// `data-record-detail-target` instead, so the outside walk matched nothing and
// reported every update and lifecycle flow as "no record entry" -- on an app whose
// records open correctly under a human click.
export const RECORD_ENTRY_SELECTOR = '[data-action="select"], [data-action="select-entry"], [data-record-detail-target]';

// What an absent `[data-view-id]` surface means, which is the question the read-access
// check used to answer by `continue` -- silently, and identically for both answers.
//
// A route-level refusal renders `RouteDenied`, and `RouteDenied` has no `data-view-id`
// of its own: it is a refusal, not a View. So on every product that enforces denial at
// the route (the common shape -- `viewReachableBy` refuses before a structure renders),
// the surface lookup found nothing and the loop skipped, reporting zero findings. Zero
// findings from a check that never ran is indistinguishable from zero findings from a
// check that passed, and the second is what it was read as.
//
// Now the absence is resolved rather than skipped: a refusal marker is positive evidence
// the route was correctly refused, and no surface *and* no refusal is a real gap -- the
// page rendered neither the View nor a denial, which is the one outcome nobody can
// account for.
export function readAccessSurfaceOutcome({ role, viewId, entity, surfacePresent, refused }) {
  if (surfacePresent) return null;
  if (refused) return `verified-read-refusal:${role}:${viewId}`;
  return `read-access-unverifiable:${role}:${viewId}:${entity}`;
}

export function readAccessLeakFinding({ role, viewId, entity, recordIds, emptyState }) {
  if (emptyState) return null;
  const visible = (recordIds ?? []).filter(Boolean);
  if (visible.length === 0) return null;
  return `read-access-leak:${role}:${viewId}:${entity}:records-visible=${visible.length}`;
}

// The mirror of the leak: a grant with nowhere to spend it.
//
// A role that cannot read an entity but CAN create it has exactly one page where that
// grant lives -- the navigated View over that entity -- and nothing before this asked
// whether the page serves it. `navigationViewIdsForRole` used to answer a related
// question by refusing the navigation entry, which named the wrong half: it read as
// "this destination should not be listed" when the destination was right and the page
// was the thing to look at. Now that the entry is admitted, this is what stands behind
// it, and it asserts the mechanism rather than the list -- the page either offers a way
// to create or it does not, and that is visible in the DOM.
//
// Report-only, like its sibling. Failing open is deliberate everywhere it can: a role
// with no create grant, or a page whose surface could not be read, produces nothing.
export function createGrantSurfaceFinding({ role, viewId, entity, createGranted, hasCreateSurface }) {
  if (!createGranted || hasCreateSurface) return null;
  return `create-grant-unreachable:${role}:${viewId}:${entity}`;
}

// Both authored shapes of an update entry, because both ship.
//
// `recordEntryProps` goes on the row wrapper and carries `data-action="select"`.
// `ActionButton` puts `data-business-action` on the button itself, which the
// descendant form `[data-business-action="update"] button` cannot match -- a button is
// not a descendant of itself -- so a row whose edit control is an `ActionButton`
// matched nothing and reported `missing update entry` while working perfectly under a
// human click.
export const UPDATE_ENTRY_SELECTOR = [
  '[data-action="select"]:visible',
  '[data-business-action="update"] button:visible',
  'button[data-business-action="update"]:visible',
  'a[data-business-action="update"]:visible',
  '[role="button"][data-business-action="update"]:visible',
  '[data-update-entry-picker="true"] select:visible',
].join(', ');

// What to click once the entry is found, when the entry is a wrapper.
export const UPDATE_ENTRY_CONTROL_SELECTOR = [
  'button:visible',
  'a[href]:visible',
  '[role="button"]:visible',
  'select:visible',
  'input[type="submit"]:visible',
].join(', ');

const SELF_CLICKABLE_UPDATE_ENTRY_TAGS = new Set(['button', 'a', 'select', 'input']);

export function selfClickableUpdateEntry({ tagName, role }) {
  return SELF_CLICKABLE_UPDATE_ENTRY_TAGS.has(String(tagName ?? '').toLowerCase())
    || String(role ?? '') === 'button'
    || String(role ?? '') === 'link';
}

// The control the author wired, not the box around it.
//
// Clicking the wrapper was a silent no-op whenever the wrapper's centre was not over
// the button. `<div className="mb-4 flex justify-end" {...recordEntryProps(id)}>` is
// the canonical "button on the right": full width, content pushed to one end, centre
// over empty space. Playwright's hit-target check passes -- the div is its own target
// -- the click dispatches on the div, no handler runs, and the pass reports
// `missing update form` against an edit button that works.
//
// Reading the identity off the wrapper was the same mistake one step later. The
// exercised target key was built from the wrapper's concatenated `textContent`, so it
// never matched the key the visible audit built from the button, and
// `unverifiedBusinessActionTargets: <view>:update:<label>` survived every edit that
// closed the form failure. One measured run alternated between those two failures for
// 13 browser rounds over 31 minutes: adding the attribute to the button produced
// `missing update entry`, moving it to the wrapper produced `missing update form`, and
// nothing the run could write satisfied both.
export async function updateEntryControl(entry) {
  const shape = await entry.evaluate(element => ({
    tagName: element.tagName.toLowerCase(),
    role: element.getAttribute('role'),
  }));
  if (selfClickableUpdateEntry(shape)) return entry;
  const control = entry.locator(UPDATE_ENTRY_CONTROL_SELECTOR).first();
  if (await control.count() > 0 && await control.isVisible()) return control;
  return entry;
}

// The scaffold's client/index.html loads its font stylesheet from Google Fonts, and the
// compiled theme adds the families the visual recommendation asks for. A QA sandbox
// without DNS answers every one of them with net::ERR_NAME_NOT_RESOLVED, and the
// browser's console line for a failed subresource carries no URL -- so the release was
// blocked by an error that names no asset, on a link the scaffold owns and no batch is
// allowed to write. Attribute the failure to the host that failed instead, keep every
// other failed request blocking, and let an unreachable font degrade typography rather
// than the release.
// The photograph hosts are here for the same reason the font hosts are, one step
// further on. A release blocked because a sandbox has no DNS is a release blocked
// over the network, not over the product -- and while that was true of every image
// host, the safe way to fill an `image` field was to draw one, which is how a menu
// of geometric plates ships. These two are the hosts the catalogue itself serves
// from (358 entries on unsplash, 2 on pexels); unreachable, they degrade the
// picture. An HTTP error from them is a different path and still blocks.
export const TEMPLATE_REMOTE_ASSET_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'images.unsplash.com',
  'images.pexels.com',
]);

// Only the failures that mean "this environment cannot reach that host". A refused
// connection or an aborted request still says something about the app, so neither is
// reclassified here.
const OFFLINE_NETWORK_FAILURE =
  /net::ERR_(?:NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED)/u;

export function offlineNetworkFailure(text) {
  return OFFLINE_NETWORK_FAILURE.test(String(text ?? ''));
}

export function unattributedNetworkConsoleError(text) {
  const message = String(text ?? '');
  // Chromium's resource line never includes the URL. The requestfailed listener below
  // sees the same event with its URL and either attributes it to app-owned infrastructure
  // or recognises a template-owned remote asset. Keeping this anonymous copy as well
  // turns one network event into two findings and, for a remote photograph, turns an
  // explicitly degradable asset into an app blocker because the useful half was ignored.
  return /failed to load resource/iu.test(message) && /(?:net::ERR_|ECONN)/iu.test(message);
}

// Null means "not the app's defect": the template put that host in the page. Anything
// else keeps blocking, and now names the asset the console line never did.
export function remoteAssetFailure({ url, failureText }) {
  let host = '';
  let target = String(url ?? '');
  try {
    const parsed = new URL(target);
    host = parsed.host;
    target = `${parsed.host}${parsed.pathname}`;
  } catch {
    // an unparseable url is reported as it arrived
  }
  if (TEMPLATE_REMOTE_ASSET_HOSTS.has(host)) return null;
  return `${target} could not be loaded (${failureText}); serve this asset from the app instead of a remote host`;
}

export function shouldCaptureConsoleMessage({ type, text = '', suppressExpectedNavigationErrors, navigationGrace = false }) {
  if (type !== 'error' || suppressExpectedNavigationErrors) return false;
  // The requestfailed handler reports the same failure with the host that failed.
  if (unattributedNetworkConsoleError(text)) return false;
  return !(navigationGrace && /failed to fetch/iu.test(text));
}

// A tRPC rejection answers with a nested envelope whose `stack` is longer than
// every other field combined, so slicing the body spent the whole budget on frames
// from inside the generated app and cut the one sentence naming the cause mid-word
// ("...MemorialDeceased.slug is requir"). Report what the server stated, with the
// frames dropped (SOURCES.md: unsatisfiable create contract).
const STACK_VALUE = /"stack":\s*"(?:[^"\\]|\\.)*"/gu;

export function withoutStackFrames(text) {
  return String(text ?? '').split(/\n\s*at\s/u)[0].trim();
}

// React reports an uncaught render error through console.error("%o\n\n%s\n\n%s\n",
// error, componentStack, …), so the browser's console text is a run of format
// specifiers followed by the sentence and the frames naming the view that threw.
// Dropping every frame left a recorded run holding one line — "%o\n\n%s\n\n%s\n
// TypeError: Cannot read properties of undefined (reading 'fullName')" — as the stated
// cause of eleven downstream findings: the property is named, the file is not, and the
// repair phase can only grep for it. Keep the sentence and the first app frames behind
// it: the location, not the trace.
const CONSOLE_FORMAT_SPECIFIERS = /^(?:\s*%[a-z])+\s*/iu;
const VENDOR_FRAME = /node_modules|\/@vite\/|\/@react-refresh|\/\.vite\/deps\//u;

function frameSource(target) {
  const [, file, line] = String(target).match(/^(.*?):(\d+)(?::\d+)?$/u) ?? [];
  if (!file) return '';
  const withinApp = file.replace(/^[a-z][\w+.-]*:\/\/[^/]*/iu, '').split('?')[0];
  const segments = withinApp.split('/').filter(Boolean);
  return segments.length > 0 ? `${segments.slice(-3).join('/')}:${line}` : '';
}

export function crashOrigin(text, limit = 2) {
  const origins = [];
  for (const frame of String(text ?? '').split(/\n\s*at\s/u).slice(1)) {
    const line = frame.split('\n')[0].trim();
    if (!line || VENDOR_FRAME.test(line)) continue;
    const named = line.match(/^(.*?)\s*\((.+)\)$/u);
    const source = frameSource(named ? named[2] : line);
    if (!source) continue;
    const name = named?.[1] ?? '';
    const origin = (/^[A-Za-z_$][\w$.]*$/u.test(name) ? `${source} in ${name}` : source).slice(0, 80);
    if (!origins.includes(origin)) origins.push(origin);
    if (origins.length === limit) break;
  }
  return origins;
}

export function consoleErrorDetail(text, limit = 240) {
  const raw = String(text ?? '');
  const message = withoutStackFrames(raw.replace(CONSOLE_FORMAT_SPECIFIERS, ''));
  const origins = crashOrigin(raw);
  const suffix = origins.length > 0 ? ` (${origins.join('; ')})` : '';
  // The origin is the half the handoff was missing, so it keeps its room and the
  // sentence takes what is left of the per-problem budget.
  const room = Math.max(40, limit - suffix.length);
  return message.length > room
    ? `${message.slice(0, room - 1).trimEnd()}…${suffix}`
    : `${message}${suffix}`;
}

function statedErrorCauses(value, causes = []) {
  if (Array.isArray(value)) {
    for (const item of value) statedErrorCauses(item, causes);
    return causes;
  }
  if (!value || typeof value !== 'object') return causes;
  const error = value.error ?? value;
  const payload = (error && typeof error === 'object' && error.json) || error;
  const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
  const code = typeof payload?.data?.code === 'string' ? payload.data.code : '';
  if (message) causes.push(code ? `${code}: ${message}` : message);
  return causes;
}

export function serverErrorDetail(body, limit = 200) {
  const raw = String(body ?? '');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // a non-JSON answer (HTML error page, plain text) still carries its first line
  }
  const causes = parsed === undefined ? [] : [...new Set(statedErrorCauses(parsed))];
  const detail = causes.length > 0
    ? causes.join('; ')
    : withoutStackFrames(raw.replace(STACK_VALUE, '"stack":"<frames omitted>"'));
  const collapsed = detail.replace(/\s+/gu, ' ').trim();
  return collapsed.length > limit ? `${collapsed.slice(0, limit - 1).trimEnd()}…` : collapsed;
}

export function markExpectedNavigationGrace(navigationErrorState, now = Date.now()) {
  navigationErrorState.suppressExpectedNavigationErrors = false;
  navigationErrorState.ignoreFailedFetchUntil = now + 750;
  return navigationErrorState.ignoreFailedFetchUntil;
}

export function businessActionLabelFor({ declaredLabel, accessibleLabel }) {
  return declaredLabel || accessibleLabel;
}

export const DOMAIN_FACT_SEMANTIC_ATTRIBUTES = [
  'data-view',
  'data-view-type',
  'data-contract-view',
  'data-map-provider',
  'data-map-status',
  'data-result-selector-group',
];

// What the first screen of a contract View is allowed to be.
//
// A delivered resource library reproduced its comp's hero band — eyebrow, title,
// subtitle, four markers, the line-art illustration — and stopped: the band that fills
// 20% of the comp's frame was delivered as 100% of the first viewport, with the search,
// the categories and the resource cards the comp actually draws somewhere below the
// fold behind a button. Every gate passed. The house style carried perfectly, which is
// exactly why it read as designed while showing nothing; and the density check reads
// the whole surface, fold included or not, so a page that is a full-height hero over a
// full catalogue measures as carrying plenty.
//
// The fold is where the check has to stand, and the question is what the reader can DO
// there: a record, a bound field value, a form control, a search box, a declared empty
// state, a map — or a real body of reading, which is what a help or document View
// legitimately leads with. A title, a subtitle, four badges, two navigation buttons and
// an illustration are all *about* the product; the reported fold carried ~90 characters
// of them and nothing else. Decoration is not subtracted — it is simply not counted.
export const FOLD_WORK_SELECTOR = [
  '[data-record-id]',
  '[data-field-value]',
  '[data-empty-state]',
  '[data-view="EntityForm"]',
  'table',
  '[data-map-provider]',
  '[role="alert"]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
].join(', ');

// Below this, the fold is announcing the page rather than being it. The reported hero
// fold measured ~90 visible characters; a help article's first screen carries several
// hundred.
export const FOLD_PROSE_FLOOR = 240;

export function foldFailure({ viewId, hasWork, proseCharacters }) {
  if (hasWork || proseCharacters >= FOLD_PROSE_FLOOR) return null;
  return `${viewId} first screen carries no business surface — no record, field, form, `
    + 'search or empty state is visible before scrolling, and at '
    + `${proseCharacters} character(s) it is not a reading page either: the fold is a `
    + 'full-viewport hero announcing the product instead of showing it';
}

// Measured on the page at scroll 0, against the viewport rather than the surface: the
// question is what the reader sees first, not what the page contains.
export async function foldAudit(page, workSelector = FOLD_WORK_SELECTOR) {
  return page.evaluate(selector => {
    const viewportHeight = window.innerHeight;
    const inFold = rect => rect.width > 0 && rect.height > 0 && rect.top < viewportHeight;
    const visible = element => {
      const style = window.getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0;
    };
    const hasWork = [...document.querySelectorAll(selector)]
      .some(element => visible(element) && inFold(element.getBoundingClientRect()));
    let proseCharacters = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim();
      if (!text || !node.parentElement) continue;
      if (!visible(node.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (inFold(rect)) proseCharacters += text.length;
    }
    return { hasWork, proseCharacters };
  }, workSelector);
}

// The house style, measured on the page instead of remembered from the comp.
//
// `forge design` now measures four of `references/design-pass.md`'s six decisions off the
// chosen comp and `scaffold` prints them back as values, so the author is told the face a
// page title takes, the frame around a record and the shape of a command. Nothing looked
// at whether the pages did it. A delivered restaurant shipped a sans-serif page title on
// one surface and a serif on the next, square buttons here and rounded there, and a Latin
// eyebrow on one dialog only -- fifteen pages that read as fifteen products, past every
// gate, because every gate reads one page at a time.
//
// This is the only thing in the pass that compares two pages. It runs on the surface the
// destination already opened, so it costs no extra navigation.
// The sample itself, lifted out of the `evaluate` call so it can be run against a DOM in a
// test rather than only against a browser. It closes over nothing and is passed by
// reference, which is what Playwright serialises; keep it that way.
export function sampleHouseStyle(element) {
  const px = value => Math.round(Number.parseFloat(value) || 0);
  const face = value => String(value).split(',')[0].trim().replace(/^["']|["']$/gu, '');
  const laidOut = [...element.querySelectorAll('*')].filter(node => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
  const texts = laidOut.filter(node => [...node.childNodes]
    .some(child => child.nodeType === 3 && child.textContent.trim()));
  let biggest = null;
  let heading = null;
  const ink = new Map();
  for (const node of texts) {
    const style = window.getComputedStyle(node);
    const size = px(style.fontSize);
    if (!biggest || size > biggest.size) biggest = { style, size };
    // The page's heading, when it has one. `biggest` -- the largest text on the page --
    // was standing in for it, and on a dashboard that is never the title: the count a
    // dashboard is *about* is set one step larger than the page title and in the utility
    // face, so every dashboard in the corpus reported its own numeral as "the face a page
    // title is set in" and disagreed with every other page in the product. Measured on a
    // real ToC storefront: 30px `IBM Plex Mono` numerals on the operations page against a
    // 24px `Source Serif 4` <h1> that agreed with all seventeen other routes.
    //
    // Shallowest level wins, largest within a level, so an `<h2>` section title cannot
    // outvote the `<h1>` above it and a page of `<h2>`s still answers the decision.
    const level = node.matches('h1') ? 1
      : node.matches('h2') ? 2
        : node.matches('[role="heading"]') ? (Number(node.getAttribute('aria-level')) || 2) : 0;
    if (level > 0 && (!heading || level < heading.level
      || (level === heading.level && size > heading.size))) {
      heading = { style, size, level };
    }
    const characters = [...node.childNodes]
      .filter(child => child.nodeType === 3)
      .reduce((total, child) => total + child.textContent.trim().length, 0);
    const key = face(style.fontFamily);
    ink.set(key, (ink.get(key) ?? 0) + characters);
  }
  const commonest = entries => [...entries].sort((left, right) => right[1] - left[1])[0] ?? null;
  const frames = new Map();
  const commands = new Map();
  for (const node of laidOut) {
    const style = window.getComputedStyle(node);
    const box = node.getBoundingClientRect();
    const label = [...node.childNodes]
      .filter(child => child.nodeType === 3)
      .map(child => child.textContent.trim())
      .join(' ')
      .trim();
    const solid = style.backgroundColor !== 'rgba(0, 0, 0, 0)'
      && style.backgroundColor !== 'transparent'
      && (!node.parentElement
        || window.getComputedStyle(node.parentElement).backgroundColor !== style.backgroundColor);
    // The tag-matched branch trusts the element (a real `<button>` is a command whether
    // or not it happens to look clickable). The visual-heuristic branch has no such
    // guarantee -- a status/category chip (short label, solid fill, generous padding)
    // passes every one of those checks while being pure decoration, nothing bound to
    // it. `cursor: pointer` is the one signal here that distinguishes "styled like a
    // command" from "is one": a read-only page's badges outnumbering its one real
    // button was enough to make the chip's pill radius read as the page's dominant
    // command shape and flag it against every other page's square buttons.
    const commandish = node.matches('button, a[role="button"], [role="button"]')
      || (Boolean(label) && label.length <= 14 && solid && px(style.paddingLeft) >= 6
        && box.width <= 260 && box.height <= 72 && style.cursor === 'pointer');
    if (commandish) {
      // A utility control is shaped by its job, not by the product's house style: zoom
      // this image, copy this id, expand this panel. The rest of the pass already refuses
      // to call one a business action -- `visibleBusinessActionTargets` and the navigation
      // audit both drop `[data-business-utility]` descendants -- and this loop was the one
      // place that still let them vote. The shape is decided by majority, so a page that
      // draws eight square icon buttons around a gallery and two rounded calls to action
      // reported the icons: `home` measured `r0|none` against seventeen routes at `r4|none`
      // and one acceptance blocker landed on a page whose design was correct. Skipped
      // rather than reshaped -- they are still not record frames either.
      if (node.closest('[data-business-utility]')) continue;
      const shape = `r${px(style.borderTopLeftRadius)}|${style.textTransform}`;
      commands.set(shape, (commands.get(shape) ?? 0) + 1);
      continue;
    }
    const boxed = style.borderTopWidth !== '0px' || px(style.borderTopLeftRadius) > 0
      || style.boxShadow !== 'none';
    if (!boxed || box.width < 120 || box.height < 60) continue;
    // Radius, whether it is bordered and whether it is raised. Not the colours: a
    // dashboard tile and a list row can legitimately sit on different grounds, and the
    // shape is the decision `design-pass.md` says has one answer.
    const shape = `r${px(style.borderTopLeftRadius)}`
      + `|border:${style.borderTopWidth === '0px' ? 'no' : 'yes'}`
      + `|shadow:${style.boxShadow === 'none' ? 'no' : 'yes'}`;
    frames.set(shape, (frames.get(shape) ?? 0) + 1);
  }
  return {
    // The role a page title takes, not its size: a dashboard heading and a detail
    // heading are allowed to differ in scale and not in face. Read off the heading the
    // page declares, and only off the largest text when it declares none -- see the note
    // beside `heading` above for what the size proxy was actually measuring.
    pageTitle: (heading ?? biggest)
      ? [
        face((heading ?? biggest).style.fontFamily),
        (heading ?? biggest).style.fontWeight,
        (heading ?? biggest).style.textTransform,
      ].join('|')
      : null,
    body: commonest(ink)?.[0] ?? null,
    recordFrame: commonest(frames)?.[0] ?? null,
    command: commonest(commands)?.[0] ?? null,
  };
}

export async function renderedHouseStyle(surface) {
  return surface.evaluate(sampleHouseStyle);
}

// How much of a page carries something, on the 32x24 grid `forge design` measures a comp
// on.
//
// The comp is held to a fill floor before a line of the product is written -- a variant
// that is three cards and white space is refused at plan time. Nothing then looked at the
// pages. `houseStyleDisagreements` below is the only other cross-page check and it reads
// *agreement*, which a product satisfies perfectly by being uniformly plain: same serif
// title, same cream ground, same card, page after page, and the gate passes.
//
// That is what shipped. A delivered restaurant console reproduced its chosen comp on the
// one View the comp drew -- a stat row, dish photography, a live-order rail -- and gave
// every other View a two-column grid of four-line cards on an empty field. `oneScreen` in
// the scaffold output has said "reproducing it on that page and improvising the others is
// the failure it exists to prevent" for as long as the pass has existed. It is prose, and
// prose is what page eleven forgets.
//
// Measured from layout rather than from pixels, because the pass is already standing on
// every View with the surface open and a screenshot per View per viewport is not free.
// It is therefore NOT on the same scale as the comp-side `fill` in `design.mjs`, which
// counts a card's ground as carrying: the two numbers are not comparable and nothing here
// compares them. A well-drawn page measures around 0.4 on this one.
// Text is measured by its glyph rects, not by the box that holds it: a `<div>` wrapping
// one line is not a full-width band of ink.
export async function renderedDensity(surface) {
  return surface.evaluate(element => {
    const COLUMNS = 32;
    const ROWS = 24;
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return null;
    const grid = new Uint8Array(COLUMNS * ROWS);
    const mark = rect => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const left = Math.max(0, Math.floor((rect.left - box.left) / box.width * COLUMNS));
      const right = Math.min(COLUMNS - 1, Math.ceil((rect.right - box.left) / box.width * COLUMNS) - 1);
      const top = Math.max(0, Math.floor((rect.top - box.top) / box.height * ROWS));
      const bottom = Math.min(ROWS - 1, Math.ceil((rect.bottom - box.top) / box.height * ROWS) - 1);
      for (let row = top; row <= bottom; row += 1) {
        for (let column = left; column <= right; column += 1) grid[row * COLUMNS + column] = 1;
      }
    };
    let records = 0;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 3) {
        if (!node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) mark(rect);
        continue;
      }
      if (node.hasAttribute('data-record-id')) records += 1;
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      // Replaced content is ink whatever it draws.
      if (['img', 'svg', 'canvas', 'video', 'picture'].includes(node.tagName.toLowerCase())) {
        mark(rect);
        continue;
      }
      if (style.backgroundImage !== 'none') {
        mark(rect);
        continue;
      }
      // Containers are deliberately not ink. A card is a promise about content, and the
      // defect this measures is the card that does not keep it: the delivered shift plan
      // was five bordered boxes covering half the frame with four short lines inside
      // them. Marking their rects scored that page at 59% against the catalogue's 89% --
      // the two pages a reviewer called 一点东西都没学到, reported as comparable. Text,
      // pictures and painted imagery are what a reader gets; the box around them is not.
    }
    let carrying = 0;
    for (const cell of grid) carrying += cell;
    return { fill: carrying / (COLUMNS * ROWS), records };
  });
}

export function hasStructuralDensityAudit(destination, expectations = {}) {
  const viewId = destination?.viewId;
  return destination?.taskTopology === 'calendar'
    || (expectations.temporalViews ?? [])
      .some(candidate => (candidate?.viewId ?? candidate?.id ?? candidate) === viewId)
    || (expectations.geographicMapViewIds ?? []).includes(viewId)
    || (expectations.chartViewIds ?? []).includes(viewId);
}

// The View that got the design, and the ones that did not.
//
// Pure and exported for the same reason `houseStyleDisagreements` is: the measurement
// needs a browser and the judgement does not.
//
// Against the richest View rather than against the median or an absolute floor. The
// median moves with the defect -- eleven plain Views and one designed one have a plain
// median, and a check anchored there reports nothing on exactly the product that has the
// problem. An absolute floor is the comp's number, measured on pixels at a different
// frame, and would be arguing with products that are fine. The richest View is the
// product's own demonstration of what it can do, which makes the finding the true one:
// this page had the design available and did not take it.
//
// Only Views that rendered records, so a login form and a single-record detail page are
// not held to a dish catalogue's density. Only when the richest View is itself worth
// comparing to: a product that is uniformly plain has one problem and it is not this one.
const SPARSE_AGAINST_RICHEST = 0.55;
const RICHEST_WORTH_COMPARING = 0.3;

export function densityShortfalls(byViewId, viewportName = 'desktop') {
  // Glyph occupancy is not comparable across mobile pages. Responsive tables wrap or
  // scroll, cards stack, and the surface height grows non-linearly with both, while the
  // dedicated mobile audits already judge overflow, controls and touch targets. The
  // cross-page composition signal was derived from desktop layouts and stays there.
  if (viewportName !== 'desktop') return [];
  const measured = [...byViewId].filter(([, density]) => density && density.records > 0);
  const groups = new Map();
  for (const entry of measured) {
    const group = entry[1].comparisonGroup ?? 'all';
    groups.set(group, [...(groups.get(group) ?? []), entry]);
  }
  const findings = [];
  for (const entries of groups.values()) {
    if (entries.length < 3) continue;
    // A three-row, three-column supplier table is not an unfinished version of a
    // five-row, six-column invoice table, and a chart's painted SVG must not become the
    // density target for every table beside it. `comparisonGroup` includes the surface
    // kind and those two exact dimensions. There is no compensation curve here: once
    // shapes are genuinely comparable, their measured fill is compared as-is. Legacy
    // callers omit the group and retain the original all-Views reading.
    const richest = entries.reduce((best, entry) => entry[1].fill > best[1].fill ? entry : best);
    if (richest[1].fill < RICHEST_WORTH_COMPARING) continue;
    const sparse = entries
      .filter(([viewId, density]) => viewId !== richest[0]
        && density.fill < richest[1].fill * SPARSE_AGAINST_RICHEST)
      .sort((left, right) => left[1].fill - right[1].fill);
    if (sparse.length === 0) continue;
    const percent = value => `${Math.round(value * 100)}%`;
    const named = sparse.slice(0, 6)
      .map(([viewId, density]) => `${viewId} ${percent(density.fill)}`)
      .join(', ');
    findings.push(`${sparse.length} View(s) carry less than ${percent(SPARSE_AGAINST_RICHEST)} of what `
      + `${richest[0]} carries — ${richest[0]} fills ${percent(richest[1].fill)} of its frame and `
      + `${named}${sparse.length > 6 ? `, +${sparse.length - 6}` : ''}. These pages read as the `
      + 'same product only in palette: the chosen comp was reproduced on the View it drew and '
      + 'the rest were improvised as a grid of short cards on an empty field. What carries over '
      + 'is not the composition — a calendar is not a dish list — it is that the regions are '
      + 'filled, that a record shows at rest what the comp shows at rest, and that the page '
      + 'leads with something. `forge explain "design carries to every page"`.');
  }
  return findings;
}

// The page the product opens on, against this industry's own fill target.
//
// `densityShortfalls` above compares Views to each other, which is the right question for
// "one View is richer than the rest" and the wrong one for a product that is uniformly
// thin: with nothing richer to be sparse against, it is silent. A delivered memorial
// console is that case — every page a header, a hero and generous whitespace, agreeing
// with each other perfectly, none of them close to how full this industry's own material
// actually runs.
//
// So the primary View — the one the product opens on, `views[0]` in the contract, the same
// View a chosen comp used to draw before that stage existed — is measured against
// `fillTarget`: the occupancy this pack's own former reference image carried, compiled into
// `business-theme.css` as `--business-density-fill` before the image itself was retired
// (see `compile-theme.mjs`, `scripts/extract-reference-features.mjs` in memory). Same
// algorithm both sides of the historical comparison this replaces — `frame-fill.mjs` — so
// the two numbers were always comparable; only the source of the target changed. Only
// desktop, because the target was measured on a desktop frame; and never against an empty
// state, which is a screen no reference ever depicted either.
//
// Measured, not guessed at: a page built faithfully from a 77%-full target reads 65% in a
// 1280x720 viewport. The floor is 60% of the target, which is 25 points of margin under
// the faithful case.
const PRIMARY_VIEW_FILL_RATIO = 0.6;

export function primaryViewFillShortfall({ viewId, fillTarget, fill, viewportName, emptyState }) {
  if (viewportName !== 'desktop') return [];
  if (!viewId || !Number.isFinite(fillTarget) || !Number.isFinite(fill)) return [];
  if (emptyState) return [];
  if (fill >= fillTarget * PRIMARY_VIEW_FILL_RATIO) return [];
  const percent = value => `${Math.round(value * 100)}%`;
  return [`${viewId} carries ${percent(fill)} of its frame, and this pack's own reference `
    + `material carried ${percent(fillTarget)} — this is the View the product opens on, and `
    + `it shipped ${percent(1 - fill / fillTarget)} emptier than what this industry's own `
    + 'material called full. What is usually missing is the working surface itself — the '
    + 'records below a hero that owns the first screen, the axes and the reading on a chart '
    + 'drawn as a bare line, the movement under a number — not more decoration around what is '
    + 'already there. Measured on pixels, so a card\'s ground counts. '
    + '`forge explain "design carries to every page"`.'];
}

// One answer per decision across the product, or a named split.
//
// Pure, and exported, because the judgement is the part worth testing offline: the
// measurement above needs a browser and this does not. A decision no page answered, or
// that only one or two pages answered, is not a disagreement -- with two surfaces there is
// no majority to be the odd one out, and reporting one is how a check like this starts
// arguing with products that are fine.
const HOUSE_STYLE_DECISIONS = [
  ['pageTitle', 'the face a page title is set in'],
  ['body', 'the face body text is set in'],
  ['recordFrame', 'the frame around a record — radius, border, elevation'],
  ['command', 'the shape of a command — radius, letter case'],
];

export function houseStyleDisagreements(byViewId) {
  const measured = [...byViewId].filter(([, style]) => style);
  if (measured.length < 3) return [];
  return HOUSE_STYLE_DECISIONS.flatMap(([decision, what]) => {
    const answers = new Map();
    for (const [viewId, style] of measured) {
      const answer = style[decision];
      if (!answer) continue;
      if (!answers.has(answer)) answers.set(answer, []);
      answers.get(answer).push(viewId);
    }
    if (answers.size < 2) return [];
    const split = [...answers]
      .sort((left, right) => right[1].length - left[1].length)
      .map(([answer, views]) => `${answer} (${views.slice(0, 4).join(', ')}${views.length > 4 ? `, +${views.length - 4}` : ''})`);
    return [`the product disagrees with itself about ${what}: ${split.join(' vs ')}`];
  });
}

async function renderedDomainFingerprint(surface, destination) {
  return surface.evaluate((element, payload) => {
    const { currentDestination, semanticAttributes } = payload;
    const clone = element.cloneNode(true);
    for (const transient of clone.querySelectorAll('script, style, h1, h2, h3, [role="status"], [aria-live]')) {
      transient.remove();
    }
    const facts = [];
    const semanticSelectors = semanticAttributes.map(attribute => `[${attribute}]`).join(', ');
    for (const fact of clone.querySelectorAll(`[data-record-id], th, td, dt, dd, label, input[name], select[name], textarea[name], [data-empty-state], [role="alert"], ${semanticSelectors}`)) {
      const recordId = fact.getAttribute('data-record-id') || '';
      const fieldName = fact.getAttribute('name') || '';
      const semanticMarker = semanticAttributes
        .map(attribute => fact.getAttribute(attribute))
        .filter(Boolean)
        .join(':');
      const text = (fact.textContent || '').trim().replace(/\s+/gu, ' ');
      if (recordId || fieldName || semanticMarker || text) {
        facts.push(`${fact.tagName}:${recordId}:${fieldName}:${semanticMarker}:${text}`);
      }
    }
    if (facts.length === 0) {
      const rootText = (clone.textContent || '').trim().replace(/\s+/gu, ' ');
      if (rootText) facts.push(`ROOT:::${rootText}`);
    }
    const exact = [...new Set(facts)].sort().join('|').slice(0, 8_000);
    const removableTokens = [
      currentDestination.viewId,
      currentDestination.label,
      ...(currentDestination.fieldTokens ?? []).flat(),
    ]
      .filter(Boolean)
      .map(token => String(token).toLocaleLowerCase());
    const semantic = [...new Set(facts.map(fact => {
      let normalized = fact.toLocaleLowerCase();
      for (const token of removableTokens) normalized = normalized.split(token).join('');
      return normalized
        .replace(/([:\s])(?:[\p{L}_-]+-)?\d+(?:[._/-]\d+)*/gu, '$1#')
        .replace(/\s+/gu, ' ')
        .trim();
    }).filter(Boolean))].sort().join('|').slice(0, 8_000);
    const isVisible = item => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    // What counts as the field's value being on the page.
    //
    // Text was the only answer, and a photograph has no text. An entity whose View
    // declares an `image` column therefore could not satisfy this by rendering the
    // photograph: `<dt>菜品图片</dt><dd><img src={...}/></dd>` reads as an unbound field,
    // and the one edit that clears it is printing the URL into the `dd`. A delivered menu
    // did exactly that -- three cards each showing the dish photograph and, underneath it,
    // `菜品图片  https://images.unsplash.com/photo-1547592180-...` as a labelled row --
    // while `unrenderedMediaGate` on the other side of the flow demands that same field be
    // an `<img>`. Two gates over one field, and the only shape satisfying both is the one
    // nobody wants on a page.
    //
    // The second half is the same mistake about a value that does not sit in a `dd`. A
    // card title carrying the marker -- `<h3 data-field-name="guestName">周女士</h3>` --
    // counted as rendered, because the attribute matches, and never as bound, because an
    // `h3` is not a `td`, a `dd` or an `output` and holds no nested `[data-field-value]`.
    // So a card already showing the guest's name in its heading had to print
    // `客人姓名 周女士` underneath it to pass, which is how designed pages turn into label
    // grids of every declared column, identity repeated at the top of each one.
    //
    // A marked element whose whole text *is* the field's own name or label is still a
    // label and not a value -- that distinction is what keeps this from passing a page
    // that renders the header and no data.
    // The contract's own words for every declared field, which is what makes an element's
    // text a label rather than a value. `tokens` below cannot answer that: it is built
    // from the element itself and always contains the element's own text.
    const declaredFieldTokens = new Set((currentDestination.fieldTokens ?? []).flat()
      .filter(Boolean)
      .map(token => String(token).toLocaleLowerCase()));
    const VALUE_MEDIA = 'img[src], picture, video[src], canvas, [data-field-value]';
    const paintsAnImage = node => window.getComputedStyle(node).backgroundImage !== 'none';
    const carriesValue = node => {
      if (!node || !isVisible(node)) return false;
      if ((node.textContent || '').trim().length > 0) return true;
      if (node.matches(VALUE_MEDIA) || paintsAnImage(node)) return true;
      if ([...node.querySelectorAll(VALUE_MEDIA)].some(isVisible)) return true;
      return [...node.children].some(child => isVisible(child) && paintsAnImage(child));
    };
    const visibleFieldElements = [...element.querySelectorAll('[data-field-name], [data-column], th, dt, label')]
      .filter(isVisible)
    const visibleFields = visibleFieldElements
      .flatMap(fact => [
        fact.getAttribute('data-field-name'),
        fact.getAttribute('data-column'),
        fact.getAttribute('for'),
        (fact.textContent || '').trim().replace(/\s+/gu, ' '),
      ])
      .filter(Boolean)
      .map(value => String(value).toLocaleLowerCase());
    const semanticFieldNames = [...new Set(visibleFieldElements
      .flatMap(field => [field.getAttribute('data-field-name'), field.getAttribute('data-column')])
      .filter(Boolean))];
    const visibleColumnLabels = [...new Set(visibleFieldElements
      .filter(field => field.matches('th')
        && !field.hasAttribute('data-field-name')
        && !field.hasAttribute('data-column')
        // A row-actions heading is written in the product's language, so excluding it by
        // matching English and Chinese words leaves every other locale reporting its own
        // word for "Actions" as an unexpected business field.
        && !field.hasAttribute('data-column-role'))
      .map(field => (field.textContent || '').trim().replace(/\s+/gu, ' '))
      .filter(Boolean))];
    const boundFields = [];
    for (const field of element.querySelectorAll('[data-field-name], [data-column], th, dt, label')) {
      if (!isVisible(field)) continue;
      const tokens = [
        field.getAttribute('data-field-name'),
        field.getAttribute('data-column'),
        field.getAttribute('for'),
        (field.textContent || '').trim().replace(/\s+/gu, ' '),
      ].filter(Boolean).map(value => String(value).toLocaleLowerCase());
      let hasBoundValue = false;
      if (field.matches('th')) {
        const row = field.parentElement;
        const columnIndex = row ? [...row.children].indexOf(field) : -1;
        const table = field.closest('table');
        hasBoundValue = columnIndex >= 0 && table
          ? [...table.querySelectorAll('tbody tr')].some(recordRow => {
              return carriesValue(recordRow.children[columnIndex]);
            })
          : false;
      } else if (field.matches('dt')) {
        const value = field.nextElementSibling;
        hasBoundValue = Boolean(value?.matches('dd') && carriesValue(value));
      } else if (field.matches('label')) {
        const controlId = field.getAttribute('for');
        const control = controlId ? element.querySelector(`#${CSS.escape(controlId)}`) : field.querySelector('input, select, textarea');
        hasBoundValue = Boolean(control && isVisible(control));
      } else {
        // A mobile table is deliberately stacked: its desktop `<th>` is hidden and the
        // visible label sits inside the same `[data-field-value]` cell as its value. The
        // label is not itself a value, so prove that the owning cell contains something
        // besides the label before treating the field as bound. This keeps an empty
        // label-only row red while accepting the responsive rendering people can read.
        const stackedValue = field.closest('[data-field-value]');
        const stackedValueName = stackedValue?.getAttribute('data-field-value')?.toLocaleLowerCase() ?? '';
        const stackedValueText = (stackedValue?.textContent || '').trim().replace(/\s+/gu, ' ');
        const stackedLabelText = (field.textContent || '').trim().replace(/\s+/gu, ' ');
        const stackedValueHasContent = Boolean(stackedValue && (
          stackedValueText.replace(stackedLabelText, '').trim().length > 0
          || [...stackedValue.children].some(child => child !== field && carriesValue(child))
        ));
        const stackedFieldIsBound = Boolean(
          stackedValueName
          && tokens.includes(stackedValueName)
          && stackedValueHasContent
        );
        const ownText = (field.textContent || '').trim().toLocaleLowerCase();
        const isItsOwnLabel = ownText.length > 0 && declaredFieldTokens.has(ownText);
        hasBoundValue = field.matches('td, dd, output, [data-field-value]')
          ? carriesValue(field) || field.hasAttribute('data-field-value')
          : (!isItsOwnLabel && carriesValue(field))
            || Boolean(field.querySelector('[data-field-value], input, select, textarea, output'))
            || stackedFieldIsBound;
      }
      if (hasBoundValue) boundFields.push(...tokens);
    }
    const hasVisibleEmptyState = [...element.querySelectorAll('[data-empty-state]')].some(isVisible);
    return {
      exact,
      semantic,
      visibleFields,
      boundFields,
      semanticFieldNames,
      visibleColumnLabels,
      hasVisibleEmptyState,
    };
  }, { currentDestination: destination, semanticAttributes: DOMAIN_FACT_SEMANTIC_ATTRIBUTES });
}

// The columns the surface foregrounds, not every column the pack declared: which fields
// a surface shows is the product's decision, and a projection that narrows them is
// checked at validation rather than trusted here.
function viewFieldTokens(view, entity, projection) {
  const columns = projectedColumns(view, projection);
  const entityFields = Array.isArray(entity?.fields) ? entity.fields : [];
  return columns.map(column => {
    const fieldName = typeof column === 'string'
      ? column
      : column?.field ?? column?.name ?? column?.key ?? column?.id ?? '';
    const declaredField = entityFields.find(field => (field?.name ?? field?.id ?? field?.key) === fieldName);
    return [...new Set([
      fieldName,
      typeof column === 'object' ? column?.label ?? column?.title : '',
      declaredField?.label,
      declaredField?.title,
    ].filter(Boolean).map(value => String(value).toLocaleLowerCase()))];
  }).filter(tokens => tokens.length > 0);
}

// unexpectedProjectionFields reads this, so the same narrowing has to apply on the way
// out: a surface told it may show three of five columns cannot then fail for showing
// three of five columns.
function viewFieldNames(view, projection) {
  return projectedColumns(view, projection);
}

const SYSTEM_COLUMN_LABEL = /^(?:#|actions?|operations?|select|row|序号|操作|选择)$/iu;

export function unexpectedProjectionFields(destination, fingerprint) {
  if (!destination.exactFieldProjection) return [];
  const expectedNames = new Set(destination.fieldNames ?? []);
  const unexpectedNames = (fingerprint.semanticFieldNames ?? [])
    .filter(fieldName => !expectedNames.has(fieldName));
  const expectedTokens = (destination.fieldTokens ?? []).flat();
  const unexpectedLabels = (fingerprint.visibleColumnLabels ?? [])
    .filter(label => !SYSTEM_COLUMN_LABEL.test(label))
    .filter(label => {
      const normalized = label.toLocaleLowerCase();
      return !expectedTokens.some(token => normalized === token || normalized.includes(token) || token.includes(normalized));
    });
  return [...new Set([...unexpectedNames, ...unexpectedLabels])];
}

// The extra controls a *declared* field renders beside itself, named off its own name.
//
// `fieldKeys` reads every `data-qa-field` and every `input[name]` in the form, and two
// renderer conventions put a second key in there for one declared field:
//
//   `<field>-camera`  the camera entry on an image field. `capture` on the one input
//                     would replace the photo library rather than join it, so it is a
//                     second control by design — `entity-form.tsx` argues it out in place.
//   `<field>[]`       one checkbox of a multiSelect group. The group itself already
//                     carries `data-qa-field={field.name}`; the members carry the array
//                     spelling that a form post needs.
//
// Neither is an undeclared field, and reporting them as such told three views on one
// generated product to remove controls the renderer puts there on purpose
// (`unexpected create fields:heroImage-camera,detailImage-camera`, `…:avatar-camera`,
// `…:coverImage-camera,tags[]`). The camera control shipped and this end never learned
// about it — the same one-ended exemption this file just paid for on `delete-not-sent`.
//
// The owner has to be expected for the companion to be: a `foo-camera` whose `foo` is
// not a declared field is still an undeclared control, and stays a finding.
export const FIELD_COMPANION_SUFFIXES = ['-camera', '[]'];

export function unexpectedFormFields(expectedFields, actualFields) {
  const expected = new Set(expectedFields);
  const companionOfExpectedField = field => FIELD_COMPANION_SUFFIXES.some(suffix =>
    field.endsWith(suffix) && expected.has(field.slice(0, -suffix.length)));
  return actualFields.filter(field => !expected.has(field) && !companionOfExpectedField(field));
}

export function testPersonaTenantIdentity(value) {
  if (typeof value !== 'string' || !value.trim()) return 'demo';
  const tenant = value.trim();
  if (/^[A-Za-z0-9._-]+$/u.test(tenant)) return tenant;
  let hash = 2166136261;
  for (const character of tenant) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `demo-tenant-${(hash >>> 0).toString(36)}`;
}

export async function loadContractExpectations(appRoot) {
  try {
    const contract = JSON.parse(await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8'));
    const providerManifest = await readFile(path.join(appRoot, '.manus/provider-manifest.json'), 'utf8')
      .then(source => JSON.parse(source))
      .catch(error => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
    const fixturePlan = await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8')
      .then(source => JSON.parse(source))
      .catch(error => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
    // The pack's own fill target, compiled into `client/src/business-theme.css` as
    // `--business-density-fill` (see `compile-theme.mjs`) from that pack's own former
    // reference image before the image itself was retired. Read from the shipped CSS
    // rather than re-resolving the pack directory: this function only ever sees the
    // generated app, never the forge root the pack lived under, and a catalogue pack and
    // a `forge derive`-authored one keep their `visual-recommendation.json` in different
    // places -- the compiled value is the one thing guaranteed to be in the same spot
    // either way.
    const fillTarget = await readFile(path.join(appRoot, 'client/src/business-theme.css'), 'utf8')
      .then(css => {
        const match = /--business-density-fill:\s*([\d.]+)/u.exec(css);
        return match ? Number(match[1]) : null;
      })
      .catch(() => null);
    const surfaceProjection = await readFile(path.join(appRoot, SURFACE_PROJECTION_PATH), 'utf8')
      .then(source => JSON.parse(source))
      .catch(error => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
    const app = contract?.app ?? {};
    const views = contractViews(app);
    // The View the product opens on -- `design.mjs` called this the "subject" and picked
    // it the same way, `shipped[0]`, before it and the picture it drew were both retired.
    const primaryViewId = views[0]?.id ?? null;
    const viewsById = new Map(views.map(view => [view.id, view]));
    const entitiesByName = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
    const formByEntity = new Map(views
      .filter(view => view.type === 'EntityForm' && typeof view.entity === 'string')
      .map(view => [view.entity, view]));
    const emptyStateEntities = new Set((fixturePlan?.entities ?? [])
      .filter(entry => entry?.mode === 'empty-state')
      .map(entry => entry.entity));
    // The scope column the contract names, not a guess at what it might be called: the
    // runtime stamps rows out of `subject.tenantField`, so a header driven from a different
    // column shows the QA pass an empty page the product does not have.
    const scopeFields = declaredScopeFields(contract);
    const testPersonaTenantId = testPersonaTenantIdentity((fixturePlan?.entities ?? [])
      .flatMap(entry => entry?.records ?? [])
      .map(record => recordScopeValue(record, scopeFields))
      .find(value => typeof value === 'string' && value.trim()));
    const strictNavigation = contract?.audience !== 'toc';
    // The compiler adds destinations for Views that do not have an explicit menu entry.
    // Preserve the original per-entry role bounds when auditing those already declared.
    const declaredNavigation = app.navigation ?? [];
    const navigationViewIds = new Set(declaredNavigation.map(item => item.view ?? item.viewId));
    const compiledNavigation = await readCompiledNavigation(appRoot);
    const synthesized = (compiledNavigation ?? []).filter(item => {
      const id = item?.view ?? item?.viewId;
      return viewsById.has(id) && !navigationViewIds.has(id);
    });
    const navigationEntries = [...declaredNavigation, ...synthesized];
    const navigationViewIdSet = new Set(navigationEntries
      .map(item => item.view ?? item.viewId)
      .filter(Boolean));
    const referencesViewId = (value, targetViewId) => {
      if (Array.isArray(value)) return value.some(item => referencesViewId(item, targetViewId));
      if (!value || typeof value !== 'object') return false;
      if (value.viewId === targetViewId || value.view === targetViewId) return true;
      return Object.values(value).some(item => referencesViewId(item, targetViewId));
    };
    const containsInteractionView = value => {
      if (Array.isArray(value)) return value.some(containsInteractionView);
      if (!value || typeof value !== 'object') return false;
      if (['CalendarView', 'TreeView'].includes(value.type)) return true;
      return Object.values(value).some(containsInteractionView);
    };
    const navigation = navigationEntries.map(item => {
      const viewId = item.view ?? item.viewId ?? '';
      const view = viewsById.get(viewId);
      const entity = entitiesByName.get(firstViewEntity(view));
      return {
        label: item.label ?? viewId,
        viewId,
        routePath: typeof view?.route === 'string' && view.route.startsWith('/')
          ? view.route
          : `/${viewId}`,
        entityName: entity?.name ?? null,
        // Every entity this view actually renders, for the "can this role reach the
        // view at all" question -- `entityName` above stays first-entity-only for its
        // other, narrower uses (field projection, empty-state eligibility) where a
        // single representative entity is the right question to ask.
        entityNames: viewEntityNames(view),
        // An `EntityForm` serves creation and nothing else, so a bare `read` grant does
        // not put it in a role's navigation. Every other view type serves reading, and
        // -- for a role that cannot read but can create -- a creation surface, so either
        // grant earns the entry. Asymmetric on purpose: each half names what the page
        // can actually do for that role.
        entityCapability: view?.type === 'EntityForm' ? ['create'] : ['read', 'create'],
        roles: Array.isArray(item.roles) ? item.roles : [],
        strictDomain: strictNavigation,
        domainSignature: domainSignature(view),
        fieldTokens: viewFieldTokens(view, entity, surfaceProjection),
        fieldNames: viewFieldNames(view, surfaceProjection),
        exactFieldProjection: view?.type === 'EntityList',
        allowsEmptyState: entity ? emptyStateEntities.has(entity.name) : false,
        requiresRecordInteraction: containsInteractionView(view),
        taskTopology: view?.config?.taskTopology
          ?? (/Calendar|Schedule/iu.test(String(view?.type ?? '')) ? 'calendar'
            : /Risk|Triage/iu.test(String(view?.type ?? '')) ? 'risk-worklist'
              : /Chart|Stats|Analytics|Dashboard/iu.test(String(view?.type ?? '')) ? 'analytics'
                : (/Resource|Capacity|Matrix/iu.test(String(view?.type ?? ''))
                  || (/Kanban|Board/iu.test(String(view?.type ?? ''))
                    && /Bed|Room|Resource|Asset|Capacity/iu.test(String(view?.entity ?? '')))) ? 'resource-matrix'
                  : null),
        densityGroup: view?.type ?? null,
      };
    }).filter(item => item.viewId);
    const roles = contractRequiresRoleSwitcher(app) ? declaredRoles(app) : [];
    const navigationByRole = Object.fromEntries(
      roles.map(role => [role, navigationViewIdsForRole(navigation, role, app.roles)]),
    );
    // Reachability and measurability are different questions and one list cannot answer
    // both. A role that may create but not read reaches the view -- the renderer serves
    // it a working form -- but the projection this file audits (`fieldTokens`,
    // `exactFieldProjection`, the visible business actions) is the *read* projection,
    // the list's columns and the list's controls. Measured under a create-only persona
    // it holds the form to the list's contract and reports the difference as a defect.
    // Measured directly: widening navigation to include a create grant turned a passing
    // view into `tasting-console did not render declared field status` -- a field the
    // create form drops on purpose -- and into an unverified `create:保存`, because the
    // label the navigation pass saw belonged to the form and the label the mutation
    // pass exercised belonged to the dialog. Two findings, one wrong persona, no defect.
    //
    // So the audit browses as a role that can read whenever the view has one, and falls
    // back to the reachable set when it does not -- a submission form in a contract with
    // no wildcard role has no reachable reader at all, and the audit still has to browse
    // as somebody. Intersected with the reachable set, never unioned with it: that is
    // what keeps a read-only role out of a form's personas, since it never reached the
    // form to begin with. The reader set comes from the same function with the capability
    // list narrowed rather than from a second capability walk, so inheritance and
    // `access: '*'` cannot drift between the two answers.
    const readableByRole = Object.fromEntries(roles.map(role => [
      role,
      navigationViewIdsForRole(
        navigation.map(item => ({ ...item, entityCapability: ['read'] })),
        role,
        app.roles,
      ),
    ]));
    const effectiveNavigation = navigation
      .map(item => {
        const itemRoles = roles.filter(role => navigationByRole[role]?.includes(item.viewId));
        const readerRoles = itemRoles.filter(role => readableByRole[role]?.includes(item.viewId));
        return {
          ...item,
          roles: itemRoles,
          auditRoles: prioritizeAuditRoles(
            readerRoles.length > 0 ? readerRoles : itemRoles,
            item.roles,
          ),
        };
      })
      .filter(item => item.roles.length > 0 || roles.length === 0);
    return {
      fillTarget,
      primaryViewId,
      roles,
      authEnabled: app?.auth?.enabled === true,
      strictRoleProjection: strictNavigation,
      defaultRole: roles.length > 0 ? (app?.roles?.defaultRole ?? roles[0]) : null,
      testPersonaTenantId,
      navigation: effectiveNavigation,
      navigationByRole,
      geographicMapViewIds: views
        .filter(view => view.type === 'MapView' || view.requiresGeographicMap === true || view.config?.requiresGeographicMap === true)
        .map(view => view.id),
      geographicMapParentViewIds: Object.fromEntries(views
        .filter(view => view.type === 'MapView' || view.requiresGeographicMap === true || view.config?.requiresGeographicMap === true)
        .flatMap(view => {
          const parent = views.find(candidate => navigationViewIdSet.has(candidate.id)
            && candidate.id !== view.id
            && referencesViewId(candidate, view.id));
          return parent ? [[view.id, parent.id]] : [];
        })),
      chartViewIds: views.filter(view => view.type === 'ChartView').map(view => view.id),
      // The contract's own vocabulary, so the collector can tell a rendered label from a
      // rendered field name. Fields whose label *is* their name carry no information and
      // are left out: nothing to accuse the page of.
      columnVocabulary: (() => {
        const labels = {};
        const relations = new Set();
        for (const entity of entitiesByName.values()) {
          for (const field of entity?.fields ?? []) {
            if (!field?.name) continue;
            if (field.relationEntity) relations.add(field.name);
            const label = typeof field.label === 'string' ? field.label.trim() : '';
            if (!label || normalizeVocabulary(label) === normalizeVocabulary(field.name)) continue;
            if (!Object.hasOwn(labels, field.name)) labels[field.name] = label;
          }
        }
        return { labels, relations: [...relations] };
      })(),
      temporalViews: views.flatMap(view => view.timeScope?.default === 'current'
        ? [{
            viewId: view.id,
            granularities: Array.isArray(view.timeScope.granularities) ? view.timeScope.granularities : [],
            annualSummary: view.timeScope.annualSummary === true,
          }]
        : []),
      persistentProvider: typeof providerManifest?.provider === 'string',
      stateTransitionViews: navigationEntries.flatMap(item => {
        const viewId = item.view ?? item.viewId;
        const view = viewsById.get(viewId);
        const entity = entitiesByName.get(firstViewEntity(view));
        const stateField = entity?.stateField;
        const stateDefinition = (entity?.fields ?? []).find(field => field?.name === stateField);
        const transitions = Array.isArray(stateDefinition?.transitions) ? stateDefinition.transitions : [];
        return view && entity && stateField && transitions.length > 0
          && viewRequiresStateTransitionInspection(view)
          ? [{ viewId, entity: entity.name, stateField, transitions }]
          : [];
      }),
      mutationViews: navigationEntries.flatMap(item => {
        const viewId = item.view ?? item.viewId;
        const view = viewsById.get(viewId);
        const entity = entitiesByName.get(firstViewEntity(view));
        if (!view || !entity) return [];
        // A View that *is* an EntityForm declares its own field list. `formByEntity` is
        // keyed by entity and answers with whichever form was declared last, which is a
        // different page as soon as an entity has more than one form.
        const form = view.type === 'EntityForm' ? view : formByEntity.get(entity.name);
        const explicitFields = Array.isArray(form?.fields) && form.fields.length > 0 ? new Set(form.fields) : null;
        const initialValues = form?.initialValues && typeof form.initialValues === 'object' ? form.initialValues : {};
        const fields = (entity.fields ?? [])
          .filter(field => field?.name && !contractFieldIsReadOnly(field) && !Object.hasOwn(initialValues, field.name) && (!explicitFields || explicitFields.has(field.name)))
          .map(field => field.name);
        // Two lists, because the two forms are not the same form. `fields` is the update
        // projection and stays exactly what it was; the create form addresses fewer of them
        // and says so here rather than being marked down for it.
        const createOmitted = createFormOmittedFields({ view, entity });
        const createFields = fields.filter(name => !createOmitted.has(name));
        const create = viewDeclaresCreate(view);
        const update = requiresUpdateFormProjection({ view, entity, form });
        const reachableRoles = new Set(roles.filter(role => navigationByRole[role]?.includes(viewId)));
        const reachableMutationRoles = capabilityRoles => capabilityRoles.filter(role => reachableRoles.has(role));
        return [{
          viewId,
          // Where this View actually is. The audit used to build `/<viewId>` and that is not
          // an address: a derived contract answers its payload's own `route` verbatim, so
          // `client-list` lives at `/admin/clients` and `/client-list` renders the router's
          // nothing. Measured across an eight-PRD acceptance run, **four of the eight** declare
          // routes that differ from their ids -- 22 of 22 views on a clinic console, 12 of 12
          // on a fitness one -- and on every one of them this loop reported
          // `<view>:missing mutation surface` for every View and never opened a single create
          // or update form. Silence that reads as coverage. Same defect `judge`'s `routesFor`
          // was fixed for, in the other pass.
          routePath: typeof view.route === 'string' && view.route.startsWith('/')
            ? view.route
            : `/${viewId}`,
          createEntryLabel: view.title ?? item.label ?? viewId,
          entity: entity.name,
          projectionViewIds: prioritizedProjectionViewIds(views, entity.name, viewId),
          primaryField: entity.primaryField ?? fields[0] ?? null,
          fieldDefinitions: (entity.fields ?? []).filter(field => fields.includes(field?.name)),
          fields,
          createFields,
          create,
          update,
          verifyPersistence: typeof providerManifest?.provider === 'string',
          createRoles: create ? reachableMutationRoles(persistenceVerificationRoles(app.roles, entity.name, 'create')) : [],
          createReadableRoles: create ? reachableMutationRoles(mutationCapabilityRoles(app.roles, entity.name, 'read')) : [],
          updateRoles: update ? reachableMutationRoles(mutationCapabilityRoles(app.roles, entity.name, 'update')) : [],
          // Unconditional, unlike its two neighbours: `create`/`update` gate theirs
          // because those drive probes that need a form to exist, and this one drives no
          // probe at all. It exists so `duplicateRoleProjectionFailures` can ask whether
          // the contract separates two personas on the surface they were compared on, and
          // a delete button is inside the projection it compares -- the role audit's
          // `businessActionPattern` reads 删除/delete. Leaving it out would have silenced
          // the one pair a View's delete grant is the only thing that tells apart.
          deleteRoles: reachableMutationRoles(mutationCapabilityRoles(app.roles, entity.name, 'delete')),
          // Whether the View draws a delete control at all, which is a separate question
          // from whether a role is granted the verb: the templates render it under
          // `permissions.canDelete && view.actions.includes('delete')`, so a granted role
          // on a View that never declared the action has nothing to press. The delete
          // probe needs both to be true before it will touch a record.
          deleteDeclared: viewActionIds(view).includes('delete'),
          allowEmptyUpdate: emptyStateEntities.has(entity.name),
        }];
      }).filter(item => item.create || item.update),
      // Every navigated View whose primary entity has at least one declared role denied
      // `read` -- `mutationViews` above only ever names create/update-capable Views, so a
      // pure-read internal surface (an audit log, a queue with no mutation of its own)
      // never appeared there and this check needs it to. Most Views have nothing to name
      // here (every role reads them), so this stays small on a typical product; it grows
      // exactly where a real restriction was declared.
      readRestrictedViews: navigationEntries.flatMap(item => {
        const viewId = item.view ?? item.viewId;
        const view = viewsById.get(viewId);
        const entity = entitiesByName.get(firstViewEntity(view));
        if (!view || !entity || roles.length === 0) return [];
        const readableRoles = new Set(mutationCapabilityRoles(app.roles, entity.name, 'read'));
        const deniedRoles = roles.filter(role => !readableRoles.has(role));
        // Which of the denied roles hold `create` here, and reach this View at all. Both
        // halves matter: the grant is what makes an unusable page a finding rather than a
        // correctly-locked one, and the navigation check keeps this off a View the role
        // was never routed to in the first place.
        const creatableRoles = new Set(mutationCapabilityRoles(app.roles, entity.name, 'create'));
        const createGrantedRoles = deniedRoles.filter(role =>
          creatableRoles.has(role) && (navigationByRole[role] ?? []).includes(viewId));
        return deniedRoles.length > 0
          ? [{ viewId, entity: entity.name, deniedRoles, createGrantedRoles }]
          : [];
      }),
    };
  } catch (error) {
    if (error?.code === 'ENOENT') return { roles: [], authEnabled: false, defaultRole: null, navigation: [], navigationByRole: {}, geographicMapViewIds: [], chartViewIds: [], temporalViews: [], stateTransitionViews: [], mutationViews: [], readRestrictedViews: [], columnVocabulary: { labels: {}, relations: [] } };
    throw error;
  }
}

const serverOwnedFieldTypes = new Set([
  'autonumber',
  'createdTime',
  'updatedTime',
  'createdBy',
  'updatedBy',
  'formula',
  'rollup',
  'lookup',
]);

export function contractFieldIsReadOnly(field) {
  return field?.readOnly === true || serverOwnedFieldTypes.has(field?.type);
}

// A record click that navigates lands on a page where the list's search input may not
// exist at all, and this compared a positional array across that boundary: opening the
// record -- the behaviour the contract asks for -- read as `rewrote-search`, while not
// opening it read as `missing-detail-outcome`. The pair had no satisfying answer, and the
// check one line below already gated on the URL. A search can only have been rewritten on
// the page that still has it, so compare values per input rather than by position.
export function rewroteSearch(before, after) {
  if (after?.url !== before?.url) return false;
  const byKey = entries => new Map((entries ?? []).map(entry => [entry.key, entry.value]));
  const previous = byKey(before?.searches);
  for (const [key, value] of byKey(after?.searches)) {
    if (previous.has(key) && previous.get(key) !== value) return true;
  }
  return false;
}

export function mutationControlMode({ tagName, role, inputType }) {
  if (tagName === 'select') return 'native-select';
  if (role === 'combobox') return 'combobox';
  // A native `<input type="checkbox">` is one shape a boolean field renders as; the
  // template's own bundled `@/components/ui/checkbox` -- what `EntityForm` actually
  // reaches for -- is `@radix-ui/react-checkbox`, a `<button role="checkbox">` with no
  // `type` attribute at all. `inputType` alone never sees it, so a boolean field fell
  // through to `fill` and Playwright refused: `Element is not an <input>, <textarea> or
  // [contenteditable] element`. Every product whose only boolean-bearing entity is a
  // small slice of what it declares hits this once and cannot tell it from a page bug --
  // measured on a Contract entity where two boolean fields sat beside six others of
  // every other type, all of which passed. `choiceControlSelector` below already
  // matches `[role="checkbox"]`; this is the one line deciding to use it.
  if (inputType === 'checkbox' || inputType === 'radio' || role === 'checkbox' || role === 'radio') return 'check';
  // EntityForm renders a declared image field as <input type="file">, exactly as its own
  // brief describes, and Playwright refuses to fill one: `Input of type "file" cannot be
  // filled`. Falling through to fill therefore failed the create audit of every product
  // with a declared image field -- the template's component against the template's
  // collector, unwinnable from the product side.
  if (inputType === 'file') return 'attach';
  return 'fill';
}

// The smallest valid PNG. EntityForm stores `files?.[0]?.name` as the field value, so the
// create carries this filename rather than an empty string.
export function mutationFileAttachment() {
  return {
    name: 'manus-qa-upload.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  };
}

export function choiceControlSelector({ fieldName, inputType }) {
  const role = inputType === 'radio' ? 'radio' : 'checkbox';
  const escapedFieldName = String(fieldName).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `[role="${role}"][id$="-${escapedFieldName}"]:visible`;
}

export function comboboxSelectionMode(optionCount) {
  return optionCount > 0 ? 'select-first' : 'dismiss';
}

export function filterUnexpectedStateTransitionFailures(failures, stateTransitionViews) {
  const contractedViewIds = new Set(
    (stateTransitionViews ?? []).map(view => view?.viewId).filter(Boolean),
  );
  return (failures ?? []).filter(failure => {
    if (!String(failure).startsWith('state-transition:')) return true;
    return contractedViewIds.has(String(failure).split(':')[1]);
  });
}

export function mutationFieldValue({ fieldName, primaryField, fieldType = '', inputType = '', sentinel }) {
  if (inputType === 'email' || fieldType === 'email') return 'qa@example.test';
  if (inputType === 'url' || fieldType === 'url') return 'https://example.test/qa';
  if (inputType === 'tel' || fieldType === 'phone') return '+8613800000000';
  if (inputType === 'date' || fieldType === 'date') return new Date().toISOString().slice(0, 10);
  if (inputType === 'datetime-local' || fieldType === 'datetime') return `${new Date().toISOString().slice(0, 10)}T12:30`;
  if (inputType === 'time') return '12:30';
  if (inputType === 'number'
    || /number|integer|decimal|float|currency|money|percent|rating|duration/iu.test(fieldType)) return '2';
  // Only the primary field carries the bare sentinel; every other free-text field
  // carries the sentinel plus its own name.
  //
  // Both arms of this used to return `sentinel`, so one create filled every free-text
  // column of the row with the same `QA-ExpenseRecord-1787336105902`. Two costs. The
  // reader's: a delivered ledger whose 月份 and 费用分类 both read as that token, which
  // is what a person sees and calls fabricated data. The pass's own: a form that writes
  // 月份 into 费用分类 projects identically to one that does not, so the QA that exists
  // to catch a field/column mismatch is blind to exactly that.
  if (fieldName === primaryField) return sentinel;
  return distinctMutationFieldValue({ value: sentinel, fieldType, inputType, discriminator: fieldName });
}

export function distinctMutationFieldValue({ value, fieldType = '', inputType = '', discriminator }) {
  const suffix = String(discriminator ?? '').replace(/[^a-z0-9]+/giu, '-').replace(/^-|-$/gu, '').toLowerCase();
  if (!suffix) return String(value);
  const normalizedType = inputType || fieldType;
  if (normalizedType === 'email') {
    const [local, domain] = String(value).split('@');
    return domain ? `${local}+${suffix}@${domain}` : String(value);
  }
  if (normalizedType === 'url') {
    const url = new URL(String(value));
    url.searchParams.set('qa', suffix);
    return url.toString();
  }
  if (['date', 'datetime', 'datetime-local', 'time', 'number', 'currency', 'percent', 'rating', 'duration', 'phone', 'tel'].includes(normalizedType)) {
    return String(value);
  }
  return `${value}-${suffix}`;
}

export function boundedMutationSentinel(sentinel, field) {
  const maximumLength = Number(field?.maxLength);
  const value = String(sentinel);
  if (!Number.isInteger(maximumLength) || maximumLength <= 0 || value.length <= maximumLength) {
    return value;
  }
  const prefixLength = Math.ceil(maximumLength / 2);
  return `${value.slice(0, prefixLength)}${value.slice(-(maximumLength - prefixLength))}`;
}

export function domainProceduresFromUrl(url) {
  let pathname;
  try {
    pathname = new URL(url, 'http://localhost').pathname;
  } catch {
    return [];
  }
  const marker = '/api/trpc/';
  const at = pathname.indexOf(marker);
  if (at === -1) return [];
  // httpBatchLink puts every procedure of a batch in one comma-separated path.
  return pathname
    .slice(at + marker.length)
    .split(',')
    .map(part => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    })
    .filter(Boolean);
}

// Subscribe before the control is pressed, then wait for the domain response that is
// the operation's receipt. `waitForLoadState('networkidle')` is not that receipt in an
// SPA: when no navigation is in flight it may resolve before React Query has even sent
// the mutation. The run10 delete probe did exactly that five times, sliced an empty
// response recorder, and navigated away from five correctly wired `remove(record)`
// calls as `delete-not-sent`.
//
// Split out so the ordering and the delayed-response case can be tested without a real
// browser. A missing response resolves to null after the bounded wait and remains a real
// delete-not-sent finding; this changes timing, not the acceptance rule.
export async function performAndWaitForDomainResponse(
  page,
  procedureMatches,
  perform,
  timeout = 5_000,
) {
  const response = page.waitForResponse(candidate =>
    domainProceduresFromUrl(candidate.url()).some(procedureMatches), { timeout })
    .catch(() => null);
  await perform();
  return response;
}

// "create-not-persisted" names the symptom and nothing else, and the three ways to
// arrive at it need three different repairs: the submit never called the server, the
// server rejected it, or the server accepted it and the View's query does not return
// it. A recorded run reported the bare code and the repair had to guess which.
export function creationProjectionCause(calls) {
  const creates = (calls ?? []).filter(call => /(?:^|\.)create\b/u.test(call?.procedure ?? ''));
  if (creates.length === 0) {
    // Named as the authored API, not the plumbing under it. This used to say
    // `call manusDomain.create.useMutation from it`, which is what
    // `useCreateRecord` already wraps -- and the brief tells the author that
    // `@/business` is the one thing not theirs to reimplement. A measured run
    // read this message, went looking for raw tRPC in the source, and carried
    // the same failure through six browser passes and 39 minutes.
    return 'no create request reached /api/trpc while the form was submitting, so the '
      + 'submit handler only changed local state; call `create(data)` from '
      + '`useCreateRecord(entity)` (`@/business`) in it, and await it before you treat '
      + 'the submit as accepted';
  }
  const rejected = creates.find(call => Number(call?.status) >= 400);
  if (rejected) {
    return `the create request answered ${rejected.status}, so the server rejected the payload; surface the mutation error instead of treating the submit as accepted`;
  }
  return 'the server accepted the create, so the record exists but the View does not show it after reload; invalidate or refetch the query this View reads, and check that its filter (tenant, status, role) does not exclude a newly created row';
}

// Whether this View's delete control may be pressed at all, and it is deliberately the
// narrowest gate in this file.
//
// Delete is the one verb whose probe destroys data, so it runs only against a record
// this same round created: `createdRecordId` is the id the create probe observed appear,
// and without one there is nothing here that is safe to press. Pressing a delete on
// whatever row happened to be first would remove a seeded business fixture, and the run
// that noticed would be the one whose next check read an emptier table than the contract
// describes. `deleteDeclared` and role membership are asked separately because they fail
// for different reasons -- a View that never declared the action draws no button, and a
// role without the grant sees the page without it -- and neither is a defect on its own.
//
// Note the role rule is membership, not `updateRoleCoversMutation`'s "empty means yes".
// An empty `deleteRoles` there means the contract named no restriction; here it means
// nothing established that the acting role may delete, and the safe reading of an
// unestablished delete grant is "do not press it".
export function deleteProbeEligible({
  deleteDeclared,
  deleteRoles,
  mutationRole,
  createdRecordId,
  verifyPersistence,
}) {
  if (!deleteDeclared) return false;
  if (!verifyPersistence) return false;
  if (!createdRecordId) return false;
  return Array.isArray(deleteRoles) && deleteRoles.includes(mutationRole);
}

// Which View deletes which record, decided once after the create loop has run.
//
// The pairing is by *entity*, and that is the whole point of deferring it. run7's
// `task-detail` declares `update` + `delete` and no `create`: the record it can delete was
// made on a different View entirely, so a probe that ran inside the create branch could
// only ever key a receipt to the create View and would leave `task-detail:delete:删除`
// unverified no matter how well it worked. Deleting during the create loop also removes
// the record every later View in that loop was about to read.
//
// Candidates stay grouped by ordering rather than being claimed here. A contract can
// declare delete on a Dashboard that does not draw the verb and on a Detail page that
// does. Claiming the entity before opening either page lets the undrawable Dashboard
// consume the only safe record and leaves the real Detail control unverified. The browser
// loop claims the entity only after it finds and exercises an actual control.
export function deferredDeleteTargets({ mutationViews, createdRecordsByEntity }) {
  const created = createdRecordsByEntity instanceof Map
    ? createdRecordsByEntity
    : new Map(Object.entries(createdRecordsByEntity ?? {}));
  const plans = [];
  // A View that declares `delete` but did not create the record outranks the one that
  // did. That is run7 exactly: `task-list` creates and `task-detail` is where the
  // unverified `delete:删除` target lives, and both list the same entity. Ordering by
  // `mutationViews` alone would hand the one available record to whichever came first in
  // the contract's navigation and leave the target that was actually reported open.
  const recordsFor = entity => {
    const value = created.get(entity);
    return Array.isArray(value) ? value : value ? [value] : [];
  };
  const ordered = [...(mutationViews ?? [])].sort((left, right) => {
    const rank = view => (recordsFor(view?.entity).some(record => view?.viewId === record?.createdInViewId) ? 1 : 0);
    return rank(left) - rank(right);
  });
  for (const view of ordered) {
    const records = recordsFor(view?.entity).filter(record => record?.recordId);
    const record = records.find(candidate => (view.deleteRoles ?? []).includes(candidate.role))
      ?? records[0];
    if (!record?.recordId) continue;
    const role = (view.deleteRoles ?? []).find(candidate => candidate === record.role)
      ?? (view.deleteRoles ?? [])[0]
      ?? null;
    if (!deleteProbeEligible({
      deleteDeclared: view.deleteDeclared,
      deleteRoles: view.deleteRoles,
      mutationRole: role,
      createdRecordId: record.recordId,
      verifyPersistence: view.verifyPersistence,
    })) continue;
    plans.push({
      viewId: view.viewId,
      entity: view.entity,
      recordId: record.recordId,
      sentinel: record.sentinel,
      role,
      records,
    });
  }
  return plans;
}

// The delete equivalent of `creationProjectionCause`'s split, and it exists for the same
// reason: "delete-not-persisted" names a symptom three unrelated repairs answer.
export function deletionProjectionCause(calls) {
  const removes = (calls ?? []).filter(call => /(?:^|\.)(?:remove|delete|destroy)\b/u.test(call?.procedure ?? ''));
  if (removes.length === 0) {
    return 'no remove request reached /api/trpc while the delete was running, so the '
      + 'control only changed local state -- or its `window.confirm` was never answered; '
      + 'call `remove(record)` from `useRemoveRecord(entity)` (`@/business`) in it, and '
      + 'await it before you treat the row as gone';
  }
  const rejected = removes.find(call => Number(call?.status) >= 400);
  if (rejected) {
    return `the remove request answered ${rejected.status}, so the server refused the delete; surface the mutation error instead of removing the row optimistically`;
  }
  return 'the server accepted the remove, so the record is gone but the View still shows '
    + 'it after reload; invalidate or refetch the query this View reads';
}

// 规则拒绝之后行还是从页上消失了,这一档的修法与上面三条都不同。
export function deleteRefusedRowRemovedCause(calls) {
  const rejected = (calls ?? []).find(call => Number(call?.status) >= 400);
  return `the remove request answered ${rejected?.status ?? '4xx'} — the product's own rule `
    + 'refused the delete, which is correct — but the row left the list anyway, so the '
    + 'refusal is invisible and a reload brings the record back; keep the row and surface '
    + 'the mutation error instead of splicing it out optimistically';
}

// A delete the product's own rule refused, as opposed to one that broke.
//
// 400 / 409 / 422 with the product's own sentence is the rule working: referential
// integrity（「还有 1 条记录引用它（商品档案 1），先处理这些记录再删除」）, a state lock, a
// scope. 401/403 is authority and 5xx is a broken server — both stay defects. This is the
// same test `smoke.mjs`'s `refusedByRule` applies, and it is written here rather than
// imported because the two files ship in different packages; the statuses are the contract
// between them, and `tests/browser-qa-delete-receipt.test.mjs` pins them on this side.
//
// Why it was needed: the collector read *any* refusal as `delete-not-sent`, so a product
// that correctly refuses to delete a referenced row was filed as a broken delete — measured
// on two unrelated generated products in the renderer gate (`商品档案`/`拣货任务` on one,
// `烘焙批次` on the other), where the refusal message is a designed, localized business rule.
// smoke has known this since it started reporting `delete-refused-by-rule` as a skip; this
// side never learned it. The exemption existed at one end only.
export function deleteRefusedByRule(calls) {
  const removes = (calls ?? [])
    .filter(call => /(?:^|\.)(?:remove|delete|destroy)\b/u.test(call?.procedure ?? ''));
  const refusals = removes
    .map(call => Number(call?.status))
    .filter(status => Number.isFinite(status) && status >= 400);
  return refusals.length > 0
    && refusals.every(status => status === 400 || status === 409 || status === 422);
}

// Which half of the delete failed, or null when both held.
//
// Both reads are required before a receipt: a row that vanishes from the DOM with no
// request behind it is an optimistic splice, and a request that lands while the row
// stays on screen is a query nothing invalidated. Only the pair proves the delete.
export function deletionProjectionFailure({
  removeAccepted, refusedByRule, visibleAfterDelete, visibleAfterReload,
}) {
  if (!removeAccepted) {
    if (!refusedByRule) return 'delete-not-sent';
    // 规则拒绝时,正确的产品行为是**行留在页上**并把拒绝说给读者。行没了才是缺陷:
    // 服务端拒了、界面却当作删掉了,下一次刷新它又会回来。
    return visibleAfterDelete ? null : 'delete-refused-but-row-removed';
  }
  if (visibleAfterDelete) return 'delete-result-still-visible';
  if (visibleAfterReload) return 'delete-not-persisted';
  return null;
}

// Why the browser never sent the create, when the browser is the one that refused it.
//
// `creationProjectionCause` reads an empty call list as "the submit handler only changed
// local state" and names the handler's file and line. That is one of two ways a submit
// produces no request, and it was the only one this pass could say. The other is native
// constraint validation: a click on a submit button inside a form with an unsatisfied
// `required` (or `pattern`, or `type="email"`) input never reaches the handler at all,
// and the browser reports it by focusing the control -- nothing this pass was reading.
// Measured on a generated coffee product: an `EntityForm` create page whose submit
// handler is the shared, correct one reported `no create request reached /api/trpc ...
// call create(data) from useCreateRecord` at entity-view-adapters.tsx:605. The handler
// named there already does exactly that, so the message asked for the code that was
// there, and no edit to that file could ever close it.
//
// The two halves are deliberately different sentences: an input the pass filled and the
// browser still rejects is the product's finding, and a control the pass never filled is
// this pass's own gap, which it should say plainly rather than dress up as a defect.
export function refusedSubmitCause({ invalidControls, unfilledFields, calls }) {
  if ((calls ?? []).some(call => /(?:^|\.)create\b/u.test(call?.procedure ?? ''))) return null;
  const invalid = (invalidControls ?? []).filter(control => control?.field);
  if (invalid.length > 0) {
    const detail = invalid
      .map(control => `${control.field} (${String(control.message ?? '').trim() || 'invalid'})`)
      .join(', ');
    return 'the browser blocked the submit before it reached the handler: '
      + `${detail}. The form never sent a request because constraint validation refused `
      + 'it, so the submit handler is not what to change -- make those controls accept a '
      + 'value a reader can actually enter, or drop the constraint the field does not need';
  }
  const unfilled = (unfilledFields ?? []).filter(Boolean);
  if (unfilled.length > 0) {
    return `this pass never filled ${unfilled.join(',')} (the control did not become `
      + 'visible in time), so an unsatisfied required field may have blocked the submit; '
      + 're-run before treating this as a defect in the submit handler';
  }
  return null;
}

export function creationProjectionFailure({ visibleBeforeReload, visibleAfterReload }) {
  if (visibleAfterReload) return null;
  return visibleBeforeReload ? 'create-not-persisted' : 'create-result-not-visible';
}

export function privateCreationProjectionFailure({ roleCanRead, submissionAccepted, visibleBeforeReload, visibleAfterReload }) {
  if (!roleCanRead && submissionAccepted) return null;
  return creationProjectionFailure({ visibleBeforeReload, visibleAfterReload });
}

export function hasVisibleLocatorMatch(matches) {
  return (matches ?? []).some(Boolean);
}

export function businessActionControlLabels({ businessLabel, text, accessibleLabel }) {
  // A control has one primary business label; recording both the declared label
  // and its full text creates verified entries that no passing flow can back.
  //
  // The accessible name is a floor, not a preference -- last in the list, so every receipt
  // this already wrote is written identically. A control whose text and `aria-label`
  // differ is named to the reader by its text, and that is the name the report holds it
  // to. It is here at all because an icon-only control has no text: the identity read
  // returned nothing, so a probe pressed a button, the form opened, and the pass wrote
  // neither a receipt nor a finding. A defect with no name survives a whole run.
  const primary = [businessLabel, text, accessibleLabel]
    .map(value => String(value ?? '').trim())
    .find(Boolean);
  return primary ? [primary] : [];
}

export function businessActionTargetKey({ viewId, routePath, capability, label }) {
  const normalizedCapability = String(capability ?? '').trim();
  const scope = String(viewId ?? '').trim()
    || (normalizedCapability === 'open-form'
      ? 'global'
      : `route=${String(routePath ?? '/').trim() || '/'}`);
  const normalizedLabel = String(label ?? '').trim().replace(/\s+/gu, ' ');
  return `${scope}:${normalizedCapability ? `${normalizedCapability}:` : ''}${normalizedLabel}`;
}

export function businessActionTargetsFromControl({
  businessLabel,
  text,
  capability,
  viewId,
  routePath,
  accessibleLabel,
}) {
  return businessActionControlLabels({ businessLabel, text, accessibleLabel }).map(label => businessActionTargetKey({
    viewId,
    routePath,
    capability,
    label,
  }));
}

// Which of a surface's update entries to press.
//
// The probe used to take `UPDATE_ENTRY_SELECTOR` in DOM order and press `.first()`. On a
// Calendar that is the pencil inside the day cell, which sits in the record's own
// `[data-record-id]` wrapper and is therefore exactly the control the report refuses to
// name -- so pressing it could never clear the target the report *did* name.
//
// Prefer the first entry the report would name; fall back to the first of any kind. The
// fallback is a fallback rather than a skip because on a table every edit button sits in
// its row and so is unreportable by the same rule, correctly, and the probe still has to
// press one of them. That case is byte-identical to the `.first()` this replaced.
export function preferredEntryIndex(entries) {
  const reportable = (entries ?? []).findIndex(
    entry => entry?.reportable && String(entry?.label ?? '').trim(),
  );
  return reportable === -1 ? 0 : reportable;
}

// What the mutation audit has already promised to press on this View.
//
// `mutationViews` is derived from the contract's model of a page -- one View, one entity,
// that entity's declared actions -- and the mutation audit walks exactly that list. So a
// View absent from it is a View no mutation probe will ever visit, and the commands it
// draws can only be cleared by something else.
//
// That is not a hypothetical shape. A detail page over `CoffeeBean` that renders the roast
// batches belonging to that bean draws `新建 · 烘焙批次`: a create for a *second* entity.
// The View declares no actions of its own, never enters `mutationViews`, and the only
// audit that can clear a create target never goes there -- `bean-detail:create:新建 · 烘焙批次`
// unverified on every round, forever, on a button that opens its form correctly.
export function claimedMutationCapabilities(mutationViews, viewId) {
  const view = (mutationViews ?? []).find(item => item?.viewId === viewId);
  if (!view) return [];
  return ['create', 'update'].filter(capability => view[capability]);
}

async function locatorHasVisibleMatch(locator) {
  const matches = await locator.evaluateAll(elements => elements.map(element => {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && Number(style.opacity) !== 0
      && rect.width > 0
      && rect.height > 0;
  }));
  return hasVisibleLocatorMatch(matches);
}

// A record detail surface draws the stepper for whatever record it has selected, and it
// does so off the entity's lifecycle machine -- not off the View's `actions`. So
// `booking-detail`, an `EntityDetail` declaring `actions: ['update','delete']`, renders
// 确认预约/取消预约 and used to be excluded here: the visible audit collected both
// buttons, no audit ever pressed one, and `unverifiedBusinessActionTargets` blocked the
// release with no page-side remedy short of deleting a working control.
//
// Measured on a generated freediving school: desktop reported none of this and mobile
// reported both, purely because `TrialBooking` is a `mode: 'empty-state'` entity -- the
// desktop pass browsed the detail page before its own create probe had made a record, so
// there was no selected record and no stepper to see. The gap was never viewport-shaped.
export function viewRequiresStateTransitionInspection(view) {
  if (!view || typeof view !== 'object') return false;
  if (['KanbanBoard', 'WorkflowView', 'EntityDetail'].includes(view.type)) return true;
  return viewActionIds(view).some(action => /transition|advance|approve|reject/iu.test(action));
}

// The stepper's transition buttons on a detail surface, which is where every template in
// this family actually puts them: `entity-detail-view` draws them under
// `[data-record-detail]` beside its record list, and `record-detail-dialog` draws the
// same component inside the dialog a row or a kanban card opens. Neither is a descendant
// of the `[data-record-id]` the record-scoped search below walks, so that search reported
// `missing-control` against a control that exists one selection away.
export const DETAIL_TRANSITION_CONTROL_SELECTOR =
  '[data-record-detail] [data-business-action="transition"], [data-record-detail] [data-transition-to]';
export const ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR =
  '[data-record-detail] [data-business-action="transition"]:not(:disabled), '
  + '[data-record-detail] [data-transition-to]:not(:disabled)';

// Where a surface keeps its transition control, decided before either search runs.
//
// `detail` and `record` are not alternatives to try in sequence for the same finding:
// they read different DOM and produce different failures, and running the record-scoped
// one on a detail surface is what produced the false `missing-control`. `none` is the
// honest third answer -- a surface drawing a stepper whose selected record has no
// outgoing edge draws no button, and there is nothing to press and nothing visible left
// unverified either.
export function stateTransitionSurfaceKind({ detailControls, detailStepperStates, recordCount }) {
  if (detailControls > 0) return 'detail';
  if (detailStepperStates > 0) return 'none';
  return recordCount > 0 ? 'record' : 'none';
}

export function shouldOpenRoleNavigation({ visibleTargets, expectedTargets, toggleVisible }) {
  return toggleVisible === true && visibleTargets < expectedTargets;
}

// Every element carrying the marker, in DOM order -- not `.first()`.
//
// `.first()` was the whole contract, and it has two failure modes that a product can
// hit without doing anything unreasonable. A responsive shell renders a phone control
// and a desktop one; at any viewport one of them is `display:none`, and when the hidden
// one sits earlier in the DOM `.first()` resolves to it, `isVisible()` says no, and
// nothing is ever clicked -- every destination behind that menu is then reported as
// `has no reachable navigation control` on a product a person navigates fine. The other
// direction: the marker lands on something that is really a link, `.first()` presses
// it, the page navigates away, and the rest of the pass runs from the wrong page.
//
// Pressing every marked control fixes the first and would make the second worse, which
// is why the driver below returns to the entry URL after any press that navigated. That
// return is the part that makes enumeration safe rather than merely broader.
export const NAVIGATION_TOGGLE_SELECTOR = '[data-navigation-toggle="true"]';
export const ALL_NAVIGATION_TOGGLE_SELECTOR = '[data-all-navigation-toggle="true"]';

// Which marked controls are worth pressing, given what the DOM holds.
//
// Not visible means not clickable. `aria-expanded="true"` means already open, and
// pressing it closes the thing being looked for -- the reachability audit carried no
// `aria-expanded` guard at all, so a menu that was already open got shut by the audit
// that needed it open.
export function navigationTogglePresses(markers) {
  const presses = [];
  for (const [index, marker] of markers.entries()) {
    if (marker.visible !== true) continue;
    if (marker.expanded === true || marker.expanded === 'true') continue;
    presses.push(index);
  }
  return presses;
}

// What to say when every marked control has been pressed and the destination is still
// not there. The old single message told the author to add a marker -- advice that reads
// as nonsense to someone who already has three of them, and which is how a real incident
// spent its time looking for a marker that was present all along. So the count is in the
// message, and a press that navigated the page away is named as its own cause.
export function unreachableNavigationFailure({ viewId, markers, pressed, navigatedAway }) {
  if (markers === 0) {
    return `${viewId} has no reachable navigation control; if it sits behind a menu or `
      + 'drawer, put data-navigation-toggle="true" on the control that opens it -- browser '
      + 'QA opens a collapsed navigation through that marker and no other';
  }
  const counted = markers === 1
    ? `1 element carries data-navigation-toggle="true" and this pass pressed ${pressed} of it`
    : `${markers} elements carry data-navigation-toggle="true" and this pass pressed ${pressed} of them`;
  if (navigatedAway) {
    return `${viewId} has no reachable navigation control; ${counted}, and one of those `
      + 'presses navigated the whole page away, so that marker is on a link rather than on '
      + `a menu control. Move it to the control that opens the menu holding ${viewId}`;
  }
  return `${viewId} has no reachable navigation control; ${counted}, and none of them `
    + `revealed [data-view-target="${viewId}"]. Either the marker sits on a control that `
    + `opens something else, or ${viewId} is not inside that menu at all`;
}

// Press the marked controls in DOM order until `satisfied()` says to stop.
//
// `satisfied` is the caller's own question -- a visible target, a visible switcher, a
// visible count -- asked between presses so a product with one working toggle still
// costs exactly one click. Without an `entryUrl` a press that navigates ends the loop
// rather than continuing from a page the caller never asked for.
export async function pressNavigationToggles(page, selector, { entryUrl = null, satisfied = null } = {}) {
  const toggles = page.locator(selector);
  const total = await toggles.count().catch(() => 0);
  const markers = [];
  for (let index = 0; index < total; index += 1) {
    const marker = toggles.nth(index);
    markers.push({
      visible: await marker.isVisible().catch(() => false),
      expanded: await marker.getAttribute('aria-expanded').catch(() => null),
    });
  }
  const outcome = { markers: total, pressed: 0, navigatedAway: false, satisfied: false };
  for (const index of navigationTogglePresses(markers)) {
    const before = page.url();
    await toggles.nth(index).click({ timeout: 2_000 }).catch(() => {});
    outcome.pressed += 1;
    await page.waitForTimeout(50);
    if (page.url() !== before) {
      outcome.navigatedAway = true;
      if (!entryUrl) break;
      await page.goto(entryUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(50);
      continue;
    }
    if (satisfied && await satisfied()) {
      outcome.satisfied = true;
      break;
    }
  }
  return outcome;
}

async function expandRoleNavigation(page, expectedTargets) {
  let visibleTargets = await page.locator(ROLE_NAVIGATION_VISIBLE_TARGET_SELECTOR).count();
  if (visibleTargets === 0) {
    await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      satisfied: async () => await page.locator(ROLE_NAVIGATION_VISIBLE_TARGET_SELECTOR).count() > 0,
    });
    visibleTargets = await page.locator(ROLE_NAVIGATION_VISIBLE_TARGET_SELECTOR).count();
  }
  const allNavigationToggles = page.locator(ALL_NAVIGATION_TOGGLE_SELECTOR);
  let allNavigationToggleVisible = false;
  for (let index = 0; index < await allNavigationToggles.count(); index += 1) {
    if (await allNavigationToggles.nth(index).isVisible().catch(() => false)) {
      allNavigationToggleVisible = true;
      break;
    }
  }
  if (shouldOpenRoleNavigation({ visibleTargets, expectedTargets, toggleVisible: allNavigationToggleVisible })) {
    await pressNavigationToggles(page, ALL_NAVIGATION_TOGGLE_SELECTOR, {
      satisfied: async () =>
        await page.locator(ROLE_NAVIGATION_VISIBLE_TARGET_SELECTOR).count() >= expectedTargets,
    });
  }
}

export function navigationCountProjectionMatches({ declaredTotal, countText, expectedCount }) {
  return navigationCountProjectionFailure({ declaredTotal, countText, expectedCount }) === null;
}

// Which half of the projection is wrong, so the message can say so.
//
// The two halves fail for opposite reasons and used to share one message that printed
// only `declaredTotal`. When the attribute was right and the text was not, that message
// read `navigation count does not match authorized contract leaves: expected 14,
// received 14` -- a failure whose own text says the two numbers are equal. A measured
// run read it, could not act on it, and spent ten minutes and eighteen tool calls
// before settling on an `sr-only` span holding the digits: invisible to the reader the
// visible-count rule exists for, and enough to pass.
export function navigationCountProjectionFailure({ declaredTotal, countText, expectedCount }) {
  if (declaredTotal !== expectedCount) {
    return `data-navigation-total is ${Number.isFinite(declaredTotal) ? declaredTotal : 'invalid'}, `
      + `but the contract authorizes ${expectedCount} navigation leaves`;
  }
  if (!String(countText).includes(String(expectedCount))) {
    return `data-navigation-total is ${expectedCount} and correct, but the element carrying it reads `
      + `${JSON.stringify(String(countText).trim().slice(0, 60))} -- the count has to be legible to a `
      + `reader, so render the number itself in that element. An sr-only span satisfies the string `
      + `check and no one it was written for`;
  }
  return null;
}

// Values that are not values, in text a reader can see.
//
// `¥NaN` shipped on every row of a delivered ledger -- real records included -- and
// passed typecheck, build, contract, projection, fields, and a full two-viewport
// browser pass. Nothing anywhere checked that a rendered number is a number. The cause
// was one page deciding money by column *name* (`expenseDate` matches /expense/), but
// the cause is not the point: `NaN`, `Invalid Date`, `[object Object]` and a bare
// `undefined` are wrong however they got there, and they are the cheapest defect on
// this list to find and the most expensive to leave in.
//
// Bounded to whole tokens so `NaNometer` and a product genuinely about `undefined`
// behaviour do not trip it, and read from business surfaces only.
const RENDERED_NON_VALUES = /(?<![A-Za-z0-9])(NaN|Invalid Date|\[object Object\]|undefined|\bNULL\b)(?![A-Za-z0-9])/u;

// A modal that is still up after its submit is not a failure -- but asserting "the
// result is visible" while it covers the list is. The dialog is given a moment to close
// itself, and closed if it does not: what is being measured is whether the record
// reached the View, not whether the author remembered to close a dialog.
// A create form pinned open above the records it creates.
//
// The counterweight to `missing create entry`. That check asks for an entry point and
// is satisfied by a create-mode form already on the route -- which is strictly the
// easier way to pass, so a run that meets a flaky dialog probe three times converges on
// deleting the dialog. A measured one did exactly that on six pages, and what shipped
// was a ledger, an inventory and an approvals queue each opening on a blank eight-field
// form the reader has to scroll past to reach the data they came for.
//
// The rule is not "no inline forms". A dedicated create page is a create form on the
// route and correct. What is wrong is a form that is always open *on top of the list it
// writes into*: the page is for reading records, and it opens as data entry.
export function pinnedCreateFormFailure({ viewId, hasRecordTable, createFormVisibleOnLoad, entryControls = 0 }) {
  if (!hasRecordTable || !createFormVisibleOnLoad) return null;
  return `${viewId}:create-form-pinned-over-its-own-list`
    + ' -- this View lists records and also opens with a blank create form above them, so the reader'
    + ' scrolls past data entry to reach the data. Put the form behind the entry control'
    + `${entryControls > 0 ? '' : ' (there is none)'}: put it in a Dialog, Sheet or Drawer, which is`
    + ' what a list View has to do with it anyway (`create-form-not-in-an-overlay`), and the create'
    + ' probe clicks the entry and waits for the form to appear.'
    + ' A page whose only job is creating one record may keep its form on the route -- a page with a'
    + ' table may not';
}

// The same rule one step later: the form opened, and it opened *in the page*.
//
// `pinnedCreateFormFailure` catches the form that was never behind anything. This
// catches the one that is: entry control clicked, form appears -- as a panel in the
// document flow that pushes the table down the page. Reported repeatedly, and the
// wording it was reported in is not about a check: 新建要弹出组件，非得给我塞到当前页面里.
// A list View is a reading surface, and eight fields of data entry shoved between the
// header and the records is not a layout anyone chose; it is what you get when the
// placement is left open and the cheapest thing to write is a `{showForm && <form/>}`.
//
// So on a View that lists records, the create form opens over the page: a `Dialog`, a
// `Sheet` or a `Drawer` -- anything whose content carries `role="dialog"`. Every one of
// them is already in `components/ui`, and the probe clicks the entry and waits for a
// visible form exactly as before, so nothing about passing gets harder.
//
// Unchanged: a page whose only job is creating one record. It has no list to cover, and
// its form belongs on the route.
const OVERLAY_ANCESTOR = '[role="dialog"], [role="alertdialog"], [data-slot="dialog-content"],'
  + ' [data-slot="sheet-content"], [data-slot="drawer-content"], [data-overlay-surface="true"]';

// The same rule for the form opened from a row, which is the worse half.
//
// `inlineCreateFormFailure` was written for create and this probe never asked the
// question at all, so an edit form in the document flow passed both the static gate and
// this pass. What shipped: a dish catalogue where 编辑 on the first row opened
// `编辑桂花酒酿奶冻` below the last row. Create at least pushes the table down from a
// control the reader just used at the top of it; update opens the form an unknown
// distance from the row that was clicked, so the click reads as doing nothing and the
// record being edited is off-screen from the fields being typed into.
//
// Same selector, same primitives, same probe. Only the sentence differs, because what
// goes wrong differs.
export function inlineUpdateFormFailure({ viewId, hasRecordTable, formInOverlay }) {
  if (!hasRecordTable || formInOverlay) return null;
  return `${viewId}:update-form-not-in-an-overlay`
    + ' -- the row control opens this edit form inside the page, so the form for the row that was'
    + ' clicked appears below every remaining row: the click reads as doing nothing, and the record'
    + ' being edited is off the screen the fields are being typed into. Wrap it in'
    + ' `Dialog`/`DialogContent`, `Sheet`/`SheetContent` or `Drawer`/`DrawerContent` from'
    + ' `components/ui` -- each gives its content `role="dialog"`, which is what this reads. Keep'
    + ' `data-view="EntityForm"` and `data-mode="update"` on the form inside it, and leave the'
    + ' control where it is: a row action stays on its row. What changes is where the form appears,'
    + ' not what opens it, and the probe clicks the same control and waits for a visible form'
    + ' exactly as it does now. An in-row editor -- fields replacing the cells of that one row --'
    + ' is the other correct answer and is not this failure: it is not a form stacked under the'
    + ' table. A page whose only job is editing one record has no list to cover and keeps its form'
    + ' on the route';
}

export function inlineCreateFormFailure({ viewId, hasRecordTable, formInOverlay }) {
  if (!hasRecordTable || formInOverlay) return null;
  return `${viewId}:create-form-not-in-an-overlay`
    + ' -- the entry control opens this create form inside the page, so the records the reader came'
    + ' for are pushed down the page by a blank form. On a View that lists records the create form'
    + ' opens over the page: wrap it in `Dialog`/`DialogContent`, `Sheet`/`SheetContent` or'
    + ' `Drawer`/`DrawerContent` from `components/ui` -- each gives its content `role="dialog"`,'
    + ' which is what this reads. Keep `data-view="EntityForm"` and `data-mode="create"` on the form'
    + ' inside it, and keep the entry control opening it: the probe clicks the entry and waits for a'
    + ' visible form exactly as it does now. A page whose only job is creating one record has no list'
    + ' to cover and keeps its form on the route';
}

export async function dismissOpenDialog(page) {
  const dialog = page.locator('[role="dialog"]:visible, [data-slot="dialog-content"]:visible').first();
  if (await dialog.count() === 0) return false;
  await dialog.waitFor({ state: 'hidden', timeout: 1_500 }).catch(() => {});
  if (await dialog.count() === 0 || !await dialog.isVisible()) return true;
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 1_000 }).catch(() => {});
  return true;
}

// Two dialogs open is never a stack an author drew on purpose -- `Dialog`,
// `AlertDialog`, `Sheet` and `Drawer` are all full-surface, and Radix does not compose
// two of them as an intentional layer. What produces it: a row wires
// `data-action="select"` onto itself with its own `onClick` to open a detail view, and
// an `ActionButton` for `update` sits nested inside that row with its own `onClick` --
// two independent pieces of state (`dialogOpen`, `detailRecord`), each with its own
// `<Dialog>`. A click on the nested button is also a click on the row, and nothing
// between them calls `stopPropagation`, so the button's handler and the row's handler
// both fire and both dialogs open: an edit form on top of, or beside, a read-only
// detail card for the same record, the row control that was clicked no longer doing
// what its label says. Traced from a real generated app's source, not guessed from the
// screenshot: `client/src/pages/shared.tsx`'s `EntityWorkspace` renders exactly this
// pair of Dialogs, and its row carries `onClick={() => setDetailRecord(record)}` with
// no propagation guard around the nested edit `ActionButton`.
export function overlayCollisionFailure({ viewId, context, overlays = [] }) {
  // Each entry is already one outermost DOM element (`visibleOverlaySurfaces` collects
  // one string per element, never per heading), so two dialogs that happen to render
  // the same heading -- or both render none -- are still two dialogs. Counted, not
  // deduplicated: deduplicating by text would read "two untitled dialogs" as one.
  const visibleHeadings = overlays.map(overlay => String(overlay ?? '').trim());
  if (visibleHeadings.length < 2) return null;
  return `${viewId}:overlay-collision:${context}:${visibleHeadings.length}-dialogs-visible:`
    + `${visibleHeadings.map(overlay => JSON.stringify(overlay.slice(0, 60))).join(' + ')}`
    + ' -- more than one dialog/sheet/drawer is visibly open at the same time. This is what a click on'
    + ' a nested control (an edit button inside a row that itself opens a detail view, most often)'
    + ' looks like once it bubbles: the row\'s own click handler and the nested control\'s handler both'
    + ' fire, and both open their own overlay over the same record. Call `event.stopPropagation()` in'
    + ' the nested control\'s handler, or check `event.target`/`event.currentTarget` in the row handler'
    + ' before it opens its own overlay. Only one `role="dialog"`/`role="alertdialog"`/sheet/drawer'
    + ' surface may be visibly open at a time';
}

// Collects the outermost visibly-open overlay surfaces, keyed by their own heading --
// a Dialog rendered inside another matched surface (a confirm AlertDialog raised from
// inside an open Dialog, say) is one layer stacked on purpose, not a collision, so only
// elements with no other match as an ancestor count.
async function visibleOverlaySurfaces(page) {
  return page.evaluate(selector => {
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const all = [...document.querySelectorAll(selector)].filter(visible);
    const outermost = all.filter(element => !all.some(other => other !== element && other.contains(element)));
    return outermost.map(element => (
      element.querySelector('[data-slot="dialog-title"], [role="heading"], h1, h2')?.textContent
      || element.textContent
      || ''
    ).trim());
  }, OVERLAY_ANCESTOR);
}

// A status/role/approval column color-coded by matching keywords in the rendered label
// collapses to one tone for every value the keyword list does not recognise -- a role
// column whose four values are none of 完成/拒绝/待/进行/... renders the same default
// tone four times, and a reader cannot tell the roles apart at a glance. Traced from
// the same real app's source as `overlayCollisionFailure` above: `StatusChip` in
// `client/src/pages/shared.tsx` derives its tone from `text.includes('取消')`,
// `text.includes('批准')` and a handful of other literal Chinese substrings, so
// `Yönetici`/`Kurucu`/`Developer`/`Personel` -- none of them containing any keyword the
// classifier knows -- render as the identical neutral pill, while a genuinely-coded
// column two rows down (approval status, whose values do contain the keywords) shows
// three distinct colors as intended. Same file, same component, same tone system:
// the failure is silent because it degrades to "no color" rather than to an error.
//
// This reads the same signal a person does: a table column whose cells wrap their
// value in a dedicated element -- never plain cell text -- filled with a real
// background color, grouped by column so unrelated fields are never compared against
// each other, and flagged when two declared values in the same column render with the
// exact same color. Two shapes are excluded up front because they are not status
// values and false-positive easily: a bare one-or-two-letter token (`JD`, `AM`) reads
// as avatar initials, not a category label, and a purely numeric or currency token
// reads as a bucketed metric (many raw values legitimately sharing one tone), not a
// closed set of options that each need their own.
const AVATAR_INITIALS = /^[A-Za-z]{1,2}$/u;
const BUCKETED_METRIC = /^[\d.,%$¥€£₺+-]+$/u;

export function statusToneCollisionFailures({ viewId, columns = [] }) {
  const failures = [];
  for (const column of columns) {
    const byText = new Map();
    for (const sample of column?.samples ?? []) {
      const text = String(sample?.text ?? '').trim();
      if (!text || AVATAR_INITIALS.test(text) || BUCKETED_METRIC.test(text) || byText.has(text)) continue;
      byText.set(text, sample);
    }
    if (byText.size < 2) continue;
    const byColor = new Map();
    for (const value of byText.values()) {
      const key = `${value.color}|${value.backgroundColor}`;
      if (!byColor.has(key)) byColor.set(key, []);
      byColor.get(key).push(value.text);
    }
    for (const texts of byColor.values()) {
      if (texts.length < 2) continue;
      failures.push(
        `${viewId}:status-tone-collision:${JSON.stringify(column?.header ?? '')}:`
        + `${texts.map(text => JSON.stringify(text)).join(' == ')}`
        + ' -- these are declared as different values of the same field, but render with the exact same'
        + ' color, so a reader cannot tell them apart at a glance -- the entire point of color-coding a'
        + ' status. This is what a tone classifier that matches known keywords in the rendered label'
        + ' produces for every value it does not recognise: they all fall through to the same default.'
        + ' Map each declared option to its own tone up front, keyed by the option\'s value -- not'
        + ' sniffed from substrings of its rendered label -- so an option nobody wrote a keyword for'
        + ' still gets a color no other option in the field has',
      );
    }
  }
  return failures;
}

// Cheap, DOM-only, and asks nothing of the contract: a table's own header row names
// each column, and a cell's badge either carries a real fill or it does not. No extra
// page load, no extra click -- this reads whatever table is already on screen.
async function collectStatusToneColumns(surface) {
  return surface.evaluate(() => {
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const TRANSPARENT = new Set(['rgba(0, 0, 0, 0)', 'transparent']);
    const columns = [];
    for (const table of document.querySelectorAll('table')) {
      if (!visible(table)) continue;
      const headerRow = table.querySelector('thead tr');
      const headers = headerRow ? [...headerRow.children].map(th => (th.textContent || '').trim()) : [];
      const rows = [...table.querySelectorAll('tbody tr')].filter(visible);
      headers.forEach((header, columnIndex) => {
        const samples = [];
        for (const row of rows) {
          if (row.children.length !== headers.length) continue;
          const cell = row.children[columnIndex];
          const badge = cell && cell.children.length === 1 ? cell.children[0] : null;
          if (!badge || !visible(badge)) continue;
          const text = (badge.textContent || '').trim();
          if (!text) continue;
          const style = window.getComputedStyle(badge);
          if (TRANSPARENT.has(style.backgroundColor)) continue;
          samples.push({ text, color: style.color, backgroundColor: style.backgroundColor });
        }
        if (samples.length > 0) columns.push({ header, samples });
      });
    }
    return columns;
  });
}

async function inspectStatusToneCollisions(surface, viewId) {
  if (await surface.count() === 0 || !await surface.isVisible()) return [];
  const columns = await collectStatusToneColumns(surface);
  return statusToneCollisionFailures({ viewId, columns });
}

export function renderedNonValueFailure({ viewId, samples = [] }) {
  for (const sample of samples) {
    const match = RENDERED_NON_VALUES.exec(String(sample?.text ?? ''));
    if (!match) continue;
    return `${viewId}:renders-a-non-value:${match[1]} in ${JSON.stringify(String(sample.text).trim().slice(0, 60))}`
      + ' -- a number that is not a number, a date that is not a date, or a value read off the wrong '
      + 'field. Format by the field\'s declared `type` from `entityFields(entity)`, not by matching '
      + 'its name: `expenseDate` matches /expense/ and `Intl.NumberFormat` turns a date into ¥NaN. '
      + 'A value that will not parse must render as itself, never as a formatted placeholder';
  }
  return null;
}

// Two ways the contract's own internals reach the reader, and neither is a taste call.
//
// The projection gate binds a field when a `th` carries *either* its name or its
// contract label, so the cheapest way to pass it is to print the name -- and a
// delivered admin table opened with SUBMITTERNAME / SUBMITTERCITY / SUBMITTEDAT across
// its header row while the contract declared 姓名, 城市 and 提交时间 for exactly those
// fields. The same table's 逝者 column printed
// `998c09d3-64a8-4eb5-b2df-d2060172bf80` and `initial-memorialdeceased-2`, because a
// relation rendered as its stored id binds as well as one rendered as the related
// record's name.
//
// Both read off the DOM on routes the navigation pass already visits, so they cost no
// extra page load, no extra click, and no screenshot.
export function normalizeVocabulary(value) {
  return String(value ?? '').toLowerCase().replace(/[\s_\-·:：、,，.。()（）[\]]/gu, '');
}

// Conservative on purpose: a false positive here accuses a real value of being an id.
// Only the shapes a store actually emits -- a uuid, a seeded `initial-…-2`, a long
// bare hex token. `QD-04 / L-128` is a grave number and must not match.
export function looksLikeRecordId(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(text)
    || /^(?:initial|seed|demo|sample|fixture)-[a-z0-9]+(?:-[a-z0-9]+)*$/iu.test(text)
    || /^[0-9a-f]{24,}$/iu.test(text);
}

export function contractVocabularyFailures({ viewId, headers = [], cells = [], labels = {}, relations = [] }) {
  const failures = [];
  const byNormalizedName = new Map(Object.entries(labels)
    .map(([name, label]) => [normalizeVocabulary(name), { name, label }]));
  for (const header of new Set(headers.map(text => String(text ?? '').trim()).filter(Boolean))) {
    const declared = byNormalizedName.get(normalizeVocabulary(header));
    if (!declared) continue;
    failures.push(`${viewId}: column header reads "${header}", the contract's field name. `
      + `It declares the label "${declared.label}" for ${declared.name} -- the projection gate `
      + `binds either one, so the name passes it and reaches the reader as a schema dump.`);
  }
  const relationSet = new Set(relations.map(normalizeVocabulary));
  const reported = new Set();
  for (const cell of cells) {
    const column = normalizeVocabulary(cell?.column);
    if (!column || !relationSet.has(column) || reported.has(column)) continue;
    if (!looksLikeRecordId(cell?.value)) continue;
    reported.add(column);
    failures.push(`${viewId}: the ${cell.column} column shows "${String(cell.value).trim().slice(0, 48)}", `
      + `a stored record id. Render the related record's primary field -- a relation bound to its `
      + `id satisfies the field gate and tells the reader nothing.`);
  }
  return failures;
}

export function workspaceGridLayoutFailures({
  viewportWidth = 0,
  gridWidth = 0,
  gridColumnCount = 0,
  directChildWidth = 0,
  surfaceWidth = 0,
  titleWidth = 0,
  titleLineHeight = 0,
  titleHeight = 0,
  titleLength = 0,
  verticalizedTextBlockCount = 0,
  collapsedGridChildCount = 0,
} = {}) {
  if (viewportWidth < 1024) return [];
  const failures = [];
  if (
    gridColumnCount >= 6
    && gridWidth >= viewportWidth * 0.5
    && directChildWidth > 0
    && directChildWidth < gridWidth * 0.35
    && surfaceWidth <= directChildWidth * 1.1
  ) failures.push('active-view-trapped-in-grid-column');
  if (
    titleLength >= 4
    && titleWidth > 0
    && titleWidth < 120
    && titleLineHeight > 0
    && titleHeight / titleLineHeight >= 3.5
  ) failures.push('page-title-wraps-per-character');
  if (surfaceWidth >= viewportWidth * 0.45 && verticalizedTextBlockCount > 0) {
    failures.push('business-content-wraps-per-character');
  }
  if (
    surfaceWidth >= viewportWidth * 0.45
    && collapsedGridChildCount >= 2
  ) failures.push('business-content-trapped-in-narrow-grid-tracks');
  return failures;
}

async function inspectWorkspaceLayout(surface, viewId) {
  if (await surface.count() === 0 || !await surface.isVisible()) return [];
  const metrics = await surface.evaluate(element => {
    const visible = candidate => {
      const style = window.getComputedStyle(candidate);
      const rect = candidate.getBoundingClientRect();
      return !candidate.hidden
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    let grid = element.parentElement;
    while (grid && grid !== document.body && window.getComputedStyle(grid).display !== 'grid') {
      grid = grid.parentElement;
    }
    let directChild = element;
    while (grid && directChild.parentElement && directChild.parentElement !== grid) {
      directChild = directChild.parentElement;
    }
    const gridColumns = grid
      ? window.getComputedStyle(grid).gridTemplateColumns.split(/\s+/u).filter(Boolean).length
      : 0;
    const title = [...element.querySelectorAll('h1, h2')].find(visible) ?? null;
    const titleStyle = title ? window.getComputedStyle(title) : null;
    const lineHeight = titleStyle
      ? Number.parseFloat(titleStyle.lineHeight) || Number.parseFloat(titleStyle.fontSize) * 1.2
      : 0;
    const verticalizedTextBlockCount = [...element.querySelectorAll('h2, h3, h4, th, dt, [role="heading"]')]
      .filter(visible)
      .filter(candidate => {
        const text = (candidate.textContent ?? '').trim().replace(/\s+/gu, '');
        // Below 2 characters wrapping cannot mean anything -- there is no second line to
        // put a character on. Above it, the width and line-count checks below are what
        // actually decide, so raising the floor to 4 excluded real cases rather than
        // narrow ones: a nav's own overflow toggle reading "更多1" (3 characters once the
        // space is stripped) wraps exactly this way at a single-digit hidden count, which
        // is the common case, and a floor of 4 never saw it.
        if (text.length < 2) return false;
        const rect = candidate.getBoundingClientRect();
        const style = window.getComputedStyle(candidate);
        const candidateLineHeight = Number.parseFloat(style.lineHeight)
          || Number.parseFloat(style.fontSize) * 1.2;
        if (rect.width >= 112 || candidateLineHeight <= 0) return false;
        if (rect.height / candidateLineHeight < 3) return false;
        // The box being three line-heights tall is where this check used to stop, and a
        // box is not a paragraph. A `dt` in a definition list is a grid row item: it
        // stretches to whatever its own `dd` needs, so the label beside an 80px thumbnail
        // is an 80px box holding one 19px line. Measured on a generated coffee roastery at
        // 1440x900, both Views this failed:
        //
        //   dt 主图    box 56x80  ->  text line boxes [28x19]        one line
        //   dt 细节图  box 56x80  ->  text line boxes [42x19]        one line
        //   dt 封面图  box 56x80  ->  text line boxes [42x19]        one line
        //
        // Every ToC detail View with an image field reported `business-content-wraps-per-
        // character` for a label that wrapped nowhere, which fails a run for something the
        // page is not doing and buries the findings that are real.
        //
        // A Range over the element's contents yields one rect per rendered line fragment,
        // so counting its distinct tops counts lines -- the thing the check is named after
        // -- rather than the height of the box they sit in. Multiple inline children share
        // a top when they share a line, which is why this rounds and de-duplicates rather
        // than counting rects. Kept as an additional condition, not a replacement: a label
        // genuinely broken one character per line still measures three line boxes, so the
        // case this was built for -- a nav's own 「更多 1」 toggle stacked 更 / 多 / 1 --
        // fails exactly as before.
        const range = candidate.ownerDocument.createRange();
        range.selectNodeContents(candidate);
        const lineTops = new Set([...range.getClientRects()]
          .filter(line => line.width > 0 && line.height > 0)
          .map(line => Math.round(line.top)));
        range.detach?.();
        return lineTops.size >= 3;
      }).length;
    const collapsedGridChildCount = [element, ...element.querySelectorAll('*')]
      .filter(visible)
      .filter(candidate => window.getComputedStyle(candidate).display === 'grid')
      .filter(candidate => candidate.getBoundingClientRect().width >= window.innerWidth * 0.4)
      .flatMap(candidate => {
        const gridRect = candidate.getBoundingClientRect();
        const columnCount = window.getComputedStyle(candidate).gridTemplateColumns
          .split(/\s+/u)
          .filter(Boolean).length;
        if (columnCount < 4) return [];
        return [...candidate.children].filter(child => {
          if (!visible(child)) return false;
          const rect = child.getBoundingClientRect();
          const textLength = (child.textContent ?? '').trim().replace(/\s+/gu, '').length;
          return textLength >= 4 && rect.width < 120 && rect.width < gridRect.width * 0.25;
        });
      }).length;
    return {
      viewportWidth: window.innerWidth,
      gridWidth: grid?.getBoundingClientRect().width ?? 0,
      gridColumnCount: gridColumns,
      directChildWidth: grid && directChild.parentElement === grid ? directChild.getBoundingClientRect().width : 0,
      surfaceWidth: element.getBoundingClientRect().width,
      titleWidth: title?.getBoundingClientRect().width ?? 0,
      titleLineHeight: lineHeight,
      titleHeight: title?.getBoundingClientRect().height ?? 0,
      titleLength: (title?.textContent ?? '').trim().replace(/\s+/gu, '').length,
      verticalizedTextBlockCount,
      collapsedGridChildCount,
    };
  });
  return workspaceGridLayoutFailures(metrics).map(failure => `${viewId}:${failure}`);
}

export function largestNavigationProjection(navigationByRole = {}, fallbackCount = 0) {
  const entries = Object.entries(navigationByRole);
  // `fallbackCount` is "how many leaves exist with no role scoping at all" -- correct
  // only when there is no per-role projection to measure, i.e. `navigationByRole` is
  // empty. Seeding the reduce's accumulator with it instead of with the bottom of the
  // range meant every real role's count had to beat the *total leaf count* to be
  // picked, which no role in a role-scoped app ever does -- nobody sees literally
  // everything, that is what scoping means. The result was `{ role: null, count:
  // fallbackCount }` surviving unchanged through the whole reduce: an 8-role, 59-view
  // product where the largest single role saw 21 views still reported "the contract
  // authorizes 59 navigation leaves" against a `role: null` that the caller then never
  // activates, comparing whatever role happened to already be on screen to a number no
  // role was ever meant to reach.
  if (entries.length === 0) return { role: null, count: fallbackCount };
  return entries.reduce(
    (largest, [role, viewIds]) => Array.isArray(viewIds)
      && (largest.role === null || viewIds.length > largest.count)
      ? { role, count: viewIds.length }
      : largest,
    { role: null, count: -1 },
  );
}

export function roleProjectionViewId(expectations, role) {
  const allowedViews = new Set(expectations.navigationByRole?.[role] ?? []);
  const accessible = expectations.mutationViews.filter(view => allowedViews.has(view.viewId));
  const roleCount = expectations.roles?.length ?? Object.keys(expectations.navigationByRole ?? {}).length;
  const hasPermissionDifference = view => [
    view.create ? view.createRoles : null,
    view.update ? view.updateRoles : null,
  ].some(capabilityRoles => Array.isArray(capabilityRoles)
    && capabilityRoles.length > 0
    && capabilityRoles.length < roleCount);
  return accessible.find(hasPermissionDifference)?.viewId ?? accessible[0]?.viewId ?? '';
}

export function businessActionContractFailures(actions = []) {
  return actions
    .filter(action => !action.capability && !action.semanticSubmit)
    .map(action => `business-command-missing-contract-marker:${action.label}`);
}

// The verdict used to be the label and nothing else, and the label is the half the
// author already knows. A recorded run read this file six times and grepped it eleven
// -- for `business-command-missing-contract-marker`, then `capability:|semanticSubmit`,
// then `businessActionPattern` -- to find out what satisfies the check, because the
// three ways to satisfy it live in this collector and nowhere the run is allowed to
// read. They are cheap to say, so they get said, once above the list.
export function businessActionContractRemedy(failures = []) {
  if (!failures.some(entry => String(entry).startsWith('business-command-missing-contract-marker:'))) {
    return [];
  }
  return [
    'Each command above is a visible button the contract cannot see. Mark it '
      + 'data-business-capability="<action|query|workflow id from @/contract>", or make it the '
      + 'real submit control of its form (type="submit", or a bare <button> inside the <form>). '
      + 'A control that is chrome rather than a business command belongs inside '
      + 'data-business-utility, and an <a href> that navigates already counts.',
  ];
}

// Whether the contract asks these two personas to look different *on this View*.
//
// The role audit compares one screen per persona. Two roles can differ across the product
// and be identical on the screen they were compared on, and when they are, an identical
// projection is the correct rendering rather than a defect -- there is no edit to the page
// that would separate them without contradicting the contract.
//
// Measured on a generated content studio: `admin` and `producer` hold identical
// create/update/delete on ContentTask, and `roleProjectionViewId` sends both to
// `studio-home`, whose entity is ContentTask. The pair differ on Creator, ReviewNote and
// AssetFile, so `contract-defects.mjs`'s `duplicateRoleProjections` -- which compares the
// whole product -- correctly does not list them, `repair.mjs`'s exclusion set therefore
// never matched, and `role-product-projection-did-not-change:admin,producer` came back as
// a fresh, unfileable blocker every round against a screen where the contract mandates
// the two be identical.
//
// create/update/delete and not read: read decides which Views a role reaches, and two
// roles sharing one projection string already share its `navigation` array. What is left
// to tell them apart on a single screen is which commands it draws, and all three verbs
// are inside the `actions` list the projection compares.
function viewSeparatesRoles(view, roles) {
  if (!view) return false;
  return [
    view.create ? view.createRoles : null,
    view.update ? view.updateRoles : null,
    view.deleteRoles,
  ].some(capabilityRoles => Array.isArray(capabilityRoles)
    && roles.some(role => capabilityRoles.includes(role))
    && roles.some(role => !capabilityRoles.includes(role)));
}

export function duplicateRoleProjectionFailures({
  rolesByProjection,
  strict = true,
  mutationViews = [],
  projectionViewByRole = new Map(),
}) {
  if (!strict) return [];
  const failures = [];
  const viewsById = new Map(mutationViews.map(view => [view.viewId, view]));
  for (const matchingRoles of rolesByProjection.values()) {
    if (matchingRoles.length <= 1) continue;
    // Every role in the group shares one projection string, and `activeViewId` is inside
    // it, so they were all measured on the same View -- reading it off the first is
    // reading it off all of them.
    //
    // Narrowed only where there is something to narrow with. No compared View recorded,
    // or a compared View this pass holds no grant data for -- a read-only surface, or one
    // whose only verb is `delete`, which `mutationViews` filters out -- and the group is
    // reported exactly as before. Silence on absent evidence is how a check quietly stops
    // being one, and the same default keeps every existing caller's behaviour unchanged.
    const comparedView = viewsById.get(projectionViewByRole.get(matchingRoles[0]) ?? '');
    if (comparedView && !viewSeparatesRoles(comparedView, matchingRoles)) continue;
    failures.push('role-product-projection-did-not-change');
    // Sorted, not encounter order: `contract-defects.mjs`'s `duplicateRoleProjections`
    // -- the static check whose whole job is telling `repair` not to spend a round on
    // this exact pair -- names the same group alphabetically (`group.sort()`), and
    // `repair.mjs`'s `unrepairable.has(entry.message)` is an exact string match against
    // that. Two roles tested in declaration order (`kurucu` before `developer`, say)
    // produced `...:kurucu,developer` here against `...:developer,kurucu` there --
    // never equal, so a pair the contract itself says is legitimately identical still
    // reached repair as a fresh, unfiled `identityFailures` entry every round. Reported
    // live: `duplicateRoleProjections` had already listed `["developer","kurucu"]` under
    // `notYours`, and the browser pass kept surfacing the same pair anyway under a
    // differently-ordered key repair's exclusion set never matched.
    failures.push(`role-product-projection-did-not-change:${[...matchingRoles].sort().join(',')}`);
  }
  return failures;
}

function selectorDescription(element) {
  if (element.id) return `#${element.id}`;
  const testId = element.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId}"]`;
  const tag = element.tagName.toLowerCase();
  const text = (element.textContent || '').trim().replace(/\s+/gu, ' ').slice(0, 40);
  return text ? `${tag}:${text}` : tag;
}

// A role chooser and an authenticated identity display do not promise the same options.
//
// With no eval door, every declared persona must remain reachable from the product's
// demo switcher; missing one is a real coverage defect. Behind a server-issued login
// door, the same control deliberately contains only the signed-in identity plus a
// "switch account" exit. Requiring every privileged role there would reward restoring
// the passwordless escalation path the door was introduced to remove.
export function missingRoleSwitcherOptions({ roles, values, serverIssuedEvalAccess }) {
  if (serverIssuedEvalAccess) return [];
  const available = new Set(Array.isArray(values) ? values : []);
  return (Array.isArray(roles) ? roles : []).filter(role => !available.has(role));
}

async function inspectRenderedState(page, plan, viewportName, expectations) {
  const criticalControls = Array.isArray(plan.criticalControls) ? plan.criticalControls : [];
  const hiddenCriticalControls = [];
  for (const control of criticalControls) {
    if (control.path && new URL(page.url()).pathname !== control.path) continue;
    const locator = page.locator(control.selector);
    const count = await locator.count();
    let visible = false;
    for (let index = 0; index < count; index += 1) {
      if (await locator.nth(index).isVisible()) {
        visible = true;
        break;
      }
    }
    if (!visible) hiddenCriticalControls.push(control.id);
  }

  const rendered = await page.evaluate(({ mobile, geographicMapViewIds, chartViewIds, temporalViews, roles, authEnabled, interactiveControlSelector, roleSwitcherSelector }) => {
    const isVisible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden
        && element.getAttribute('aria-hidden') !== 'true'
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const isInViewport = element => {
      const rect = element.getBoundingClientRect();
      return rect.right > 0
        && rect.bottom > 0
        && rect.left < window.innerWidth
        && rect.top < window.innerHeight;
    };
    // Where the control was written, from the `data-loc` the JSX plugin stamps on every
    // authored element (vite.config.ts: `jsxLocPlugin`). It is in the DOM of every
    // preview this pass drives and nothing read it.
    //
    // The cost of not reading it is the largest single item in the recorded runs. A
    // measured session read `browser-qa-collector.mjs` itself 96 times -- 258KB, a
    // sixth of everything it read all run -- reverse-engineering how a key like
    // `restaurant-hub:update:编辑` is assembled, because the finding named a control
    // and no file. A finding that says which line to open needs none of that.
    const sourceLoc = element => {
      const owner = typeof element.closest === 'function' ? element.closest('[data-loc]') : null;
      return (owner?.getAttribute('data-loc') || '').trim();
    };
    const withLoc = (text, element) => {
      const loc = sourceLoc(element);
      return loc ? `${text} @ ${loc}` : text;
    };
    const describe = element => {
      const tag = element.tagName.toLowerCase();
      const text = (element.textContent || '').trim().replace(/\s+/gu, ' ').slice(0, 40);
      const base = element.id
        ? `#${element.id}`
        : element.getAttribute('data-testid')
          ? `[data-testid="${element.getAttribute('data-testid')}"]`
          : text ? `${tag}:${text}` : tag;
      return withLoc(base, element);
    };
    // The accessible name of a control excludes aria-hidden and hidden subtrees
    // (ARIA spec). Reading raw textContent instead made a decorative counter part
    // of the label: the compiled operational shell renders
    // `<span>{label}</span><span aria-hidden="true">{index}</span>` inside its
    // navigation buttons, so the audit reported an action named "新增逝者02" that
    // no contract declares and no flow could ever verify. The compiler was already
    // correct; the collector was reading text the user never hears or reads.
    const visibleLabelText = node => {
      if (!node) return '';
      const clone = node.cloneNode(true);
      for (const hidden of clone.querySelectorAll('[aria-hidden="true"], [hidden]')) {
        hidden.remove();
      }
      return clone.textContent || '';
    };
    const accessibleText = element => {
      const labelledBy = element.getAttribute('aria-labelledby');
      const labelledText = labelledBy
        ? labelledBy.split(/\s+/u).map(id => document.getElementById(id)?.textContent || '').join(' ')
        : '';
      const label = element.labels ? [...element.labels].map(item => item.textContent || '').join(' ') : '';
      return [
        element.getAttribute('aria-label'),
        labelledText,
        label,
        element.getAttribute('alt'),
        element.getAttribute('title'),
        visibleLabelText(element),
      ].find(value => typeof value === 'string' && value.trim().length > 0)?.trim().replace(/\s+/gu, ' ') ?? '';
    };
    const interactive = [...document.querySelectorAll(interactiveControlSelector)].filter(isVisible);
    // 一个有名字的图表里面,没有名字的图形节点不是「没有名字的控件」。
    //
    // recharts 给它画的 `<g class="recharts-layer">` 加 `tabindex="0"`,于是
    // `[tabindex]:not([tabindex="-1"])` 把它选了进来,而它自己当然没有可访问名字。
    // 实测(生成的咖啡品牌应用 /ops-overview,1440px):两个 `g.recharts-pie`,都在一个
    // `role="img"` 里,那个 role 上挂着「订单 · 状态分布:待付款 2,…,已退款 1,峰值 待付款 2」
    // ——整张图的名字齐全,产品这边做对了。这条发现在渲染器基线门里三次运行全中,
    // 是一条稳定的假阳性。
    //
    // 按 ARIA,`role="img"` 的子树对辅助技术是不透明的:里面的东西本来就不该被单独暴露。
    // 两个条件都要:外层那个 role 自己**得有名字**(没有名字的图表是真问题,照报),而元素
    // 自身不是原生控件(role="img" 里真放了个按钮,那是另一回事,不豁免)。
    const NATIVE_CONTROL = 'button, a[href], input, select, textarea, [role="button"], [role="link"]';
    const insideNamedGraphic = element => {
      const graphic = element.closest('[role="img"]');
      if (!graphic) return false;
      if (!(graphic.getAttribute('aria-label') ?? '').trim()) return false;
      return !element.matches(NATIVE_CONTROL);
    };
    const unnamedInteractiveControls = interactive
      .filter(element => !accessibleText(element) && !insideNamedGraphic(element))
      .map(describe);
    const visibleInertControls = interactive
      .filter(element => element.closest('[inert]'))
      .map(describe);
    // Styled as clickable, holding no control. See `pointerInertControl` above.
    const pointerInertControls = [...document.querySelectorAll('div, li, article, section, span, p')]
      .filter(isVisible)
      // Native disclosure and form labels deliberately put pointer cursor on their
      // descendants. The descendant is not an inert imitation of a control: clicking it
      // activates the nearest summary/label. `closest(interactiveControlSelector)` does
      // not cover either native element, so inherited `cursor: pointer` used to report
      // every FAQ question span as an inert control.
      .filter(element => !element.closest('summary, label'))
      .filter(element => !element.matches(interactiveControlSelector))
      .filter(element => !element.closest(interactiveControlSelector))
      .filter(element => window.getComputedStyle(element).cursor === 'pointer')
      // A wrapper whose own child is the real control is styled for its child.
      .filter(element => !element.querySelector(interactiveControlSelector))
      .filter(element => !['label', 'summary', 'option'].includes(element.tagName.toLowerCase()))
      .filter(element => !['button', 'link', 'menuitem', 'option', 'tab', 'checkbox', 'radio', 'switch']
        .includes(element.getAttribute('role') ?? ''))
      // Markers forge attaches to things it knows are handled.
      .filter(element => !element.hasAttribute('data-action')
        && !element.hasAttribute('data-business-action')
        && !element.hasAttribute('data-view-target')
        && !element.hasAttribute('data-role-option'))
      // `cursor` inherits, so a pointer-styled card reports itself and every text node
      // inside it. The card is the thing the reader tried to click; report it once.
      .filter((element, _index, all) => !all.some(other => other !== element && other.contains(element)))
      .map(describe);
    const businessActionPattern = /(?:\b(?:create|add|save|submit|edit|update|delete|remove|assign|adjust|allocate|book|reserve|approve|reject|dispatch|sync|execute|confirm|resolve|export|view)\b|新建|新增|创建|保存|提交|编辑|更新|删除|分配|调整|安排|预约|预订|发起|同步|派发|确认|处理|推进|审批|驳回|导出|查看)/iu;
    const visibleBusinessActions = [...document.querySelectorAll('button, a[href], [role="button"]')]
      .filter(element => isVisible(element)
        && !element.matches(':disabled')
        && element.getAttribute('aria-disabled') !== 'true'
        && !element.closest('[data-result-selector-option], [data-view-target], [data-navigation-toggle]'))
      .filter(element => !element.closest('[data-business-utility]'))
      .filter(element => !['checkbox', 'radio', 'switch'].includes(element.getAttribute('role') ?? ''))
      // A record's own name is data, and `businessActionPattern` below cannot tell the
      // difference. `data-record-detail-target` can: it is the marker every template puts
      // on the control that opens a record -- the one `RECORD_ENTRY_SELECTOR` and the
      // record-interaction probe already read as navigation -- and its text is whatever
      // the primary field happens to hold.
      //
      // Measured on a generated content studio: two task titles were `流程节点确认` and
      // `客户回访确认`, the pattern reads `确认`, and both rows became phantom
      // commands -- two `business-command-missing-contract-marker` entries, two unverified
      // labels and two unverified targets, against buttons whose only job is to open the
      // row. The remedy those failures print (`mark it data-business-capability`) would
      // have been the wrong thing to do, and it blocked the release either way.
      //
      // `matches`, not `closest`: every template that writes this marker writes it on the
      // control itself (record-table, record-cards, dashboard-view, entity-detail-view,
      // entity-view-adapters), and a real command nested inside a marked container must
      // still be collected.
      //
      // A control that declares itself stays a command whatever else it carries. The
      // declaration is the author saying so, and it outranks this marker for the same
      // reason it outranks the label pattern.
      .filter(element => element.hasAttribute('data-business-capability')
        || element.hasAttribute('data-business-action')
        || element.hasAttribute('data-business-action-label')
        || !element.matches('[data-record-detail-target]'))
      .filter(element => element.hasAttribute('data-business-action-label')
        || !element.matches('[data-qa-field], [aria-haspopup="listbox"], [role="combobox"]'))
      .map(element => ({
        label: element.getAttribute('data-business-action-label') || accessibleText(element),
        // Marked by the author as a business command, whatever its label says. The
        // pattern below reads verbs in English and Chinese only, so on a Brazilian
        // memorial product `Acender vela` was not collected, was never clicked, and
        // shipped opening a toast and writing nothing. A control that declares itself is
        // a command in every language.
        declared: element.hasAttribute('data-business-capability')
          || element.hasAttribute('data-business-action')
          || element.hasAttribute('data-business-action-label'),
        capability: element.getAttribute('data-business-capability')
          || element.getAttribute('data-business-action')
          || (element.matches('a[href]') ? 'navigate' : ''),
        semanticSubmit: element.matches('button[type="submit"], input[type="submit"]')
          || (element.tagName === 'BUTTON' && !element.hasAttribute('type') && Boolean(element.closest('form'))),
        viewId: element.closest('[data-view-id]')?.getAttribute('data-view-id') || '',
        routePath: window.location.pathname,
        loc: sourceLoc(element),
      }))
      .filter(action => action.label
        && (action.declared || businessActionPattern.test(action.label)));
    const inertActionPattern = /^(?:查看|新建|新增|创建|保存|提交|编辑|更新|删除|安排|预约|预订|发起|同步|派发|确认|处理|推进|审批|驳回|导出|登录|切换|view|create|add|save|submit|edit|update|delete|schedule|book|approve|reject|export|sign[ -]?in)(?:\s|[^。！？.!?]){0,20}$/iu;
    const inertStatusOrNounPattern = /^(?:预约|预订|管理|查看|处理|审批|导出|booked?|managed?|view|processed?|approved?|exported?)$/iu;
    const inertActionFailures = [...document.querySelectorAll('span, div, p, small, strong')]
      .filter(element => isVisible(element)
        && element.children.length === 0
        && !element.closest(interactiveControlSelector)
        && !element.closest('form, aside, [data-view="EntityForm"], h1, h2, h3, h4, h5, h6')
        // `[data-field-value]`: 一条记录的字段**值**是数据,不是命令标签。这个渲染器把每个值
        // 单元格标成 `<dd data-field-value={field.name}>`,而这份文件在别处已经这样读它
        // (往上 250 行就有 `[data-field-value="${stateField}"]`)——同一个元素,在那边是
        // 「某字段的值」,在这里却被当成一句看起来像命令的死文本。
        // `[data-lifecycle-state]`:生命周期步进器的每一步都是一个状态名。
        //
        // 三个属性同一个成因,都是**产品已经把语义写出来了、这条检查没读**。中文状态词由
        // 动词加后缀构成(处理 → 处理中 / 待处理 / 已处理),而这条规则的动词表里有「处理」、
        // 尾部又允许 20 个字符,所以状态词、字段值、步进器步骤全数命中。实测
        // tob-coldchain-ops:`/exception-tickets` 的分组标题「处理中 1」、`/exception-detail`
        // 的字段值和 `li[data-lifecycle-state=处理中]` 步骤,三处都被要求变成按钮。
        //
        // 这不是放宽:按这些发现去改产品,就是把状态计数、字段值和流程步骤做成按钮——
        // 而这条规则真正要抓的那种东西(「一张 hover 会亮、点不动的卡片」),
        // `pointerInertControl` 用 `cursor: pointer` 抓,那才是作者自己声明的意图。
        && !element.closest('[data-record-id], [data-status], [data-business-status], [data-field-value], [data-lifecycle-state], [data-content="calendar-entry"]')
        && !element.closest('label, [role="status"], [role="alert"], [aria-live]'))
      .map(element => accessibleText(element))
      .filter(label => label && inertActionPattern.test(label) && !inertStatusOrNounPattern.test(label));
    const undersizedTouchTargets = mobile
      ? interactive.flatMap(element => {
        const rect = element.getBoundingClientRect();
        return rect.width < 44 || rect.height < 44
          ? [`${describe(element)}:${Math.round(rect.width)}x${Math.round(rect.height)}`]
          : [];
      })
      : [];

    const controlLayoutFailures = [];
    // Text squeezed into a column one character wide, anywhere on the page.
    //
    // `inspectWorkspaceLayout` has tested this since it was written and cannot see this
    // instance twice over: it runs inside `[data-view-id]`, and it only looks at
    // `h2, h3, h4, th, dt`. The delivered product's role switcher is in the app shell and
    // its options are not headings, so a list reading 管 / 理 / 员 down the right edge of
    // every page shipped past it — reported as 样式真难看, which it was.
    //
    // Any visible element whose own text is its only content, two characters or more,
    // narrower than 112px, and more than three line-heights tall is being wrapped one
    // character at a time. Leaf elements only: a wrapper inherits its child's shape and
    // would report the same defect twice.
    //
    // The floor used to be four, which is longer than 管理员 itself -- the three
    // characters in this comment's own recorded incident -- and excluded a second,
    // separately traced one: a generated nav's own overflow toggle, unstyled by the
    // template exactly as documented, reading 更多1 (three characters once the space is
    // stripped) at the single-digit hidden count that is the common case. Below two
    // characters wrapping cannot mean anything -- there is no second line to put a
    // character on -- and the width and line-count checks below are what actually decide
    // above that, so raising the floor past two was excluding real cases, not narrow ones.
    for (const candidate of [...document.querySelectorAll('body *')].filter(isVisible)) {
      if (candidate.children.length > 0) continue;
      const text = (candidate.textContent ?? '').trim().replace(/\s+/gu, '');
      if (text.length < 2) continue;
      const style = window.getComputedStyle(candidate);
      // Deliberate vertical text is a design decision and says so.
      if (style.writingMode && style.writingMode !== 'horizontal-tb') continue;
      const rect = candidate.getBoundingClientRect();
      const lineHeight = Number.parseFloat(style.lineHeight)
        || Number.parseFloat(style.fontSize) * 1.2;
      if (rect.width >= 112 || !(lineHeight > 0) || rect.height / lineHeight < 3) continue;
      controlLayoutFailures.push(`${describe(candidate)}:wraps-per-character`);
    }
    for (const input of [...document.querySelectorAll('input:not([type="hidden"]), textarea')].filter(isVisible)) {
      const parent = input.parentElement;
      if (!parent) continue;
      const inputRect = input.getBoundingClientRect();
      const paddingLeft = Number.parseFloat(window.getComputedStyle(input).paddingLeft) || 0;
      const textStart = inputRect.left + paddingLeft;
      const prefixRoots = [parent, parent.parentElement, parent.parentElement?.parentElement].filter(Boolean);
      const prefixCandidates = [...new Set(prefixRoots.flatMap(root => [
        ...(root.matches('[data-input-prefix], [data-slot="start-content"]') ? [root] : []),
        ...root.querySelectorAll('[data-input-prefix], [data-slot="start-content"], svg, [aria-hidden="true"]'),
      ]))]
        .filter(element => element !== input && isVisible(element))
        .filter(element => {
          const rect = element.getBoundingClientRect();
          return rect.left < inputRect.left + inputRect.width / 2
            && rect.right > inputRect.left
            && rect.top < inputRect.bottom
            && rect.bottom > inputRect.top;
        });
      for (const prefix of prefixCandidates) {
        const rect = prefix.getBoundingClientRect();
        if (rect.right + 6 > textStart) {
          controlLayoutFailures.push(`${describe(input)}:input-prefix-overlap`);
          break;
        }
      }
    }

    const semanticSections = [...document.querySelectorAll('section, article')]
      .filter(isVisible)
      .map(section => {
        const heading = section.querySelector('h1, h2, h3');
        const headingText = (heading?.textContent || '').trim().replace(/\s+/gu, ' ');
        const signature = (section.textContent || '').trim().replace(/\s+/gu, ' ').slice(0, 500);
        return { node: section, headingText, signature };
      })
      .filter(item => item.headingText && item.signature);
    const duplicateSemanticSections = [];
    for (let index = 0; index < semanticSections.length; index += 1) {
      const current = semanticSections[index];
      if (
        semanticSections.some((candidate, candidateIndex) => candidateIndex !== index
          && candidate.headingText === current.headingText
          && candidate.signature === current.signature
          // A section inside a section is nesting, not duplication: the outer one's
          // querySelector descends into the inner, so a region wrapper around a single
          // View resolves to the same heading and the same leading text as the View it
          // wraps. Reported as a duplicate, it sends a repair to delete content that
          // was only ever rendered once.
          && !candidate.node.contains(current.node)
          && !current.node.contains(candidate.node))
        && !duplicateSemanticSections.includes(current.headingText)
      ) {
        duplicateSemanticSections.push(current.headingText);
      }
    }

    const pageHierarchyFailures = [];
    for (const tabpanel of [...document.querySelectorAll('[role="tabpanel"]')].filter(isVisible)) {
      if ([...tabpanel.querySelectorAll('h1')].some(isVisible)) {
        pageHierarchyFailures.push('tabpanel contains h1 page heading');
      }
      if ([...tabpanel.querySelectorAll('main')].some(isVisible)) {
        pageHierarchyFailures.push('tabpanel contains nested main page shell');
      }
    }
    for (const main of [...document.querySelectorAll('main')].filter(isVisible)) {
      const headings = [...main.querySelectorAll('h1')].filter(isVisible);
      if (headings.length > 1) pageHierarchyFailures.push(`main contains ${headings.length} h1 page headings`);
      if ([...main.querySelectorAll('main')].some(isVisible)) pageHierarchyFailures.push('main contains nested main page shell');
    }

    const chartFailures = [];
    for (const viewId of chartViewIds) {
      const roots = [...document.querySelectorAll(`[data-contract-view="${CSS.escape(viewId)}"], [data-view-id="${CSS.escape(viewId)}"]`)].filter(isVisible);
      if (roots.length === 0) continue;
      for (const root of roots) {
        const chart = root.matches('[data-chart-type]') ? root : root.querySelector('[data-chart-type]');
        if (!chart || !isVisible(chart)) {
          chartFailures.push(`${viewId}:missing-visible-chart`);
          continue;
        }
        const pointCount = Number(chart.getAttribute('data-chart-point-count'));
        if (!Number.isInteger(pointCount) || pointCount <= 0) {
          chartFailures.push(`${viewId}:missing-observable-numeric-points`);
          continue;
        }
        const invalidCount = Number(chart.getAttribute('data-chart-invalid-count') ?? '0');
        if (!Number.isInteger(invalidCount) || invalidCount > 0) {
          chartFailures.push(`${viewId}:invalid-chart-values:${String(invalidCount)}`);
        }
        const values = [...root.querySelectorAll('[data-chart-value]')]
          .map(element => Number(element.getAttribute('data-chart-value')))
          .filter(Number.isFinite);
        if (values.length < pointCount) chartFailures.push(`${viewId}:chart-values-not-observable`);
      }
    }

    const periodFailures = [];
    const now = new Date();
    for (const temporal of temporalViews) {
      const root = document.querySelector(`[data-contract-view="${CSS.escape(temporal.viewId)}"], [data-view-id="${CSS.escape(temporal.viewId)}"]`);
      if (!root || !isVisible(root)) continue;
      const periodRoot = root.matches('[data-period-default="current"]')
        ? root
        : root.querySelector('[data-period-default="current"]');
      if (!periodRoot || !isVisible(periodRoot)) {
        periodFailures.push(`${temporal.viewId}:missing current-period controls`);
      } else {
        const readValue = element => 'value' in element ? String(element.value) : String(element.getAttribute('data-value') ?? element.textContent ?? '');
        if (temporal.granularities.includes('month')) {
          const month = periodRoot.querySelector('[data-period-granularity="month"]');
          const parsedMonth = Number((month ? readValue(month) : '').match(/\d{1,2}/u)?.[0]);
          if (!month || parsedMonth !== now.getMonth() + 1) periodFailures.push(`${temporal.viewId}:month does not default to current month`);
        }
        if (temporal.granularities.includes('year')) {
          const year = periodRoot.querySelector('[data-period-granularity="year"]');
          const parsedYear = Number((year ? readValue(year) : '').match(/\d{4}/u)?.[0]);
          if (!year || parsedYear !== now.getFullYear()) periodFailures.push(`${temporal.viewId}:year does not default to current year`);
        }
      }
      if (temporal.annualSummary && !root.querySelector('[data-period-summary="annual"]')) {
        periodFailures.push(`${temporal.viewId}:missing annual summary`);
      }
    }

    const mapFailures = [...document.querySelectorAll('[data-map-provider]')].flatMap(element => {
      const provider = element.getAttribute('data-map-provider') || 'unknown-map';
      const status = element.getAttribute('data-map-status') || 'missing-status';
      const isOpenStreetMap = provider === 'openstreetmap'
        && element.getAttribute('data-map-basemap') === 'openstreetmap';
      if (provider !== 'google-maps' && !isOpenStreetMap) return [`${provider}:unsupported-map-provider`];
      if (status !== 'ready') return [`${provider}:${status}`];
      if (!isVisible(element)) return [];
      if (provider === 'google-maps' && !element.querySelector('.gm-style')) {
        return [`${provider}:ready-without-rendered-basemap`];
      }
      if (isOpenStreetMap && !element.querySelector('[data-map-tile="openstreetmap"]')) {
        return [`${provider}:ready-without-rendered-basemap`];
      }
      return [];
    });
    for (const viewId of geographicMapViewIds) {
      const root = document.querySelector(`[data-view-id="${CSS.escape(viewId)}"], [data-contract-view="${CSS.escape(viewId)}"]`);
      if (!root || !isVisible(root)) continue;
      const provider = root.matches('[data-map-provider]') ? root : root.querySelector('[data-map-provider]');
      if (provider && provider.getAttribute('data-map-provider') !== 'google-maps'
        && !(provider.getAttribute('data-map-provider') === 'openstreetmap'
          && provider.getAttribute('data-map-basemap') === 'openstreetmap')) {
        mapFailures.push(`${viewId}:unsupported-map-provider:${provider.getAttribute('data-map-provider') || 'unknown'}`);
      }
    }

    const identityFailures = [];
    let roleSwitcherValues = null;
    const activeRole = document.querySelector('[data-active-role]')?.getAttribute('data-active-role') ?? '';
    const authenticated = authEnabled && (
      Boolean(document.querySelector('[data-authenticated="true"], [data-auth-state="authenticated"], [data-current-user-id], [data-current-account-id]'))
      || (Boolean(activeRole) && !/^(?:visitor|guest|anonymous|public)$/iu.test(activeRole))
    );
    const signInPattern = /(?:\b(?:sign[ -]?in|log[ -]?in)\b|登录)/iu;
    const visibleSignInAction = [...document.querySelectorAll('button, a[href], [role="button"]')]
      .some(element => isVisible(element) && signInPattern.test(accessibleText(element)));
    if (authenticated && visibleSignInAction) {
      identityFailures.push('authenticated-session-exposes-sign-in-action');
    }
    if (roles.length > 1) {
      if (!activeRole) identityFailures.push(`missing-active-role-projection:${roles.join(',')}`);
      const candidates = [...document.querySelectorAll(roleSwitcherSelector)];
      const visibleSwitcher = candidates.find(isVisible);
      const switcher = candidates.find(element => isVisible(element)
        && !element.matches(':disabled')
        && element.getAttribute('aria-disabled') !== 'true');
      // A phone shell is allowed to keep identity chrome inside its collapsed
      // navigation.  The switcher is not missing in that state: the visible,
      // marked toggle is the user-facing route to it, and the role projection audit
      // below drives that exact route.  Treating only an already-open switcher as
      // present made every otherwise-correct mobile drawer fail its initial rendered
      // snapshot before the collector had a chance to open it.
      const reachableCollapsedSwitcher = !visibleSwitcher
        && candidates.length > 0
        && [...document.querySelectorAll('[data-navigation-toggle="true"]')]
          .some(element => isVisible(element)
            && !element.matches(':disabled')
            && element.getAttribute('aria-disabled') !== 'true');
      const reachableSwitcher = switcher ?? (reachableCollapsedSwitcher
        ? candidates.find(element => !element.matches(':disabled')
          && element.getAttribute('aria-disabled') !== 'true')
        : null);
      if (!visibleSwitcher && !reachableCollapsedSwitcher) identityFailures.push(`missing-role-switcher:${roles.join(',')}`);
      else if (!reachableSwitcher) identityFailures.push(`role-switcher-not-usable:${roles.join(',')}`);
      else {
        const select = reachableSwitcher.matches('select') ? reachableSwitcher : reachableSwitcher.querySelector('select');
        const values = select
          ? [...select.options].map(option => option.value)
          : [...document.querySelectorAll('[data-role-option]')]
            .map(option => option.getAttribute('data-role-option'))
            .filter(Boolean);
        // The policy depends on how identity is issued, which lives outside the page.
        // Return the observation and apply that policy after evaluate rather than
        // teaching browser DOM code to guess whether this session crossed a server door.
        roleSwitcherValues = values;
      }
    }

    return {
      duplicateSemanticSections,
      chartFailures,
      controlLayoutFailures,
      inertActionFailures,
      identityFailures,
      mapFailures,
      pageHierarchyFailures,
      periodFailures,
      unnamedInteractiveControls,
      undersizedTouchTargets,
      visibleInertControls,
      pointerInertControls,
      visibleBusinessActions,
      roleSwitcherValues,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  }, {
    mobile: viewportName === 'mobile',
    geographicMapViewIds: expectations.geographicMapViewIds,
    chartViewIds: expectations.chartViewIds,
    temporalViews: expectations.temporalViews,
    roles: expectations.roles,
    authEnabled: expectations.authEnabled,
    interactiveControlSelector: INTERACTIVE_CONTROL_SELECTOR,
    roleSwitcherSelector: ROLE_SWITCHER_SELECTOR,
  });

  const { visibleBusinessActions, roleSwitcherValues, ...renderedState } = rendered;
  const missingRoleOptions = missingRoleSwitcherOptions({
    roles: expectations.roles,
    values: roleSwitcherValues,
    serverIssuedEvalAccess: evalDoorDeclared(),
  });
  if (missingRoleOptions.length > 0) {
    renderedState.identityFailures.push(`role-switcher-missing-options:${missingRoleOptions.join(',')}`);
  }
  const unboundBusinessActions = businessActionContractFailures(visibleBusinessActions);
  return {
    hiddenCriticalControls,
    ...renderedState,
    inertActionFailures: [
      ...businessActionContractRemedy(unboundBusinessActions),
      ...renderedState.inertActionFailures,
      ...unboundBusinessActions,
    ],
    visibleBusinessActionLabels: visibleBusinessActions.map(action => action.label),
    visibleBusinessActionTargets: visibleBusinessActions.map(businessActionTargetKey),
    // Keyed by both the target key and the bare label, because the two audits that
    // report an unverified control report it under one or the other. First writer
    // wins: the same label on two lines is reported once and one of them is the lead.
    businessActionSources: Object.fromEntries(visibleBusinessActions
      .filter(action => action.loc)
      .flatMap(action => [[businessActionTargetKey(action), action.loc], [action.label, action.loc]])
      .reverse()),
  };
}

function mergeRenderedAudits(audits) {
  const arrayFields = [
    'hiddenCriticalControls',
    'duplicateSemanticSections',
    'chartFailures',
    'controlLayoutFailures',
    'inertActionFailures',
    'identityFailures',
    'mapFailures',
    'pageHierarchyFailures',
    'periodFailures',
    'unnamedInteractiveControls',
    'undersizedTouchTargets',
    'visibleInertControls',
    'pointerInertControls',
    'visibleBusinessActionLabels',
    'visibleBusinessActionTargets',
  ];
  return {
    ...Object.fromEntries(arrayFields.map(field => [
      field,
      [...new Set(audits.flatMap(audit => audit[field]))],
    ])),
    businessActionSources: Object.assign({}, ...audits.map(audit => audit.businessActionSources ?? {})),
    horizontalOverflow: audits.some(audit => audit.horizontalOverflow),
  };
}

// The DOM half of `contractVocabularyFailures`: header texts, and the first rows of
// every column it can name. Reads only, on a page the navigation pass has already
// loaded, so it adds a single `evaluate` per View and nothing else.
async function readContractVocabulary(surface) {
  if (await surface.count() === 0 || !await surface.isVisible()) return { headers: [], cells: [] };
  return surface.evaluate(element => {
    const isVisible = node => {
      const style = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return !node.hidden && node.getAttribute('aria-hidden') !== 'true'
        && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const textOf = node => (node?.textContent || '').trim().replace(/\s+/gu, ' ');
    const headers = [...element.querySelectorAll('th, [data-column], dt, [data-field-name]')]
      .filter(isVisible)
      .map(node => textOf(node))
      .filter(Boolean);
    const cells = [];
    // Marked pairs first -- `[data-field-name]` with its nested `[data-field-value]` is
    // the shape the field gate itself reads.
    for (const marked of [...element.querySelectorAll('[data-field-name]')].filter(isVisible)) {
      const value = marked.querySelector('[data-field-value]');
      if (value) cells.push({ column: marked.getAttribute('data-field-name'), value: textOf(value) });
    }
    // Then tables, by column index, three rows deep: enough to see a column of ids and
    // little enough that a hundred-row list costs nothing to read.
    for (const table of [...element.querySelectorAll('table')].filter(isVisible)) {
      const headerCells = [...table.querySelectorAll('thead th, thead td')];
      const columns = headerCells.map(cell => cell.getAttribute('data-column') || textOf(cell));
      if (columns.length === 0) continue;
      for (const row of [...table.querySelectorAll('tbody tr')].slice(0, 3)) {
        const rowCells = [...row.children];
        columns.forEach((column, index) => {
          const cell = rowCells[index];
          if (column && cell) cells.push({ column, value: textOf(cell) });
        });
      }
    }
    return { headers, cells };
  });
}

async function inspectSearchBindings(page) {
  const failures = [];
  const controls = page.locator('[data-search-target]');
  const controlCount = await controls.count();
  const fingerprint = async locator => {
    if (await locator.count() === 0) return 'missing';
    return locator.first().evaluate(element => JSON.stringify({
      text: (element.textContent || '').trim().replace(/\s+/gu, ' '),
      records: [...element.querySelectorAll('[data-record-id]')]
        .filter(record => {
          const style = window.getComputedStyle(record);
          const rect = record.getBoundingClientRect();
          return !record.hidden && style.display !== 'none' && style.visibility !== 'hidden'
            && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
        })
        .map(record => record.getAttribute('data-record-id')),
      empty: element.getAttribute('data-search-empty') || '',
    }));
  };
  for (let index = 0; index < controlCount; index += 1) {
    const control = controls.nth(index);
    if (!await control.isVisible()) continue;
    const target = await control.getAttribute('data-search-target');
    if (!target) continue;
    const region = page.locator(`[data-search-results="${target.replace(/["\\]/gu, '\\$&')}"]`);
    if (await region.count() === 0) {
      failures.push(`search-result-region-missing:${target}`);
      continue;
    }
    const originalValue = await control.inputValue().catch(() => '');
    const before = await fingerprint(region);
    await control.fill('__manus_no_match__');
    await page.waitForTimeout(100);
    const after = await fingerprint(region);
    if (before === after) failures.push(`search-result-did-not-change:${target}`);
    await control.fill(originalValue);
    await page.waitForTimeout(50);
  }
  return failures;
}

async function inspectResultSelectors(page, scopeLabel = 'page') {
  const groups = await page.evaluate(roleSwitcherSelector => {
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    // `aria-current="true"` (or a role-scoped value like "page"/"step") is the correct
    // ARIA authority for "the current item in a set of related items" -- exactly what a
    // period/date picker chip is -- and this file already reads it that way elsewhere
    // (`[aria-current="date"]` in the temporal-control scan below). It was missing here,
    // so a chip built with `aria-current` instead of `aria-selected`/`aria-pressed`/a
    // class-name keyword read as never selected at all: a measured run's month picker
    // (`aria-current={... ? 'true' : undefined}`, its selected state carried entirely by
    // arbitrary-value Tailwind classes like `border-[var(--primary)]` that match none of
    // the checks below) never had a `selectedIndex` this scan could find.
    const selected = element => element.getAttribute('aria-selected') === 'true'
      || element.getAttribute('aria-pressed') === 'true'
      || element.getAttribute('data-state') === 'active'
      || element.getAttribute('data-selected') === 'true'
      || /^(?:true|page|step|location|date|time)$/iu.test(element.getAttribute('aria-current') || '')
      || /(?:^|\s)(?:active|current|selected)(?:\s|$)/iu.test(element.className || '');
    const visualKey = element => {
      const style = window.getComputedStyle(element);
      const before = window.getComputedStyle(element, '::before');
      const after = window.getComputedStyle(element, '::after');
      const decoratedChild = element.querySelector(':scope > *');
      const child = decoratedChild ? window.getComputedStyle(decoratedChild) : null;
      const childBefore = decoratedChild ? window.getComputedStyle(decoratedChild, '::before') : null;
      const childAfter = decoratedChild ? window.getComputedStyle(decoratedChild, '::after') : null;
      return [
        style.backgroundColor, style.borderColor, style.color, style.fontWeight,
        style.boxShadow, style.opacity, style.outline, style.transform,
        before.content, before.backgroundColor, before.borderColor,
        after.content, after.backgroundColor, after.borderColor,
        child?.backgroundColor, child?.borderColor, child?.color, child?.fontWeight,
        child?.boxShadow, child?.opacity, child?.outline, child?.transform,
        childBefore?.content, childBefore?.backgroundColor, childBefore?.borderColor,
        childAfter?.content, childAfter?.backgroundColor, childAfter?.borderColor,
      ].join('|');
    };
    const simpleVisualKey = element => {
      const style = window.getComputedStyle(element);
      return [
        style.backgroundColor,
        style.color,
        style.borderColor,
        style.fontWeight,
        style.boxShadow,
        style.opacity,
        style.outline,
        style.transform,
      ].join('|');
    };
    const candidates = [...document.querySelectorAll('[data-result-selector-group], [role="tablist"], div, section, header')];
    const result = [];
    for (const group of candidates) {
      if (!visible(group) || group.closest('header, nav, [role="navigation"]')) continue;
      const controls = [...group.querySelectorAll('[data-result-selector-option], button, [role="tab"], [aria-pressed]')]
        .filter(visible);
      if (controls.length < 2 || controls.length > 12) continue;
      if (controls.some(control => control.closest('form'))) continue;
      // A row of business commands is not a filter either, and for the same reason as
      // the role switcher below: the vocabulary already answers this, no visual
      // inference needed. `data-business-action` / `data-business-capability` /
      // `data-business-utility` mark a control as a command this product declared, and
      // a View with several independent create paths (a manual-entry primary button
      // beside secondary CSV/photo/etc. triggers) draws exactly the shape this loop
      // looks for -- 2-12 controls, one visually distinct. Read as a selector group, the
      // loop below clicks the "selected" option first (which for a `create` control
      // means opening its dialog), then clicks the next option through that dialog's own
      // backdrop -- a control the open dialog now covers, so the click waits out the
      // full action timeout for an obstruction nothing here ever clears. A recorded run
      // read this as `expense-cost could not be audited: locator.click: Timeout 5000ms
      // exceeded` for three straight rounds with the real click sites all clean, because
      // the click was never any of them.
      if (controls.some(control => control.hasAttribute('data-business-action')
        || control.hasAttribute('data-business-capability')
        || control.hasAttribute('data-business-utility'))) continue;
      // The role switcher is not a filter, and this check cannot tell the difference.
      // It ships unstyled with one visually distinct option -- the selected one -- so
      // `inferredVisualSelector` claims it, and then every persona whose page happens
      // to look the same fails `result-did-not-change`. Personas already have three
      // checks of their own (`role-navigation-mismatch`, `role-create-action-mismatch`,
      // `role-product-projection-did-not-change`), all of which compare against what
      // the contract grants; this one compares against nothing and demands a DOM
      // change that identical grants cannot produce. A measured run carried three of
      // these through all six of its browser passes and closed them by bolting a
      // decorative "current identity" badge onto the home page.
      if (group.matches(roleSwitcherSelector)
        || group.closest(roleSwitcherSelector)
        || controls.some(control => control.matches(roleSwitcherSelector)
          || Boolean(control.closest(roleSwitcherSelector)))) continue;
      if (!group.hasAttribute('data-result-selector-group')
        && group.getAttribute('role') !== 'tablist'
        && controls.some(control => control.hasAttribute('data-view-target')
          || Boolean(control.closest('nav, [role="navigation"]')))) continue;
      const nestedOwner = [...group.querySelectorAll('div, section, header')]
        .find(candidate => candidate !== group
          && controls.every(control => candidate.contains(control)));
      if (nestedOwner) continue;
      const descriptor = [group.id, group.className, group.parentElement?.className, group.getAttribute('role'), group.getAttribute('data-filter-group'), group.getAttribute('data-result-selector-group')]
        .filter(Boolean).join(' ');
      const repeatedItemOwners = controls
        .map(control => control.closest('article, li, [role="listitem"], [data-record-id], [data-content="calendar-entry"]'))
        .filter(Boolean);
      if (!group.hasAttribute('data-result-selector-group')
        && group.getAttribute('role') !== 'tablist'
        && new Set(repeatedItemOwners).size >= 2) continue;
      if (!group.hasAttribute('data-result-selector-group')
        && group.getAttribute('role') !== 'tablist'
        && group.querySelector('[data-result-selector-group], [role="tablist"]')) continue;
      const labels = controls.map(control => (
        control.getAttribute('aria-label') || control.textContent || ''
      ).trim().replace(/\s+/gu, ' '));
      if (labels.some(label => !label)) continue;
      const visualCounts = controls.reduce((counts, control) => {
        const key = visualKey(control);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return counts;
      }, new Map());
      const visuallySelected = controls.flatMap((control, index) => (
        visualCounts.get(visualKey(control)) === 1 ? [index] : []
      ));
      const simpleVisualCounts = controls.reduce((counts, control) => {
        const key = simpleVisualKey(control);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return counts;
      }, new Map());
      const simplySelected = controls.flatMap((control, index) => (
        simpleVisualCounts.get(simpleVisualKey(control)) === 1 ? [index] : []
      ));
      const visualSelection = visuallySelected.length === 1
        ? visuallySelected
        : simplySelected.length === 1
          ? simplySelected
          : [];
      const businessCommandPattern = /(?:新建|创建|添加|导出|删除|编辑|保存|提交|分配|调整|处理|审批|create|add|export|delete|edit|save|submit|send|open|book|request|assign|adjust|approve)/iu;
      const statusLabelPattern = /^(?:全部|所有|待.+|已.+|未.+|进行中|处理中|完成|午餐|晚餐|早餐|今天|今日|本周|本月|本年|all|pending|active|completed?|open|closed)$/iu;
      const allBusinessCommands = labels.every(label => businessCommandPattern.test(label) && !statusLabelPattern.test(label));
      const hasBusinessCommand = labels.some(label => businessCommandPattern.test(label) && !statusLabelPattern.test(label));
      const inferredVisualSelector = visualSelection.length === 1
        && !allBusinessCommands
        && !hasBusinessCommand;
      const inferredLabelSelector = labels.filter(label => statusLabelPattern.test(label)).length >= 2
        && !allBusinessCommands
        && !hasBusinessCommand;
      if (!group.hasAttribute('data-result-selector-group')
        && group.getAttribute('role') !== 'tablist'
        && !/(?:tab|filter|date|category|segment|switch|pill|chip|筛选|过滤|分类|日期|餐段|事件)/iu.test(descriptor)
        && !inferredVisualSelector
        && !inferredLabelSelector) continue;
      const semanticSelected = controls.flatMap((control, index) => selected(control) ? [index] : []);
      const selectedIndexes = semanticSelected.length === 1 ? semanticSelected : visualSelection;
      const id = `selector-${result.length}`;
      group.setAttribute('data-manus-qa-selector-group', id);
      controls.forEach((control, index) => control.setAttribute('data-manus-qa-selector-option', `${id}-${index}`));
      result.push({
        id,
        labels,
        selectedIndex: selectedIndexes.length === 1 ? selectedIndexes[0] : null,
        selectionContract: group.getAttribute('role') === 'tablist' || group.hasAttribute('data-result-selector-group'),
        pageJobSelector: labels.filter(label => /(?:单|记录|统计|汇总|明细|档案|设置|管理|录入|台账|queue|history|report|ledger|settings|management)/iu.test(label)).length
          >= Math.ceil(labels.length * 0.6),
        descriptor: descriptor.slice(0, 80),
      });
    }
    return result;
  }, ROLE_SWITCHER_SELECTOR);

  const failures = [];
  const snapshot = async groupId => page.evaluate(id => {
    const group = document.querySelector(`[data-manus-qa-selector-group="${CSS.escape(id)}"]`);
    if (!group) return '';
    const explicitResultOwner = group.hasAttribute('data-result-selector-group')
      ? group.parentElement?.closest('[data-view], [data-view-id], [data-contract-view], section, article, main')
      : null;
    const owner = explicitResultOwner
      || group.closest('section, article, [data-view-id], [data-contract-view], main')
      || group.parentElement
      || document.body;
    const root = owner.querySelector('[data-result-region]') || owner;
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const feedback = '[role="status"], [aria-live], [data-sonner-toast], [data-toast], .toast';
    const facts = [...root.querySelectorAll(
      '[data-record-id], [role="tabpanel"], [data-empty-state], [role="alert"], tbody tr, li, article, output, input[name], select[name], textarea[name]',
    )]
      .filter(element => visible(element) && !group.contains(element) && !element.closest(feedback))
      .map(element => [
        element.tagName,
        element.getAttribute('data-record-id') || '',
        element.getAttribute('name') || '',
        'value' in element ? String(element.value) : '',
        (element.textContent || '').trim().replace(/\s+/gu, ' '),
      ].join(':'));
    const excludedText = [group, ...(root === owner ? root.querySelectorAll('h1, h2, h3') : [])]
      .filter(element => visible(element))
      .map(element => (element.innerText || '').trim().replace(/\s+/gu, ' '))
      .filter(Boolean);
    let rootText = (root.innerText || '').trim().replace(/\s+/gu, ' ');
    for (const text of excludedText) rootText = rootText.split(text).join(' ');
    rootText = rootText.trim().replace(/\s+/gu, ' ');
    const optionLabels = [...group.querySelectorAll('[data-manus-qa-selector-option]')]
      .map(element => (element.textContent || '').trim().replace(/\s+/gu, ' '))
      .filter(Boolean);
    let semanticText = rootText;
    for (const label of optionLabels) semanticText = semanticText.split(label).join(' ');
    semanticText = semanticText
      .replace(/[\p{L}]+[-_]\d+/gu, 'ID')
      .replace(/\b\d+(?:[.:,]\d+)*(?:%|人|项|单|元)?\b/gu, '#')
      .trim()
      .replace(/\s+/gu, ' ');
    const structuredFacts = [...new Set(facts)].sort();
    const loadingCopy = /^(?:loading|正在加载|加载中)(?:[.。…]{0,3})$/iu;
    const loading = [...root.querySelectorAll('[aria-busy="true"], [data-loading-state], [data-state="loading"]')]
      .some(visible)
      || [...root.querySelectorAll('*')].some(element => visible(element)
        && loadingCopy.test((element.textContent || '').trim()))
      || loadingCopy.test(rootText);
    return {
      loading,
      signature: JSON.stringify(structuredFacts.length > 0
        ? { facts: structuredFacts, ...(root !== owner ? { resultText: rootText } : {}) }
        : { rootText })
        .slice(0, 12_000),
      semanticSignature: JSON.stringify({ semanticText }).slice(0, 12_000),
    };
  }, groupId);

  const stableSnapshot = async (groupId, semantic = false) => {
    let previous = '';
    let stableCount = 0;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const current = await snapshot(groupId);
      const signature = semantic ? current.semanticSignature : current.signature;
      if (!current.loading && signature && signature === previous) stableCount += 1;
      else stableCount = 0;
      if (stableCount >= 1) return signature;
      previous = current.loading ? '' : signature;
      await page.waitForTimeout(100);
    }
    return '';
  };

  // `count() === 0` catches the marker vanishing outright -- a React re-render that
  // rebuilds the selector DOM. It does not catch the marker surviving on a *different*
  // option: a virtualized or key-reused list can keep the same DOM node attached under
  // `data-manus-qa-selector-option="<id>-<index>"` while its label now reads something
  // else, because the earlier click in this same loop reordered or replaced the
  // underlying records. Clicking it then verifies the wrong option against the right
  // one's expected label, or the right option against a `previous` snapshot taken for
  // whatever used to be there. `expectedLabel` is the cheap, already-available identity
  // signal (`group.labels[index]`, captured at discovery) -- a mismatch here is the same
  // "stop inspecting, do not act on stale identity" call as a vanished marker, just for
  // the case where something still answers at that address.
  const clickVisibleOption = async (option, expectedLabel) => {
    if (await option.count() === 0 || !await option.isVisible()) return false;
    if (expectedLabel !== undefined) {
      const currentLabel = await evaluateAttachedLocator(option, element =>
        (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/gu, ' '));
      if (selectorOptionIdentityDrifted({ currentLabel, expectedLabel })) return false;
    }
    await option.click();
    return true;
  };

  for (const group of groups) {
    const original = group.selectedIndex === null
      ? null
      : page.locator(`[data-manus-qa-selector-option="${group.id}-${group.selectedIndex}"]`);
    let previous = await stableSnapshot(group.id, group.pageJobSelector);
    let unchangedCount = 0;
    for (let index = 0; index < group.labels.length; index += 1) {
      if (index === group.selectedIndex) continue;
      if (original) {
        if (!await clickVisibleOption(original, group.labels[group.selectedIndex])) break;
        previous = await stableSnapshot(group.id, group.pageJobSelector);
      }
      const option = page.locator(`[data-manus-qa-selector-option="${group.id}-${index}"]`);
      if (!await clickVisibleOption(option, group.labels[index])) break;
      const after = await stableSnapshot(group.id, group.pageJobSelector);
      // Kept in sync with `selected()` above -- the discovery pass and this verification
      // pass have to agree on what "selected" means, or a chip discovery correctly reads
      // as selected can fail verification for a reason discovery would never raise.
      const becameSelected = await evaluateAttachedLocator(option, element => element.getAttribute('aria-selected') === 'true'
        || element.getAttribute('aria-pressed') === 'true'
        || element.getAttribute('data-state') === 'active'
        || element.getAttribute('data-selected') === 'true'
        || /^(?:true|page|step|location|date|time)$/iu.test(element.getAttribute('aria-current') || '')
        || /(?:^|\s)(?:active|current|selected)(?:\s|$)/iu.test(element.className || ''));
      if (becameSelected === null) {
        // Navigation and result changes may legitimately rebuild the selector DOM.
        // The old QA marker is then stale, so stop inspecting this group instead of
        // waiting for a locator that can no longer exist.
        break;
      }
      if (group.selectionContract && !becameSelected) failures.push(`${scopeLabel}:selector:${group.descriptor}:${group.labels[index]}:selection-did-not-change`);
      if (!after || after === previous) {
        unchangedCount += 1;
        if (original) failures.push(`${scopeLabel}:selector:${group.descriptor}:${group.labels[index]}:result-did-not-change`);
      }
      previous = after;
    }
    if (!original && unchangedCount > 1) {
      failures.push(`${scopeLabel}:selector:${group.descriptor}:result-did-not-change`);
    }
    if (original) await clickVisibleOption(original);
  }
  return failures;
}

async function inspectTemporalControls(page, scopeLabel = 'page') {
  const controls = await page.evaluate(() => {
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const labelFor = element => (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '')
      .trim().replace(/\s+/gu, ' ');
    const pattern = /(?:查看)?(?:前|后|上|下)(?:一)?(?:天|日|周|月|年)|明日|昨日|上一页|下一页|向前|向后|previous|next/iu;
    return [...document.querySelectorAll('button, [role="button"]')]
      .filter(visible)
      .map(element => ({ element, label: labelFor(element) }))
      .filter(item => item.label && pattern.test(item.label))
      .filter(item => !item.element.closest('nav, [role="navigation"]'))
      .map((item, index) => {
        const id = `temporal-${index}`;
        item.element.setAttribute('data-manus-qa-temporal-control', id);
        return { id, label: item.label };
      });
  });

  const snapshot = async id => page.evaluate(controlId => {
    const control = document.querySelector(`[data-manus-qa-temporal-control="${CSS.escape(controlId)}"]`);
    if (!control) return { period: '', result: '' };
    const root = control.closest('[data-result-region], section, article, [data-view-id], [data-contract-view], main')
      || control.parentElement
      || document.body;
    const period = [...root.querySelectorAll('[data-temporal-period], [data-current-period], time, [aria-current="date"]')]
      .map(element => (element.textContent || '').trim().replace(/\s+/gu, ' '))
      .filter(Boolean)
      .join('|');
    const clone = root.cloneNode(true);
    for (const transient of clone.querySelectorAll(
      'script, style, h1, h2, h3, h4, h5, h6, time, [data-temporal-period], [data-current-period], [aria-current="date"], [role="status"], [aria-live], [data-sonner-toast], [data-toast], .toast, [data-manus-qa-temporal-control]',
    )) transient.remove();
    const facts = [...clone.querySelectorAll('[data-record-id], [data-result-item], th, td, dt, dd, [data-empty-state], [role="alert"], [data-query-fingerprint]')]
      .map(element => {
        const recordId = element.getAttribute('data-record-id') || '';
        const queryFingerprint = element.getAttribute('data-query-fingerprint') || '';
        const text = (element.textContent || '').trim().replace(/\s+/gu, ' ');
        return `${element.tagName}:${recordId}:${queryFingerprint}:${text}`;
      })
      .filter(Boolean);
    const result = facts.length > 0
      ? [...new Set(facts)].sort().join('|')
      : (clone.textContent || '').trim().replace(/\s+/gu, ' ');
    return { period: period.slice(0, 2_000), result: result.slice(0, 12_000) };
  }, id);

  const failures = [];
  for (const control of controls) {
    const before = await snapshot(control.id);
    const locator = page.locator(`[data-manus-qa-temporal-control="${control.id}"]`);
    await locator.click();
    await page.waitForTimeout(150);
    const after = await snapshot(control.id);
    if (before.period && after.period === before.period) {
      failures.push(`${scopeLabel}:temporal-control:${control.label}:period-did-not-change`);
    }
    if (!after.result || after.result === before.result) {
      failures.push(`${scopeLabel}:temporal-control:${control.label}:result-did-not-change`);
    }
  }
  return failures;
}

async function inspectDisclosureControls(page) {
  const controls = await page.evaluate(() => {
    const visible = element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const pattern = /通知|消息|提醒|notification|inbox|alert/iu;
    return [...document.querySelectorAll('button, [role="button"]')]
      .filter(element => visible(element)
        && !element.closest('nav')
        && !element.hasAttribute('data-view-target')
        && !element.matches('[data-business-action="open-form"], [data-business-capability="create"]'))
      .map(element => ({
        element,
        label: (() => {
          const labelledBy = element.getAttribute('aria-labelledby');
          const labelledText = labelledBy
            ? labelledBy.split(/\s+/u).map(id => document.getElementById(id)?.textContent || '').join(' ')
            : '';
          return (element.getAttribute('aria-label') || labelledText || element.getAttribute('title') || element.textContent || '')
            .trim().replace(/\s+/gu, ' ');
        })(),
      }))
      .filter(item => item.label && pattern.test(item.label))
      .map((item, index) => {
        const id = `disclosure-${index}`;
        item.element.setAttribute('data-manus-qa-disclosure-control', id);
        return { id, label: item.label };
      });
  });

  const failures = [];
  for (const control of controls) {
    await page.evaluate(() => {
      const visible = element => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
          && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
      };
      for (const surface of document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], [role="region"], [data-disclosure-surface], [data-popover-content]')) {
        if (visible(surface)) surface.setAttribute('data-manus-qa-existing-disclosure', 'true');
      }
    });
    const locator = page.locator(`[data-manus-qa-disclosure-control="${control.id}"]`);
    const controlState = await locator.evaluate(element => ({
      controlledId: element.getAttribute('aria-controls'),
    }));
    await locator.click();
    await page.waitForTimeout(100);
    const opened = await page.evaluate(({ controlId, controlledId }) => {
      const visible = candidate => {
        const style = window.getComputedStyle(candidate);
        const rect = candidate.getBoundingClientRect();
        return !candidate.hidden && style.display !== 'none' && style.visibility !== 'hidden'
          && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
      };
      const feedback = '[role="status"], [aria-live], [data-sonner-toast], [data-toast], .toast';
      const meaningfulSurface = surface => {
        if (!visible(surface) || surface.matches(feedback)) return false;
        const clone = surface.cloneNode(true);
        for (const transient of clone.querySelectorAll(feedback)) transient.remove();
        return (clone.textContent || '').trim().length > 0
          || clone.querySelector('button, a, input, select, textarea, [role="listitem"]') !== null;
      };
      const element = document.querySelector(`[data-manus-qa-disclosure-control="${controlId}"]`)
        ?? [...document.querySelectorAll('[aria-controls]')].find(candidate => candidate.getAttribute('aria-controls') === controlledId)
        ?? null;
      const controlled = controlledId ? document.getElementById(controlledId) : null;
      if (element?.getAttribute('aria-expanded') === 'true' && controlled && meaningfulSurface(controlled)) return true;
      return [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], [role="region"], [data-disclosure-surface], [data-popover-content]')]
        .some(surface => meaningfulSurface(surface)
          && surface.getAttribute('data-manus-qa-existing-disclosure') !== 'true'
        );
    }, { controlId: control.id, controlledId: controlState.controlledId });
    if (!opened) failures.push(`${control.label}:did-not-open-surface`);
    await page.keyboard.press('Escape');
  }
  return failures;
}

export async function evaluateAttachedLocator(locator, evaluate) {
  if (await locator.count() === 0) return null;
  try {
    return await locator.evaluate(evaluate);
  } catch (error) {
    if (await locator.count() === 0) return null;
    throw error;
  }
}

// `currentLabel === null` means the element vanished between the count/visibility check
// and this read (already covered by the vanished-marker case, but re-stated here so a
// caller does not have to reason about the two failure shapes separately) or the locator
// resolved to something with no readable label at all -- neither is safe to click and
// treat as the expected option. A real mismatch is the vanished-and-replaced case:
// something still answers at the marked address, but it is not the option discovered
// under that address.
export function selectorOptionIdentityDrifted({ currentLabel, expectedLabel }) {
  return currentLabel === null || currentLabel !== expectedLabel;
}

export function nativeCssSelectorOrNull(selector) {
  if (typeof selector !== 'string' || !selector.trim()) return null;
  if (/>>|:(?:has-text|text|text-is|visible|right-of|left-of|above|below|near)\s*\(/iu.test(selector)) {
    return null;
  }
  return selector;
}

export const BUSINESS_RESULT_SELECTOR = '[data-record-id], [data-business-result], [data-query-fingerprint], [data-field-value], [data-business-terminal]';

// The controls the report will not name, as one list.
//
// A control inside any of these is not something *the product* does: it is a record's own
// affordance (`data-record-id`), a way of choosing what to look at
// (`data-result-selector-option`, `data-view-target`, `data-navigation-toggle`) or a
// utility on the page furniture (`data-business-utility`). `visibleBusinessActionTargets`
// has always excluded them, and so the report never names them.
//
// It is a constant, and passed in, because the probes that *press* controls have to ask
// the same question. They were asking a similar one. A Calendar draws two ways to edit --
// a pencil inside the day cell's `[data-record-id]` wrapper, and a named `编辑` in the
// agenda row below it -- and the update probe took `UPDATE_ENTRY_SELECTOR` in DOM order
// and pressed the pencil. The report named the agenda row. So `visit-processing:update:编辑`
// stayed unverified for the life of the product while a probe pressed an edit button on
// that exact page every round: a permanent blocker with nothing to repair.
export const UNREPORTED_COMMAND_ANCESTOR_SELECTOR = [
  '[data-record-id]',
  '[data-result-selector-option]',
  '[data-view-target]',
  '[data-navigation-toggle]',
  '[data-business-utility]',
].join(', ');

async function visibleBusinessActionTargets(surface, viewId, routePath) {
  if (await surface.count() === 0 || !await surface.isVisible()) {
    return { targets: [], sources: {} };
  }
  const actions = await surface.evaluate((element, unreportedAncestor) => {
    const visible = item => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return !item.hidden
        && item.getAttribute('aria-hidden') !== 'true'
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    // The accessible name of a control excludes aria-hidden and hidden subtrees
    // (ARIA spec). Reading raw textContent instead made a decorative counter part
    // of the label: the compiled operational shell renders
    // `<span>{label}</span><span aria-hidden="true">{index}</span>` inside its
    // navigation buttons, so the audit reported an action named "新增逝者02" that
    // no contract declares and no flow could ever verify. The compiler was already
    // correct; the collector was reading text the user never hears or reads.
    const visibleLabelText = node => {
      if (!node) return '';
      const clone = node.cloneNode(true);
      for (const hidden of clone.querySelectorAll('[aria-hidden="true"], [hidden]')) {
        hidden.remove();
      }
      return clone.textContent || '';
    };
    const accessibleText = item => {
      const labelledBy = item.getAttribute('aria-labelledby');
      const labelledText = labelledBy
        ? labelledBy.split(/\s+/u).map(id => document.getElementById(id)?.textContent || '').join(' ')
        : '';
      return [
        item.getAttribute('data-business-action-label'),
        item.getAttribute('aria-label'),
        labelledText,
        visibleLabelText(item),
      ].find(value => typeof value === 'string' && value.trim())?.trim().replace(/\s+/gu, ' ') ?? '';
    };
    const actionPattern = /(?:\b(?:create|add|save|submit|edit|update|delete|remove|assign|adjust|allocate|book|reserve|approve|reject|dispatch|sync|execute|confirm|resolve|export|view)\b|新建|新增|创建|保存|提交|编辑|更新|删除|分配|调整|安排|预约|预订|发起|同步|派发|确认|处理|推进|审批|驳回|导出|查看)/iu;
    return [...element.querySelectorAll('button, a[href], [role="button"]')]
      .filter(item => visible(item)
        && !item.matches(':disabled')
        && item.getAttribute('aria-disabled') !== 'true'
        && !item.hasAttribute('data-qa-field')
        && !item.closest(unreportedAncestor)
        // The same record-identity exclusion the rendered-state audit makes, for the same
        // reason and with the same precedence: a declared control is a command, an
        // undeclared `[data-record-detail-target]` is a row's own name. Both audits feed
        // one `unverifiedBusinessActionTargets` list, so excluding it in one place only
        // moves the phantom rather than removing it -- `[data-record-id]` beside it
        // catches the row wrappers, and a dashboard card's list item carries no such
        // wrapper.
        && (item.hasAttribute('data-business-capability')
          || item.hasAttribute('data-business-action')
          || item.hasAttribute('data-business-action-label')
          || !item.matches('[data-record-detail-target]'))
        && !['checkbox', 'radio', 'switch'].includes(item.getAttribute('role') ?? ''))
      .map(item => ({
        label: accessibleText(item),
        capability: item.getAttribute('data-business-capability') || item.getAttribute('data-business-action') || '',
        loc: (item.closest('[data-loc]')?.getAttribute('data-loc') || '').trim(),
      }))
      .filter(action => action.label && actionPattern.test(action.label));
  }, UNREPORTED_COMMAND_ANCESTOR_SELECTOR);
  const targets = [];
  const sources = {};
  for (const action of actions) {
    const key = businessActionTargetKey({ ...action, viewId, routePath });
    targets.push(key);
    if (action.loc) {
      sources[key] ??= action.loc;
      sources[action.label] ??= action.loc;
    }
  }
  return { targets, sources };
}

async function inspectContractNavigation(page, targetUrl, expectations, viewportName, deadline = null) {
  const routeStateFailures = [];
  const mapFailures = [];
  // Receipts for the transition controls this pass actually pressed. They belong to the
  // navigation audit because that is the loop that presses them, and they are the only
  // thing that can clear a stepper button out of `unverifiedBusinessActionTargets` --
  // `businessActionTargets` beside them is the *visible* half of the same diff.
  const verifiedBusinessActionLabels = [];
  const verifiedBusinessActionTargets = [];
  // And the flows behind those receipts, for the one probe here that opens a form rather
  // than pressing a control in place. The mutation audit has always returned these; this
  // loop had none to return until `inspectUnclaimedFormCommands` gave it one.
  const primaryTaskFlows = [];
  const businessActionTargets = [];
  const businessActionSources = {};
  const verifiedNavigationViewIds = [];
  const verifiedRoutePathsByView = {};
  const skippedViewsByBudget = [];
  const observedDomainSignatures = new Map();
  const observedDomainFingerprints = new Map();
  const observedSemanticFingerprints = new Map();
  const observedHouseStyles = new Map();
  const observedDensities = new Map();
  // The drawn View's own frame, filled in when the loop reaches it. Null on every other
  // product: a run that never chose a design has nothing to be held to.
  let drawnView = null;
  const observedRoutePaths = new Map();
  await gotoSettled(page, targetUrl);
  const largestProjection = largestNavigationProjection(
    expectations.navigationByRole,
    expectations.navigationTotal ?? expectations.navigation.length,
  );
  const expectedAuthorizedCount = largestProjection.count;
  if (expectedAuthorizedCount > 12) {
    if (largestProjection.role) {
      const activeRole = await page.locator('[data-active-role]').first().getAttribute('data-active-role').catch(() => null);
      if (activeRole !== largestProjection.role) {
        if (await activateRole(page, largestProjection.role)) {
          await waitForRoleProjection(page, largestProjection.role, { requireSwitcher: true });
        }
      }
    }
    const countSurface = page.locator('[data-navigation-total]').first();
    if (await countSurface.count() > 0 && !await countSurface.isVisible()) {
      await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
        entryUrl: targetUrl,
        satisfied: () => countSurface.isVisible().catch(() => false),
      });
    }
    for (let attempt = 0; attempt < 60 && await countSurface.count() > 0; attempt += 1) {
      const declaredTotal = Number(await countSurface.getAttribute('data-navigation-total'));
      const countText = (await countSurface.textContent()) ?? '';
      if (navigationCountProjectionMatches({ declaredTotal, countText, expectedCount: expectedAuthorizedCount })) break;
      await page.waitForTimeout(50);
    }
    if (await countSurface.count() === 0 || !await countSurface.isVisible()) {
      routeStateFailures.push(
        `large navigation is missing its authorized leaf count (${expectedAuthorizedCount}): no visible element carries data-navigation-total with that number. A count rendered only inside an open drawer is absent while the drawer is closed, so either keep it outside or mark the opening control with data-navigation-toggle="true"`,
      );
    } else {
      const declaredTotal = Number(await countSurface.getAttribute('data-navigation-total'));
      const countText = (await countSurface.textContent()) ?? '';
      const countFailure = navigationCountProjectionFailure({
        declaredTotal,
        countText,
        expectedCount: expectedAuthorizedCount,
      });
      if (countFailure) {
        routeStateFailures.push(`navigation count does not match authorized contract leaves: ${countFailure}`);
      }
    }
  }
  // A sliced incremental run iterates only the scoped destinations, but the
  // unexpected-reachable check must compare against the complete inventory.
  const expectedViewIds = new Set(
    expectations.navigationExpectedViewIds ?? expectations.navigation.map(item => item.viewId),
  );
  const reachableTargets = await page.locator('[data-view-target]').evaluateAll(elements => elements
    .filter(element => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    })
    .map(element => element.getAttribute('data-view-target'))
    .filter(Boolean));
  for (const viewId of reachableTargets) {
    if (!expectedViewIds.has(viewId)) routeStateFailures.push(`unexpected reachable navigation:${viewId}`);
  }
  for (const destination of expectations.navigation) {
    // Same check, same reason, as the mutation loop's -- see its comment. This one
    // reads rather than writes, so an interruption here leaves no persisted state to
    // corrupt, but it is not therefore safe to leave unbounded: measured directly, a
    // 59-View app's navigation pass alone ran ~7 minutes with every later audit type
    // already skipped by budget, which is still exactly the runtime an external kill
    // was meant to be avoided by having. The budget's job is bounding wall-clock time
    // before an outside timeout fires, not only preventing corruption; corruption risk
    // is why the mutation loop's gate was written first, not the whole of what this
    // gate is for.
    if (auditBudgetExhausted(deadline)) {
      skippedViewsByBudget.push(destination.viewId);
      continue;
    }
    // Per destination, not per audit.
    //
    // One `locator.click` that times out used to abort the whole navigation pass:
    // `collectAuditSafely` caught it one level up, filed a single
    // `audit:contract-navigation:locator.click: Timeout 5000ms exceeded`, and every
    // view after the failing one went unaudited. So each round revealed one layer of
    // defects, the author fixed it, and the next ~70s pass revealed the layer behind
    // it -- measured at eleven rounds over 100 minutes on findings that were all
    // present in the product on round one.
    //
    // A view that throws now costs that view. The message names it, which also keeps
    // it attributable to the incremental scope.
    try {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
      // `auditRoles`, not `roles`: see its comment where it is built. Falls back for a
      // hand-built navigation item that predates the field.
      const auditRoles = destination.auditRoles ?? destination.roles;
      if (auditRoles.length > 0) {
        const activeRole = await page.locator('[data-active-role]').first().getAttribute('data-active-role');
        if (auditRoleNeedsActivation(activeRole, auditRoles)) {
          if (await activateRole(page, auditRoles[0])) {
            await waitForRoleProjection(page, auditRoles[0]);
          }
        }
      }
      // A destination inside a drawer is reachable to a person and invisible to this
      // audit unless the control that opens it carries the marker the collector clicks.
      // Every element carrying it gets pressed, not the first one in DOM order: see
      // `pressNavigationToggles` for the two ways `.first()` reached the wrong element.
      const targetSelector = `[data-view-target="${destination.viewId}"]`;
      const targetReached = async () => {
        const found = page.locator(targetSelector).first();
        return await found.count() > 0 && await found.isVisible();
      };
      const opened = { markers: 0, pressed: 0, navigatedAway: false };
      if (!await targetReached()) {
        const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
          entryUrl: targetUrl, satisfied: targetReached,
        });
        opened.markers = press.markers;
        opened.pressed = press.pressed;
        opened.navigatedAway = press.navigatedAway;
      }
      if (!await targetReached()) {
        const press = await pressNavigationToggles(page, ALL_NAVIGATION_TOGGLE_SELECTOR, {
          entryUrl: targetUrl, satisfied: targetReached,
        });
        opened.navigatedAway = opened.navigatedAway || press.navigatedAway;
      }
      if (!await targetReached()) {
        routeStateFailures.push(unreachableNavigationFailure({
          viewId: destination.viewId,
          markers: opened.markers,
          pressed: opened.pressed,
          navigatedAway: opened.navigatedAway,
        }));
        continue;
      }
      const target = page.locator(targetSelector).first();
      const startPath = new URL(page.url()).pathname;
      await target.click();
      await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
      await page.waitForTimeout(100);
      const endPath = new URL(page.url()).pathname;
      const itemFailures = [];
      const declaredPath = `/${destination.viewId}`;
      if (endPath === startPath && endPath !== declaredPath) {
        itemFailures.push(`${destination.viewId} URL did not change`);
      }
      const duplicatePathViewId = observedRoutePaths.get(endPath);
      if (duplicatePathViewId) itemFailures.push(`${destination.viewId} reused the route path from ${duplicatePathViewId}`);
      else observedRoutePaths.set(endPath, destination.viewId);
      const surface = page.locator(`[data-view-id="${destination.viewId}"]`).first();
      // Route components are lazy. `networkidle` can precede their React commit when the
      // chunk is already cached and no request remains to keep the network busy. Wait on
      // the declared surface itself before calling it missing; the wait returns
      // immediately on the normal path and remains bounded on a genuinely broken page.
      await surface.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
      const surfaceVisible = await surface.count() > 0 && await surface.isVisible();
      if (!surfaceVisible) {
        itemFailures.push(`${destination.viewId} did not render its declared View identity`);
      } else {
        itemFailures.push(...await inspectWorkspaceLayout(surface, destination.viewId));
        if (destination.taskTopology === 'calendar') {
          const calendarGrid = surface.locator('[data-view="CalendarView"] [role="grid"], [role="grid"][aria-label*="calendar" i], [role="grid"][aria-label*="日历"]');
          // Seven readable day columns need 52rem. On a phone the renderer replaces that
          // clipped grid with the same month's compact agenda, rather than making the
          // reader drag sideways through 4/7 invisible days. Accept only that explicit
          // alternative, only on mobile; desktop still has to draw the grid it declared.
          const compactAgenda = viewportName === 'mobile'
            ? surface.locator('[data-time-agenda]:visible').first()
            : null;
          const hasCompactAgenda = Boolean(compactAgenda && await compactAgenda.count() > 0);
          if ((await calendarGrid.count() === 0 || !await calendarGrid.first().isVisible())
            && !hasCompactAgenda) {
            itemFailures.push(`${destination.viewId} declares calendar task topology without a visible date grid`);
          }
        }
        if (destination.taskTopology === 'resource-matrix') {
          const resourceFacts = surface.locator('[data-record-id], [data-view="ResourceUtilizationView"] [data-field-value], [data-view="KanbanBoard"] [data-record-id]');
          if (await resourceFacts.count() < 2) {
            itemFailures.push(`${destination.viewId} declares resource-matrix task topology without observable resource occupancy facts`);
          }
        }
        if (destination.taskTopology === 'risk-worklist') {
          const riskSurface = surface.locator('[data-view="RiskRadarView"], [data-view="TaskTriageView"], [data-risk-level]');
          if (await riskSurface.count() === 0 || !await riskSurface.first().isVisible()) {
            itemFailures.push(`${destination.viewId} declares risk-worklist task topology without a risk work surface`);
          }
        }
        if (destination.fieldTokens.length > 0) {
          await surface.locator('[data-field-value], [data-empty-state], [role="alert"]').first()
            .waitFor({ state: 'visible', timeout: 6_500 })
            .catch(() => {});
        }
        if (destination.strictDomain) {
          const signature = await surface.getAttribute('data-domain-signature');
          if (!signature) itemFailures.push(`${destination.viewId} has no domain result signature`);
          else {
            if (signature !== destination.domainSignature) {
              itemFailures.push(`${destination.viewId} domain signature does not match the contract`);
            }
            const duplicateViewId = observedDomainSignatures.get(signature);
            if (duplicateViewId) {
              itemFailures.push(`${destination.viewId} did not produce a distinct domain result from ${duplicateViewId}`);
            } else {
              observedDomainSignatures.set(signature, destination.viewId);
            }
          }
        }
        const fingerprint = await renderedDomainFingerprint(surface, destination);
        observedHouseStyles.set(
          destination.viewId,
          await renderedHouseStyle(surface).catch(() => null),
        );
        // Glyph occupancy does not describe a calendar/map/chart. Their information is
        // carried by position, tracks and axes, while `renderedDensity` intentionally
        // ignores borders and flat grounds so empty cards cannot buy a pass. Comparing a
        // full month grid to a prose landing page therefore calls the calendar sparse
        // precisely because it is a calendar. Those surfaces have their own structural
        // audits; keep this cross-page prose/record comparison to non-visualized Views.
        const structurallyMeasuredElsewhere = hasStructuralDensityAudit(destination, expectations);
        if (!structurallyMeasuredElsewhere) {
          const density = await renderedDensity(surface).catch(() => null);
          const projectedFields = Math.max(1, destination.fieldNames?.length ?? 0);
          observedDensities.set(destination.viewId, density ? {
            ...density,
            comparisonGroup: [
              destination.densityGroup ?? 'unknown',
              `${density.records}-records`,
              `${projectedFields}-fields`,
            ].join('|'),
          } : null);
        }
        // Desktop only: a phone fold that leads with the title is ordinary. The desktop
        // fold that carries nothing was the delivered failure.
        if (viewportName === 'desktop') {
          const fold = await foldAudit(page).catch(() => null);
          if (fold) {
            const failure = foldFailure({ viewId: destination.viewId, ...fold });
            if (failure) itemFailures.push(failure);
          }
        }
        // One screenshot, on one View, for the one comparison that needs pixels: the page
        // the product opens on, against this pack's own fill target. Everything else here
        // reads layout.
        if (viewportName === 'desktop' && destination.viewId === expectations?.primaryViewId) {
          drawnView = {
            fill: await page.screenshot({ type: 'png' })
              .then(png => frameFill(page, png.toString('base64')))
              .catch(() => null),
            // A View whose records are all behind an empty state is a screen the pack's own
            // reference never depicted either, and holding it to a fill target measured off
            // a populated screen is the check arguing with a product that is fine.
            emptyState: await surface.locator('[data-empty-state]').first().isVisible()
              .catch(() => false),
          };
        }
        if (!fingerprint.exact) itemFailures.push(`${destination.viewId} has no observable domain result facts`);
        else {
          const duplicateViewId = observedDomainFingerprints.get(fingerprint.exact);
          if (duplicateViewId) {
            itemFailures.push(`${destination.viewId} rendered the same domain result as ${duplicateViewId}`);
          } else {
            observedDomainFingerprints.set(fingerprint.exact, destination.viewId);
          }
          const semanticDuplicateViewId = observedSemanticFingerprints.get(fingerprint.semantic);
          if (semanticDuplicateViewId) {
            itemFailures.push(`${destination.viewId} only renamed labels, identifiers, or numbers from ${semanticDuplicateViewId} instead of rendering a distinct business result`);
          } else {
            observedSemanticFingerprints.set(fingerprint.semantic, destination.viewId);
          }
          if (!(destination.allowsEmptyState && fingerprint.hasVisibleEmptyState)) {
            for (const tokens of destination.fieldTokens) {
              if (!tokens.some(token => fingerprint.visibleFields.some(field => field === token || field.includes(token)))) {
                itemFailures.push(`${destination.viewId} did not render declared field ${tokens[0]}`);
              } else if (!tokens.some(token => fingerprint.boundFields.some(field => field === token || field.includes(token)))) {
                itemFailures.push(`${destination.viewId} did not bind declared field ${tokens[0]} to visible result values`);
              }
            }
          }
          const unexpectedFields = unexpectedProjectionFields(destination, fingerprint);
          if (unexpectedFields.length > 0) {
            // Naming only the rejected set is what sent a recorded run into this file: it
            // grepped `unexpectedProjectionFields`, then `viewFieldTokens`, then
            // `projectedColumns`, then `SURFACE_PROJECTION_PATH` in a second script, and
            // finally `rg -rn "surface-projection" references/ SKILL.md`, which returned
            // nothing -- the concept the verdict rests on is documented nowhere it may
            // read. The expected set is already in hand here and costs one clause.
            const declaredProjection = (destination.fieldNames ?? []).join(',') || 'none declared';
            itemFailures.push(
              `${destination.viewId} has unexpected visible fields:${unexpectedFields.join(',')}`
                + ` -- this list renders an exact projection of its declared fields (${declaredProjection});`
                + ' drop the extra columns, or add the field to the View with `forge extend` when the'
                + ' product needs it',
            );
          }
        }
        if (expectations.geographicMapViewIds.includes(destination.viewId)) {
          await waitForReadyMapProvider(surface);
          const providerFailure = await surface.evaluate((element, viewId) => {
            const provider = element.matches('[data-map-provider]')
              ? element
              : element.querySelector('[data-map-provider]');
            if (!provider) return `${viewId}:missing-real-map-provider`;
            const providerName = provider.getAttribute('data-map-provider') || 'unknown';
            const isOpenStreetMap = providerName === 'openstreetmap'
              && provider.getAttribute('data-map-basemap') === 'openstreetmap';
            if (providerName !== 'google-maps' && !isOpenStreetMap) return `${viewId}:unsupported-map-provider:${providerName}`;
            const status = provider.getAttribute('data-map-status') || 'missing-status';
            if (status !== 'ready') return `${viewId}:${status}`;
            if (provider.getAttribute('data-map-provider') === 'google-maps' && !provider.querySelector('.gm-style')) {
              return `${viewId}:ready-without-rendered-basemap`;
            }
            if (isOpenStreetMap && !provider.querySelector('[data-map-tile="openstreetmap"]')) {
              return `${viewId}:ready-without-rendered-basemap`;
            }
            return null;
          }, destination.viewId);
          if (providerFailure) mapFailures.push(providerFailure);
        }
      }
      routeStateFailures.push(...itemFailures);
      if (itemFailures.length === 0) {
        verifiedNavigationViewIds.push(destination.viewId);
        verifiedRoutePathsByView[destination.viewId] = endPath;
      }
      // The missing identity above is the useful finding. Nothing below can inspect an
      // absent surface, and trying used to replace that one fact with a collector
      // exception (`destinationActions.targets is not iterable`).
      if (!surfaceVisible) continue;
      const destinationActions = await visibleBusinessActionTargets(
        surface,
        destination.viewId,
        endPath,
      );
      businessActionTargets.push(...destinationActions.targets);
      Object.assign(businessActionSources, destinationActions.sources);
      // Cheap, and it reads what the reader reads: the text of the cells, tiles and
      // definition values the business surface renders, nothing from the chrome.
      const renderedSamples = await surface.locator(
        'td, [data-field-value], [data-metric-value], dd',
      ).evaluateAll(elements => elements.slice(0, 400).map(element => ({
        text: (element.textContent || '').trim(),
      })));
      const nonValue = renderedNonValueFailure({ viewId: destination.viewId, samples: renderedSamples });
      if (nonValue) routeStateFailures.push(nonValue);
      routeStateFailures.push(...await inspectStatusToneCollisions(surface, destination.viewId));
      const pinnedCreate = pinnedCreateFormFailure({
        viewId: destination.viewId,
        hasRecordTable: await surface.locator('table tbody tr, [data-record-id]').count() > 0,
        createFormVisibleOnLoad: await surface
          .locator('[data-view="EntityForm"][data-mode="create"]:visible').count() > 0,
        entryControls: await surface.locator(
          '[data-business-action="create"], [data-business-capability]',
        ).count(),
      });
      if (pinnedCreate) routeStateFailures.push(pinnedCreate);
      routeStateFailures.push(...await inspectResultSelectors(page, destination.viewId));
      routeStateFailures.push(...await inspectSearchBindings(page));
      routeStateFailures.push(...contractVocabularyFailures({
        viewId: destination.viewId,
        ...await readContractVocabulary(surface),
        labels: expectations.columnVocabulary?.labels ?? {},
        relations: expectations.columnVocabulary?.relations ?? [],
      }));
      routeStateFailures.push(...await inspectTemporalControls(page, destination.viewId));
      routeStateFailures.push(...await inspectRecordInteractions(
        page,
        surface,
        destination.viewId,
        destination.requiresRecordInteraction,
      ));
      routeStateFailures.push(...await inspectMetricDrilldowns(page, surface, destination.viewId, destination.strictDomain));
      const transitionAudit = await inspectStateTransitionControls(page, surface, destination.viewId, expectations);
      routeStateFailures.push(...transitionAudit.failures);
      verifiedBusinessActionLabels.push(...transitionAudit.verifiedBusinessActionLabels);
      verifiedBusinessActionTargets.push(...transitionAudit.verifiedBusinessActionTargets);
      // Last, and inside the destination block: it is the only step here that opens
      // something, so everything that reads the settled page has already read it.
      const unclaimedAudit = await inspectUnclaimedFormCommands(page, surface, destination.viewId, {
        claimed: claimedMutationCapabilities(expectations.mutationViews, destination.viewId),
        unreportedAncestor: UNREPORTED_COMMAND_ANCESTOR_SELECTOR,
      });
      verifiedBusinessActionLabels.push(...unclaimedAudit.verifiedBusinessActionLabels);
      verifiedBusinessActionTargets.push(...unclaimedAudit.verifiedBusinessActionTargets);
      primaryTaskFlows.push(...unclaimedAudit.primaryTaskFlows);
    } catch (error) {
      if (passEndingError(error)) throw error;
      routeStateFailures.push(
        `${destination.viewId} could not be audited: ${auditErrorSummary(error)}`,
      );
      // Whatever navigation was in flight when it threw is drained here, so the next
      // view does not race it and turn one view's timeout into a dead pass.
      await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => {});
    }
  }
  // After the loop, because it is the only question here that is about the product rather
  // than about a page.
  routeStateFailures.push(...houseStyleDisagreements(observedHouseStyles));
  routeStateFailures.push(...densityShortfalls(observedDensities, viewportName));
  routeStateFailures.push(...primaryViewFillShortfall({
    viewId: expectations?.primaryViewId ?? null,
    fillTarget: expectations?.fillTarget ?? null,
    fill: drawnView?.fill ?? null,
    viewportName,
    emptyState: drawnView?.emptyState ?? false,
  }));
  return {
    routeStateFailures,
    mapFailures,
    verifiedNavigationViewIds,
    verifiedRoutePathsByView,
    businessActionTargets: [...new Set(businessActionTargets)],
    businessActionSources,
    verifiedBusinessActionLabels,
    verifiedBusinessActionTargets,
    primaryTaskFlows,
    ...(skippedViewsByBudget.length > 0 ? { skippedViewsByBudget } : {}),
  };
}

// Same reasoning as `SCREENSHOT_TIMEOUT_MS` above: `page.setDefaultTimeout` sizes every
// unadorned action at `plan.actionTimeoutMs ?? 5_000`, sized for a typical row. A list in
// the hundreds -- a company's monthly expense ledger, an inventory line log -- costs this
// function two full-DOM measurement passes (`renderedHouseStyle`, `renderedDensity`, both
// tree-walking every node) immediately before it runs, on a page that may still be a cold
// Vite transform away from its first paint. A click that is genuinely never going to land
// reports in five seconds either way; one still catching up from a heavy list should not
// be filed as `record-interaction` noise instead.
const RECORD_INTERACTION_CLICK_TIMEOUT_MS = 15_000;

async function inspectRecordInteractions(page, surface, viewId, required = false) {
  if (await surface.count() === 0 || !await surface.isVisible()) return [];
  const inventory = await surface.evaluate((element, recordDetailLinkSelector) => {
    const visible = item => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const contractViewType = (element.getAttribute('data-domain-signature') ?? '').split('||')[1] ?? '';
    const semanticView = [...element.querySelectorAll('[data-view]')]
      .find(candidate => candidate.getAttribute('data-view') === contractViewType);
    const recordScope = semanticView ?? element;
    const nonInteractiveRecordIds = [];
    const allCandidates = [...recordScope.querySelectorAll('[data-record-id]')]
      .filter(visible)
      .flatMap((record, index) => {
        const recordId = record.getAttribute('data-record-id') || `index-${index}`;
        const recordIsSafeTarget = record.matches(`${recordDetailLinkSelector}, [data-action="select"], [data-action="select-entry"], [data-record-detail-target]`)
          || (record.matches('[role="button"], [tabindex]') && !record.matches('[data-action], [data-business-action], [data-business-action-label]'));
        const target = recordIsSafeTarget
          ? record
          : record.querySelector(`[data-action="select"], [data-action="select-entry"], [data-record-detail-target], ${recordDetailLinkSelector}, [data-business-capability="detail"]`);
        const delegatedClick = typeof record.onclick === 'function';
        if ((!target && !delegatedClick) || (target && !visible(target))) {
          nonInteractiveRecordIds.push(recordId);
          return [];
        }
        const control = target ?? record;
        const marker = `record-${index}`;
        control.setAttribute('data-manus-qa-record-interaction', marker);
        return [{ marker, recordId }];
      });
    const interactiveRecordIds = new Set(allCandidates.map(candidate => candidate.recordId));
    const missingRecordIds = [...new Set(nonInteractiveRecordIds)]
      .filter(recordId => !interactiveRecordIds.has(recordId));
    return { candidates: allCandidates.slice(0, 3), missingRecordIds };
  }, RECORD_DETAIL_LINK_SELECTOR);
  const failures = required
    ? inventory.missingRecordIds.map(recordId => `${viewId}:record:${recordId}:not interactive`)
    : [];
  for (const candidate of inventory.candidates) {
    const control = page.locator(`[data-manus-qa-record-interaction="${candidate.marker}"]`).first();
    if (await control.count() === 0 || !await control.isVisible()) continue;
    const before = await page.evaluate(() => {
      const visible = element => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
          && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
      };
      const searches = [...document.querySelectorAll('input[type="search"], [role="searchbox"], input[placeholder*="搜索"], input[aria-label*="搜索"]')]
        .filter(visible)
        .map((element, index) => ({
          key: element.getAttribute('name')
            || element.getAttribute('aria-label')
            || element.getAttribute('placeholder')
            || `index:${index}`,
          value: element.value,
        }));
      const forms = [...document.querySelectorAll('form, [role="dialog"], [data-record-detail], [data-view="EntityForm"]')]
        .filter(visible)
        .map(element => `${element.tagName}:${element.getAttribute('data-record-detail') || ''}:${element.getAttribute('data-mode') || ''}`);
      const formValues = [...document.querySelectorAll('form input, form select, form textarea')]
        .filter(visible)
        .map(element => `${element.getAttribute('name') || element.getAttribute('aria-label') || element.tagName}:${element.value}`);
      return { url: window.location.href, searches, forms, formValues };
    });
    await control.click({ timeout: RECORD_INTERACTION_CLICK_TIMEOUT_MS });
    await page.waitForTimeout(100);
    const after = await page.evaluate(recordId => {
      const visible = element => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
          && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
      };
      const searches = [...document.querySelectorAll('input[type="search"], [role="searchbox"], input[placeholder*="搜索"], input[aria-label*="搜索"]')]
        .filter(visible)
        .map((element, index) => ({
          key: element.getAttribute('name')
            || element.getAttribute('aria-label')
            || element.getAttribute('placeholder')
            || `index:${index}`,
          value: element.value,
        }));
      const forms = [...document.querySelectorAll('form, [role="dialog"], [data-record-detail], [data-view="EntityForm"]')]
        .filter(visible)
        .map(element => `${element.tagName}:${element.getAttribute('data-record-detail') || ''}:${element.getAttribute('data-mode') || ''}`);
      const selectedDetail = [...document.querySelectorAll('[data-selected-record-id], [data-record-detail]')]
        .some(element => visible(element)
          && (element.getAttribute('data-selected-record-id') === recordId
            || element.getAttribute('data-record-detail') === recordId));
      const formValues = [...document.querySelectorAll('form input, form select, form textarea')]
        .filter(visible)
        .map(element => `${element.getAttribute('name') || element.getAttribute('aria-label') || element.tagName}:${element.value}`);
      return { url: window.location.href, searches, forms, formValues, selectedDetail };
    }, candidate.recordId);
    if (rewroteSearch(before, after)) {
      failures.push(
        `record-interaction:${viewId}:${candidate.recordId}:rewrote-search -- clicking the record changed a search input's value on the same page; a record activation opens or navigates to the record, it does not filter the list to itself`,
      );
    }
    const openedSurface = after.forms.some(item => !before.forms.includes(item));
    const changedForm = JSON.stringify(after.formValues) !== JSON.stringify(before.formValues);
    if (after.url === before.url && !openedSurface && !changedForm && !after.selectedDetail) {
      failures.push(`record-interaction:${viewId}:${candidate.recordId}:missing-detail-outcome`);
    }
    if (openedSurface) {
      const recordOverlayCollision = overlayCollisionFailure({
        viewId,
        context: 'record-interaction',
        overlays: await visibleOverlaySurfaces(page),
      });
      if (recordOverlayCollision) failures.push(recordOverlayCollision);
    }
    await page.keyboard.press('Escape').catch(() => {});
    if (openedSurface) {
      const formToggle = surface.locator('[data-business-capability="create"]').first();
      if (await formToggle.count() > 0 && await formToggle.isVisible()) {
        const toggleLabel = (await formToggle.textContent())?.trim() ?? '';
        if (/(?:关闭|收起|取消|close|hide|dismiss)/iu.test(toggleLabel)) {
          await formToggle.click();
          await page.waitForTimeout(50);
        }
      }
    }
  }
  return failures;
}

async function inspectMetricDrilldowns(page, surface, viewId, strictDomain) {
  if (!strictDomain || await surface.count() === 0 || !await surface.isVisible()) return [];
  const metrics = await surface.evaluate(element => {
    const visible = item => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    return [...element.querySelectorAll('[data-metric-id]:not([data-metric-mode="static"])')].filter(visible).map((metric, index) => {
      const control = metric.matches('button, a[href], [role="button"]')
        ? metric
        : metric.querySelector('button, a[href], [role="button"]');
      const marker = `metric-${index}`;
      control?.setAttribute('data-manus-qa-metric', marker);
      return { id: metric.getAttribute('data-metric-id') || `index-${index}`, marker, clickable: Boolean(control && visible(control)) };
    }).slice(0, 6);
  });
  const failures = [];
  for (const metric of metrics) {
    if (!metric.clickable) {
      failures.push(`metric-drilldown:${viewId}:${metric.id}:missing-control`);
      continue;
    }
    const control = page.locator(`[data-manus-qa-metric="${metric.marker}"]`).first();
    const before = await page.evaluate(() => ({
      url: window.location.href,
      records: [...document.querySelectorAll('[data-record-id]')].map(item => item.getAttribute('data-record-id')).filter(Boolean),
      surfaces: [...document.querySelectorAll('[role="dialog"], [data-record-detail], [data-metric-drilldown], [data-result-region]')]
        .filter(item => {
          const style = window.getComputedStyle(item);
          const rect = item.getBoundingClientRect();
          return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        }).map(item => item.getAttribute('data-metric-drilldown') || item.getAttribute('data-record-detail') || item.textContent?.trim().slice(0, 120)),
    }));
    await control.click();
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => ({
      url: window.location.href,
      records: [...document.querySelectorAll('[data-record-id]')].map(item => item.getAttribute('data-record-id')).filter(Boolean),
      surfaces: [...document.querySelectorAll('[role="dialog"], [data-record-detail], [data-metric-drilldown], [data-result-region]')]
        .filter(item => {
          const style = window.getComputedStyle(item);
          const rect = item.getBoundingClientRect();
          return !item.hidden && style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        }).map(item => item.getAttribute('data-metric-drilldown') || item.getAttribute('data-record-detail') || item.textContent?.trim().slice(0, 120)),
    }));
    if (after.url === before.url
      && JSON.stringify(after.records) === JSON.stringify(before.records)
      && !after.surfaces.some(item => !before.surfaces.includes(item))) {
      failures.push(`metric-drilldown:${viewId}:${metric.id}:missing-detail-outcome`);
    }
    await page.keyboard.press('Escape').catch(() => {});
  }
  return failures;
}

// Failures *and* receipts. The click below is a real press of a real control that the
// visible audit has already collected under the same key, so a transition this pass
// exercised has to be able to clear the diff -- otherwise every product whose stepper
// sits outside a `[data-record-id]` blocks on a control the pass itself just drove.
// Nothing is recorded unless the click happened and the state moved.
// The stepper on a detail surface, driven the way a reader drives it: press the enabled
// pill, then wait for `[data-lifecycle-status="current"]` to land on the state that pill
// named. The reading is the stepper's own marker rather than a field cell, because the
// stepper is the thing that moved and a detail surface may not render the state column at
// all.
//
// A refused pill (`disabled`, the role may not take that edge) is deliberately not
// pressed and deliberately not a finding: the visible audit skips `:disabled` too, so it
// is not in the diff this receipt has to clear.
async function exerciseDetailTransition({
  page, surface, viewId, expected, expectations, detailControls, targetTo = '', usedRecordIds = new Set(),
}) {
  const targetSelector = targetTo
    ? `[data-record-detail] [data-transition-to="${CSS_ESCAPE(targetTo)}"]:not(:disabled)`
    : ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR;
  const findControlAcrossRecords = async () => {
    let selectedId = await surface.locator('[data-record-detail]').first()
      .getAttribute('data-record-detail').catch(() => null);
    let candidate = surface.locator(targetSelector).first();
    if (!usedRecordIds.has(selectedId) && await candidate.count() > 0 && await candidate.isVisible()) {
      return candidate;
    }
    // Detail opens on one record, which may already be terminal. Walk the product's own
    // picker before claiming the whole View has no actionable transition.
    const entries = surface.locator('[data-record-id][data-record-detail-target]');
    for (let index = 0; index < await entries.count(); index += 1) {
      const entry = entries.nth(index);
      const id = await entry.getAttribute('data-record-id');
      if (usedRecordIds.has(id)) continue;
      await entry.click().catch(() => {});
      if (id) {
        await surface.locator(`[data-record-detail="${CSS_ESCAPE(id)}"]`)
          .waitFor({ state: 'visible', timeout: 1_000 }).catch(() => {});
      }
      candidate = surface.locator(targetSelector).first();
      if (await candidate.count() > 0 && await candidate.isVisible()) return candidate;
    }
    return candidate;
  };
  let control = targetTo ? surface.locator(targetSelector).first() : detailControls.first();
  const initiallySelectedId = await surface.locator('[data-record-detail]').first()
    .getAttribute('data-record-detail').catch(() => null);
  if (usedRecordIds.has(initiallySelectedId)) control = surface.locator('__no_reused_record__');
  if (await control.count() === 0 || !await control.isVisible()) control = await findControlAcrossRecords();
  if (await control.count() === 0 || !await control.isVisible()) {
    return [[`state-transition:${viewId}:missing-control`], null];
  }
  const recordId = await surface.locator('[data-record-detail]').first()
    .getAttribute('data-record-detail').catch(() => null) ?? 'selected-record';
  const currentState = async () => await surface
    .locator('[data-record-detail] [data-lifecycle-status="current"]').first()
    .getAttribute('data-lifecycle-state').catch(() => null);
  const beforeState = await currentState();
  const exercised = await control.evaluate(element => ({
    businessLabel: element.getAttribute('data-business-action-label'),
    text: element.textContent,
    capability: element.getAttribute('data-business-capability')
      || element.getAttribute('data-business-action')
      || '',
    to: element.getAttribute('data-transition-to') ?? '',
  }));
  await control.click();
  let afterState = beforeState;
  for (let attempt = 0; attempt < 50 && afterState === beforeState; attempt += 1) {
    await page.waitForTimeout(100);
    afterState = await currentState();
  }
  // The receipt is the moved state, not the click. A pill that repaints without the
  // record changing is the defect this check exists for, and it keeps its old name.
  if (!afterState || afterState === beforeState) {
    return [[`state-transition:${viewId}:${recordId}:did-not-change`], null];
  }
  if (expectations.persistentProvider) {
    const persistedUrl = new URL(`/${encodeURIComponent(viewId)}`, page.url()).href;
    await page.goto(persistedUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
    const persisted = await page
      .locator(`[data-view-id="${viewId}"] [data-record-detail] [data-lifecycle-status="current"]`)
      .first().getAttribute('data-lifecycle-state').catch(() => null);
    // Only a reading that contradicts the move is a failure. A detail surface reopens on
    // whichever record it selects by default, which after a reload need not be the one
    // just moved, and `null` there says the page did not answer -- not that it reverted.
    if (persisted === beforeState) {
      return [[`state-transition:${viewId}:${recordId}:not-persisted`], null];
    }
  }
  const labels = businessActionControlLabels(exercised);
  return [[], {
    labels,
    targets: businessActionTargetsFromControl({ ...exercised, viewId }),
    recordId,
  }];
}

function stateTransitionResult(failures, receipts = null) {
  return {
    failures,
    verifiedBusinessActionLabels: receipts?.labels ?? [],
    verifiedBusinessActionTargets: receipts?.targets ?? [],
  };
}

async function inspectStateTransitionControls(page, surface, viewId, expectations) {
  const expected = expectations.stateTransitionViews?.find(item => item.viewId === viewId);
  if (!expected || await surface.count() === 0 || !await surface.isVisible()) {
    return stateTransitionResult([]);
  }
  const records = surface.locator('[data-record-id]');
  // `locator(selector).locator(':not(:disabled)')` searches *descendants* of every
  // matched button. A lifecycle pill whose label is a text node has no matching
  // descendant, so the visible audit sees the button and this exercise sees zero — one
  // control becomes both `missing-control` and an unverified business target. Filter the
  // button itself in CSS instead.
  const detailControls = surface.locator(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR);
  const surfaceKind = stateTransitionSurfaceKind({
    // `detailControls` is intentionally the enabled subset. Counting every pill here
    // classified a read-only stepper as actionable, then `exerciseDetailTransition`
    // quite correctly found no enabled control and reported `missing-control`. Disabled
    // pills explain this role's boundary; they are excluded from visible action targets
    // and have no receipt to collect.
    detailControls: await detailControls.count(),
    detailStepperStates: await surface.locator('[data-record-detail] [data-lifecycle-state]').count(),
    recordCount: await records.count(),
  });
  if (surfaceKind === 'none') return stateTransitionResult([]);
  if (surfaceKind === 'detail') {
    // One state may offer several legitimate outgoing edges (确认预约 and 取消预约 in
    // the same pending booking). A receipt for the first does not prove the second. Use
    // a different visible record for each target so every control is actually clicked
    // without trying two mutually exclusive transitions on one record.
    const targets = await detailControls.evaluateAll(elements => [...new Map(elements.map(element => [
      element.getAttribute('data-transition-to') ?? '',
      element.getAttribute('data-transition-to') ?? '',
    ])).values()].filter(Boolean));
    const failures = [];
    const labels = [];
    const verifiedTargets = [];
    const usedRecordIds = new Set();
    for (const targetTo of targets.length > 0 ? targets : ['']) {
      const [targetFailures, receipt] = await exerciseDetailTransition({
        page, surface, viewId, expected, expectations, detailControls, targetTo, usedRecordIds,
      });
      failures.push(...targetFailures);
      if (receipt) {
        labels.push(...receipt.labels);
        verifiedTargets.push(...receipt.targets);
        usedRecordIds.add(receipt.recordId);
      }
    }
    return stateTransitionResult(failures, { labels, targets: verifiedTargets });
  }
  const stateSelector = stateValueSelector(expected.stateField);
  const readState = async scope => {
    const state = scope.locator(stateSelector).first();
    if (await state.count() > 0) {
      const observed = await state.evaluate(element => {
        const tag = element.tagName.toLowerCase();
        const isControl = tag === 'select' || tag === 'input' || tag === 'textarea';
        return {
          isControl,
          controlValue: isControl ? String(element.value ?? '') : '',
          text: element.textContent ?? '',
          fieldValueAttr: element.getAttribute('data-field-value'),
        };
      }).catch(() => null);
      const value = stateValueFromMarkers(observed, expected.stateField);
      // Falling through rather than returning null: a matched element that says nothing
      // is not evidence the column above it says nothing either. The old order returned
      // here and the board fallback below was unreachable whenever any marker matched.
      if (value !== null) return value;
    }
    // `data-column-id` is the business-component board's attribute; `data-kanban-column`
    // is the generated template's (`kanban-board.tsx`), and a column id on either is the
    // state its cards are in. Only the first was read, so the one surface that draws its
    // state as a *place* rather than as text had no reading at all.
    return await scope.evaluate(element => element.closest('[data-column-id]')?.getAttribute('data-column-id')
      ?? element.closest('[data-kanban-column]')?.getAttribute('data-kanban-column')
      ?? null).catch(() => null);
  };
  let record = null;
  let recordId = 'unknown-record';
  let beforeState = null;
  let transition = null;
  let directControl = null;
  let stateSelect = null;
  // Why the search failed, not just that it did. This loop skips a card for two
  // unrelated reasons -- its state could not be read, or its state is one no declared
  // transition starts from -- and both used to leave through the same
  // `missing-control`. A recorded run spent 57 minutes on that message with the control
  // already on screen: the kanban cards carried no `data-field-value`, no
  // `data-state-field` and no `data-column-id`, so `readState` returned null for every
  // one of them, nothing matched a transition with a concrete `from`, and the run was
  // told a control was missing. It ended by adding a second control -- a raw state
  // <select> beside the 确认出餐 button that already performed the transition -- which
  // passed because the select is also one of the markers this reads. A misleading
  // diagnostic bought a permanent duplicate in the product.
  let readableState = false;
  let transitionableRecord = false;
  for (let index = 0; index < await records.count(); index += 1) {
    const candidate = records.nth(index);
    const candidateState = await readState(candidate);
    if (candidateState !== null && String(candidateState).trim() !== '') readableState = true;
    const candidateTransition = expected.transitions.find(item => !item?.from || item.from === '*' || item.from === candidateState);
    if (!candidateTransition) continue;
    transitionableRecord = true;
    const candidateDirectControl = candidate.locator(`[data-transition-to="${candidateTransition.to ?? ''}"], [data-action="transition"], [data-business-action="transition"]`).first();
    const candidateStateSelect = candidate.locator(`select[data-state-field="${expected.stateField}"]`).first();
    if (await candidateDirectControl.count() === 0 && await candidateStateSelect.count() === 0) continue;
    record = candidate;
    recordId = await candidate.getAttribute('data-record-id') ?? recordId;
    beforeState = candidateState;
    transition = candidateTransition;
    directControl = candidateDirectControl;
    stateSelect = candidateStateSelect;
    break;
  }
  if (!record || !transition) {
    // Ordered by what the reader can act on. A record that matched a transition and has
    // no control is the original finding and keeps its name; the other two are about the
    // markers and the data, and each names the thing to add.
    if (transitionableRecord) return stateTransitionResult([`state-transition:${viewId}:missing-control`]);
    if (!readableState) return stateTransitionResult([`state-transition:${viewId}:state-value-unreadable:${expected.stateField}`]);
    return stateTransitionResult([`state-transition:${viewId}:no-record-in-a-declared-from-state:${expected.stateField}`]);
  }
  // Read before the click, off whichever of the two controls is about to be pressed.
  // A select-plus-submit pair is one command to the reader and the submit carries its
  // label, so that is the identity recorded -- the same key the visible audit built.
  let recordReceipts = null;
  const receiptFrom = async locator => {
    const exercised = await locator.evaluate(element => ({
      businessLabel: element.getAttribute('data-business-action-label'),
      text: element.textContent,
      capability: element.getAttribute('data-business-capability')
        || element.getAttribute('data-business-action')
        || '',
    })).catch(() => null);
    if (!exercised) return null;
    const labels = businessActionControlLabels(exercised);
    return labels.length > 0
      ? { labels, targets: businessActionTargetsFromControl({ ...exercised, viewId }) }
      : null;
  };
  if (await directControl.count() > 0 && await directControl.isVisible()) {
    recordReceipts = await receiptFrom(directControl);
    await directControl.click();
  } else if (await stateSelect.count() > 0 && await stateSelect.isVisible()) {
    await stateSelect.selectOption(String(transition?.to ?? ''));
    const submit = record.locator('button[type="submit"], [data-action="transition"], [data-business-action="transition"]').first();
    if (await submit.count() === 0 || !await submit.isVisible()) return stateTransitionResult([`state-transition:${viewId}:missing-submit-control`]);
    recordReceipts = await receiptFrom(submit);
    await submit.click();
  } else {
    return stateTransitionResult([`state-transition:${viewId}:missing-control`]);
  }
  let afterState = beforeState;
  const currentRecord = surface.locator(`[data-record-id="${String(recordId).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"]`).first();
  for (let attempt = 0; attempt < 50 && afterState === beforeState; attempt += 1) {
    await page.waitForTimeout(100);
    afterState = await readState(currentRecord);
  }
  if ((!afterState || afterState === beforeState) && !expectations.persistentProvider) {
    return stateTransitionResult([`state-transition:${viewId}:${recordId}:did-not-change`]);
  }
  if (afterState && afterState !== beforeState && !expectations.persistentProvider) {
    return stateTransitionResult([], recordReceipts);
  }
  const persistedViewUrl = new URL(`/${encodeURIComponent(viewId)}`, page.url()).href;
  await page.goto(persistedViewUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
  const persistedRecord = page.locator(`[data-view-id="${viewId}"] [data-record-id="${recordId}"]`).first();
  const persistedState = await readState(persistedRecord);
  if (!afterState || afterState === beforeState) {
    return persistedState && persistedState !== beforeState
      ? stateTransitionResult([], recordReceipts)
      : stateTransitionResult([`state-transition:${viewId}:${recordId}:did-not-change`]);
  }
  return persistedState === afterState
    ? stateTransitionResult([], recordReceipts)
    : stateTransitionResult([`state-transition:${viewId}:${recordId}:not-persisted`]);
}

// The commands nobody else was ever going to press.
//
// `inspectContractMutationSurfaces` walks `mutationViews`, which is the contract's model of
// a page: one View, one entity, that entity's declared actions. Every other audit here is
// narrower still. So a create or update control on a View outside that model is named by
// the report -- `visibleBusinessActionTargets` sees it plainly -- and pressed by nothing,
// and `<view>:<capability>:<label> is unverified` comes back every round with nothing to
// repair, because the product is correct. See `claimedMutationCapabilities` for the shape
// that produced it.
//
// It only ever adds receipts. It pushes no failure of its own -- `unverifiedBusinessActionTargets`
// already names the exact control and words it better -- which is what makes it safe to
// run against every product in the corpus: the worst case is the blocker that was already
// there.
async function inspectUnclaimedFormCommands(page, surface, viewId, options) {
  const verifiedBusinessActionLabels = [];
  const verifiedBusinessActionTargets = [];
  const primaryTaskFlows = [];
  const receipts = { verifiedBusinessActionLabels, verifiedBusinessActionTargets, primaryTaskFlows };
  if (await surface.count() === 0 || !await surface.isVisible()) return receipts;
  const controls = surface.locator('button, a[href], [role="button"]');
  // One read for the whole surface, so the decisions below are made against the DOM as it
  // stood before anything was pressed. `options` is passed through verbatim: the same two
  // fields the report uses, so this cannot drift from it the way the update probe did.
  const candidates = await controls.evaluateAll((elements, options) => elements.flatMap((element, index) => {
    const capability = (element.getAttribute('data-business-capability')
      || element.getAttribute('data-business-action')
      || '').trim();
    const wanted =
      // Only the two that open a form. A delete or a transition presses through to the
      // server, and each already has an audit that presses it properly.
      (capability === 'create' || capability === 'update')
      // Never a capability another audit already promised to press: a receipt from here
      // would paper over that audit failing to reach it.
      && !options.claimed.includes(capability)
      // Never a control that could write. `record-form-dialog` marks its own submit
      // `data-business-action={mode}`, so an *open* create form offers a control matching
      // every line above that posts to the server the moment it is pressed.
      && element.getAttribute('type') !== 'submit'
      && !element.closest('form, [data-view="EntityForm"]')
      // Never a control the report would not name in the first place -- there is nothing
      // to clear, and pressing a row's own affordance is the update probe's old bug.
      && !element.closest(options.unreportedAncestor)
      && !element.matches(':disabled')
      && element.getAttribute('aria-disabled') !== 'true';
    return wanted ? [{
      index,
      capability,
      businessLabel: element.getAttribute('data-business-action-label'),
      text: element.textContent,
      accessibleLabel: element.getAttribute('aria-label'),
    }] : [];
  }), { claimed: options.claimed, unreportedAncestor: options.unreportedAncestor });
  const pressed = new Set();
  for (const candidate of candidates) {
    const labels = businessActionControlLabels(candidate);
    const targets = businessActionTargetsFromControl({ ...candidate, viewId });
    // A control the report cannot name is a control this cannot clear.
    if (!labels[0] || pressed.has(targets[0])) continue;
    pressed.add(targets[0]);
    const before = page.url();
    const control = controls.nth(candidate.index);
    // The index came from a read taken before anything was pressed, and every pass
    // through this loop can move the DOM under it. Confirm the control at that index is
    // still the one this receipt would be about, so a shifted list cannot have the probe
    // press one command and clear the name of another.
    const stillThere = await control.evaluate((element, expected) => element.getAttribute('data-business-action-label') === expected.businessLabel
      && (element.textContent ?? '') === expected.text
      && element.getAttribute('aria-label') === expected.accessibleLabel, candidate).catch(() => false);
    if (!stillThere || !await control.isVisible().catch(() => false)) continue;
    const clicked = await control.click({ timeout: 2_000 }).then(() => true).catch(() => false);
    const form = page.locator('[data-view="EntityForm"]:visible').first();
    await form.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
    // Only a press that landed can clear anything. A click that timed out and a form left
    // standing by something earlier would otherwise read identically here.
    const opened = clicked && await form.count() > 0 && await form.isVisible().catch(() => false);
    if (opened) {
      verifiedBusinessActionLabels.push(...labels);
      verifiedBusinessActionTargets.push(...targets);
      primaryTaskFlows.push(mutationResultFlowEvidence({
        viewId,
        mode: `${candidate.capability}-form`,
        label: labels[0],
        target: targets[0],
      }));
    }
    // Put the page back for whatever runs next, whichever way it moved: a dialog closes on
    // Escape, and a command that routed to a form page has to be navigated back.
    await page.keyboard.press('Escape').catch(() => {});
    if (page.url() !== before) {
      await page.goto(before, { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    await page.waitForLoadState('domcontentloaded', { timeout: 2_000 }).catch(() => {});
  }
  return receipts;
}

// domainProcedureCalls is the recorder collectViewport fills from the response
// stream; creationProjectionCause below reads the slice of it around the submit.
async function inspectContractMutationSurfaces(page, targetUrl, expectations, domainProcedureCalls, deadline = null) {
  const failures = [];
  const verifiedBusinessActionLabels = [];
  const verifiedBusinessActionTargets = [];
  const primaryTaskFlows = [];
  const skippedViewsByBudget = [];
  // entity -> the record this pass created for it, shared across every View in the loop.
  // Keyed by entity rather than by View because the View that creates a record and the
  // View that offers to delete it are routinely different pages of the same product.
  const createdRecordsByEntity = new Map();
  for (const expected of expectations.mutationViews) {
    // This is the loop the motivating failure actually happened in: "a measured run's
    // fifteenth `verify` was killed at the four-minute shell limit three sentinel
    // creates in" (`stages.mjs`, on the database-restore this collector's caller runs
    // after it returns). Checked at the top of each iteration, not inside one -- a
    // create/update this loop has already started gets to finish and either persist
    // cleanly or fail cleanly; what stops is starting another one once the deadline
    // that was meant to return control before an external kill has passed. The
    // navigation loop (`inspectContractNavigation`) carries the identical gate for a
    // different reason: it only reads, so it cannot leave corrupt persisted state, but
    // measured directly it was the larger share of a 59-View run's total time --
    // bounding only this loop left the run just as unbounded overall.
    if (auditBudgetExhausted(deadline)) {
      skippedViewsByBudget.push(expected.viewId);
      continue;
    }
    // Same reason as the navigation loop above: one view's timeout is one view's
    // finding, not the end of the pass.
    const failuresBefore = failures.length;
    let viewLoc = '';
    try {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
      const mutationRole = expected.createRoles?.[0] ?? expected.updateRoles?.[0];
      if (mutationRole) {
        const activeRole = await page.locator('[data-active-role]').first().getAttribute('data-active-role');
        if (activeRole !== mutationRole) {
          if (await activateRole(page, mutationRole)) {
            await page.waitForFunction(role => document.querySelector('[data-active-role]')?.getAttribute('data-active-role') === role, mutationRole, { timeout: 3_000 });
            await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
          }
        }
      }
      const globalCreateEntry = expected.create && expected.createEntryLabel
        ? await firstVisibleLocator(page, mutationGlobalCreateEntrySelector(expected.createEntryLabel))
        : null;
      const globalCreateEntryVisible = Boolean(
        globalCreateEntry
        && await globalCreateEntry.count() > 0
        && await globalCreateEntry.isVisible(),
      );
      let globalCreateFlow = null;
      if (shouldExerciseGlobalCreateEntry({ create: expected.create, visible: globalCreateEntryVisible })) {
        const exercisedControl = await globalCreateEntry.evaluate(element => ({
          businessLabel: element.getAttribute('data-business-action-label'),
          text: element.textContent,
          capability: element.getAttribute('data-business-capability') || element.getAttribute('data-business-action') || '',
        }));
        const exercisedLabels = businessActionControlLabels(exercisedControl);
        const exercisedTargets = businessActionTargetsFromControl(exercisedControl);
        verifiedBusinessActionLabels.push(...exercisedLabels);
        verifiedBusinessActionTargets.push(...exercisedTargets);
        await globalCreateEntry.click();
        await page.waitForTimeout(50);
        globalCreateFlow = mutationEntryFlowEvidence({
          viewId: expected.viewId,
          label: exercisedLabels[0],
          target: exercisedTargets[0],
          selector: mutationGlobalCreateEntrySelector(expected.createEntryLabel),
          routePath: new URL(targetUrl).pathname,
        });
      } else {
        const mutationViewUrl = new URL(
          expected.routePath ?? `/${encodeURIComponent(expected.viewId)}`, targetUrl).href;
        await page.goto(mutationViewUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
      }
      const surface = page.locator(`[data-view-id="${expected.viewId}"]`).first();
      viewLoc = await surfaceSourceLoc(surface);
      if (await surface.count() === 0 || !await surface.isVisible()) {
        failures.push(`${expected.viewId}:missing mutation surface`);
        continue;
      }
      // A form addresses a field without always giving it a control. A relation bound to
      // the acting record is written by the server and rendered as the person's own name;
      // a relation with nothing to point at renders a note saying so. Neither carries
      // `data-qa-field` -- deliberately, because `fillForm` must not try to type into
      // them -- and counting only controls reported both as `missing create fields`,
      // against a form that is showing the field and is submittable as it stands.
      // `data-generated-field` is the third member of the family the comment above names: the
      // server stamps the value on insert (an `autonumber`, a `record_created` workflow
      // writing `slug` from `$record.id`), so the form prints the label and says so instead
      // of offering a box whose contents are discarded. Addressed, not collected.
      const fieldKeys = async form => [...new Set(await form.locator('[data-qa-field], [data-relation-bound], [data-relation-unavailable], [data-generated-field], input[name]:not([type="hidden"]), select[name], textarea[name]').evaluateAll(elements => elements.map(element => element.getAttribute('data-qa-field') || element.getAttribute('data-relation-bound') || element.getAttribute('data-relation-unavailable') || element.getAttribute('data-generated-field') || element.getAttribute('name')).filter(Boolean)))];
      const hasUsableForm = async form => {
        if (await form.count() === 0) return false;
        const editable = form.locator('input:not([type="hidden"]), select, textarea').first();
        const submit = form.locator('button[type="submit"], input[type="submit"]').first();
        return await editable.count() > 0
          && await editable.isVisible()
          && await submit.count() > 0
          && await submit.isVisible();
      };
      const mutationForm = mode => page.locator(
        `[data-view="EntityForm"][data-mode="${mode}"]:visible`,
      ).first();
      if (expected.create) {
        const form = mutationForm('create');
        const hasVisibleForm = await hasUsableForm(form);
        if (globalCreateFlow && hasVisibleForm) primaryTaskFlows.push(globalCreateFlow);
        let createEntryMissing = false;
        let localCreateEntryControl = null;
        if (!hasVisibleForm) {
          let createButton = await firstVisibleLocator(page, mutationCreateEntrySelector(expected.viewId));
          if (
            (await createButton.count() === 0 || !await createButton.isVisible())
            && expected.createEntryLabel
          ) {
            createButton = firstVisibleLocator(
              page,
              mutationGlobalCreateEntrySelector(expected.createEntryLabel),
            );
          }
          if (await createButton.count() === 0 || !await createButton.isVisible()) {
            createButton = surface.getByRole('button', { name: /(?:create|add|submit|new|新增|新建|创建)/iu }).first();
          }
          if (await createButton.count() === 0 || !await createButton.isVisible()) {
            failures.push(`${expected.viewId}:missing create entry`);
            createEntryMissing = true;
          } else {
            localCreateEntryControl = await createButton.evaluate(element => ({
              businessLabel: element.getAttribute('data-business-action-label'),
              text: element.textContent,
              capability: element.getAttribute('data-business-capability') || element.getAttribute('data-business-action') || '',
            }));
            await createButton.click();
          }
        }
        if (!createEntryMissing && !await hasUsableForm(form)) failures.push(`${expected.viewId}:missing create form`);
        else if (!createEntryMissing) {
          // Where it opened, not just that it opened. Read once, here, because this is
          // the only moment the form is on screen with the list still behind it.
          const inlineCreate = inlineCreateFormFailure({
            viewId: expected.viewId,
            hasRecordTable: await surface.locator('table tbody tr, [data-record-id]').count() > 0,
            formInOverlay: await form.evaluate(
              (element, selector) => Boolean(element.closest(selector)),
              OVERLAY_ANCESTOR,
            ).catch(() => true),
          });
          if (inlineCreate) failures.push(inlineCreate);
          const createOverlayCollision = overlayCollisionFailure({
            viewId: expected.viewId,
            context: 'create',
            overlays: await visibleOverlaySurfaces(page),
          });
          if (createOverlayCollision) failures.push(createOverlayCollision);
          const actual = await fieldKeys(form);
          // `createFields`, not `fields`: see `createFormOmittedFields`. Falls back for an
          // expectations file written before the two were told apart.
          const expectedCreateFields = expected.createFields ?? expected.fields;
          const missing = expectedCreateFields.filter(field => !actual.includes(field));
          const unexpected = unexpectedFormFields(expectedCreateFields, actual);
          // Both, not the first of the two.
          //
          // They come off one read of one form and were reported `else if`, so a form
          // that was missing a declared field *and* rendering two undeclared ones cost
          // two rounds to hear about, at ~70s and a rewrite each. Measured on a
          // restaurant front-end: `missing create entry` at minute 61, `unexpected
          // create fields:store,mealPeriod` at 62, the submit probe not until 65 --
          // eighteen minutes on one control, one fact per round.
          if (missing.length > 0) failures.push(`${expected.viewId}:missing create fields:${missing.join(',')}`);
          if (unexpected.length > 0) failures.push(`${expected.viewId}:unexpected create fields:${unexpected.join(',')}`);
          // The probe needs a form it can fill, which is what `missing` decides. An
          // undeclared extra field does not stop a submit, and holding the probe back
          // over one buys another round to be told what this round could have said.
          if (missing.length === 0 && expected.verifyPersistence) {
            if (localCreateEntryControl) {
              const entryLabels = businessActionControlLabels(localCreateEntryControl);
              const entryTargets = businessActionTargetsFromControl({
                ...localCreateEntryControl,
                viewId: expected.viewId,
              });
              verifiedBusinessActionLabels.push(...entryLabels);
              verifiedBusinessActionTargets.push(...entryTargets);
              if (entryLabels[0]) {
                primaryTaskFlows.push(mutationResultFlowEvidence({
                  viewId: expected.viewId,
                  mode: 'create-form',
                  label: entryLabels[0],
                  target: entryTargets[0],
                }));
              }
            }
            const definitions = new Map((expected.fieldDefinitions ?? []).map(field => [field.name, field]));
            const sentinel = boundedMutationSentinel(
              `QA-${expected.entity}-${Date.now()}`,
              definitions.get(expected.primaryField),
            );
            const recordIdsBeforeCreate = await surface.locator('[data-record-id]').evaluateAll(elements =>
              elements.map(element => element.getAttribute('data-record-id')).filter(Boolean));
            // A control the pass never filled, not silently dropped. `continue` on an
            // absent one leaves a `required` input empty, the browser then refuses the
            // submit, and the finding that comes out of it names the submit handler.
            const unfilledFields = [];
            for (const fieldName of expectedCreateFields) {
              const control = form.locator(`[data-qa-field="${fieldName}"], [name="${fieldName}"]`).first();
              // Asked once, this races the form's own mount: `networkidle` returns when
              // the queries settle, and this template renders the fields on the render
              // after that. Measured on the same page, the whole field set appears
              // ~230ms after the first domain response.
              await control.waitFor({ state: 'visible', timeout: 1_000 }).catch(() => {});
              if (await control.count() === 0 || !await control.isVisible()) {
                unfilledFields.push(fieldName);
                continue;
              }
              const tagName = await control.evaluate(element => element.tagName.toLowerCase());
              const role = await control.getAttribute('role') ?? '';
              const inputType = await control.getAttribute('type') ?? '';
              const controlMode = mutationControlMode({ tagName, role, inputType });
              if (controlMode === 'native-select') {
                const option = await control.locator('option').evaluateAll(options => options.map(item => item.value).find(Boolean) ?? '');
                if (option) await control.selectOption(option);
              } else if (controlMode === 'combobox') {
                await control.click();
                const option = page.locator('[role="option"]:visible').first();
                if (comboboxSelectionMode(await option.count()) === 'select-first') {
                  await page.keyboard.press('ArrowDown');
                  await page.keyboard.press('Enter');
                } else {
                  await page.keyboard.press('Escape');
                }
              } else if (controlMode === 'check') {
                const customChoice = form.locator(
                  choiceControlSelector({ fieldName, inputType }),
                ).first();
                if (await customChoice.count() > 0 && await customChoice.isVisible()) {
                  await customChoice.click();
                } else {
                  await control.check();
                }
              } else if (controlMode === 'attach') {
                await control.setInputFiles(mutationFileAttachment());
              } else {
                const field = definitions.get(fieldName);
                const value = mutationFieldValue({
                  fieldName,
                  primaryField: expected.primaryField,
                  fieldType: field?.type ?? '',
                  inputType,
                  sentinel,
                });
                // Bounded against this field's own maxLength, not the primary field's:
                // a per-field value is longer than the sentinel it is built from, and a
                // value the input silently truncates is a create that fails validation
                // for a reason nothing reports.
                await control.fill(boundedMutationSentinel(value, field));
              }
            }
            // Read here, while the form still holds what the loop typed: after the click
            // a refused submit looks exactly like an accepted one that reset its fields.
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
            const submitControl = form.locator('button[type="submit"], input[type="submit"]').first();
            const exercisedControl = await submitControl.evaluate(element => ({
              businessLabel: element.getAttribute('data-business-action-label'),
              text: element.textContent,
              capability: element.getAttribute('data-business-capability') || element.getAttribute('data-business-action') || '',
            }));
            const exercisedLabels = businessActionControlLabels(exercisedControl);
            const callsBeforeSubmit = domainProcedureCalls.length;
            // Clicked, not focused-and-Entered.
            //
            // `focus()` performs no actionability check and no scroll: at 390px a dialog's
            // submit sits below the fold of its own scroll container, and a keypress at a
            // control the pass never confirmed was reachable produces
            // `create-result-not-visible -- no create request reached /api/trpc` with no
            // hint that the button was the problem. `click()` scrolls, waits for stable
            // and enabled, retries through an overlay, and when it does fail it says which
            // element intercepted the pointer. A measured run met the fixed-timeout version
            // on mobile three rounds running and answered it the only way that reliably
            // passed: deleting the dialog and pinning the create form open above the table
            // on six pages. The pass was the thing choosing that layout.
            await performAndWaitForDomainResponse(
              page,
              procedure => /(?:^|\.)create\b/u.test(procedure),
              async () => {
                await submitControl.click({ timeout: 4_000 }).catch(async () => {
                  await submitControl.focus();
                  await page.keyboard.press('Enter');
                });
              },
            );
            // The mutation, then the render. A fixed 500ms was both too long for a local
            // create and too short for one behind an animation.
            await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
            await dismissOpenDialog(page);
            const submissionAccepted = await page.locator('[data-business-terminal="submission-received"]:visible').count() > 0;
            const created = page.getByText(sentinel, { exact: false });
            const recordIdsAfterCreate = await surface.locator('[data-record-id]').evaluateAll(elements =>
              elements.map(element => element.getAttribute('data-record-id')).filter(Boolean));
            const createdRecordId = recordIdsAfterCreate.find(recordId => !recordIdsBeforeCreate.includes(recordId));
            const createdRecord = createdRecordId
              ? surface.locator(`[data-record-id="${createdRecordId}"]`).first()
              : null;
            const visibleBeforeReload = await locatorHasVisibleMatch(created)
              || Boolean(createdRecord && await createdRecord.count() > 0 && await createdRecord.isVisible());
            // Everything between the submit and the reload; a response that lands late
            // still counts, and the reload's own queries do not.
            const submitCalls = domainProcedureCalls.slice(callsBeforeSubmit);
            const persistedViewUrl = new URL(`/${encodeURIComponent(expected.viewId)}`, targetUrl).href;
            await page.goto(persistedViewUrl, { waitUntil: 'domcontentloaded' });
            await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
            let visibleAfterReload = false;
            let leftMutationRoute = false;
            for (const projectionViewId of expected.projectionViewIds ?? [expected.viewId]) {
              const projectionTarget = page.locator(`[data-view-target="${projectionViewId}"]`).first();
              if (await projectionTarget.count() > 0 && await projectionTarget.isVisible()) {
                await projectionTarget.click();
              }
              let projection = page.locator(`[data-view-id="${projectionViewId}"]`).first();
              await projection.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
              // A projection that lives on its own route rather than inside this page.
              //
              // This loop only ever looked *within* the page the create happened on, which
              // is right for a list with a create dialog -- that list is its own projection
              // -- and wrong for a standalone submission form, whose records are read on a
              // different page entirely. Without this the record persists, the reload finds
              // nothing, and the pass reports `create-result-not-visible` against a create
              // that worked. Only for a View other than the one just submitted, and only
              // when it is not already on screen, so the common path costs no navigation.
              if (projectionViewId !== expected.viewId && !await projection.isVisible().catch(() => false)) {
                const projectionUrl = new URL(`/${encodeURIComponent(projectionViewId)}`, targetUrl).href;
                await page.goto(projectionUrl, { waitUntil: 'domcontentloaded' });
                await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
                leftMutationRoute = true;
                projection = page.locator(`[data-view-id="${projectionViewId}"]`).first();
                await projection.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
              }
              const persisted = projection.getByText(sentinel, { exact: false });
              const persistedRecord = createdRecordId
                ? projection.locator(`[data-record-id="${createdRecordId}"]`).first()
                : null;
              const projectionDeadline = Date.now() + 2_000;
              while (!visibleAfterReload && Date.now() < projectionDeadline) {
                visibleAfterReload = await locatorHasVisibleMatch(persisted)
                  || Boolean(
                    persistedRecord
                    && await persistedRecord.count() > 0
                    && await persistedRecord.isVisible(),
                  );
                if (!visibleAfterReload) await page.waitForTimeout(50);
              }
              if (visibleAfterReload) break;
            }
            // Back where the create happened. `surface` below is bound to this View, and
            // the update branch runs against it on a View that declares both.
            if (leftMutationRoute) {
              await page.goto(persistedViewUrl, { waitUntil: 'domcontentloaded' });
              await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
            }
            const projectionFailure = privateCreationProjectionFailure({
              roleCanRead: expected.createReadableRoles?.includes(mutationRole) === true,
              submissionAccepted,
              visibleBeforeReload,
              visibleAfterReload,
            });
            if (projectionFailure) {
              const cause = projectionFailure.startsWith('create')
                ? ` -- ${refusedSubmitCause({ invalidControls, unfilledFields, calls: submitCalls })
                  ?? creationProjectionCause(submitCalls)}`
                : '';
              failures.push(`${expected.viewId}:${projectionFailure}${cause}`);
            } else {
              verifiedBusinessActionLabels.push(...exercisedLabels);
              const exercisedTargets = businessActionTargetsFromControl({
                ...exercisedControl,
                viewId: expected.viewId,
              });
              verifiedBusinessActionTargets.push(...exercisedTargets);
              if (exercisedLabels[0]) {
                primaryTaskFlows.push(mutationResultFlowEvidence({
                  viewId: expected.viewId,
                  mode: 'create-persisted',
                  label: exercisedLabels[0],
                  target: exercisedTargets[0],
                  recordId: createdRecordId,
                }));
              }
              // Remembered, not deleted here.
              //
              // The delete probe runs after this whole loop, against the View that
              // actually declares `delete` -- which is usually not this one. run7's
              // `task-detail` declares `update` + `delete` and no `create`, so a delete
              // exercised inside the create branch could only ever produce a receipt keyed
              // to the create View, leaving `task-detail:delete:删除` exactly as unverified
              // as it was. Deleting here would also starve every later View in this loop of
              // the record it was about to read.
              const createdRecords = createdRecordsByEntity.get(expected.entity) ?? [];
              createdRecordsByEntity.set(expected.entity, [...createdRecords, {
                recordId: createdRecordId,
                sentinel,
                createdInViewId: expected.viewId,
                role: mutationRole ?? null,
              }]);
            }
          } else if (localCreateEntryControl) {
            const exercisedLabels = businessActionControlLabels(localCreateEntryControl);
            const exercisedTargets = businessActionTargetsFromControl({
              ...localCreateEntryControl,
              viewId: expected.viewId,
            });
            verifiedBusinessActionLabels.push(...exercisedLabels);
            verifiedBusinessActionTargets.push(...exercisedTargets);
            if (exercisedLabels[0]) {
              primaryTaskFlows.push(mutationResultFlowEvidence({
                viewId: expected.viewId,
                mode: 'create-form',
                label: exercisedLabels[0],
                target: exercisedTargets[0],
              }));
            }
          }
        }
      }
      if (expected.update && updateRoleCoversMutation({ updateRoles: expected.updateRoles, mutationRole })) {
        // Not `.first()`: DOM order picks whichever edit control the layout happens to
        // draw first, and on a Calendar that is the pencil inside the day cell -- a
        // control inside `[data-record-id]`, which is precisely what the report refuses
        // to name. Ask each entry the report's own question and prefer one it would name,
        // so a receipt from this probe can actually clear the target the report holds the
        // product to. See `preferredEntryIndex`.
        const updateEntries = surface.locator(UPDATE_ENTRY_SELECTOR);
        const updateEntry = updateEntries.nth(preferredEntryIndex(
          await updateEntries.evaluateAll((elements, unreportedAncestor) => elements.map(element => ({
            reportable: !element.closest(unreportedAncestor),
            label: (element.getAttribute('data-business-action-label')
              || element.getAttribute('aria-label')
              || element.textContent
              || '').trim(),
          })), UNREPORTED_COMMAND_ANCESTOR_SELECTOR).catch(() => []),
        ));
        if (await updateEntry.count() === 0 || !await updateEntry.isVisible()) {
          const emptyState = surface.locator('[data-empty-state="true"]').first();
          const hasVisibleEmptyState = await emptyState.count() > 0 && await emptyState.isVisible();
          if (updateEntryRequired({ allowEmptyUpdate: expected.allowEmptyUpdate, hasVisibleEmptyState })) {
            failures.push(`${expected.viewId}:missing update entry`);
          }
        } else {
          // The entry may be the control or the wrapper around it. Resolve it once and
          // use the result for both the click and the identity -- `updateEntryControl`
          // carries why.
          const updateControl = await updateEntryControl(updateEntry);
          const exercisedControl = await updateControl.evaluate(element => ({
            businessLabel: element.getAttribute('data-business-action-label'),
            text: element.textContent,
            // The floor under the two above. An icon-only pencil has neither, so the
            // identity read came back empty and the pass recorded nothing either way --
            // no receipt and no finding, on a control it had just pressed.
            accessibleLabel: element.getAttribute('aria-label'),
            capability: element.getAttribute('data-business-capability')
              || element.getAttribute('data-business-action')
              || element.closest('[data-business-action]')?.getAttribute('data-business-action')
              || '',
          }));
          const exercisedLabels = businessActionControlLabels(exercisedControl);
          const updateEntryTag = await updateControl.evaluate(element => element.tagName.toLowerCase());
          if (updateEntryTag === 'select') {
            const optionValue = await updateControl.locator('option:not([value=""])').first().getAttribute('value');
            if (optionValue) await updateControl.selectOption(optionValue);
          } else {
            await updateControl.click();
          }
          const form = mutationForm('update');
          await form.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
          if (!await hasUsableForm(form)) failures.push(`${expected.viewId}:missing update form`);
          else {
            // Where it opened, not just that it opened -- the same read the create branch
            // makes, at the same moment and for the same reason: this is the only point at
            // which the form is on screen with the list still behind it.
            const inlineUpdate = inlineUpdateFormFailure({
              viewId: expected.viewId,
              hasRecordTable: await surface.locator('table tbody tr, [data-record-id]').count() > 0,
              formInOverlay: await form.evaluate(
                (element, selector) => Boolean(element.closest(selector)),
                OVERLAY_ANCESTOR,
              ).catch(() => true),
            });
            if (inlineUpdate) failures.push(inlineUpdate);
            const updateOverlayCollision = overlayCollisionFailure({
              viewId: expected.viewId,
              context: 'update',
              overlays: await visibleOverlaySurfaces(page),
            });
            if (updateOverlayCollision) failures.push(updateOverlayCollision);
            const actual = await fieldKeys(form);
            const missing = expected.fields.filter(field => !actual.includes(field));
            const unexpected = unexpectedFormFields(expected.fields, actual);
            // Both, for the same reason as the create form above.
            if (missing.length > 0) failures.push(`${expected.viewId}:missing update fields:${missing.join(',')}`);
            if (unexpected.length > 0) failures.push(`${expected.viewId}:unexpected update fields:${unexpected.join(',')}`);
            if (missing.length === 0 && unexpected.length === 0) {
              verifiedBusinessActionLabels.push(...exercisedLabels);
              const exercisedTargets = businessActionTargetsFromControl({
                ...exercisedControl,
                viewId: expected.viewId,
              });
              verifiedBusinessActionTargets.push(...exercisedTargets);
              if (exercisedLabels[0]) {
                primaryTaskFlows.push(mutationResultFlowEvidence({
                  viewId: expected.viewId,
                  mode: 'update-form',
                  label: exercisedLabels[0],
                  target: exercisedTargets[0],
                }));
              }
            }
          }
        }
      }
    } catch (error) {
      if (passEndingError(error)) throw error;
      failures.push(`${expected.viewId}:could not be audited: ${auditErrorSummary(error)}`);
      // Whatever navigation was in flight when it threw is drained here, so the next
      // view does not race it and turn one view's timeout into a dead pass.
      await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => {});
    } finally {
      // In `finally` because the body leaves through half a dozen `continue`s, and a
      // finding that skipped the decoration is the one a reader has to go hunting for.
      for (let index = failuresBefore; viewLoc && index < failures.length; index += 1) {
        if (!String(failures[index]).includes(' @ ')) failures[index] = `${failures[index]} @ ${viewLoc}`;
      }
    }
  }
  // Deferred, so that it runs against the View that declares the verb and after every
  // View that needed the record has read it.
  const availableDeleteRecords = new Map(
    [...createdRecordsByEntity].map(([entity, records]) => [entity, Array.isArray(records) ? [...records] : [records]]),
  );
  for (const plan of deferredDeleteTargets({
    mutationViews: expectations.mutationViews,
    createdRecordsByEntity,
  })) {
    const records = availableDeleteRecords.get(plan.entity) ?? [];
    const deleteRoles = expectations.mutationViews
      .find(view => view.viewId === plan.viewId)?.deleteRoles ?? [];
    // Prefer the creator when that role may also delete (owner-scoped policies need
    // exactly that), but an administrator deleting a record created by an operator is a
    // normal authorised flow. Safety comes from `records`: every candidate was created
    // by this audit round. It does not come from requiring the creator to press delete.
    const record = records.find(candidate => deleteRoles.includes(candidate.role)) ?? records[0];
    if (!record) continue;
    const deleteRole = deleteRoles.includes(record.role) ? record.role : deleteRoles[0];
    if (!deleteRole) continue;
    if (auditBudgetExhausted(deadline)) {
      skippedViewsByBudget.push(plan.viewId);
      continue;
    }
    const failuresBefore = failures.length;
    let viewLoc = '';
    try {
      const deleteViewUrl = new URL(`/${encodeURIComponent(plan.viewId)}`, targetUrl).href;
      await page.goto(deleteViewUrl, { waitUntil: 'domcontentloaded' });
      const activeRole = await page.locator('[data-active-role]').first().getAttribute('data-active-role');
      if (activeRole !== deleteRole && await activateRole(page, deleteRole)) {
        await page.waitForFunction(role => document.querySelector('[data-active-role]')?.getAttribute('data-active-role') === role, deleteRole, { timeout: 3_000 }).catch(() => {});
      }
      await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
      const surface = page.locator(`[data-view-id="${plan.viewId}"]`).first();
      viewLoc = await surfaceSourceLoc(surface);
      // Not a failure. This View's delete target is already in the visible set; if the
      // View will not render at all under the deleting role, that is the existing
      // navigation checks' finding, not a second one invented here.
      if (await surface.count() === 0 || !await surface.isVisible()) continue;
      const deleteFailure = await exerciseRecordDelete({
        page,
        surface,
        viewId: plan.viewId,
        recordId: record.recordId,
        sentinel: record.sentinel,
        viewUrl: deleteViewUrl,
        domainProcedureCalls,
        verifiedBusinessActionLabels,
        verifiedBusinessActionTargets,
        primaryTaskFlows,
      });
      // An undrawable declaration is not allowed to consume the entity's one safe record:
      // continue to the next candidate View. Once a real control was pressed, success or
      // failure is authoritative and no later View may delete the same record again.
      if (deleteFailure === DELETE_CONTROL_UNAVAILABLE) continue;
      availableDeleteRecords.set(plan.entity, records.filter(candidate => candidate !== record));
      if (deleteFailure) failures.push(`${plan.viewId}:${deleteFailure}`);
    } catch (error) {
      if (passEndingError(error)) throw error;
      failures.push(`${plan.viewId}:could not be audited: ${auditErrorSummary(error)}`);
      await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => {});
    } finally {
      for (let index = failuresBefore; viewLoc && index < failures.length; index += 1) {
        if (!String(failures[index]).includes(' @ ')) failures[index] = `${failures[index]} @ ${viewLoc}`;
      }
    }
  }
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  return {
    failures,
    primaryTaskFlows,
    verifiedBusinessActionLabels: [...new Set(verifiedBusinessActionLabels)],
    verifiedBusinessActionTargets: [...new Set(verifiedBusinessActionTargets)],
    ...(skippedViewsByBudget.length > 0 ? { skippedViewsByBudget } : {}),
  };
}

// Where a record's own delete control lives, in the three shapes the templates ship, each
// pinned to one record id.
//
// `entity-list-view` puts the button inside the row, which carries `data-record-id`.
// `entity-detail-view` puts it in the detail panel, whose `data-record-detail` holds the
// id of the record currently selected -- so matching on the value is what makes "the
// panel is showing our record" a precondition rather than an assumption. `record-agenda`
// wraps a row's actions in its own `data-record-action-for` container, which is the same
// pinning written on one element instead of on an ancestor -- so both spellings are here.
// No selector can match a row this pass did not create.
export function recordDeleteControlSelectors(recordId) {
  const id = CSS_ESCAPE(recordId);
  return [
    `[data-record-id="${id}"] [data-business-action="delete"]`,
    `[data-record-id="${id}"] button[data-business-action="delete"]`,
    `[data-record-detail="${id}"] [data-business-action="delete"]`,
    `[data-record-action-for="${id}"][data-business-action="delete"]`,
    `[data-record-action-for="${id}"] [data-business-action="delete"]`,
  ];
}

// Internal outcome: absence of a control is different from a control whose mutation
// failed. The former lets the deferred audit try the next View over the same safe record;
// the latter is an app defect and stops that entity's destructive probes.
export const DELETE_CONTROL_UNAVAILABLE = 'delete-control-unavailable';

// Attribute-selector quoting for an id that came from the server. Ids here are cuid/uuid
// shaped, but a `"` in one would end the selector and silently rescope the query to
// something this probe must never touch.
function CSS_ESCAPE(value) {
  return String(value ?? '').replace(/["\\]/gu, match => `\\${match}`);
}

// Presses one record's delete, answers its `window.confirm`, and returns a failure string
// or null. Pushes a receipt only on null.
//
// Playwright auto-dismisses native dialogs when nothing is listening, so a
// confirm-guarded delete never executed and never would have: the handler below is
// registered for exactly this click and removed straight after, so no other probe in the
// pass inherits an auto-accepting page.
async function exerciseRecordDelete({
  page,
  surface,
  viewId,
  recordId,
  sentinel,
  viewUrl,
  domainProcedureCalls,
  verifiedBusinessActionLabels,
  verifiedBusinessActionTargets,
  primaryTaskFlows,
}) {
  let control = null;
  for (const selector of recordDeleteControlSelectors(recordId)) {
    const candidate = page.locator(selector).first();
    if (await candidate.count() > 0 && await candidate.isVisible()) {
      control = candidate;
      break;
    }
  }
  // A detail surface draws the delete only for the record it has selected, and the create
  // above left whatever selection the page opened with. One click on our own row, then
  // ask again -- still scoped to our id, so a failure to select ends the probe.
  if (!control) {
    const entry = page.locator(`[data-record-id="${CSS_ESCAPE(recordId)}"]`).first();
    if (await entry.count() > 0 && await entry.isVisible()) {
      await entry.click().catch(() => {});
      await page.waitForFunction(
        ({ id }) => document.querySelector(`[data-record-detail="${CSS.escape(id)}"]`) !== null,
        { id: String(recordId) },
        { timeout: 2_000 },
      ).catch(() => {});
      for (const selector of recordDeleteControlSelectors(recordId)) {
        const candidate = page.locator(selector).first();
        if (await candidate.count() > 0 && await candidate.isVisible()) {
          control = candidate;
          break;
        }
      }
    }
  }
  // Not a failure. The View declaring `delete` and granting it to this role is what put a
  // delete target in the visible set; if no control scoped to our own record is on screen,
  // the honest outcome is the unverified target the pass already reports, not a receipt
  // and not a second finding invented here.
  if (!control) return DELETE_CONTROL_UNAVAILABLE;

  const exercisedControl = await control.evaluate(element => ({
    businessLabel: element.getAttribute('data-business-action-label'),
    text: element.textContent,
    capability: element.getAttribute('data-business-capability')
      || element.getAttribute('data-business-action')
      || element.closest('[data-business-action]')?.getAttribute('data-business-action')
      || '',
  }));
  const exercisedLabels = businessActionControlLabels(exercisedControl);
  const exercisedTargets = businessActionTargetsFromControl({ ...exercisedControl, viewId });

  const acceptConfirm = dialog => { dialog.accept().catch(() => {}); };
  page.on('dialog', acceptConfirm);
  const callsBeforeDelete = domainProcedureCalls.length;
  let removalResponse = null;
  try {
    removalResponse = await performAndWaitForDomainResponse(
      page,
      procedure => /(?:^|\.)(?:remove|delete|destroy)\b/u.test(procedure),
      () => control.click({ timeout: 4_000 }),
    );
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  } catch (error) {
    if (passEndingError(error)) throw error;
    return `delete-not-sent -- the delete control could not be activated: ${auditErrorSummary(error)}`;
  } finally {
    page.off('dialog', acceptConfirm);
  }
  await dismissOpenDialog(page);

  const deleteCalls = domainProcedureCalls.slice(callsBeforeDelete);
  // The viewport recorder and the waiter see the same response event. Preserve the
  // waiter's direct receipt as a fallback so listener scheduling cannot turn a response
  // we just awaited into an empty diagnostic slice.
  if (removalResponse) {
    for (const procedure of domainProceduresFromUrl(removalResponse.url())) {
      if (!/(?:^|\.)(?:remove|delete|destroy)\b/u.test(procedure)) continue;
      const call = { procedure, status: removalResponse.status() };
      if (!deleteCalls.some(candidate => candidate.procedure === call.procedure
        && candidate.status === call.status)) deleteCalls.push(call);
    }
  }
  const removeAccepted = deleteCalls.some(call =>
    /(?:^|\.)(?:remove|delete|destroy)\b/u.test(call?.procedure ?? '') && Number(call?.status) < 400);
  const stillVisible = async scope => {
    const row = scope.locator(`[data-record-id="${CSS_ESCAPE(recordId)}"]`).first();
    if (await row.count() > 0 && await row.isVisible()) return true;
    // The sentinel is scoped to the View surface on purpose: a toast confirming the
    // delete repeats the record's own name, and reading it at body level would report a
    // successful delete as a record that never went away.
    return locatorHasVisibleMatch(scope.getByText(sentinel, { exact: false }));
  };
  // React Query invalidation starts from the mutation's onSuccess callback. The HTTP
  // response can therefore arrive a frame before the refetched list commits; observe
  // the result after that bounded UI settlement rather than sampling the stale frame.
  const projectionDeadline = Date.now() + 2_000;
  while (await stillVisible(surface) && Date.now() < projectionDeadline) {
    await page.waitForTimeout(50);
  }
  const visibleAfterDelete = await stillVisible(surface);

  await page.goto(viewUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
  const reloaded = page.locator(`[data-view-id="${viewId}"]`).first();
  await reloaded.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
  const visibleAfterReload = await reloaded.count() > 0 && await stillVisible(reloaded);

  const refusedByRule = deleteRefusedByRule(deleteCalls);
  const failure = deletionProjectionFailure({
    removeAccepted, refusedByRule, visibleAfterDelete, visibleAfterReload,
  });
  if (failure === 'delete-refused-but-row-removed') {
    return `${failure} -- ${deleteRefusedRowRemovedCause(deleteCalls)}`;
  }
  if (failure) return `${failure} -- ${deletionProjectionCause(deleteCalls)}`;

  verifiedBusinessActionLabels.push(...exercisedLabels);
  verifiedBusinessActionTargets.push(...exercisedTargets);
  if (exercisedLabels[0]) {
    primaryTaskFlows.push(mutationResultFlowEvidence({
      viewId,
      mode: 'delete-persisted',
      label: exercisedLabels[0],
      target: exercisedTargets[0],
      recordId,
    }));
  }
  return null;
}

async function inspectMapInteraction(page, surface, viewId) {
  const failures = [];
  const provider = surface.locator('[data-map-provider]').first();
  if (await provider.count() === 0) return [`${viewId}:missing-real-map-provider`];
  const providerName = await provider.getAttribute('data-map-provider');
  const isOpenStreetMap = providerName === 'openstreetmap'
    && await provider.getAttribute('data-map-basemap') === 'openstreetmap';
  if (providerName !== 'google-maps' && !isOpenStreetMap) return [`${viewId}:unsupported-map-provider:${providerName || 'unknown'}`];
  if (await provider.getAttribute('data-map-status') !== 'ready') return [`${viewId}:map-provider-not-ready`];
  const pointCount = Number(await provider.getAttribute('data-map-point-count'));
  if (!Number.isFinite(pointCount) || pointCount < 1) return [`${viewId}:missing-authorized-map-points`];
  const markerLabel = await provider.getAttribute('data-map-first-marker-label');
  const beforeSelection = Number(await provider.getAttribute('data-map-selection-revision')) || 0;
  const marker = markerLabel ? provider.getByTitle(markerLabel, { exact: true }).first() : null;
  if (isOpenStreetMap) {
    if (await provider.locator('[data-map-tile="openstreetmap"]').count() === 0) {
      return [`${viewId}:ready-without-rendered-basemap`];
    }
  } else {
    if (await provider.locator('.gm-style').count() === 0) return [`${viewId}:ready-without-rendered-basemap`];
    const providerAttested = await provider.evaluate(element => {
      const MapConstructor = window.google?.maps?.Map;
      const instance = element.__manusGoogleMapInstance;
      return typeof MapConstructor === 'function' && instance instanceof MapConstructor;
    });
    if (!providerAttested) return [`${viewId}:provider-instance-not-attested`];
  }
  if (!marker || await marker.count() === 0) failures.push(`${viewId}:marker-not-reachable`);
  else {
    const waitForSelection = timeout => page.waitForFunction(({ expectedViewId, selection }) => {
      const escapedViewId = CSS.escape(expectedViewId);
      const root = document.querySelector(`[data-view-id="${escapedViewId}"]`)
        ?? document.querySelector(`[data-contract-view="${escapedViewId}"]`);
      const map = root?.querySelector('[data-map-provider]');
      return Number(map?.getAttribute('data-map-selection-revision')) > selection
        || Boolean(root?.querySelector('[data-map-selection]'));
    }, { expectedViewId: viewId, selection: beforeSelection }, { timeout });
    try {
      await marker.click({ force: true });
      await waitForSelection(1_500);
    } catch {
      try {
        await marker.focus();
        await marker.press('Enter');
        await waitForSelection(3_000);
      } catch {
        failures.push(`${viewId}:marker-selection-not-observed`);
      }
    }
  }
  const beforePan = Number(await provider.getAttribute('data-map-pan-revision')) || 0;
  const beforeZoom = Number(await provider.getAttribute('data-map-zoom-revision')) || 0;
  await provider.scrollIntoViewIfNeeded();
  await provider.hover();
  const box = await provider.boundingBox();
  if (!box) return [`${viewId}:map-provider-not-interactable`];
  const dragStart = { x: box.x + Math.min(48, box.width / 4), y: box.y + Math.min(48, box.height / 4) };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + 48, dragStart.y + 32, { steps: 4 });
  await page.mouse.up();
  const panControl = provider.locator([
    'button[aria-label*="pan map right" i]',
    'button[aria-label*="向右平移"]',
  ].join(', ')).first();
  const panAfterDrag = Number(await provider.getAttribute('data-map-pan-revision')) || 0;
  if (panAfterDrag <= beforePan && await panControl.count() > 0 && await panControl.isVisible()) {
    await panControl.click();
  }
  const zoomControl = provider.locator([
    'button[aria-label*="放大"]',
    'button[aria-label*="zoom in" i]',
    'button[title*="放大"]',
    'button[title*="zoom in" i]',
  ].join(', ')).first();
  if (await zoomControl.count() > 0 && await zoomControl.isVisible()) {
    await zoomControl.click();
  } else {
    await provider.hover();
    await page.mouse.wheel(0, -480);
  }
  try {
    await page.waitForFunction(({ expectedViewId, pan, zoom }) => {
      const escapedViewId = CSS.escape(expectedViewId);
      const root = document.querySelector(`[data-view-id="${escapedViewId}"]`)
        ?? document.querySelector(`[data-contract-view="${escapedViewId}"]`);
      const map = root?.querySelector('[data-map-provider]');
      return Number(map?.getAttribute('data-map-pan-revision')) > pan
        && Number(map?.getAttribute('data-map-zoom-revision')) > zoom;
    }, { expectedViewId: viewId, pan: beforePan, zoom: beforeZoom }, { timeout: 3_000 });
  } catch {
    failures.push(`${viewId}:pan-or-zoom-not-observed`);
  }

  return failures;
}

async function visibleContractSurface(page, viewId, attributes = ['data-view-id', 'data-contract-view']) {
  for (const attribute of attributes) {
    const candidates = page.locator(`[${attribute}="${viewId}"]`);
    const count = await candidates.count();
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (await candidate.isVisible()) return candidate;
    }
  }
  return page.locator('[data-browser-qa-missing-surface]').first();
}

async function inspectContractMaps(page, targetUrl, expectations) {
  const failures = [];
  for (const viewId of expectations.geographicMapViewIds) {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    const destination = expectations.navigation.find(item => item.viewId === viewId);
    const parentViewId = expectations.geographicMapParentViewIds?.[viewId];
    const authorizationDestination = destination
      ?? expectations.navigation.find(item => item.viewId === parentViewId);
    if (!destination && parentViewId) {
      await page.goto(new URL(`/${parentViewId}`, targetUrl).href, { waitUntil: 'domcontentloaded' });
    }
    // Same persona rule as the navigation pass: a map is something a reader looks at.
    const mapAuditRoles = authorizationDestination?.auditRoles ?? authorizationDestination?.roles ?? [];
    if (mapAuditRoles.length > 0) {
      const activeRole = await page.locator('[data-active-role]').first().getAttribute('data-active-role').catch(() => null);
      if (!activeRole || !mapAuditRoles.includes(activeRole)) {
        if (await activateRole(page, mapAuditRoles[0])) {
          await waitForRoleProjection(page, mapAuditRoles[0]);
        }
      }
    }
    let surface = await visibleContractSurface(page, viewId, ['data-view-id']);
    if (await surface.count() === 0 || !await surface.isVisible()) {
      let target = page.locator(`[data-view-target="${viewId}"]`).first();
      if (await target.count() === 0 || !await target.isVisible()) {
        await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
          satisfied: async () => await target.count() > 0 && await target.isVisible(),
        });
        await target.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
      }
      if (await target.count() === 0 || !await target.isVisible()) {
        target = page.locator(`[data-result-selector-option="${viewId}"]`).first();
      }
      if (await target.count() > 0 && await target.isVisible()) {
        await target.click();
        await page.locator(`[data-view-id="${viewId}"]`).first()
          .waitFor({ state: 'visible', timeout: 3_000 })
          .catch(() => {});
        surface = await visibleContractSurface(page, viewId, ['data-view-id']);
      }
    }
    if (await surface.count() === 0 || !await surface.isVisible()) {
      surface = await visibleContractSurface(page, viewId, ['data-contract-view']);
    }
    if (await surface.count() === 0 || !await surface.isVisible()) {
      failures.push(`${viewId}:unreachable-geographic-map-view`);
      continue;
    }
    await waitForReadyMapProvider(surface);
    failures.push(...await inspectMapInteraction(page, surface, viewId));
  }
  return failures;
}

async function waitForReadyMapProvider(surface) {
  const provider = surface.locator('[data-map-provider]').first();
  const advertisesPendingProvider = await surface
    .locator('[role="status"], [aria-busy="true"], [data-map-status="loading"]')
    .count() > 0;
  if (await provider.count() === 0 && !advertisesPendingProvider) return;
  await surface.locator('[data-map-provider][data-map-status="ready"]').first()
    .waitFor({ state: 'visible', timeout: MAP_PROVIDER_READY_TIMEOUT_MS })
    .catch(() => {});
}

export function resolveBrowserQaPersonaRole(plan, expectations) {
  if ((expectations.roles ?? []).length === 0) return null;
  return plan.testPersonaRole ?? expectations.defaultRole ?? expectations.roles[0];
}

export function isTransientRoleProjectionError(error) {
  const message = String(error?.message ?? error ?? '');
  return /Execution context was destroyed|Cannot find context with specified id|Target page, context or browser has been closed/iu.test(message);
}

export async function waitForRoleProjection(page, expectedRole, { requireSwitcher = false } = {}) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    let applied = false;
    try {
      applied = await page.evaluate(({ role, switcherRequired }) => {
        const active = [...document.querySelectorAll('[data-active-role]')]
          .some(element => element.getAttribute('data-active-role') === role);
        const selected = [...document.querySelectorAll('[data-role-switcher="true"]')]
          .some(element => element.matches('select')
            ? element.value === role
            : element.getAttribute('data-selected-role') === role)
          || [...document.querySelectorAll(`[data-role-option="${CSS.escape(role)}"]`)]
            .some(element => element.getAttribute('aria-selected') === 'true'
              || element.getAttribute('data-state') === 'checked');
        return active && (!switcherRequired || selected);
      }, { role: expectedRole, switcherRequired: requireSwitcher });
    } catch (error) {
      if (!isTransientRoleProjectionError(error)) throw error;
      await page.waitForLoadState('domcontentloaded', { timeout: 500 }).catch(() => {});
    }
    if (applied) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`role projection did not apply within 3000ms: ${expectedRole}`);
}

// Binding a persona without the control, for the products whose control cannot offer it.
//
// A product that declares `evalAccess` says that identity comes from a door with a
// passcode, and its `RoleSwitcher` therefore stops offering every other role -- an
// acceptance review filed the previous behaviour as a blocker in as many words: 「保安可在
// 角色选择器无密码切换到管理员并恢复新增和 26 个删除入口」. What this pass measures is the
// *role projection* -- which records, which commands, which navigation a role gets -- and
// that has never been a claim about the switcher's option list. So when the option is not
// there to click, write the persona the way `collectViewport` already seeds the first one
// and reload; the server reads the same header either way.
//
// A fallback rather than the primary path: where the control does offer the role, clicking
// it is still what a person does, and a switch that silently stopped working in the UI
// would then pass here.
// 这份构建的评测账号表,或 `null` —— 每趟收集开始时读一次。
//
// 为什么这里需要它:声明了 `evalAccess` 的产品,服务端已经不认客户端自己拼的身份串了
// (`ProviderAdapters/local-sqlite/server/manus-domain/router.ts` 的 `actorFor`),因为那正是
// 一份交付被判 blocker 的那条路 ——「把 role 改成 admin 刷新就拿到管理员」。门关上之后,这趟
// QA 如果继续写那个串,每个角色都会绑成「未登录」,而每一条按角色的判据都会照旧出结论。
// 那是这个仓库反复吃过的一类失败:门关了,没人告诉驱动。
let evalCredentials = null;

export async function loadEvalCredentials(appRoot) {
  evalCredentials = null;
  if (!appRoot) return null;
  try {
    const { readFile } = await import('node:fs/promises');
    const nodePath = await import('node:path');
    // `evalAccess` 不在 `projectContract` 的白名单上,只活在服务端读的 `domain-plan.json` 里。
    const plan = JSON.parse(await readFile(
      nodePath.join(appRoot, 'industry', 'domain-plan.json'), 'utf8'));
    const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
    const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
    if (!declared?.passcode || accounts.length === 0) return null;
    const byRole = new Map();
    for (const account of accounts) {
      if (typeof account?.role === 'string' && typeof account?.identifier === 'string'
        && !byRole.has(account.role)) byRole.set(account.role, account.identifier);
    }
    if (byRole.size === 0) return null;
    // 第二个因子,和 `visual-judge.mjs` 的 `evalCredentialsFor` 读同一个来源:PIN 不在契约里
    // (存的是 `pinHash`),所以驱动只能由环境变量拿到它。没有它时,一份声明了 PIN 的产品在
    // 这里每个角色都答 401,而这一层把绑不上报成 `role-switcher-not-usable` —— 一个缺陷被
    // 换成了另一个缺陷的名字,而门本身是好的。
    const pin = declared.pinHash && process.env.NOCODE_EVAL_PIN ? String(process.env.NOCODE_EVAL_PIN) : '';
    evalCredentials = { passcode: declared.passcode, byRole, ...(pin ? { pin } : {}) };
    return evalCredentials;
  } catch {
    return null;
  }
}

/** 这份构建换角色要不要过口令那扇门。 */
export function evalDoorDeclared() {
  return evalCredentials !== null;
}

async function bindRoleWithoutSwitcher(page, expectedRole, tenantId = 'demo') {
  const identifier = evalCredentials?.byRole.get(expectedRole) ?? null;
  if (identifier) {
    // 真的登录一次,拿服务端签发的票据。答复格式写错会让下面那道 `data-active-role` 核对
    // 当场判 false —— 断言在原地,所以这条新路径不是靠「大概能行」立着的。
    const result = await page.evaluate(async ({ identifierValue, passcode, pin }) => {
      try {
        const response = await fetch('/api/trpc/manusDomain.evalSignIn', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ json: { identifier: identifierValue, passcode, ...(pin ? { pin } : {}) } }),
        });
        if (!response.ok) return { signedIn: false };
        const body = await response.json();
        const session = body?.result?.data?.json?.session ?? body?.result?.data?.session ?? null;
        if (typeof session === 'string' && session) {
          sessionStorage.setItem('manus-test-persona', session);
          return { signedIn: true };
        }
      } catch { /* 绑不上就是绑不上,由下面的核对报出来 */ }
      return { signedIn: false };
    }, { identifierValue: identifier, passcode: evalCredentials.passcode, pin: evalCredentials.pin ?? '' });
    if (!result?.signedIn) return false;

    // Do not reload the sign-in route while its own `next` redirect is still settling.
    // In a real preview that race left the page on `/sign-in`: the ticket was valid, but
    // the rendered-state pass immediately saw no identity or navigation and every later
    // role became an empty projection. Enter the application root explicitly, just as a
    // reviewer does after signing in. This is origin-relative and independent of any
    // product route names.
    const applicationRoot = new URL('/', page.url()).href;
    await page.goto(applicationRoot, { waitUntil: 'domcontentloaded' });
  } else {
    await page.evaluate(({ role, tenant }) => {
      sessionStorage.setItem('manus-test-persona', `qa-${role}:${role}:${tenant}`);
    }, { role: expectedRole, tenant: tenantId });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.waitForLoadState('networkidle', { timeout: 1_000 }).catch(() => {});
  const active = await page
    .locator('[data-active-role]')
    .first()
    .getAttribute('data-active-role')
    .catch(() => null);
  return active === expectedRole;
}

export async function activateRole(page, expectedRole) {
  // A server-issued session and the open demo persona header are deliberately
  // incompatible. Clicking the one current identity shown behind the door calls the
  // latter and overwrites the valid ticket, so every gated role must enter through the
  // same authenticated path a reviewer uses. This branch also makes role coverage
  // independent of whether the identity chrome is a select, disclosure, or account card.
  if (evalDoorDeclared()) return bindRoleWithoutSwitcher(page, expectedRole);
  let switcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
  // Role activation is shared by navigation, mutation, delete, map, projection and
  // reset audits.  Opening the mobile menu only in inspectContractRoles fixed that
  // one audit while every earlier caller silently stayed on the default role and
  // reported authorized create/update/delete surfaces as missing.  Make visibility a
  // property of the one activation primitive instead of every caller remembering it.
  if (await switcher.count() > 0 && !await switcher.isVisible()) {
    const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      satisfied: () => switcher.isVisible().catch(() => false),
    });
    if (press.pressed > 0) {
      await switcher.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
      switcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
    }
  }
  if (await switcher.count() === 0 || !await switcher.isVisible() || !await switcher.isEnabled()) {
    return bindRoleWithoutSwitcher(page, expectedRole);
  }
  if (await switcher.evaluate(element => element.matches('select'))) {
    await switcher.selectOption(expectedRole);
    return true;
  }
  let option = page.locator(`[data-role-option="${expectedRole}"]`).first();
  if (await option.count() === 0 || !await option.isVisible()) {
    await switcher.click();
    option = page.locator(`[data-role-option="${expectedRole}"]`).first();
    await option.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
  }
  if (await option.count() === 0 || !await option.isVisible() || !await option.isEnabled()) {
    return bindRoleWithoutSwitcher(page, expectedRole);
  }
  await option.click();
  return true;
}

export async function selectAndWaitForRoleProjection(page, expectedRole, { requireSwitcher = false } = {}) {
  if (requireSwitcher) {
    await activateRole(page, expectedRole);
  }
  await waitForRoleProjection(page, expectedRole, { requireSwitcher });
}

// The half of `role-create-action-mismatch` that used to require reading this file.
//
// The token said the contract grants the capability and the DOM did not show it, and
// nothing in it said where the DOM had been looked at or what was found there. A measured
// run carried eight of these unchanged through seven browser passes over 48 minutes,
// spending them reading the source of this function's caller to decode the string, and
// made four edits in that time -- three of them to seed data, none to either failing View.
// Every fact it needed is already in the same evaluate that produced the failure.
//
// Three things, in the order they resolve the failure: the element that was searched, the
// other visible View roots when there is more than one -- the search takes the FIRST, which
// is the surprise in a composed page -- and the visible buttons inside it, matched or not.
// The unmatched list is what turns "no create control" into "these four, and none of them
// says create in a word I know".
function searchedNote(diagnostics, activeViewId) {
  const roots = diagnostics?.viewRoots ?? [];
  const buttons = diagnostics?.buttons ?? [];
  return [
    activeViewId ? `searched=[data-view-id="${activeViewId}"]` : 'searched=(no visible [data-view-id])',
    roots.length > 1 ? `visible-view-roots=${roots.join(',')}` : '',
    `buttons-found=${buttons.length > 0 ? buttons.join(' | ') : '(none)'}`,
  ].filter(Boolean).join(':');
}

export async function inspectContractRoles(page, targetUrl, expectations, resetRole, navigationErrorState) {
  if (expectations.roles.length <= 1) return [];
  const failures = [];
  const productProjections = new Map();
  // Which View each persona was actually standing on when its projection was taken.
  // `roleProjectionViewId` chooses one and the click that follows may not land, so this
  // records what the page reported rather than what was asked for -- the duplicate-persona
  // check below decides on the surface that was measured, not the one that was intended.
  const projectionViewByRole = new Map();
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
  for (const role of expectations.roles) {
    const expectedNavigation = expectations.navigationByRole?.[role] ?? [];
    // On a phone the role switcher lives in the same menu sheet as navigation. Open
    // that sheet before looking for the switcher, and do it on every iteration because
    // following a projection target closes the sheet again.
    await expandRoleNavigation(page, expectedNavigation.length);
    const switcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
    if (await switcher.count() === 0 || !await switcher.isVisible() || !await switcher.isEnabled()) {
      failures.push(`role-switcher-not-usable:${expectations.roles.join(',')}`);
      break;
    }
    await switcher.scrollIntoViewIfNeeded();
    const box = await switcher.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport || box.x + box.width <= 0 || box.y + box.height <= 0 || box.x >= viewport.width || box.y >= viewport.height) {
      failures.push(`role-switcher-not-usable:${expectations.roles.join(',')}`);
      break;
    }
    try {
      navigationErrorState.suppressExpectedNavigationErrors = true;
      if (!await activateRole(page, role)) throw new Error(`role option is not usable: ${role}`);
      await waitForRoleProjection(page, role, { requireSwitcher: true });
      await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
      await page.waitForTimeout(100);
      await expandRoleNavigation(page, expectedNavigation.length);
      if (expectedNavigation.length > 12) {
        const countSurface = page.locator('[data-navigation-total]').first();
        if (await countSurface.count() === 0 || !await countSurface.isVisible()) {
          failures.push(`role-navigation-count-missing:${role}:expected=${expectedNavigation.length}`);
        } else {
          const declaredTotal = Number(await countSurface.getAttribute('data-navigation-total'));
          const countText = (await countSurface.textContent()) ?? '';
          // Same two halves as the route-state check, and the same reason to name which
          // one failed: the old message printed only `declaredTotal`, so a correct
          // attribute with an illegible element read `expected=16:actual=16` and sent the
          // run hunting for a number that was already right.
          const countFailure = navigationCountProjectionFailure({
            declaredTotal,
            countText,
            expectedCount: expectedNavigation.length,
          });
          if (countFailure) {
            failures.push(`role-navigation-count-mismatch:${role}:${countFailure}`);
          }
        }
      }
      const projectionViewId = roleProjectionViewId(expectations, role);
      if (projectionViewId) {
        const projectionTargetSelector = ROLE_NAVIGATION_TARGET_SELECTOR
          .split(', ')
          .map(selector => `${selector}[data-view-target="${projectionViewId}"]:visible`)
          .join(', ');
        const projectionTarget = page.locator(projectionTargetSelector).first();
        if (await projectionTarget.count() > 0) {
          await projectionTarget.click();
          await page.waitForTimeout(50);
          await expandRoleNavigation(page, expectedNavigation.length);
        }
      }
      const projection = await page.evaluate(navigationTargetSelector => {
        const visible = element => {
          const style = window.getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
            && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
        };
        const navigation = [...document.querySelectorAll(navigationTargetSelector)]
          .filter(visible).map(element => element.getAttribute('data-view-target')).filter(Boolean).sort();
        const records = [...document.querySelectorAll('[data-record-id]')]
          .filter(visible).map(element => element.getAttribute('data-record-id')).filter(Boolean).sort();
        const activeView = [...document.querySelectorAll('[data-view-id]')].find(visible);
        const activeViewId = activeView?.getAttribute('data-view-id') ?? '';
        const businessActionPattern = /(?:新建|新增|添加|创建|编辑|修改|删除|审批|通过|拒绝|分配|调整|提交|保存|预订|预约|create|add|new|edit|update|delete|remove|approve|reject|assign|adjust|submit|save|book|reserve)/iu;
        const actions = activeView ? [...activeView.querySelectorAll('button, [role="button"]')]
          .filter(visible)
          .map(element => ({
            capability: element.getAttribute('data-business-capability') || element.getAttribute('data-business-action') || '',
            label: (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/gu, ' '),
          }))
          .filter(item => item.capability || businessActionPattern.test(item.label))
          .map(item => `${item.capability}:${item.label}`)
          .sort() : [];
        const createVisible = activeView ? [...activeView.querySelectorAll('button, [role="button"]')]
          .filter(visible)
          .some(element => element.getAttribute('data-business-capability') === 'create'
            || element.getAttribute('data-business-action') === 'create'
            || (!element.matches('[data-record-detail-target]') && !element.closest('[data-record-id]')
              && /(?:新建|新增|添加|创建|create|add|new|book|reserve)/iu.test(
              (element.getAttribute('aria-label') || element.textContent || '').trim(),
            ))) : false;
        const updateVisible = activeView ? [...activeView.querySelectorAll('button, [role="button"]')]
          .filter(visible)
          .some(element => element.getAttribute('data-business-capability') === 'update'
            || element.getAttribute('data-business-action') === 'update'
            // Record pickers are buttons because they select a record. Their business
            // titles are data: a QA sentinel such as `QA-UPD-editor-4` must not become an
            // update command for a read-only role merely because it contains "UPD".
            || (!element.matches('[data-record-detail-target]') && !element.closest('[data-record-id]')
              && /(?:编辑|修改|更新|edit|update)/iu.test(
              (element.getAttribute('aria-label') || element.textContent || '').trim(),
            ))) : false;
        // What the two capability checks above actually looked at. Reported only when one
        // of them fails, and kept out of the projection string the duplicate-persona check
        // compares -- see below.
        const viewRoots = [...document.querySelectorAll('[data-view-id]')]
          .filter(visible).map(element => element.getAttribute('data-view-id')).filter(Boolean);
        // Every visible button inside the searched root, matched or not. The unmatched ones
        // are the point: a create control labelled 登记 or 办理 is a correct control and an
        // invisible one to the vocabulary above, and no amount of re-running says so.
        const buttons = activeView ? [...activeView.querySelectorAll('button, [role="button"]')]
          .filter(visible)
          .map(element => {
            const capability = element.getAttribute('data-business-capability') || '';
            const label = (element.getAttribute('aria-label') || element.textContent || '')
              .trim().replace(/\s+/gu, ' ').slice(0, 24);
            return capability ? `${label || '(unlabelled)'}[${capability}]` : label;
          })
          .filter(Boolean)
          .slice(0, 12) : [];
        // Whether the active view is showing its empty state. This is the difference
        // between "this page has no update control" and "this page has no row to put one
        // on", and only the first is a finding. Diagnostics rather than projection: the
        // persona-duplication check below compares the projection bytes.
        const emptyState = activeView
          ? [...activeView.querySelectorAll('[data-empty-state="true"]')].some(visible)
          : false;
        return JSON.stringify({
          projection: { navigation, records, actions, activeViewId, createVisible, updateVisible },
          diagnostics: { viewRoots, buttons, emptyState },
        });
      }, ROLE_NAVIGATION_TARGET_SELECTOR);
      const observed = JSON.parse(projection);
      const parsedProjection = observed.projection;
      // Re-stringified from the same keys in the same order, so the persona-duplication
      // check compares exactly the bytes it compared before the diagnostics existed. A
      // diagnostic that changed which personas count as identical would be a gate change
      // wearing a message change.
      productProjections.set(role, JSON.stringify(parsedProjection));
      projectionViewByRole.set(role, parsedProjection.activeViewId);
      const actualNavigation = [...new Set(parsedProjection.navigation)].sort();
      if (JSON.stringify(actualNavigation) !== JSON.stringify(expectedNavigation)) {
        failures.push(`role-navigation-mismatch:${role}:expected=${expectedNavigation.join(',')}:actual=${actualNavigation.join(',')}`);
      }
      const mutationView = expectations.mutationViews.find(item => item.viewId === parsedProjection.activeViewId);
      if (mutationView?.create) {
        const expectedCreate = mutationView.createRoles.includes(role);
        if (parsedProjection.createVisible !== expectedCreate) {
          failures.push(`role-create-action-mismatch:${role}:view=${parsedProjection.activeViewId}`
            + `:expected=${expectedCreate}:actual=${parsedProjection.createVisible}`
            + `:${searchedNote(observed.diagnostics, parsedProjection.activeViewId)}`);
        }
      }
      if (mutationView?.update) {
        const expectedUpdate = mutationView.updateRoles.includes(role);
        // The same forgiveness the mutation audit already applies, applied here too.
        // `updateEntryRequired` exists because the fixture stage deliberately leaves some
        // entities empty -- one holding submitted personal records writes
        // `mode: "empty-state"` and the reason "fabricating those is worse than a surface
        // that opens empty" -- and an empty list has no row to hang an edit control on.
        // Measured on a generated consumer app: the mutation audit passed that view and
        // this check blocked the release on it, in the same run, over the same DOM.
        //
        // One direction only. A missing control on a legitimately empty list is a fact
        // about the data; an update control in front of a role that must not have one is
        // a leak, and no amount of emptiness excuses it.
        const excusedByEmptyState = expectedUpdate
          && !parsedProjection.updateVisible
          && !updateEntryRequired({
            allowEmptyUpdate: mutationView.allowEmptyUpdate === true,
            hasVisibleEmptyState: observed.diagnostics?.emptyState === true,
          });
        if (parsedProjection.updateVisible !== expectedUpdate && !excusedByEmptyState) {
          failures.push(`role-update-action-mismatch:${role}:view=${parsedProjection.activeViewId}`
            + `:expected=${expectedUpdate}:actual=${parsedProjection.updateVisible}`
            + `:${searchedNote(observed.diagnostics, parsedProjection.activeViewId)}`);
        }
      }
    } catch (error) {
      const state = await page.evaluate(() => ({
        active: [...document.querySelectorAll('[data-active-role]')].map(element => element.getAttribute('data-active-role')),
        selected: [...document.querySelectorAll('[data-role-switcher="true"]')].map(element =>
          element.matches('select') ? element.value : element.getAttribute('data-selected-role')),
      })).catch(() => ({ active: [], selected: [] }));
      failures.push(`role-switch-failed:${role}:${error instanceof Error ? error.message : String(error)}:active=${state.active.join(',')}:selected=${state.selected.join(',')}`);
    } finally {
      await page.waitForTimeout(50);
      markExpectedNavigationGrace(navigationErrorState);
    }
  }
  if (productProjections.size === expectations.roles.length) {
    const rolesByProjection = new Map();
    for (const [role, projection] of productProjections) {
      const matchingRoles = rolesByProjection.get(projection) ?? [];
      matchingRoles.push(role);
      rolesByProjection.set(projection, matchingRoles);
    }
    failures.push(...duplicateRoleProjectionFailures({
      rolesByProjection,
      strict: expectations.strictRoleProjection,
      navigationByRole: expectations.navigationByRole,
      mutationViews: expectations.mutationViews,
      projectionViewByRole,
    }));
  }
  if (resetRole) {
    const resetSwitcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
    if (await resetSwitcher.count() > 0 && await resetSwitcher.isVisible() && await resetSwitcher.isEnabled()) {
      navigationErrorState.suppressExpectedNavigationErrors = true;
      try {
        await activateRole(page, resetRole);
        await waitForRoleProjection(page, resetRole);
        await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
      } finally {
        await page.waitForTimeout(50);
        markExpectedNavigationGrace(navigationErrorState);
      }
    }
  }
  return failures;
}

// Report-only (see `readAccessLeakFinding`'s own comment): a role denied `read` on a
// View's entity, navigated straight to that View's own URL rather than through its nav
// menu. `expectations.readRestrictedViews` is already only the Views where some role is
// actually denied -- most products have none, so this loop is typically empty before it
// ever opens a page.
export async function inspectContractReadAccess(page, targetUrl, expectations, resetRole, navigationErrorState) {
  const restricted = expectations.readRestrictedViews ?? [];
  if (restricted.length === 0 || expectations.roles.length === 0) return [];
  const findings = [];
  const rolesToCheck = [...new Set(restricted.flatMap(item => item.deniedRoles))];
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
  for (const role of rolesToCheck) {
    const switcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
    if (await switcher.count() === 0 || !await switcher.isVisible() || !await switcher.isEnabled()) continue;
    try {
      navigationErrorState.suppressExpectedNavigationErrors = true;
      if (!await activateRole(page, role)) continue;
      await waitForRoleProjection(page, role, { requireSwitcher: true });
      await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
      for (const { viewId, entity, deniedRoles, createGrantedRoles } of restricted) {
        if (!deniedRoles.includes(role)) continue;
        const viewUrl = new URL(`/${encodeURIComponent(viewId)}`, targetUrl).href;
        await page.goto(viewUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
        const surface = page.locator(`[data-view-id="${viewId}"]`).first();
        const surfacePresent = await surface.count() > 0;
        if (!surfacePresent) {
          const refused = await page.locator(READ_REFUSAL_SELECTOR).first().count() > 0;
          findings.push(readAccessSurfaceOutcome({ role, viewId, entity, surfacePresent, refused }));
          continue;
        }
        const recordIds = await surface.locator('[data-record-id]:visible').evaluateAll(
          elements => elements.map(element => element.getAttribute('data-record-id')),
        ).catch(() => []);
        const emptyState = await surface.locator('[data-empty-state]:visible').first().count() > 0;
        const finding = readAccessLeakFinding({ role, viewId, entity, recordIds, emptyState });
        if (finding) findings.push(finding);
        const createGranted = (createGrantedRoles ?? []).includes(role);
        // Only paid for when the contract says this role can create here. The label
        // vocabulary is the same one the role projection uses for `createVisible`, plus
        // the submit words a consumer-facing form uses instead of a create verb -- a
        // booking page's button says 预约 or 保存, never 新建.
        const hasCreateSurface = createGranted
          ? await surface.evaluate(root => {
            const shown = element => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return !element.hidden && style.display !== 'none' && style.visibility !== 'hidden'
                && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
            };
            if ([...root.querySelectorAll('[data-qa-field]')].some(shown)) return true;
            return [...root.querySelectorAll('button, [role="button"], a[href]')]
              .filter(shown)
              .some(element => element.getAttribute('data-business-capability') === 'create'
                || element.getAttribute('data-business-action') === 'create'
                || /(?:新建|新增|添加|创建|预约|预订|提交|保存|create|add|new|book|reserve|submit)/iu.test(
                  (element.getAttribute('aria-label') || element.textContent || '').trim(),
                ));
            // Fail open: a surface this could not read is not evidence of a missing one.
          }).catch(() => true)
          : true;
        const grantFinding = createGrantSurfaceFinding({
          role, viewId, entity, createGranted, hasCreateSurface,
        });
        if (grantFinding) findings.push(grantFinding);
      }
    } catch (error) {
      if (!isTransientRoleProjectionError(error)) {
        findings.push(`read-access-check-failed:${role}:${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      await page.waitForTimeout(50);
      markExpectedNavigationGrace(navigationErrorState);
    }
  }
  if (resetRole) {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const resetSwitcher = page.locator(ROLE_SWITCHER_SELECTOR).first();
    if (await resetSwitcher.count() > 0 && await resetSwitcher.isVisible() && await resetSwitcher.isEnabled()) {
      navigationErrorState.suppressExpectedNavigationErrors = true;
      try {
        await activateRole(page, resetRole);
        await waitForRoleProjection(page, resetRole);
        await page.waitForLoadState('networkidle', { timeout: 500 }).catch(() => {});
      } finally {
        await page.waitForTimeout(50);
        markExpectedNavigationGrace(navigationErrorState);
      }
    }
  }
  return findings;
}

export function firstVisibleLocator(page, selector) {
  return page.locator(selector).filter({ visible: true }).first();
}

export function mutationCreateEntrySelector(viewId) {
  const escapedViewId = String(viewId).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `[data-view-id="${escapedViewId}"] [data-business-action="open-form"]`;
}

export function mutationGlobalCreateEntrySelector(label) {
  const escapedLabel = String(label).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `[data-business-action="open-form"][data-business-action-label="${escapedLabel}"]`;
}

export function shouldExerciseGlobalCreateEntry({ create, visible }) {
  return create === true && visible === true;
}

export function mutationEntryFlowEvidence({ viewId, label, target, selector, routePath = '/' }) {
  return {
    id: `mutation-open-create-form-${viewId}`,
    status: 'passed',
    steps: [`goto:${routePath}`, `click:${selector}`],
    businessActionLabel: label,
    businessActionTarget: target,
    terminalKind: 'form',
    terminalResult: `Observed the contracted create form for ${viewId} after the global create action`,
  };
}

export function mutationResultFlowEvidence({ viewId, mode, label, target, recordId = null }) {
  // Three terminals, not two. A delete's proof is the record's *absence* after a reload,
  // so it is a state terminal like a create -- but describing it with the create's
  // sentence would have this receipt claim the pass observed a record it had just
  // removed, which is the one thing a reader checking a delete receipt is looking for.
  const removed = mode === 'delete-persisted';
  const persisted = mode === 'create-persisted' || removed;
  const step = removed
    ? `reload-absent:${recordId ?? viewId}`
    : (persisted ? `reload-record:${recordId ?? viewId}` : `open-form:${viewId}`);
  return {
    id: `mutation-${mode}-${viewId}`,
    status: 'passed',
    steps: [`activate:${label}`, step],
    businessActionLabel: label,
    businessActionTarget: target,
    terminalKind: persisted ? 'state' : 'form',
    terminalResult: removed
      ? `Observed the server record ${recordId ?? viewId} gone after the contracted delete, and still gone after reload`
      : (persisted
        ? `Observed the persisted server record ${recordId ?? viewId} after the contracted create submission`
        : `Observed the contracted ${mode} form for ${viewId} after its business action`),
  };
}

async function performStep(page, step, routeStateFailures, beforeClick) {
  const locator = typeof step.selector === 'string'
    ? await firstVisibleLocator(page, step.selector)
    : null;
  let clickedLabel = null;
  let clickedTarget = null;
  const activatesControl = step.action === 'click'
    || (step.action === 'press' && ['Enter', 'Space', ' '].includes(step.key));
  if (activatesControl && locator) {
    const clickedAction = await locator.evaluate(element => {
      const labelledBy = element.getAttribute('aria-labelledby');
      const labelledText = labelledBy
        ? labelledBy.split(/\s+/u).map(id => document.getElementById(id)?.textContent || '').join(' ')
        : '';
      const labels = element.labels ? [...element.labels].map(item => item.textContent || '').join(' ') : '';
      const label = [element.getAttribute('data-business-action-label'), element.getAttribute('aria-label'), labelledText, labels, element.textContent]
        .find(value => typeof value === 'string' && value.trim())
        ?.trim().replace(/\s+/gu, ' ') ?? '';
      return {
        label,
        capability: element.getAttribute('data-business-capability') || element.getAttribute('data-business-action') || '',
        viewId: element.closest('[data-view-id]')?.getAttribute('data-view-id') || '',
        routePath: window.location.pathname,
      };
    });
    clickedLabel = clickedAction.label;
    clickedTarget = businessActionTargetKey(clickedAction);
    if (beforeClick) await beforeClick(clickedLabel, clickedTarget);
    if (step.action === 'click') await locator.click();
    else await locator.press(step.key);
  }
  else if (step.action === 'fill' && locator) await locator.fill(String(step.value ?? ''));
  else if (step.action === 'select' && locator) {
    await locator.selectOption(step.value);
    if (step.selector?.includes('data-role-switcher') && typeof step.value === 'string') {
      await waitForRoleProjection(page, step.value);
      await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
    }
  }
  else if (step.action === 'press' && locator) await locator.press(step.key);
  else if (step.action === 'scrollIntoView' && locator) await locator.scrollIntoViewIfNeeded();
  else if (step.action === 'goto') await page.goto(new URL(step.path, page.url()).href, { waitUntil: 'domcontentloaded' });
  else throw new Error(`unsupported browser QA action: ${String(step.action)}`);

  if (Number.isFinite(step.waitForMs) && step.waitForMs > 0) await page.waitForTimeout(step.waitForMs);
  if (step.expect?.url) {
    const current = new URL(page.url());
    if (current.pathname !== step.expect.url) {
      routeStateFailures.push(`${step.action}:${step.selector ?? step.path} expected ${step.expect.url}, got ${current.pathname}`);
    }
  }
  if (Number.isFinite(step.expect?.scrollYMax)) {
    const scrollY = await page.evaluate(() => window.scrollY);
    if (scrollY > step.expect.scrollYMax) {
      routeStateFailures.push(`${step.action}:${step.selector ?? step.path} retained scrollY=${Math.round(scrollY)}`);
    }
  }
  for (const selector of step.expect?.hiddenSelectors ?? []) {
    const hiddenCandidate = page.locator(selector).first();
    const visibleInViewport = await hiddenCandidate.count() > 0 && await hiddenCandidate.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return !element.hidden
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0
        && rect.right > 0
        && rect.bottom > 0
        && rect.left < window.innerWidth
        && rect.top < window.innerHeight;
    });
    if (visibleInViewport) {
      routeStateFailures.push(`${step.action}:${step.selector ?? step.path} left ${selector} visible`);
    }
  }
  return { clickedLabel, clickedTarget };
}

async function hasVisibleMatch(locator) {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    if (await locator.nth(index).isVisible()) return true;
  }
  return false;
}

// A ReferenceError or TypeError comes out of this collector's own code, never out of
// the app under test, but it was reported as a route-state failure like any other --
// so `audit:contract-mutations:domainProcedureCalls is not defined` reached a repair
// loop that may only edit generated files, and the audit's missing evidence turned
// every control it would have exercised into an unverified business action on top.
// One line, no Playwright call log. A timeout's `Call log:` block is forty lines of
// selector retries, it is different on every run for the same defect, and pasting it
// into a finding both buries the view id and makes the stall ledger read two identical
// rounds as two different ones.
// `page.goto` against a navigation that is still in flight throws `Navigation to X is
// interrupted by another navigation to X`, and two of these navigations are unguarded:
// the one before the viewport screenshot, and the one that opens the navigation audit.
// A throw there is not a finding -- it escapes as `BROWSER_QA_COLLECTOR_FAILED`, costs
// the whole round, and says nothing about the product. A recorded run met one and spent
// the next twenty minutes reading this file.
//
// Draining the in-flight navigation and asking once more is the whole fix. A second
// failure is a real one and is left to throw.
export async function gotoSettled(page, targetUrl) {
  try {
    return await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  } catch (error) {
    if (!/interrupted by another navigation/iu.test(String(error?.message ?? error))) throw error;
    await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => {});
    return page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  }
}

// Per-view isolation is for per-view problems. When the browser, its context or the
// page is gone, every remaining view throws the same thing, and catching that once per
// view turns one dead pass into 59 invented "could not be audited" findings pointing at
// 59 innocent files. Re-thrown instead, so `collectAuditSafely` files it once as what it
// is -- the pass ending -- exactly as it did before per-view rescue existed.
// Where a View's surface was written, read off the `data-loc` the JSX plugin stamps.
// `missing update form` and `missing create entry` name a thing that is *absent*, so
// there is no control to point at -- the file that should have had one is the answer,
// and the surface that did render is standing in it.
async function surfaceSourceLoc(locator) {
  return locator
    .evaluate(element => (element.closest('[data-loc]')?.getAttribute('data-loc') || '').trim())
    .catch(() => '');
}

export function passEndingError(error) {
  return /(?:Target page, context or browser has been closed|Browser has been closed|(?:page|target) crashed|Protocol error.*(?:Target closed|Session closed))/iu
    .test(String(error?.message ?? error));
}

export function auditErrorSummary(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0].trim().slice(0, 220) || 'unknown error';
}

export function auditFailureDetail(label, error) {
  const message = error instanceof Error ? error.message : String(error);
  if (!(error instanceof ReferenceError || error instanceof TypeError)) return `audit:${label}:${message}`;
  // The classification leads, because a long error message is what the 320-character
  // single-line diagnostic budget cuts, and the tail is where a trailing note would sit.
  return `audit:${label}:collector defect, not an app defect -- browser-qa-collector.mjs threw ${message}.`
    + ` Its ${label} evidence is missing, so what that audit would have verified is unproven, not broken.`
    + ' Report this line; do not edit the app for it.';
}

// `deadline` is `null` (no budget set -- the default for every existing caller) or a
// timestamp from `Date.now() + plan.totalBudgetMs`. `now` is a parameter rather than a
// bare internal `Date.now()` call so this stays a pure, directly testable function
// instead of one whose result depends on when the test happens to run.
export function auditBudgetExhausted(deadline, now = Date.now()) {
  return Boolean(deadline) && now >= deadline;
}

export async function collectAuditSafely(label, audit, fallback) {
  const startedMs = Date.now();
  try {
    return { value: await audit(), failure: null, durationMs: Date.now() - startedMs };
  } catch (error) {
    return { value: fallback, failure: auditFailureDetail(label, error), durationMs: Date.now() - startedMs };
  }
}

async function terminalSnapshot(page, terminal, ignoredControlSelector = null) {
  if (typeof terminal?.selector !== 'string') return { exists: false, visible: false, inViewport: false, viewportTop: null, signature: '', businessSignature: '' };
  const locator = page.locator(terminal.selector).first();
  if (await locator.count() === 0) return { exists: false, visible: false, inViewport: false, viewportTop: null, signature: '', businessSignature: '' };
  return locator.evaluate((element, input) => {
    const { ignoredSelector, businessResultSelector } = input;
    const isVisible = item => {
      const style = window.getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return !item.hidden
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const feedbackSelector = '[role="status"], [aria-live], [data-sonner-toast], [data-toast], .toast';
    const clone = element.cloneNode(true);
    clone.querySelectorAll(`${feedbackSelector}, [hidden]`).forEach(item => item.remove());
    if (ignoredSelector) {
      if (element.matches(ignoredSelector)) clone.textContent = '';
      else clone.querySelectorAll(ignoredSelector).forEach(item => item.remove());
    }
    const ignoredControl = ignoredSelector
      ? (element.matches(ignoredSelector) ? element : element.querySelector(ignoredSelector))
      : null;
    const controlState = [...element.querySelectorAll('input, select, textarea, [data-state], [aria-selected], [aria-expanded]')]
      .filter(item => isVisible(item)
        && !item.closest(feedbackSelector)
        && !(ignoredControl && (
          item === ignoredControl
          || item.contains(ignoredControl)
          || ignoredControl.contains(item)
        )))
      .map(item => [
        item.tagName,
        item.getAttribute('name') || '',
        'value' in item ? String(item.value) : '',
        'checked' in item ? String(item.checked) : '',
        item.getAttribute('data-state') || '',
        item.getAttribute('aria-selected') || '',
        item.getAttribute('aria-expanded') || '',
      ].join(':'))
      .join('|');
    const rect = element.getBoundingClientRect();
    const visible = isVisible(element);
    const businessSignature = [
      ...(element.matches(businessResultSelector) ? [element] : []),
      ...element.querySelectorAll(businessResultSelector),
    ]
      .filter(item => isVisible(item) && !item.closest(feedbackSelector))
      .map(item => [
        item.getAttribute('data-record-id') || '',
        item.getAttribute('data-business-result') || '',
        item.getAttribute('data-query-fingerprint') || '',
        item.getAttribute('data-field-value') || '',
        (item.textContent || '').trim().replace(/\s+/gu, ' '),
      ].join(':'))
      .sort()
      .join('|');
    return {
      exists: true,
      visible,
      inViewport: visible
        && rect.right > 0
        && rect.bottom > 0
        && rect.left < window.innerWidth
        && rect.top < window.innerHeight,
      viewportTop: rect.top,
      signature: `${(clone.textContent || '').trim().replace(/\s+/gu, ' ')}|${controlState}`,
      businessSignature,
    };
  }, {
    ignoredSelector: nativeCssSelectorOrNull(ignoredControlSelector),
    businessResultSelector: BUSINESS_RESULT_SELECTOR,
  });
}

async function waitForTerminalStateChange({
  page,
  terminal,
  before,
  ignoredControlSelector,
  requireBusinessResult,
}) {
  const timeoutMs = terminal.timeoutMs ?? 5_000;
  const deadline = Date.now() + timeoutMs;
  let after = await terminalSnapshot(page, terminal, ignoredControlSelector);
  while (Date.now() < deadline) {
    const changed = !before.exists
      || before.visible !== after.visible
      || before.signature !== after.signature
      || (terminal.kind === 'surface'
        && Number.isFinite(before.viewportTop)
        && Number.isFinite(after.viewportTop)
        && Math.abs(before.viewportTop - after.viewportTop) > 8);
    const businessChanged = before.businessSignature !== after.businessSignature;
    if (changed && (!requireBusinessResult || businessChanged)) return after;
    await page.waitForTimeout(50);
    after = await terminalSnapshot(page, terminal, ignoredControlSelector);
  }
  return after;
}

async function validateTerminalContract({
  terminal,
  terminalLocator,
  before,
  after,
  startUrl,
  endUrl,
  clickedLabels,
  businessActionLabel,
  businessActionStepIndex,
  totalSteps,
}) {
  if (!TERMINAL_KINDS.has(terminal.kind)) {
    throw new Error(`terminal.kind must be one of ${[...TERMINAL_KINDS].join(', ')}`);
  }
  const feedbackOnly = await terminalLocator.evaluate(element => {
    const selector = '[role="status"], [aria-live], [data-sonner-toast], [data-toast], .toast';
    if (element.closest(selector)) return true;
    const feedback = [...element.querySelectorAll(selector)];
    if (feedback.length === 0) return false;
    const clone = element.cloneNode(true);
    clone.querySelectorAll(`${selector}, [hidden]`).forEach(item => item.remove());
    const meaningfulSelector = 'form, input:not([type="hidden"]), select, textarea, button, a[href], h1, h2, h3, [data-record-id], table, article';
    return !clone.querySelector(meaningfulSelector) && !(clone.textContent || '').trim();
  });
  if (feedbackOnly && terminal.kind !== 'denial') {
    throw new Error(`${terminal.kind} terminal cannot be transient toast or feedback-only container`);
  }
  if (businessActionLabel && !clickedLabels.includes(businessActionLabel.trim().replace(/\s+/gu, ' '))) {
    throw new Error(`businessActionLabel ${businessActionLabel} does not match a clicked control`);
  }
  if (businessActionLabel && businessActionStepIndex !== totalSteps - 1) {
    throw new Error('business action click must be the final flow step');
  }
  if (terminal.kind === 'denial') {
    const denialState = await terminalLocator.evaluate(element => ({
      isAlert: Boolean(element.closest('[role="alert"]')),
      isToast: Boolean(element.closest('[role="status"], [data-sonner-toast], [data-toast], .toast')),
      text: (element.textContent || '').trim().replace(/\s+/gu, ' '),
    }));
    if (!denialState.isAlert || denialState.isToast) {
      throw new Error('denial terminal requires a non-toast alert');
    }
    const denialCopy = /(?:\b(?:denied|forbidden|unauthorized|not\s+allowed|permission\s+required|rejected|blocked|failed)\b|无权限|无权|拒绝|禁止|不允许|未授权|权限不足|操作失败)/iu;
    const successCopy = /(?:\b(?:success|succeeded|opened|completed|saved|updated|created)\b|成功|已打开|已完成|已保存|已更新|已创建)/iu;
    if (!denialCopy.test(denialState.text) || successCopy.test(denialState.text)) {
      throw new Error('denial terminal requires rejection semantics without success feedback');
    }
  }
  const changed = !before.exists
    || before.visible !== after.visible
    || before.signature !== after.signature;
  const viewportChanged = before.inViewport !== after.inViewport;
  const viewportPositionChanged = Number.isFinite(before.viewportTop)
    && Number.isFinite(after.viewportTop)
    && Math.abs(before.viewportTop - after.viewportTop) > 8;
  if (terminal.kind === 'navigation' && startUrl === endUrl) {
    throw new Error('navigation terminal did not change the URL');
  }
  if (terminal.kind === 'state' && !changed) {
    throw new Error('state terminal did not change outside transient feedback');
  }
  if (businessActionLabel && terminal.kind === 'state' && before.businessSignature === after.businessSignature) {
    throw new Error('state terminal did not change outside transient feedback or control presentation');
  }
  if (terminal.kind === 'surface' && before.visible && !changed && !viewportChanged && !viewportPositionChanged && (businessActionLabel || before.inViewport)) {
    throw new Error('surface terminal already existed and did not change');
  }
  if (terminal.kind === 'denial' && before.visible && !changed) {
    throw new Error('denial terminal was already visible and did not change');
  }
  if (terminal.kind === 'download') {
    throw new Error('download terminal requires captured browser download evidence');
  }
  if (terminal.kind !== 'form') return;

  const fieldSelector = terminal.fieldSelector
    ?? 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"]';
  const submitSelector = terminal.submitSelector
    ?? 'button[type="submit"], input[type="submit"], form button:not([type]), [data-form-submit]';
  const hasEditableField = await hasVisibleMatch(terminalLocator.locator(fieldSelector));
  const hasSubmit = await hasVisibleMatch(terminalLocator.locator(submitSelector));
  if (!hasEditableField || !hasSubmit) {
    throw new Error('form terminal requires a visible editable field and submit control');
  }
  if (before.visible && !changed) {
    throw new Error('form terminal was already visible and did not change');
  }
}

async function executeFlow(page, targetUrl, flow, routeStateFailures) {
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
  const steps = [];
  const clickedLabels = [];
  let startUrl = page.url();
  let before = await terminalSnapshot(page, flow.terminal);
  let businessActionStepIndex = null;
  let businessActionSelector = null;
  let businessActionTarget = null;
  try {
    const flowSteps = flow.steps ?? [];
    for (let index = 0; index < flowSteps.length; index += 1) {
      const step = flowSteps[index];
      const stepResult = await performStep(page, step, routeStateFailures, async (clickedLabel, clickedTarget) => {
        const expectedLabel = typeof flow.businessActionLabel === 'string'
          ? flow.businessActionLabel.trim().replace(/\s+/gu, ' ')
          : null;
        if (expectedLabel && clickedLabel === expectedLabel) {
          businessActionSelector = step.selector;
          businessActionTarget = clickedTarget;
          before = await terminalSnapshot(page, flow.terminal, businessActionSelector);
          startUrl = page.url();
          businessActionStepIndex = index;
        }
      });
      if (stepResult.clickedLabel) clickedLabels.push(stepResult.clickedLabel);
      steps.push(`${step.action}:${step.selector ?? step.path}`);
    }
    const terminal = page.locator(flow.terminal.selector).first();
    await terminal.waitFor({ state: 'visible', timeout: flow.terminal.timeoutMs ?? 5_000 });
    if (flow.terminal.text) await terminal.getByText(flow.terminal.text, { exact: false }).waitFor({ state: 'visible' });
    const after = ['state', 'surface'].includes(flow.terminal.kind) && businessActionStepIndex !== null
      ? await waitForTerminalStateChange({
          page,
          terminal: flow.terminal,
          before,
          ignoredControlSelector: businessActionSelector,
          requireBusinessResult: flow.terminal.kind === 'state' && Boolean(flow.businessActionLabel),
        })
      : await terminalSnapshot(page, flow.terminal, businessActionSelector);
    await validateTerminalContract({
      terminal: flow.terminal,
      terminalLocator: terminal,
      before,
      after,
      startUrl,
      endUrl: page.url(),
      clickedLabels,
      businessActionLabel: flow.businessActionLabel,
      businessActionStepIndex,
      totalSteps: flowSteps.length,
    });
    await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
    return {
      id: flow.id,
      status: 'passed',
      steps,
      businessActionLabel: typeof flow.businessActionLabel === 'string' ? flow.businessActionLabel : null,
      businessActionTarget,
      terminalKind: flow.terminal.kind,
      terminalResult: `Observed ${flow.terminal.kind} terminal ${flow.terminal.selector} after ${clickedLabels.join(', ') || 'browser steps'}`,
    };
  } catch (error) {
    return {
      id: flow.id,
      status: 'blocked',
      steps,
      businessActionLabel: typeof flow.businessActionLabel === 'string' ? flow.businessActionLabel : null,
      businessActionTarget,
      terminalKind: flow.terminal?.kind ?? null,
      terminalResult: `Blocked before visible terminal: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function collectViewport({ browser, targetUrl, plan, viewportName, appRoot, expectations, deadline = null }) {
  const viewport = VIEWPORTS[viewportName];
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
  });
  const initialRole = resolveBrowserQaPersonaRole(plan, expectations);
  await loadEvalCredentials(appRoot);
  // 口令门后的构建拿不到这条捷径:服务端只认它自己发的票,而票要登录一次才有,init script
  // 里发不出去(它不等 fetch)。那种构建走下面每次导航之后的一次真登录。
  if (initialRole && !evalDoorDeclared()) {
    await context.addInitScript(({ role, tenantId }) => {
      if (!sessionStorage.getItem('manus-test-persona')) {
        sessionStorage.setItem('manus-test-persona', `qa-${role}:${role}:${tenantId}`);
      }
    }, { role: initialRole, tenantId: expectations.testPersonaTenantId ?? 'demo' });
  }
  const page = withPreviewNavigationRecovery(await context.newPage());
  // 没人接的原生 confirm()，Playwright 默认判「取消」——于是被确认拦住的那次操作什么都没
  // 发生，读起来和「按了没反应」一模一样：这一趟会把它记成控件失效，而产品是对的。
  //
  // 删除那一步早就自己 `page.on('dialog')` 接管过（见 `acceptConfirm`），只给删除接管的前提
  // 是「只有删除会问」。这个前提刚刚不成立了：契约里回不去的状态推进现在也问一句（见
  // `action-utils.ts` 的 `confirmIrreversibleTransition`），一份养老控制台的验收评审把无确认
  // 的「办理退住」记成了误触风险。接受而不是取消，理由和 `smoke.mjs` 里那一行相同：被测的是
  // 一个人能走完的流程。删除那一处的局部接管保留——两个监听器都调 accept，先到的赢，后到的
  // 那次 reject 被它自己的 catch 吞掉。
  page.on('dialog', dialog => { dialog.accept().catch(() => {}); });
  // 那个监听器现在接不到删除和状态推进了：产品不再用 `window.confirm`，它画自己的
  // `AlertDialog`（`template-fragment/structures/confirm.tsx`，两条验收意见——「依赖浏览器
  // 原生确认」与「部分原生确认与其余精致组件略有落差」——要的就是这个）。一个没人回答的
  // React 对话框和一个没人接的原生 confirm 读起来一模一样：请求没发出去，这一趟把它记成
  // 控件失效，而产品是对的。
  //
  // 装成页面里的一个轮询，而不是在每个点击点后面加一句 `settleConfirmation`：接管点原本
  // 只有这一处（外加删除那一处局部的），改成逐点等待就等于把「哪些操作会问」这份名单抄进
  // collector，而那份名单在契约里——不可逆的推进问，可逆的不问，删除总是问。轮询和上面那行
  // `dialog.accept()` 的语义完全一致：谁问都答应，被测的是一个人能走完的流程。
  await page.addInitScript(() => {
    setInterval(() => {
      const accept = document.querySelector('[data-confirm-accept]');
      if (accept instanceof HTMLElement) accept.click();
    }, 60);
  });
  page.setDefaultTimeout(plan.actionTimeoutMs ?? 5_000);
  page.setDefaultNavigationTimeout(plan.navigationTimeoutMs ?? 15_000);
  const consoleErrors = [];
  const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) navigationErrorState.ignoreFailedFetchUntil = Date.now() + 750;
  });
  page.on('console', message => {
    if (shouldCaptureConsoleMessage({
      type: message.type(),
      text: message.text(),
      suppressExpectedNavigationErrors: navigationErrorState.suppressExpectedNavigationErrors,
      navigationGrace: Date.now() < navigationErrorState.ignoreFailedFetchUntil,
    })) consoleErrors.push(consoleErrorDetail(message.text()));
  });
  page.on('pageerror', error => {
    // error.stack carries the same sentence plus the frame that threw it.
    if (!navigationErrorState.suppressExpectedNavigationErrors) consoleErrors.push(consoleErrorDetail(error.stack || error.message));
  });
  // The console cannot say which resource failed; the request can.
  page.on('requestfailed', request => {
    const failureText = request.failure()?.errorText ?? '';
    if (!failureText || /net::ERR_ABORTED/iu.test(failureText)) return;
    const problem = remoteAssetFailure({ url: request.url(), failureText });
    if (problem && !consoleErrors.includes(problem)) consoleErrors.push(problem);
  });
  // The browser's console text for a failed request is just "Failed to load resource:
  // ... 500", with no URL and no body, so five identical lines said only that
  // something server-side broke. Record which request failed and what it answered;
  // every downstream identity and route-state timeout usually follows from this.
  const serverErrors = [];
  const seenServerErrors = new Set();
  // Only 4xx/5xx were recorded, which cannot distinguish a request the server rejected
  // from one that was never sent -- the difference between two unrelated repairs.
  const domainProcedureCalls = [];
  page.on('response', async response => {
    const status = response.status();
    for (const procedure of domainProceduresFromUrl(response.url())) {
      domainProcedureCalls.push({ procedure, status });
    }
    if (status < 400) return;
    let target = response.url();
    try {
      target = new URL(target).pathname;
    } catch {
      // keep the raw url when it is not parseable
    }
    const key = `${status} ${target}`;
    if (seenServerErrors.has(key)) return;
    seenServerErrors.add(key);
    let detail = '';
    try {
      detail = serverErrorDetail(await response.text());
    } catch {
      // body already consumed or the request was aborted
    }
    serverErrors.push(`${key}${detail ? ` -- ${detail}` : ''}`);
  });
  const routeStateFailures = [];
  const flowPlans = plan[viewportName]?.primaryTaskFlows ?? [];
  const primaryTaskFlows = [];
  const flowArtifacts = [];
  try {
    const entryResponse = await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    // When the entry URL itself does not serve the app, every audit below is
    // measuring an error page: the identity projection is absent and each locator
    // waits out its timeout. Reporting twelve derived symptoms buries the one fact
    // that matters, so stop here and say the preview is not serving the app.
    const entryStatus = entryResponse?.status?.() ?? 0;
    if (entryStatus >= 400) {
      return {
        evidence: {
          completed: false,
          viewport: { width: viewport.width, height: viewport.height },
          serverErrors: [
            `${entryStatus} ${targetUrl} -- the preview URL does not serve the application; start the built app on this port (or pass the URL it is actually listening on) before collecting browser QA`,
          ],
          consoleErrors: [],
          horizontalOverflow: false,
          images: [],
        },
        artifacts: [],
      };
    }
    if (initialRole) {
      // 口令门后的构建:身份是登录换来的,不是刷新出来的。这一步之前页面上是「未登录」,
      // 之后才是 `initialRole`,而紧接着那道等待读的正是这件事。
      if (evalDoorDeclared()) {
        await bindRoleWithoutSwitcher(
          page, initialRole, expectations.testPersonaTenantId ?? 'demo');
      }
      const activeRoleProjection = page.locator('[data-active-role]').first();
      if (await activeRoleProjection.count() > 0) {
        await selectAndWaitForRoleProjection(page, initialRole, { requireSwitcher: false });
        await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});
      }
    }
    // Which audit inside one viewport's pass is the one costing seconds is otherwise
    // only answerable by reading this file and guessing -- the same reason
    // `stageTimings` exists one level up, for the pipeline's own stages. Kept here as
    // raw per-label milliseconds; `browserQaStepTimings` in manus-app-workflow.mjs
    // reshapes it into that same "slowest first" profile.
    const renderedStateStartedMs = Date.now();
    const audits = [await inspectRenderedState(page, plan, viewportName, expectations)];
    const stepTimingsMs = { 'rendered-state': Date.now() - renderedStateStartedMs };
    // `deadline` is opt-in (`plan.totalBudgetMs`, unset by default -- every existing
    // caller is unaffected). When set, each remaining audit type checks it before doing
    // any browser work rather than after: the failure this guards is an external kill
    // mid-audit with no chance to run cleanup ("a measured run's fifteenth `verify` was
    // killed at the four-minute shell limit three sentinel creates in, and those three
    // rows ... were still sitting above the real ledger when the product was
    // delivered" -- the comment on `restoreDatabase`'s snapshot dance above, in
    // `stages.mjs`). A graceful stop between audit types returns cleanly through this
    // function's own `finally`, so the caller's database-restore runs; a `SIGKILL` from
    // an external timeout does not get that chance. This only gates the coarse,
    // per-audit-type boundaries already tracked in `stepTimingsMs` -- it does not reach
    // into `inspectContractNavigation`'s or `inspectContractMutationSurfaces`'s own
    // per-View loops, which stay exhaustive; bounding those would trade away the
    // per-View completeness this collector is for, not just its worst-case runtime.
    const skippedByBudget = [];
    const collectAuditWithBudget = async (label, audit, fallback) => {
      if (auditBudgetExhausted(deadline)) {
        skippedByBudget.push(label);
        return { value: fallback, failure: null, durationMs: 0 };
      }
      return collectAuditSafely(label, audit, fallback);
    };
    const searchAudit = await collectAuditWithBudget('search-bindings', () => inspectSearchBindings(page), []);
    const selectorAudit = await collectAuditWithBudget('result-selectors', () => inspectResultSelectors(page), []);
    const temporalAudit = await collectAuditWithBudget('temporal-controls', () => inspectTemporalControls(page), []);
    const disclosureAudit = await collectAuditWithBudget('disclosure-controls', () => inspectDisclosureControls(page), []);
    routeStateFailures.push(...selectorAudit.value, ...temporalAudit.value);
    const navigationAuditResult = await collectAuditWithBudget(
      'contract-navigation',
      () => inspectContractNavigation(page, targetUrl, expectations, viewportName, deadline),
      {
        routeStateFailures: [],
        businessActionTargets: [],
        businessActionSources: {},
        mapFailures: [],
        verifiedNavigationViewIds: [],
        verifiedRoutePathsByView: {},
      },
    );
    const navigationAudit = navigationAuditResult.value;
    routeStateFailures.push(...filterUnexpectedStateTransitionFailures(
      navigationAudit.routeStateFailures,
      expectations.stateTransitionViews,
    ));
    const mutationAuditResult = await collectAuditWithBudget(
      'contract-mutations',
      () => inspectContractMutationSurfaces(page, targetUrl, expectations, domainProcedureCalls, deadline),
      { primaryTaskFlows: [], failures: [], verifiedBusinessActionLabels: [], verifiedBusinessActionTargets: [] },
    );
    const mutationAudit = mutationAuditResult.value;
    primaryTaskFlows.push(...mutationAudit.primaryTaskFlows);
    // Beside the mutation audit's, because they are the same kind of receipt for the same
    // kind of control -- the navigation loop just happens to be where the ones no
    // mutation View claims are reachable from. `?? []` because the fallback value
    // `collectAuditWithBudget` returns on a timeout does not carry the field.
    primaryTaskFlows.push(...(navigationAudit.primaryTaskFlows ?? []));
    const formProjectionFailures = mutationAudit.failures;
    const mapAudit = await collectAuditWithBudget('contract-maps', () => inspectContractMaps(page, targetUrl, expectations), []);
    const roleAudit = await collectAuditWithBudget(
      'contract-roles',
      () => inspectContractRoles(page, targetUrl, expectations, initialRole, navigationErrorState),
      [],
    );
    // Report-only -- see `readAccessLeakFinding`'s own comment for why this is not folded
    // into `roleSwitchFailures`/`BLOCKER_FIELDS` yet. Runs after `roleAudit` rather than
    // beside it so the two never fight over which role is active mid-check.
    const readAccessAudit = await collectAuditWithBudget(
      'contract-read-access',
      () => inspectContractReadAccess(page, targetUrl, expectations, initialRole, navigationErrorState),
      [],
    );
    // Report-only -- see `visual-floor-signal.mjs`'s own header for why this is not in
    // `BLOCKER_FIELDS`. No navigation of its own, so it runs against whatever route/role
    // the page already settled on for this pass.
    const visualFloorAudit = await collectAuditWithBudget('visual-floor', () => inspectVisualFloor(page), []);
    const contractMapFailures = mapAudit.value;
    const roleSwitchFailures = roleAudit.value;
    const readAccessFindings = readAccessAudit.value;
    const visualFloorFindings = visualFloorAudit.value;
    const isolatedAuditFailures = [
      searchAudit.failure,
      selectorAudit.failure,
      temporalAudit.failure,
      disclosureAudit.failure,
      navigationAuditResult.failure,
      mutationAuditResult.failure,
      mapAudit.failure,
      roleAudit.failure,
      readAccessAudit.failure,
    ].filter(Boolean);
    Object.assign(stepTimingsMs, {
      'search-bindings': searchAudit.durationMs,
      'result-selectors': selectorAudit.durationMs,
      'temporal-controls': temporalAudit.durationMs,
      'disclosure-controls': disclosureAudit.durationMs,
      'contract-navigation': navigationAuditResult.durationMs,
      'contract-mutations': mutationAuditResult.durationMs,
      'contract-maps': mapAudit.durationMs,
      'contract-roles': roleAudit.durationMs,
      'contract-read-access': readAccessAudit.durationMs,
    });
    for (const flow of flowPlans) {
      const flowStartedMs = Date.now();
      const flowResult = await executeFlow(page, targetUrl, flow, routeStateFailures);
      primaryTaskFlows.push(flowResult);
      audits.push(await inspectRenderedState(page, plan, viewportName, expectations));
      stepTimingsMs.flows = (stepTimingsMs.flows ?? 0) + (Date.now() - flowStartedMs);
      if (flow.visualEvidence === true && flowResult.status === 'passed') {
        const safeFlowId = String(flow.id).replace(/[^a-z0-9_-]+/giu, '-');
        const flowPath = `.manus/browser-qa-evidence/${viewportName}-${safeFlowId}.png`;
        const flowAbsolutePath = path.join(appRoot, flowPath);
        await mkdir(path.dirname(flowAbsolutePath), { recursive: true });
        const flowScreenshot = await captureViewport(page, flowAbsolutePath);
        flowArtifacts.push({ path: flowPath, sha256: sha256(flowScreenshot), kind: 'viewport-screenshot' });
      }
    }
    const audit = mergeRenderedAudits(audits);
    const verifiedBusinessActionLabels = [
      ...(navigationAudit.verifiedBusinessActionLabels ?? []),
      ...mutationAudit.verifiedBusinessActionLabels,
      ...primaryTaskFlows
      .filter(flow => flow.status === 'passed' && typeof flow.businessActionLabel === 'string')
      .map(flow => flow.businessActionLabel),
    ];
    const verifiedBusinessActionSet = new Set(verifiedBusinessActionLabels);
    const verifiedBusinessActionTargets = [
      ...(navigationAudit.verifiedBusinessActionTargets ?? []),
      ...mutationAudit.verifiedBusinessActionTargets,
      ...primaryTaskFlows
        .filter(flow => flow.status === 'passed' && typeof flow.businessActionTarget === 'string')
        .map(flow => flow.businessActionTarget),
    ];
    const verifiedBusinessActionTargetSet = new Set(verifiedBusinessActionTargets);
    const visibleBusinessActionTargets = [...new Set([
      ...audit.visibleBusinessActionTargets,
      ...navigationAudit.businessActionTargets,
    ])];
    const unverifiedBusinessActionLabels = audit.visibleBusinessActionLabels
      .filter(label => !verifiedBusinessActionSet.has(label));
    const unverifiedBusinessActionTargets = visibleBusinessActionTargets
      .filter(target => !verifiedBusinessActionTargetSet.has(target));
    const allBusinessActionSources = {
      ...(navigationAudit.businessActionSources ?? {}),
      ...(audit.businessActionSources ?? {}),
    };
    const unverifiedBusinessActionSources = Object.fromEntries(
      [...unverifiedBusinessActionTargets, ...unverifiedBusinessActionLabels]
        .filter(key => allBusinessActionSources[key])
        .map(key => [key, allBusinessActionSources[key]]),
    );
    const relativePath = `.manus/browser-qa-evidence/${viewportName}.png`;
    const absolutePath = path.join(appRoot, relativePath);
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await gotoSettled(page, targetUrl);
    if (initialRole) {
      // 口令门后的构建:身份是登录换来的,不是刷新出来的。这一步之前页面上是「未登录」,
      // 之后才是 `initialRole`,而紧接着那道等待读的正是这件事。
      if (evalDoorDeclared()) {
        await bindRoleWithoutSwitcher(
          page, initialRole, expectations.testPersonaTenantId ?? 'demo');
      }
      const activeRoleProjection = page.locator('[data-active-role]').first();
      if (await activeRoleProjection.count() > 0) {
        await selectAndWaitForRoleProjection(page, initialRole, { requireSwitcher: false });
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    const screenshot = await captureViewport(page, absolutePath);
    return {
      evidence: {
        completed: true,
        viewport: { width: viewport.width, height: viewport.height },
        serverErrors,
        consoleErrors,
        horizontalOverflow: audit.horizontalOverflow,
        hiddenCriticalControls: audit.hiddenCriticalControls,
        duplicateSemanticSections: audit.duplicateSemanticSections,
        chartFailures: audit.chartFailures,
        controlLayoutFailures: audit.controlLayoutFailures,
        inertActionFailures: audit.inertActionFailures,
        searchBindingFailures: searchAudit.value,
        disclosureFailures: disclosureAudit.value,
        identityFailures: [...new Set([...audit.identityFailures, ...roleSwitchFailures])],
        // Not in `BLOCKER_FIELDS` (`browser-qa-evidence.mjs`) -- report-only, see
        // `readAccessLeakFinding`'s own comment. Present unconditionally, even empty, the
        // same way the other evidence arrays are: an absent key here would read as "not
        // collected", and an empty array is the actual, correct result on a product with
        // no declared read restriction.
        readAccessFindings: [...new Set(readAccessFindings)]
          .filter(entry => !entry.startsWith('verified-read-refusal:')),
        // The receipt half of the same check, under a `verified` name so a consumer
        // counting findings does not count a correct refusal as one. A denied route that
        // renders its refusal is the *pass* case, and it had no way to say so before:
        // the check emitted nothing either way.
        verifiedReadRefusals: [...new Set(readAccessFindings)]
          .filter(entry => entry.startsWith('verified-read-refusal:')),
        // Not in `BLOCKER_FIELDS` -- report-only, see `visual-floor-signal.mjs`'s own
        // header. Present unconditionally, even empty, for the same reason
        // `readAccessFindings` is: an absent key reads as "not collected", and an empty
        // array is the real, correct result on a page that clears both floors.
        visualFloorFindings: [...new Set(visualFloorFindings)],
        inertActionFailures: audit.inertActionFailures,
        mapFailures: [...new Set([...audit.mapFailures, ...navigationAudit.mapFailures, ...contractMapFailures])],
        formProjectionFailures,
        pageHierarchyFailures: audit.pageHierarchyFailures,
        periodFailures: audit.periodFailures,
        unnamedInteractiveControls: audit.unnamedInteractiveControls,
        undersizedTouchTargets: audit.undersizedTouchTargets,
        visibleInertControls: audit.visibleInertControls,
        pointerInertControls: audit.pointerInertControls,
        unverifiedBusinessActionLabels: unverifiedBusinessActionLabels,
        unverifiedBusinessActionTargets: unverifiedBusinessActionTargets,
        // Only for the controls actually being reported. The full map is one entry per
        // visible command on every route, and none of the verified ones is a question
        // anybody is asking.
        ...(Object.keys(unverifiedBusinessActionSources).length > 0
          ? { businessActionSources: unverifiedBusinessActionSources }
          : {}),
        routeStateFailures: [...routeStateFailures, ...isolatedAuditFailures],
        primaryTaskFlows,
        verifiedNavigationViewIds: navigationAudit.verifiedNavigationViewIds,
        verifiedRoutePathsByView: navigationAudit.verifiedRoutePathsByView,
        verifiedBusinessActionLabels,
        verifiedBusinessActionTargets,
        images: plan[viewportName]?.images ?? [],
        stepTimingsMs: {
          ...stepTimingsMs,
          totalMs: Object.values(stepTimingsMs).reduce((sum, ms) => sum + ms, 0),
        },
        // Never silently absorbed: an audit type this round did not run because
        // `deadline` had already passed is reported by name, not folded into a lower
        // finding count that would read as a clean pass.
        ...(skippedByBudget.length > 0 ? { skippedByBudget } : {}),
        // A finer grain than the above: `contract-navigation`/`contract-mutations`
        // themselves ran (they are not in `skippedByBudget`), but the deadline was
        // reached partway through one's own per-View loop, so these specific Views
        // were never audited this round.
        ...(navigationAudit.skippedViewsByBudget?.length > 0
          ? { skippedNavigationViewsByBudget: navigationAudit.skippedViewsByBudget }
          : {}),
        ...(mutationAudit.skippedViewsByBudget?.length > 0
          ? { skippedMutationViewsByBudget: mutationAudit.skippedViewsByBudget }
          : {}),
      },
      artifacts: [
        ...flowArtifacts,
        { path: relativePath, sha256: sha256(screenshot), kind: 'viewport-screenshot' },
      ],
    };
  } finally {
    await context.close();
  }
}

function viewportFailed(viewport) {
  return viewport.consoleErrors.length > 0
    || viewport.horizontalOverflow
    || viewport.hiddenCriticalControls.length > 0
    || viewport.duplicateSemanticSections.length > 0
    || viewport.chartFailures.length > 0
    || viewport.controlLayoutFailures.length > 0
    || viewport.inertActionFailures.length > 0
    || viewport.searchBindingFailures.length > 0
    || viewport.disclosureFailures.length > 0
    || viewport.formProjectionFailures.length > 0
    || viewport.identityFailures.length > 0
    || viewport.inertActionFailures.length > 0
    || viewport.mapFailures.length > 0
    || viewport.pageHierarchyFailures.length > 0
    || viewport.periodFailures.length > 0
    || viewport.unnamedInteractiveControls.length > 0
    || viewport.undersizedTouchTargets.length > 0
    || viewport.visibleInertControls.length > 0
    || viewport.unverifiedBusinessActionLabels.length > 0
    || viewport.unverifiedBusinessActionTargets.length > 0
    || viewport.routeStateFailures.length > 0
    || viewport.primaryTaskFlows.some(flow => flow.status !== 'passed'
      || !Array.isArray(flow.steps)
      || flow.steps.length < 2
      || !TERMINAL_KINDS.has(flow.terminalKind)
      || typeof flow.terminalResult !== 'string'
      || flow.terminalResult.trim().length < 20);
}

// A dev server that exits mid-collection (an unhandled rejection in a route,
// an OOM kill, a `tsx watch` restart window) turns every later navigation into
// a bare `net::ERR_CONNECTION_REFUSED`, which the run then reported as the QA
// result: no viewport evidence, no cause, and nothing the model can repair
// (SOURCES.md: preview liveness during browser QA).
export function previewConnectionLost(message) {
  return /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE|ERR_SOCKET_NOT_CONNECTED|ECONNREFUSED|ECONNRESET|socket hang up/iu
    .test(String(message ?? ''));
}

// The workflow proves the preview serves this app's shell over HTTP from Node before
// collection starts, so a browser that still cannot reach the same loopback URL is
// being routed somewhere Node was not: a system proxy or PAC that does not bypass
// loopback, a VPN's SOCKS listener, or a firewall holding the connection open.
// `previewConnectionLost` does not match those codes, so they were rethrown raw, never
// carried a PREVIEW_ token, and reached the model as an ordinary QA failure to repair
// in app code -- which no app code can do.
export function previewUnreachableByBrowser(message) {
  return /ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_SOCKS_CONNECTION_FAILED|ERR_MANDATORY_PROXY_CONFIGURATION_FAILED|ERR_PROXY_AUTH_REQUESTED|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|ERR_TIMED_OUT/iu
    .test(String(message ?? ''));
}

// Restarts are short and recoverable; a crash is not. Retrying a bounded few
// times separates the two, and only the unrecoverable case reaches the model.
export function withPreviewNavigationRecovery(page, {
  attempts = 4,
  delayMs = 800,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  const navigate = page.goto.bind(page);
  const recovered = async (url, options) => {
    let lastMessage = '';
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await navigate(url, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Retrying a routing decision just repeats it; report it once, coded.
        if (previewUnreachableByBrowser(message)) {
          throw new Error(
            `PREVIEW_UNREACHABLE_FROM_BROWSER: the browser could not reach ${url} (${message.split(/\r?\n/u)[0].trim()}), `
            + 'though this workflow already fetched that URL over HTTP and got this app back. '
            + 'The app and its preview are fine; this machine routes the browser somewhere Node is not -- a proxy or PAC that does not bypass loopback, or a VPN. '
            + 'Exempt 127.0.0.1 from the proxy for this run; do not edit app code for it.',
          );
        }
        if (!previewConnectionLost(message)) throw error;
        lastMessage = message.split(/\r?\n/u)[0].trim();
        if (attempt < attempts) await sleep(delayMs * attempt);
      }
    }
    // Kept to one bounded line: the workflow truncates a collector exception to
    // its first 320 characters, and the repair guidance is added there.
    throw new Error(
      `PREVIEW_CONNECTION_LOST: ${url} stopped accepting connections during browser QA `
      + `after ${attempts} attempts over ${(delayMs * attempts * (attempts - 1) / 2000).toFixed(1)}s (${lastMessage}). `
      + "The app's dev server exited mid-collection; .manus/preview.log holds what it printed.",
    );
  };
  try {
    Object.defineProperty(page, 'goto', { value: recovered, configurable: true, writable: true });
  } catch {
    // A page that refuses the override still collects; it just reports the
    // first refused navigation instead of riding out a restart window.
  }
  return page;
}

export function browserLaunchOptions({ executablePath = process.env.MANUS_BROWSER_EXECUTABLE_PATH } = {}) {
  return executablePath ? { headless: true, executablePath } : { headless: true };
}

export function validateBrowserQaPlan(plan) {
  if (!plan.operationMode) plan.operationMode = 'create';
  const problems = [];
  for (const viewport of ['desktop', 'mobile']) {
    if (plan?.[viewport]?.scopeStatus !== undefined) {
      if (viewport === 'desktop') {
        problems.push('desktop collection cannot be deferred');
      } else if (!viewportDeferred(plan, viewport)) {
        problems.push(
          `${viewport} deferral requires scopeStatus 'user-deferred' and a concrete scopeReason`,
        );
      } else {
        continue;
      }
    }
    const flows = plan?.[viewport]?.primaryTaskFlows;
    const legacyFlows = plan?.[viewport]?.flows;
    if (Array.isArray(legacyFlows)) {
      problems.push(`${viewport}.flows is unsupported; rename it to primaryTaskFlows`);
      for (const [index, flow] of legacyFlows.entries()) {
        if (!TERMINAL_KINDS.has(flow?.terminal?.kind) || typeof flow?.terminal?.selector !== 'string') {
          problems.push(`${viewport}.flows[${index}] terminal requires kind and selector`);
        }
      }
    }
    if (flows === undefined) {
      problems.push(`${viewport}.primaryTaskFlows is required; use [] when contract-derived audits are sufficient`);
      continue;
    }
    if (!Array.isArray(flows)) problems.push(`${viewport}.primaryTaskFlows must be an array`);
    if (!Array.isArray(flows)) continue;
    for (const [index, flow] of flows.entries()) {
      if (!Array.isArray(flow?.steps) || flow.steps.length < 2) {
        problems.push(`${viewport}.primaryTaskFlows[${index}] requires 2+ steps`);
      }
      if (!TERMINAL_KINDS.has(flow?.terminal?.kind) || typeof flow?.terminal?.selector !== 'string') {
        problems.push(`${viewport}.primaryTaskFlows[${index}] terminal requires kind and selector`);
      }
    }
  }
  if (!plan?.visualReview || typeof plan.visualReview !== 'object') {
    problems.push('visualReview is required');
  }
  if (problems.length > 0) {
    throw new Error(`BROWSER_QA_PLAN_INVALID: ${problems.join('; ')}`);
  }
  return plan;
}

export async function collectBrowserQaEvidence({ appRoot, targetUrl, plan }) {
  validateBrowserQaPlan(plan);
  const resolvedAppRoot = path.resolve(appRoot);
  const cacheKey = await browserQaCacheKey({ appRoot: resolvedAppRoot, targetUrl, plan });
  const cachedKey = await readJsonIfExists(path.join(resolvedAppRoot, '.manus/browser-qa-cache.json'));
  const cachedObservation = await readJsonIfExists(path.join(resolvedAppRoot, '.manus/browser-observation.json'));
  if (cachedObservation && JSON.stringify(cachedKey) === JSON.stringify(cacheKey)) {
    return { ...cachedObservation, replayed: false };
  }
  // Incremental rerun (SOURCES.md): recorded evidence is history. When only
  // page-family-owned files changed and every recorded failure is view-
  // attributable, rerun just those views and merge the rest from the cached
  // observation; anything else widens to a full collection.
  const fullExpectations = await loadContractExpectations(appRoot);
  const knownViewIds = fullExpectations.navigation.map(item => item.viewId);
  const ledgerPath = path.join(resolvedAppRoot, '.manus/browser-qa-ledger.json');
  const ownership = await familyOwnership(resolvedAppRoot, knownViewIds).catch(() => null);
  const decision = incrementalBrowserQaDecision({
    cachedObservation,
    ledger: await readJsonIfExists(ledgerPath),
    currentOwnership: ownership,
    currentContext: {
      policyVersion: BROWSER_QA_POLICY_VERSION,
      collectorDigest: cacheKey.collectorDigest,
      targetUrl: targetIdentity(targetUrl),
      collectionPlanDigest: collectionPlanDigest(plan),
    },
    knownViewIds,
  });
  const incremental = decision.mode === 'affected-only';
  // A viewport the decision could not attribute reuses nothing, so it is held to the
  // whole contract even on a round the other viewport is running scoped.
  const fullViewports = new Set(decision.fullViewports ?? []);
  const scopedExpectations = incremental
    ? sliceContractExpectations(fullExpectations, decision.scopeViewIds)
    : fullExpectations;
  let mobileScopedAnyway = false;
  const expectationsFor = viewportName => (
    (incremental && !fullViewports.has(viewportName))
      || (viewportName === 'mobile' && mobileScopedAnyway)
      ? scopedExpectations
      : fullExpectations);
  const cachedViewportArtifacts = viewportName => (cachedObservation?.provenance?.artifacts ?? [])
    .filter(artifact => String(artifact?.path ?? '').includes(`/${viewportName}`));
  // Fail fast when the target is not serving this app: auditing a stale or
  // foreign server produces pure cascade noise (404s, missing role
  // projections, audit timeouts) that reads like product defects
  // (SOURCES.md: preview target identity).
  let rootResponse;
  try {
    rootResponse = await fetch(targetUrl, { redirect: 'follow' });
  } catch (error) {
    throw new Error(
      `PREVIEW_UNSERVICEABLE: ${targetUrl} did not answer (${String(error?.cause?.code ?? error?.message ?? error)}). `
      + 'The preview this URL belonged to has stopped. Rerun complete-release so a fresh preview is started; do not retry this URL.',
    );
  }
  const rootBody = await rootResponse.text().catch(() => '');
  if (!previewRootServiceable({ status: rootResponse.status, body: rootBody })) {
    throw new Error(
      `PREVIEW_UNSERVICEABLE: ${targetUrl} answered HTTP ${rootResponse.status} without this app's client shell. `
      + 'The port is answered by a stale detached preview or a foreign process, or the client is not being served. '
      + 'Stop stale preview processes for this workspace and rerun complete-release; do not audit or retry this URL.',
    );
  }
  const runtime = await browserRuntimePreflight();
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch(browserLaunchOptions({
    executablePath: runtime.executablePath,
  }));
  // Opt-in only: `plan.totalBudgetMs` is unset by default, so `deadline` stays `null`
  // and every existing caller's behavior is unchanged. When a caller does set it, the
  // clock starts once here and is shared across both viewports -- mobile inherits
  // whatever desktop left, not its own fresh budget -- see `collectViewport`'s own
  // comment for what this deadline does and, as importantly, what it deliberately does
  // not reach into.
  const deadline = Number.isFinite(plan.totalBudgetMs) && plan.totalBudgetMs > 0
    ? Date.now() + plan.totalBudgetMs
    : null;
  try {
    const desktop = await collectViewport({
      browser, targetUrl, plan, viewportName: 'desktop', appRoot, expectations: expectationsFor('desktop'), deadline,
    });
    const mobileDeferred = viewportDeferred(plan, 'mobile');
    const desktopFailed = viewportFailed(desktop.evidence);
    // The second viewport costs half the pass, and paying for it while the first one is
    // still red buys nothing.
    //
    // Measured over one run's eleven collections. Mobile is not low-value: 8 of its
    // findings were things desktop never reported -- undersized touch targets, four views
    // with no reachable navigation behind the mobile drawer, the collapsed nav's leaf
    // count. So this defers mobile, it does not drop it. What it removes is re-collecting
    // those 8 on each of the nine consecutive rounds whose desktop was failing, during
    // which that run ignored them and worked desktop-first anyway: rounds 2 through 6
    // reported the same six mobile problems, unchanged, while it chased a desktop one.
    //
    // Nine of the eleven rounds had desktop failures, so nine would run one viewport
    // instead of two. Mobile is collected the moment desktop comes back clean -- on that
    // run, the round that carried the mobile-only create failure -- not at some later
    // release step. It is not a flag and not a mode: a round that fails costs one
    // viewport, a round that passes costs two, and `passed` therefore always means both.
    // There is no way to reach a green verdict without mobile, which is exactly the
    // property a flag would have given away.
    // Deferral was priced against a mobile pass that was always full -- half the round,
    // paid nine times out of eleven to re-report six findings the run was ignoring while
    // it worked desktop-first. That price is gone on an incremental round: mobile reruns
    // the same handful of views desktop just did, so collecting it costs a handful of
    // routes instead of half the pass, and the run stops learning about its touch
    // targets and its drawer navigation only after desktop finally goes green.
    //
    // So the deferral now applies to the rounds it was measured on -- full collections --
    // and an incremental round collects both viewports.
    const mobilePending = !mobileDeferred
      && plan.deferMobileUntilDesktopPasses !== false
      && !incremental
      && desktopFailed;
    // Scoped mobile with no cache behind it audited a handful of routes and nothing
    // else, which is findings without coverage. Reported in full -- they are real -- and
    // marked so the observation can never be released on them: `MOBILE_PENDING_STATUS`
    // is what both the release check and the next incremental decision read, and both
    // answers ("not collected yet", "reuse nothing") stay true.
    const mobilePartial = incremental
      && !mobileDeferred
      && !mobilePending
      && desktopFailed
      && fullViewports.has('mobile');
    mobileScopedAnyway = mobilePartial;
    const mobile = mobileDeferred || mobilePending
      ? {
        evidence: {
          scopeStatus: mobileDeferred ? 'user-deferred' : MOBILE_PENDING_STATUS,
          scopeReason: mobileDeferred
            ? plan.mobile.scopeReason
            : 'desktop failed on this round; mobile is collected once desktop is clean',
          completed: false,
          serverErrors: [],
          consoleErrors: [],
          horizontalOverflow: false,
          images: [],
        },
        artifacts: [],
      }
      : await (async () => {
        const collected = await collectViewport({
          browser, targetUrl, plan, viewportName: 'mobile', appRoot, expectations: expectationsFor('mobile'), deadline,
        });
        if (!mobilePartial) return collected;
        return {
          ...collected,
          evidence: {
            ...collected.evidence,
            scopeStatus: MOBILE_PENDING_STATUS,
            scopeReason: `collected over the ${decision.scopeViewIds.length} route(s) this round `
              + 'reran; the rest of mobile is collected on the round desktop comes back clean',
          },
        };
      })();
    if (incremental) {
      desktop.evidence = mergeViewportEvidence({
        cached: cachedObservation.desktop,
        fresh: desktop.evidence,
        scopeViewIds: decision.scopeViewIds,
        knownViewIds,
      });
      desktop.artifacts = mergeViewportArtifacts(cachedViewportArtifacts('desktop'), desktop.artifacts);
      // Not when mobile ran full: it audited the whole contract, so there is nothing
      // for the cache to fill in and a merge would only fold in a stale round.
      if (!mobileDeferred && !mobilePending && !fullViewports.has('mobile')) {
        mobile.evidence = mergeViewportEvidence({
          cached: cachedObservation.mobile,
          fresh: mobile.evidence,
          scopeViewIds: decision.scopeViewIds,
          knownViewIds,
        });
        mobile.artifacts = mergeViewportArtifacts(cachedViewportArtifacts('mobile'), mobile.artifacts);
      }
    }
    const failed = desktopFailed
      || (!mobileDeferred && !mobilePending && viewportFailed(mobile.evidence));
    const observation = {
      schemaVersion: 2,
      operationMode: plan.operationMode,
      status: failed ? 'failed' : 'passed',
      score: plan.score,
      failures: failed ? ['automated browser QA found release blockers'] : [],
      consoleErrors: [...desktop.evidence.consoleErrors, ...mobile.evidence.consoleErrors],
      horizontalOverflow: desktop.evidence.horizontalOverflow || mobile.evidence.horizontalOverflow,
      desktop: desktop.evidence,
      mobile: mobile.evidence,
      qualityGates: plan.qualityGates ?? {},
      featureStatuses: plan.featureStatuses ?? [],
      visualReview: plan.visualReview,
      images: [...desktop.evidence.images, ...mobile.evidence.images],
      changeContract: plan.changeContract,
      regression: plan.regression,
      // Observability for evidence reuse: how much of this observation came
      // from live collection versus recorded history.
      collection: incremental
        ? {
            mode: 'affected-only',
            scopeViewIds: decision.scopeViewIds,
            reusedViewIds: knownViewIds.filter(viewId => !decision.scopeViewIds.includes(viewId)),
            ...(fullViewports.size > 0 ? { fullViewports: [...fullViewports] } : {}),
          }
        : { mode: 'full', reason: decision.reason ?? 'full-collection' },
      provenance: {
        collector: 'manus-playwright-collector',
        collectorVersion: BROWSER_QA_POLICY_VERSION,
        targetUrl,
        capturedAt: new Date().toISOString(),
        artifacts: [...desktop.artifacts, ...mobile.artifacts],
      },
    };
    observation.provenance.observationDigest = sha256(JSON.stringify(stable(observation)));
    const manusRoot = path.join(resolvedAppRoot, '.manus');
    await mkdir(manusRoot, { recursive: true });
    await writeFile(
      path.join(manusRoot, 'browser-observation.json'),
      `${JSON.stringify(observation, null, 2)}\n`,
    );
    await writeFile(
      path.join(manusRoot, 'browser-qa-cache.json'),
      `${JSON.stringify(cacheKey, null, 2)}\n`,
    );
    if (ownership) {
      await writeFile(
        path.join(manusRoot, 'browser-qa-ledger.json'),
        `${JSON.stringify({
          schemaVersion: 1,
          policyVersion: BROWSER_QA_POLICY_VERSION,
          collectorDigest: cacheKey.collectorDigest,
          targetUrl: targetIdentity(targetUrl),
          collectionPlanDigest: collectionPlanDigest(plan),
          sharedDigest: ownership.sharedDigest,
          familyDigests: ownership.familyDigests,
          viewsByFamily: ownership.viewsByFamily,
          capturedAt: observation.provenance.capturedAt,
        }, null, 2)}\n`,
      );
    }
    return observation;
  } finally {
    await browser.close();
  }
}

async function main() {
  const [appRootArg, targetUrl, planPath, outputPath] = process.argv.slice(2);
  if (!appRootArg || !targetUrl || !planPath) {
    throw new Error('Usage: browser-qa-collector.mjs <app-root> <target-url> <plan.json> [observation.json]');
  }
  const appRoot = path.resolve(appRootArg);
  const plan = JSON.parse(await readFile(path.resolve(planPath), 'utf8'));
  const observation = await collectBrowserQaEvidence({ appRoot, targetUrl, plan });
  const resolvedOutput = path.resolve(outputPath ?? path.join(appRoot, '.manus/browser-observation.json'));
  await mkdir(path.dirname(resolvedOutput), { recursive: true });
  await writeFile(resolvedOutput, `${JSON.stringify(observation, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ status: observation.status, outputPath: resolvedOutput }, null, 2)}\n`);
  if (observation.status !== 'passed') process.exitCode = 1;
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
