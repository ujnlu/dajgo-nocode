// Who the acting person *is*, when the contract says they are one of the records.
//
// A relation control offers the rows of its target entity, so a role that may not read
// that entity is shown an empty listbox for a field it is nonetheless required to fill.
// Measured on a delivered coffee product: `member` may create an `Order`, `Order.member`
// points at `Member`, and the contract grants `member` no read on `Member` -- correctly,
// since that table is the other customers. The form rendered a disabled box and the
// person could not place an order at all.
//
// Opening the read is the wrong repair (it discloses every member to every member), and
// so is dropping the required check (it produces an order belonging to nobody). The
// third answer is that the person does not need to *choose* the member: they are one.
// So the contract names the entity a role is an instance of, the server writes the field
// from the acting record, and the client shows the person their own name where the dead
// control used to be.
//
// Split out of `repository.ts` because every function here is a pure function of a plan,
// an actor and rows -- no database, no transaction, no request. `repository.ts` cannot be
// imported under `node --test` (its neighbours' imports are extension-less), and these
// are exactly the rules a security test has to be able to call directly.

import type { DomainActor, DomainEntity, DomainPlan, StoredDomainRecord } from './types';

export type ActorSubject = { entity: string; id: string; label: string };

// The entity this role *is*, when the contract says it is one.
//
// `subject` is written onto the role by `deriveActorSubjects` in
// `new-sKills/scripts/actor-subject.mjs` and reaches here untouched: `compileRoles` puts
// a role's whole definition into `plan.policies[].definition`. Absent for every role that
// picks its relations normally, which is nearly all of them.
export function subjectEntityOf(plan: DomainPlan, role: string): string | null {
  const definition = plan.policies.find(item => item.kind === 'role' && item.id === role)?.definition as
    | Record<string, unknown>
    | undefined;
  const subject = definition?.subject;
  if (!subject || typeof subject !== 'object') return null;
  const entity = (subject as Record<string, unknown>).entity;
  return typeof entity === 'string' && entity !== '' ? entity : null;
}

/**
 * The record the actor *is*: the one row of their subject entity they own.
 *
 * Ownership, and nothing else. There is no name match, no "first row of the table"
 * fallback and no synthesised record, because every one of those invents an identity the
 * database does not hold -- and inventing one is worse than the empty control this whole
 * mechanism exists to remove. It is also what makes a mis-derived subject harmless: a
 * role that is not really a `Member` owns no `Member`, so this returns `null` and the
 * form falls back to saying the field cannot be filled.
 *
 * `_ownerId` is stamped on every row by `resolveCreateAuthority` at create time and by
 * `demo-seed` for the personas, so this is the same identity the `scope: 'own'` read
 * policies already resolve against -- not a second notion of who you are.
 *
 * Deliberately reads rows directly rather than through `list`: the actor cannot read this
 * entity (that is the premise), so a permission-filtered read would return nothing. The
 * disclosure is bounded to the one row the actor owns, and the label is the entity's own
 * `primaryField` -- the same string the person already sees as their account name.
 */
export function actorSubject(
  plan: DomainPlan,
  actor: DomainActor,
  rowsOf: (entityName: string) => StoredDomainRecord[],
): ActorSubject | null {
  const entityName = subjectEntityOf(plan, actor.role);
  if (!entityName) return null;
  const entity = plan.entities.find(item => item.name === entityName);
  if (!entity) return null;
  const rows = rowsOf(entityName);
  // 本人自己说的那条,先认 —— 从产品自己的账号记录登录进来的身份带着它(`account-sign-in.ts`)。
  // `_ownerId` 回答的是「谁创建了这条记录」,而教练创建的客户账号归属在教练名下:靠它去找
  // 「登录进来的这个客户是谁」永远找不到,于是表单把本人印成一个填不了的空。
  const claimed = actor.subjectId
    ? rows.find(candidate => String(candidate.id) === actor.subjectId)
    : undefined;
  const owned = rows
    .filter(record => typeof record._ownerId === 'string' && record._ownerId === actor.id)
    .sort((a, b) => (a.createdAt - b.createdAt) || String(a.id).localeCompare(String(b.id)));
  const record = claimed ?? owned[0];
  if (!record) return null;
  const primary = entity.primaryField ? record[entity.primaryField] : undefined;
  const label = primary === undefined || primary === null || String(primary) === ''
    ? String(record.id)
    : String(primary);
  return { entity: entityName, id: String(record.id), label };
}

/**
 * The entity a relation field points at, in either shape the compiler emits.
 *
 * `compileEntity` writes `relation: stableContractValue(field.relation ?? field.relationEntity)`,
 * so the value is an object when the source declared `relation: { entity }` and a bare
 * string when it declared `relationEntity: 'X'` -- and both spellings are in the shipped
 * pack library. Comparing the field against a name directly matched only the string form,
 * which meant the binding quietly did nothing on every contract written the other way:
 * no error, no bound field, just the empty picker it was supposed to replace.
 */
export function relationTargetOf(field: { relation?: unknown }): string | null {
  const value = field.relation;
  if (typeof value === 'string') return value === '' ? null : value;
  if (value && typeof value === 'object') {
    const entity = (value as Record<string, unknown>).entity;
    if (typeof entity === 'string' && entity !== '') return entity;
  }
  return null;
}

/** The relation fields on `entity` whose target is the acting role's subject entity. */
export function actorBoundRelationFields(
  plan: DomainPlan,
  entity: DomainEntity,
  role: string,
): string[] {
  const rolePolicy = plan.policies.find(item => item.kind === 'role' && item.id === role);
  const subjectEntity = subjectEntityOf(plan, role);
  if (!subjectEntity) return [];
  // 作用域列(`Sale.dealer`)**不**绑定。绑定会静默覆盖客户端送来的值,而这个仓库对跨作用域的
  // 写一直是拒绝(`scopeConflict`,`row-scope-two-spellings` 钉着它)。经理在新建时选到别家门店
  // 这条 blocker 由另一头修好:`ownScopeRow` 让他读得到、且只读得到自己那一家,于是选择器里
  // 本来就只有一项。两处都不动写入语义。
  const candidates = entity.fields
    .filter(field => field.sourceType === 'relation' && relationTargetOf(field) === subjectEntity)
    .map(field => field.name);
  const grant = (rolePolicy?.definition?.entities as Record<string, { actorFields?: unknown }> | undefined)?.[entity.name];
  const actorFields = grant?.actorFields;
  if (Array.isArray(actorFields)) return candidates.filter(name => actorFields.includes(name));
  if ((rolePolicy?.definition?.subject as { bindRelations?: boolean } | undefined)?.bindRelations === false) return [];
  // Several links can point at the same account table while naming different people.
  // An explicit subject-scoped read tells us which link represents this actor; binding
  // all of them would silently turn a requester into their own assigned handler.
  const definition = plan.policies.find(item => item.kind === 'role' && item.id === role)
    ?.definition as { entities?: Record<string, { read?: unknown }> } | undefined;
  const read = definition?.entities?.[entity.name]?.read;
  if (typeof read !== 'string') return candidates;
  // 两种拼法,同一件事。`recordPermissionExpressionMatches` 早就把 `user.id` 与
  // `user.subjectId` 收在同一个分支里当行级收窄,而这里只认后者 —— 于是一份用
  // `record.salesperson == user.id` 写的授权落进「一个都没点名」那一档,`candidates`
  // 原样返回,`reviewer` 也被绑成本人。那正是这段收窄存在的理由要挡的事:
  // 把申请人同时变成他自己的处理人。
  const scoped = [...read.matchAll(/\brecord\.([A-Za-z_][A-Za-z0-9_]*)\s*==\s*user\.(?:subjectId|id)\b/gu)]
    .map(match => match[1]);
  return scoped.length > 0 ? candidates.filter(name => scoped.includes(name)) : candidates;
}

/** A field assigned to a later role is never accepted from another creator. */
export function stripForeignCreateFields(
  entity: DomainEntity,
  input: Record<string, unknown>,
  role: string,
): Record<string, unknown> {
  const withheld = new Set(entity.fields
    .filter(field => field.filledBy && field.filledBy !== role)
    .map(field => field.name));
  return Object.fromEntries(Object.entries(input).filter(([key]) => !withheld.has(key)));
}

/**
 * Force every relation pointing at the actor's subject entity to the actor's own record.
 *
 * The client's value is overwritten, never merged: a submitted `member` naming somebody
 * else's row is the security case this function exists for, and a check that only filled
 * the field when it was empty would let that value through. Same authority as
 * `applyCreateAuthorityFields` above, which has always overwritten `ownerId`/`createdBy`
 * for exactly this reason -- the difference is only that the field is named by the
 * contract's relations rather than by convention.
 *
 * Fail-closed when the subject cannot be resolved. A role the contract declares to be a
 * subject never supplies these fields from the client -- not when the binding works, and
 * not when it fails. The first draft returned `input` untouched in that case, which is the
 * one path an attacker can actually reach: authenticate as a role whose subject record has
 * been deleted (or was never seeded, or whose ownership never got stamped -- see
 * `demo-seed`), submit `member: <somebody else's id>`, and the value is stored verbatim,
 * because every other guard here assumes the overwrite below ran. Stripping instead means
 * the field arrives unset, so the contract's own `nullable: false` refuses the create with
 * `<field> is required` -- the same refusal any missing required field gets -- and a
 * nullable one is written empty rather than wrong. Either way the client's value never
 * lands.
 */
export function applyActorSubjectRelations(
  plan: DomainPlan,
  entity: DomainEntity,
  input: Record<string, unknown>,
  actor: DomainActor,
  subject: ActorSubject | null,
  /** The scope row this actor stands in, when a bound column points at the scope entity. */
  tenant: ActorSubject | null = null,
): Record<string, unknown> {
  // Computed before the `subject` check, deliberately: whether these fields are the
  // client's to send depends on the role's declaration alone, never on whether the
  // lookup happened to succeed.
  const bound = new Set(actorBoundRelationFields(plan, entity, actor.role));
  if (bound.size === 0) return input;
  const withoutBound = Object.fromEntries(Object.entries(input).filter(([key]) => !bound.has(key)));
  // Each bound column takes the row of **its own** target entity. A role can be bound on two
  // of them at once — the person it is (`Sale.salesperson` → `Personel`) and the scope it
  // stands in (`Sale.dealer` → `Dealer`) — and writing `subject.id` into both put a
  // salesperson's row id in the dealer column: every create answered 400
  // `dealer: reference is unavailable`, on a form that had correctly stopped asking.
  const rowFor = (name: string): string | undefined => {
    const field = entity.fields.find(item => item.name === name);
    const target = field ? relationTargetOf(field) : null;
    if (tenant && target === tenant.entity) return tenant.id;
    if (subject && target === subject.entity) return subject.id;
    return undefined;
  };
  const resolved = [...bound]
    .map(name => [name, rowFor(name)] as const)
    .filter((pair): pair is readonly [string, string] => typeof pair[1] === 'string');
  return { ...withoutBound, ...Object.fromEntries(resolved) };
}

/**
 * Drop bound relations from an *update*.
 *
 * Not rebound to the actor, dropped: on an existing record the relation is a link between
 * two things that already exist, and a role that cannot read the target must be able to
 * change neither -- not to somebody else's record, and not to its own. `update` merges
 * over the stored data, so removing the key keeps whatever the record already says.
 *
 * Measured on the furniture contract, this is what keeps a role holding an unscoped
 * `update` grant from rewriting the subject of a record it did not create.
 */
/**
 * The bound relations a transition's own side effects may still write: those whose resolved
 * value *is* the acting record.
 *
 * `stripActorSubjectRelations` exists so a client cannot choose which member of the account
 * table a row points at -- the server binds it on create. A transition side effect is not
 * the client: `{ courier: "$user.subjectId" }` on the 接单 edge is the contract saying "the
 * row this role accepts becomes theirs", and stripping it left a delivered delivery platform
 * moving the call to 已接单 with no courier on it -- after which the courier's own scoped
 * read (`record.courier == user.subjectId`) no longer admitted the row, the post-write read
 * threw 403, and the state change had already been committed. Only a value equal to the
 * actor's own subject (by id or by identity string) is let back through; anything else the
 * strip still removes.
 */
export function actorOwnSubjectValues(
  stripped: Record<string, unknown>,
  resolved: Record<string, unknown>,
  boundFields: readonly string[],
  actor: DomainActor,
): Record<string, unknown> {
  const own = new Set([actor.subjectId, actor.subjectIdentity]
    .filter((value): value is string => typeof value === 'string' && value !== ''));
  if (own.size === 0) return stripped;
  const kept: Record<string, unknown> = { ...stripped };
  for (const field of boundFields) {
    const value = resolved[field];
    if (typeof value === 'string' && own.has(value)) kept[field] = value;
  }
  return kept;
}

export function stripActorSubjectRelations(
  plan: DomainPlan,
  entity: DomainEntity,
  input: Record<string, unknown>,
  role: string,
): Record<string, unknown> {
  const bound = new Set(actorBoundRelationFields(plan, entity, role));
  if (bound.size === 0) return input;
  return Object.fromEntries(Object.entries(input).filter(([key]) => !bound.has(key)));
}

/**
 * Which seeded record each test persona owns, for the roles the contract says *are* one.
 *
 * `actorSubject` resolves an actor's own record by ownership and by nothing else -- no
 * name match, no first-row fallback -- which is what keeps it from inventing an identity.
 * The consequence is that a seeded `Member` owned by `system-initial-data` belongs to
 * nobody, so a `member` persona has no subject, and the create form that motivated all of
 * this would still refuse to bind. This is the one place allowed to close that gap,
 * because a persona is already a fabricated identity: `persona-member:member` is not a
 * real login either. What it must not do is fabricate a *record* -- it only hands out
 * rows the fixture stage already wrote.
 *
 * Deterministic and distinct: roles are taken in sorted order and given successive rows,
 * so two roles sharing a subject entity (a `visitor` and a `member` both being a
 * `Customer`) are two different customers, and a QA pass can tell one from the other. The
 * assignment is stable across boots because both the role order and the fixture ids are.
 *
 * Returns the assignments rather than performing them, so `tests` can check the mapping
 * without a database.
 */
export function personaSubjectOwnership(
  policies: readonly { kind: string; id: string; definition: Record<string, unknown> }[],
  idsByEntity: ReadonlyMap<string, readonly string[]>,
  dataOf: ReadonlyMap<string, Record<string, unknown>> = new Map(),
): { entity: string; id: string; ownerId: string }[] {
  const taken = new Set<string>();
  const assignments: { entity: string; id: string; ownerId: string }[] = [];
  const roles = policies
    .filter(policy => policy.kind === 'role')
    .map(policy => policy.id)
    .sort((a, b) => a.localeCompare(b));
  for (const role of roles) {
    const subject = policies.find(policy => policy.kind === 'role' && policy.id === role)
      ?.definition?.subject as Record<string, unknown> | undefined;
    const entity = typeof subject?.entity === 'string' ? subject.entity : null;
    if (!entity) continue;
    const ids = idsByEntity.get(entity) ?? [];
    const roleField = typeof subject?.roleField === 'string' ? subject.roleField : null;
    const id = ids.find(candidate => !taken.has(`${entity}\u0000${candidate}`)
      && (!roleField || dataOf.get(`${entity}\u0000${candidate}`)?.[roleField] === role));
    if (!id) continue;
    taken.add(`${entity}\u0000${id}`);
    assignments.push({ entity, id, ownerId: `persona-${role}` });
  }
  return assignments;
}

/**
 * What persona ownership should look like this boot: rows to release, then rows to claim.
 *
 * Separated from the SQL that runs it so both *modes* are testable without a database --
 * the defect this replaced was not in a statement, it was in where the statements sat
 * relative to the seed-history gate, and a test that could only run the happy path would
 * not have seen it.
 *
 * `releases` is every seeded row restored to the owner the fixture stage gave it, and it
 * is unconditional: with personas off it is the whole job (a claim from an earlier boot is
 * let go), and with personas on it runs first so a reassigned or renamed role does not
 * leave its old row stranded. The caller is expected to bound the release to rows a
 * `persona-` id actually owns, so a real login's record is never rewritten.
 *
 * Each claim carries `expectedOwnerId` -- the seeded owner, which is exactly what the
 * release above leaves behind -- and the caller compares it before writing. A claim that
 * only matched on `(entity, id)` was the hole: the release is bounded to `persona-` owners
 * and correctly declines to touch a row a real login has taken over, and then the claim
 * overwrote that same row anyway, because a fixture id is a *stable* id and nothing stops
 * a real user from ending up owning one. Reproduced in SQL against a row owned by
 * `real-user-42`. The compare-and-set makes the pair of statements agree: a row that is
 * not sitting at its seeded owner is a row this function has no claim on.
 */
export function personaOwnershipPlan(
  policies: readonly { kind: string; id: string; definition: Record<string, unknown> }[],
  fixtures: readonly { entity: string; id: string; seededOwnerId: string; data?: Record<string, unknown> }[],
  personasOn: boolean,
  entities: readonly DomainEntity[] = [],
): {
  releases: { entity: string; id: string; ownerId: string }[];
  claims: { entity: string; id: string; ownerId: string; expectedOwnerId: string }[];
  /**
   * 每个 subject 角色**是**哪条记录 —— `{ role, entity, id }`,`router.ts` 把 `id` 绑成演示身份
   * 的 `subjectId`。
   *
   * 和 `claims` 分开发,因为 `claims` 里混着 `personaScopedOwnership` 按关系分给这个身份的
   * 那些行(它的计划、它的上传),而「我是谁」只有一条。混着读会把一条训练计划的 id 当成
   * 「这个人是谁」,那种错比空列表更难看出来。
   *
   * 存在的理由和 `demoPersonaTenants` 一模一样:`record.<字段> == user.subjectId` 这类授权
   * 由服务端逐行判定,而 `persona-<role>:<role>` 这个头不带记录 id。少了这一步,收窄过的页面
   * 在演示身份下**一行都不显示** —— 租户那一版正是这么翻的车,四个页面全空而静态门全绿。
   */
  subjects: { role: string; entity: string; id: string; identity?: string }[];
} {
  const releases = fixtures.map(fixture => ({
    entity: fixture.entity,
    id: fixture.id,
    ownerId: fixture.seededOwnerId,
  }));
  if (!personasOn) return { releases, claims: [], subjects: [] };
  const idsByEntity = new Map<string, string[]>();
  for (const fixture of fixtures) {
    const ids = idsByEntity.get(fixture.entity) ?? [];
    ids.push(fixture.id);
    idsByEntity.set(fixture.entity, ids);
  }
  const seededOwnerOf = new Map(fixtures.map(fixture => [`${fixture.entity}\u0000${fixture.id}`, fixture.seededOwnerId]));
  const dataOf = new Map(fixtures.map(fixture => [`${fixture.entity}\u0000${fixture.id}`, fixture.data ?? {}]));
  // The subject claims are computed first for two reasons that arrive at the same
  // argument. The scoped share *reads* them -- which rows are mine is answered by which
  // record I am -- and it also has to deal around them: both passes deal from the same
  // deck, so a row spent on a subject is a row the scoped pass must not count on.
  // De-duplicating after the fact left the second claimant with nothing and said nothing
  // about it.
  const subjectClaims = personaSubjectOwnership(policies, idsByEntity, dataOf);
  const assigned = [
    ...subjectClaims,
    ...personaScopedOwnership(policies, idsByEntity, { dataOf, entities, subjectClaims }),
  ];
  const seen = new Set<string>();
  const claims = assigned
    .filter(claim => {
      const key = `${claim.entity}\u0000${claim.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(claim => ({
      ...claim,
      expectedOwnerId: seededOwnerOf.get(`${claim.entity}\u0000${claim.id}`) ?? '',
    }));
  return {
    releases,
    claims,
    // `ownerId` 是 `persona-<role>`,这里把角色名取回来 —— `personaSubjectOwnership` 就是按这个
    // 形状发的,所以没有第二处地方需要知道这条约定。
    subjects: subjectClaims.map(claim => {
      // 这条记录的标识串 —— 关系字段的另一种写法存的就是它(见 `DomainActor.subjectIdentity`)。
      // 从这一批 fixture 自己的数据里取,取不到就不发:一个猜出来的标识会让别人的行匹配上。
      const primaryField = entities.find(entity => entity.name === claim.entity)?.primaryField;
      const value = primaryField
        ? (dataOf.get(`${claim.entity}\u0000${claim.id}`) ?? {})[primaryField]
        : undefined;
      const identity = typeof value === 'string' && value.trim() !== '' ? value : null;
      return {
        role: claim.ownerId.startsWith('persona-') ? claim.ownerId.slice('persona-'.length) : claim.ownerId,
        entity: claim.entity,
        id: claim.id,
        ...(identity ? { identity } : {}),
      };
    }),
  };
}

/**
 * Seeded rows given to the persona whose grant is scoped to them.
 *
 * Without this a row-scoped read is correct and unusable in a demo. `demo-seed` stamps
 * every seeded row `system-initial-data`, `personaSubjectOwnership` above claims only the
 * one row of the entity a role *is* -- so a `customer` holding `{ read: true, scope: 'own' }`
 * on `Appointment` owns no appointment and opens that page empty. The expression form has
 * the same outcome for a different reason: `record.customer` holds the related record's
 * identity value and `user.id` is `persona-customer`, which are never equal.
 *
 * That is the trap this closes. Scoping the read is the correct product decision -- two
 * acceptance reviews scored its absence -- and until now taking it traded a privacy defect
 * for an empty page, which reads worse.
 *
 * Half the rows, at least one, and never all of them where there is more than one. A persona
 * owning every row shows a page indistinguishable from the unscoped one, so the scope cannot
 * be seen to work; owning none shows nothing. The rows left behind are the other customers',
 * which is what makes the page honest about what it is filtering.
 */
/**
 * The rows that name this persona as theirs, when the entity says who each row is about.
 *
 * The share below used to be `ids.slice(0, share)` — the first half of the seeded rows, in
 * id order, chosen without ever asking whether the entity already records who each row
 * belongs to. On an entity that does, the two answers are unrelated, and the page shows
 * the reader a filtered list of *other people's* records: an acceptance review of a
 * delivered HR console scored two P0s on exactly this, 「面试官可看到多个不同面试官的12条
 * 记录」 and 「员工自助角色看到8名员工的请假记录」. Neither was an authorization defect —
 * the grant was scoped, the server filtered by `_ownerId`, `row-visibility` measured it —
 * and the rows it correctly handed the persona were about twelve other interviewers.
 *
 * So when the role *is* a record (`personaSubjectOwnership` claims exactly one row of the
 * subject entity) and this entity declares a relation into that subject entity, the
 * persona's rows are the ones whose relation value names that record. A seeded relation
 * holds the target's own identity string — `demo-fixtures.ts` resolves every coverage
 * link to `target.data[primaryField]` and says so — so this compares two values the
 * fixtures already wrote, and invents nothing.
 *
 * Returns `null` rather than an empty list when it cannot answer: no subject, no relation
 * into it, or no row naming it. Every one of those is a legitimate contract and the
 * arbitrary half remains the right demo for them — an order, an upload or a plan whose
 * owner is whoever created it is not recorded on the row at all.
 */
/** 两个名字去掉大小写、分隔符与复数后是不是同一个:`hiringManager` ↔ `hiring-manager`。 */
function sameName(a: string, b: string): boolean {
  const normal = (value: string) => value.toLowerCase().replace(/[^a-z]/gu, '').replace(/s$/u, '');
  const left = normal(a);
  return left !== '' && left === normal(b);
}

function rowsNamingTheSubject(
  entity: string,
  ids: readonly string[],
  role: string,
  context: {
    dataOf: ReadonlyMap<string, Record<string, unknown>>;
    entities: readonly DomainEntity[];
    subjectClaims: readonly { entity: string; id: string; ownerId: string }[];
  },
): string[] | null {
  const declaring = context.entities.find(candidate => candidate.name === entity);
  const relations = (declaring?.fields ?? []).filter(field => field.logicalType === 'relation'
    && typeof field.relation === 'string' && field.relation !== '');
  const claim = context.subjectClaims.find(entry => entry.ownerId === `persona-${role}`);

  // 角色被判定为某条记录时,用那条记录。这是主路径。
  let targetEntity = claim?.entity ?? null;
  let identity: unknown = null;
  if (claim && targetEntity) {
    const subjectEntity = context.entities.find(candidate => candidate.name === targetEntity);
    identity = subjectEntity
      ? context.dataOf.get(`${targetEntity}\u0000${claim.id}`)?.[subjectEntity.primaryField]
      : null;
  }

  // 判定不出来时的第二条路 —— 只读角色走的就是这一条。
  //
  // `subjectEntityFor` 的条件 1 只认 `create`,这是刻意的:它决定的是**服务端要不要替这个人
  // 填这个字段**,而拿一个只会改单的角色去猜「他就是那条记录」量出过真的假阳性
  // (物流、排产被判成一份报价单)。
  //
  // 但这里要决定的是另一件事:**演示开局把哪几行判给这个 persona**。它填不了任何字段,
  // 也放不宽任何授权 —— 唯一的替代品是「按 id 序取前一半」,而那个一定是错的:
  // 用人经理会看到十二个别人负责的投递。所以这里可以用一条更宽的判据,代价只是选错人,
  // 而选错人也仍然是「只见一个人的」,比「见十二个人的」离要求近得多。
  //
  // 判据仍然只读契约:**这个实体上有没有一个关系字段,它的名字就是这个角色的名字**
  // (`hiringManager` ↔ `hiring-manager`),而这个角色读不到那个目标实体。名字对上了,
  // 就把该字段取值相同的那一组行交给它 —— 取排序后的第一个值,与谁先被迭代到无关。
  if (!identity) {
    const named = relations.find(field => sameName(field.name, role)
      || sameName(String(field.relation), role));
    if (!named) return null;
    const values = [...new Set(ids
      .map(id => context.dataOf.get(`${entity}\u0000${id}`)?.[named.name])
      .filter((value): value is string => typeof value === 'string' && value.trim() !== ''))].sort();
    if (values.length < 2) return null;   // 只有一个取值时「只见自己的」看不出来,退回一半
    targetEntity = String(named.relation);
    identity = values[0];
  }

  const subjectIdentity = identity;
  if (typeof subjectIdentity !== 'string' || subjectIdentity.trim() === '') return null;
  const links = relations.filter(field => field.relation === targetEntity);
  if (links.length === 0) return null;
  const mine = ids.filter(id => {
    const data = context.dataOf.get(`${entity}\u0000${id}`) ?? {};
    return links.some(field => data[field.name] === subjectIdentity);
  });
  return mine.length > 0 ? mine : null;
}

function personaScopedOwnership(
  policies: readonly { kind: string; id: string; definition: Record<string, unknown> }[],
  idsByEntity: ReadonlyMap<string, readonly string[]>,
  context: {
    dataOf: ReadonlyMap<string, Record<string, unknown>>;
    entities: readonly DomainEntity[];
    subjectClaims: readonly { entity: string; id: string; ownerId: string }[];
  } = { dataOf: new Map(), entities: [], subjectClaims: [] },
): { entity: string; id: string; ownerId: string }[] {
  const assignments: { entity: string; id: string; ownerId: string }[] = [];
  const roles = policies
    .filter(policy => policy.kind === 'role')
    .sort((a, b) => a.id.localeCompare(b.id));
  // Every row-scoped grant, gathered per entity before any row is handed out. The previous
  // shape decided each grant on its own and every one of them took `ids.slice(0, share)` --
  // the *same* head of the same list -- so the de-duplication in `personaOwnershipPlan`
  // gave the whole share to whichever role sorted first and left the rest of them owning
  // nothing. Measured on two acceptance runs: an incident tracker where `staff` read 0 of
  // 12 incidents that its grant admits, and a distribution product where 4 of 10 row-scoped
  // grants opened their page empty. Both were repaired by deleting grants from the product
  // -- the contract lost a rule because the seeder could not demonstrate it.
  //
  // `access: "*"` is no longer skipped wholesale. The skip read as "an unrestricted role
  // needs no rows handed to it", which is true of the entity level and false of the row
  // level: a star role that wrote `scope: "own"` on one of its entities declared a
  // per-person narrowing, and `roleEntityGrant` now compiles it -- so a star role with
  // nothing claimed would read *zero* rows instead of everybody's. This is the write half of
  // that read, and shipping one without the other is how the last repair of this family
  // ended up "necessary but not sufficient".
  //
  // Nothing widens: `rowScoped(policy)` below is the gate, and it is false for every star
  // role that declared no per-row scope on the entity -- which is all of them until one
  // does.
  const byEntity = new Map<string, { role: string; identity: boolean }[]>();
  for (const role of roles) {
    const definition = role.definition ?? {};
    const entities = definition.entities;
    if (!entities || typeof entities !== 'object') continue;
    for (const [entity, policy] of Object.entries(entities as Record<string, unknown>)) {
      if (!rowScoped(policy)) continue;
      if ((idsByEntity.get(entity) ?? []).length === 0) continue;
      const claimants = byEntity.get(entity) ?? [];
      claimants.push({ role: role.id, identity: identityScoped(policy) });
      byEntity.set(entity, claimants);
    }
  }
  // The rows a subject claim has already spent are not on offer. Counting them would hand
  // the same row out twice and cost the second claimant its whole share.
  const spent = new Set(
    context.subjectClaims.map(claim => `${claim.entity}\u0000${claim.id}`),
  );
  for (const [entity, claimants] of byEntity) {
    const available = (idsByEntity.get(entity) ?? [])
      .filter(id => !spent.has(`${entity}\u0000${id}`));
    // What the row itself says, before what a split says. A grant scoped to the actor's
    // own rows over an entity that *records* whose row it is has an exact answer, and a
    // head-slice of the id order is not it: an HR console handed 面试官 three interviews
    // by id and the acceptance run read 「可看到多个不同面试官的12条记录」. Only where the
    // entity records it; everywhere else the equal cut below is unchanged.
    const named = new Map<string, readonly string[]>();
    for (const claimant of claimants) {
      if (claimant.identity) continue;
      const mine = rowsNamingTheSubject(entity, available, claimant.role, context);
      if (mine) named.set(claimant.role, mine);
    }
    const taken = new Set([...named.values()].flat());
    // What is left to be dealt blind, and to whom. A claimant the rows themselves answer
    // for is out of the deal entirely -- it neither takes a share nor counts towards one.
    const ids = available.filter(id => !taken.has(id));
    // Half the rows says "these are mine and those are other people's", which is the
    // right demo for a plan, an order or an upload. It is the wrong demo for the row the
    // actor *is*: a grant written against the row's own identity
    // (`record.id == user.id`) matches at most one row *by the expression's own meaning*,
    // an id being unique, so handing the persona three of six client records shows a
    // reader a product where a client browses other clients -- asserting on screen the
    // opposite of what the contract says. One row for that spelling, and for every other
    // one an equal cut of what is left.
    //
    // "One row for that spelling" is what this deal contributes, **not** what the persona
    // ends up holding. A subject claim above has usually already stamped the row the actor
    // *is*, and `spent` only keeps this deal from handing out that same row twice -- it
    // does not make the total one. Measured 2026-09-09 on a patrol console whose 保安 reads
    // `record.id == user.id` over a three-row 员工 table: the subject claim takes
    // `initial-employee-1` (保安 themself), this deal then takes `initial-employee-2`
    // (李工) as its one row, and both land as `_ownerId: persona-security`. The read side
    // resolves that grant through the `_ownerId` fallback, which cannot tell the two
    // stampings apart, so the persona reads **two** rows and an assignee picker built on
    // it does offer somebody other than themself.
    //
    // Do not read this comment as "this persona sees only itself" -- that reading is how a
    // static gate came to flag the spelling as an unfillable picker and would have refused
    // products whose picker is in fact fillable. What rows a role can actually read is a
    // measured question; `row-visibility` and `assignment-reachability` in `dajgo-nocode`
    // are the two gates that measure it, and they count the stampings rather than reading
    // the grant string.
    //
    // `spread + 1` rather than `spread`, so the rows nobody claims are the other people's
    // -- the thing that makes a filtered page legible as filtered. One claimant over six
    // rows is `floor(6 / 2)` = 3, which is the half this function has always dealt; two
    // claimants over twelve is `floor(12 / 3)` = 4 each with four left behind. The
    // `Math.max(1, ...)` at the end is the supply yielding: when there are fewer rows than
    // claimants somebody gets nothing, and `row-visibility` is the gate that says so.
    const dealt = claimants.filter(claimant => !named.has(claimant.role));
    const identities = dealt.filter(claimant => claimant.identity).length;
    const spread = dealt.length - identities;
    const budget = Math.max(0, ids.length - identities);
    const share = spread > 0 ? Math.max(1, Math.floor(budget / (spread + 1))) : 0;
    let cursor = 0;
    for (const claimant of claimants) {
      const mine = named.get(claimant.role);
      if (mine) {
        for (const id of mine) assignments.push({ entity, id, ownerId: `persona-${claimant.role}` });
        continue;
      }
      const take = claimant.identity ? 1 : share;
      for (const id of ids.slice(cursor, cursor + take)) {
        assignments.push({ entity, id, ownerId: `persona-${claimant.role}` });
      }
      cursor += take;
    }
  }
  return assignments;
}

/**
 * Whether this entity policy resolves per row rather than per entity -- the same two forms
 * `scopedPermissionValue` and `allowed` in `repository.ts` act on, asked of the policy
 * rather than of one verb, because a row the actor may update is a row they own.
 */
/**
 * Whether the policy scopes a verb to the record that *is* the actor -- `record.id ==
 * user.id`, as opposed to a relation into them (`record.client == user.id`) or plain
 * ownership. One row, by construction: an id is unique.
 */
function identityScoped(policy: unknown): boolean {
  if (!policy || typeof policy !== 'object') return false;
  const entry = policy as Record<string, unknown>;
  return ['read', 'update', 'delete'].some(verb => {
    const value = entry[verb];
    return typeof value === 'string' && /^\s*record\.id\s*==\s*user\.id\s*$/u.test(value);
  });
}

function rowScoped(policy: unknown): boolean {
  if (!policy || typeof policy !== 'object') return false;
  const entry = policy as Record<string, unknown>;
  if (entry.scope === 'own') return true;
  return ['read', 'update', 'delete'].some(verb => {
    const value = entry[verb];
    return typeof value === 'string' && (value.includes('owner') || value.includes('user.id'));
  });
}

// ---------------------------------------------------------------------------------------
// The one evaluator of a scoped grant.
//
// `rowScoped` above decides which rows a persona is *handed*; this decides which rows a
// role may *read*. They are two halves of one rule and they used to disagree, which is a
// defect neither half looks wrong on its own:
//
//   `personaScopedOwnership` claims half of a row-scoped entity's seeded rows for
//   `persona-<role>` -- including for the expression spelling, whose own comment says it
//   is closing exactly this trap ("`record.customer` holds the related record's identity
//   value and `user.id` is `persona-customer`, which are never equal").
//
//   `allowed()` in `repository.ts` then asked `value.includes('owner')` before handing the
//   value to the expression parser -- so `record.clientId == user.id` never reached the
//   ownership branch, and the claim was a write with no reader.
//
// Measured on a delivered fitness console: `initial-routine-1` sat in the database owned by
// `persona-client`, the client persona's 训练计划 page rendered 「还没有训练计划」, and the
// same run's acceptance review scored 「客户登录后所有个人数据为空」 / 「Client 主旅程可能完全
// 断裂」 as its P0. Every static gate was green, because every gate read the contract and
// the contract said the grant was scoped -- which it was.
//
// Why the value comparison cannot carry this on its own: a relation field holds the target
// record's identity (`"李婷"` from the fixtures, or the target's id where
// `applyActorSubjectRelations` binds it), and `user.id` is the acting identity
// (`persona-client`, or an OAuth subject). The two are never equal for any row, in a demo
// or in production, so `record.<relation> == user.id` is exact-matchable only where the
// field literally stores a user id. `_ownerId` is the one place the server records that a
// row is this person's -- stamped at create by `resolveCreateAuthority` and at boot by
// `demo-seed` -- so it is what a person-scoped grant has to resolve through.
//
// The widening is bounded to grants that name `user.id`. A literal-only expression
// (`record.status == "Published"`) keeps exact-match semantics, so ownership cannot open a
// row the grant did not scope to a person in the first place.
export function scopedGrantAllows(
  value: string,
  record: StoredDomainRecord,
  actor: DomainActor,
): boolean {
  // A conjunction of an expression with one of the two bare words -- what
  // `scopedPermissionValue` now emits when a policy declares a scope dimension *and* a
  // `scope`, because those are orthogonal and declaring both has to narrow both. Peeled off
  // here rather than taught to `recordPermissionExpressionMatches`: that function is the
  // `record.<field> == …` grammar, and a bare word is not a clause of it, so an expression
  // conjoined with one used to fail the `every` and fall through to a substring guess.
  //
  // Every part must hold. Two narrowings written down are two narrowings, never a choice.
  const parts = value.split(/\s*&&\s*/u).map(part => part.trim()).filter(part => part !== '');
  if (parts.length > 1 && parts.some(part => part === 'owner' || part === 'tenant')) {
    return parts.every(part => scopedGrantAllows(part, record, actor));
  }
  // An expression is asked as an expression. The two substring branches below are for the
  // values `scopedPermissionValue` compiles out of `scope: "own"` / `scope: "tenant"` --
  // the bare words `owner` and `tenant` -- and they used to swallow any expression that
  // merely *contained* one of those letters: `record.organisation == user.tenantId` was
  // answered by comparing the stamped `_tenantId` and never by reading the field it names.
  if (value.trim().startsWith('record.')) {
    if (recordPermissionExpressionMatches(value, record, actor)) return true;
    return !value.includes('&&') && value.includes('user.id')
      && typeof record._ownerId === 'string'
      && record._ownerId === actor.id;
  }
  if (value.includes('tenant')) {
    const tenant = record._tenantId;
    return typeof tenant === 'string' && sameTenant(tenant, actor.tenantId);
  }
  if (value.includes('owner')) {
    const owner = record._ownerId;
    return typeof owner === 'string' && owner === actor.id;
  }
  if (recordPermissionExpressionMatches(value, record, actor)) return true;
  return !value.includes('&&') && value.includes('user.id')
    && typeof record._ownerId === 'string'
    && record._ownerId === actor.id;
}

/**
 * The clause `scope` compiles to, or `null` when this policy declares no scope.
 *
 * `scope: "own"` compiles to `record.<ownerField> == user.id` rather than the bare word
 * `owner`, for two reasons that are the whole of this repair:
 *
 *  - **The owner column is the contract's to name.** 86 of the 88 packs that write
 *    `scope: "own"` write `ownerField` beside it, and it was read nowhere -- the bare word
 *    `owner` resolves through the stamped `_ownerId` alone. An entity whose contract spells
 *    ownership as an ordinary column (`ownerId` as plain `text`, with no relation to walk)
 *    has that column and no stamp, so the grant answered false for every row and the
 *    product fell back to no row limit at all. Same family as `validation.remoteOrigins`,
 *    `allowedRoles` and `query.measures`: declared, and read by nobody.
 *  - **It composes.** An expression is what `recordPermissionExpressionMatches` already
 *    conjoins with `&&`, so a policy declaring *both* a scope dimension
 *    (`record.branch == user.tenantId`) and `scope: "own"` narrows twice instead of the
 *    dimension silently winning. `ownerId` in that grammar reads `_ownerId ?? ownerId`, so
 *    the stamped form keeps working unchanged for every contract that declares no
 *    `ownerField`.
 *
 * `scope: "tenant"` stays the bare word: the dimension column is named per role by
 * `subject.tenantField` and the stamp is the one value every role agrees on, which is
 * exactly what the `tenant` branch of `scopedGrantAllows` compares.
 */
function scopeClause(entityPolicy: Record<string, unknown>): string | null {
  if (entityPolicy.scope === 'tenant') return 'tenant';
  if (entityPolicy.scope !== 'own') return null;
  const declared = entityPolicy.ownerField;
  const field = typeof declared === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(declared.trim())
    ? declared.trim()
    : 'ownerId';
  return `record.${field} == user.id`;
}

/**
 * The grant a role holds on an entity for one verb, with `scope` folded in.
 *
 * Moved here from `repository.ts` with `recordPermissionExpressionMatches` and
 * `scopedGrantAllows`, and re-exported there so every existing call site is unchanged:
 * `repository.ts` cannot be imported outside the app (its neighbours' imports are
 * extension-less), and a rule no check can call is a rule that gets a second
 * implementation -- which is what this file already exists to prevent.
 *
 * `create` is deliberately not scoped: there is no row yet to own.
 *
 * A verb written as an *expression* used to lose `scope` entirely -- the fold was gated on
 * `value !== true`, so `{ read: "record.branch == user.tenantId", scope: "own" }` compiled
 * to the dimension alone and every row in the actor's own partition stayed readable
 * regardless of whose it was. The two are orthogonal (one partitions, one is per-person)
 * and declaring both has to narrow both, so they are conjoined. `scope: "tenant"` is left
 * off an expression that already names a tenant: `record.<field> == user.tenantId` *is* the
 * dimension clause, and adding the bare word beside it would demand a stamp the contract
 * may have spelled into a differently-named column.
 */
export function scopedPermissionValue(
  entityPolicy: Record<string, unknown>,
  permission: string,
): unknown {
  const value = entityPolicy[permission] ?? false;
  if (permission === 'create') return value;
  const clause = scopeClause(entityPolicy);
  if (clause === null) return value;
  if (value === true) return clause;
  // An unevaluable spelling stays unevaluable rather than being rescued into a narrower
  // grant: `derive`'s NOCODE_GRANT_NOT_EVALUABLE is what reports it, and quietly widening
  // this to "well, at least own it" would hide the contract defect behind a working page.
  if (typeof value !== 'string' || value.trim() === '') return value;
  if (clause === 'tenant') return value.includes('tenant') ? value : `${value} && tenant`;
  // Already conjoined by an earlier fold, or written out by hand -- do not say it twice.
  return value.split(/\s*&&\s*/u).some(part => part.trim() === clause)
    ? value
    : `${value} && ${clause}`;
}

/**
 * The grant this role definition holds on this entity for this verb -- the one compilation
 * entry, `access: "*"` included.
 *
 * `access: "*"` short-circuited to `true` before any entity policy was looked at, so a
 * `scope` such a role wrote down on one of its own entities compiled into nothing. Two
 * `access: "*"` roles over a quote archive that declares per-person ownership therefore read
 * the *same 12 rows*, `identicalSets: true` -- reproduced with the seed's owner column
 * deliberately split across two accounts, which is what rules out "the seed did not
 * distinguish them" and leaves the declaration itself.
 *
 * `access: "*"` means unrestricted *at the entity level*: this role needs no grant to reach
 * the entity at all. It cannot mean unrestricted at the row level, because a role that wrote
 * `scope: "own"` on an entity said the opposite in the same breath.
 *
 * Bounded to what the role declared: an `access: "*"` role with no `entities` map, or with
 * nothing said about this entity, or with no `scope` on it, answers `true` exactly as before.
 */
export function roleEntityGrant(
  role: Record<string, unknown> | undefined,
  entity: string,
  permission: string,
): unknown {
  const entities = role?.entities;
  const entityPolicy = entities && typeof entities === 'object'
    ? (entities as Record<string, unknown>)[entity]
    : undefined;
  const declared = entityPolicy && typeof entityPolicy === 'object'
    ? entityPolicy as Record<string, unknown>
    : undefined;
  if (role?.access === '*') {
    // Only a declared row scope narrows a star, and the verb's own value is not consulted:
    // a star role holds every verb whether or not the entity map lists it.
    if (!declared || scopeClause(declared) === null || permission === 'create') return true;
    return scopedPermissionValue({ ...declared, [permission]: true }, permission);
  }
  if (!declared) return false;
  return scopedPermissionValue(declared, permission);
}

/**
 * `||`-separated clauses of `record.<field> == user.id | user.subjectId | user.tenantId |
 * "literal"`, matched against the row. `ownerId` and `tenantId` read the stamped `_ownerId` / `_tenantId`
 * first, because those are the names the row carries them under.
 *
 * `user.tenantId` compares the named field *and* the stamped `_tenantId`: the stamp is
 * `demoTenantIdentity(record.tenant ?? record.tenantId)`, so a grant written against a
 * differently-named field (`record.organisation == user.tenantId`) has only the field to
 * go on, and one written against `tenant` is satisfied by either. Before this the whole
 * clause was unparseable and fell through to `allowed()`'s substring branch, which asks
 * the stamp alone.
 */
export function recordPermissionExpressionMatches(
  value: string,
  record: Record<string, unknown>,
  actor: DomainActor,
): boolean {
  return value.split(/\s*\|\|\s*/u).some(disjunction => disjunction.split(/\s*&&\s*/u).every(clause => {
    // Right-hand side: the three actor references, a quoted string, or a bare literal --
    // `true` / `false` / `null` / a number. A catalogue whose list 「只显示 active=true」 is
    // `read: "record.active == true"`; before this the clause was unparseable and the role
    // could not read a single row of its own table.
    const match = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*==\s*(user\.subjectId|user\.tenantId|user\.id|"([^"]*)"|'([^']*)'|(true|false|null|-?\d+(?:\.\d+)?))$/u
      .exec(clause.trim());
    if (!match) return false;
    const field = match[1];
    const actual = field === 'ownerId'
      ? record._ownerId ?? record.ownerId
      : field === 'tenantId'
        ? record._tenantId ?? record.tenantId
        : record[field];
    // 「这一行指向的,是不是登录进来的这个人自己」。
    //
    // `user.id` 答不了这道题,而它是这套东西唯一有过的答案。一个关系字段存的是**目标记录的
    // id**,不是任何人的 user id,所以 `record.client == user.id` 的值比较对每一行都为假,只剩
    // `scopedGrantAllows` 的 `_ownerId` 回退 —— 而 `_ownerId` 回答的是「谁创建了这条记录」。
    // 教练建的训练计划归属在教练名下,于是那条表达式对客户本人也为假:一个想写「客户只看自己
    // 的计划」的契约,写出来要么是空列表,要么(不写)是所有人的计划。
    //
    // 一份私教 SaaS 的验收把后者读成了 blocker:「Client 训练与营养页面同时展示李萌、王浩然、
    // 刘子墨及评测新客户的计划」,而同一份评审的整改意见一字不差地要的就是这个键 ——
    // 「按当前客户 subject 强制过滤所有训练、营养及上传查询」。
    //
    // `actor.subjectId` 是那条记录的 id(`account-sign-in.ts` 登录时带进来,演示身份由
    // `router.ts` 绑定),所以比较发生在同一个口径上:字段存的目标 id,对上本人的记录 id。
    // 没有 subject 的身份(匿名、教练、管理员)读作**假而不是真** —— 一个谁也不是的请求不能
    // 因为「它没有主体」就获得全部行。
    if (match[2] === 'user.subjectId') {
      // 两个引用都认,因为写这一格的两个作者都是真的:播种器写目标的标识串
      // (`demo-fixtures.ts` 解析到 `target.data[primaryField]`),表单的 `Select` 写目标的
      // 行 id。`RelationLabels` 的索引对同一件事的处理是同时收两个键,这里是它的另一半。
      // 只认行 id 时,一个收窄正确、服务端也确实在过滤的产品,`row-visibility` 量出的是
      // 0/6 —— 全空,而这正是这份产品上一次被判 P0 的那个症状。
      const references = [actor.subjectId, actor.subjectIdentity]
        .filter((reference): reference is string => typeof reference === 'string' && reference !== '');
      if (references.length === 0) return false;
      return references.some(reference => actual === reference);
    }
    if (match[2] === 'user.tenantId') {
      const tenant = actor.tenantId;
      if (typeof tenant !== 'string' || tenant === '') return false;
      return sameTenant(actual, tenant) || sameTenant(record._tenantId, tenant);
    }
    if (match[5] !== undefined) {
      const literal = match[5];
      if (literal === 'null') return actual === null || actual === undefined;
      if (literal === 'true' || literal === 'false') return actual === (literal === 'true');
      return typeof actual === 'number' ? actual === Number(literal) : String(actual) === literal;
    }
    const expected = match[2] === 'user.id' ? actor.id : (match[3] ?? match[4]);
    return actual === expected;
  }));
}


// ---------------------------------------------------------------------------------------
// The demo's tenant, and who is standing in it.
//
// `record.<field> == user.tenantId` is the corpus's second row-scope spelling (12 grants
// across the shipped runs) and it used to read *nothing at all*: `allowed()` resolves it
// against `actor.tenantId`, and a test persona is bound as `persona-<role>:<role>` --
// `resolveTestPersona` reads a third segment that the sign-in door never writes. So every
// tenant-scoped page opened empty, which one delivered console shipped four of, with every
// static gate green (`nocode verify`'s `row-visibility` gate is what found them).
//
// The row half of the pair has been recorded all along: `initialDataAuthority` stamps
// `_tenantId` from the record's own `tenant` / `tenantId` value. What was missing is the
// actor half -- so this decides, from the seeded rows themselves, which tenant a
// tenant-scoped role is standing in, and `router.ts` binds it onto the persona when the
// header does not name one. A header that *does* name a tenant still wins: driving a
// second tenant is how a QA pass shows the filter excluding rows.
//
// The busiest tenant, not a random one, and lexicographic on a tie -- deterministic across
// boots for the same reason the ownership claims are. Rows in every other tenant stay
// invisible, which is what makes the scope visible as a scope.
//
// Real logins are deliberately untouched: `actorFor`'s OAuth branch carries no tenant, so
// a product whose identities are not tenanted reads nothing through this spelling in
// production. That is a fact about the identity provider, not something a demo may paper
// over, and it is what `references/derive-payload.md` now says out loud.
export function personaTenantPlan(
  policies: readonly { kind: string; id: string; definition: Record<string, unknown> }[],
  rows: readonly { entity: string; id?: string; tenantId: string | null }[],
  subjects: readonly { role: string; entity: string; id: string }[] = [],
): Map<string, string> {
  const tenanted = rows.filter(row => typeof row.tenantId === 'string' && row.tenantId !== '');
  const plan = new Map<string, string>();
  if (tenanted.length === 0) return plan;
  const roles = policies
    .filter(policy => policy.kind === 'role')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const role of roles) {
    const definition = role.definition ?? {};
    const subject = subjects.find(item => item.role === role.id);
    const account = subject && tenanted.find(row => row.entity === subject.entity && row.id === subject.id);
    if (account?.tenantId) {
      plan.set(role.id, account.tenantId);
      continue;
    }
    if (definition.access === '*') continue;
    const entities = definition.entities;
    if (!entities || typeof entities !== 'object') continue;
    const scoped = new Set(
      Object.entries(entities as Record<string, unknown>)
        .filter(([, policy]) => tenantScoped(policy))
        .map(([entity]) => entity),
    );
    if (scoped.size === 0) continue;
    const counts = new Map<string, number>();
    for (const row of tenanted) {
      if (!scoped.has(row.entity)) continue;
      counts.set(row.tenantId!, (counts.get(row.tenantId!) ?? 0) + 1);
    }
    const chosen = [...counts.entries()]
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))[0]?.[0];
    if (chosen) plan.set(role.id, chosen);
  }
  return plan;
}

/** Whether this entity policy scopes a verb to the actor's tenant, in either spelling. */
function tenantScoped(policy: unknown): boolean {
  if (!policy || typeof policy !== 'object') return false;
  const entry = policy as Record<string, unknown>;
  if (entry.scope === 'tenant') return true;
  return ['read', 'update', 'delete'].some(verb => {
    const value = entry[verb];
    return typeof value === 'string' && value.includes('tenant');
  });
}

/**
 * A row's owner and tenant as the seeder records them.
 *
 * Moved here from `demo-seed.ts` (which re-exports both) for the reason this file exists:
 * they are pure functions of a record, and `demo-seed.ts` opens the database at import, so
 * a check that wanted to know which tenant a row lands in had to either copy the rule or
 * open a database to ask it. `row-visibility` asks it.
 */
export function demoTenantIdentity(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const tenant = value.trim();
  if (/^[A-Za-z0-9._-]+$/u.test(tenant)) return tenant;
  let hash = 2166136261;
  for (const character of tenant) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `demo-tenant-${(hash >>> 0).toString(36)}`;
}

/**
 * 两个租户引用指的是不是同一家 —— 两边都过 `demoTenantIdentity` 再比。
 *
 * 记录上的 `_tenantId` 在播种/写入时已经是 `demo-tenant-<hash>` 的拼法；评测账号绑出来的
 * `actor.tenantId` 却是员工行上那一列的原值（租户的名字 「وكالة النيل للسفر」）。
 * 裸比较在一份多租户旅行社台上让 agencyadmin 一条预订都看不到，而 `scopeConflict`（写侧）早就
 * 两边归一化了 —— 读侧与账号侧四处比较各自裸比，是同一个缺陷的四个复制品。
 */
export function sameTenant(left: unknown, right: unknown): boolean {
  const a = demoTenantIdentity(left);
  return a !== null && a === demoTenantIdentity(right);
}

/**
 * The column names the *contract* says carry the scope dimension.
 *
 * `subject.tenantField` is where a contract states which column a role's scope is read
 * out of, and it has been read on the actor half all along -- `accountTenantOf` in
 * `account-sign-in.ts` resolves a signing-in account's tenant through it, and
 * `repository.ts` narrows relation pickers by it. The row half never asked.
 *
 * Collected across every role rather than per-role because a row does not know which
 * role will read it: one contract's `Sale` rows are read by `Yönetici` scoped on `branch`
 * and stamped once, at seed time, for all of them.
 */
export function declaredScopeFields(
  policies: readonly { kind: string; definition?: Record<string, unknown> }[] | undefined,
): string[] {
  const names = new Set<string>();
  for (const policy of policies ?? []) {
    if (policy?.kind !== 'role') continue;
    const subject = policy.definition?.subject;
    if (!subject || typeof subject !== 'object') continue;
    const field = (subject as Record<string, unknown>).tenantField;
    if (typeof field === 'string' && field.trim()) names.add(field.trim());
  }
  return [...names];
}

/**
 * The scope a record inherits from the host record it hangs off, or `null`.
 *
 * The row-level scope used to hold **at the host layer and be bypassed at the child layer**.
 * `initialDataAuthority` below reads the scope out of the record's *own* columns, which is
 * the right rule for an entity that has one -- and says nothing at all about an entity that
 * has none. A child that hangs off a host by a required reference declares no scope column
 * (there is nothing on it to narrow), so every one of its rows was stamped `_tenantId: null`,
 * and `scopedGrantAllows`'s tenant branch compares `record._tenantId === actor.tenantId` --
 * null equals nobody, so those entities fell back to no row limit at all.
 *
 * Measured on a dealer sales console: 71/107 rows stamped, six entities at 100%, and
 * `Payment` 0/12, `SaleItem` 0/6, `QuoteArchive` 0/12 -- exactly the three entities with no
 * scope column of their own. A role legitimately holding 23,230 read 104,390, over-reading
 * 81,160 (77.7%). The host rows themselves *were* refused (a cross-scope read of a host row
 * 403s); its payment amounts and line unit prices stayed readable -- a wall built to half its
 * height, and the missing half is the half the money is on. `judge --business` reported the
 * same defect independently as major `rowScopeUnproven`, 「3/9 row-scoped read grants return
 * rows the record attributes to another owner」, the 3 matching those three entities.
 *
 * Why this has to exist here and not only in the seeder's fixture plan: `buildPlannedFixtures`
 * filters every fixture record down to `allowedFields`, the columns the entity **declares**.
 * A child declares no scope column, so an inherited value written into `fixture-plan.json` is
 * dropped before it ever reaches `initialDataAuthority`. Fixing only the plan leaves the
 * column null in the database.
 *
 * Four boundaries, each of them load-bearing:
 *
 *  - **Required references only.** A nullable reference cannot carry a scope: a row that left
 *    it blank gets no value, so half the entity's rows are scoped and half are not -- which is
 *    *harder* to notice than an entity with no scope at all, because a row-count spot check
 *    reads as "already narrowed". Requiredness is the contract's to declare (`nullable`), and a
 *    `derived` / `assignedOnCreate` reference still counts as required: the product stamps it
 *    at create and the form does not ask, which is why it is marked nullable at all.
 *  - **Multi-hop, with a termination guarantee.** Child -> host -> grandhost resolves, by
 *    walking the required references breadth-first with a visited set keyed on
 *    `entity\u0000id`. A reference cycle therefore terminates by exhausting that set rather
 *    than by any assumption that the reference graph is acyclic, and the walk is bounded again
 *    by a hop ceiling -- the same belt-and-braces `parentScopeAllowed` in `repository.ts` uses.
 *  - **Disagreement is not resolved, it is refused.** When two required references land on
 *    hosts in *different* scopes, this returns null rather than picking one. Not stamping is
 *    an under-read (rows nobody sees); picking wrong is a mis-attribution (rows the wrong
 *    person sees), and the second is worse.
 *  - **No field or entity name is written down.** The dimension is named by
 *    `declaredScopeFields(policies)` -- the contract's own `subject.tenantField`, the single
 *    entry `initialDataAuthority` already reads -- and the references by the contract's
 *    `relation` / `nullable`. Retyping a vocabulary here is precisely what produced this
 *    family of defects.
 *
 * An entity that declares the dimension itself never reaches the walk: that column is its own
 * answer, and inheritance must not overwrite a scope the product wrote down.
 */
/**
 * The relation fields that make an entity a *child*: a required reference to another
 * entity, which is the one edge `inheritedScopeOf` walks. Exported so `repository.ts` can
 * ask "which host rows does this row hang off" with the same vocabulary rather than a
 * second one -- a second copy of this predicate is how the seed and create paths came to
 * disagree about scope in the first place.
 */
export function requiredHostReferences(
  entities: readonly { name: string; fields: readonly Record<string, unknown>[] }[],
  entityName: string,
): Record<string, unknown>[] {
  const entity = entities.find(candidate => candidate.name === entityName);
  return (entity?.fields ?? []).filter(field => {
    if (field?.sourceType !== 'relation' && field?.logicalType !== 'relation') return false;
    if (!relationTargetOf(field)) return false;
    return field.nullable !== true || field.derived === true || field.assignedOnCreate === true;
  });
}

export function inheritedScopeOf(options: {
  entities: readonly { name: string; fields: readonly Record<string, unknown>[] }[];
  entityName: string;
  data: Record<string, unknown>;
  policies?: readonly { kind: string; definition?: Record<string, unknown> }[];
  read(entity: string, reference: string): Record<string, unknown> | undefined;
  /**
   * Spell a host's declared scope column the way the actor's side is spelled. A row written
   * from a form stores the relation as the target's **id**; a seeded row and the actor's tenant
   * carry the target's **identity** (its primaryField). Without this the inherited value of a
   * form-created host is the id, the actor's is the name, and `scopeConflict` reads two
   * spellings of one dealer as two dealers — every child hanging off a form-created host
   * became invisible to the very person who created that host. `repository.ts` passes its
   * `scopeReferenceIdentity`; the seed path has nothing to pass, its rows are identity-spelled.
   */
  identity?(entity: string, field: string, value: unknown): unknown;
  /** Belt and braces beside the visited set; 16 is `parentScopeAllowed`'s ceiling. */
  hops?: number;
}): string | null {
  const { entities, entityName, data, policies, read, identity } = options;
  const declared = declaredScopeFields(policies);
  if (declared.length === 0) return null;
  const entityOf = (name: string) => entities.find(entity => entity.name === name);
  const scopeIn = (entity: string, row: Record<string, unknown>): string | null => {
    for (const field of declared) {
      const raw = row[field];
      if (typeof raw !== 'string' || raw.trim() === '') continue;
      const value = identity ? identity(entity, field, raw) : raw;
      if (typeof value === 'string' && value.trim() !== '') return value;
    }
    return null;
  };
  // The entity's own column outranks anything a host could say -- and if it declares one,
  // this walk is not the rule that applies.
  const declaresScope = (name: string) => (entityOf(name)?.fields ?? []).some(
    field => typeof field?.name === 'string' && declared.includes(field.name),
  );
  if (declaresScope(entityName)) return null;

  const required = (name: string) => requiredHostReferences(entities, name);

  const ceiling = options.hops ?? 16;
  const visited = new Set<string>([`${entityName}\u0000`]);
  const found = new Set<string>();
  let frontier: { name: string; row: Record<string, unknown> }[] = [{ name: entityName, row: data }];
  for (let hop = 0; hop < ceiling && frontier.length > 0; hop += 1) {
    const next: { name: string; row: Record<string, unknown> }[] = [];
    for (const held of frontier) {
      for (const field of required(held.name)) {
        const host = relationTargetOf(field);
        const reference = held.row[String(field.name)];
        if (!host || typeof reference !== 'string' || reference.trim() === '') continue;
        const row = read(host, reference);
        if (!row) continue;
        const key = `${host}\u0000${String(row.id ?? reference)}`;
        if (visited.has(key)) continue;
        visited.add(key);
        // A host that carries the dimension answers; one that does not is walked through.
        // `_tenantId` is consulted beside the declared column because that is where the
        // stamp lands, and a host row read back out of the database carries it.
        const scope = scopeIn(host, row)
          ?? (typeof row._tenantId === 'string' && row._tenantId !== '' ? row._tenantId : null);
        if (scope !== null) {
          found.add(scope);
          // Two required references disagreeing is the one case that must not be resolved.
          if (found.size > 1) return null;
          continue;
        }
        next.push({ name: host, row });
      }
    }
    frontier = next;
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * A row's owner and the scope it lands in.
 *
 * The scope column is the contract's to name. This used to read `data.tenantId ??
 * data.tenant` and nothing else, so a contract expressing this dimension as a relation
 * called `branch` -- and writing the only row-scoped grants it has as
 * `record.branch == user.tenantId` -- had every row stamped `_tenantId: null`. Downstream
 * that is total: `personaTenantPlan` gets no tenanted rows and returns an empty map,
 * `actor.tenantId` stays null, and `record.branch == user.tenantId` is false for every
 * row of every entity. Both directions break at once -- the role that should see its own
 * branch sees zero rows, while the cross-branch child entities nobody scoped stay
 * readable by everyone.
 *
 * The declared name is consulted *before* `tenantId` / `tenant`: a contract that says
 * which column this is outranks a guess about which column it might be. The two
 * fallbacks stay for the 315 contracts that do spell it `tenant`/`tenantId` and declare
 * no `tenantField`, and for every existing caller that passes no policies.
 *
 * Deliberately not a vocabulary of field names. `row-visibility.mjs` keeps one
 * (`scopeDimensionField`) to *flag a contract that forgot to scope its rows*, which is a
 * guess about intent and may be wrong without consequence. This is enforcement, and it is
 * generated TypeScript that cannot import that `.mjs` -- so retyping the vocabulary here
 * would make a third copy of it, drifting in the direction that produced this defect. The
 * contract already says it; read what it says.
 */
export function initialDataAuthority(
  data: Record<string, unknown>,
  policies?: readonly { kind: string; definition?: Record<string, unknown> }[],
  // The host layer, for a record whose entity declares no scope column of its own -- see
  // `inheritedScopeOf`. Optional so every existing call site is unchanged and answers exactly
  // what it answered before: absent, a child row stays unscoped rather than being handed a
  // scope value invented here.
  hosts?: {
    entities: readonly { name: string; fields: readonly Record<string, unknown>[] }[];
    entityName: string;
    read(entity: string, reference: string): Record<string, unknown> | undefined;
  },
) {
  const declaredOwner = typeof data.ownerId === 'string' && data.ownerId.trim()
    ? data.ownerId
    : data.owner;
  const ownerId = typeof declaredOwner === 'string' && declaredOwner.trim()
    ? declaredOwner
    : 'system-initial-data';
  const declared = declaredScopeFields(policies)
    .map(field => data[field])
    .find(value => typeof value === 'string' && value.trim() !== '');
  const own = declared ?? data.tenantId ?? data.tenant;
  // Only when the row says nothing itself. A record's own column is its answer, and the walk
  // is deliberately not consulted for an entity that has one.
  const inherited = own === undefined || own === null || own === ''
    ? (hosts ? inheritedScopeOf({ ...hosts, data, policies }) : null)
    : null;
  const tenantId = demoTenantIdentity(own ?? inherited);
  return { ownerId, tenantId };
}

/**
 * The two statements that perform the plan above, exported so a test can run the ones
 * that ship rather than a retyped copy of them.
 *
 * `demo-seed.ts` cannot be imported under `node --test` -- it reaches the database, and
 * its neighbours' imports are extension-less -- so a test that wrote its own `UPDATE`
 * would have gone on passing after the real statement drifted. That is the shape of the
 * defect these two now guard: the plan was tested and the SQL was not, and the missing
 * `owner_id = ?` lived only in the SQL.
 *
 * Parameter order matches the plan rows: release `(ownerId, entity, id)`, claim
 * `(ownerId, entity, id, expectedOwnerId)`.
 */
/**
 * What a *changed* fixture plan should do to the rows the last one left behind.
 *
 * `ensureLocalInitialData` gates on a digest of the plan, so a re-seed only happens when
 * the plan actually changed -- and then it inserted with `INSERT OR IGNORE`. A fixture id
 * is `initial-<entity>-<n>`, positional and stable, so every record the review rewrote
 * landed on an id that already existed and was *ignored*: the plan on disk said one thing
 * and the database went on serving the record it replaced. Only the records past the old
 * high-water mark got in, which is how a review that rewrote 12 rows and added 4 shipped
 * as 12 stale rows plus 4 new ones -- read from the screen as four duplicates and four
 * lost records. The recorded workaround on every run was to stop the server, delete
 * `.data/app.sqlite` and boot again; `fixtures` was invoked 145 times across eight
 * acceptance products and cost 111 minutes of authoring for 35 seconds of compute.
 *
 * Three lists rather than an upsert, because the interesting half is what must *not*
 * move. A row is the demo's to rewrite only while nobody has touched it -- `version` is 1
 * from the insert and every mutation path increments it -- and only while it still sits
 * at the owner the seeder left, or at a `persona-` id the ownership pass put it at. A row
 * a real login edited or took over keeps its data, and a row this seeder never wrote is
 * not in `seeded` at all: `create` writes no `seed-initial-data` audit row, so a record
 * the operator made can never be reconciled away.
 *
 * `deletes` is the other half of the same rule. A plan that dropped an entity or shortened
 * one leaves rows behind that no plan declares, and they render beside the new ones as
 * records nobody can account for.
 *
 * Pure, and returning the work rather than doing it, for the reason `personaOwnershipPlan`
 * is: `demo-seed.ts` cannot be imported under `node --test`, so a test that retyped this
 * arithmetic would keep passing after the shipped copy drifted.
 */
export function initialDataReconciliation(
  planned: readonly { entity: string; id: string; data: Record<string, unknown> }[],
  seeded: readonly { entity: string; id: string; ownerId: string; version: number; data: Record<string, unknown> }[],
): {
  inserts: { entity: string; id: string }[];
  updates: { entity: string; id: string; expectedOwnerId: string }[];
  deletes: { entity: string; id: string; expectedOwnerId: string }[];
  untouchable: { entity: string; id: string; why: 'edited' }[];
} {
  const key = (row: { entity: string; id: string }) => `${row.entity}\u0000${row.id}`;
  const known = new Map(seeded.map(row => [key(row), row]));
  const wanted = new Set(planned.map(key));
  const inserts: { entity: string; id: string }[] = [];
  const updates: { entity: string; id: string; expectedOwnerId: string }[] = [];
  const untouchable: { entity: string; id: string; why: 'edited' }[] = [];
  for (const row of planned) {
    const existing = known.get(key(row));
    if (!existing) {
      inserts.push({ entity: row.entity, id: row.id });
      continue;
    }
    if (existing.version !== 1) {
      untouchable.push({ entity: row.entity, id: row.id, why: 'edited' });
      continue;
    }
    updates.push({
      entity: row.entity,
      id: row.id,
      expectedOwnerId: initialDataAuthority(existing.data).ownerId,
    });
  }
  const deletes = seeded
    .filter(row => !wanted.has(key(row)) && row.version === 1)
    .map(row => ({
      entity: row.entity,
      id: row.id,
      expectedOwnerId: initialDataAuthority(row.data).ownerId,
    }));
  return { inserts, updates, deletes, untouchable };
}

/**
 * The statements that perform the reconciliation, beside the persona pair and for the same
 * reason. Both carry the compare-and-set the persona claim needed: `(entity, id)` alone
 * would rewrite a row a real login came to own, and a fixture id is stable enough for that
 * to happen.
 *
 * Parameter order matches the plan rows: refresh `(data, ownerId, tenantId, updatedAt,
 * entity, id, expectedOwnerId)`, retire `(entity, id, expectedOwnerId)`.
 */
export const INITIAL_DATA_REFRESH_SQL =
  'UPDATE manus_records SET data = ?, owner_id = ?, tenant_id = ?, updated_at = ? '
  + "WHERE entity = ? AND id = ? AND version = 1 AND (owner_id = ? OR owner_id LIKE 'persona-%')";

export const INITIAL_DATA_RETIRE_SQL =
  'DELETE FROM manus_records '
  + "WHERE entity = ? AND id = ? AND version = 1 AND (owner_id = ? OR owner_id LIKE 'persona-%')";

/** The rows this seeder wrote, with what a reconciliation needs to know about each. */
export const SEEDED_ROWS_SQL =
  'SELECT r.entity AS entity, r.id AS id, r.owner_id AS owner_id, r.version AS version, r.data AS data '
  + 'FROM manus_records r '
  + "WHERE EXISTS (SELECT 1 FROM manus_audit a WHERE a.action = 'seed-initial-data' "
  + 'AND a.entity = r.entity AND a.record_id = r.id)';

export const PERSONA_RELEASE_SQL =
  "UPDATE manus_records SET owner_id = ? WHERE entity = ? AND id = ? AND owner_id LIKE 'persona-%'";

export const PERSONA_CLAIM_SQL =
  'UPDATE manus_records SET owner_id = ? WHERE entity = ? AND id = ? AND owner_id = ?';
