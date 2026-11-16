// Which fields a surface shows is a product decision. Which fields an entity has is
// business truth, and that stays with the industry pack.
//
// A recorded Brazilian memorial listed Nome, Nascimento, Falecimento, Jazigo and
// Situação to visiting families because its View declared five columns. The plot code
// and the operational status are true -- a cemetery has both -- but a grieving visitor
// has no use for either, and nothing downstream could drop them: the recipe's `fields`
// reorders and "never drops a declared column", and browser QA fails
// `did not render declared field <name>` for every one of them. The lock was two-way,
// because unexpectedProjectionFields rejects anything the columns did not name.
//
// So a surface may narrow what it foregrounds, and says so here. The narrowing is
// checked rather than trusted: it may only choose from what the View already declared,
// it may not empty the surface, and it may not drop the field the surface is identified
// by -- a View that showed nothing would satisfy every field check by having no fields.

export const SURFACE_PROJECTION_PATH = 'industry/surface-projection.json';

export function columnName(column) {
  if (typeof column === 'string') return column;
  return column?.field ?? column?.name ?? column?.key ?? column?.id ?? '';
}

export function declaredColumns(view) {
  const columns = Array.isArray(view?.columns)
    ? view.columns
    : Array.isArray(view?.config?.columns)
      ? view.config.columns
      : [];
  // …and `cardFields`, which is what a card-shaped surface calls the same thing.
  //
  // Upstream a Board, a Gallery and a card list declare their fields under `cardFields`,
  // and `view.columns` on a Gallery is a *number* (how many across). `open-shell.mjs`
  // already knows this — it builds `@/contract`'s `columns` as `columns ++ cardFields` —
  // but it computes what to subtract from *this* function, which read only half of them.
  // So every narrowing computed here silently skipped every card surface in the product:
  // measured on a scaffolded ground-handling console, `aircraftType` was correctly written
  // to `forge/unfillable-fields.json` ("the generator has no value for it"), the List view
  // beside it was narrowed, and `turnaround-board` — which declares that field under
  // `cardFields` — drew it anyway, one dash per card, reported by the visual pass as
  // `1 column(s) empty on every row — aircraftType (0/5)`.
  //
  // Deduplicated because a view may name a field in both, and `identifyingColumn` takes
  // the first entry: two spellings of one column must not become two columns.
  const cardFields = Array.isArray(view?.cardFields) ? view.cardFields : [];
  return [...new Set([...columns, ...cardFields].map(columnName).filter(Boolean))];
}

// The field a surface is recognised by. Dropping it would leave records that render
// their supporting facts and never say what they are.
export function identifyingColumn(view) {
  const declared = declaredColumns(view);
  const named = columnName(view?.titleField ?? view?.labelField ?? '');
  return declared.includes(named) ? named : declared[0] ?? '';
}

// The columns this surface foregrounds: its own choice where it made one, and every
// declared column where it did not. An entry naming a field the View never declared is
// ignored rather than honoured -- a projection narrows, it does not invent.
export function projectedColumns(view, projection) {
  const declared = declaredColumns(view);
  const chosen = projection?.surfaces?.[view?.id]?.columns;
  if (!Array.isArray(chosen) || chosen.length === 0) return declared;
  const narrowed = chosen.map(columnName).filter(name => declared.includes(name));
  if (narrowed.length === 0) return declared;
  const identity = identifyingColumn(view);
  return identity && !narrowed.includes(identity) ? [identity, ...narrowed] : narrowed;
}

// Reported at validation time so a projection that cannot be honoured is a named
// problem rather than a silent fallback to the full column set.
export function surfaceProjectionProblems(app, projection) {
  const problems = [];
  const views = new Map((app?.views ?? []).map(view => [view?.id, view]));
  for (const [viewId, entry] of Object.entries(projection?.surfaces ?? {})) {
    const view = views.get(viewId);
    if (!view) {
      problems.push(`${SURFACE_PROJECTION_PATH} projects ${viewId}, which the contract does not declare`);
      continue;
    }
    const declared = declaredColumns(view);
    const chosen = Array.isArray(entry?.columns) ? entry.columns.map(columnName).filter(Boolean) : [];
    if (chosen.length === 0) {
      problems.push(`${viewId} projects no column; omit the entry to keep every declared column`);
      continue;
    }
    const invented = chosen.filter(name => !declared.includes(name));
    if (invented.length > 0) {
      problems.push(
        `${viewId} projects ${invented.join(', ')}, which its View does not declare; a projection narrows the declared columns and cannot add a field`,
      );
    }
    if (typeof entry?.reason !== 'string' || entry.reason.trim().length < 12) {
      problems.push(`${viewId} needs a reason of its own for showing fewer fields than the contract declares`);
    }
  }
  return problems;
}

// What belongs to one person, and therefore may not be invented for a demo. The local
// provider drops these on the way into the database no matter what the plan carries,
// which is right -- a demo does not open holding somebody's phone number.
//
// It lives here, beside the narrowing it drives, because dropping the value and going on
// declaring the column are the same decision seen from two ends.
// A value this pipeline's seed generator declines to invent, by type.
//
// A link somebody visits and a video somebody watches have the same problem a document
// has: there is no equivalent of "a real photo of the wrong subject". A fabricated locator
// is a control that lies about what it does -- `field-render` draws the first as an anchor
// and the second as an embedded player -- so the generator answers with nothing and the
// admin fills it in through the form the contract already draws.
//
// Which makes the emptiness a property of *this pipeline*, not of the business, and that
// is the whole reason this predicate is shared. Both readers of an empty column have to
// make the same split: `narrowEmptyColumns` must not take such a column off a list, and
// `fixture-integrity` must not report it as 「a column no record fills」 -- otherwise the
// pipeline punishes itself for being honest, and hiding the column scores better than
// showing it. Measured on a delivered brand site: the song list's download column, the
// video page's watch column and the platform page's link column were all removed, and the
// three things the product exists to do were absent from it with every gate green.
//
// dajgo-nocode's `fixtures.mjs` carries the same list for its generator branch (which runs
// before this module is loaded); `tests/locator-columns-stay.test.mjs` asserts the two stay
// identical, the same way `SERVER_OWNED_TYPES` is pinned against its own copy.
const UNINVENTABLE_LOCATORS = new Set(['url', 'video', 'link', 'website']);

export function isUninventableValue(field) {
  const type = String(field?.type ?? '').toLowerCase();
  if (UNINVENTABLE_LOCATORS.has(type)) return true;
  return ['file', 'attachment', 'document'].includes(type) && field?.required !== true;
}

export function providerStripsField(field) {
  return field?.sensitive === true || ['email', 'phone'].includes(field?.type);
}

// The narrowing no author should have to write, and every seeded product needs.
//
// A View that declares a `phone` column renders it on every row, and the provider has
// already thrown the value away: the delivered 预订管理 read `联系电话  –` three times.
// Both halves of the two-way lock read a projection -- `fixture-integrity` to decide
// which columns a surface foregrounds, browser QA to decide which it may show -- so
// saying it once here answers both, and answers them the same way.
//
// Two columns are never dropped. The one the surface is identified by stays even when
// the provider strips it (a waitlist keyed by `email` is a product decision, not a
// seeding accident, and `projectedColumns` would re-add it anyway); and a surface whose
// every column is stripped is left whole, because a View that showed nothing would
// satisfy every field check by having no fields.
// Where nocode leaves the fields its seed generator can put no value on. Relative to the
// **run root**, not the generated app: it is written before `scaffold` exists to write
// into, which is the whole point of it.
export const UNFILLABLE_FIELDS_PATH = 'forge/unfillable-fields.json';

// Who wrote an entry, so a later pass can tell a product decision from a prediction.
//
// The two below are *predictions* made before anything is seeded — "the provider will strip
// this" and "the generator will have nothing to put here" — and they are written to
// `industry/surface-projection.json` during scaffold, where they become indistinguishable
// from an entry a person wrote. That mattered exactly once and it cost 17 columns: nocode's
// `narrowEmptyColumns` treats every untagged entry as somebody's decision and only ever
// narrows further, so a column the prediction dropped and a `fixtures --review` pass then
// filled stayed off the page for the life of the product. Measured on a delivered fitness
// console — `exercise-library` shipped `[name, demoImage]` of five declared columns while
// 分类 / 肌肉群 / 器械 sat in the database, and the same shape hid 引用语 and 留言正文 on two
// more surfaces. Nothing reported it: `domainSignature` still carried all five.
//
// A tag rather than a separate file, because the entry and its provenance travel together
// through the merge, the write and the reread. An authored entry has no `by` and keeps
// winning, which is what `surfaceProjectionFor` already promises it.
export const PROVIDER_DEAD_BY = 'forge-provider-dead';
export const UNFILLABLE_BY = 'nocode-unfillable';
const COMPUTED_BY = new Set([PROVIDER_DEAD_BY, UNFILLABLE_BY, `${PROVIDER_DEAD_BY}+${UNFILLABLE_BY}`]);

/**
 * Whether this entry is a machine's prediction about seeding rather than a person's
 * decision about a surface. Evidence supersedes a prediction; it does not supersede a
 * decision.
 */
export function isComputedNarrowing(entry) {
  return typeof entry?.by === 'string' && COMPUTED_BY.has(entry.by);
}

// The sibling of `providerDeadColumnProjection`, with one predicate swapped.
//
// Both answer "this column can render nothing on any row", and they answer it about
// different causes: the provider strips a sensitive field before it ever reaches the
// client, and the seed generator has no value to put in one whose label its vocabulary
// does not know. Neither is a product decision — that is what keeps them on the *computed*
// side of `surfaceProjectionFor`, under an authored entry rather than over it.
//
// The identity is excluded here rather than in the list handed in, because "the column
// this row is named by" is a property of a surface. The same field can be the identity of
// one view and an ordinary column on another, and a page whose rows lose their own name
// is worse than a page with a dash in it.
// NOT WIRED as of 2026-09-01, and kept rather than deleted. Read this before assuming an
// empty column is being narrowed away by it.
//
// `open-shell.mjs` was its only production caller and no longer merges it. The product
// decision that stopped it — 「列上去，内容为空就为空」 — is stated in full at that call
// site: a column nobody has filled stays on the page and renders an empty cell, because
// taking the heading away says the product does not track something its own create form
// still collects. Its two after-seeding counterparts moved in the same pass
// (`column no record fills` is a note rather than a failure; `narrowEmptyColumns` no longer
// subtracts unfilled columns).
//
// Kept because the decision is a product's to make and may be remade, and because
// `mergeComputedProjections` below carries a rule worth not re-deriving. Both are exercised
// only by tests now.
export function unfillableColumnProjection(app, unfillable) {
  const dead = new Set((unfillable ?? []).map(entry => `${entry?.entity}.${entry?.field}`));
  if (dead.size === 0) return null;
  const surfaces = {};
  for (const view of app?.views ?? []) {
    if (!view?.entity) continue;
    const declared = declaredColumns(view);
    if (declared.length === 0) continue;
    const identity = identifyingColumn(view);
    const gone = declared.filter(name => name !== identity && dead.has(`${view.entity}.${name}`));
    if (gone.length === 0) continue;
    const kept = declared.filter(name => !gone.includes(name));
    // A surface with nothing left is not narrowed at all. Dropping every column would
    // leave a table with no columns, which is a worse answer than a table of dashes and
    // is the same floor `narrowEmptyColumns` holds on the other side.
    if (kept.length === 0) continue;
    surfaces[view.id] = {
      by: UNFILLABLE_BY,
      columns: kept,
      reason: `no seeded record can carry ${gone.join(', ')} — the generator has no value for `
        + 'those fields — so the column would render a heading and a dash on every row; the '
        + 'field stays on the create and edit forms.',
    };
  }
  return Object.keys(surfaces).length > 0 ? { schemaVersion: 1, surfaces } : null;
}

// Two computed narrowings over the same surfaces, combined by **keeping only what both
// keep**.
//
// Spreading one over the other — the shape the authored/computed merge uses one level up —
// would be wrong here and silently so: a view narrowed by both causes would keep whichever
// entry happened to be second, and a column the provider strips would come back because
// the generator had nothing to say about it. Authored still wins wholesale above this,
// because that one *is* a product decision; these two are the same kind of fact.
export function mergeComputedProjections(first, second) {
  const a = first?.surfaces ?? {};
  const b = second?.surfaces ?? {};
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  const surfaces = {};
  for (const id of ids) {
    if (!a[id]) { surfaces[id] = b[id]; continue; }
    if (!b[id]) { surfaces[id] = a[id]; continue; }
    const keep = new Set(b[id].columns ?? []);
    const columns = (a[id].columns ?? []).filter(name => keep.has(name));
    // Same floor as each side applies on its own: an intersection that empties the surface
    // is not an answer, so the narrower of the two stands instead.
    surfaces[id] = columns.length > 0
      // Both halves are predictions, so their intersection is one too -- and it has to say
      // so, or the merged entry loses the tag each side carried and reads downstream as a
      // decision somebody made.
      ? { by: `${PROVIDER_DEAD_BY}+${UNFILLABLE_BY}`, columns, reason: `${a[id].reason} ${b[id].reason}` }
      : ((a[id].columns ?? []).length <= (b[id].columns ?? []).length ? a[id] : b[id]);
  }
  return Object.keys(surfaces).length > 0 ? { schemaVersion: 1, surfaces } : null;
}

export function providerDeadColumnProjection(app) {
  const fieldsByEntity = new Map((app?.entities ?? []).map(entity => [
    entity?.name ?? entity?.id,
    new Map((entity?.fields ?? []).map(field => [field?.name, field])),
  ]));
  const surfaces = {};
  for (const view of app?.views ?? []) {
    const fields = fieldsByEntity.get(view?.entity);
    if (!fields) continue;
    const declared = declaredColumns(view);
    if (declared.length === 0) continue;
    const identity = identifyingColumn(view);
    const dead = declared.filter(name => name !== identity && providerStripsField(fields.get(name)));
    if (dead.length === 0) continue;
    const kept = declared.filter(name => !dead.includes(name));
    if (kept.length === 0) continue;
    surfaces[view.id] = {
      by: PROVIDER_DEAD_BY,
      columns: kept,
      reason: `the local provider drops ${dead.join(', ')} from every seeded record, so the column `
        + 'would render empty on every row; the field stays on the create and edit forms.',
    };
  }
  return Object.keys(surfaces).length > 0 ? { schemaVersion: 1, surfaces } : null;
}
