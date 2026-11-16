import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validatePageFamilyPlan } from './page-family-plan.mjs';
// The rule for what the provider will not seed, from the module that also decides
// which columns a surface may then foreground -- dropping the value and dropping the
// column are one decision, and a second copy of the predicate is how they drift apart.
import { providerStripsField } from './surface-projection.mjs';

const MAX_VIEW_BATCH = 8;
// A lease is spent in Views but it is *written* in files: every distinct family slice
// in a batch is one more page the Worker authors from scratch in a single turn, on top
// of the brief it just read. A three-View batch spanning three slices is heavier than a
// five-View batch spanning one, and the three-slice shape is where a run stalls out
// mid-turn. Cap the slices instead of the Views alone.
const MAX_SLICE_BATCH = 2;
// What belongs to one person, and therefore may not be invented for a demo.
//
// The list started from who a record is *about* -- a patient, a customer, a lead -- and
// missed the records a person owns. A ToC shop run hit both halves of that in two rounds:
// `Order` was refused as transactional and told to use `empty-state`, and then
// `DeliveryAddress`, `CartItem` and two others came back as "publicly readable directory
// entity ... requires initial records". A delivery address is someone's home and a cart is
// someone's session; the flow was forbidding invented orders while demanding invented
// addresses, which is the rule contradicting its own reason.
//
// Narrow on purpose. `收货地址` and not `地址`, because `门店地址` is the shop's own and is
// catalogue data. `购物车` and `收藏` are always one person's. A review, a rating and a
// coupon are not on this list: a demo shop showing sample reviews and offers is normal,
// and only records a person submitted about themselves are refused here.
// `cart(?![ae])`: `cart` alone also matched Portuguese/Italian/Spanish *carta* (a letter, a
// restaurant menu, a card) and *cartera* -- a romantic site's 「Carta para Jupter」 was refused
// as a shopping cart. `ShoppingCart` / `CartItem` still match; only the Romance word is released.
const STRICTLY_PRIVATE_ENTITY =
  /patient|customer|contact|lead|employee|user|account|audit|cart(?![ae])|basket|wishlist|favou?rite|(?:delivery|shipping|billing|home)[\s_-]*address|患者|客户|联系人|线索|员工|用户|账户|审计|购物车|收藏|心愿单|(?:收货|配送|收件|账单)地址/iu;
// A record whose subject is a rule, not a person.
//
// `STRICTLY_PRIVATE_ENTITY` matches anywhere in the name and the label, which is what it
// has to do -- `PatientCase · 病例` and `SubscriberLead · Reader update` both name a person
// only in the name. The cost is that the private word may be a *qualifier* rather than the
// subject: `AccountPolicy · 租户业务参数` is a tenant's configuration, `CustomerCategory ·
// 客户分类` is a lookup table, and neither is a record anybody submitted about themselves.
// Measured, on a real derived domain: `AccountPolicy` planned four records and seeded none,
// so every page of it opened empty, and the seeding gate reported it as the only thing
// blocking a verify.
//
// The head noun decides, and it is read off the *label* -- the human name -- falling back
// to the entity name only where there is no label. Not "contains a configuration word":
// `PolicyCustomer` would be a customer, and 客户保单 is somebody's insurance contract.
//
// Calibrated against the 416-pack corpus rather than reasoned about: 1,186 distinct
// entities, 86 of which `STRICTLY_PRIVATE_ENTITY` matches, and this releases **none of
// them**. Nineteen corpus entities do carry a configuration head (`AccessPolicy · 访问策略`,
// `SystemSetting · 系统设置`, `ApprovalPolicy · 路由规则`), so the shape is real and
// represented there; it simply never collides with a private word in an authored pack. The
// collision is what a domain derived from a scraped PRD produces.
//
// An earlier attempt released a private entity whose *label* did not match while its name
// did. The corpus refused it outright: 22 entities have that shape and almost all are real
// -- `PatientCase · 病例`, `PatientAppointment · 就诊预约`, `Customer · 游客`, and every
// `*Lead · 咨询/委托`. Measuring is what killed it.
//
// `policy` is not in the English half on purpose. An insurance policy is a customer's
// contract, and `InsurancePolicy` is a corpus entity. 策略 carries no such reading, and a
// governance policy labelled in English still lands here through 设置/参数/规则 or is left
// refused -- which is the safe direction.
const CONFIGURATION_SUBJECT =
  /(?:settings?|configs?|configurations?|parameters?|preferences?|templates?|rules?|types?|categor(?:y|ies)|tiers?|levels?|quotas?|permissions?)$|(?:参数|设置|配置|策略|模板|规则|类型|分类|等级|权限|配额)$/iu;

/**
 * `STRICTLY_PRIVATE_ENTITY`, minus the records whose subject is a rule.
 *
 * One function so the two questions this file asks -- may it be seeded, and is it private
 * -- cannot answer them differently, and so the runtime copy in `demo-fixtures.ts` has one
 * thing to stay in step with rather than four call sites.
 */
function strictlyPrivateEntity(name, label) {
  const operationalName = `${name ?? ''} ${label ?? ''}`
    .replace(/work[\s_-]*order/giu, 'operational-task')
    .replace(/工单/gu, '运营任务');
  if (!STRICTLY_PRIVATE_ENTITY.test(operationalName)) return false;
  return !CONFIGURATION_SUBJECT.test(String(label || name || '').trim());
}
const TRANSACTIONAL_ENTITY =
  /order|payment|invoice|booking|reservation|contract|transaction|claim|approval|donation|quote|purchase|shipment|订单|支付|账单|发票|预订|预约|合同|交易|理赔|审批|捐赠|报价|采购|物流/iu;
const PUBLIC_CATALOG_DESCRIPTOR =
  /offering|service|product|catalog|listing|package|plan|opportunity|方案|服务|目录|套餐|产品|机会/iu;
const SAFE_PUBLIC_CATALOG_SUFFIX =
  /(?:(?:offering|service|product|catalog|listing|package|plan)s?|opportunit(?:y|ies)|方案|服务|目录|套餐|产品|机会)\s*$/iu;
// Bounded on both sides by "not a letter or digit", not by `\b`: JavaScript's `\b` only knows
// ASCII word characters, so `\blogo\b` still matches the `logo` inside `catálogo` (the `á`
// before it is not `\w`). A boolean labelled 「Ativo no catálogo」 -- true on every product --
// was refused as "requires distinct media across initial records", and the field named in
// the refusal was the boolean, so nothing in the message pointed at this regex.
const IMAGE_FIELD = /(?<![\p{L}\p{N}])(?:image|imagem|imagen|immagine|bild|photo|foto|picture|thumbnail|cover|poster|avatar|logo)s?(?![\p{L}\p{N}])|图片|照片|封面|头像/iu;
// A field whose declared type cannot hold a picture is never a media field, whatever it is
// called: the name is the fallback for an undeclared type, not an override of a declared one.
const NON_MEDIA_TYPES = new Set(['boolean', 'number', 'integer', 'currency', 'money', 'percent', 'decimal', 'rating', 'duration', 'date', 'datetime', 'timestamp', 'time', 'status', 'select', 'relation', 'formula', 'rollup']);
const MEDIA_TYPES = new Set(['image', 'photo', 'picture']);
export const looksLikeImageField = field => {
  const type = String(field?.type ?? '').toLowerCase();
  if (MEDIA_TYPES.has(type)) return true;
  return !NON_MEDIA_TYPES.has(type) && IMAGE_FIELD.test(`${field?.name ?? ''} ${field?.label ?? ''}`);
};
const TEMPORAL_FIELD = /(?:date|time|datetime|createdAt|updatedAt|startsAt|endsAt)$/iu;

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`GENERATION_GOVERNANCE_INVALID: ${label} is required`);
  }
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([key, item]) => [key, stableValue(item)]),
  );
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

async function readJson(target) {
  return JSON.parse(await readFile(target, 'utf8'));
}

async function readPlanningArtifacts(appRoot) {
  const contract = await readJson(path.join(appRoot, 'industry/final-app-definition.json'));
  const familyPlan = await readJson(path.join(appRoot, 'industry/page-family-plan.json'));
  const fixturePlan = await readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  validatePageFamilyPlan(familyPlan, contract);
  validateFixturePlan(fixturePlan, contract);
  return { contract, familyPlan, fixturePlan };
}

// A view's own entity names -- singular `entity`, and plural `entities` for a
// composite surface (a Dashboard reading several at once). Measured on a real 44-entity
// run: a Dashboard declared only `entities: ["AccountPolicy", "TenantOperationalToggles"]`
// (no singular `entity`), scaffold synthesized `entity: "AccountPolicy"` from `entities[0]`
// for the code that reads a single field, and every caller below that read `view.entity`
// alone silently dropped `TenantOperationalToggles` from what counts as rendered -- it
// got no fixture data though its own page renders it with `actions: ["update"]`, an
// editable settings panel that opens on zero records.
function ownEntityNamesOfView(view) {
  const names = [];
  if (typeof view?.entity === 'string') names.push(view.entity);
  if (Array.isArray(view?.entities)) {
    for (const name of view.entities) if (typeof name === 'string') names.push(name);
  }
  return names;
}

function renderedEntityNames(appDefinition) {
  const names = new Set();
  const pending = [...(appDefinition?.app?.views ?? [])];
  while (pending.length > 0) {
    const view = pending.pop();
    if (!view || typeof view !== 'object') continue;
    for (const name of ownEntityNamesOfView(view)) names.add(name);
    for (const value of Object.values(view)) {
      if (Array.isArray(value)) pending.push(...value.filter(item => item && typeof item === 'object'));
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  return names;
}

function directoryEntityNames(appDefinition) {
  const names = new Set();
  const pending = [...(appDefinition?.app?.views ?? [])];
  while (pending.length > 0) {
    const view = pending.pop();
    if (!view || typeof view !== 'object') continue;
    if (/(?:list|catalog|directory|gallery|grid|board|map)/iu.test(String(view.type ?? ''))) {
      for (const name of ownEntityNamesOfView(view)) names.add(name);
    }
    for (const value of Object.values(view)) {
      if (Array.isArray(value)) pending.push(...value.filter(item => item && typeof item === 'object'));
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  return names;
}

function operationalResourceEntityNames(appDefinition) {
  const names = new Set();
  const pending = [...(appDefinition?.app?.views ?? [])];
  while (pending.length > 0) {
    const view = pending.pop();
    if (!view || typeof view !== 'object') continue;
    const resourceTopology = view.config?.taskTopology === 'resource-matrix'
      || /Resource|Capacity|Matrix/iu.test(String(view.type ?? ''));
    // `(?<!Dash)` and not a bare `Board`: `Dashboard` contains it as a substring, so every
    // Dashboard View in the corpus read as a board topology. Paired with the resource-name
    // test below, that pre-seeded any entity called `...Room...`, `...Asset...` or
    // `...Resource...` with this file's placeholder values — on a page that is not a board
    // and never asked for them.
    //
    // Measured. A derived pet-boarding product: `home` is a `Dashboard` over
    // `[RoomType, CareService, Booking]`, `RoomType` matched the resource-name test, and it
    // shipped `roomtype-01` / `寄养房型 1 · 房型说明` / `capacity: 10` while `CareService` —
    // same shape, no matching name — went through the normal fixture path and got
    // 照护服务1号 with real values. Two entities of one product seeded by two different
    // generators, decided by whether the entity's name contains "Room".
    //
    // Across the 416 shipped packs this reaches 4 (equipment-rental, two asset-inventory,
    // one resource-management). The derive path is where it bites, because a ToC run
    // synthesizes a Dashboard landing View for every product.
    //
    // The corpus carries exactly two Board-ish type names — `KanbanBoard` (392) and
    // `Dashboard` (88) — so the lookbehind excludes the one false match by name while
    // leaving `Board`, `TaskBoard` and anything else that is genuinely one.
    const boardTopology = /Kanban|(?<!Dash)Board/iu.test(String(view.type ?? ''));
    for (const name of ownEntityNamesOfView(view)) {
      const resourceEntity = /Bed|Room|Resource|Asset|Equipment|Capacity|床位|房间|资源|资产|设备|容量/iu.test(name);
      if (resourceTopology || (boardTopology && resourceEntity)) names.add(name);
    }
    for (const value of Object.values(view)) {
      if (Array.isArray(value)) pending.push(...value.filter(item => item && typeof item === 'object'));
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  return names;
}

// The roles a stranger arrives as, and the map to look them up in. Both halves used to
// be rebuilt inside `publiclyReadableEntityNames`; `operatorManagedEntityNames` below is
// the complement of exactly this set, and two copies of "who is the public" is how the
// two predicates would come to disagree about one role.
function roleAudience(appDefinition) {
  const roles = appDefinition?.app?.roles;
  const roleMap = roles?.roles && typeof roles.roles === 'object' ? roles.roles : roles;
  const protectedByLogin = appDefinition?.app?.auth?.enabled === true
    && appDefinition?.app?.auth?.loginRequired === true;
  const publicRoleIds = new Set(
    [protectedByLogin ? null : roles?.defaultRole, 'anonymous', 'guest', 'visitor', 'public']
      .filter(roleId => typeof roleId === 'string' && roleId.length > 0),
  );
  return { roleMap, publicRoleIds };
}

// Whether the entity declares a lifecycle a role could actually drive: some field
// carrying at least one transition. A `transitions: true` grant over an entity with no
// machine behind it grants nothing, and must not be read as evidence of a workspace.
function declaresTransitions(entity) {
  return (entity?.fields ?? []).some(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
}

// The entities a staff role runs, in a product whose visitors cannot see them.
//
// `providerBlocksDemoFixtures` used to answer "is this one visitor's private file?" with
// "can the public role read it?", and those are not the same question. Two different
// things make an entity unreadable by the public: it holds one person's own data, shown
// back only to them -- or it is back-office, where the visitor only submits and the staff
// work. A recorded ToC run shipped `TrialBooking`: `visitor` had `read:false, create:true`
// and `advisor` had `read/update/actions/transitions: true` over a five-state machine with
// five transitions. The first branch refused it seed records, so its KanbanBoard and its
// detail page both rendered the same empty state -- byte-identical screenshots at all
// three widths -- and update, lifecycle and refusal flows all recorded `n/a`, because a
// board with no rows can demonstrate no transition.
//
// The discriminator is the grant, not the name: a role outside the public set that both
// reads the entity and is handed its lifecycle. A visitor's cart or address book has no
// staff transitions; a booking pipeline does.
//
// Deliberately narrow in three ways. It reads the per-entity grant only, so an
// `access: '*'` admin -- which nearly every app declares, private entities included --
// is not by itself evidence of a workspace. It requires the entity to declare real
// transitions. And the caller keeps the two rules that are about the record's *subject*
// rather than its reader: a strictly private entity, and one keyed by a field the
// provider strips, stay refused however they are managed.
// The entities a role *is*: `subject.entity` on any role. An account table.
//
// These rows are the product's own identities -- a shop, a courier, a client signs in as
// one of them (`account-sign-in.ts`), and `evalAccess.accounts[].subject` binds each
// evaluation account to a seeded row by id. An account table forced to `empty-state` is a
// door nobody can open: measured on a derived delivery platform declared `toc`, `Shop` was
// refused on its label (店铺客户 carries 客户) and `Courier` on the visitor's grants, the
// evaluation accounts bound to `initial-shop-1` / `initial-courier-1` named rows that did
// not exist, and every static gate stayed green. The privacy argument does not reach here:
// the provider strips the columns that identify a person (`email`, `phone`, `sensitive`,
// and the credential -- `providerStripsField`) whatever the plan carries, so what gets
// seeded is a name and a lifecycle state, never somebody's contact details or login.
export function accountSubjectEntityNames(appDefinition) {
  const { roleMap } = roleAudience(appDefinition);
  const names = new Set();
  for (const role of Object.values(roleMap ?? {})) {
    const entity = role && typeof role === 'object' ? role.subject?.entity : null;
    if (typeof entity === 'string' && entity.length > 0) names.add(entity);
  }
  return names;
}

function readsEntity(read) {
  if (read === true || ['all', 'public', 'own', 'tenant'].includes(read)) return true;
  return typeof read === 'string' && /^\s*record\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*(?:user\.(?:id|subjectId|tenantId)|"[^"]*"|'[^']*'|\d+)/u.test(read);
}

function operatorManagedEntityNames(appDefinition) {
  const names = new Set();
  const { roleMap, publicRoleIds } = roleAudience(appDefinition);
  const entitiesByName = new Map((appDefinition?.app?.entities ?? []).map(entity => [entity?.name, entity]));
  for (const [roleId, role] of Object.entries(roleMap ?? {})) {
    if (publicRoleIds.has(roleId) || !role || typeof role !== 'object') continue;
    for (const [entityName, permission] of Object.entries(role.entities ?? {})) {
      // A read scoped to the reader's own rows is still a read: a courier who sees the
      // open calls and the ones assigned to them (`record.status == "待接单" || record.courier
      // == user.subjectId`) and may accept, start and finish them is driving that lifecycle
      // every bit as much as a role granted the bare `true`. `own`/`tenant` are the short
      // spellings of the same thing and were already admitted.
      if (!readsEntity(permission?.read)) continue;
      if (permission?.transitions !== true && permission?.actions !== true) continue;
      if (!declaresTransitions(entitiesByName.get(entityName))) continue;
      names.add(entityName);
    }
  }
  return names;
}

// A public role reading rows through a *literal* filter is still reading a public
// catalogue: `record.status == "已开放"` on a memorial, `record.published == true` on a
// listing, `record.state == "在售" || record.state == "预售"` on a shop. Every clause names a
// column and a constant; none of them names the person asking. What is *not* public is a
// read that resolves through `user.*` -- those rows are somebody's, and seeding them is the
// fabrication the empty-state rule exists to refuse.
//
// Measured on a delivered digital memorial: the visitor grant was narrowed from `true` to
// `record.status == "已开放"` so hidden memorials would stop appearing on the public wall,
// and the very next `fixtures --apply` came back `MemorialDeceased: mode must be
// "empty-state" -- it holds submitted personal or transactional records`, while the server
// (`isPublicCatalogEntity` in demo-fixtures.ts, the same predicate) would have dropped every
// seeded row on boot. The runtime had honoured that expression all along
// (`scopedGrantAllows`); only the two seed gates read it as "private".
export function literalOnlyRead(read) {
  if (typeof read !== 'string' || read.trim() === '') return false;
  const clauses = read.split(/\s*(?:&&|\|\|)\s*/u).map(clause => clause.trim());
  return clauses.length > 0 && clauses.every(clause =>
    /^record\.[A-Za-z_][A-Za-z0-9_]*\s*(?:==|!=)\s*(?:"[^"]*"|'[^']*'|\d+(?:\.\d+)?|true|false)$/u.test(clause));
}

function publiclyReadableEntityNames(appDefinition) {
  const names = new Set();
  const { roleMap, publicRoleIds } = roleAudience(appDefinition);
  for (const roleId of publicRoleIds) {
    const role = roleMap?.[roleId];
    if (!role || typeof role !== 'object') continue;
    if (role.access === '*') {
      for (const entity of appDefinition?.app?.entities ?? []) names.add(entity.name);
      continue;
    }
    for (const [entityName, permission] of Object.entries(role.entities ?? {})) {
      const read = permission?.read;
      if (read === true || ['all', 'public'].includes(read) || literalOnlyRead(read)) names.add(entityName);
    }
  }
  return names;
}

// What a lifecycle field *is*, in the one form the rest of the platform already agrees
// on: a declared `stateField`, or a field whose **type** is one of these. Contract
// validation builds `CONTRACT.stateMachines` from exactly this predicate
// (`extend-contract.mjs`), and the board draws one column per state of the machine it
// finds -- so a fixture plan that resolves the field differently is planning records for
// a lifecycle nothing renders.
//
// It used to resolve by *name*: `stateField ?? (a field literally called 'status')`. Every
// shipped pack that declares `stateField` survived that, which is why it lasted; a
// `forge derive`-authored contract does not declare one, and names the field for its
// subject -- `listingState`, `payState`, `state`. A real Coffee contract had seven such
// fields, all `type: 'status'`, not one of them named `status`, so `expectedStates` came
// back empty for all seven. Downstream that is not an error, it is a smaller number:
// the planner walks `expectedStates` to decide how many records a partition needs and
// falls back to three, so a five-state roasting board was seeded with three records and
// shipped with two columns permanently empty -- and the state-coverage check in
// `ingest.mjs`, which only compares against `expectedStates`, had nothing to compare.
export const STATE_FIELD_TYPES = new Set(['status', 'state', 'lifecycle']);

// Which field the *renderer* will partition on, resolved in the renderer's own order.
//
// `lifecycleOf(entity, view.stateField)` searches the compiled state machines for one
// whose `field` is the View's `stateField` *and* whose `lifecycle` is true — and a machine
// is built per typed field, with `lifecycle` meaning the field declares transitions. Both
// halves, which is the part that is easy to get wrong: a View names a candidate, it does
// not nominate one, and a typed field with no transitions is never the board's lifecycle
// no matter who names it or where it sits in the field list.
//
// Reading only the entity misses both. A real Coffee contract's `Order` carries
// `payState` (3 options, no transitions) and `state` (7 options, 6 transitions), declares
// no `stateField`, and is rendered by two Views that both say `stateField: 'state'`. First
// typed field wins picks `payState`: the plan would size the partition to three and seed
// values for a field the board cannot partition on, while the seven columns the product
// actually shows go unfilled. Shipped packs have 28 entities with more than one typed
// field and not one of them mispicks — their Views either agree or declare nothing — which
// is why, like the name-vs-type rule this replaced, it surfaces on the `forge derive` path
// and only there.
export function stateFieldOf(entity, viewStateField = null) {
  const fields = entity?.fields ?? [];
  // Which field the fixtures partition on has to be a field some surface can actually
  // render a lifecycle for, because seeding states no surface groups by is what leaves a
  // board looking empty. `lifecycleOf` decides that, and it decides it from the compiled
  // machines alone: `candidate.lifecycle && (!stateField || candidate.field === stateField)`.
  // `lifecycle` is `transitions.length > 0` -- so a status field with options and no
  // transitions compiles to a machine that no call can ever return. Two consequences, and
  // neither is a fallback inside the runtime:
  //   * a View naming such a field gets null back, not another field. The View is asking a
  //     question with no answer; the *plan* still has to name one field per entity, so it
  //     goes on to ask what this entity's renderable lifecycle is at all.
  //   * `entity.stateField` is not read by `lifecycleOf` at all. An authored declaration
  //     pointing at a transition-less field names nothing the renderer will honour either.
  // The live Coffee app carries the first shape: `Order.payState lifecycle=false states=3`
  // beside `Order.state lifecycle=true states=7`.
  const renderable = fields.filter(field => (field.transitions ?? []).length > 0);
  const lifecycleNamed = name => renderable.find(field => field.name === name);
  for (const name of [viewStateField].flat()) {
    const hit = name && lifecycleNamed(name);
    if (hit) return hit.name;
  }
  const declared = entity?.stateField && lifecycleNamed(entity.stateField);
  if (declared) return declared.name;
  // `lifecycleOf(entity)` with no field named: the first machine carrying transitions,
  // which is what the detail dialog and the transition buttons resolve.
  if (renderable.length > 0) return renderable[0].name;
  // Nothing here compiles to a lifecycle, so there is no renderable choice to prefer and
  // no board to partition. A status field still drives a column and still wants its
  // options seeded, so keep answering -- by declaration first, then by type and position.
  if (entity?.stateField) return entity.stateField;
  return fields.find(field => STATE_FIELD_TYPES.has(field.type))?.name ?? null;
}

// Every `stateField` the rendered Views name for an entity, in document order. All of
// them rather than the first, because the first may name a field that resolves to no
// lifecycle at all -- `stateFieldOf` walks them and takes the first the renderer would
// actually find a machine for.
function viewStateFields(appDefinition) {
  const byEntity = new Map();
  const pending = [...(appDefinition?.app?.views ?? [])];
  while (pending.length > 0) {
    const view = pending.shift();
    if (!view || typeof view !== 'object') continue;
    if (typeof view.stateField === 'string' && view.stateField.length > 0) {
      for (const name of ownEntityNamesOfView(view)) {
        const seen = byEntity.get(name) ?? [];
        if (!seen.includes(view.stateField)) byEntity.set(name, [...seen, view.stateField]);
      }
    }
    for (const value of Object.values(view)) {
      if (Array.isArray(value)) pending.push(...value.filter(item => item && typeof item === 'object'));
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  return byEntity;
}

function statusValues(entity, viewStateField = null) {
  const stateField = stateFieldOf(entity, viewStateField);
  if (!stateField) return [];
  const field = (entity.fields ?? []).find(item => item.name === stateField);
  return (field?.options ?? [])
    .map(option => typeof option === 'string' ? option : option?.value ?? option?.label)
    .filter(Boolean);
}

// A category is not an identity. `MemorialTribute.primaryField` is `kind`, a select
// over ["蜡烛","鲜花"], and the planning batch prewrites three fixture slots -- so the
// uniqueness check demanded three distinct values from a two-value closed set. No
// record content could satisfy it. A recorded run spent all three repair attempts
// discovering that: it added a field the entity does not declare, then invented a third
// enum value, then stopped with no app generated.
//
// A closed-option field can hold at most as many distinct values as it has options, so
// it can never carry identity for a fixture set. Neither can a relation (several records
// legitimately point at one parent) or a generated timestamp. What is left is a field
// that names the record, and failing that the synthesized `id`.
const CLOSED_OPTION_FIELD = /^(?:select|status|enum|multiSelect|radio)$/iu;
const NON_IDENTITY_FIELD = /^(?:relation|createdTime|updatedTime|image|file|boolean|checkbox)$/iu;

// Nor is *who the row belongs to*. `tenant` / `ownerId` / `owner` / `createdBy` are stamped
// by the server (`applyCreateAuthorityFields`) and read by the permission layer, and on an
// entity whose declared primary is a closed option the fallback above reaches for the next
// usable text field — which, on a tenant-scoped domain, is the tenant. Measured on a
// 38-entity hotel console: 租户业务参数 declares `status` and a `tenant` and nothing else,
// the plan named its records by the tenant, the seeder filled that identity with store
// names (大学城店), `initialDataAuthority` stamped those as `_tenantId`, and every
// tenant-scoped role read **0 of 4 rows** because no persona stands in a tenant called
// 大学城店. `id` — the branch below — is the honest answer for an entity that declares no
// name of its own.
const AUTHORITY_FIELD_NAME = /^(?:tenant|tenantId|ownerId|owner|createdBy)$/u;

export function fixtureIdentityField(entity) {
  const fields = entity?.fields ?? [];
  const declared = fields.find(field => field?.name === entity?.primaryField);
  const usable = field =>
    field
    && !CLOSED_OPTION_FIELD.test(String(field.type ?? ''))
    && !NON_IDENTITY_FIELD.test(String(field.type ?? ''))
    && !AUTHORITY_FIELD_NAME.test(String(field.name ?? ''))
    && !Array.isArray(field.options);
  if (usable(declared)) return declared.name;
  const named = fields.find(field => usable(field) && field.required)
    ?? fields.find(field => usable(field));
  return named?.name ?? 'id';
}

function hasProviderBlockedPrimaryField(entity) {
  return providerStripsField((entity?.fields ?? []).find(field => field.name === entity?.primaryField));
}

// A grant that ties rows to whoever is reading them, in the two spellings the runtime
// honours: the declarative `scope` (`scopedPermissionValue` compiles `own`/`tenant` out of
// it) and the expression form a verb can carry directly
// (`record.<field> == user.id | user.subjectId | user.tenantId`, which `scopedGrantAllows`
// evaluates). Either one means the rows of this entity belong to *somebody in particular*.
const RECORD_OWNERSHIP_SCOPE = /^(?:own|tenant)$/u;
const RECORD_OWNERSHIP_EXPRESSION = /^\s*record\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*user\.(?:id|subjectId|tenantId)\b/u;

function scopesRecordsToTheirSubject(permission) {
  if (!permission || typeof permission !== 'object') return false;
  if (RECORD_OWNERSHIP_SCOPE.test(String(permission.scope ?? ''))) return true;
  return Object.values(permission).some(value =>
    typeof value === 'string'
    && (RECORD_OWNERSHIP_SCOPE.test(value) || RECORD_OWNERSHIP_EXPRESSION.test(value)));
}

/**
 * Is there anybody whose own record this could be, other than the operator reading it.
 *
 * `providerBlocksDemoFixtures`'s reason for existing is that "fabricating a record some
 * visitor submitted is worse than a surface that opens empty". That is sound, and it has a
 * premise: **a visitor exists**. The rule never checked it.
 *
 * Measured on a single-user personal contract: one declared role with full grants on all
 * nine entities, no public role, no per-record scoping. `publiclyReadableEntityNames` was
 * empty (no public role to read anything), `operatorManagedEntityNames` was empty (one
 * role, and no lifecycle on these entities), so `if (!publiclyReadable) return
 * !operatorManaged` answered `true` and pinned four entities to `empty-state`. The same
 * contract with only its `audience` flag flipped to `tob` seeded all nine as
 * `initial-data` -- nothing about the domain changed, and the ToC build shipped its
 * calendar and its ledger with zero rows while its own fixture plan was asked for demo
 * data. A product with a single owner and no foreign subject has nobody to protect from
 * its own demo content; what it has instead is a demo that does not exist.
 *
 * Read off the declaration, never off a name: is there a second party at all, and does any
 * grant tie rows to whoever is reading them.
 *
 * Note what is deliberately *not* asked: whether the sole role sits in `publicRoleIds`.
 * `roleAudience` puts `defaultRole` there whenever the contract does not set
 * `auth.loginRequired`, so a single-owner personal tool has its one owner counted as "the
 * public" -- which is true in the sense that predicate means (nobody is turned away at the
 * door) and irrelevant here, because "the public" being one person is exactly the case with
 * no foreign subject. Asking it was what left the measured contract still blocked: its nine
 * entities were all publicly readable, so the branch below never ran and the name test
 * decided instead.
 */
function hasForeignRecordSubject(appDefinition) {
  const { roleMap } = roleAudience(appDefinition);
  const entries = Object.entries(roleMap ?? {})
    .filter(([, role]) => role && typeof role === 'object');
  // The rows are declared to belong to their reader, whoever that reader is -- a customer
  // portal, a tenant-scoped console. `scope: 'own'` says so outright, and it says so even
  // where the product declares a single role, because that role then stands for many
  // people one at a time.
  if (entries.some(([, role]) =>
    Object.values(role.entities ?? {}).some(scopesRecordsToTheirSubject)
    || scopesRecordsToTheirSubject(role))) return true;
  // Or there is simply more than one party in the product. Two roles are two people whose
  // records could be each other's; one role is the operator of a single-user tool, and the
  // only records in it are that operator's own.
  return entries.length > 1;
}

// The sole role has declared *this entity* to be part of its own workspace.
//
// "No foreign subject" is necessary for the premise above to fail, and it is not
// sufficient. A shop that declares one blanket `access: '*'` admin and nothing else also
// has one role and no per-record scoping -- and its `Order` rows are still somebody's
// purchases. Releasing on role count alone let that `Order` through, which is the privacy
// rule in `toc-fixture-deadlock` ("what one person owns is not invented") read backwards.
//
// The distinction is in the declaration, and this file already draws it once, in
// `operatorManagedEntityNames`: an `access: '*'` grant is not evidence about any
// particular entity, because nearly every app declares one over everything it has,
// private entities included. A per-entity grant is a statement about that entity. A
// personal budget names all nine of its entities in `owner.entities` and says which verbs
// apply to each; the shop's admin names none, so nothing in that contract claims `Order`
// is the operator's own bookkeeping rather than a customer's purchase.
//
// Measured on both: the budget contract's `Transaction`/`PlannedBill`/`ReminderBill` carry
// an explicit grant and are released; the shop's `Order` carries none and stays refused.
function soleRoleDeclaresEntity(appDefinition, entity) {
  const { roleMap } = roleAudience(appDefinition);
  return Object.values(roleMap ?? {}).some(role =>
    role && typeof role === 'object'
    && Object.prototype.hasOwnProperty.call(role.entities ?? {}, entity?.name));
}

// A party the product keeps files *on*: somebody who is not its operator.
//
// This is `STRICTLY_PRIVATE_ENTITY`'s own vocabulary **minus `account` / `账户` / `audit` /
// `审计`**, and the subtraction is the whole point. Every other word on that list names a
// party or a thing only a party can have: a patient, a customer, a cart, a home address.
// `account` does not -- an account is a thing somebody holds, and *who* holds it is a
// separate question the word cannot answer. `audit` is the same shape from the other side:
// an audit log is the system's own journal about itself.
//
// So the words below are read anywhere in the name or the label, qualifier included, and
// deliberately so: `PatientCase · 病例`, `CustomerCategory`-shaped files and every
// `*Lead · 咨询/委托` name their party in a qualifier and are still that party's record.
// The measurement that fixed this vocabulary rather than reasoning about it: of the 186
// private-word entities in the 416-pack corpus, **82** do not name a party by this list,
// and **81 of the 82 are `AuditLog` / `AuditEvent` / `*Audit`** -- system journals, never a
// record somebody submitted. The one remaining is `loan-account · 贷款账户`, which declares
// a relation into `credit-decision` and is caught by the reference test below.
const PARTY_SUBJECT =
  /patient|customer|client|contact|lead|employee|staff|member|subscriber|guest|visitor|applicant|resident|student|donor|holder|user|supplier|vendor|tenant|cart|basket|wishlist|favou?rite|(?:delivery|shipping|billing|home)[\s_-]*address|患者|病人|客户|顾客|客人|联系人|线索|员工|职员|会员|用户|订户|访客|申请人|住户|学生|持有人|供应商|租户|购物车|收藏|心愿单|(?:收货|配送|收件|账单)地址/iu;
// A field that identifies the person a row is about, in the two spellings the provider
// itself already refuses to write: a contact channel (`providerStripsField` drops
// `sensitive` / `email` / `phone` on the way into the database) and a credential.
// A credential is the sharper half -- a row holding somebody's login is the case the
// private-word rule was written for, and it is declared, not guessed from the entity name.
const CREDENTIAL_FIELD =
  /password|passcode|secret|token|credential|apikey|accesskey|privatekey|otp|密码|口令|凭证|令牌|密钥/iu;

/**
 * Does the contract say **whose** these rows are.
 *
 * `strictlyPrivateEntity` answers "is this a record one person owns" from the entity's
 * name, and for one word on its list a name cannot answer it. Measured, on a derived
 * personal budget: `Account · 账户` is matched by both halves of the regex at once
 * (`account` in the English half, `账户` in the Chinese half), `derive` reported exactly one
 * degrade for the whole product --
 * `{"rule":"toc-entity-seeds-empty","entity":"Account","cause":"name"}`, `cause: name` --
 * and the entity seeded 0 rows while its structural siblings `Liability · 负债` and
 * `IncomeSource · 收入来源` seeded 6 each. `fixtures --apply` then returned
 * `seed-coverage-zero` with three dangling relation columns pointing into it, three list
 * views silently dropped their 账户 column, and the create dialog offered
 * 「关联账户暂无可选项」 beside a 关联负债 that listed all six. Renaming the entity to
 * `Wallet · 钱包` released it with nothing else changed, which is the proof that the word
 * was deciding.
 *
 * The two readings the word conflates are distinguishable in the declaration:
 *
 * - a *personal asset* account in a single-owner ledger: nothing in the contract names a
 *   party -- not this entity, not any other entity, not a field on it, not a reference out
 *   of it. There is no second person in the product, so there is no one whose row this
 *   could be but the operator's, and that is the case with nobody to protect.
 * - somebody *else's* account in a multi-party product: the contract names the party
 *   (`Member`, `Customer`, `User`), or this entity references them, or it carries the
 *   contact channel or the credential that identifies them. Either way the declaration
 *   says whose row it is, and inventing it is inventing a person's file.
 *
 * Deliberately *not* a head-noun test. Reading only the head noun releases
 * `PatientCase · 病例` -- 116 of the 186 corpus matches carry their party in a qualifier
 * and include real patient and customer files -- which is the privacy rule in
 * `toc-fixture-deadlock` read backwards, and this predicate's own guard test caught it.
 *
 * And it only ever runs *inside* the sole-owner release: `hasForeignRecordSubject` and
 * `soleRoleDeclaresEntity` still have to pass first, so a product with two roles, with any
 * `scope: 'own'` grant, or with nothing but a blanket `access: '*'` admin never reaches
 * here at all. Zero of the 417 shipped packs declare a single role, so this changes no
 * answer on any authored pack; the collision it resolves is what a domain derived from a
 * scraped PRD produces.
 */
function contractDeclaresRecordSubject(appDefinition, entity) {
  const app = appDefinition?.app ?? appDefinition ?? {};
  const describes = value => PARTY_SUBJECT.test(String(value ?? ''));
  // This entity is itself named after a party, in its head noun or in a qualifier.
  if (describes(`${entity?.name ?? ''} ${entity?.label ?? ''}`)) return true;
  // Or some other entity in the product is, which makes it a product with a second party
  // in it -- and then this row is plausibly one of theirs.
  if ((app.entities ?? []).some(item =>
    item !== entity && describes(`${item?.name ?? ''} ${item?.label ?? ''}`))) return true;
  // Or this row points at a person, or carries what identifies one. `providerStripsField`
  // is the same predicate the writer uses to drop a value, asked here about the row's
  // subject rather than about one column.
  return (entity?.fields ?? []).some(field => {
    const described = `${field?.name ?? ''} ${field?.label ?? ''}`;
    if (String(field?.type ?? '') === 'relation' && describes(described)) return true;
    if (providerStripsField(field)) return true;
    return CREDENTIAL_FIELD.test(described);
  })
    || (app.relationships ?? []).some(relationship =>
      relationship?.sourceEntity === entity?.name
      && describes(`${relationship?.targetEntity ?? ''} ${relationship?.sourceField ?? ''}`));
}

export function providerBlocksDemoFixtures(appDefinition, entity) {
  // Delivery history is evidence written by adapters, never demonstration data.
  if (entity && (appDefinition?.app?.integrations ?? appDefinition?.integrations ?? [])
    .some(integration => integration.config?.receipt?.entity === entity.name)) return true;
  if (appDefinition?.audience !== 'toc' || !entity) return false;
  // An account table is seeded, whatever its name says: see `accountSubjectEntityNames`.
  if (accountSubjectEntityNames(appDefinition).has(entity.name)) return false;
  const operationalName = `${entity.name ?? ''} ${entity.label ?? ''}`
    .replace(/work[\s_-]*order/giu, 'operational-task')
    .replace(/工单/gu, '运营任务');
  // The premise before the rule. With no foreign subject, "somebody submitted this" is
  // false of every row, and the name test below -- which reads 交易/账单/order as evidence
  // of a submission -- is reading a personal ledger's own subject matter as somebody
  // else's private file. The two rules that are about the record itself rather than about
  // who submitted it still apply: `strictlyPrivateEntity` and a primary field the provider
  // strips are checked below on every path, and the receipt rule above already answered.
  //
  // And the contract has to have said something about *this* entity. Without that second
  // half, one blanket `access: '*'` admin -- a role shape that says nothing about any
  // particular entity -- reads as "single-owner product" and releases a shop's `Order`,
  // which is a customer's purchase however few roles the contract lists.
  //
  // `strictlyPrivateEntity` is the third half, and inside this release it is asked of the
  // *declaration* rather than of the name: a private word in a single-owner contract that
  // names no other party, holds no reference to a person and carries no field identifying
  // one is describing the operator's own thing -- a personal asset account, not somebody
  // else's file. Outside this release the name test is untouched and still decides, which
  // is what `tests/toc-fixture-deadlock.test.mjs` pins.
  const foreignSubject = hasForeignRecordSubject(appDefinition);
  if (!foreignSubject
    && soleRoleDeclaresEntity(appDefinition, entity)
    && !(strictlyPrivateEntity(entity.name, entity.label)
      && contractDeclaresRecordSubject(appDefinition, entity))
    && !hasProviderBlockedPrimaryField(entity)) return false;
  const publiclyReadable = publiclyReadableEntityNames(appDefinition).has(entity.name);
  // A back-office entity in a consumer product: a staff role reads it and drives its
  // lifecycle, so these rows are the business's own work queue rather than one visitor's
  // file. The two rules about the record's subject still win over it -- a strictly
  // private entity, and one identified by a field the provider strips, stay refused --
  // and the fields that hold a person (`sensitive`, `email`, `phone`) are dropped on the
  // way into the database by `providerStripsField` whatever the plan carries, so what
  // gets seeded here is the lifecycle, not somebody's contact details.
  const operatorManaged = operatorManagedEntityNames(appDefinition).has(entity.name)
    && !hasProviderBlockedPrimaryField(entity)
    && !strictlyPrivateEntity(entity.name, entity.label);
  if (!publiclyReadable) return !operatorManaged;
  const publicDirectory = directoryEntityNames(appDefinition).has(entity.name);
  if (
    publicDirectory
    && PUBLIC_CATALOG_DESCRIPTOR.test(operationalName)
    && SAFE_PUBLIC_CATALOG_SUFFIX.test(operationalName)
    && !hasProviderBlockedPrimaryField(entity)
  ) return false;
  if (strictlyPrivateEntity(entity.name, entity.label)) return true;
  if (operatorManaged) return false;
  return TRANSACTIONAL_ENTITY.test(operationalName);
}

// The mode `validateFixturePlan` will accept for this entity, decided before the
// response is written rather than discovered one `--apply` round at a time. The
// validator holds three per-entity rules — provider-blocked entities may not seed,
// operational resources and publicly readable directories must — and until this was
// printed beside each pending entity the author met them only as rejections: a
// memorial run read the prose ("empty-state is for what a visitor submits"), set four
// visitor-submission entities to empty-state, and got all four back as "publicly
// readable directory entity requires initial records", two apply rounds after the
// answer was computable. Returns null when either mode passes; the branches mirror
// `validateFixturePlan`'s, provider rule first, so the two can never disagree.
export function fixtureModeConstraint(appDefinition, entity) {
  if (!entity) return null;
  const providerBlocked = hasProviderBlockedPrimaryField(entity)
    || providerBlocksDemoFixtures(appDefinition, entity);
  if (providerBlocked) {
    return {
      mode: 'empty-state',
      why: 'the local provider does not seed this entity — it holds submitted personal or '
        + 'transactional records, and fabricating those is worse than a surface that opens empty',
    };
  }
  if (accountSubjectEntityNames(appDefinition).has(entity.name)) {
    return {
      mode: 'initial-data',
      why: 'an account table: one of the roles signs in as a row of it and the evaluation '
        + 'accounts bind to seeded rows by id, so an empty table is a door nobody can open; '
        + 'the provider strips the identity and credential columns on the way in',
    };
  }
  if (operationalResourceEntityNames(appDefinition).has(entity.name)) {
    return {
      mode: 'initial-data',
      why: 'an operational resource entity: the views over it render a capacity surface '
        + 'that is meaningless with no rows',
    };
  }
  // Unblocking it above only makes records *allowed*, and "allowed" is what the author
  // answered `empty-state` to on the run this rule comes from. A lifecycle a role is
  // granted is a lifecycle somebody has to be able to exercise: with no rows the board
  // shows empty columns, the detail page shows the same empty state as the board, and
  // every transition the contract declares goes unverified.
  if (operatorManagedEntityNames(appDefinition).has(entity.name)) {
    return {
      mode: 'initial-data',
      why: 'a role that is not the public one reads this entity and is granted its '
        + 'transitions: the board or queue it renders opens with no rows and no declared '
        + 'transition can be exercised. Seed the lifecycle -- every declared state -- and '
        + 'leave the fields that identify a person empty; the provider strips those anyway',
    };
  }
  if (
    directoryEntityNames(appDefinition).has(entity.name)
    && publiclyReadableEntityNames(appDefinition).has(entity.name)
  ) {
    return {
      mode: 'initial-data',
      why: 'a publicly readable directory entity: the provider does seed this one, and its '
        + 'public listing opens empty without records',
    };
  }
  return null;
}

// A relationship's identity, which the coverage a fixture review writes is filed under.
//
// It used to be the relationship's *position*: `${source}-${target}-${index + 1}` over the
// rendered-and-filtered list. Every key past an inserted relationship therefore moved, and
// coverage is carried across a re-plan by key -- so declaring one new relationship
// renumbered the rest and dropped the links for all of them. Measured on an acceptance
// run: adding one field to one entity renumbered 34 relationships and `--apply --reviewed`
// came back with 12 `needs at least one coverage link`, none of which named a link the
// author had actually failed to write. The repair that run reached for was a script that
// rebuilt the indices by hand. A view change does the same thing for a second reason: the
// `rendered` filter above decides membership, so a surface going away also renumbers.
//
// The triple the relationship *is* -- which entity, through which field, into which entity
// -- does not move when a neighbour is added, and it is unique in practice: 105
// relationships across the eight acceptance products, zero collisions. The ordinal is kept
// for the case it is not, and it counts only within one triple, so a duplicate pair
// renumbers itself and nothing else.
//
// `relation.id` still wins where a definition declares one. That is an author's own name
// for the relationship and it is stabler than anything derivable.
function relationshipKeys(relationships) {
  const seen = new Map();
  return relationships.map(relation => {
    const shape = [relation.sourceEntity, relation.sourceField ?? '', relation.targetEntity]
      .map(part => String(part ?? '').replace(/[^\w.\u4e00-\u9fff-]/gu, '_'))
      .join('-');
    const ordinal = (seen.get(shape) ?? 0) + 1;
    seen.set(shape, ordinal);
    return {
      key: relation.id ?? (ordinal === 1 ? shape : `${shape}-${ordinal}`),
      sourceEntity: relation.sourceEntity,
      targetEntity: relation.targetEntity,
      ...(relation.sourceField ? { sourceField: relation.sourceField } : {}),
      coverage: [],
    };
  });
}

export function createFixturePlan(appDefinition) {
  const rendered = renderedEntityNames(appDefinition);
  const declared = viewStateFields(appDefinition);
  const entities = (appDefinition?.app?.entities ?? [])
    .filter(entity => rendered.has(entity.name))
    .map(entity => ({
      entity: entity.name,
      identityField: fixtureIdentityField(entity),
      // 这个领域自己说标识可以重复(见载荷的 `primaryFieldRepeats`)。
      //
      // 默认不重复是对的:标识是每个页面用来称呼一条记录的东西,两行读起来一模一样通常是缺陷。
      // 但有些领域的规则就是它会重:一份小区车辆 PRD 明写「允许相同车牌存在多条登记」,而种子
      // 校验拒绝重复标识,于是那份载荷只能凭空发明一个 `registrationId`——验收读到的是
      // 「등록 ID」印在每一行的标题位上,一个内部登记号被当成了车辆的名字。
      //
      // 只是把这句话带下去,判断留在读它的那一侧:重复对播种是安全的(每条记录自己有 id),
      // 对**关系**不安全(关系值按标识字符串解析)。
      ...(entity.primaryFieldRepeats === true ? { identityRepeats: true } : {}),
      stateField: stateFieldOf(entity, declared.get(entity.name) ?? null),
      expectedStates: statusValues(entity, declared.get(entity.name) ?? null),
      mode: 'pending',
      records: [],
    }));
  return {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    entities,
    relationships: relationshipKeys(
      (appDefinition?.app?.relationships ?? [])
        .filter(relation => rendered.has(relation.sourceEntity) && rendered.has(relation.targetEntity)),
    ),
    pendingEntityNames: entities.map(entity => entity.entity),
  };
}

// `mediaRequired` is the one reason to keep a value in a field this function has nothing
// good to put in: a View that names the field as its image/media/thumbnail/cover slot
// makes an empty one a plan-validator failure ("requires non-empty media for every
// initial record"). Everywhere else, absent beats wrong.
function deterministicOperationalValue(field, recordIndex, entityLabel, { mediaRequired = false, temporalSlot = 0 } = {}) {
  if (field.relationEntity || field.type === 'relation') return null;
  const options = (field.options ?? [])
    .map(option => typeof option === 'string' ? option : option?.value ?? option?.label)
    .filter(Boolean);
  if (options.length > 0) return options[recordIndex % options.length];
  if (['number', 'integer', 'currency', 'percent', 'rating', 'duration'].includes(field.type)) {
    return (recordIndex + 1) * 10;
  }
  if (['boolean', 'checkbox'].includes(field.type)) return recordIndex % 2 === 0;
  // Only the record index moved a date, so two date fields on one record were the same
  // day on every row: `Resource.submittedAt` and `.publishedAt` both 2026-08-10, then both
  // 08-11 -- a resource published the instant it was submitted, five times, and the
  // fixtures gate reads it as one value copied into two fields. The field's own name
  // shifts it, so the two stay a fixed distance apart instead of on top of each other.
  // Deliberately narrow: these records are a fortnight of operations, and a wider spread
  // would push a `resolvedAt` a month past the `createdAt` it belongs to.
  const dayOffset = recordIndex + (temporalSlot % 6);
  if (field.type === 'date') return `2026-08-${String(10 + (dayOffset % 18)).padStart(2, '0')}`;
  const type = String(field.type ?? '').toLowerCase();
  // `createdTime` / `updatedTime` are timestamps that fell past the `datetime` line by a
  // letter and landed on the label fallback, so an audit column read `设备 1` where a
  // date belongs. `isValidTemporalValue` would have caught it only if the field were
  // declared `datetime`; declared `createdTime`, nothing did.
  if (['datetime', 'timestamp', 'createdtime', 'updatedtime', 'modifiedtime'].includes(type)) {
    return `2026-08-${String(10 + (dayOffset % 18)).padStart(2, '0')}T09:00:00.000Z`;
  }
  // Written and then thrown away: the provider strips these, so the column renders empty
  // on every row whatever is here. Writing anyway is not free -- `${entityLabel} ${n}` is
  // the same string this function hands the record's other untyped fields, so a seeded
  // `Technician` shipped `phone` and `tenant` both reading `技师 1` and the fixtures gate
  // reported "one value copied into two fields" on a value no user could ever see.
  if (providerStripsField(field)) return null;
  // A label is not a URL and not a file. `${entityLabel} ${n}` in an `image` column is an
  // `<img src="技师 1">` -- distinct per record, so the "distinct media" rule passes it,
  // and broken on every row. Absent unless a View makes the field mandatory media.
  if (['image', 'file', 'attachment', 'url', 'link', 'user', 'video'].includes(type) && !mediaRequired) return null;
  // A slot a View *does* make mandatory cannot be absent -- `validateFixturePlan` fails the
  // plan with "requires non-empty media for every initial record" -- and it used to fall
  // through to the label-and-counter fallback at the bottom, which is the broken `<img>`
  // this file's own note above describes. The marker instead: it says the same thing the
  // absence would, it is a string, and dajgo-nocode's photo patch reads it as "still
  // unanswered" and replaces it with a real photograph from a library this file does not
  // have.
  if (mediaRequired) return unresolvedValueMarker(`${entityLabel}${field.label ?? ''}`);
  // A document number, for the same reason it is one downstream: the sequence a business
  // quotes down the phone, not the entity label with a counter after it.
  if (['autonumber', 'sequence', 'serial'].includes(type)) {
    return `${operationalCodePrefix(entityLabel, field)}-${String(recordIndex + 1).padStart(4, '0')}`;
  }
  // A free-text column this function has nothing to put in.
  //
  // It used to write `${entityLabel} ${n} · ${label}` — the record's name, a separator and
  // the field's own label — and the note here said the tail position was safe "since the
  // checks that reject a value for echoing its label test whether the value *starts* with
  // it". That stopped being true: `fixture-integrity.mjs` anchors `echoesLabel` at both
  // ends now (its own comment records the delivered 自由潜 shopfront that printed
  // `基础套餐·对应证书等级`), and added `echoesIdentityAndLabel`, which is this exact
  // shape by definition. Measured on a derived 59-module product: one pre-seeded entity
  // shipped 30 cells reading `营销知识资产 1 · 活动主题`, `… · 活动描述`, `… · 知识库分类`,
  // and the fixtures gate — the only gate that reads the records rather than the pages —
  // failed the whole run on them.
  //
  // The generator on the other side of this pipeline reached the same conclusion first and
  // wrote it down: absence is the honest answer. A record that simply arrives without a
  // 活动主题 is a record with one fact missing; one asserting `营销知识资产 1 · 活动主题` is
  // a column heading printed inside the column. The caller already omits a `null` key —
  // that is what the relation, media and provider-stripped branches above return.
  //
  // Required is the exception, and gets a marker rather than a plausible value, for the
  // same reason it does in `fixtures.mjs`: a required column nothing can fill is something
  // a reviewer should see. The string is restated here rather than imported — it is
  // restated in the gate too, deliberately, so neither end depends on the other — and the
  // three copies have to stay in step: `待补充` / `To be provided`.
  if (field.required !== true) return null;
  return unresolvedValueMarker(`${entityLabel}${field.label ?? ''}`);
}

// The marker a column carries when this file has nothing true to put in it and something
// downstream requires a string anyway.
//
// Restated, not imported, in three places on purpose: here, in dajgo-nocode's
// `fixtures.mjs` (`UNRESOLVED_TEXT_ZH`), and in forge's `fixture-integrity.mjs`, whose own
// note explains why the gate must not import the generator it judges. The three have to
// stay in step, and the checks match it as a *prefix* so a longer variant still reads as
// the same statement.
//
// Language from the text it will sit beside rather than from a locale flag, because this
// function is handed a field and an entity label and nothing else. A product whose own
// nouns are Chinese gets a Chinese marker; everything else gets the English one.
export function unresolvedValueMarker(nearbyText) {
  return /[\u4e00-\u9fff]/u.test(String(nearbyText ?? '')) ? '待补充' : 'To be provided';
}

// Which temporal field this is among the entity's own, so two of them on one record are
// a fixed distance apart rather than on the same day. A name hash was the first cut and
// it still collided -- six buckets, and `submittedAt` and `publishedAt` landed in one on
// three packs. Counting position cannot collide, because no two fields share one.
function temporalSlots(fields) {
  const slots = new Map();
  let next = 0;
  for (const field of fields ?? []) {
    const type = String(field?.type ?? '').toLowerCase();
    if (!['date', 'datetime', 'timestamp', 'createdtime', 'updatedtime', 'modifiedtime'].includes(type)) continue;
    slots.set(field.name, next);
    next += 1;
  }
  return slots;
}

// ASCII, and read off whatever names the record set: `Technician` -> `TECH`, an entity
// labelled 技师 with a `pondNo` field -> `PONDNO`. Latin letters only, because a document
// number is written in them even in a product that is not.
function operationalCodePrefix(entityLabel, field) {
  const source = /[A-Za-z]/u.test(String(entityLabel ?? '')) ? String(entityLabel) : String(field?.name ?? '');
  const letters = source.replace(/[^A-Za-z]/gu, '').toUpperCase();
  return letters.slice(0, 4) || 'NO';
}

// Which fields a View makes mandatory media, by the same four slots `validateFixturePlan`
// reads. Its copy builds the map for every entity at once; this one answers for one.
function mediaFieldNamesOf(appDefinition, entityName) {
  const names = new Set();
  for (const view of appDefinition?.app?.views ?? []) {
    if (view?.entity !== entityName) continue;
    for (const slot of [view.imageField, view.mediaField, view.thumbnailField, view.coverField]) {
      if (typeof slot === 'string' && slot.trim().length > 0) names.add(slot.trim());
    }
  }
  return names;
}

export function populateOperationalResourceFixtures(plan, appDefinition) {
  const operationalResources = operationalResourceEntityNames(appDefinition);
  const entitiesByName = new Map((appDefinition?.app?.entities ?? []).map(entity => [entity.name, entity]));
  const populated = (plan.entities ?? []).map(entry => {
    if (!operationalResources.has(entry.entity)) return entry;
    const entity = entitiesByName.get(entry.entity);
    if (!entity) return entry;
    const recordCount = Math.max(2, Math.min(5, entry.expectedStates?.length ?? 2));
    const mediaRequired = mediaFieldNamesOf(appDefinition, entry.entity);
    const temporal = temporalSlots(entity.fields);
    const records = Array.from({ length: recordCount }, (_, recordIndex) => Object.fromEntries(
      (entity.fields ?? []).map(field => {
        if (field.name === entry.identityField) {
          return [field.name, `${entry.entity.toLowerCase()}-${String(recordIndex + 1).padStart(2, '0')}`];
        }
        if (field.name === entry.stateField && entry.expectedStates?.length > 0) {
          return [field.name, entry.expectedStates[recordIndex % entry.expectedStates.length]];
        }
        return [field.name, deterministicOperationalValue(field, recordIndex, entity.label ?? entry.entity, {
          mediaRequired: mediaRequired.has(field.name),
          temporalSlot: temporal.get(field.name) ?? 0,
        })];
      })
        // A key with `null` behind it is a column the record declares and does not fill,
        // and this function has always written them for relation fields. Omitted instead,
        // which is what "the provider has nothing to put here" actually means.
        .filter(([, value]) => value !== null && value !== undefined),
    ));
    return { ...entry, mode: 'initial-data', records };
  });
  return {
    ...plan,
    entities: populated,
    pendingEntityNames: (plan.pendingEntityNames ?? []).filter(name => !operationalResources.has(name)),
  };
}

export function deduplicateFixtureRecordsByIdentity(plan) {
  return {
    ...plan,
    entities: (plan?.entities ?? []).map(entry => {
      const seen = new Set();
      return {
        ...entry,
        records: (entry.records ?? []).filter(record => {
          const identity = record?.[entry.identityField];
          if (seen.has(identity)) return false;
          seen.add(identity);
          return true;
        }),
      };
    }),
  };
}

function recordTuple(record) {
  return JSON.stringify(stableValue(record));
}

function isValidTemporalValue(value) {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/u.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

// How many problems one failure reports. Every problem in the plan is found; this
// caps what the message carries, because a plan whose every entity is malformed is a
// different conversation from the four-entity fix this batching exists for.
const MAX_REPORTED_PROBLEMS = 25;

// One pass, every problem.
//
// This used to throw on the first violation it found. A measured run spent 17 minutes
// and 39 tool calls on eight sequential `fixtures` rounds -- ExpenseRecord identities,
// then InventoryItem duplicates, then Employee duplicates, then Employee duplicates
// again, then Budget identities -- each round a full regeneration of the author's
// fixture script for one line of feedback. The problems were all in the plan from the
// first round; only one of them was ever visible at a time.
//
// So the checks accumulate. A problem that makes the rest of an entity's checks
// meaningless -- a missing entry, an unreadable mode, records that are not there --
// still skips that entity, because reporting six consequences of one cause is the
// other way to waste a round.
export function validateFixturePlan(plan, appDefinition) {
  if (plan?.mode !== 'ai-authored-data') {
    throw new Error('FIXTURE_PLAN_INVALID: mode must be ai-authored-data');
  }
  const problems = [];
  const expected = createFixturePlan(appDefinition).entities;
  const entries = Array.isArray(plan.entities) ? plan.entities : [];
  const byName = new Map(entries.map(entry => [entry.entity, entry]));
  const entitiesByName = new Map((appDefinition?.app?.entities ?? []).map(entity => [entity.name, entity]));
  // Whether these records came from the reader's own attachment. See the empty-state
  // branch below for what it licenses and why the plan is the honest place to ask.
  const importedFromAttachment = entries.some(entry => entry?.source === 'imported');
  const publicDirectories = directoryEntityNames(appDefinition);
  const operationalResources = operationalResourceEntityNames(appDefinition);
  const publiclyReadable = publiclyReadableEntityNames(appDefinition);
  const operatorManaged = operatorManagedEntityNames(appDefinition);
  const accountSubjects = accountSubjectEntityNames(appDefinition);
  const mediaFieldsByEntity = new Map();
  for (const view of appDefinition?.app?.views ?? []) {
    if (!view?.entity) continue;
    const mediaFields = [view.imageField, view.mediaField, view.thumbnailField, view.coverField]
      .filter(value => typeof value === 'string' && value.trim().length > 0);
    if (mediaFields.length === 0) continue;
    const current = mediaFieldsByEntity.get(view.entity) ?? new Set();
    for (const field of mediaFields) current.add(field.trim());
    mediaFieldsByEntity.set(view.entity, current);
  }
  const globalTuples = new Map();
  const temporalProblems = [];
  for (const expectedEntity of expected) {
    const entry = byName.get(expectedEntity.entity);
    if (!entry) {
      problems.push(`missing entity ${expectedEntity.entity}`);
      continue;
    }
    if (!['initial-data', 'demo', 'empty-state'].includes(entry.mode)) {
      problems.push(`${entry.entity}.mode must be initial-data or empty-state`);
      continue;
    }
    // The two rules below and the two provider rules under `initial-data` are the same
    // question asked from opposite sides, and for one class of entity they used to
    // answer it in opposite directions -- with no third mode to escape to.
    //
    // A recorded ToC run: `Lead` is publicly readable and a directory entity, so
    // `providerBlocksDemoFixtures` fell through to `TRANSACTIONAL_ENTITY` and returned
    // true. `initial-data` therefore failed with "is a private or transactional ToC
    // entity that the local provider does not seed; use empty-state", and `empty-state`
    // failed with "publicly readable directory entity Lead requires initial records".
    // Each message named the mode the other rule rejects. The run followed them for
    // three `fixtures --apply` round trips, concluded the pack was wrong, and re-ran
    // `derive` and `scaffold` -- twice, 18 minutes, before any page was authored.
    //
    // The provider rule wins. It is the one about not fabricating records: a Lead or an
    // Inquiry holds submitted personal data, and seeding invented ones is worse than a
    // directory that opens empty. So a provider-blocked entity is exempt from both
    // "requires records" rules rather than trapped between them.
    const providerBlocked = hasProviderBlockedPrimaryField(entitiesByName.get(entry.entity))
      || providerBlocksDemoFixtures(appDefinition, entitiesByName.get(entry.entity));
    if (entry.mode === 'empty-state') {
      // The reader handed over their own data, and it says nothing about this entity.
      //
      // The three refusals below all argue the same way: an unseeded surface cannot be
      // demonstrated, so put records in it. That argument is right about a product being
      // *shown*, and it is wrong about a product being *filled in* — when an attachment
      // was imported, the entity that import covers nothing for has no records, and the
      // rows this rule asks for would be this business reading invented facts about
      // itself. A generated municipal-services product shipped an 操作审计 page whose one
      // flagged row read 「飞书开放接口返回 429 频率限制，待办推送未送达」 — specific,
      // plausible, and about an integration that does not exist.
      //
      // Self-evidencing, and that is why it is read off the plan rather than passed in:
      // `source: 'imported'` is written by `ingest.mjs` on every entity an attachment
      // actually fed, so a plan carrying at least one of them proves the import happened,
      // and an entry without it is one the import passed over. No new parameter, no file
      // read from a synchronous validator, and nothing a hand-edit can assert that the
      // importer did not already write.
      //
      // The other half of the same decision is on the request side, in forge's
      // `fixtures.mjs` (`zipUncoveredEntities`): the two are one rule and had to move
      // together, because this validator and `fixtureModeConstraint` are the same question
      // asked from opposite sides — the paragraph above says what it costs when they
      // disagree, and a measured 行政成本 run paid it seven times over.
      if (importedFromAttachment && entry.source !== 'imported') {
        requireText(entry.reason, `${entry.entity}.reason`);
        continue;
      }
      if (accountSubjects.has(entry.entity)) {
        problems.push(`account table ${entry.entity} requires initial records: a role signs in as a row of it and the evaluation accounts bind to seeded rows by id`);
        continue;
      }
      if (!providerBlocked && operationalResources.has(entry.entity)) {
        problems.push(`operational resource entity ${entry.entity} requires non-sensitive initial records`);
        continue;
      }
      // The third "requires records" rule, and the one the other two could not reach: a
      // back-office entity is neither an operational resource nor publicly readable, so
      // both branches above skip it and `empty-state` passed silently. What it cost was
      // measured, not supposed -- two routed Views over one unseeded entity rendered
      // byte-identical screenshots at 390, 768 and 1440, and the run recorded `n/a` for
      // update, lifecycle and refusal because there was no row to act on.
      if (!providerBlocked && operatorManaged.has(entry.entity)) {
        problems.push(`${entry.entity} is read and driven through its lifecycle by a role `
          + '— a board or queue over it opens with no rows, so none of its declared '
          + 'transitions can be exercised and two Views over it render the same empty '
          + 'surface. Put it back to `initial-data` with one record per declared state; '
          + 'leave the fields that identify a person empty rather than inventing them');
        continue;
      }
      if (!providerBlocked && publicDirectories.has(entry.entity) && publiclyReadable.has(entry.entity)) {
        // Says which way to move it. The other half of this pair tells an entity to become
        // `empty-state`, and a run reading that generalised it across the plan and came
        // straight back here with four of them: the message it acted on named one entity
        // and read as a policy.
        problems.push(`publicly readable directory entity ${entry.entity} requires initial records `
          + '— the provider does seed this one, so put it back to `initial-data` with records');
        continue;
      }
      requireText(entry.reason, `${entry.entity}.reason`);
      continue;
    }
    if (hasProviderBlockedPrimaryField(entitiesByName.get(entry.entity))) {
      const entity = entitiesByName.get(entry.entity);
      const safe = (entity?.fields ?? []).find(field =>
        field.name !== entity?.primaryField && !providerStripsField(field)
        && field.sourceType === 'text' && field.required === true);
      problems.push(
        `${entry.entity}.${entity?.primaryField} is a contact channel, and the local provider `
        + 'strips those from every seeded record, so nothing would be left to identify a row by. '
        + 'Two answers, and which one is right depends on what this table holds. **A back-office '
        + 'table the product ships rows of** — an account list, a staff directory — keeps its '
        + 'records and moves its identity to a column the provider keeps'
        + (safe ? ` (\`primaryField: "${safe.name}"\`)` : ' (a name, a code)')
        + '; the contact column stays declared, and where it is the login identifier it is still '
        + 'seeded. **A private archive of what a visitor submitted about themselves** is '
        + '`empty-state` with a `reason`, because fabricating those is the defect this rule '
        + 'exists to prevent. Reaching for `empty-state` on the first kind leaves every relation '
        + 'column pointing at this entity unresolvable, and `seed-coverage` then fails the run.',
      );
      continue;
    }
    if (providerBlocksDemoFixtures(appDefinition, entitiesByName.get(entry.entity))) {
      // Scoped to the entity it names, because it was read as a policy and applied to the
      // plan. A ToC shop was told this about `Order`, switched five entities to
      // `empty-state`, and got `CartItem`, `DeliveryAddress`, `Coupon` and `Review` back as
      // "requires initial records" on the next round -- two rounds spent learning that the
      // first message was about one row.
      problems.push(
        `${entry.entity} is a private or transactional ToC entity that the local provider does not seed; `
        + 'use empty-state for this entity only. Every problem in this plan is listed here, so an '
        + 'entity not named is one the provider does seed and still owes records — switching it too '
        + 'comes back as "requires initial records".',
      );
      continue;
    }
    const integrationSettings = (appDefinition?.app?.integrations ?? appDefinition?.integrations ?? [])
      .some(integration => integration.config?.settingsEntity === entry.entity);
    if (!Array.isArray(entry.records) || (integrationSettings ? entry.records.length !== 1 : entry.records.length < 2)) {
      problems.push(integrationSettings
        ? `${entry.entity} configures an integration and requires exactly one settings record`
        : `${entry.entity} requires at least two initial records`);
      continue;
    }
    const identities = entry.records.map(record => record?.[entry.identityField]);
    if (identities.some(value => value === undefined || value === null || value === '')) {
      problems.push(`${entry.entity} is missing ${entry.identityField}`);
      continue;
    }
    // 除非这个领域自己说它会重(载荷的 `primaryFieldRepeats`,由 `createFixturePlan` 带到
    // 这个条目上)。默认拒绝是对的——标识是每个页面用来称呼一条记录的东西——但有些领域的
    // 规则就是它会重:「允许相同车牌存在多条登记」是一份 PRD 写了两遍的业务规则,而这条检查
    // 逼着那份载荷发明了一个内部登记号当主键,最后被印在每一行的标题位上。
    //
    // 这里放开的只有这一条。关系那一侧的约束在 dajgo-nocode 的 `reviewProblems` 里:被别的
    // 实体指着的实体照旧拒绝,因为关系值存的是目标的标识字符串。
    if (entry.identityRepeats !== true && new Set(identities).size !== identities.length) {
      problems.push(
        `${entry.entity} identities must be unique, and ${identities.length} records repeat a value of ${entry.identityField}: ${identities.join(', ')}. Give each record its own ${entry.identityField}; do not add a field the entity does not declare, and do not invent a value outside a declared option set`,
      );
    }
    if (entry.expectedStates?.length > 0) {
      const observed = new Set(entry.records.map(record => record?.[entry.stateField]));
      const missing = entry.expectedStates.filter(state => !observed.has(state));
      if (missing.length > 0) problems.push(`${entry.entity} missing states ${missing.join(', ')}`);
    }
    const entity = entitiesByName.get(entry.entity);
    for (const field of entity?.fields ?? []) {
      const values = entry.records
        .map(record => record?.[field.name])
        .filter(value => value !== undefined && value !== null && value !== '');
      if (mediaFieldsByEntity.get(entry.entity)?.has(field.name) && values.length !== entry.records.length) {
        problems.push(`${entry.entity}.${field.name} requires non-empty media for every initial record`);
      }
      if (values.length === 0) continue;
      if (looksLikeImageField(field)) {
        const distinct = new Set(values.map(String));
        if (values.length > 1 && distinct.size < 2) {
          problems.push(`${entry.entity}.${field.name} requires distinct media across initial records`);
        }
      }
      const hasDeclaredType = typeof field.type === 'string' && field.type.trim().length > 0;
      const isCalendarTemporal = ['date', 'datetime'].includes(field.type)
        || (!hasDeclaredType && TEMPORAL_FIELD.test(field.name));
      if (isCalendarTemporal) {
        const invalid = values.find(value => !isValidTemporalValue(value));
        if (invalid !== undefined) temporalProblems.push(`${entry.entity}.${field.name}`);
      }
    }
    // Identity used to be the only thing standing between three records and three
    // copies of one record. Now that an entity with no natural identity field gets a
    // synthesized one, that key is unique by construction and hides identical content
    // behind it -- so the content is compared directly, with the identity removed so it
    // cannot do the hiding. Two tributes for the same person differ by when they were
    // left; three byte-identical rows are a fixture that never varied.
    //
    // One report per entity. A generator that emitted the same row eighty times has one
    // defect, and eighty lines naming it would push every other entity's problem out of
    // the message this batching exists to fill.
    const authoredTuples = new Map();
    // 一个除标识之外没有别的字段的实体,这条检查的前提在它身上不成立。
    //
    // 上面那一行把标识摘掉再比剩下的内容,靠的是「剩下的内容」存在。当实体只声明了一个字段、
    // 而它正好就是标识时,摘掉之后每条记录都剩一个空元组 —— 于是第二行必然等于第一行,
    // 三个各不相同的标签(紧急/常规/归档)被判成「repeats one record」。拒绝理由要作者
    // 「Vary the fields that carry meaning for this entity」,而那些字段一个都不存在:
    // 这道门在这种输入上无法被放行,而 R17-PLAN 第 5 条说一道拒绝而无法放行的门比没有门更糟。
    //
    // 选的是让门自己认出这种输入,而不是加一个逃逸开关。开关要作者声明「我知道这里会重」,
    // 可这里并没有重 —— 标识唯一已经由上面那道 `identities must be unique` 保证了,而它是
    // 这种实体唯一能携带的差异。让作者去关一道本就不该开火的门,是把工具的判断错误
    // 记在作者账上;而多一个开关就多一个别人要先知道它存在才能通过的前提。
    //
    // 收得很窄:只有「声明的字段集合减去标识字段之后为空」才跳过。任何第二个字段一出现,
    // 下面的比较照旧 —— 那时候「让有意义的字段变化」是一句做得到的话。
    const declaredFields = (entitiesByName.get(entry.entity)?.fields ?? [])
      .map(field => field?.name)
      .filter(name => typeof name === 'string' && name !== '');
    const identityIsTheOnlyField = declaredFields.length > 0
      && declaredFields.every(name => name === entry.identityField);
    for (const record of entry.records) {
      const { [entry.identityField]: identity, ...authored } = record ?? {};
      const authoredTuple = recordTuple(authored);
      const twin = authoredTuples.get(authoredTuple);
      if (twin !== undefined && !identityIsTheOnlyField) {
        problems.push(
          `${entry.entity} repeats one record: ${entry.identityField} ${twin} and ${identity} differ in nothing else. Vary the fields that carry meaning for this entity -- who or what each record is about, and when -- rather than the identity alone`,
        );
        break;
      }
      authoredTuples.set(authoredTuple, identity);
      const tuple = recordTuple(record);
      const owner = globalTuples.get(tuple);
      if (owner && owner !== entry.entity) {
        problems.push(`heterogeneous entities reuse the same tuple: ${owner}, ${entry.entity}`);
        break;
      }
      globalTuples.set(tuple, entry.entity);
    }
  }
  if (temporalProblems.length > 0) {
    problems.push(
      `invalid date or time values in ${[...new Set(temporalProblems)].join(', ')}; date uses YYYY-MM-DD and datetime uses ISO 8601 such as YYYY-MM-DDTHH:mm:ss.sssZ`,
    );
  }
  if ((plan.pendingEntityNames ?? []).length > 0) {
    problems.push(`pending entities ${plan.pendingEntityNames.join(', ')}`);
  }
  const recordsByEntity = new Map(entries.map(entry => [
    entry.entity,
    new Set((entry.records ?? []).map(record => record?.[entry.identityField]).filter(Boolean)),
  ]));
  const expectedRelationships = createFixturePlan(appDefinition).relationships;
  const relationshipByKey = new Map((plan.relationships ?? []).map(relation => [relation.key, relation]));
  const entryByName = new Map(entries.map(entry => [entry.entity, entry]));
  for (const expectedRelationship of expectedRelationships) {
    const relationship = relationshipByKey.get(expectedRelationship.key);
    if (entryByName.get(expectedRelationship.sourceEntity)?.mode === 'empty-state') {
      if (relationship && Array.isArray(relationship.coverage) && relationship.coverage.length > 0) {
        problems.push(
          `empty-state source ${expectedRelationship.sourceEntity} cannot declare relationship coverage`,
        );
      }
      continue;
    }
    // And the target end, which this loop used to read only when a link already existed.
    // An entity the provider refuses to seed -- an order, a customer -- cannot be the far
    // side of a coverage link any more than it can be the near side, so demanding one
    // pits this rule against the mode rule two hundred lines above with nothing in
    // between that satisfies both. `forge`'s own `coverageProblems` carried the identical
    // asymmetry, which is why the deadlock survived a layer.
    if (entryByName.get(expectedRelationship.targetEntity)?.mode === 'empty-state') {
      if (relationship && Array.isArray(relationship.coverage) && relationship.coverage.length > 0) {
        problems.push(
          `empty-state target ${expectedRelationship.targetEntity} cannot be relationship coverage`,
        );
      }
      continue;
    }
    if (!relationship || !Array.isArray(relationship.coverage) || relationship.coverage.length === 0) {
      problems.push(`relationship ${expectedRelationship.key} requires coverage`);
      continue;
    }
    // One report per relationship, for the same reason the record loop takes one per
    // entity: a coverage list built against the wrong identity field is one mistake.
    for (const link of relationship.coverage) {
      if (!recordsByEntity.get(expectedRelationship.sourceEntity)?.has(link.sourceRecordId)) {
        problems.push(`relationship ${expectedRelationship.key} has unknown source record`);
        break;
      }
      if (!recordsByEntity.get(expectedRelationship.targetEntity)?.has(link.targetRecordId)) {
        problems.push(`relationship ${expectedRelationship.key} has unknown target record`);
        break;
      }
    }
  }
  if (problems.length === 0) return plan;
  throw fixturePlanInvalid(problems);
}

// The message a single problem produces is byte-identical to what this file threw
// before batching, so anything reading the text of a one-problem failure still reads
// the same string. Several problems are numbered, and `error.problems` carries them
// apart from the prose for a caller that would rather render them itself.
function fixturePlanInvalid(problems) {
  const shown = problems.slice(0, MAX_REPORTED_PROBLEMS);
  const omitted = problems.length - shown.length;
  const error = new Error(
    problems.length === 1
      ? `FIXTURE_PLAN_INVALID: ${problems[0]}`
      : `FIXTURE_PLAN_INVALID: ${problems.length} problems in this plan. Fix all of them in `
        + 'one pass -- they were all here on the first run, and rerunning after each one is '
        + `${problems.length} rounds of a browser-free stage:\n`
        + shown.map((problem, index) => `  ${index + 1}. ${problem}`).join('\n')
        + (omitted > 0 ? `\n  ... and ${omitted} more` : ''),
  );
  error.problems = problems;
  return error;
}

function planningDigest({ contract, familyPlan, fixturePlan }) {
  return digest({ contract, familyPlan, fixturePlan });
}

export async function issueUiPlanReceipt({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const artifacts = await readPlanningArtifacts(resolvedRoot);
  const receipt = {
    schemaVersion: 1,
    phase: 'ui-planned',
    planningDigest: planningDigest(artifacts),
    viewIds: artifacts.familyPlan.views.map(view => view.viewId),
    familyIds: artifacts.familyPlan.families.map(family => family.id),
  };
  await mkdir(path.join(resolvedRoot, '.manus'), { recursive: true });
  await writeFile(path.join(resolvedRoot, '.manus/ui-plan-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  return receipt;
}

async function requireFreshReceipt(appRoot) {
  const artifacts = await readPlanningArtifacts(appRoot);
  let receipt;
  try {
    receipt = await readJson(path.join(appRoot, '.manus/ui-plan-receipt.json'));
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error('UI_PLAN_RECEIPT_MISSING: run plan-ui before JSX');
    throw error;
  }
  if (receipt.planningDigest !== planningDigest(artifacts)) {
    throw new Error('UI_PLAN_RECEIPT_STALE: rerun plan-ui after updating planning artifacts');
  }
  return { ...artifacts, receipt };
}

async function readBatchHistory(appRoot) {
  try {
    return await readJson(path.join(appRoot, '.manus/batch-history.json'));
  } catch (error) {
    if (error?.code === 'ENOENT') return { schemaVersion: 1, batches: [] };
    throw error;
  }
}

// Views arrive in app-definition order, which interleaves families, so a plain prefix
// of `pending` scatters a batch across slices and splits a family's Views over two of
// them. Admitting a View whose slice is already in the batch -- and skipping past one
// whose slice is not, rather than stopping there -- caps the files while pulling each
// family's Views into a single lease, which is also what keeps a sibling View from
// being stranded in a file a later batch has to re-lease and re-author.
export function selectViewBatch({
  pendingViewIds = [],
  familyPlan,
  maxViews = MAX_VIEW_BATCH,
  maxSlices = MAX_SLICE_BATCH,
}) {
  const sliceByFamily = new Map(
    (familyPlan?.families ?? [])
      .filter(family => family?.id)
      .map(family => [family.id, family.implementationPath || family.id]),
  );
  const sliceByView = new Map(
    (familyPlan?.assignments ?? [])
      .filter(item => item?.viewId)
      .map(item => [item.viewId, sliceByFamily.get(item.familyId) ?? item.familyId ?? null]),
  );
  const admitted = [];
  const slices = new Set();
  for (const viewId of pendingViewIds) {
    if (admitted.length >= maxViews) break;
    // A View the plan never assigned charges no slice; it rides along instead of
    // blocking the lease forever on a mapping that does not exist.
    const slice = sliceByView.get(viewId) ?? null;
    if (slice !== null && !slices.has(slice)) {
      if (slices.size >= maxSlices) continue;
      slices.add(slice);
    }
    admitted.push(viewId);
  }
  // One View is the floor: a lease that takes nothing never completes and never frees
  // the Views it skipped.
  return admitted.length > 0 ? admitted : pendingViewIds.slice(0, 1);
}

export async function nextViewBatch({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const { familyPlan, receipt } = await requireFreshReceipt(resolvedRoot);
  try {
    const active = await readJson(path.join(resolvedRoot, '.manus/current-batch.json'));
    if (active?.viewIds?.length > 0) return active;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const history = await readBatchHistory(resolvedRoot);
  const completed = new Set(history.batches.flatMap(batch => batch.viewIds ?? []));
  const pending = receipt.viewIds.filter(viewId => !completed.has(viewId));
  const viewIds = selectViewBatch({ pendingViewIds: pending, familyPlan });
  const batch = {
    schemaVersion: 1,
    batchNumber: history.batches.length + 1,
    planningDigest: receipt.planningDigest,
    viewIds,
    // The lease is no longer a prefix of pending, so count what it actually took.
    remainingAfterLease: Math.max(0, pending.length - viewIds.length),
  };
  await writeFile(path.join(resolvedRoot, '.manus/current-batch.json'), `${JSON.stringify(batch, null, 2)}\n`);
  return batch;
}

// A lease is sized in Views, but the brief it projects is sized by how much contract
// those Views carry, which is only known after the projection is built. When the
// projection overflows the Worker's bounded context, the lease is what has to give:
// this file is machine-written and sticky, so failing the batch instead left the
// operator no legal move -- every rerun read the same lease back and rebuilt the same
// oversized brief. Views dropped here were never recorded in batch history, so the
// next lease picks them up as pending; remaining grows by exactly that many.
export async function narrowViewBatch({ appRoot, viewCount }) {
  const resolvedRoot = path.resolve(appRoot);
  const batchPath = path.join(resolvedRoot, '.manus/current-batch.json');
  const batch = await readJson(batchPath);
  const leased = Array.isArray(batch.viewIds) ? batch.viewIds : [];
  const keep = Math.max(1, Math.min(viewCount, leased.length));
  if (keep >= leased.length) return batch;
  const narrowed = {
    ...batch,
    viewIds: leased.slice(0, keep),
    remainingAfterLease: (batch.remainingAfterLease ?? 0) + (leased.length - keep),
  };
  await writeFile(batchPath, `${JSON.stringify(narrowed, null, 2)}\n`);
  return narrowed;
}

export function familySourceMarkers(family) {
  const semanticId = typeof family?.id === 'string' ? family.id.replace(/^family-/u, '') : '';
  return [...new Set([family?.renderKey, family?.id, semanticId].filter(Boolean))];
}

async function verifyFamilySource(appRoot, family, assignedViewIds) {
  const resolved = path.resolve(appRoot, family.implementationPath);
  if (resolved !== appRoot && !resolved.startsWith(`${appRoot}${path.sep}`)) {
    throw new Error(`PAGE_FAMILY_SOURCE_INVALID: ${family.implementationPath}`);
  }
  let source;
  try {
    source = await readFile(resolved, 'utf8');
  } catch (error) {
    throw new Error(`PAGE_FAMILY_SOURCE_MISSING: ${family.implementationPath}`, { cause: error });
  }
  // Authored product code naturally exposes the semantic family id through
  // data attributes or component configuration. Requiring the synthetic
  // `family:<id>` marker as well only creates a non-functional repair turn.
  // Planned ids carry their own synthetic `family-` prefix, so the bare
  // semantic id (usually the assigned view id) must satisfy this too.
  const markers = familySourceMarkers(family);
  if (!markers.some(marker => source.includes(marker))) {
    const alternates = markers
      .filter(marker => marker !== family.renderKey)
      .map(marker => `"${marker}"`)
      .join(' or ');
    throw new Error(
      `PAGE_FAMILY_SOURCE_INVALID: ${family.implementationPath} lost its family marker; restore "${family.renderKey}" (a comment or data attribute containing ${alternates} also satisfies this) without changing business behavior, then rerun complete-batch`,
    );
  }
  const missing = assignedViewIds.filter(viewId => !source.includes(viewId));
  if (missing.length > 0) {
    throw new Error(
      `PAGE_FAMILY_SOURCE_INVALID: ${family.implementationPath} does not render assigned View(s) ${missing.join(', ')}; implement them in this family file, then rerun complete-batch`,
    );
  }
}

export async function completeViewBatch({ appRoot }) {
  const resolvedRoot = path.resolve(appRoot);
  const { familyPlan, receipt } = await requireFreshReceipt(resolvedRoot);
  const batch = await readJson(path.join(resolvedRoot, '.manus/current-batch.json'));
  if (!Array.isArray(batch.viewIds) || batch.viewIds.length < 1 || batch.viewIds.length > MAX_VIEW_BATCH) {
    throw new Error(`VIEW_BATCH_INVALID: batch must contain 1-${MAX_VIEW_BATCH} Views`);
  }
  if (batch.planningDigest !== receipt.planningDigest) {
    throw new Error('VIEW_BATCH_INVALID: batch belongs to a stale plan');
  }
  const assignments = familyPlan.assignments.filter(item => batch.viewIds.includes(item.viewId));
  for (const family of familyPlan.families) {
    const viewIds = assignments.filter(item => item.familyId === family.id).map(item => item.viewId);
    if (viewIds.length > 0) await verifyFamilySource(resolvedRoot, family, viewIds);
  }
  const history = await readBatchHistory(resolvedRoot);
  history.batches.push({ batchNumber: batch.batchNumber, viewIds: batch.viewIds, planningDigest: batch.planningDigest });
  await writeFile(path.join(resolvedRoot, '.manus/batch-history.json'), `${JSON.stringify(history, null, 2)}\n`);
  await writeFile(path.join(resolvedRoot, '.manus/current-batch.json'), `${JSON.stringify({ schemaVersion: 1, viewIds: [] }, null, 2)}\n`);
  return { status: 'completed', implemented: batch.viewIds.length, remaining: batch.remainingAfterLease };
}

async function verifyStyleArchitecture(appRoot, familyPlan) {
  const manifest = await readJson(path.join(appRoot, 'industry/style-architecture.json'));
  const strategy = manifest.visualStrategy;
  if (!strategy || typeof strategy !== 'object') {
    throw new Error('STYLE_ARCHITECTURE_INVALID: visualStrategy is required before implementation');
  }
  for (const field of ['audience', 'signature', 'typography', 'color', 'responsiveTopology', 'mediaPolicy']) {
    if (typeof strategy[field] !== 'string' || strategy[field].trim().length < 20) {
      throw new Error(`STYLE_ARCHITECTURE_INVALID: visualStrategy.${field} requires a concrete decision`);
    }
  }
  if (
    !Array.isArray(strategy.pageJobs)
    || strategy.pageJobs.length === 0
    || strategy.pageJobs.some(item => typeof item !== 'string' || item.trim().length < 10)
  ) {
    throw new Error('STYLE_ARCHITECTURE_INVALID: visualStrategy.pageJobs requires concrete page jobs');
  }
  if (
    !['adopt', 'adapt', 'ignore'].includes(strategy.referenceDecision?.decision)
    || typeof strategy.referenceDecision?.reason !== 'string'
    || strategy.referenceDecision.reason.trim().length < 20
  ) {
    throw new Error('STYLE_ARCHITECTURE_INVALID: visualStrategy.referenceDecision requires adopt, adapt, or ignore with a reason');
  }
  requireText(manifest.tokensPath, 'style.tokensPath');
  if (!Array.isArray(manifest.shellPaths) || manifest.shellPaths.length === 0) {
    throw new Error('STYLE_ARCHITECTURE_INVALID: shellPaths is required');
  }
  const paths = [manifest.tokensPath, ...manifest.shellPaths];
  for (const family of familyPlan.families) {
    requireText(manifest.familyStyles?.[family.id], `style.familyStyles.${family.id}`);
    paths.push(manifest.familyStyles[family.id]);
  }
  const warnings = [];
  for (const relativePath of new Set(paths)) {
    const source = await readFile(path.join(appRoot, relativePath), 'utf8');
    const lines = source.split('\n').length - 1;
    if (lines > 800) warnings.push(`${relativePath} has ${lines} lines; consider splitting by page family`);
  }
  return warnings;
}

export async function verifyGenerationGovernance({ appRoot, requireCompletedBatches = true }) {
  const resolvedRoot = path.resolve(appRoot);
  const { familyPlan, receipt } = await requireFreshReceipt(resolvedRoot);
  const history = await readBatchHistory(resolvedRoot);
  for (const batch of history.batches) {
    if (!Array.isArray(batch.viewIds) || batch.viewIds.length < 1 || batch.viewIds.length > MAX_VIEW_BATCH) {
      throw new Error(`VIEW_BATCH_INVALID: history batch exceeds ${MAX_VIEW_BATCH} Views`);
    }
  }
  const completed = new Set(history.batches.flatMap(batch => batch.viewIds));
  if (requireCompletedBatches) {
    const missing = receipt.viewIds.filter(viewId => !completed.has(viewId));
    if (missing.length > 0) throw new Error(`VIEW_BATCH_INCOMPLETE: ${missing.join(', ')}`);
  }
  for (const family of familyPlan.families) {
    const viewIds = familyPlan.assignments.filter(item => item.familyId === family.id).map(item => item.viewId);
    await verifyFamilySource(resolvedRoot, family, viewIds);
  }
  return {
    plannedViews: receipt.viewIds.length,
    completedViews: completed.size,
    batches: history.batches.length,
    styleWarnings: await verifyStyleArchitecture(resolvedRoot, familyPlan),
  };
}
