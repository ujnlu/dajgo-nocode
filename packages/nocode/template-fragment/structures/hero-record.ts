// Which record stands for an entity on a surface that shows exactly one of them.
//
// Plain TypeScript, types only at the boundary, no React and no `CONTRACT` global — the
// same shape as `landing-plan.ts` and for the same reason: node strips the types and the
// rule can be *run* in a test rather than matched as a regular expression in the TSX it
// used to live in. This one earns it. The first version of the rule was wrong in a way
// no regex over its source could have caught, and the test below is what says so.
//
// The problem it solves: `repository.list` answers `ORDER BY updated_at DESC`. That is
// right for a worklist — the row you touched last is the one you are working on — and
// wrong for a landing hero, where it means the brand photograph is whatever record was
// written to most recently. Browser QA creates one record through the product's own form
// and the hero becomes `QA-CoffeeBean-3` over the placeholder that form was given; that
// is the delivered evidence screenshot. It is not a QA artefact — a visitor editing
// their own subscription, or an operator fixing a typo, repaints the home page too.

// Ordering by id was the first attempt and is a trap worth naming, because it looks
// obviously right: a seeded product ships `initial-coffeebean-1` and a create writes a
// `randomUUID()`, so surely the seed sorts first. It does not. Uuids are lowercase hex
// and `'a' < 'i'`, so `a1b2c3d4-…` sorts *before* `initial-`, as does every uuid
// beginning `0`–`9`. The rule would have picked the QA record every single time — the
// exact bug it was written to prevent — and it would have passed any test whose fixture
// happened to use a uuid starting with `j` or later. Hence the negative cases in
// `hero-record.test.mjs`, which are the point of the file rather than an afterthought.
//
// `createdAt` is the provenance that is actually recorded. It is declared on
// `DomainRecord`, survives `publicRecord` (which strips only `_ownerId`/`_tenantId`) and
// arrives on the client — verified against a running app's own `manusDomain.list`.
//
// The tiebreak is load-bearing, not decoration. A seed writes its whole batch in one
// transaction, so every seeded row carries an identical `createdAt` (1787881068924 across
// all three beans, measured) and a comparator that stopped there would leave the pick
// depending on array order again — which is the `updated_at DESC` order, which is the
// bug. Id ascending *within one timestamp* is immutable and total, and there it does
// mean bean 1.
//
// An absent `createdAt` sorts last, not first: a record whose provenance cannot be read
// must never displace one whose can. When no record has the field the two tie and fall
// through to the id, which is deterministic without claiming to know which came first.
export function olderFirst(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const at = typeof a.createdAt === 'number' ? a.createdAt : Number.POSITIVE_INFINITY;
  const bt = typeof b.createdAt === 'number' ? b.createdAt : Number.POSITIVE_INFINITY;
  if (at !== bt) return at - bt;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

// A single pass rather than `[...records].sort()[0]`: the array belongs to react-query's
// cache and sorting it in place would mutate shared state that other surfaces read.
export function representative<T extends Record<string, unknown>>(
  records: readonly T[] | undefined,
): T | null {
  const candidates = records ?? [];
  if (candidates.length === 0) return null;
  return candidates.reduce((best, record) => (olderFirst(record, best) < 0 ? record : best));
}

// The image filter and the pick, together, so that every part of a hero band is about
// the same row.
//
// The picture and the fact pills were choosing separately — the picture filtered for
// rows that have a photograph and the pills did not — so a catalogue whose oldest record
// has no picture showed one record's photograph captioned with its own name, and a
// different record's origin and roast level in the pills beside it. Same band, two
// subjects, nothing on the page admitting it.
//
// Having a photograph wins over being oldest: a hero band exists to be looked at, and
// the oldest row without a picture leaves it empty. Which set is used is decided once,
// here, and both callers read the answer.
export function heroRecordOf<T extends Record<string, unknown>>(
  records: readonly T[] | undefined,
  imageField: string | null,
): T | null {
  const all = records ?? [];
  const withImage = imageField
    ? all.filter(record => typeof record[imageField] === 'string'
      && String(record[imageField]).trim().length > 0)
    : [];
  return representative(withImage.length > 0 ? withImage : all);
}

// Short text facts cannot render uploads, media players or rich content. Keep those
// values on their dedicated record surfaces instead of printing a data URI in the hero.
const NON_TEXT_FACT_TYPES = new Set(['image', 'file', 'video', 'audio', 'url', 'richtext']);

export function heroTextFields<T extends { name: string; type?: string }>(
  fields: readonly T[], record: Record<string, unknown>,
): T[] {
  return fields.filter(field => {
    if (NON_TEXT_FACT_TYPES.has(String(field.type ?? '').toLowerCase())) return false;
    const value = record[field.name];
    if (typeof value === 'string') return !/^\s*(?:data|blob):/iu.test(value);
    return typeof value === 'number' || typeof value === 'boolean';
  });
}
