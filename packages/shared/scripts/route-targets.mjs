// Split out of verify-generated-app.mjs, which imports the TypeScript compiler and so
// cannot be loaded by the template test suite. These are pure predicates over product
// source text.
//
// A recorded release shipped a memorial directory whose every card carried a
// "Visitar memorial" link against `/memorial/${slug}`. Nothing declared that path:
// authoredRouterWithViewPaths registers one route per contracted View, `/${viewId}`,
// and the compiled router does the same -- so the first click on the product's primary
// journey rendered the 404 page, and reloading on it did too. No gate saw it. Browser
// QA clicks navigation destinations, the controls carrying data-view-target, and a
// record card is not one; the dynamic-route check only fires once a `:param` route has
// already been declared, and here nothing was. A link is a claim about the router, so
// it is checked against the router.

const ROUTE_PATH_DECLARATION = /\bpath\s*=\s*\{?\s*(["'`])([^"'`]*)\1\s*\}?/gu;
const LINK_TARGET =
  /<(?:a|Link)\b[^>]*?\b(?:href|to)\s*=\s*(?:(["'])([^"']*)\1|\{\s*`([^`]*)`\s*\})/giu;
// The same call set the navigation-feedback check reads, narrowed to the forms that
// carry a statically visible destination.
const NAVIGATION_CALL_TARGET =
  /\b(?:setLocation|navigate|goTo|setPath|setRoute|(?:router|history)\.(?:push|replace)|location\.(?:assign|replace))\s*\(\s*(?:(["'])([^"']*)\1|`([^`]*)`)/gu;

// Served by the host, not by the router: a 404 from one of these is a missing file, not
// a missing route, and this gate would only misdirect the repair.
const NON_ROUTE_TARGET =
  /^\/(?:api|assets|static|public|images?|fonts|media|uploads|downloads)(?:\/|$)|^\/\/|\.[a-z0-9]{2,5}$/iu;

// A `${...}` hole stands for one unknown segment. It matches whatever a declared
// pattern puts in that position, so an interpolated link is reported only when no
// declared route has its shape at all -- the recorded failure -- rather than on a guess
// about which values the expression can produce.
const HOLE = '${}';

function targetSegments(target) {
  return target.replace(/\$\{[^}]*\}/gu, HOLE).split('/').slice(1);
}

function segmentMatches(declared, actual) {
  return (
    declared === '*' || declared.startsWith(':') || actual.includes(HOLE) || declared === actual
  );
}

export function patternMatchesTarget(pattern, target) {
  const declared = pattern.split('/').slice(1);
  const actual = targetSegments(target);
  const catchAll = declared.at(-1) === '*';
  const head = catchAll ? declared.slice(0, -1) : declared;
  const optional = head.filter(segment => segment.endsWith('?')).length;
  if (
    catchAll
      ? actual.length < head.length
      : actual.length > head.length || actual.length < head.length - optional
  ) {
    return false;
  }
  return head.slice(0, actual.length).every((segment, index) => segmentMatches(segment, actual[index]));
}

export function declaredRoutePatterns(source) {
  return [...String(source ?? '').matchAll(ROUTE_PATH_DECLARATION)]
    .map(match => match[2])
    .filter(value => value.startsWith('/'));
}

export function navigationTargets(source) {
  const text = String(source ?? '');
  const targets = [];
  for (const pattern of [LINK_TARGET, NAVIGATION_CALL_TARGET]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const value = match[2] ?? match[3];
      if (typeof value !== 'string' || !value.startsWith('/')) continue;
      const [routePart] = value.split(/[?#]/u);
      if (routePart === '/' || NON_ROUTE_TARGET.test(routePart)) continue;
      targets.push(routePart);
    }
    pattern.lastIndex = 0;
  }
  return [...new Set(targets)];
}

// Names the file and the path, because the repair is one line in the router or one line
// at the link and the failure has to say which.
export function unregisteredRouteTargets(sources = []) {
  const entries = (sources ?? []).filter(entry => typeof entry?.source === 'string');
  const patterns = [...new Set(entries.flatMap(entry => declaredRoutePatterns(entry.source)))];
  // No router in this product: its anchors are page-level and answer to the host.
  if (patterns.length === 0) return [];
  const failures = [];
  for (const { relativePath, source } of entries) {
    for (const target of navigationTargets(source)) {
      if (patterns.some(pattern => patternMatchesTarget(pattern, target))) continue;
      failures.push(
        `Unregistered in-app route ${target} in ${relativePath}; no declared <Route path> matches it, so following this link renders the 404 page and so does reloading on it. `
          + 'Declare the route beside the others in client/src/App.tsx and read its parameter on the destination, or navigate to a registered View path.',
      );
    }
  }
  return failures;
}
