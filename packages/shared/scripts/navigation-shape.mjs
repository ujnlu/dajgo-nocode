// Split out of verify-generated-app.mjs, which imports the TypeScript compiler and
// therefore cannot be loaded by the template test suite. These are pure predicates over
// product source text; keeping them here is what makes them testable — and what lets the
// scaffold prove it emits a shell the gate accepts instead of asserting that it does.
//
// The gate used to report one sentence naming three requirements and no file, so a run
// that failed it had nothing to repair: `Large navigation requires grouped search,
// accessible coverage counts, and selection reset behavior`, fingerprint stable, retry
// identical. Naming the missing piece is what makes the failure actionable.

export const LARGE_NAVIGATION_THRESHOLD = 12;

export const LARGE_NAVIGATION_SEARCH =
  /<(?:input|Input)\b[^>]*(?:type\s*=\s*["']search["']|aria-label\s*=\s*["'][^"']*(?:搜索|检索|search)|placeholder\s*=\s*["'][^"']*(?:搜索|检索|search))/iu;
export const LARGE_NAVIGATION_GROUPS =
  /(?:navigationGroups?|navGroups?|groupedNavigation|nav-group|capability-group|模块分组|能力分组|<nav\b[\s\S]{0,1200}<section\b)/iu;
export const LARGE_NAVIGATION_COUNT =
  /(?=[\s\S]*aria-live\s*=)(?=[\s\S]*data-navigation-total\s*=)(?=[\s\S]*(?:total|count|全部|总计|共\s*\{|项能力|个模块))/iu;

const REQUIREMENTS = [
  {
    pattern: LARGE_NAVIGATION_SEARCH,
    missing:
      'a navigation search input (type="search", or aria-label/placeholder naming 搜索/检索/search)',
  },
  {
    pattern: LARGE_NAVIGATION_GROUPS,
    missing:
      'grouped destinations (a navigationGroups binding, or <section> elements inside the <nav>)',
  },
  {
    pattern: LARGE_NAVIGATION_COUNT,
    missing:
      'an accessible coverage count (one element carrying aria-live, data-navigation-total, and a visible total such as “共 {n} 个功能”)',
  },
];

// Returns one violation naming exactly what is absent, or none. shellPath is reported so
// the repair has a file to open; the caller passes the shell it scaffolded.
export function largeNavigationFailures(source, navigationCount, { shellPath } = {}) {
  if (!(navigationCount > LARGE_NAVIGATION_THRESHOLD)) return [];
  const missing = REQUIREMENTS.filter(item => !item.pattern.test(String(source ?? ''))).map(
    item => item.missing,
  );
  if (missing.length === 0) return [];
  const where = shellPath ? ` in ${shellPath}` : '';
  return [
    `Large navigation (${navigationCount} destinations) is missing ${missing.join('; and ')}${where}. `
      + 'Selecting a destination must also clear the search query so the next selection starts from the full set.',
  ];
}
