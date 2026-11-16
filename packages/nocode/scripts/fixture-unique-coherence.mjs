// Seeded rows the runtime will refuse to write ever again.
//
// `effect.unique` is enforced on every write -- `uniqueConstraintsOf` / `uniqueConflict` in
// `record-invariants.ts`, called from `repository.ts` before each insert and update. The seed
// generator never read it. It rotates a value pool per column, so two rows can land on the same
// combination; the rows themselves insert fine, because seeding writes straight to the database,
// and then every later update, transition and record command on them answers 409 CONFLICT.
//
// A delivered parking console shipped 12 `Ticket` rows over 5 `Passage` values: `(plate, passage)`
// repeated five ways, and the whole table was permanently read-only -- 打印主票 / 作废票据 /
// any field edit, all 409, with the validator behaving exactly as the contract declared. Nothing
// in the product was wrong except the data it shipped with.
//
// Measured over 68 seeded runs: 28 declare a unique constraint and 2 of those seeded a collision.
// Rare, and a blocker on the whole entity every time it lands.
//
// The repair re-picks a value the column already uses elsewhere in the same entity -- what the
// generator would have produced had it rotated one step further. Three kinds of column are never
// touched:
//
//   * the identity field, because `relationPool` is keyed on it and was built before this runs;
//   * the state field, because the seed plan's state coverage is asserted downstream;
//   * any relation, because `reconcileFixtureRelations` ran immediately before and its choices
//     are what satisfy `effect.related` -- repointing one here would undo that silently.
//
// When no repair exists the row is reported `unresolved` with the supply that made it impossible.
// That is a request to seed fewer rows or widen a column's vocabulary, and not something this
// pass may answer by inventing a value: an invented one is a value no other part of the product
// knows about. See `seed-floor-is-a-supply`.

const relationTarget = field => field?.relationEntity
  ?? (typeof field?.relation === 'string' ? field.relation : field?.relation?.entity);

/**
 * Mirrors `uniqueKey` in `record-invariants.ts`, including the rule that any empty component
 * makes the row uncomparable.
 *
 * Divergence here is worse than having no check at all: a stricter key repairs rows the runtime
 * does not mind, and a looser one leaves standing exactly the rows it refuses. The join is by a
 * single space in both places -- ambiguous across components, and deliberately identical.
 */
export function uniqueKey(fields, record) {
  const parts = [];
  for (const field of fields) {
    const value = record?.[field];
    if (value === undefined || value === null || value === '') return null;
    parts.push(typeof value === 'string' ? value : JSON.stringify(value));
  }
  return parts.join(' ');
}

/**
 * The field combinations one entity must keep unique.
 *
 * Reads the same shape `uniqueConstraintsOf` compiles from: a `validation` rule naming an entity
 * and an `effect.unique` array of column names. An empty array is not admitted -- a constraint
 * that holds for every row would lock the table to a single record, which cannot be anyone's
 * intent, and the runtime drops it for the same reason.
 */
export function uniqueConstraintsFor(entity, validationRules = []) {
  return validationRules
    .filter(rule => rule?.entity === entity
      && (rule.type === undefined || rule.type === 'validation')
      && Array.isArray(rule.effect?.unique)
      && rule.effect.unique.length > 0
      && rule.effect.unique.every(field => typeof field === 'string' && field))
    .map(rule => rule.effect.unique);
}

export function reconcileFixtureUniqueness(entries, fieldsByEntity, validationRules = []) {
  const unresolved = [];
  let changed = 0;
  for (const entry of entries) {
    const constraints = uniqueConstraintsFor(entry.entity, validationRules);
    if (constraints.length === 0) continue;
    const records = Array.isArray(entry.records) ? entry.records : [];
    const byName = new Map((fieldsByEntity.get(entry.entity) ?? []).map(field => [field.name, field]));
    const editable = name => name !== entry.identityField
      && name !== entry.stateField
      && !relationTarget(byName.get(name));
    // The values this column already carries, in the order the generator produced them. A repair
    // picks from these rather than inventing one: they came from this product's own vocabulary and
    // have already passed whatever the generator knows about the column's type and locale.
    const pool = name => [...new Set(records
      .map(record => record[name])
      .filter(value => value !== undefined && value !== null && value !== ''))];
    const seen = constraints.map(() => new Set());
    const keysOf = record => constraints.map(fields => uniqueKey(fields, record));
    const clashingIndex = keys => keys.findIndex((key, index) => key !== null && seen[index].has(key));

    for (const record of records) {
      // One pass per constraint at most: a repair for one combination can move the row onto
      // another one, and beyond that many attempts the columns simply do not have the supply.
      for (let attempt = 0; attempt < constraints.length; attempt += 1) {
        const at = clashingIndex(keysOf(record));
        if (at === -1) break;
        let repaired = false;
        for (const name of constraints[at]) {
          if (!editable(name)) continue;
          for (const value of pool(name)) {
            if (value === record[name]) continue;
            if (clashingIndex(keysOf({ ...record, [name]: value })) !== -1) continue;
            record[name] = value;
            changed += 1;
            repaired = true;
            break;
          }
          if (repaired) break;
        }
        if (!repaired) break;
      }
      const keys = keysOf(record);
      const at = clashingIndex(keys);
      if (at !== -1) {
        const fields = constraints[at];
        const supply = fields.map(name => `${name}×${pool(name).length}`).join(', ');
        // Two different failures wear the same clash, and they want opposite answers. A column
        // holding one value on every row is a generator that fell back to a placeholder --
        // measured across 68 seeded runs, `待补充` on 9 columns and an order number frozen at
        // `ORD-0001` on two more. Telling that caller to "seed fewer records" would send them to
        // fix the count when the column never carried data at all.
        const frozen = fields.filter(name => editable(name) && pool(name).length === 1);
        const advice = frozen.length > 0
          ? `${frozen.map(name => `${name} holds ${JSON.stringify(pool(name)[0])} on every row`).join('; ')}`
            + ' — that column carries no data to be unique with; give it real values or drop it '
            + 'from the combination'
          : `the seeded values available (${supply}) cannot make ${records.length} records unique — `
            + 'seed fewer records, or widen the vocabulary of a column in that combination';
        unresolved.push(`${entry.entity}:${record[entry.identityField]} repeats the unique combination `
          + `${fields.join(' + ')}, which the contract refuses on every later write. ${advice}.`);
      }
      keys.forEach((key, index) => { if (key !== null) seen[index].add(key); });
    }
  }
  return { changed, unresolved };
}
