// Adding to the business truth the industry pack did not carry.
//
// The 416 offline packs are the asset this Skill exists to apply, and until this
// file existed they were also a ceiling. An entity the prompt named and the pack
// lacked could not be built: `domainPlan.entities` is compiled into the server and
// answers `Unknown entity: X` for anything else, the contract file that feeds it was
// guarded by a gate that failed on any change, and the only documented way out was
// hand-authoring a whole local pack and re-running `brief`.
//
// That reading was never the knowledge's own. Every pack ships an `authorityGuard`
// saying so in as many words: "if the explicit user prompt requests business
// changes, the generation AI may update entities, fields, relationships, statuses,
// transitions, workflows, authentication, owner scope, role permissions and Action
// authority together and keep all related references consistent." The pack is a
// floor to stand on. This is the command that treats it as one.
//
// It is cheap because the storage layer never had the constraint. Records live in
// one generic `manus_records(entity, data, ...)` table, not a table per entity, so
// adding an entity migrates nothing -- it recompiles a plan and rewrites two
// generated modules. What it will not do is change or remove anything the pack
// declared; that direction is still a defect and `contractGate` still fails it.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';
import { providerStripsField } from './fixture-integrity.mjs';
import {
  asciiSlug,
  assertCommandReferences,
  assertQueryReferences,
  normalizeContractEntries,
  normalizeViewIds,
} from './lib/contract-commands.mjs';
import { COLUMN_DIGEST_TAIL, columnNameOf } from './ingest.mjs';
import { readShippedContract, shippedContractPath } from './shipped-contract.mjs';

const ENTITY_NAME = /^[A-Z][A-Za-z0-9]*$/u;
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/u;
const VIEW_ID = /^[a-z0-9][a-z0-9-]*$/u;
const STATE_FIELD_TYPES = new Set(['status', 'state', 'lifecycle']);

class ExtendError extends Error {
  constructor(problems) {
    super(`EXTEND_INVALID: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
    this.problems = problems;
  }
}

function optionValues(field) {
  return (field.options ?? [])
    .map(option => (typeof option === 'string' ? option : option?.value))
    .filter(Boolean)
    .map(String);
}

function transitionFrom(transition) {
  const from = transition.from ?? [];
  return (Array.isArray(from) ? from : [from]).filter(Boolean).map(String);
}

// Everything that can be wrong, in one pass.
//
// Reported together rather than thrown at the first: an authoring round trip that
// fixes one problem and discovers the next costs a model turn each time, and the
// problems here are almost always independent.
// `rulesSupported` 是这两条路真正分岔的那一个键。`derive` **有** rules 的编译路径 ——
// 一份声明了 `effect.refuse` 的载荷,服务端 `record-invariants.ts` 真的会拒绝违规写入
// (实测:空 UF 被拒、入库条数大于获取条数被拒)。只有 `extend` 没有。所以这条拒绝必须
// 挂在调用方身上,不能挂在共用的校验器里 —— 挂错了,一个在**全新根**上第一次 derive、
// 而且照着 `payload derive` 的 `shape` 写了 `rules` 的作者,会拿到一句
// 「extend has no code path for `rules`」,而他根本没在 extend。
export function validateExtension(contract, payload, { rulesSupported = false } = {}) {
  const app = contract?.app ?? {};
  const problems = [];
  const existing = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
  const additions = payload.entities ?? [];
  const addedNames = new Set(additions.map(entity => entity?.name));
  const known = new Set([...existing.keys(), ...addedNames]);

  // `rules` 没有任何代码路径 —— 而 `nocode repair` 的应答 schema 明明把它列成可接受的答案
  // （`rules: "declarative executable rules"`）。于是一个 AI 修复轮可以交上一份 rules 补丁，
  // `extend` 回一句 `compiled` / `ok`，契约里什么都没多，那一轮就这么花掉了。
  //
  // 这和本文件下面刚补上的「字段改写」是同一个形状：能应用的就应用，不能应用的必须报错，
  // 绝不能返回成功却什么都没写（[[writer-reports-keys-it-never-wrote]]）。
  // 实现合并要动契约投影白名单和运行时三处，不是这里能顺手做的；所以先把谎话堵上，
  // 并且指向真正能改它的那条路。
  if (payload.rules !== undefined && !rulesSupported) {
    problems.push(
      'extend has no code path for `rules`: the patch would compile, report ok, and add '
      + 'nothing. Restate the domain with `redomain` to change rules, or drop the key',
    );
  }

  const COMMAND_KEYS = ['actions', 'queries', 'workflows'];
  const LAYOUT_KEYS = ['documents', 'reports'];
  // The kinds `integrations.ts` resolves an adapter for; anything else would compile to an
  // outbox row nothing ever sends.
  const INTEGRATION_KINDS = new Set(['feishu_todo', 'webhook', 'smtp', 'sms', 'in_app', 'mock']);
  const commands = COMMAND_KEYS.filter(key => (payload[key] ?? []).length > 0);
  // Role grants count as something to add. `contract-defects` tells a run whose roles
  // hold identical grants that "`forge extend` can grant a role something the others
  // lack", and a roles-only payload was the literal reading of that sentence -- it was
  // refused as empty, and there was no other command that could change a grant. A
  // derived domain reaches this every time: `derive` accepts a role list and writes
  // every one of them `access: "*"`, so the duplicate-projection warning is the default
  // state of the thing the recovery text points at.
  const roleGrants = Object.keys(payload.roles ?? {}).length > 0;
  // A landing move is something to add. It was not on this list and `extend` had no code
  // path for the key either, so «change where this role lands» had no command at all —
  // only a full `redomain`. See the apply block below for the measured case.
  const landingMoves = Object.keys(payload.roleLandingViews ?? {}).length > 0;
  // A printable layout is something to add. `documents` / `reports` had no code path here:
  // a documents-only payload was refused as empty, and the only way to give an app that
  // `scaffold` had already installed pdf-lib for (`NOCODE_EXPORT_SURFACE_UNDECLARED`) one
  // layout was a full `redomain`. Measured on a household expense tracker.
  const layouts = LAYOUT_KEYS.filter(key => (payload[key] ?? []).length > 0);
  // An outbound integration is something to add. `workflows` were accepted here while the
  // `integrations` a `notify` step names were not — so a workflow that sends anything could
  // be added in place, and the thing it sends through could only arrive by `redomain`.
  // Measured on an SMS panel: 16 requirement outcomes stayed `blocked` (integration.sms
  // undeclared) with the workflow already compiled.
  const integrations = Array.isArray(payload.integrations) ? payload.integrations.filter(Boolean) : [];
  // `navigation` is applied further down whenever it rides along with other content, but a
  // payload carrying only a navigation entry was refused here as empty -- so the one way to
  // surface an already-compiled View in the sidebar was to invent filler content beside it.
  const navigationEntries = Array.isArray(payload.navigation) ? payload.navigation.filter(Boolean) : [];
  if (
    additions.length === 0
    && (payload.views ?? []).length === 0
    && commands.length === 0
    && !roleGrants
    && !landingMoves
    && layouts.length === 0
    && integrations.length === 0
    && navigationEntries.length === 0
  ) {
    problems.push('nothing to add: pass at least one entity, view, action, query, workflow, document, report, integration, navigation entry or role grant');
  }
  {
    // Compared loosely (case, `_` vs `-`) because `normalizeViewIds` below renames underscored
    // and capitalised ids and moves navigation with them -- this check runs before that.
    const loose = id => String(id).toLowerCase().replaceAll('_', '-');
    const knownViews = new Set([...(app.views ?? []), ...(payload.views ?? [])].map(view => view?.id).filter(Boolean).map(loose));
    const listed = new Set((app.navigation ?? []).map(entry => entry?.view).filter(Boolean).map(loose));
    // `derive` hands navigation through here in the shapes a reader writes -- a bare view id,
    // `{ view }`, `{ viewId }`, or a group heading naming no view at all -- so only an entry
    // that names a view is judged, and it is judged against what the app will hold.
    const navigationViewOf = entry => typeof entry === 'string' ? entry
      : typeof entry?.view === 'string' ? entry.view
      : typeof entry?.viewId === 'string' ? entry.viewId : '';
    for (const entry of navigationEntries) {
      const viewId = navigationViewOf(entry);
      if (!viewId) continue;
      if (!knownViews.has(loose(viewId))) problems.push(`navigation entry names view ${viewId}, which neither the app nor this payload declares`);
      else if (listed.has(loose(viewId))) problems.push(`navigation already lists view ${viewId}`);
    }
  }
  {
    const declared = new Set((app.integrations ?? []).map(entry => entry?.id).filter(Boolean));
    for (const entry of integrations) {
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id) {
        problems.push('integration entries need an `id`');
        continue;
      }
      if (typeof entry.kind !== 'string' || !INTEGRATION_KINDS.has(entry.kind)) {
        problems.push(`integration ${entry.id} needs a \`kind\` in ${[...INTEGRATION_KINDS].join(' | ')}`);
      }
      if (declared.has(entry.id)) {
        problems.push(`integration ${entry.id} already exists; extend adds, it does not redefine`);
      }
    }
  }
  for (const key of LAYOUT_KEYS) {
    const declared = new Set((app[key] ?? []).map(entry => entry?.id).filter(Boolean));
    for (const entry of payload[key] ?? []) {
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id) {
        problems.push(`${key.slice(0, -1)} entries need an \`id\``);
        continue;
      }
      if (declared.has(entry.id)) {
        problems.push(`${key.slice(0, -1)} ${entry.id} already exists; extend adds, it does not redefine`);
      }
      const owners = key === 'documents'
        ? [entry.entity]
        : (Array.isArray(entry.sources) ? entry.sources.map(source => source?.entity) : []);
      for (const owner of owners) {
        if (typeof owner !== 'string' || !known.has(owner)) {
          problems.push(`${key.slice(0, -1)} ${entry.id} names entity ${String(owner)} which neither the contract nor this payload declares`);
        }
      }
    }
  }

  // The commands, which `extend` refused to carry at all until now: a domain that
  // needed one JSON Action had to go back through `derive` with the whole domain
  // rewritten around it. Ids are checked against what the contract already declares,
  // because adding is this command's whole remit and redefining is `contractGate`'s.
  for (const key of COMMAND_KEYS) {
    const declared = new Set(((app[key] ?? [])).map(entry => entry?.id).filter(Boolean));
    for (const entry of payload[key] ?? []) {
      const id = typeof entry === 'string' ? entry : entry?.id ?? entry?.label;
      if (id && declared.has(typeof entry === 'string' ? entry : entry?.id)) {
        problems.push(`${key.slice(0, -1)} ${entry?.id} already exists; extend adds, it does not redefine`);
      }
      // `source` on a query, `entity` on an action or a workflow.
      const entity = typeof entry === 'string' ? null : entry?.entity ?? entry?.source;
      if (entity && !known.has(entity)) {
        problems.push(`${key.slice(0, -1)} ${id} names entity ${entity}, which no entity declares`);
      }
    }
  }
  // A View reading a query nobody declares is `CONTRACT_LAYER_INVALID` at the next
  // scaffold, and `extend` can add both halves in one payload -- so the check runs over
  // the merged set rather than over either half.
  const queries = [...(app.queries ?? []), ...(payload.queries ?? [])]
    .map(entry => (typeof entry === 'string' ? { id: entry } : entry))
    .filter(entry => entry?.id);
  try {
    assertQueryReferences(payload.views ?? [], queries, { code: 'EXTEND_INVALID' });
  } catch (error) {
    problems.push(String(error.message).replace(/^EXTEND_INVALID: /u, ''));
  }

  for (const entity of additions) {
    const name = entity?.name;
    // Reported and then carried on with. Stopping here would hide every problem in
    // the entity's fields behind a name typo, which is the round-trip-per-problem
    // this function exists to avoid.
    if (!ENTITY_NAME.test(String(name ?? ''))) {
      problems.push(`entity name ${JSON.stringify(name)} must be PascalCase`);
    }
    const before = existing.get(name);
    const fields = entity.fields ?? [];
    if (fields.length === 0) problems.push(`${name} declares no fields`);
    const seen = new Set();
    for (const field of fields) {
      if (!FIELD_NAME.test(String(field?.name ?? ''))) {
        problems.push(`${name}.${field?.name} must be camelCase`);
        continue;
      }
      if (seen.has(field.name)) problems.push(`${name}.${field.name} is declared twice`);
      seen.add(field.name);
      if (!field.label) problems.push(`${name}.${field.name} has no label`);
      // `derive` 的第二道门,同一件事。
      //
      // `columnDigestLabels` 只在 `derive` 里跑,而附件的列同样可以从这里进来 —— 一份
      // 交付的设备台账每个表头都印着 `设备类型 string 12/12 2u`。剥掉而不是拒绝,和那边
      // 一样:剥完剩下的正是列名,这串尾巴没有任何产品会想要。
      if (COLUMN_DIGEST_TAIL.test(String(field.label ?? ''))) {
        const cleaned = columnNameOf(field.label);
        if (cleaned) field.label = cleaned;
      }
      // Adding a field to an existing entity is an addition. Redefining one is not,
      // and it is the shape of change `contractGate` exists to fail -- caught here,
      // where the fix is obvious, rather than two commands later against a digest.
      const wasField = (before?.fields ?? []).find(candidate => candidate.name === field.name);
      if (wasField && wasField.type !== field.type) {
        problems.push(
          `${name}.${field.name} already exists as ${wasField.type}; extend does not redefine `
          + 'declared fields, only add new ones',
        );
      }
      // 类型之外的改写也要报,而不是默默丢掉。
      //
      // 上面那条只比 `type`。于是一个只改 `label`(或 `required` / `options` / `currency`)
      // 的补丁通过校验、`extend` 返回 `{"status":"ok"}`、`repair` 打印 `"status":"compiled"`
      // 并列出 4 个重新生成的文件 —— 而那个字段一个字节都没变。调用方唯一能看见的信号是
      // `progress.progressed: false`,它长得跟「AI 答得不对」一模一样,于是那一轮 AI 预算
      // 就这么花掉了,下一轮多半再答一遍同样的补丁。
      //
      // 实测:`repair` 自己的 responseSchema 写着 `entities: "related entity amendments only"`
      // ——它主动邀请的正是这种补丁。一个把 `stockCode` 的标签从「库存代码」改成
      // 「库存代码（条形码）」的应答,compiled、无错、无警告,`final-app-definition.json` 里
      // 仍然是「库存代码」。
      //
      // 报错而不是实现它:`contractGate` 存在的理由就是挡下重定义,而这里正是「修法显而易见」
      // 的那一层。改既有字段的去处是 `redomain`(它换掉整份契约),不是 `extend`(它只做加法)。
      if (wasField && wasField.type === field.type) {
        const AMENDABLE = ['label', 'required', 'options', 'transitions', 'currency',
          'validation', 'derived', 'filledBy', 'relationEntity', 'min', 'max'];
        const changed = AMENDABLE.filter(key => field[key] !== undefined
          && JSON.stringify(field[key]) !== JSON.stringify(wasField[key]));
        if (changed.length > 0) {
          problems.push(
            `${name}.${field.name} already exists and this patch changes ${changed.join(', ')}; `
            + 'extend only adds, it never amends a declared field — the change would compile, '
            + 'report ok, and leave the field exactly as it was. Use `redomain` to restate '
            + 'the domain, or drop these keys and re-send only what is new',
          );
        }
      }
      if (field.type === 'relation' && !known.has(field.relationEntity)) {
        problems.push(
          `${name}.${field.name} relates to ${field.relationEntity ?? '(nothing)'}, which no `
          + 'entity declares',
        );
      }
      if (STATE_FIELD_TYPES.has(field.type)) {
        const states = optionValues(field);
        if (states.length === 0) problems.push(`${name}.${field.name} is a state field with no options`);
        for (const transition of field.transitions ?? []) {
          for (const state of [...transitionFrom(transition), transition.to]) {
            if (!states.includes(String(state))) {
              problems.push(`${name}.${field.name} transitions through ${state}, not one of its options`);
            }
          }
        }
      }
    }
    const primary = entity.primaryField;
    if (primary && !fields.some(field => field.name === primary) && !(before?.fields ?? []).some(field => field.name === primary)) {
      problems.push(`${name}.primaryField ${primary} is not one of its fields`);
    }

    // `stateField` names the field the lifecycle lives on, and nothing was checking
    // where it pointed. `{ stateField: 'note', fields: [{ name: 'note', type: 'text' }] }`
    // passed: the field-level check above only fires on a declared state *type*, so a
    // stateField naming a plain text field skipped every option and transition rule
    // and produced an entity whose lifecycle has no states -- an empty board, and a
    // state-transition check with nothing to find.
    const stateFieldName = entity.stateField;
    if (stateFieldName) {
      const stateField = fields.find(field => field.name === stateFieldName)
        ?? (before?.fields ?? []).find(field => field.name === stateFieldName);
      if (!stateField) {
        problems.push(`${name}.stateField ${stateFieldName} is not one of its fields`);
      } else if (optionValues(stateField).length === 0) {
        problems.push(
          `${name}.stateField ${stateFieldName} declares no options, so the entity has a `
          + 'lifecycle with no states',
        );
      }
    }

    // Adding fields to an entity the pack already declares is a supported move, and
    // `before` is how it is supported. What is not supported is the identity coming
    // with it: a payload naming an existing entity carries its own label,
    // primaryField and stateField, and those were dropped without a word -- so an
    // author who meant a *new* entity and picked a taken name got a stray field
    // grafted onto the pack's, and a success report saying so in a shape they did
    // not ask for.
    if (before) {
      for (const [key, value] of [
        ['label', entity.label],
        ['primaryField', primary],
        ['stateField', stateFieldName],
      ]) {
        if (value && before[key] && value !== before[key]) {
          problems.push(
            `${name} already exists with ${key} ${JSON.stringify(before[key])}; extend adds `
            + `fields to it and cannot redeclare ${key} as ${JSON.stringify(value)}. Use a `
            + 'different name for a new entity.',
          );
        }
      }
    }
  }

  const viewIds = new Set((app.views ?? []).map(view => view.id));
  for (const view of payload.views ?? []) {
    if (!VIEW_ID.test(String(view?.id ?? ''))) {
      // Both callers run the payload's Views through `normalizeViewIds` first, so a
      // separator or a capital never reaches here -- `supplier_payables` arrives as
      // `supplier-payables`, renamed and reported. What still reaches here is an id no
      // ascii can be made of, and the id is a route path segment and a generated
      // filename, so there is nothing to do but say what to write instead of it.
      const suggestion = asciiSlug(view?.id) ?? asciiSlug(view?.title ?? view?.label);
      problems.push(
        `view id ${JSON.stringify(view?.id)} must be kebab-case -- lowercase ascii `
        + 'letters, digits and hyphens, because it is the route path this View is '
        + 'addressed by and the file it is generated into. '
        + (suggestion
          ? `Write ${JSON.stringify(suggestion)}.`
          : 'Give it an ascii id and keep the words in `title`, which is what a reader '
            + 'sees.'),
      );
      continue;
    }
    // `{ id, actions }` on a View the contract already declares adds those actions to
    // it. Everything else about an existing View is a redefinition and stays refused.
    //
    // Without this there was no command for it. Browser QA never exercises a create or
    // update control on a View that does not declare the action -- "a visible business
    // control outside that flow is never exercised" -- so every such button is reported
    // `unverifiedBusinessActionTargets`, and `derive` does not document that a View may
    // carry `actions` at all. A domain authored by `derive` therefore ships every create
    // button unverifiable, and the only way to add one was to re-derive the whole domain
    // and lose every authored page.
    if (viewIds.has(view.id)) {
      const keys = Object.keys(view).filter(key => key !== 'id');
      const actionsOnly = keys.length === 1
        && keys[0] === 'actions'
        && Array.isArray(view.actions)
        && view.actions.length > 0;
      if (!actionsOnly) {
        problems.push(
          `view ${view.id} already exists — pass { id, actions } to add actions to it, `
          + 'and nothing else',
        );
      }
      continue;
    }
    viewIds.add(view.id);
    if (view.entity && !known.has(view.entity)) {
      problems.push(`view ${view.id} renders ${view.entity}, which no entity declares`);
    }
  }

  if (problems.length > 0) throw new ExtendError(problems);
}

// Columns, because an `EntityList` without them is held to an empty projection.
//
// Browser QA computes `exactFieldProjection` for every `EntityList` and fails any
// visible column outside the view's declared list -- so a View extended without
// `columns` declares nothing, and every field the page renders comes back as
// `has unexpected visible fields:residentNo,name,careLevel,status,...`: the entity's
// own fields, reported as trespassers. Measured on a run that extended six Views; all
// six failed, and the pages were correct.
//
// The default is deliberately short. Every declared column must also be *rendered* --
// `did not render declared field` is the other half of the same check -- so declaring
// the whole entity forces every field onto the list. Identity, state, and up to three
// more scalar fields is a list a table can carry at both viewports. Pass `columns`
// explicitly to say something else.
//
// And never a column the seeder refuses to fill. `buildPlannedFixtures` drops every
// `email` / `phone` / `sensitive` field before a record is written, and the fixtures gate
// reads the same predicate (`providerStripsField`) to fail a View that foregrounds one.
// Measured on an HR delivery: `extend` added a Chart on 候选人, inferred
// `applicantName, stage, phone, email, resume`, and `verify` came back blocked on the two
// columns this very function had chosen — a gate failure the author never wrote.
const COLUMN_LIMIT = 5;
export function withColumns(view, app) {
  if (Array.isArray(view.columns) && view.columns.length > 0) return view;
  const entity = (app.entities ?? []).find(item => item.name === view.entity);
  if (!entity) return view;
  const fields = entity.fields ?? [];
  const stateField = entity.stateField
    ?? fields.find(field => field.type === 'status')?.name
    ?? null;
  const lead = [entity.primaryField, stateField].filter(Boolean);
  const rest = fields
    .filter(field => !lead.includes(field.name))
    .filter(field => !['relation', 'richText', 'image', 'user', 'createdTime'].includes(field.type))
    .filter(field => !providerStripsField(field))
    .filter(field => field.name !== 'tenant')
    .map(field => field.name);
  return { ...view, columns: [...lead, ...rest].slice(0, COLUMN_LIMIT) };
}

// A role with an explicit `entities` map denies anything not listed -- the server's
// `roleEntityPolicy` returns null and every permission is false. So an entity added
// without grants is invisible to every role that is not `access: '*'`: it compiles,
// it routes, it renders an empty list, and nothing anywhere says why.
//
// The default mirrors the entity's relation parent, because a child of something a
// role can already reach is almost always reachable on the same terms. Where there is
// no parent it is read-only, which is the safe half of wrong. Either way it is
// returned and reported rather than applied quietly.
export function grantsFor(app, entity, requested = {}) {
  const applied = {};
  const parent = (entity.fields ?? []).find(field => field.type === 'relation')?.relationEntity;
  for (const [roleId, role] of Object.entries(app.roles?.roles ?? {})) {
    if (role?.access === '*') continue;
    if (!role?.entities || typeof role.entities !== 'object') continue;
    const explicit = requested[roleId]?.[entity.name];
    const inherited = parent ? role.entities[parent] : null;
    const grant = explicit
      ?? (inherited && typeof inherited === 'object' ? { ...inherited } : null)
      ?? { read: true, create: false, update: false, delete: false };
    applied[roleId] = {
      grant,
      source: explicit ? 'requested' : inherited ? `inherited from ${parent}` : 'read-only default',
    };
  }
  return applied;
}

function mergeEntity(before, addition) {
  if (!before) return { ...addition };
  const fields = [...(before.fields ?? [])];
  for (const field of addition.fields ?? []) {
    if (!fields.some(candidate => candidate.name === field.name)) fields.push(field);
  }
  return {
    ...before,
    ...(addition.primaryField ? { primaryField: addition.primaryField } : {}),
    ...(addition.stateField ? { stateField: addition.stateField } : {}),
    fields,
  };
}

// One role's grants on entities the contract already declares, narrowed to what a
// grant may say.
//
// Exported because the whole of this defect was a key list: the object literal named the
// four CRUD verbs, and `payload-help.mjs` documents six authorities on this very command
// -- "a role's `actions` and `transitions` ... are two more authorities beside the four
// CRUD verbs, neither implied by any of them or by each other". A caller who wrote what
// the help told them to write had both dropped, and `regrants` still counted the entities
// it scoped, so the answer said the grant landed.
//
// Measured on a delivered fitness console. `WorkoutPlan` declares
// draft->active->completed->archived, the trainer held `update: true`, and `extend` was
// handed `transitions: true` for it. The report read `{trainer: 3, student: 1}`; the
// regenerated `plan.ts` carried neither key; every transition control rendered
// permanently disabled and `manusDomain.transition` answered 403 `Role is not allowed to
// run transition Ativar plano on WorkoutPlan`. The run then hand-patched the compiled
// plan, and the next `extend` call overwrote the patch.
//
// The four verbs are coerced to booleans because that is what they have always been.
// `transitions` and `actions` are carried through as authored: `derive`'s own `verbFlags`
// passes an object grant through untouched, so `true` and the array form
// (`["active", "completed"]`, naming which targets) both already compile, and coercing
// here would silently widen an array to everything. Absent stays absent -- a grant that
// says nothing about them still denies them.
export function scopedRoleGrants(grants, entityNames) {
  const scoped = {};
  for (const [entityName, grant] of Object.entries(grants ?? {})) {
    if (!entityNames.has(entityName)) continue;
    // A row-scope expression is a grant, and `=== true` read it as a refusal.
    //
    // `derive` documents the four verbs as `true`/`false` *or* an owner-scope expression
    // (`"record.ownerId == user.id"`), and `isScopedPermission` in the adapter's
    // `repository.ts` folds exactly that string per row. Here every non-`true` value
    // collapsed to `false`, so re-granting a role -- which a caller must do in full, since
    // this replaces the entity's grant rather than merging into it -- turned a scoped read
    // into no access at all. The symptom is the one this file's other authorities produced:
    // `regrants` counts the entity as scoped, the answer reads applied, and the role's
    // pages come back empty.
    //
    // Only a non-empty string passes; a number, an object or an empty string stays the
    // boolean refusal it was, because none of those is a scope the runtime can evaluate.
    const verb = value => (value === true ? true
      : typeof value === 'string' && value.length > 0 ? value : false);
    scoped[entityName] = {
      read: verb(grant?.read),
      create: verb(grant?.create),
      update: verb(grant?.update),
      delete: verb(grant?.delete),
      ...(grant?.transitions === undefined ? {} : { transitions: grant.transitions }),
      ...(grant?.actions === undefined ? {} : { actions: grant.actions }),
    };
  }
  return scoped;
}

export async function extendContract(appRoot, payload) {
  const contract = await readShippedContract(appRoot);
  // Before validation, because an id `derive` would have slugged and `extend` refused
  // is the same id arriving by the other route.
  const viewIdNotes = [];
  payload = { ...payload, ...normalizeViewIds(payload.views, payload.navigation, viewIdNotes) };
  validateExtension(contract, payload);

  const app = contract.app;
  const grantReport = {};
  const addedEntities = [];
  const addedFields = [];

  // A grant on an entity the contract already declares. `grantsFor` below only runs
  // for entities this call adds, so until now `roles` could not change what an
  // existing role may reach -- and a role written `access: "*"` was skipped even
  // there. Both together left `duplicateRoleProjections` with no command behind its
  // own recovery text: eight personas that hold `*` render one product, the browser
  // pass reports `role-product-projection-did-not-change` for every one of them, and
  // no page edit can answer it. An explicit grant map replaces `access: "*"` for that
  // role, because a role that names what it may reach is no longer unrestricted.
  const regrants = {};
  for (const [roleId, grants] of Object.entries(payload.roles ?? {})) {
    const role = app.roles?.roles?.[roleId];
    if (!role || !grants || typeof grants !== 'object') continue;
    const scoped = scopedRoleGrants(grants, new Set((app.entities ?? []).map(entity => entity.name)));
    if (Object.keys(scoped).length === 0) continue;
    role.entities = { ...(role.entities ?? {}), ...scoped };
    delete role.access;
    regrants[roleId] = Object.entries(scoped).filter(([, grant]) => grant.read).length;
  }

  for (const addition of payload.entities ?? []) {
    const index = (app.entities ?? []).findIndex(entity => entity.name === addition.name);
    const before = index === -1 ? null : app.entities[index];
    const merged = mergeEntity(before, addition);
    if (index === -1) {
      app.entities = [...(app.entities ?? []), merged];
      addedEntities.push(addition.name);
      const grants = grantsFor(app, merged, payload.roles ?? {});
      grantReport[addition.name] = Object.fromEntries(
        Object.entries(grants).map(([role, { source }]) => [role, source]),
      );
      for (const [roleId, { grant }] of Object.entries(grants)) {
        app.roles.roles[roleId].entities[addition.name] = grant;
      }
    } else {
      const was = new Set((before.fields ?? []).map(field => field.name));
      for (const field of addition.fields ?? []) {
        if (!was.has(field.name)) addedFields.push(`${addition.name}.${field.name}`);
      }
      app.entities[index] = merged;
    }
    // Relationships are what `rankSupplements`, the domain plan and the brief's
    // relation lines all read; an entity added without them is an island.
    for (const field of merged.fields ?? []) {
      if (field.type !== 'relation' || !field.relationEntity) continue;
      // Same keys the shipped packs use. `{from, field, to}` here was read by nothing:
      // the compiler's coverage pass builds its requirement id from `sourceEntity` /
      // `sourceField` / `targetEntity`, so an extended relation was carried into the
      // contract as `undefined.undefined->undefined` -- silent with one, and a hard
      // `duplicate requirement id` with two.
      const relationship = {
        sourceEntity: merged.name,
        sourceField: field.name,
        targetEntity: field.relationEntity,
        type: 'relation',
      };
      const already = (app.relationships ?? []).some(
        item => (item.sourceEntity ?? item.from) === relationship.sourceEntity
          && (item.sourceField ?? item.field) === relationship.sourceField,
      );
      if (!already) app.relationships = [...(app.relationships ?? []), relationship];
    }
  }

  const addedViews = [];
  const addedViewActions = [];
  for (const view of payload.views ?? []) {
    const index = (app.views ?? []).findIndex(item => item.id === view.id);
    if (index !== -1) {
      const before = app.views[index];
      const merged = [...new Set([...(before.actions ?? []), ...(view.actions ?? [])])];
      app.views[index] = { ...before, actions: merged };
      for (const action of view.actions ?? []) addedViewActions.push(`${view.id}:${action}`);
      continue;
    }
    app.views = [...(app.views ?? []), withColumns(view, app)];
    addedViews.push(view.id);
  }
  for (const entry of payload.navigation ?? []) {
    // `derive` 给没写 label 的导航条目补 `view.title`（derive-domain.mjs），这里此前原样推进去，
    // 于是 extend 加的页面在侧栏里印的是 id：实测一份销售台加了 `graficos`，导航上就叫「graficos」，
    // 其余十二项都是标题。同一个回落，同一处补。
    const titled = entry?.label || !entry?.view
      ? entry
      : { ...entry, label: (app.views ?? []).find(view => view?.id === entry.view)?.title ?? entry.view };
    app.navigation = [...(app.navigation ?? []), titled];
  }

  // Where each role's home redirect goes. `derive` writes this key and, until now, nothing
  // else could: `extend` had no code path for it at all, so a payload carrying only it was
  // refused as empty and a payload carrying it beside a view had it silently dropped. The
  // only way to move a landing was `redomain` — replaying the whole domain to change one
  // string.
  //
  // The measured case is the delivery protocol every evaluated request ends with: a table
  // naming each eval account's expected landing, almost always `/dashboard`. A product that
  // sent its accountant to the journal list instead — a defensible choice about the product,
  // and the wrong answer to the protocol — had no command that could correct it.
  //
  // Merged per role rather than replaced, which is what adding means here: a role this
  // payload does not name keeps the landing it had.
  const landings = payload.roleLandingViews;
  const movedLandings = [];
  if (landings && typeof landings === 'object' && !Array.isArray(landings)) {
    // Every View this contract has *after* the additions above, so a payload may add a View
    // and land a role on it in one call.
    const declaredViews = new Set((app.views ?? []).map(view => view?.id).filter(Boolean));
    // A landing naming a View this contract does not have is a redirect into a 404.
    // Refused rather than written, the same way every other reference in this file is.
    const unknown = Object.entries(landings)
      .filter(([, view]) => typeof view !== 'string' || !declaredViews.has(view))
      .map(([role, view]) => `roleLandingViews.${role}: no View "${String(view)}" in this contract`);
    if (unknown.length > 0) throw new ExtendError(unknown);
    for (const [role, view] of Object.entries(landings)) {
      app.roleLandingViews = { ...(app.roleLandingViews ?? {}), [role]: view };
      movedLandings.push(`${role} → ${view}`);
    }
  }

  // Normalized the same way `derive` normalizes them, by the same function: a bare
  // string or an entry with no `id` reaches the generated `contract.ts` as an
  // `ActionContract` missing its `id`, and the generated app fails its own typecheck.
  const entityNames = new Set((app.entities ?? []).map(entity => entity.name));
  const commandNotes = [];
  const addedCommands = {};
  for (const key of ['actions', 'queries', 'workflows']) {
    const additions = normalizeContractEntries(
      key.slice(0, -1), payload[key], entityNames, commandNotes, { code: 'EXTEND_INVALID' },
    );
    if (additions.length === 0) continue;
    app[key] = [...(app[key] ?? []), ...additions];
    addedCommands[key] = additions.map(entry => entry.id);
  }
  // Over the merged set, for the same reason the query check runs over one: `extend` can
  // add an action and the workflow it runs in the same payload, and it can also add either
  // half against one the contract already carries. Both references are slugged on the
  // declaration side and neither on the reference side, so a self-consistent snake_case
  // payload compiles to a command bound to nothing that still answers 200.
  assertCommandReferences(app.actions ?? [], app.workflows ?? [], { code: 'EXTEND_INVALID' });
  // Layouts ride the same recompile as commands: `compileDomainPlan` reads `app.documents`
  // and `app.reports` off the definition, so appending here is the whole of it.
  const addedLayouts = {};
  for (const key of ['documents', 'reports']) {
    const entries = (payload[key] ?? []).filter(entry => entry && typeof entry === 'object' && typeof entry.id === 'string');
    if (entries.length === 0) continue;
    app[key] = [...(app[key] ?? []), ...entries];
    addedLayouts[key] = entries.map(entry => entry.id);
  }
  // Integrations ride the same recompile: `compileDomainPlan` reads `app.integrations`, and
  // `requirement-trace` reads the declaration off the definition (`integrations.some(kind)`),
  // so appending here is what turns an `integration.<kind>` outcome from blocked to executable.
  {
    const entries = (Array.isArray(payload.integrations) ? payload.integrations : [])
      .filter(entry => entry && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.kind === 'string');
    if (entries.length > 0) {
      app.integrations = [...(app.integrations ?? []), ...entries];
      addedLayouts.integrations = entries.map(entry => entry.id);
    }
  }

  await writeFile(shippedContractPath(appRoot), `${JSON.stringify(contract, null, 2)}\n`);

  const regenerated = await recompileFromContract(appRoot, contract);

  return {
    status: 'ok',
    added: {
      ...(addedEntities.length > 0 ? { entities: addedEntities } : {}),
      ...(addedFields.length > 0 ? { fields: addedFields } : {}),
      ...(addedViews.length > 0 ? { views: addedViews } : {}),
      ...(addedViewActions.length > 0 ? { viewActions: addedViewActions } : {}),
      ...addedCommands,
      ...addedLayouts,
      // Reported, never silent: a landing that moved and said nothing is indistinguishable
      // from the key being dropped, which is exactly what this command used to do with it.
      ...(movedLandings.length > 0 ? { roleLandings: movedLandings } : {}),
    },
    ...(commandNotes.length > 0 ? { ids: `synthesized: ${commandNotes.join(', ')}` } : {}),
    // Named for the same reason the command ids are: the id is what the route, the
    // generated page file and every navigation entry address this View by, and it is
    // no longer the string the payload wrote.
    ...(viewIdNotes.length > 0
      ? { viewIds: `normalized to kebab-case: ${viewIdNotes.join(', ')}` }
      : {}),
    // Named because a silently-applied permission default is how an entity ends up
    // rendering an empty list for every role with no explanation anywhere.
    grants: grantReport,
    ...(Object.keys(regrants).length > 0 ? { regrants } : {}),
    ...regenerated,
  };
}

// The two generated modules and the client contract, rebuilt from the merged file.
//
// `planModule` and the conformance module are inlined rather than imported: they are
// private to the other skill's `compile-database-provider.mjs`, which does far more
// than this needs (it copies the whole provider adapter and rewrites `routers.ts`).
// Both are one JSON embed, and both are rebuilt from the same plan so they cannot
// disagree with each other.
// Exported because `scaffold` recompiles the same way when it restores a pruned View:
// the contract changed on disk and the domain plan, the projections and the client
// contract have to follow it. Two implementations of that would drift.
// The evaluation door stays where the delivery put it.
//
// `evalAccess` is synthesized from the contract digest when the payload declares none, so
// every byte `extend` adds moves the passcode. Measured on an HR delivery: `extend` added
// 内推记录, `plan.ts` came back with a new passcode, `industry/domain-plan.json` — which
// `preview`, `smoke`, `handover` and the seed replay all read — kept the old one, and
// `smoke` reported every role as `persona-unbound` against a server that had done nothing
// wrong. Pinning the previous door into the contract before recompiling keeps the passcode
// a function of the contract (`verifyDomainPlan` still recompiles and compares) while the
// URL already handed over keeps opening. Authored doors and `evalAccess: false` are left
// exactly as written.
export function keepEvaluationDoor(contract, previousPlan) {
  const app = contract?.app;
  if (!app || typeof app !== 'object') return { status: 'none' };
  if (app.evalAccess === false) return { status: 'declined' };
  const given = app.evalAccess;
  if (given && typeof given === 'object' && Array.isArray(given.accounts) && given.accounts.length > 0) {
    return { status: 'authored' };
  }
  const door = previousPlan?.evalAccess;
  if (!door || typeof door !== 'object' || !Array.isArray(door.accounts)) return { status: 'none' };
  const rolesMap = app.roles?.roles && typeof app.roles.roles === 'object' ? app.roles.roles : (app.roles ?? {});
  const declared = new Set(Object.keys(rolesMap).filter(key => key !== 'defaultRole'));
  const accounts = door.accounts.filter(account => account && typeof account === 'object'
    && typeof account.identifier === 'string' && account.identifier.trim()
    && typeof account.role === 'string' && declared.has(account.role));
  if (accounts.length === 0) return { status: 'none' };
  const shared = (typeof door.passcodeHash === 'string' && door.passcodeHash)
    || (typeof door.passcode === 'string' && door.passcode.trim());
  const everyOwn = accounts.every(account => (typeof account.passcode === 'string' && account.passcode)
    || (typeof account.passcodeHash === 'string' && account.passcodeHash));
  if (!shared && !everyOwn) return { status: 'none' };
  // `scope` is recomputed from the contract's own shape on every compile; everything else
  // the authored branch reads (`passcode` / `passcodeHash`, `pinHash`, `idleMs`,
  // `credentialAdminRoles`, `loginPath`, each account's own keys) is carried verbatim.
  const { scope, ...kept } = door;
  app.evalAccess = { ...kept, accounts };
  return { status: 'kept', accounts: accounts.map(account => account.identifier) };
}

export async function recompileFromContract(appRoot, contract) {
  const { scripts } = await assetPaths();
  const domainPlanPath = path.join(appRoot, 'industry/domain-plan.json');
  const previousPlan = await readFile(domainPlanPath, 'utf8').then(JSON.parse).catch(() => null);
  const door = keepEvaluationDoor(contract, previousPlan);
  if (door.status === 'kept') {
    // The pinned door has to reach the shipped contract too, or the next `extend` reads a
    // contract without it and moves the passcode after all.
    await writeFile(shippedContractPath(appRoot), `${JSON.stringify(contract, null, 2)}\n`);
  }
  const [{ compileDomainPlan, verifyDomainPlan }, { createContractLayerProjections }] =
    await Promise.all([
      import(path.join(scripts, 'domain-plan.mjs')),
      import(path.join(scripts, 'contract-layer-projections.mjs')),
    ]);

  const layers = createContractLayerProjections(contract);
  const plan = compileDomainPlan(layers.domain, { template: 'web-db-user' });
  const mismatch = verifyDomainPlan(layers.domain, plan);
  if (Array.isArray(mismatch) && mismatch.length > 0) {
    throw new ExtendError([`the recompiled domain plan does not match the contract: ${mismatch.slice(0, 3).join('; ')}`]);
  }

  const domainRoot = path.join(appRoot, 'server/manus-domain');
  await writeFile(
    path.join(domainRoot, 'plan.ts'),
    `import type { DomainPlan } from './types';\n\nexport const domainPlan: DomainPlan = ${JSON.stringify(plan, null, 2)};\n`,
  );
  await writeFile(
    path.join(domainRoot, 'contract.conformance.test.ts'),
    `import { describe, expect, it } from 'vitest';\n`
    + `import { domainPlan } from './plan';\n\n`
    + `const expectedContractEvidence = ${JSON.stringify(plan, null, 2)} as const;\n\n`
    + `describe('compiled industry contract', () => {\n`
    + `  it('projects every declared entity, field, policy, action, and state flow into the server plan', () => {\n`
    + `    expect(domainPlan.contractDigest).toBe(expectedContractEvidence.contractDigest);\n`
    + `    expect(domainPlan.entities.map(entity => entity.name)).toEqual(expectedContractEvidence.entities.map(entity => entity.name));\n`
    + `  });\n});\n`,
  );
  await writeFile(path.join(appRoot, 'industry/domain-contract.json'), `${JSON.stringify(layers.domain, null, 2)}\n`);
  // The plan the *runtime tooling* reads. `plan.ts` is what the server compiles in;
  // `industry/domain-plan.json` is what `preview`, `smoke`, `handover`, the seed replay and
  // the fixtures gate read, and until this line `extend` rewrote the first and left the second
  // at scaffold time. Measured on an HR delivery: the entity `extend` added was absent from
  // the replay's plan, so all six of its seed rows were dropped as
  // `data[entity.primaryField] === undefined` and the seeding gate blamed the payload.
  await writeFile(domainPlanPath, `${JSON.stringify(plan, null, 2)}\n`);

  const { writeClientContract, writeViewStubs } = await import('./open-shell.mjs');
  const client = await writeClientContract(appRoot, contract);
  const stubs = await writeViewStubs(appRoot, contract, { onlyMissing: true });

  return {
    regenerated: [
      'server/manus-domain/plan.ts',
      'server/manus-domain/contract.conformance.test.ts',
      'industry/domain-contract.json',
      'industry/domain-plan.json',
      'client/src/contract.ts',
      ...stubs.written,
    ],
    entities: client.counts.entities,
    // Said out loud, because a door that moved and said nothing is what this used to do.
    evaluationDoor: door.status === 'kept'
      ? `kept: the passcode and ${door.accounts.length} account(s) from before this extend still open the product`
      : door.status,
    ...(stubs.routes.length > 0
      ? {
        // Not written for you: `App.tsx` is authored by the time anyone runs this, and
        // rewriting it would throw the product's shell away to add a route.
        addTheseRoutes: stubs.routes,
        note: 'Add these routes to client/src/App.tsx yourself — it is yours by now, '
          + 'and regenerating it would discard the shell you wrote.',
      }
      : {}),
  };
}
