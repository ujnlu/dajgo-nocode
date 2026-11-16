// The command half of a contract: actions, queries and workflows.
//
// Shared by `derive` and `extend` because they are the same objects arriving by two
// routes, and for a while only one route existed: `extend` took entities, views,
// navigation and roles, so a domain that needed one JSON Action had to be re-derived
// whole. A recorded run did that four times in eleven minutes, each time reading the
// previous `app-definition.json` back with `node -e` to rebuild a payload it had
// already written once.

const SLUG = /^[a-z0-9][a-z0-9-]*$/u;

export function asciiSlug(name) {
  const ascii = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return SLUG.test(ascii) ? ascii : null;
}

// A field's `name` when the request that declared it wrote no ascii.
//
// `extend` requires camelCase on every field and nothing synthesized one, so a payload
// authored from a Chinese PRD had to invent one ascii identifier per field by hand before
// it could compile. Measured on the 59-module 宴请酒店 PRD this repository keeps: 38 entity
// sections, 791 fields, **422 distinct labels**, 8 of which the document already writes in
// ascii. The other 414 were a naming turn nobody asked for, taken while enumerating the
// fields themselves -- and that enumeration is exactly the loop that shipped
// `if (fields.length >= 12) break;` and lost 客户回访's fields 13 through 23.
//
// So a field may arrive with a `label` and no `name`, the same way a View may arrive with
// a `title` and an id no ascii can be made of. The difference is what happens next: a View
// id is a route, so `normalizeViewIds` above refuses a CJK one outright and says the words
// belong in `title`. A field name is a column and a JSON key -- nothing a reader ever sees,
// because every surface renders `label` -- so it can be synthesized, and refusing instead
// would be refusing over a name that has no reader.
//
// A `name` that is *present* and not camelCase is still an error, unchanged. That case is
// a typo or a misunderstanding, and it is the case where something else in the payload may
// already reference the spelling that was given. A field with no name at all cannot be
// referenced by one, which is what makes synthesizing safe here and not there.
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/u;

function asciiCamel(text) {
  const words = String(text ?? '')
    .replace(/[^A-Za-z0-9]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (words.length === 0) return null;
  const camel = words
    .map((word, index) => {
      const lower = word.toLowerCase();
      // `orderNo` from `orderNo`, not `orderno`: a word that is already camelCase carries
      // its own boundaries and lowercasing it throws them away.
      const kept = /^[A-Za-z][A-Za-z0-9]*$/u.test(word) && word !== word.toUpperCase() ? word : lower;
      return index === 0
        ? kept.charAt(0).toLowerCase() + kept.slice(1)
        : kept.charAt(0).toUpperCase() + kept.slice(1);
    })
    .join('');
  return FIELD_NAME.test(camel) ? camel : null;
}

/**
 * Fill in the `name` of every field that arrived without one, and follow the references.
 *
 * `entities` is the payload's own array. Returns the rewritten entities and one note per
 * synthesized name, so `derive` can report what it called things and an author can rename
 * any of them in a second payload.
 *
 * Three things point at a field by name and are rewritten with it: `primaryField`,
 * `stateField`, and a View's `columns`. Each of them may name the field by its **label**
 * instead, because a payload that never wrote the names cannot reference them -- resolving
 * the label is what keeps `primaryField: '菜品名称'` from becoming a dangling reference the
 * moment the field beside it is called `field3`.
 */
export function normalizeFieldNames(entities, views, notes = []) {
  if (!Array.isArray(entities)) return { entities, views };
  // label -> name, per entity, for the reference pass below.
  const byEntity = new Map();
  const normalized = entities.map(entity => {
    if (!entity || typeof entity !== 'object' || !Array.isArray(entity.fields)) return entity;
    const taken = new Set(entity.fields
      .map(field => String(field?.name ?? ''))
      .filter(name => FIELD_NAME.test(name)));
    const labels = new Map();
    let synthesized = 0;
    const fields = entity.fields.map((field, index) => {
      if (!field || typeof field !== 'object') return field;
      const given = String(field.name ?? '').trim();
      if (given !== '') return field;
      const label = String(field.label ?? '').trim();
      // `field${index + 1}` and not `field${synthesized}`: the number is the field's
      // position in the entity as declared, so the same payload always produces the same
      // name and a reader can find the field it belongs to by counting.
      const base = asciiCamel(label) ?? `field${index + 1}`;
      let name = base;
      for (let suffix = 2; taken.has(name); suffix += 1) name = `${base}${suffix}`;
      taken.add(name);
      if (label) labels.set(label, name);
      synthesized += 1;
      notes.push(`${entity.name ?? '?'}.${name}${label ? `=${label}` : ''}`);
      return { ...field, name, ...(field.label ? {} : { label: name }) };
    });
    // Every field's label, not only the synthesized ones: a `primaryField` written as a
    // label has to resolve whether or not that particular field needed a new name.
    for (const field of fields) {
      const label = String(field?.label ?? '').trim();
      const name = String(field?.name ?? '').trim();
      if (label && name && !labels.has(label)) labels.set(label, name);
    }
    byEntity.set(entity.name, { labels, names: taken });
    if (synthesized === 0) return { ...entity, fields };
    return { ...entity, fields };
  });
  const resolve = (entityName, reference) => {
    const entry = byEntity.get(entityName);
    const key = String(reference ?? '').trim();
    if (!entry || key === '' || entry.names.has(key)) return reference;
    return entry.labels.get(key) ?? reference;
  };
  const withReferences = normalized.map(entity => {
    if (!entity || typeof entity !== 'object') return entity;
    const primaryField = resolve(entity.name, entity.primaryField);
    const stateField = resolve(entity.name, entity.stateField);
    if (primaryField === entity.primaryField && stateField === entity.stateField) return entity;
    return {
      ...entity,
      ...(entity.primaryField != null ? { primaryField } : {}),
      ...(entity.stateField != null ? { stateField } : {}),
    };
  });
  if (!Array.isArray(views)) return { entities: withReferences, views };
  return {
    entities: withReferences,
    views: views.map(view => {
      if (!view || typeof view !== 'object' || !Array.isArray(view.columns)) return view;
      const entity = view.entity ?? (Array.isArray(view.entities) ? view.entities[0] : null);
      if (!byEntity.has(entity)) return view;
      return { ...view, columns: view.columns.map(column => resolve(entity, column)) };
    }),
  };
}

// Actions, queries and workflows, in the shape the compiler and the generated server
// both read them: an object with an `id`.
//
// They used to pass through untouched, and a recorded run shows what that costs. Its
// payload wrote six actions as `{label, entity, type}` -- no `id`, because nothing asked
// for one -- and the generated app failed its own typecheck six times over:
// `TS2741: Property 'id' is missing in type '{ readonly label: "提交合同审批"; ... }' but
// required in type 'ActionContract'`, in `client/src/contract.ts`, a file the author
// never wrote and cannot fix. A bare string is the same defect one step further along:
// `domain-plan.mjs` compiles each entry as `definition: stableContractValue(entry)`, so a
// string entry lands in `server/manus-domain/plan.ts` as a string where `DomainPlan`
// declares `Record<string, unknown>` -- `TS2322`, again in generated code, and the
// runtime that reads `policy.definition.label` would have been wrong about it either way.
//
// Labels are often Chinese, and an ascii slug of 提交合同审批 is nothing, so the fallback
// id is built from the entity the entry names -- the same shape `normalizeViews` gives a
// synthesized View.
export function normalizeContractEntries(kind, given, entityNames, notes, { code = 'DERIVE_INVALID' } = {}) {
  const taken = new Set();
  return (given ?? []).map((entry, index) => {
    const item = typeof entry === 'string' ? { label: entry, type: 'custom' } : { ...entry };
    // A query names its entity `source`; an action and a workflow name it `entity`.
    const entity = item.entity ?? item.source ?? null;
    if (entity && !entityNames.has(entity)) {
      throw new Error(
        `${code}: ${kind} ${JSON.stringify(item.id ?? item.label ?? index)} names entity `
        + `"${entity}", which no entity declares. Declared: ${[...entityNames].join(', ')}.`,
      );
    }
    // `contract-action`, not `contract-1`: an index reads as "the second of something"
    // and this is the first action on that entity. Collisions take the -2 below.
    const base = asciiSlug(item.id)
      ?? asciiSlug(item.label)
      ?? (entity ? `${asciiSlug(entity)}-${kind}` : `${kind}-${index + 1}`);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${base}-${suffix}`;
    taken.add(id);
    if (item.id !== id) notes.push(`${kind}:${item.label ?? index}=${id}`);
    // 查询把它的实体叫 `source`,而作者照着别的条目写 `entity` 是最自然的一次手误 ——
    // 上面那行验证两种都收,这里以前只把作者写的那个原样传下去。
    //
    // 代价是静默的:`runQuery` 只认 `definition.source`,认不出来就 `NOT_FOUND`。于是一个
    // 声明了 `query` 的 View 永远 404、永远空着,而**每一道静态门都是绿的** ——
    // typecheck、contract、routes、actions 全过,只有 smoke 点下去才说话。
    // 实测(Settori 后台):列表页整页无记录,报错只在 XHR 里:
    // 「Unknown declared query: settori-attivi」。补上 `source` 后同一份载荷立刻可用。
    //
    // 两种拼法都归一到 `source`,而不是让运行时也去认 `entity`:运行时只有一个读法是对的,
    // 归一化本来就是这一层的职责。
    const named = kind === 'query' && entity ? { ...item, source: entity } : item;
    return { ...named, id, ...(item.label ? {} : { label: String(item.id ?? id) }) };
  });
}

// The other two references into an id `normalizeContractEntries` has just rewritten.
//
// Same defect as the query one below, in the two places that survived it: an action names
// its workflow with `workflowId`, and a `record_command` workflow names its action with
// `trigger.actionId`. Both are slugged on the declaration side and neither on the reference
// side, so a payload that consistently wrote `review_incident` in all three places — an
// ordinary authoring choice, and the shape `forge derive --help`'s own commands block
// prints — compiles to `actions[0].id = "review-incident"` pointing at
// `workflowId: "review_incident_flow"` and a workflow triggering on `actionId:
// "review_incident"`. Neither resolves.
//
// What that costs is not a refusal; it is a **silent 200**. The button is declared, drawn,
// granted, pressed, and nothing the server executes is bound to it. `verify`'s
// `contract-defects` gate does catch it — 「4 declared command(s) have nothing the server
// executes」 — but only after a scaffold, an install and a verify, which is the full round
// trip this resolves away. Measured on a real prose-PRD run: four commands, four defects,
// one edit, one `redomain`.
//
// Resolved rather than refused, wherever the slug lands on something real, for the same
// reason `assertQueryReferences` rewrites in place: the reference is not wrong, it is
// spelled the way the author spelled the declaration.
export function assertCommandReferences(actions, workflows, { code = 'DERIVE_INVALID' } = {}) {
  for (const workflow of workflows ?? []) {
    for (const step of workflow.steps ?? []) {
      if (Object.hasOwn(step, 'onInsertError')
        && (step.type !== 'create_record' || step.onInsertError !== 'log_and_continue')) {
        throw new Error(`${code}: workflow ${workflow.id} onInsertError requires create_record and log_and_continue`);
      }
    }
  }
  const resolveIn = (declared, reference) => {
    if (!reference || declared.has(reference)) return reference;
    const slug = asciiSlug(reference);
    return slug && declared.has(slug) ? slug : null;
  };
  const workflowIds = new Set((workflows ?? []).map(workflow => workflow.id));
  for (const action of actions ?? []) {
    if (!action.workflowId) continue;
    const resolved = resolveIn(workflowIds, action.workflowId);
    if (resolved === null) {
      throw new Error(
        `${code}: action ${action.id} runs workflow "${action.workflowId}", which this payload `
        + `does not declare. Declared workflows: ${[...workflowIds].join(', ') || '(none)'}. `
        + 'A command bound to nothing is drawn, granted, pressed and answers 200 without '
        + 'changing anything.',
      );
    }
    action.workflowId = resolved;
  }
  const actionIds = new Set((actions ?? []).map(action => action.id));
  for (const workflow of workflows ?? []) {
    const trigger = workflow.trigger;
    if (!trigger || trigger.type !== 'record_command' || !trigger.actionId) continue;
    const resolved = resolveIn(actionIds, trigger.actionId);
    if (resolved === null) {
      throw new Error(
        `${code}: workflow ${workflow.id} triggers on action "${trigger.actionId}", which this `
        + `payload does not declare. Declared actions: ${[...actionIds].join(', ') || '(none)'}. `
        + 'A trigger bound to nothing means the command it belongs to executes no step.',
      );
    }
    trigger.actionId = resolved;
  }
}

// A View may read a named query instead of the entity's default projection, and the
// scaffold refuses a dangling one deep inside `create-vite-app`:
// `CONTRACT_LAYER_INVALID: surface my-reservations references unknown query
// currentCustomerReservations`, five frames down, after the pack has been written. The
// same check costs nothing here, where the payload that wrote both is still in hand.
//
// `normalizeContractEntries` runs every query's own `id` through `asciiSlug` above --
// `residentVehicles` compiles to `residentvehicles` -- but a View naming that query
// keeps whatever case the caller wrote, because nothing normalizes `view.query` the
// same way. A payload that consistently wrote `residentVehicles` in both places (a
// perfectly self-consistent authoring choice) failed here anyway: exact string
// equality against an id the query's own declaration had already been lowercased out
// from under. Resolving the reference through the identical `asciiSlug` transform
// before comparing closes that gap, and rewriting `view.query` to the resolved id
// keeps the mutation in the same object this function was handed -- so the fix reaches
// the written pack, not just this one check.
export function assertQueryReferences(views, queries, { code = 'DERIVE_INVALID' } = {}) {
  const declared = new Set(queries.map(query => query.id));
  for (const view of views) {
    const rawQuery = typeof view.query === 'string' ? view.query : view.query?.id;
    if (!rawQuery || declared.has(rawQuery)) continue;
    const resolved = asciiSlug(rawQuery);
    if (resolved && declared.has(resolved)) {
      if (typeof view.query === 'string') view.query = resolved;
      else view.query.id = resolved;
      continue;
    }
    throw new Error(
      `${code}: view ${view.id} reads query "${rawQuery}", which this payload does not `
      + `declare. Declared queries: ${[...declared].join(', ') || '(none)'}. Add it under `
      + '`queries`, or drop `query` from the view and let it read the entity directly. '
      + 'Scaffold refuses this as CONTRACT_LAYER_INVALID once the pack is already written.',
    );
  }
}

// A View's own id, held to the treatment every other id in a payload already gets.
//
// `normalizeContractEntries` above runs an action's, a query's and a workflow's id
// through `asciiSlug`, and `assertQueryReferences` resolves a View's `query` reference
// through the same transform. A View's own id got neither, and was the one identifier
// in the payload that a spelling refused outright: a recorded run lost three Views to
// `view id "supplier_payables" must be kebab-case` in a single payload -- the same
// words, separated the way an author who has just written `supplier_payables` in the
// entity's own fields separates them. A separator is not a disagreement about what the
// View is, and the cost of treating it as one is a whole authoring round trip for a
// payload that was already right about everything the contract cares about.
//
// The id is a route path segment (`/${view.id}`) and a generated filename
// (`client/src/pages/views/${view.id}.tsx`), so it has to be ascii either way. What is
// left un-normalized is what no ascii can be made of -- a CJK id -- and that still
// reaches `validateExtension`, which now says what to write instead.
//
// `navigation` is rewritten in the same pass because it is the only place a View id is
// referenced from, and a rename that left it behind would trade this refusal for
// `navigation points at view "supplier_payables", which this payload does not declare`.
export function normalizeViewIds(views, navigation, notes = []) {
  if (!Array.isArray(views)) return { views, navigation };
  const taken = new Set(views.map(view => String(view?.id ?? '')).filter(id => SLUG.test(id)));
  const renamed = new Map();
  const normalized = views.map((view, index) => {
    if (!view || typeof view !== 'object') return view;
    const given = String(view.id ?? '');
    if (SLUG.test(given)) return view;
    const base = asciiSlug(given)
      ?? asciiSlug(view.title ?? view.label)
      ?? (view.entity ? asciiSlug(`${view.entity}-view`) : null);
    if (!base) return view;
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${base}-${suffix}`;
    taken.add(id);
    if (given) renamed.set(given, id);
    notes.push(`${given || `#${index + 1}`}=${id}`);
    return { ...view, id };
  });
  if (renamed.size === 0 || !Array.isArray(navigation)) {
    return { views: normalized, navigation };
  }
  return {
    views: normalized,
    navigation: navigation.map(entry => {
      if (typeof entry === 'string') return renamed.get(entry) ?? entry;
      if (!entry || typeof entry !== 'object') return entry;
      const key = entry.view != null ? 'view' : entry.viewId != null ? 'viewId' : null;
      const id = key ? renamed.get(String(entry[key])) : null;
      return id ? { ...entry, [key]: id } : entry;
    }),
  };
}

// Which field carries an entity's lifecycle, and what state a declared command moves it
// to. Two questions, one place, because three layers have to answer them identically.
//
// A furniture catalogue's `Product` declares two `status` fields: `category`
// (Sofa/Chair/Table -- a taxonomy) first, and `publishState` (Draft/Published/Archived)
// carrying the three transitions that are the entity's actual lifecycle. Each layer
// answered on its own and they disagreed:
//
//   - the contract compiler took the *first* status field, so it shipped
//     `stateField: 'category'`;
//   - the client's `stateMachineFor(entity)` took the first machine, got `category`,
//     saw `lifecycle: false` and rendered no lifecycle controls at all;
//   - the server read the workflow, which names `publishState`, and drove the real one.
//
// So browser QA walked the lifecycle watching `category`, clicked Publish on a record
// that was already `Published`, and reported `the command ran but category still reads
// "Sofa"` -- a true sentence about the wrong column, on a run where the server had in
// fact refused the click with `400 Invalid action state transition`. Every layer was
// self-consistent and the product was wrong.
//
// A field with transitions is a lifecycle; a field with only options is a taxonomy.
// When an entity declares both, the lifecycle is the state field.
export const STATE_FIELD_TYPES = new Set(['status', 'state', 'lifecycle']);

export function isStateField(field) {
  return STATE_FIELD_TYPES.has(field?.type) || (field?.transitions ?? []).length > 0;
}

// Which column the *contract* already named as a lifecycle, entity by entity.
//
// The rule below reads an entity and nothing else, and there is one shape it cannot
// answer: two columns both carrying transitions and no `entity.stateField`. "A field with
// transitions is a lifecycle" separates neither, so it falls through to declaration order.
// Measured on a generated bill console, `PlannedBill` declares `cadence` (a frequency
// enum -- monthly -> biweekly, transitions and all) before `paymentState` (unpaid ->
// paid), and declaration order mounted the state machine on the frequency enum while the
// contract's own workflow says `set_state field: paymentState` in as many words.
//
// The answer is usually *in* the contract even where the entity header omits it, one level
// out: a `set_state` step names the column it moves and an `update_status` action names
// the column it writes. `domain-plan.mjs` reads exactly those two, and the compiled plan
// is what the server resolves through -- so an entity-only reader here answers `cadence`
// where the plan answers `paymentState`, and the client draws one column while the server
// drives the other. Same disagreement as the catalogue above, one shape further in.
//
// So this is the same judgement, and callers with the app in hand pass it. Exported
// because `contract-defects.mjs` and `open-shell.mjs` both hold an app and both have to
// ask; the alternative -- each site walking workflows itself -- is a third copy of a rule
// that already had two.
export function declaredStateFields(app) {
  const declared = new Map();
  const add = (entityName, fieldName) => {
    if (typeof entityName !== 'string' || !entityName) return;
    if (typeof fieldName !== 'string' || !fieldName) return;
    const names = declared.get(entityName) ?? [];
    if (!names.includes(fieldName)) names.push(fieldName);
    declared.set(entityName, names);
  };
  for (const workflow of app?.workflows ?? []) {
    const entityName = workflow?.trigger?.entity ?? workflow?.entity;
    for (const step of workflow?.steps ?? []) {
      if (step?.type !== 'set_state') continue;
      add(step.entity ?? entityName, step.field);
    }
  }
  for (const action of app?.actions ?? []) add(action?.entity, action?.statusField);
  return declared;
}

// `app` is optional so every existing caller keeps its answer on every shape the
// entity alone can settle; it only decides the tie the entity cannot.
export function stateFieldOf(entity, app = null) {
  // An explicit declaration is the author's answer and outranks the inference.
  if (entity?.stateField) return entity.stateField;
  const candidates = (entity?.fields ?? []).filter(isStateField);
  // The contract's own naming, before the shape inference: a column some step was written
  // to move is a lifecycle by declaration, not by shape. Only names that are actually a
  // state-ish field on *this* entity count, so a step naming a plain text column cannot
  // make it the lifecycle.
  const named = (app ? declaredStateFields(app).get(entity?.name ?? entity?.id) ?? [] : [])
    .map(name => candidates.find(field => field.name === name))
    .find(field => field !== undefined);
  if (named) return named.name;
  const lifecycle = candidates.find(field => (field.transitions ?? []).length > 0);
  return (lifecycle ?? candidates[0])?.name ?? null;
}

// The workflows a declared command runs, in the order the generated server runs them.
//
// Not a filter over `app.workflows`, which is what this was: declaration order is not
// execution order, and the two come apart on inputs an author writes without thinking
// about either. `repository.ts` iterates
//
//   new Set([...action.workflows, ...(workflowId ? [workflowId] : [])])
//
// and `compileActions` in `domain-plan.mjs` builds `action.workflows` by collecting the
// workflows whose trigger names the action and then `.sort()`ing their ids. So: the
// trigger-bound ones first, sorted by id, then the `workflowId` one, and each workflow
// once however many bindings reach it.
//
// Reproduced against the shipped code both ways round. Two trigger bindings declared
// `[wf-zebra, wf-alpha]` compiled to zebra's effect first and ran alpha's first; a
// `workflowId` workflow declared before a trigger-bound one compiled first and ran last.
// Either inversion hands the client a sequence to simulate that the server never walks,
// and the simulation is only as good as the order it is given.
//
// The server reads three trigger shapes -- `trigger.actionId`, `trigger.action`, and a
// bare string trigger -- so this reads the same three. A workflow bound by one of the
// other two ran on the server and was invisible here, which is the same class of gap as
// the ordering: the contract describing a command the product does not have.
//
// A disabled workflow is dropped rather than skipped. The server keeps its slot in the
// set and then `continue`s past it, contributing no steps; dropping it early gives the
// identical step sequence and keeps the two questions below reading one list.
function triggerActionId(workflow) {
  const trigger = workflow?.trigger?.actionId ?? workflow?.trigger?.action ?? workflow?.trigger;
  return typeof trigger === 'string' ? trigger : null;
}

function boundWorkflows(action, workflows = []) {
  const enabled = (workflows ?? []).filter(workflow => workflow?.definition?.enabled !== false
    && workflow?.enabled !== false);
  const ordered = enabled
    .filter(workflow => action?.id != null && triggerActionId(workflow) === action.id)
    .sort((left, right) => String(left?.id ?? '').localeCompare(String(right?.id ?? '')));
  if (action?.workflowId) {
    const explicit = enabled.find(workflow => workflow?.id === action.workflowId);
    if (explicit && !ordered.includes(explicit)) ordered.push(explicit);
  }
  return ordered;
}

// Every state change a declared command performs, resolved exactly the two ways
// `repository.ts` resolves them when it runs one: a workflow's `set_state` steps, or the
// action's own `statusField`/`statusValue`. Workflow first, because that is the order
// the server tries them -- its `statusValue` branch is guarded on `!movedState`.
//
// Both bindings between an action and a workflow count. `action.workflowId` is one;
// a workflow whose `trigger.actionId` names the action is the other, and the server
// unions them. Reading only the first left every trigger-bound command unresolved.
//
// A *list*, because neither multiplicity is hypothetical: an action can be bound to two
// workflows at once (one by `workflowId`, one by its own `trigger`), and one workflow's
// steps can `set_state` more than once -- a "Ship" that closes the order and marks the
// invoice paid. The first version of this returned the first effect it found, so a
// command whose second effect was illegal on this record was still offered, and the
// server refused it exactly as before. The caller decides what to do with more than
// one; it may no longer be unaware there was more than one.
//
// A step's `field` comes back null when it names none. The server resolves that against
// the entity's own lifecycle (`resolveActionStateMachine` in `repository.ts`), which is
// `stateFieldOf`'s rule; a caller that can see the entity should resolve it the same way.
export function actionStateEffects(action, workflows = []) {
  const effects = [];
  for (const workflow of boundWorkflows(action, workflows)) {
    for (const step of workflow.steps ?? []) {
      if (step?.type !== 'set_state' || typeof step.to !== 'string') continue;
      effects.push({
        field: typeof step.field === 'string' ? step.field : null,
        to: String(step.to),
      });
    }
  }
  // Guarded on `effects.length`, not on the workflow list, because that is the server's
  // own guard: `!movedState` is false as soon as any `set_state` step ran.
  if (effects.length === 0 && typeof action?.statusValue === 'string') {
    effects.push({
      field: typeof action.statusField === 'string' ? action.statusField : null,
      to: action.statusValue,
    });
  }
  return effects;
}

// 一条命令写进记录的那些**字面**值,用来判断它在这条记录上是不是什么都不会改。
//
// `actionStateEffects` 只走 `set_state`,于是一个用 `update_record` 翻布尔位的命令带不出任何
// 效果,`availableCommands` 对空效果一律放行 —— 结果是每一行同时画出「标记已付」和「取消已付」
// 两个互斥命令,不论这条账单当前是不是已付。一份交付的账单产品的验收记了三次:
// 「每条账单同时显示勾选账单/取消勾选,勾选后视觉不变」「支付行同时呈现两个互斥命令且没有
// 状态标识」「让支付状态成为单一、可见的状态,而不是同时暴露两个互斥命令」。
//
// 这个缺口不是 `showWhen` 没被读到 —— 它被读到了 —— 而是**没有任何生成器会写 showWhen**:
// 语料 613 个动作里只有 10 个带,全部来自手写包。derive 出来的产品一个都没有。
//
// 三条不去证明的情形,每一条都是「证不出来」而不是「证明它会改」:
//
//   不全是 update_record   还有 set_state / create_record / navigate_view 的,那条命令
//                          做的事不止写字段,`stateEffects` 那一路管它。
//   值不是字面量           `$now`、`{{ … }}` 每次运行都算出新值,写进去一定改了东西。
//   一个字段都没写         没有可比的东西。
//
// 只要有一个字面值和记录当前的值不同,这条命令就会改东西,照常画出。全都相同才叫它无操作 ——
// 这和 `transitionIsLegal` 拒绝「迁移到自己已经在的状态」是同一条规则,换了一种步骤类型。
export function actionWriteEffects(action, workflows = []) {
  const bound = boundWorkflows(action, workflows);
  const steps = bound.flatMap(workflow => workflow.steps ?? []);
  if (steps.length === 0 || !steps.every(step => step?.type === 'update_record')) return [];
  const effects = [];
  for (const step of steps) {
    const values = step?.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return [];
    for (const [field, to] of Object.entries(values)) {
      // 字面量:字符串里不能有模板洞、也不能以 `$` 开头(`$now`、`$user.id`)。其余标量和 null
      // 都是字面量。对象和数组不判 —— 比较它们要定义深相等,而这里不需要那个能力。
      const literal = typeof to === 'string'
        ? !(to.includes('{{') || to.startsWith('$'))
        : (to === null || ['boolean', 'number'].includes(typeof to));
      if (!literal) return [];
      effects.push({ field, to });
    }
  }
  return effects;
}

// Whether running this command does nothing except move state.
//
// A delivered catalogue drew, on a `Published` product, the commands `[Archive, Archive]`
// -- once as the lifecycle stepper's `Published -> Archived` pill and once as the custom
// command bound to `wf-archive-product`. A `Draft` one read `[Publish, Publish]`. Two
// controls, one outcome, and nothing on screen said so; `unreachableCommandTargets` had
// no complaint because both were entirely legal.
//
// The duplicate can only be dropped if it really is one. `wf-archive-product`'s steps are
// `[set_state publishState -> Archived]` and nothing else, so its button and the pill are
// the same click. `wf-accept-quote`'s are `[set_state state -> Accepted, create_record
// CustomOrder]` -- hiding that one because a pill happens to reach `Accepted` would delete
// the only control in the product that creates the order, and it would do it silently.
//
// So: every step of every bound workflow must be `set_state`. `navigate_view` counts
// against it as much as `create_record` does -- a command that also takes you somewhere
// is not the pill beside it. With no steps at all the state change is the action's own
// `statusValue`, which is the whole of what it does.
//
// This says what the command *is*, not whether it duplicates anything. Which drawn
// transition it matches is the surface's question, because only the surface knows which
// transitions it drew; see `withoutDrawnTransitions` in `command-availability.ts`.
export function actionIsStateOnly(action, workflows = []) {
  const steps = boundWorkflows(action, workflows).flatMap(workflow => workflow.steps ?? []);
  if (steps.length > 0) return steps.every(step => step?.type === 'set_state');
  return typeof action?.statusValue === 'string';
}

// The URL a View answers at, when the request already said what it should be.
//
// A View's id is its route: `open-shell` writes `path: `/${view.id}`` and every reader
// downstream -- `ViewLink`, `route-reachability`, the browser pass -- resolves a
// destination through the View's declared `path`. That is a fine default and it is a
// lossy one, because `normalizeViewIds` above slugifies an id into one ascii segment. A
// request that states its own route tree therefore loses the tree: measured on the
// 59-module 宴请酒店 PRD, `/report/reserve` becomes the id `report-reserve` and the product
// answers at `/report-reserve`, and a review of the delivered console scored the routing
// dimension 5 of 15 with that exact pair as the evidence. Fifty-nine routes, fifty-nine
// flattened.
//
// So a View may carry `route`, and it is the path verbatim. Separate from `id` on purpose:
// the id is also the page filename and the component name, and both of those want one
// segment. Only the URL is a tree.
//
// Refused rather than repaired, because every rejection here is a route somebody wrote and
// this cannot know what they meant by it:
//
//   - not `/`-prefixed, or `/` itself -- `/` is the scaffolded redirect to the front door,
//     and `route-reachability` exempts it by name.
//   - a wouter parameter (`:id`, `*`, `?`) -- `undeclaredSurfaces` skips a parameterised
//     path as a detail route, so a View declared at one would be a destination no gate can
//     check.
//   - a segment with anything but ascii word characters, `.`, `_` or `-` -- a route is a
//     URL and a CJK one is percent-encoded by the time it reaches a log or a bug report.
//   - `/sign-in`, which the shell answers itself.
//   - a duplicate: two Views at one path is one View to the router, and the second is
//     unreachable. First writer keeps it.
//
// A refused route falls back to `/${view.id}` -- the product still works, at the URL it
// would have had anyway -- and the reason is returned so `derive` can print it.
const ROUTE_SEGMENT = /^[A-Za-z0-9._~-]+$/u;
const RESERVED_ROUTES = new Set(['/', '/sign-in']);

/** Why this `route` cannot be a path, or `null` when it can. */
export function routeRefusal(route) {
  if (typeof route !== 'string' || route.trim() === '') return 'not a string';
  const value = route.trim();
  if (!value.startsWith('/')) return 'does not start with `/`';
  if (RESERVED_ROUTES.has(value)) return `\`${value}\` is answered by the shell itself`;
  if (/[:*?]/u.test(value)) return 'is parameterised, which no gate can check as a destination';
  if (value.endsWith('/')) return 'ends in `/`';
  const segments = value.slice(1).split('/');
  for (const segment of segments) {
    if (!ROUTE_SEGMENT.test(segment)) {
      return `segment \`${segment}\` is not ascii url-safe (letters, digits, \`.\`, \`_\`, \`~\`, \`-\`)`;
    }
  }
  return null;
}

/**
 * Every View's path, keyed by id, honouring `route` where one is declared and usable.
 *
 * `route` or `path`, and one resolver for both, because a View is read at two stages and
 * carries a different key at each: `industry/final-app-definition.json` holds what the
 * payload declared (`route`), and the compiled `contract.ts` holds what this already
 * resolved (`path`). `route-reachability` reconciles those two against `App.tsx`, and when
 * it had its own `view.path ?? \`/${view.id}\`` it read the app-definition's Views — which
 * carry no `path` — and reported all 56 routed pages as unreachable at the id-paths they
 * no longer answer at. Both keys resolve here, to the same string, so there is nothing for
 * a second copy of the rule to disagree with.
 *
 * Returns `{ paths, refused }` — `refused` is one `{id, route, why}` per View whose
 * declared route was not taken, in declaration order, so a caller can report all of them
 * rather than the first.
 */
export function viewRoutePaths(views) {
  const paths = new Map();
  const refused = [];
  // 默认路径被别的 View 的声明 route 顶开、加了后缀的那些。规则本身没变(声明赢过默认),
  // 变的是它被说出来:实测一份律所载荷给 `case-detail` 写了 `route: "/cases"`,`cases`
  // 列表于是答在 `/cases-2`,导航跟着走,而按 id 猜地址的人(以及作者自己)打开 `/cases`
  // 看到的是详情页,静态门全绿。
  const shifted = [];
  const taken = new Set();
  // Two passes: an accepted route wins over a default that would collide with it, so a
  // View declaring `/order/reserved` is not blocked by an id that happened to slugify the
  // same way. Defaults are assigned second and suffixed if they must be.
  for (const view of views ?? []) {
    if (!view || typeof view !== 'object') continue;
    const declared = view.route ?? view.path;
    if (declared == null) continue;
    const route = String(declared).trim();
    const why = routeRefusal(declared) ?? (taken.has(route) ? 'is already answered by an earlier View' : null);
    if (why) {
      refused.push({ id: view.id, route: declared, why });
      continue;
    }
    taken.add(route);
    paths.set(view.id, route);
  }
  for (const view of views ?? []) {
    if (!view || typeof view !== 'object' || paths.has(view.id)) continue;
    let fallback = `/${view.id}`;
    for (let suffix = 2; taken.has(fallback); suffix += 1) fallback = `/${view.id}-${suffix}`;
    if (fallback !== `/${view.id}`) {
      const holder = [...paths.entries()].find(([, route]) => route === `/${view.id}`)?.[0] ?? null;
      shifted.push({ id: view.id, path: fallback, takenBy: holder });
    }
    taken.add(fallback);
    paths.set(view.id, fallback);
  }
  return { paths, refused, shifted };
}

// Which of the record's own columns the keyed detail route addresses it by.
//
// The second half of `viewRoutePaths` above, and the half that had no declaration at all.
// `render-app.mjs` emits `<path>/:record` for every Detail View and `entity-detail-view.tsx`
// resolves that segment by matching the record's id **and then any string field whose value
// equals it**. That fallback is what made `/memorial/joao-batista-da-silva` resolvable at
// all, and it is a guess with two costs a request cannot pay:
//
//   - it is not the author's column. A request asking for 「每个逝者一个独立 URL，形如
//     `/memorial/joao-batista-da-silva`」 means the slug, and the scan will happily resolve
//     the segment off 墓穴编号 or 全名 if either happens to hold that string first.
//   - the parameter is named `record` in every URL the product prints, so a shared link
//     reads `/memorial/:record` in the route table of a product whose whole point is that
//     the address is a person's name.
//
// So `routeParam` is declared, never inferred, and it is refused rather than repaired for
// the same reason a `route` is: the author wrote a column name and nothing here can know
// what they meant if it does not resolve. Three refusals, and the third is the one that
// matters:
//
//   - the View is not a single-record surface -- a List has no one record to address.
//   - the entity declares no such field, by `name` or by `label`.
//   - **the column is not unique across the entity's own declared identity rules.** Two
//     records sharing a slug make the detail page silently render the first of them, which
//     is the same class of failure `entity-detail-view.tsx` records for the missing-record
//     branch: showing somebody a *different* memorial than the URL named is worse than an
//     empty page, because nothing on the screen says it happened.
//
// Uniqueness is read off the declaration this payload already has, and there is exactly
// one: **`primaryField`**, which `primaryFieldRepeats: true` waives. No `unique` key was
// invented for this. That was the first cut and it is the wrong shape twice over: nothing in
// `domain-plan.mjs` compiles such a key, so it would reach `final-app-definition.json` and
// the server not at all -- the same silent-drop this whole lane is about -- and the repo
// already has the declaration. `primaryField` is what `demo-fixtures.ts` re-links relations
// by, what the seed reviewer refuses a duplicate of, and what every surface names a record
// by; a column the business allows to repeat says so with `primaryFieldRepeats`, which is
// itself documented as "the identity is what every surface names a record by, so two rows
// reading alike is a defect".
//
// The consequence for an author: addressing records by a slug means declaring the slug the
// `primaryField`. That is the correct forced choice rather than an inconvenience -- an
// address is an identity, and a product with two identities for one record has to say which
// one its links are about.
const SINGLE_RECORD_ARCHETYPES = new Set(['EntityDetail', 'DetailView', 'Detail']);

/** Whether this entity's declaration makes `fieldName` unique. */
export function fieldIsUniqueByDeclaration(entity, fieldName) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.primaryField !== fieldName) return false;
  return entity.primaryFieldRepeats !== true;
}

/** The declared field `reference` names on this entity, by `name` or by `label`. */
function resolveFieldName(entity, reference) {
  const key = String(reference ?? '').trim();
  if (key === '') return null;
  const fields = Array.isArray(entity?.fields) ? entity.fields : [];
  if (fields.some(field => field?.name === key)) return key;
  return fields.find(field => String(field?.label ?? '') === key)?.name ?? null;
}

/**
 * Every View's route parameter name, keyed by id, and why any declaration was refused.
 *
 * Returns `{ params, refused }` — `params` holds one entry per View that declared a usable
 * `routeParam`, `refused` one `{ id, routeParam, why }` per View whose declaration was not
 * taken, in declaration order. A View with no entry keeps today's `:record`, byte for byte.
 */
export function viewRouteParams(views, entities = []) {
  const params = new Map();
  const refused = [];
  const byName = new Map((entities ?? [])
    .filter(entity => entity && typeof entity === 'object')
    .map(entity => [entity.name, entity]));
  for (const view of views ?? []) {
    if (!view || typeof view !== 'object') continue;
    const declared = view.routeParam;
    if (declared == null) continue;
    const reference = String(declared).trim();
    const say = why => refused.push({ id: view.id, routeParam: declared, why });
    if (reference === '') {
      say('is empty; leave the key out to take the default `:record`');
      continue;
    }
    const archetype = view.type ?? view.archetype ?? null;
    if (!SINGLE_RECORD_ARCHETYPES.has(String(archetype))) {
      say(`is declared on a \`${archetype ?? 'EntityList'}\`, which has no single record to `
        + 'address; only a Detail surface answers at `<path>/:<param>`');
      continue;
    }
    const entityName = view.entity ?? (Array.isArray(view.entities) ? view.entities[0] : null);
    const entity = byName.get(entityName);
    if (!entity) {
      say(`names a column on "${entityName ?? '(no entity)'}", which no entity declares`);
      continue;
    }
    const fieldName = resolveFieldName(entity, reference);
    if (!fieldName) {
      const declaredFields = (entity.fields ?? [])
        .map(field => field?.name ?? field?.label).filter(Boolean).join(', ');
      say(`names no field on "${entity.name}", by name or by label. Declared: ${declaredFields}`);
      continue;
    }
    if (!fieldIsUniqueByDeclaration(entity, fieldName)) {
      say(`names "${entity.name}.${fieldName}", which nothing declares unique. Two records `
        + 'sharing that value make this page render the first of them and say nothing, so '
        + `declare it \`"primaryField": "${fieldName}"\` on "${entity.name}" before addressing `
        + 'records by it — an address is an identity. '
        + `(Currently \`primaryField\` is ${JSON.stringify(entity.primaryField ?? null)}`
        + `${entity.primaryFieldRepeats === true ? ' and `primaryFieldRepeats` waives it' : ''}.)`);
      continue;
    }
    params.set(view.id, fieldName);
  }
  return { params, refused };
}
