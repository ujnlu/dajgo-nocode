// A View that exists and cannot be opened.
//
// Every other gate answers a different question and all of them pass on this: the
// contract declares the View, `@/contract` carries it, the navigation lists it, the
// page file is on disk and typechecks, its markers are correct — and `App.tsx` has no
// `<Route>` for it, so `ViewNav` renders a link that lands on `NotFound`.
//
// It is not a rare mistake. `forge extend` and `forge restore` deliberately do not
// edit `App.tsx` — the shell is the author's by then and regenerating it would discard
// their work — so both hand back `addTheseRoutes` and rely on the author acting on it.
// Measured on the memorial app after one `restore`: three Views in the contract, three
// in the navigation, three page files, zero routes, and `verify` green.
//
// So the check is the reconciliation nobody was doing: contract ↔ routes ↔ navigation
// ↔ files. `viewPath()` resolves a destination to the View's declared `path`, and
// `ViewLink`/`ViewNav` send every navigation through it, so a route at any other path
// is not a style choice — it is a link that misses.
//
// And the same reconciliation read the other way, which is the half that was missing.
//
// Every gate in `verify` walks *outward from the contract*: it takes the declared Views
// and asks whether each one was routed, authored, projected, localized, marked. The
// browser pass does the same — it builds its plan from `app.navigation` in
// `final-app-definition.json`. So a surface that exists in the product and in nothing
// else is invisible to all of it: no gate enumerates it, and the pass never opens it.
//
// That is not hypothetical. A delivered 餐厅管理 product opened on a sidebar of 导入向导,
// 全局搜索, 批量调整, 预订网格, 班次计划 and 顾客旅程 — an import wizard mapping
// `dish_name`, `food_cost` and `guest_rating`, none of which is a field of anything this
// contract holds. They came from the pack: `--enterprise--` capability showcases, all ten
// over `MenuItem` because it was the entity to hand. `open-shell` now drops them at
// scaffold, so that source is closed. Nothing closed the *class*. A page with no View
// behind it has no entity, no fields, no actions, no permissions and no seeded records,
// so every value on it is necessarily invented — which is exactly what shipped, and
// exactly what seventeen static gates and a browser pass had nothing to say about.
//
// The generated settings page belongs to the application shell. The root route usually
// redirects to the first View. A parameterised path
// (`/orders/:id`) or a path under a declared View's own (`/orders/archive`) is a detail
// or sub-surface opened from a list, which is legitimate and common and belongs to the
// page that owns it. Everything else answering a static pathname is a destination this
// product offers and its contract does not know about.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { viewRoutePaths } from './lib/contract-commands.mjs';

const ROUTE = /path=\{?["'`]([^"'`}]+)["'`]\}?/gu;

// Every `path=` in the shell. Read from the source rather than from a router, because
// the shell is authored: it may be `<Route path="/x">`, a constant, or a nested block,
// and all this needs is the set of pathnames the app answers.
export function routedPaths(source) {
  const found = new Set();
  for (const match of String(source ?? '').matchAll(ROUTE)) {
    const value = match[1];
    if (value.startsWith('/')) found.add(value);
  }
  return found;
}

// Every View id the authored source points at: `ViewLink to="x"`, `viewTargetProps('x')`,
// `data-view-target="x"`. A detail or form View reached from a list is legitimate and
// common -- `submit-comment` opens from the comment wall, not from the navigation --
// so "absent from the navigation" is only a problem when nothing else links to it.
const LINKED = [
  /\bto=\{?["'`]([a-z0-9-]+)["'`]/gu,
  /viewTargetProps\(\s*["'`]([a-z0-9-]+)["'`]/gu,
  /data-view-target=\{?["'`]([a-z0-9-]+)["'`]/gu,
];

export function linkedViewIds(sources) {
  const found = new Set();
  for (const source of sources) {
    for (const pattern of LINKED) {
      for (const match of String(source ?? '').matchAll(pattern)) found.add(match[1]);
    }
  }
  return found;
}

// A path wouter fills in at runtime: a detail route, not a destination of its own.
const PARAMETERISED = /[:*?]/u;

// Surfaces the product answers for and the contract has never heard of. Read from the
// shell's own routes and from the page files on disk, because those are the two places a
// page can exist without anything declaring it.
export function undeclaredSurfaces({ views, routed, files, utilityRoutes }) {
  const declaredPaths = [...new Set((views ?? []).map(view => view.path ?? `/${view.id}`))];
  const declaredIds = new Set((views ?? []).map(view => view.id));
  const owned = routePath => declaredPaths.some(declared =>
    declared !== '/' && routePath.startsWith(`${declared}/`));
  const problems = [];
  for (const routePath of routed ?? []) {
    if (routePath === '/' || PARAMETERISED.test(routePath) || utilityRoutes?.has(routePath)) continue;
    if (declaredPaths.includes(routePath) || owned(routePath)) continue;
    problems.push({
      route: routePath,
      problem: `a surface no View declares: \`App.tsx\` answers ${routePath} and no `
        + 'View in `final-app-definition.json` has that path. Nothing behind it is checked by '
        + 'anything — no entity, no fields, no actions, no permissions, no seeded records — so '
        + 'whatever it renders was invented by the page.',
    });
  }
  for (const id of [...(files ?? [])].sort()) {
    if (declaredIds.has(id)) continue;
    problems.push({
      page: `client/src/pages/views/${id}.tsx`,
      problem: `a surface no View declares: a page file for \`${id}\`, which is not a `
        + 'View. Either it is routed, and the product offers a page with nothing behind it, or it '
        + 'is not, and it is authoring nobody can reach.',
    });
  }
  return problems;
}

export function reachabilityProblems({ views, navigation, routed, files, linked = null, utilityRoutes }) {
  const navigated = new Set((navigation ?? []).map(entry => entry.view ?? entry.viewId).filter(Boolean));
  const problems = [];
  for (const view of views ?? []) {
    const expected = view.path ?? `/${view.id}`;
    if (!routed.has(expected)) {
      problems.push({
        view: view.id,
        problem: navigated.has(view.id)
          // The worst shape: the product offers the destination and then cannot honour it.
          ? `the navigation offers it and no route answers ${expected} — the link lands on NotFound`
          : `no route answers ${expected}, so nothing can open it`,
        addThisRoute: `<Route path="${expected}" component={/* ${view.id} */} />`,
      });
      continue;
    }
    if (!files.has(view.id)) {
      problems.push({
        view: view.id,
        problem: `routed at ${expected} with no page file — client/src/pages/views/${view.id}.tsx is missing`,
      });
      continue;
    }
    // Routed, authored, and nothing anywhere goes there. A warning rather than a
    // failure: the honest answer is sometimes "add a link" and sometimes "this View
    // should not exist", and only the author knows which.
    if (linked && !linked.has(view.id) && !navigated.has(view.id)) {
      problems.push({
        view: view.id,
        severity: 'warn',
        problem: 'routed and authored, and nothing opens it: no navigation entry, and no ViewLink, '
          + 'viewTargetProps or data-view-target names it anywhere you wrote. Only a typed URL '
          + 'reaches it.',
      });
    }
  }
  problems.push(...undeclaredSurfaces({ views, routed, files, utilityRoutes }));
  return problems;
}

// The No-Code shell installs this utility independently of the app's business Views.
function generatedUtilityRoutes(shell) {
  const settingsImport = /(?:^|\n)import\s*\{\s*AdminSettingsPage\s*\}\s*from\s*['"]@\/components\/structures\/admin-settings['"]/u;
  const settingsRoute = /<Route\s+path=(['"])\/system-settings\1\s+component=\{AdminSettingsPage\}\s*\/>/u;
  return settingsImport.test(shell) && settingsRoute.test(shell) ? new Set(['/system-settings']) : new Set();
}

async function compiledNavigation(root, shell) {
  if (!/\bCONTRACT\.navigation\b/u.test(shell)) return null;
  const source = await readFile(path.join(root, 'client/src/contract.ts'), 'utf8').catch(() => '');
  const literal = /AppContract\s*=\s*(\{[\s\S]*?\n\})\s*as const;/u.exec(source)?.[1];
  if (!literal) return null;
  try {
    const { navigation } = JSON.parse(literal);
    return Array.isArray(navigation) ? navigation : null;
  } catch {
    return null;
  }
}

export async function routeReachability(appRoot) {
  const root = path.resolve(appRoot);
  const contract = await readFile(path.join(root, 'industry/final-app-definition.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  const shell = await readFile(path.join(root, 'client/src/App.tsx'), 'utf8').catch(() => null);
  if (!contract || shell === null) {
    return { gate: 'routes', status: 'skip', detail: 'no shipped contract or no App.tsx yet' };
  }
  const files = new Set(
    (await readdir(path.join(root, 'client/src/pages/views')).catch(() => []))
      .filter(name => name.endsWith('.tsx'))
      .map(name => name.replace(/\.tsx$/u, '')),
  );
  const viewsDir = path.join(root, 'client/src/pages/views');
  const authored = await Promise.all(
    [...files].map(id => readFile(path.join(viewsDir, `${id}.tsx`), 'utf8').catch(() => '')),
  );
  // Through the same resolver `open-shell` writes the routes with. The app-definition's
  // Views carry `route` (what the payload declared) and no `path` (what the shell answers
  // at), so reading `view.path` here reconciled the shell against paths nothing uses.
  const declaredViews = contract.app?.views ?? [];
  const { paths: resolvedPaths } = viewRoutePaths(declaredViews);
  const problems = reachabilityProblems({
    views: declaredViews.map(view => ({ id: view.id, path: resolvedPaths.get(view.id) ?? view.path })),
    navigation: (await compiledNavigation(root, shell)) ?? contract.app?.navigation ?? [],
    routed: routedPaths(shell),
    utilityRoutes: generatedUtilityRoutes(shell),
    files,
    linked: linkedViewIds([shell, ...authored]),
  });
  if (problems.length === 0) {
    return { gate: 'routes', status: 'pass', views: (contract.app?.views ?? []).length };
  }
  const blocking = problems.filter(problem => problem.severity !== 'warn');
  return {
    gate: 'routes',
    // Blocking when a View cannot be opened at all. A declared View nobody can reach is
    // not a smaller product, it is a broken one, and the fix is lines the tool writes
    // out for you.
    status: blocking.length > 0 ? 'fail' : 'warn',
    problems: problems.slice(0, 12),
    ...(problems.length > 12 ? { omitted: problems.length - 12 } : {}),
    fix: 'Add the routes above to `client/src/App.tsx` and import each page. `forge extend` and '
      + '`forge restore` hand these back as `addTheseRoutes` for exactly this reason: the shell '
      + 'is yours, so neither of them writes to it.',
    // The other direction has a different answer, and only two of them are answers.
    ...(problems.some(problem => /a surface no View declares/u.test(problem.problem))
      ? {
        andForTheUndeclared: 'A surface no View declares is one of two things. If '
          + 'the product genuinely needs it, `forge extend <root> --stdin` puts it in the '
          + 'contract over the right entity with the right actions — and it becomes a page with '
          + 'fields, permissions and seeded records behind it, which is a different page than '
          + 'the one standing there now. If it does not, delete the route and the file. Do not '
          + 'leave it: everything on it is invented, and it is invented in the product\'s own '
          + 'voice, which is what makes it hard for a reader to tell from the real pages.',
      }
      : {}),
  };
}
