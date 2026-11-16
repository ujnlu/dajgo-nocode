#!/usr/bin/env node
// Real business flows against a running preview, with receipts.
//
// `bench/rubric.mjs`'s behaviour dimension reads forge's own
// `.manus/browser-observation.json`, which is the right primary source and is not
// sufficient on its own for an acceptance run: it reports *its* flows, chosen by its
// own dispatcher, and a run where it happened to walk two reads and no mutation
// reports the same "no findings" a run that mutated everything cleanly reports. The
// rubric already refuses to read that as a pass (it demands `verified*` receipts) but
// it cannot ask for a *specific* flow.
//
// So this file names the flows an acceptance owner actually has to see and walks them
// itself, per role, writing what it typed and what it then read back:
//
//   create      — count rows, open the create dialog, fill every required control,
//                 submit, count rows again, and find the typed marker on the page.
//   update      — open a record, change a text field to a fresh marker, save, read it
//                 back out of the list.
//   lifecycle   — read the state field, click a declared transition/custom command,
//                 read the state field again and require it to have moved.
//   relation    — a relation control must offer real options with human labels, and
//                 the chosen label — not its id — must be what the surface shows after.
//   refusal     — navigate *directly* to a denied View's path as a low-privilege role
//                 and require `[data-read-denied]`, not an empty table.
//
// Every flow returns `pass`, `fail`, or `n/a` with the reason. `n/a` is not a quiet
// pass: a contract that grants no role a create permission on any listed entity has
// nothing to walk, and saying so is different from walking it successfully. The
// summary counts the three separately and the caller decides.
//
// Two rules carried over from the collector, both learned expensively:
//   * A marker is asserted on a *specific* element, never `page.locator(sel).first()`
//     across the whole document — a multi-match selector produces a confident wrong
//     number (`browser-script-selector-measures-wrong-element`).
//   * A check must be able to go red. Each assertion here reads a value that differs
//     between the working and broken case; "the click did not throw" is not a receipt.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { relationFieldsOf } from '../packages/forge/scripts/actor-subject.mjs';
import { clickableCommands } from './flow-commands.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COLLECTOR = path.resolve(HERE, '../packages/shared/scripts/browser-qa-collector.mjs');

// Imported from the collector, never restated here, for the reason `bench/shots.mjs`
// gives beside its own import of `FOLD_WORK_SELECTOR`: a restated predicate drifts from
// the thing it claims to measure, and silently.
//
// This file restated both of these from memory and both were wrong, in the direction
// that costs the most -- a green-looking run that walked nothing:
//
//   * the record entry was `[data-action="select"]` alone. The template moved that
//     marker to `data-record-detail-target` on purpose (see `record-table.tsx`), so
//     `update` and `lifecycle` reported "no record entry" on every app, for every role,
//     since the move. Neither flow has actually been walked in that time.
//   * the refusal was `[data-read-denied]` alone, which is `ReadGate`'s entity-level
//     marker. A whole View a role may not open renders `RouteDenied` with
//     `data-route-denied`, so an app refusing exactly as the PRD asks was recorded as
//     "the surface is empty rather than refused".
let RECORD_ENTRY_SELECTOR, READ_REFUSAL_SELECTOR, UPDATE_ENTRY_SELECTOR;
let activateContractRole, loadContractEvalCredentials;

const now = () => process.hrtime.bigint();
const msSince = start => Number(now() - start) / 1e6;

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function loadPlaywright() {
  try {
    return await import('playwright-core');
  } catch {
    const require_ = createRequire(import.meta.url);
    return require_(path.resolve(HERE, '../packages/shared/node_modules/playwright-core'));
  }
}

// `client/src/contract.ts` is `export const CONTRACT = { ... } as const;` — JSON in
// every respect except the two ends. Read from the generated app rather than from the
// payload: the payload is what was asked for, the contract is what was built, and a
// flow planned off the first can name a View the second never compiled.
async function readContract(appRoot) {
  const source = await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8');
  const start = source.indexOf('= {');
  const end = source.indexOf('\n} as const;');
  if (start === -1 || end === -1) throw new Error('contract.ts is not the shape this parser knows');
  return JSON.parse(source.slice(start + 2, end + 2));
}

// --- planning ---------------------------------------------------------------
// Which role to walk which flow as. Driven off the contract's own permission map, so
// a payload that splits create and update across two roles gets two roles walked
// rather than one false negative (`mutation-audit-single-role-fixed`).
// `entityPermissions`, not `entities` — the compiled contract renames it, and the
// payload's own key is the one that does not survive compilation. Reading the payload's
// spelling here returned `{}` for every role, which planned zero flows and reported a
// clean run; `absence-of-evidence-false-green` is exactly that shape.
function permissionsFor(contract, roleId) {
  const role = contract.roles.find(candidate => candidate.id === roleId);
  return role?.entityPermissions ?? {};
}

const LIST_TYPES = new Set(['EntityList', 'Gallery', 'Board', 'Table', 'Kanban', 'Calendar']);

// A create surface is not always a records surface. `EntityForm` is the archetype a
// contract gives a create-only audience — the public 「提交申请」 page — and leaving it
// out of the candidate set is what made this file walk `create` on the wrong page:
// measured on `mixed-furniture`, `visitor` and `customer` both hold
// `QuoteRequest {create: true}`, both reach `request-quote` (an `EntityForm` the
// contract's navigation grants to every role, rendering ten `[data-qa-field]`s and a
// create control), and both were walked against `quote-pipeline` instead — a Board the
// same contract's navigation grants only to `consultant` and `manager`. The receipt
// read "no [data-business-action=\"create\"] control on a view whose contract grants
// create", which is true of that page and says nothing about the product: the role
// cannot open it, and `ViewRenderer` correctly answers `data-route-denied`.
const CREATE_TYPES = new Set([...LIST_TYPES, 'EntityForm']);

// `view.entities` is an array and `view.entity` does not exist on a compiled view.
// Three separate scope-pruning files shipped the singular-only read before
// (`entity-scoping-bug-duplicated-3-files`); this reads the array and keeps the first.
const entityOf = view => (Array.isArray(view.entities) ? view.entities[0] : view.entity) ?? null;

function listViews(contract, types = LIST_TYPES) {
  return contract.views
    .filter(view => types.has(view.archetype ?? view.type) && entityOf(view))
    .map(view => ({ ...view, entity: entityOf(view) }));
}

// Whether this role can open this View at all — the same two rules `viewReachableBy` in
// the template's ViewNav.tsx applies, because the page under test answers with
// `data-route-denied` when they say no and no flow can walk a refusal.
//
// Asking only "does the contract grant the verb" plans a flow against a page the role
// is not allowed to see, and the failure it then reports is indistinguishable from a
// missing control (`absence-of-evidence-false-green` in the other direction: evidence
// of absence that is really absence of access). Both halves are needed — a navigation
// entry that names roles is authoritative, and beyond that a role with an
// `entityPermissions` map reaches a View only when it holds some grant on one of that
// View's entities.
function reachableBy(contract, roleId, view) {
  const entry = contract.navigation?.find(candidate => candidate.view === view.id);
  const entryRoles = entry?.roles;
  if (entryRoles && entryRoles.length > 0 && !entryRoles.includes(roleId)) return false;
  const permissions = permissionsFor(contract, roleId);
  if (Object.keys(permissions).length === 0) return true;
  const entities = Array.isArray(view.entities) ? view.entities : [view.entity].filter(Boolean);
  if (entities.length === 0) return true;
  const granted = grant => grant === true || (typeof grant === 'string' && grant.trim() !== '');
  return entities.some(entity => {
    const grants = permissions[entity];
    return grants ? ['read', 'create', 'update', 'delete'].some(verb => granted(grants[verb])) : false;
  });
}

// A role can walk `verb` on `view` when the contract grants it on the view's entity
// *and* the view itself declares the verb. Both halves are required: `EntityListView`
// renders the create button only when `permissions.canCreate && view.actions.includes`.
function canDo(contract, roleId, view, verb) {
  const perms = permissionsFor(contract, roleId)[view.entity];
  if (!perms) return false;
  const granted = verb === 'create' ? perms.create : verb === 'update' ? perms.update : perms.read;
  if (!granted) return false;
  if (!reachableBy(contract, roleId, view)) return false;
  if (verb === 'read') return true;
  return (view.actions ?? []).includes(verb);
}

// --- browser helpers ---------------------------------------------------------
async function switchRole(page, roleId) {
  // Role activation is shared with the strict browser collector. It knows both identity
  // models the templates support: an open demo switcher and a server-issued evaluation
  // session. Keeping a second, UI-only implementation here made the first protected-role
  // login work and every subsequent switch fail, because the current-identity badge was
  // mistaken for a menu containing every role.
  if (activateContractRole) {
    const activated = await activateContractRole(page, roleId);
    const active = await page.locator('[data-active-role]').first()
      .getAttribute('data-active-role').catch(() => null);
    return {
      switched: activated && active === roleId,
      active,
      via: 'contract-role-activation',
      ...(!activated || active !== roleId
        ? { why: `contract role activation did not activate ${roleId}` }
        : {}),
    };
  }
  return { switched: false, why: 'contract role activator was not loaded' };
}

async function gotoView(page, base, view) {
  const target = new URL(view.path ?? `/${view.id}`, base).toString();
  await page.goto(target, { waitUntil: 'networkidle', timeout: 30_000 });
  await page.waitForTimeout(500);
  return target;
}

const countRows = page => page.locator('[data-record-id]').count();

// The surface an *opened* record's commands live on. Everything a record dialog offers —
// the update entry, a declared transition, the state field it writes — also exists on
// every row still rendered behind the modal, so an unscoped `.first()`/`.last()` reads
// or clicks one of those instead. Clicking one is loud (the dialog intercepts the
// pointer and Playwright times out after 8s); *reading* one is silent, and that is the
// worse half: `stateBefore`/`stateAfter` taken page-wide are the first card's status,
// not the opened record's, so a transition that worked can read as "did not move" and a
// transition that did nothing can read as a pass if some other row happened to differ.
// Falls back to the page when no dialog is open, which is how a detail *route* behaves.
async function openRecordScope(page) {
  const dialog = page.locator('[data-record-detail]').last();
  return await dialog.isVisible().catch(() => false) ? dialog : page;
}

// Fill one control. Returns what was typed so the caller can read it back, and the
// label of a relation choice so the caller can assert the surface shows the label
// rather than the id it was keyed by.
// A Radix `Select`/`Popover` list only exists in the DOM while it is open, so the popper
// wrapper is the one honest handle on "a layer is above the dialog". Both constants are
// used by `fillControl` and by `submitForm`, which need the same answer for opposite
// reasons -- one to click inside the layer, one to refuse to click while it is there.
const OPEN_LAYER = '[data-radix-popper-content-wrapper]';
const OPEN_OPTION = `${OPEN_LAYER} [role="option"]`;

// Close whatever is stacked above the dialog and report how many closed. Bounded: an
// Escape that does not shrink the stack is an unclosable layer, and looping on it would
// hang the driver rather than fail it.
async function dismissLayers(page, limit = 3) {
  let closed = 0;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const open = await page.locator(OPEN_LAYER).count();
    if (open === 0) break;
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
    if (await page.locator(OPEN_LAYER).count() >= open) break;
    closed += 1;
  }
  return closed;
}

async function fillControl(page, form, fieldName, marker) {
  const control = form.locator(`[data-qa-field="${fieldName}"]`).first();
  if (await control.count() === 0) {
    // Two relation fields carry no control on purpose, and both used to read here as
    // `no control` — the same words this function says about a field the form forgot.
    // A bound relation is answered by the server from the acting record, so there is
    // nothing to operate; an unavailable one says why it is empty instead of rendering a
    // dead disabled box. Neither is fillable and only one of them is a defect, so they
    // are reported apart.
    const bound = form.locator(`[data-relation-bound="${fieldName}"]`).first();
    if (await bound.count() > 0) {
      const label = (await bound.innerText()).trim();
      return { field: fieldName, filled: true, kind: 'bound', chosen: label, boundLabel: label };
    }
    const unavailable = form.locator(`[data-relation-unavailable="${fieldName}"]`).first();
    if (await unavailable.count() > 0) {
      return {
        field: fieldName,
        filled: false,
        kind: 'unavailable',
        reason: (await unavailable.getAttribute('data-relation-reason')) ?? 'empty',
        why: (await unavailable.innerText()).trim(),
        optionCount: 0,
      };
    }
    return { field: fieldName, filled: false, why: 'no control' };
  }
  const tag = await control.evaluate(node => node.tagName.toLowerCase());
  const role = await control.getAttribute('role');
  const type = await control.getAttribute('type');

  // Radix `Select` renders a button trigger; its options live in a portal, so they are
  // located on `page`, never inside `form`.
  //
  // Scoped to the *open popper*, not to `page`. A bare `[role="option"]` is a
  // multi-match selector here and it produced a plausible, confidently-held, wrong
  // element: measured on the generated bean console, four `[role="option"]` nodes are
  // in the document with **no** select open at all (`offsetParent === null`, zero
  // client rects) because a closed Radix `Select` keeps its items mounted. So `.first()`
  // resolved to a hidden option, the click waited for a visibility that never came, and
  // the thrown timeout left the popper open -- after which the dialog overlay
  // intercepted the submit click, which is what this looked like from the outside. The
  // popper wrapper is the only node that exists solely while the list is open.
  if (tag === 'button' || role === 'combobox') {
    await control.click({ timeout: 5000 });
    const options = page.locator(OPEN_OPTION);
    await options.first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    const total = await options.count();
    if (total === 0) {
      await dismissLayers(page);
      return { field: fieldName, filled: false, why: 'select offered no options', optionCount: 0 };
    }
    const labels = [];
    for (let index = 0; index < Math.min(total, 8); index += 1) {
      labels.push((await options.nth(index).innerText()).trim());
    }
    const chosen = labels[0];
    await options.first().click({ timeout: 5000 });
    await page.waitForTimeout(200);
    // Choosing an option closes the popper; if it somehow did not, say so rather than
    // carrying an open layer into the submit.
    await dismissLayers(page);
    return { field: fieldName, filled: true, kind: 'select', chosen, optionCount: total, options: labels };
  }
  if (type === 'checkbox' || role === 'checkbox') {
    await control.click({ timeout: 5000 });
    return { field: fieldName, filled: true, kind: 'checkbox', chosen: 'true' };
  }
  if (type === 'number') {
    await control.fill('7', { timeout: 5000 });
    return { field: fieldName, filled: true, kind: 'number', chosen: '7' };
  }
  if (type === 'date' || type === 'datetime-local') {
    const value = type === 'date' ? '2026-09-01' : '2026-09-01T10:00';
    await control.fill(value, { timeout: 5000 });
    return { field: fieldName, filled: true, kind: type, chosen: value };
  }
  if (type === 'email') {
    const value = `qa-${marker}@example.com`;
    await control.fill(value, { timeout: 5000 });
    return { field: fieldName, filled: true, kind: 'email', chosen: value };
  }
  const value = `QA-${marker}`;
  await control.fill(value, { timeout: 5000 });
  return { field: fieldName, filled: true, kind: tag, chosen: value };
}

// Every enabled control in the open form, in DOM order. Filling only the *required*
// ones is what a person would do and it is not what this should do: a create that
// leaves an optional relation blank cannot then check relation integrity, and the
// blank column is exactly the defect `fixture-value-quality-gate` is about.
async function fillForm(page, form, marker, limit = 12) {
  const names = await form.evaluate(node => [...node.querySelectorAll('[data-qa-field]')]
    .filter(el => !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true')
    .map(el => el.getAttribute('data-qa-field')));
  const filled = [];
  for (const name of [...new Set(names)].slice(0, limit)) {
    try {
      filled.push(await fillControl(page, form, name, marker));
    } catch (error) {
      filled.push({ field: name, filled: false, why: String(error?.message ?? error).slice(0, 120) });
      // One control that threw must not cost the whole form: whatever layer it left
      // open would intercept the submit and the failure would be reported against the
      // submit button instead of against this field.
      await dismissLayers(page);
    }
  }
  return filled;
}

async function submitForm(page, form, mode) {
  const submit = form.locator(`button[type="submit"][data-business-action="${mode}"]`).first();
  if (await submit.count() === 0) return { submitted: false, why: `no ${mode} submit button in the form` };
  // Nothing may sit above the dialog when its own submit is clicked. Left implicit, an
  // open popper turns every field-filling bug into an indistinguishable "submit button
  // was intercepted" -- the diagnosis lands on the template instead of on the driver.
  const layers = await dismissLayers(page);
  // A standalone EntityForm is the page; it cannot disappear on success. Its submit
  // awaits the server mutation and only then renders a role=status receipt, so that
  // receipt is the equivalent of a dialog's disappearance. Requiring every form to
  // detach turned each successful public quote submission into "the form stayed open"
  // the moment EntityForm became a create-flow candidate.
  const standalone = await form.evaluate(node => node.closest('[role="dialog"]') === null);
  await submit.click({ timeout: 8000 });
  if (standalone) {
    const outcome = form.locator('[role="status"], [role="alert"]').first();
    const answered = await outcome.waitFor({ state: 'visible', timeout: 12_000 })
      .then(() => true, () => false);
    const role = answered ? await outcome.getAttribute('role') : null;
    const message = answered ? await outcome.innerText().catch(() => '') : '';
    if (role !== 'status') {
      return {
        submitted: false,
        why: answered ? 'the standalone form reported an error after submit' : 'the standalone form produced no submit receipt',
        formText: (message || await form.innerText().catch(() => '')).slice(-300),
        layersClosed: layers,
      };
    }
    await page.waitForTimeout(900);
    return { submitted: true, standalone: true, statusText: message.trim() };
  }
  // The dialog closes on success and stays open with a message on failure — so the
  // dialog's own disappearance is the first receipt, and its text is the diagnosis.
  const closed = await form.waitFor({ state: 'detached', timeout: 12_000 }).then(() => true, () => false);
  if (!closed) {
    const text = await form.innerText().catch(() => '');
    await page.keyboard.press('Escape').catch(() => {});
    return { submitted: false, why: 'the form stayed open after submit', formText: text.slice(-300), layersClosed: layers };
  }
  await page.waitForTimeout(900);
  return { submitted: true };
}

// --- flows -------------------------------------------------------------------
async function createFlow(page, base, contract, roleId, view, marker) {
  const started = now();
  const receipt = { flow: 'create', role: roleId, view: view.id, entity: view.entity };
  await gotoView(page, base, view);
  const before = await countRows(page);
  const trigger = page.locator('[data-business-action="create"]').first();
  if (await trigger.count() === 0) {
    return { ...receipt, status: 'fail', why: 'no [data-business-action="create"] control on a view whose contract grants create', before, ms: Math.round(msSince(started)) };
  }
  await trigger.click({ timeout: 8000 });
  const form = page.locator('[data-view="EntityForm"]').last();
  const opened = await form.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
  if (!opened) {
    return { ...receipt, status: 'fail', why: 'the create control did not open a form', before, ms: Math.round(msSince(started)) };
  }
  const filled = await fillForm(page, form, marker);
  const typed = filled.filter(entry => entry.filled).map(entry => entry.chosen);
  const submitted = await submitForm(page, form, 'create');
  if (!submitted.submitted) {
    return { ...receipt, status: 'fail', why: submitted.why, formText: submitted.formText, filled, before, ms: Math.round(msSince(started)) };
  }
  const after = await countRows(page);
  // A standalone submission page does not list records — for a create-only audience it
  // must not — so neither a growing row count nor the typed value remaining visible is
  // a valid receipt. `submitForm` only answers standalone success after the awaited
  // server mutation renders role=status; keep that direct receipt instead.
  if (submitted.standalone) {
    return {
      ...receipt,
      status: 'pass',
      before,
      after,
      submitReceipt: submitted.statusText,
      filled,
      ms: Math.round(msSince(started)),
    };
  }
  // The row count and the typed text are two different claims. A surface that
  // re-renders a stale query grows by one and shows nothing new; a surface that shows
  // the text without growing was never listing the record.
  const textMarker = typed.find(value => typeof value === 'string' && value.startsWith('QA-'));
  const visible = textMarker
    ? await page.locator(`text=${textMarker}`).count() > 0
    : null;
  const grew = after > before;
  const status = grew && visible !== false ? 'pass' : 'fail';
  return {
    ...receipt,
    status,
    before,
    after,
    typedMarker: textMarker ?? null,
    markerVisibleAfter: visible,
    filled,
    ...(status === 'fail'
      ? { why: !grew ? `row count did not grow (${before} -> ${after})` : 'the typed value is not on the surface after create' }
      : {}),
    ms: Math.round(msSince(started)),
  };
}

async function updateFlow(page, base, contract, roleId, view, marker) {
  const started = now();
  const receipt = { flow: 'update', role: roleId, view: view.id, entity: view.entity };
  await gotoView(page, base, view);
  if (await countRows(page) === 0) {
    return { ...receipt, status: 'n/a', why: 'no records on this surface to update', ms: Math.round(msSince(started)) };
  }
  // The row's own update entry, on the list, with no dialog open — which is where this
  // template puts it. `UPDATE_ENTRY_SELECTOR` is the collector's, so the two passes agree
  // about what an update entry *is*, and it already covers both authored shapes (the
  // marker on a wrapper and the marker on the button itself).
  //
  // This flow used to open the record first and look for the command inside it, which was
  // wrong twice over. The dialog carries no update command at all — measured on 我的订单 as
  // admin, it offers 确认付款/发货/退款/关闭 and nothing else, while every row behind it offers
  // 编辑 (9 matches page-wide) — so scoping the search to the dialog reported "offers no
  // update command" against an app whose records edit perfectly well. And searching
  // page-wide *with the dialog open*, `.last()` picked a row underneath the modal, which
  // Playwright refused to click for 8s ("<div role='dialog' ...> intercepts pointer
  // events") and the throw took the whole fifteen-flow run down with it. Not opening the
  // dialog removes both failures.
  let edit = page.locator(UPDATE_ENTRY_SELECTOR).first();
  if (await edit.count() === 0) {
    // A surface that offers the command only on the opened record still counts. It is
    // just not what this template does.
    const entry = page.locator(RECORD_ENTRY_SELECTOR).first();
    if (await entry.count() === 0) {
      return { ...receipt, status: 'fail', why: `no update entry, and no record entry matching ${RECORD_ENTRY_SELECTOR}`, ms: Math.round(msSince(started)) };
    }
    await entry.click({ timeout: 8000 });
    await page.waitForTimeout(700);
    edit = (await openRecordScope(page)).locator('[data-business-action="update"]').last();
    if (await edit.count() === 0) {
      await page.keyboard.press('Escape').catch(() => {});
      return { ...receipt, status: 'fail', why: 'neither the row nor the opened record offers an update command', ms: Math.round(msSince(started)) };
    }
  }
  await edit.click({ timeout: 8000 });
  const form = page.locator('[data-view="EntityForm"]').last();
  const opened = await form.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
  if (!opened) {
    await page.keyboard.press('Escape').catch(() => {});
    return { ...receipt, status: 'fail', why: 'the update command opened no form', ms: Math.round(msSince(started)) };
  }
  // One text control only. Rewriting every field is a create in disguise and makes the
  // read-back ambiguous about which write landed.
  const names = await form.evaluate(node => [...node.querySelectorAll('input[data-qa-field]')]
    .filter(el => !el.disabled && (el.type === 'text' || el.type === ''))
    .map(el => el.getAttribute('data-qa-field')));
  if (names.length === 0) {
    await page.keyboard.press('Escape').catch(() => {});
    return { ...receipt, status: 'n/a', why: 'the update form has no free-text control to change', ms: Math.round(msSince(started)) };
  }
  const field = names[0];
  const value = `QA-UPD-${marker}`;
  await form.locator(`[data-qa-field="${field}"]`).first().fill(value, { timeout: 5000 });
  const submitted = await submitForm(page, form, 'update');
  if (!submitted.submitted) {
    return { ...receipt, status: 'fail', field, why: submitted.why, formText: submitted.formText, ms: Math.round(msSince(started)) };
  }
  const visible = await page.locator(`text=${value}`).count() > 0;
  return {
    ...receipt,
    status: visible ? 'pass' : 'fail',
    field,
    wroteValue: value,
    visibleAfter: visible,
    ...(visible ? {} : { why: 'the updated value is not on the surface after save' }),
    ms: Math.round(msSince(started)),
  };
}

// The state machine, walked through the UI. `stateField` comes from the contract's own
// entity definition rather than from a guess at which column looks like a status —
// `view-action-default-status-field-false-positive` is what guessing costs.
// The tRPC procedures a record command writes through. One regex, because the flow
// asks two questions of it -- "did the server refuse this" and "has the write landed
// yet" -- and two spellings of that set is two chances for the receipt to be about a
// different request than the refusal check.
const MUTATION_CALL = /manusDomain\.(action|transition|update)/u;

// The verdict a lifecycle flow reports, as a function of what it managed to read.
//
// `moved` was `observed.length > 0 && stuck.length === 0`: some column was legible and
// none of the legible ones was unchanged. That passes a run which confirmed only part
// of what the command declares. A command bound to two `set_state` steps writes two
// columns, and a Detail surface rendering one of them produced
// `observed: [fulfilment], unverified: [billing], stuck: []` -- a pass, with `billing`
// never read on either side of the click. The receipt did say
// `unverifiedFields: ["billing"]`, and the summary counts the status, not the receipt.
//
// A field that could not be read is not a field that moved. So every watched column has
// to be legible on at least one side of the click and has to differ, or this is not a
// pass -- which is the rule the all-unreadable case was already held to, applied to the
// partial one it let through.
//
// Exported and pure so this is testable as the claim it is, rather than only reachable
// behind a browser.
export function lifecycleVerdict({ watched = [], before = {}, after = {}, refusals = [], error = null }) {
  const observed = watched.filter(field => before[field] !== null || after[field] !== null);
  const unverified = watched.filter(field => !observed.includes(field));
  const stuck = observed.filter(field => before[field] === after[field]);
  const shape = { observed, unverified, stuck };
  // A refusal fails the flow whatever the state field reads -- a product that offers a
  // command the server will not run is broken even if some other write moved the column.
  if (refusals.length > 0) {
    return { ...shape, status: 'fail', moved: false, why: null };
  }
  if (error) {
    return { ...shape, status: 'fail', moved: false, why: `the command could not be clicked: ${error}` };
  }
  if (watched.length === 0) {
    return {
      ...shape, status: 'n/a', moved: null,
      why: 'the entity declares no state field, so there is no lifecycle to walk here',
    };
  }
  if (unverified.length === 0 && stuck.length === 0) {
    return { ...shape, status: 'pass', moved: true, why: null };
  }
  const reasons = [];
  if (stuck.length > 0) {
    reasons.push(stuck.map(field => `${field} still reads "${String(before[field]).trim()}"`).join('; '));
  }
  if (unverified.length > 0) {
    reasons.push(`${unverified.join(', ')} ${unverified.length === 1 ? 'is' : 'are'} not echoed on `
      + `this surface, so ${unverified.length === 1 ? 'that move' : 'those moves'} cannot be confirmed`);
  }
  return { ...shape, status: 'fail', moved: false, why: `the command ran but ${reasons.join(', and ')}` };
}

async function lifecycleFlow(page, base, contract, roleId, view) {
  const started = now();
  const receipt = { flow: 'lifecycle', role: roleId, view: view.id, entity: view.entity };
  const entity = contract.entities.find(candidate => candidate.name === view.entity);
  // The entity's own lifecycle column, used when the command that runs declares no state
  // change of its own. `view.stateField` first because a board or a chart may drive a
  // different column than the entity's default.
  const declaredStateField = view.stateField ?? entity?.stateField ?? null;
  await gotoView(page, base, view);
  if (await countRows(page) === 0) {
    return { ...receipt, status: 'n/a', why: 'no records on this surface to transition', ms: Math.round(msSince(started)) };
  }
  const entry = page.locator(RECORD_ENTRY_SELECTOR).first();
  if (await entry.count() === 0) {
    return { ...receipt, status: 'fail', why: 'no record entry to open', ms: Math.round(msSince(started)) };
  }
  await entry.click({ timeout: 8000 });
  await page.waitForTimeout(700);
  // Any command that is not the three CRUD verbs: a declared transition or a custom
  // action. Read off the DOM, so a contract-declared action nothing rendered is a
  // failure of the product rather than an absence in the plan.
  const scope = await openRecordScope(page);
  const commandElements = await scope.locator('[data-business-action]').evaluateAll(nodes => nodes
    .filter(el => {
      const id = el.getAttribute('data-business-action');
      if (['create', 'update', 'delete', 'select'].includes(id)) return false;
      // A disabled transition is a visible explanation of this role's boundary, not a
      // command it can run. Picking it first makes Playwright wait the full action
      // timeout and calls the timeout a product failure, even when an enabled custom
      // command follows it. If every offered control is disabled this role has no
      // lifecycle flow to walk; another transition-capable role is planned separately.
      if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return false;
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    })
    .map(el => ({
      id: el.getAttribute('data-business-action'),
      // Every button of a state machine carries the same `data-business-action="transition"`
      // -- `lifecycle-stepper.tsx` emits the literal, and the destination is what tells
      // them apart. So a record offering 标记售罄 and 下架 has two elements matching the
      // id, and clicking `[data-business-action="transition"]` by id is a coin flip
      // between them. `browser-qa-collector.mjs` already resolves it destination-first
      // for this reason; this is the same order.
      to: el.getAttribute('data-transition-to'),
      label: el.textContent.trim().slice(0, 40),
      disabled: 'disabled' in el && el.disabled,
      ariaDisabled: el.getAttribute('aria-disabled'),
      visible: el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0,
    })));
  const commands = clickableCommands(commandElements);
  if (commands.length === 0) {
    await page.keyboard.press('Escape').catch(() => {});
    return { ...receipt, status: 'n/a', why: 'the opened record offers no transition or custom command', stateField: declaredStateField, ms: Math.round(msSince(started)) };
  }
  const command = commands[0];
  // The column this command actually moves, which is not always the entity's default.
  //
  // This read the entity's `stateField` and nothing else, and on a catalogue whose
  // `Product` carries both a `category` taxonomy and a `publishState` lifecycle it
  // watched the taxonomy: the run clicked Publish and reported `the command ran but
  // category still reads "Sofa"`. True, and about a column the command never touches.
  // `stateEffects` is what the contract now says the command does, so the flow watches
  // the columns the click is aimed at -- all of them. A command can be bound to two
  // workflows, or to one whose steps `set_state` twice, and the server runs every step:
  // watching only the first would pass a command that moved one column and left the
  // other where it was.
  const declaredCommand = (contract.actions ?? []).find(action => action.id === command.id);
  const declaredEffects = declaredCommand?.stateEffects ?? [];
  const watched = declaredEffects.length > 0
    ? [...new Set(declaredEffects.map(effect => effect.field).filter(Boolean))]
    : (declaredStateField ? [declaredStateField] : []);
  const stateField = watched[0] ?? null;
  const readStates = async where => {
    const reading = {};
    for (const field of watched) {
      reading[field] = await where.locator(`[data-field-value="${field}"]`).first()
        .innerText().catch(() => null);
    }
    return reading;
  };
  const before = await readStates(scope);
  const stateBefore = stateField ? before[stateField] : null;
  const selector = command.to
    ? `[data-transition-to="${command.to}"]:not(:disabled):not([aria-disabled="true"])`
    : `[data-business-action="${command.id}"]:not(:disabled):not([aria-disabled="true"])`;
  // A mutation the server refuses is the answer to this flow, not noise beside it. The
  // 400 that made this whole investigation necessary was in `consoleErrors` at the foot
  // of the report while the flow itself said the state had not moved -- two readings of
  // one event, and the one naming the cause was the one nobody was looking at.
  const refusals = [];
  const onResponse = response => {
    if (response.status() >= 400 && MUTATION_CALL.test(response.url())) {
      refusals.push(`${response.status()} ${response.url().replace(/^https?:\/\/[^/]+/u, '')}`);
    }
  };
  // The write, awaited rather than slept through, and the listener always detached.
  //
  // This clicked, waited a flat 1400ms and read the surface. A mutation slower than the
  // guess was read before it landed and reported as a column that did not move; every
  // faster one cost the difference, on every flow of every role. And `page.off` sat
  // directly after a `click({ timeout: 8000 })` with nothing to survive a throw -- a
  // click that timed out left the listener attached, so the *next* flow's refusals were
  // appended to this flow's array and blamed on a command it never pressed.
  //
  // The receipt is the mutation's own response, subscribed before the click so it cannot
  // be missed, and then the repaint is polled for rather than guessed at: the client
  // invalidates its queries on success, which is a second round trip. A column that
  // genuinely does not move still gets the whole budget before the flow says so.
  const settled = page
    .waitForResponse(response => MUTATION_CALL.test(response.url()), { timeout: 12000 })
    .then(response => response.status(), () => null);
  let clickError = null;
  page.on('response', onResponse);
  try {
    await scope.locator(selector).first().click({ timeout: 8000 });
    await settled;
    const polling = now();
    while (msSince(polling) < 6000) {
      const reading = await readStates(await openRecordScope(page).catch(() => page));
      if (watched.some(field => reading[field] !== null && reading[field] !== before[field])) break;
      await page.waitForTimeout(150);
    }
  } catch (error) {
    clickError = String(error?.message ?? error).split('\n')[0];
  } finally {
    page.off('response', onResponse);
  }
  // Re-resolved, not the `scope` captured above: a command that closes the dialog leaves
  // that locator pointing at a detached node, and `.innerText()` on one throws rather
  // than reporting the state the surface now shows.
  const after = await openRecordScope(page);
  const afterStates = await readStates(after);
  const stateAfter = stateField ? afterStates[stateField] : null;
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  // A column the surface never renders cannot be read either way, and it is `fail`, not
  // a pass with a footnote -- see `lifecycleVerdict`, which is where that is decided.
  const verdict = lifecycleVerdict({
    watched, before, after: afterStates, refusals, error: clickError,
  });
  const refused = refusals.length > 0;
  return {
    ...receipt,
    status: verdict.status,
    command: command.id,
    commandLabel: command.label,
    commandTarget: command.to ?? null,
    stateField,
    stateBefore: stateBefore?.trim() ?? null,
    stateAfter: stateAfter?.trim() ?? null,
    ...(watched.length > 1 ? { watchedFields: watched } : {}),
    ...(verdict.unverified.length > 0 ? { unverifiedFields: verdict.unverified } : {}),
    commandsOffered: commands.length,
    ...(refused ? { refusals } : {}),
    ...(refused
      ? { why: `the server refused ${command.label || command.id}: ${refusals[0]}. The surface `
        + 'offered a command this record cannot run.' }
      : verdict.why ? { why: verdict.why } : {}),
    ms: Math.round(msSince(started)),
  };
}

// Relation integrity, in the two places it can break.
//
// A relation select whose options are ids is unusable, and a surface that stores the
// label instead of the id is broken in the other direction. Both were live defects:
// `fixture-coverage-corrupts-relation-value` was the second.
const OPAQUE = /^[0-9a-f]{8}-[0-9a-f]{4}|^[0-9a-f]{16,}$|^rec[_-]?[0-9a-z]{8,}$/iu;

// The server's own answer to "which record is this actor", read the way the page reads
// it: same origin, same persona header `main.tsx` attaches from sessionStorage. Called
// only on the bound branch below, where without it the flow can ask nothing better than
// whether the printed text *looks like* a name -- and a form bound to a second person's
// row prints a name too.
async function actorSubject(page, base) {
  return page.evaluate(async origin => {
    let persona = null;
    try { persona = sessionStorage.getItem('manus-test-persona'); } catch { /* unavailable */ }
    const input = encodeURIComponent(JSON.stringify({ json: null }));
    const response = await fetch(`${origin}/api/trpc/manusDomain.actor?input=${input}`, {
      credentials: 'include',
      headers: persona ? { 'x-manus-test-persona': persona } : {},
    });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null);
    return body?.result?.data?.json?.subject ?? null;
  }, base.replace(/\/$/, ''));
}

async function relationFlow(page, base, contract, roleId, view, marker) {
  const started = now();
  const receipt = { flow: 'relation', role: roleId, view: view.id, entity: view.entity };
  // A compiled contract carries no `relationships` list; a relation is a *field* whose
  // declared type is `relation`. Reading the payload-level key here found nothing and
  // reported `n/a` — a quiet pass for the flow this run exists to walk.
  const entity = contract.entities.find(candidate => candidate.name === view.entity);
  const relations = (entity?.fields ?? []).filter(field => field.type === 'relation');
  await gotoView(page, base, view);
  const trigger = page.locator('[data-business-action="create"]').first();
  if (await trigger.count() === 0) {
    return { ...receipt, status: 'n/a', why: 'no create surface here to inspect a relation control on', declaredRelations: relations.length, ms: Math.round(msSince(started)) };
  }
  await trigger.click({ timeout: 8000 });
  const form = page.locator('[data-view="EntityForm"]').last();
  if (!await form.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) {
    return { ...receipt, status: 'fail', why: 'the create control did not open a form', ms: Math.round(msSince(started)) };
  }
  // A relation control is a `SelectTrigger` whose field name matches a declared
  // relationship's field, so it is identified from the contract and confirmed in the DOM.
  const relationFields = relations.map(field => field.name).filter(Boolean);
  const present = [];
  for (const field of relationFields) {
    // A relation the form addresses without a control is still addressed. Looking only
    // for `data-qa-field` would walk past a bound field to the next relation, or call a
    // one-relation form `carries no relation control` — reporting nothing about the one
    // thing this flow exists to check.
    const control = form.locator(
      `[data-qa-field="${field}"], [data-relation-bound="${field}"], [data-relation-unavailable="${field}"]`,
    ).first();
    if (await control.count() > 0) present.push(field);
  }
  if (present.length === 0) {
    await page.keyboard.press('Escape').catch(() => {});
    return { ...receipt, status: 'n/a', why: 'this entity\'s create form carries no relation control', declaredRelations: relations.length, relationFields, ms: Math.round(msSince(started)) };
  }
  const field = present[0];
  const chosen = await fillControl(page, form, field, marker);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  const opaqueOptions = (chosen.options ?? []).filter(label => OPAQUE.test(label));

  // A bound relation passes only on evidence. The server writing the field is not enough
  // to report — what the person is promised is that the record they are about to create
  // names its subject in words, so the *rendered* label has to be there and has to be a
  // name. An empty box or an echoed row id is the failure this binding was built to end,
  // and it would otherwise pass here as "not a select, nothing to count".
  if (chosen.kind === 'bound') {
    const label = chosen.boundLabel ?? '';
    const opaqueLabel = label === '' || OPAQUE.test(label);
    // Which record it is bound to, not merely that it reads as a name. The label alone
    // cannot tell the two apart, and the failure it cannot see is the one that matters:
    // a binding resolved against a *different* person's row still prints a person's
    // name. So the flow asks the server who this actor is and requires the form to be
    // naming that record -- the right entity, and that record's own label.
    const subject = await actorSubject(page, base).catch(() => null);
    // Both spellings, via the module that owns the rule: a compiled `contract.ts` writes
    // `relationEntity`, some authored payloads nest `relation.entity`, and reading only
    // one yields `undefined` here -- which would have failed every bound relation in the
    // corpus with "links  but the actor's subject is a Member".
    const target = Object.fromEntries(relationFieldsOf(entity))[field] ?? '';
    const wrongSubject = subject === null
      ? `${field} is drawn as bound, but the server reports no subject for ${roleId} to bind it to`
      : subject.entity !== target
        ? `${field} links ${target} but the actor's subject is a ${subject.entity}`
        : label !== '' && subject.label !== label
          ? `${field} is bound to ${label}, but this actor's subject is ${subject.label}`
          : '';
    return {
      ...receipt,
      status: opaqueLabel || wrongSubject ? 'fail' : 'pass',
      relationField: field,
      bound: true,
      boundLabel: label,
      subjectId: subject?.id ?? null,
      optionCount: 0,
      ...(opaqueLabel
        ? { why: `${field} is bound to the acting record but echoes ${label === '' ? 'nothing' : `a raw id: ${label}`}` }
        : wrongSubject
          ? { why: wrongSubject }
          : { note: `${field} is bound to this actor's own ${subject.entity} and echoes ${label}` }),
      ms: Math.round(msSince(started)),
    };
  }

  // The two ways a relation ends up with nothing to offer are a permission boundary and
  // an empty table, and telling them apart is the whole of this branch. The coffee
  // product's member could not read `Member`; the furniture product's manager could read
  // `Customer` perfectly well and there were no customers, because `fixture-plan.json`
  // declines to fabricate submitted personal records. Scoring both `fail` reads a seeding
  // decision as a security defect; scoring both `n/a` hides the security defect. So the
  // precondition is reported as a precondition, in words, and only the boundary fails.
  if (chosen.kind === 'unavailable') {
    const denied = chosen.reason === 'denied';
    return {
      ...receipt,
      status: denied ? 'fail' : 'n/a',
      relationField: field,
      optionCount: 0,
      unavailable: chosen.reason,
      why: denied
        ? `${field} points at an entity this role may not browse, and no acting subject was derived to bind it to`
        : `${field} has nothing to point at yet — its target holds no records for this role to choose from`,
      shownAs: chosen.why,
      ms: Math.round(msSince(started)),
    };
  }

  const empty = (chosen.optionCount ?? 0) === 0;
  const status = empty || opaqueOptions.length > 0 ? 'fail' : 'pass';
  return {
    ...receipt,
    status,
    relationField: field,
    optionCount: chosen.optionCount ?? 0,
    sampleOptions: (chosen.options ?? []).slice(0, 5),
    opaqueOptions,
    ...(empty ? { why: `the relation control for ${field} offered no options` } : {}),
    ...(opaqueOptions.length > 0 ? { why: `the relation control shows raw ids: ${opaqueOptions.join(', ')}` } : {}),
    ms: Math.round(msSince(started)),
  };
}

// Typed-URL access, not nav-click access. A View missing from a role's navigation is
// not refused; it is merely unlinked, and the PRDs ask for refused.
async function refusalFlow(page, base, contract, roleId, view) {
  const started = now();
  const receipt = { flow: 'refusal', role: roleId, view: view.id, entity: view.entity };
  await gotoView(page, base, view);
  // Both refusal surfaces, and not scoped to the entity: `RouteDenied` refuses the whole
  // page and so names no entity at all, which an `[data-read-denied="<entity>"]` selector
  // cannot match by construction.
  const denied = await page.locator(READ_REFUSAL_SELECTOR).count();
  const records = await countRows(page);
  const status = denied > 0 && records === 0 ? 'pass' : 'fail';
  return {
    ...receipt,
    status,
    deniedMarkers: denied,
    recordsVisible: records,
    ...(status === 'fail'
      ? { why: records > 0
        ? `${records} record(s) rendered for a role the contract denies read on ${view.entity}`
        : `no refusal marker (${READ_REFUSAL_SELECTOR}): the surface is empty rather than refused` }
      : {}),
    ms: Math.round(msSince(started)),
  };
}

// --- main --------------------------------------------------------------------
async function main() {
  const base = arg('--url');
  const appRoot = arg('--app');
  const outDir = arg('--out');
  if (!base || !appRoot || !outDir) {
    console.error('usage: node bench/flows.mjs --url URL --app APPDIR --out DIR');
    process.exit(2);
  }
  // Pulled out of the collector here rather than at import time, same as shots.mjs: it
  // is a large module and an argument error should stay instant.
  ({
    RECORD_ENTRY_SELECTOR,
    READ_REFUSAL_SELECTOR,
    UPDATE_ENTRY_SELECTOR,
    activateRole: activateContractRole,
    loadEvalCredentials: loadContractEvalCredentials,
  } = await import(COLLECTOR));
  await loadContractEvalCredentials(appRoot);
  await mkdir(outDir, { recursive: true });
  const contract = await readContract(appRoot);
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const started = now();
  const report = {
    schemaVersion: 1,
    app: contract.name ?? path.basename(appRoot),
    url: base,
    roles: contract.roles.map(role => role.id),
    flows: [],
    consoleErrors: [],
  };
  const views = listViews(contract);
  // Create is planned over a wider set than the other verbs — see CREATE_TYPES.
  const createViews = listViews(contract, CREATE_TYPES);

  // Who walks what. A verb is walked by the *first* role the contract grants it to,
  // and every role that has an exclusive grant somewhere gets walked at least once.
  const mutators = contract.roles.filter(role => createViews.some(view => canDo(contract, role.id, view, 'create'))
    || views.some(view => canDo(contract, role.id, view, 'update')));
  const readers = contract.roles.filter(role => !mutators.some(m => m.id === role.id));

  // One flow that throws must not take the other fourteen with it. A Playwright click
  // that times out rejects, and an unguarded `await` here ended a full acceptance run as
  // a stack trace with no report written at all -- the least useful outcome available,
  // since the flows that had already passed were lost along with the one that broke. A
  // thrown flow is a failed flow and is recorded as one, with the reason.
  let page = null;
  const walk = async (fn, receipt) => {
    try {
      return await fn();
    } catch (error) {
      await page.keyboard.press('Escape').catch(() => {});
      return { ...receipt, status: 'fail', why: `threw: ${String(error?.message ?? error).split('\n')[0].slice(0, 200)}` };
    }
  };

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    page.on('console', message => {
      if (message.type() === 'error') report.consoleErrors.push(message.text().slice(0, 200));
    });
    page.on('pageerror', error => report.consoleErrors.push(String(error?.message ?? error).slice(0, 200)));
    await page.goto(base, { waitUntil: 'networkidle', timeout: 30_000 });

    let marker = 0;
    for (const role of mutators) {
      const switched = await switchRole(page, role.id);
      report.flows.push({ flow: 'role-switch', role: role.id, status: switched.switched ? 'pass' : 'fail', ...switched });
      if (!switched.switched) continue;
      const createView = createViews.find(view => canDo(contract, role.id, view, 'create'));
      // A grant the product gives this role nowhere to spend. Reported here rather than
      // left to the `if (createView)` below silently planning nothing: a role holding
      // `create` on an entity whose every create-capable View it cannot open is the
      // defect `create-grant-unreachable` names, and a plan that just skips it reports a
      // clean run. Scoped to entities this role is actually granted create on, and only
      // when the contract does declare a create surface somewhere for them.
      for (const [entity, grants] of Object.entries(permissionsFor(contract, role.id))) {
        const grant = grants?.create;
        if (!(grant === true || (typeof grant === 'string' && grant.trim() !== ''))) continue;
        const offering = createViews.filter(view => view.entity === entity && (view.actions ?? []).includes('create'));
        if (offering.length === 0) continue;
        if (offering.some(view => reachableBy(contract, role.id, view))) continue;
        report.flows.push({
          flow: 'create-reach',
          role: role.id,
          entity,
          status: 'fail',
          why: `contract grants ${role.id} create on ${entity} but every view offering create (${offering.map(view => view.id).join(', ')}) is unreachable for that role`,
        });
      }
      const updateView = views.find(view => canDo(contract, role.id, view, 'update'));
      const lifecycleView = views.find(view => canDo(contract, role.id, view, 'read')
        && (view.stateField
          ?? contract.entities.find(entity => entity.name === view.entity)?.stateField));
      if (createView) {
        marker += 1;
        report.flows.push(await walk(
          () => createFlow(page, base, contract, role.id, createView, `${role.id}-${marker}`),
          { flow: 'create', role: role.id, view: createView.id, entity: createView.entity },
        ));
        marker += 1;
        report.flows.push(await walk(
          () => relationFlow(page, base, contract, role.id, createView, `${role.id}-${marker}`),
          { flow: 'relation', role: role.id, view: createView.id, entity: createView.entity },
        ));
      }
      if (updateView) {
        marker += 1;
        report.flows.push(await walk(
          () => updateFlow(page, base, contract, role.id, updateView, `${role.id}-${marker}`),
          { flow: 'update', role: role.id, view: updateView.id, entity: updateView.entity },
        ));
      }
      if (lifecycleView) {
        report.flows.push(await walk(
          () => lifecycleFlow(page, base, contract, role.id, lifecycleView),
          { flow: 'lifecycle', role: role.id, view: lifecycleView.id, entity: lifecycleView.entity },
        ));
      }
    }

    // Refusal is checked on the least-privileged role against a View it is denied.
    for (const role of readers.length > 0 ? readers : contract.roles.slice(-1)) {
      const denied = views.find(view => !permissionsFor(contract, role.id)[view.entity]?.read);
      if (!denied) continue;
      const switched = await switchRole(page, role.id);
      report.flows.push({ flow: 'role-switch', role: role.id, status: switched.switched ? 'pass' : 'fail', ...switched });
      if (!switched.switched) continue;
      report.flows.push(await walk(
        () => refusalFlow(page, base, contract, role.id, denied),
        { flow: 'refusal', role: role.id, view: denied.id, entity: denied.entity },
      ));
      break;
    }
    await context.close();
  } finally {
    await browser.close();
  }

  report.totalMs = Math.round(msSince(started));
  const count = status => report.flows.filter(flow => flow.status === status).length;
  report.summary = { pass: count('pass'), fail: count('fail'), na: count('n/a'), total: report.flows.length };
  await writeFile(path.join(outDir, 'flows.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    app: report.app,
    ...report.summary,
    totalS: Number((report.totalMs / 1000).toFixed(1)),
    failures: report.flows.filter(flow => flow.status === 'fail')
      .map(flow => `${flow.flow}/${flow.role}${flow.view ? `/${flow.view}` : ''}: ${flow.why ?? 'failed'}`),
    consoleErrors: [...new Set(report.consoleErrors)].slice(0, 5),
    out: path.join(outDir, 'flows.json'),
  }, null, 2));
  process.exit(report.summary.fail > 0 ? 1 : 0);
}

// Run when invoked, importable when not. `lifecycleVerdict` above is the flow's actual
// claim and is tested directly; importing this file to reach it used to start a browser
// and walk a preview that is not running.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(String(error?.stack ?? error));
    process.exit(2);
  });
}
