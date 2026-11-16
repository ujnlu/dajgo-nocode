// Which entity a role *is*, as opposed to which entities it can browse.
//
// A relation control that offers zero options is not one defect, it is a question with
// three different answers, and nothing in the pipeline could tell them apart:
//
//   1. The actor *is* the target. `member` may create an `Order`, `Order.member` points
//      at `Member`, and the contract grants `member` no read on `Member` at all. The
//      value was never this person's to pick -- it is who they are -- so the only
//      correct answers are to bind it server-side or to leave the product broken.
//      Measured on a real coffee-brand product: `flows.json` reported
//      `the relation control for member offered no options`, and the create form drew a
//      disabled box reading 需要 Member 的可选项 above a save button that 400s.
//
//   2. The target set is *empty*, for everybody. Measured on a furniture product whose
//      `Customer` table the fixture stage deliberately leaves unseeded ("it holds
//      submitted personal or transactional records, and fabricating those is worse than
//      a surface that opens empty"): `manager`, a role holding `access: "*"`, saw zero
//      options on `CustomOrder.customer`. No permission is involved and no identity can
//      help -- the honest answer names the empty entity and offers the way to fill it.
//
//   3. Neither, and the select works.
//
// Only the first is an identity. This module decides, from the contract alone, which
// roles have one -- so a runtime can bind it and a form can stop drawing a control
// nobody can operate. It names no entity, no role and no industry.

const WRITE_VERBS = ['create', 'update', 'delete'];

/**
 * Whether a role holds a verb on an entity.
 *
 * Truthiness, not `=== true`, and that distinction decides the whole rule. A grant is
 * *either* a boolean *or* a record-permission expression: the furniture contract writes
 * `"read": "record.ownerId == user.id"` for the role that reads only its own row. Tested
 * against `true` those roles read as denied, and the first draft of this module duly
 * declared `customer` to be a subject of `Customer` -- an entity the contract already
 * lets it read, scoped, which is the mechanism working exactly as intended. An
 * expression grant is a grant.
 */
const granted = (role, entity, verb) => Boolean(((role?.entities ?? {})[entity] ?? {})[verb]);

/**
 * The relation fields an entity declares, as `[fieldName, targetEntity]`.
 *
 * Both spellings the pipeline emits: `relationEntity` (what `derive-domain` writes and
 * every shipped pack carries) and the nested `relation: { entity }` some authored
 * payloads use. A reader that knew only one saw an entity as having no relations at all,
 * which here means silently deriving no subject and reporting nothing.
 */
export function relationFieldsOf(entity) {
  return (entity?.fields ?? [])
    .map(field => [field?.name, field?.relationEntity ?? field?.relation?.entity])
    .filter(([name, target]) => typeof name === 'string' && typeof target === 'string' && target !== '');
}

/**
 * One name, reduced to the letters that make it comparable: case, digits, punctuation and
 * a trailing plural dropped. `sales_rep` and `SalesReps` both become `salesrep`.
 */
const normalizeName = value => String(value ?? '').toLowerCase().replace(/[^a-z]/gu, '').replace(/s$/u, '');

/**
 * Whether the contract names this role after the entity, or after the field pointing at
 * it. Corroboration only -- it never proposes a candidate, it only keeps one the
 * structural conditions already reached.
 */
function namesTheRole(roleId, entityName, createdEntities) {
  const role = normalizeName(roleId);
  if (!role) return false;
  if (normalizeName(entityName) === role) return true;
  return createdEntities.some(entity => relationFieldsOf(entity)
    .some(([field, target]) => target === entityName && normalizeName(field) === role));
}

/**
 * The entity a role is a record of, or `null`.
 *
 * Three conditions, all required, all read straight off the contract:
 *
 *   1. **The role may `create` a record that points at E.** Creation is where an actor's
 *      own identity is what the relation is asking for. Deliberately not `update`: on an
 *      *existing* record the relation is a link between two things that already exist,
 *      and a role that cannot read the target simply must not repoint it. Measured on the
 *      furniture contract, admitting `update` is what made `logistics` and `planner` --
 *      an installer and a scheduler, who both edit a `CustomOrder` carrying
 *      `quote -> QuoteRequest` -- come out as subjects *of a quote request*. Restricted
 *      to `create`, every role in both measured contracts lands correctly.
 *
 *   2. **The role cannot browse E.** No `read` grant of any kind. This is what makes the
 *      relation unanswerable in the first place, and it is also the entire safety
 *      argument: a role the contract lets browse E -- outright or scoped to its own rows
 *      -- keeps choosing from E exactly as before. Nothing decided here can widen anyone's
 *      access, because it only ever fires where access was already refused.
 *
 *   3. **The role does not author E.** No `create`/`update`/`delete` on E either. A role
 *      that registers members is a registrar, not a member; and one that may write E
 *      without listing it is a contract defect of a different kind, which guessing an
 *      identity for it would hide.
 *
 *   4. **E is not a child of something the role creates.** If E declares a relation into
 *      an entity the role may `create`, then E is inventory this role manages, not who
 *      it is. Kept as a cheap first cut, but it is role-relative and that is its flaw:
 *      whether a seat is inventory is a fact about the contract, not about who is asking.
 *      The same cinema shape with the `Hall` grant removed -- a `guest` who may only book
 *      -- walks straight past it.
 *
 *   5. **The contract names the role after the thing.** E's own name, or the name of the
 *      relation field pointing at it, reads as the role id once case and separators are
 *      dropped: role `member` with `Order.member -> Member`, role `customer` with
 *      `CustomOrder.customer -> Customer`. This is the condition that actually decides,
 *      and it compares two names *the contract itself declares* -- there is no list of
 *      industry words here, and none of `Member`, `Order` or `coffee` appears in this
 *      file.
 *
 *      It exists because conditions 1-4 do not separate an identity from inventory, and
 *      measurement rather than argument settled it. Three structural rules were run over
 *      all 416 packs: the shipped one yields `sales_rep -> Tenant` (a tenancy *context*,
 *      not a person), and both stricter variants -- "a subject declares no outgoing
 *      relations", "a subject is nobody's child" -- yield `visitor -> BrandKit`. Note the
 *      direction of that last one: tightening a condition *created* a false positive,
 *      because disqualifying one of a role's two candidates leaves the other one
 *      unambiguous. Every structural rule tried produced a different set of four, and
 *      every set contained at least one entity that is plainly not somebody.
 *
 *      With corroboration the count over the shipped library is **0 of 1986 roles**, and
 *      that is the correct answer for a library of packs whose relation targets are all
 *      readable: it fires on the two contracts that actually exhibited the defect, both
 *      of which name the role and the entity the same. A contract that means it and spells
 *      it differently gets no subject and the surface it has today, which is the safe
 *      direction -- an invented identity is not.
 *
 * Exactly one candidate is a subject. Two or more is an ambiguity only the contract can
 * settle -- preferring the alphabetically-first `Customer` over `Household` is the kind
 * of guess that is wrong quietly -- so it yields `null` and says so in `notes`.
 *
 * A role with `access: '*'` is skipped: it reads everything, so condition 2 can never
 * hold, and an administrator is nobody's subject.
 *
 * The predicate must be right, not merely conservative. An earlier draft argued it could
 * be wrong in the permissive direction because the runtime binds only to a record the
 * actor demonstrably owns -- but that argument depended on nothing ever stamping that
 * ownership, and `demo-seed` stamps it for exactly these roles. A false positive there
 * hands a `guest` a `CinemaSeat` as their identity. And once the runtime fails closed on
 * an unresolved subject, a false positive stops being inert in the other direction too:
 * it strips a field the person could legitimately have filled and the create is refused.
 * Absence remains safe; a wrong answer is not safe in either direction.
 */
export function subjectEntityFor(role, entities, roleId) {
  if (!role || role.access === '*') return { entity: null, candidates: [] };
  const created = entities.filter(entity => granted(role, entity?.name, 'create'));
  // Condition 1 reads `create` **or** `read`, and the second half was added after the
  // first shipped. The argument for `create` alone was that creation is where an actor's
  // own identity is what the relation is asking for -- true, and it leaves out every role
  // that only *reads* the records that are about it. A client who may see their own
  // training plans and create nothing derives no subject, so nothing narrows their read,
  // and they see every client's plans: the delivered blocker, on the half of the contract
  // the first cut could not reach.
  //
  // Measured over the shipped library before taking it: 1,991 roles, `create` alone fires
  // on 0, `create ∪ read` fires on exactly **1** -- `interviewer -> Employee` on the HR
  // pack, whose `Interview` grant is already written `record.interviewer == user.id` by
  // its own author. That is not a false positive; it is the one role in the corpus that
  // was asking for this, and its product is the one an acceptance review scored
  // 「面试官可看到多个不同面试官的12条记录」 over.
  //
  // Conditions 2-5 are untouched and they are what keeps this safe: the role must not be
  // able to browse E at all, must not author it, E must not be inventory it manages, and
  // the contract must name the role after E or after the field pointing at it.
  const readable = entities.filter(entity =>
    granted(role, entity?.name, 'create') || granted(role, entity?.name, 'read'));
  const pointedAt = new Set(readable.flatMap(entity => relationFieldsOf(entity).map(([, target]) => target)));
  const byName = new Map(entities.filter(entity => typeof entity?.name === 'string').map(entity => [entity.name, entity]));
  const structural = [...byName.keys()]
    .filter(name => pointedAt.has(name)
      && !granted(role, name, 'read')
      && !WRITE_VERBS.some(verb => granted(role, name, verb))
      && !relationFieldsOf(byName.get(name)).some(([, parent]) => granted(role, parent, 'create')));
  // Corroboration reads the same widened pool: a role named after the field that points at
  // E has to be able to find that field, and on a read-only role that field is on a record
  // it reads rather than one it creates.
  const candidates = structural.filter(name => namesTheRole(roleId, name, readable));
  return { entity: candidates.length === 1 ? candidates[0] : null, candidates };
}

/**
 * `{ roleId: { entity } }` for every role that has an identity, plus notes explaining the
 * ones deliberately left without one.
 *
 * Callers merge this into the role objects themselves rather than into a sibling map,
 * because `compileRoles` in `assets/manus-web-dev/scripts/domain-plan.mjs` passes a
 * role's whole definition through `stableContractValue` -- a recursive key sort with no
 * whitelist -- so a `subject` written here reaches `plan.policies[].definition.subject`
 * in the generated server with no compiler change at all.
 */
export function deriveActorSubjects(entities, roles) {
  const subjects = {};
  const notes = [];
  for (const [roleId, role] of Object.entries(roles ?? {})) {
    const { entity, candidates } = subjectEntityFor(role, entities ?? [], roleId);
    if (entity) {
      subjects[roleId] = { entity };
    } else if (candidates.length > 1) {
      notes.push(
        `role ${roleId} creates records pointing at ${candidates.join(', ')} and may browse none of them; `
        + 'no actor subject was derived, because the contract does not say which one the role *is*',
      );
    }
  }
  return { subjects, notes };
}
