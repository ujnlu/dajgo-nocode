type CollectionOptions = {
  readonly sortField?: string;
  readonly direction?: 'asc' | 'desc';
  readonly anniversaryField?: string;
  readonly limit?: number;
};

export function selectCollection<T extends Record<string, unknown>>(
  rows: readonly T[], options: CollectionOptions, today = new Date(),
): T[] {
  const selected = rows.filter(row => {
    if (!options.anniversaryField) return true;
    const value = row[options.anniversaryField];
    // Calendar dates are date-only values, so timezone conversion must not move the day.
    const match = String(value ?? '').match(/^\d{4}-(\d{2})-(\d{2})/u);
    return Boolean(match && Number(match[1]) === today.getMonth() + 1 && Number(match[2]) === today.getDate());
  });
  if (options.sortField) {
    const field = options.sortField;
    const rank = (row: T) => {
      const value = row[field];
      if (typeof value === 'number') return value;
      if (typeof value !== 'string' || !value.trim()) return 0;
      const number = Number(value);
      return Number.isFinite(number) ? number : Date.parse(value) || 0;
    };
    selected.sort((a, b) => (rank(a) - rank(b)) * (options.direction === 'asc' ? 1 : -1));
  }
  return selected.slice(0, Math.max(1, Math.min(options.limit ?? 6, 50)));
}

// One record's own address on a Detail surface.
//
// `routeParam` is the column the View declared its keyed route by, and passing it is what
// keeps a product's links and its route table talking about the same thing. Without it this
// read `row.slug ?? row.id` — a hardcoded field name, and that is the guess this key exists
// to replace: it addressed by `slug` on every entity that happened to have one and by the
// uuid on every entity spelling the same idea `handle`, `code` or `permalink`, with no way
// for an author to say which.
//
// Worse, it would silently *disagree* with the route once `routeParam` existed: a View
// declaring `routeParam: "code"` gets `/thing/:code` in `App.tsx`, and this would still have
// written `/thing/<the slug>` into every link on the list page — whereupon the detail page
// resolves the segment against `code`, finds nothing, and renders its not-found state on a
// link the product wrote itself. A dead link the product generated is worse than a missing
// one, because there is nothing for the reader to have done differently.
//
// Absent `routeParam`, the fallback stays `slug` then `id`, byte for byte what shipped:
// every product built before this key existed is addressed that way.
export function recordHref(
  path: string, row: Readonly<Record<string, unknown>>, routeParam?: string,
): string {
  const base = path.replace(/\/+$/u, '');
  const declared = routeParam ? row[routeParam] : undefined;
  if (typeof declared === 'string' && declared.trim()) {
    return `${base}/${encodeURIComponent(declared)}`;
  }
  const identity = typeof row.slug === 'string' && row.slug.trim() ? row.slug : row.id;
  return `${base}/${encodeURIComponent(String(identity))}`;
}
