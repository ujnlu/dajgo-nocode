// Which fields the seed generator can never put a value on, decided before `scaffold`
// so the compiled contract can leave them off a surface.
//
// The defect this exists for: `fixtures` already works this out and writes it to
// `industry/surface-projection.json` with its reason in words — "the column would render a
// heading and a dash on every row". But the only thing that consumes that file is forge's
// `openShell()`, which runs *during* `scaffold`, and `fixtures` runs after. Nothing goes
// back to re-bake the contract, so the narrowing computed on a run is inert for that run:
// measured on the 宴喜楼 product, `reservation-period` shipped
// `[mealPeriod, status, lunch, dinner, field2]` while the projection beside it said only
// the first two could ever carry anything, and `nocode judge` reported three blank columns
// on that page. Widening a payload's columns made it worse in exactly that shape — fill
// −36% and whitespace −26%, but blankColumn 2 → 41.
//
// So the answer is to ask the question earlier. It is answerable earlier: `valueForField`
// is a function of the *field*, and the fixture generator withholds a value precisely when
// that function returns nothing.
//
// **Measured before this was written, on both paths.** Predicted-unfillable against what
// the plan actually filled:
//
//   derive path (宴喜楼, 781 fields): 756 agree. All 25 disagreements are one class or the
//     other — 23 are the entity's identity, which `identityFor()` produces and
//     `valueForField` never sees, and 2 were filled by hand in a `--review` pass. Excluding
//     those: **0 columns wrongly dropped, 0 missed.**
//   pack path (healthcare-clinic, 39 fields): **39/39, 0 and 0**, with no exclusions needed.
//
// The direction of the error matters as much as its size: "predicted fillable, actually
// empty" was **0** on both paths. This predicate never over-promises, so it can only ever
// fail by keeping a column that should have gone — a dash, which is today's behaviour
// everywhere — and never by removing one that would have shown something.
//
// The identity is not filtered here. It is filtered where the *view* is known, because
// "the column this row is named by" is a property of a surface, not of a field — see the
// consumer in forge's `open-shell.mjs`.
import {
  UNRESOLVED_TEXT_EN, UNRESOLVED_TEXT_ZH, valueForField, vocabularyLanguage,
} from './fixtures.mjs';

/** Where nocode writes the list, relative to the run root (not the generated app). */
export const UNFILLABLE_FIELDS_PATH = 'forge/unfillable-fields.json';

// Four indices, not one. `valueForField` cycles closed options by `(index + slot)` and
// picks from a relation pool by index, so a single probe can miss a generator that answers
// for some rows and not others — and a field that answers for *any* row is fillable.
const PROBES = 4;

/**
 * Fields no seeded record will carry, as `{ entity, field }` pairs.
 *
 * `definition` is a pack or local-pack `app-definition.json` — the pre-scaffold shape,
 * which was measured to hold every field the compiled contract ends up with (781/781 on
 * the derive path, 39/39 on the pack path). View ids are *not* all present that early
 * (the pack path synthesized one), which is exactly why this list is keyed on fields
 * rather than on surfaces: the consumer knows every view, this does not have to.
 */
export function unfillableFields(definition) {
  const app = definition?.app ?? definition ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const zh = vocabularyLanguage(app.locale ?? definition?.locale ?? '') === 'zh';
  // A pool with entries for every entity, so a relation field is judged on whether the
  // generator *would* fill it rather than on whether this probe happened to hand it an
  // empty pool. Under-filling the pool would report every relation as unfillable and take
  // real columns off every surface that shows one.
  const pool = new Map(entities.map(entity => [entity.name, ['甲', '乙', '丙']]));
  const unfillable = [];
  for (const entity of entities) {
    const label = entity.label ?? entity.name;
    for (const field of entity.fields ?? []) {
      if (!field?.name) continue;
      let produced = false;
      for (let index = 0; index < PROBES && !produced; index += 1) {
        const value = valueForField(field, index, zh, pool, `${label}${index + 1}号`, 0);
        produced = value !== undefined && value !== null && String(value).trim() !== '';
      }
      if (!produced) unfillable.push({ entity: entity.name, field: field.name });
    }
  }
  return unfillable;
}

/** The file body, with its own provenance so a reader knows what wrote it and why. */
export function unfillableFieldsFile(definition, source) {
  return {
    schemaVersion: 1,
    by: 'nocode-unfillable-fields',
    source,
    why: 'Fields the deterministic seed generator produces no value for. A column over one '
      + 'renders a heading and a dash on every row. Computed before `scaffold` because the '
      + 'equivalent narrowing in `industry/surface-projection.json` is computed by '
      + '`fixtures`, which runs after the only step that bakes it into the contract.',
    fields: unfillableFields(definition),
  };
}

// The other half of the same question, and the expensive one to learn late: which fields
// the generator answers with the *unresolved marker* rather than with nothing.
//
// `valueForField` withholds a value for a text field whose name matches no vocabulary key
// — unless the field is `required`, where the plan validator refuses a record that omits
// it and a marker beats a blocked apply. So a required, unnamed-by-the-vocabulary column
// does not go quietly absent like an optional one: it ships 「待补充」 on every row, in the
// table, in the detail dialog and in the edit form.
//
// Measured on the 59-module 宴喜楼 PRD, whose delivered run met exactly this: `fixtures
// --apply` reported 「value is the unresolved placeholder, and renders verbatim」 against
// `status` on seven read-model entities and against `subjectId`/`actionType`/`result` on
// `AuditEvent` — **10 fields, and this predicate names those 10 and nothing else**, off
// the payload alone, before the scaffold that costs a rebuild to undo. The run learned it
// three stages later and paid a `redomain` for it.
//
// The entity's identity is excluded for the reason the header above gives: `identityFor()`
// produces it and `valueForField` never sees it. Including it made `AuditEvent.auditEventId`
// the one false positive in that measurement, against records that carry `AE-0001`.
const UNRESOLVED_OPENINGS = [UNRESOLVED_TEXT_ZH, UNRESOLVED_TEXT_EN];

/**
 * Fields every seeded record will carry the unresolved marker in, as
 * `{ entity, field, label, type }`. Takes the same pre-scaffold definition — or a bare
 * `derive` payload, which has the same `entities[].fields[]` shape — as `unfillableFields`.
 *
 * A field the payload leaves unnamed is skipped rather than guessed at: `derive` synthesizes
 * its name downstream, and probing a name this function invented would report a defect
 * against a spelling nothing else in the pipeline uses.
 */
export function placeholderFields(definition) {
  const app = definition?.app ?? definition ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const zh = vocabularyLanguage(app.locale ?? definition?.locale ?? '') === 'zh';
  const pool = new Map(entities.map(entity => [entity.name, ['甲', '乙', '丙']]));
  const marked = [];
  for (const entity of entities) {
    const label = entity.label ?? entity.name;
    // 同实体的字段一起递给探针。快照列（`storeNameSnapshot`）的值是**旁边那一列**的关系
    // 目标，`valueForField` 从 `siblingFields` 里找它；不给这个键，探针会把一列本来能填的
    // 快照报成占位。其余家族都只看字段自己，这个键对它们无影响。
    const fields = entity.fields ?? [];
    for (const field of fields) {
      if (!field?.name || field.name === entity.primaryField) continue;
      let placeholder = false;
      for (let index = 0; index < PROBES && !placeholder; index += 1) {
        const value = valueForField({ ...field, siblingFields: fields }, index, zh, pool, `${label}${index + 1}号`, 0);
        placeholder = typeof value === 'string'
          && UNRESOLVED_OPENINGS.some(opening => value.trim().startsWith(opening));
      }
      if (placeholder) {
        marked.push({
          entity: entity.name,
          field: field.name,
          label: field.label ?? field.name,
          type: String(field.type ?? 'text'),
        });
      }
    }
  }
  return marked;
}
