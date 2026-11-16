// Whether the pages were authored, or the authoring was faked twice over.
//
// The premise of this skill is that the AI writes every page. Two ways of not doing
// that both passed every gate in a delivered run:
//
//   1. One component, thirty configurations. Twenty-six of thirty View files were a
//      single line -- `return <OpsView viewId="waitlist-desk" entity="WaitlistEntry" />`
//      -- against one home-grown renderer. Every page carried the same search box
//      reading `顾客、桌号或状态`, on the dish catalogue as on the waitlist. The
//      projection gate follows a page's local imports on purpose, so a shared part is
//      invisible to it; nothing else counted how many pages were the same page.
//   2. Records pasted into the page. When `useRecords('MenuItem')` came back empty, a
//      run answered the browser pass with `const fallbackDishes = [{...}, {...}, ...]`
//      above the component -- four complete dishes with names, prices and image paths,
//      typed into the View. The page rendered, QA passed, and the product had no data
//      layer. The prompt had asked, in as many words, for no static fake figures.
//
// Both are read from the page source against the shipped contract. Neither needs a
// browser, and both were found in a run where the browser pass said `ok`.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

const VIEWS = 'client/src/pages/views';

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
}

// The whole component body is `return <Something ... />`. One self-closing element, no
// statement before it: whatever this page is, it is a call site rather than a page.
export function soleDelegate(source) {
  const code = stripComments(source);
  const start = code.search(/export\s+default\s+function\b/u);
  if (start < 0) return null;
  const open = code.indexOf('{', code.indexOf(')', start));
  if (open < 0) return null;
  const body = code.slice(open + 1, code.lastIndexOf('}')).trim();
  const returned = /^return\s*\(?\s*(<[A-Z][\s\S]*?\/>)\s*\)?\s*;?$/u.exec(body);
  if (!returned) return null;
  // Exactly one tag in it. `<Wrapper><Child /></Wrapper>` is composition and stays out.
  if ((returned[1].match(/</gu) ?? []).length !== 1) return null;
  return /^<([A-Z][A-Za-z0-9_]*)/u.exec(returned[1])?.[1] ?? null;
}

// The same defect one layer out, and the shape the threshold above cannot see.
//
// A run that was refused for twenty-one `return <ConfiguredOperationsPage id=... />`
// answered it by giving each page a header and handing the body to one of four shared
// surfaces: `<ViewRoot><OpsHeader …/><SpecialSurface kind="survey" …/></ViewRoot>`. That
// is three tags, so `soleDelegate` returns null, and the product is still one renderer
// wearing twenty-one names -- a calendar with seven hard-coded columns, a survey drawn
// with <meter>, and a store page whose only class was never written into any stylesheet.
//
// What separates the two is not how many components a page mounts, it is whether the page
// composes anything itself. A page that renders no element of its own -- no div, no
// section, no table, no dl -- has no layout to get right, so it cannot be the page that
// is wrong: whatever it looks like belongs to something shared.
export function ownMarkup(source) {
  const code = stripComments(source);
  const start = code.search(/export\s+default\s+function\b/u);
  if (start < 0) return null;
  const body = code.slice(code.indexOf('{', code.indexOf(')', start)));
  // Intrinsic elements are lowercase; components are capitalized. `<>` fragments and
  // closing tags carry no layout either way.
  const intrinsic = [...body.matchAll(/<([a-z][a-z0-9-]*)[\s/>]/gu)].map(match => match[1]);
  const components = [...new Set([...body.matchAll(/<([A-Z][A-Za-z0-9_]*)[\s/>]/gu)].map(match => match[1]))];
  return { intrinsic, components };
}

// Axes typed into the page.
//
// `const days = ['22', '23', '24', '25', '26', '27', '28']` was the whole date range of a
// delivered reservation calendar: seven columns that move with nothing, four of them
// permanently empty, and a product that reads as flat because most of its surface is a
// grid of blanks. It is the same rule the brief already states about decoration -- a drawn
// number is a fabricated number -- applied to the axis a surface is built on.
//
// Numeric and date-shaped values only. `['周一', '周二', …]` is a weekday header and says
// nothing about which days have records, so it stays out.
const AXIS_NAME = /(?:days?|dates?|weeks?|months?|hours?|slots?|times?|periods?|columns?|buckets?)$/iu;
const AXIS_VALUE = /^\d{1,4}(?:[-/:]\d{1,2})*$/u;

export function typedAxes(source) {
  const code = stripComments(source);
  const found = [];
  for (const match of code.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[([^\][{]*)\]/gu)) {
    const [, name, body] = match;
    if (!AXIS_NAME.test(name)) continue;
    const values = body.split(',').map(value => value.trim().replace(/^['"`]|['"`]$/gu, '')).filter(Boolean);
    if (values.length < 5) continue;
    if (!values.every(value => AXIS_VALUE.test(value))) continue;
    found.push({ name, values, line: code.slice(0, match.index).split('\n').length });
  }
  return found;
}

// Array literals of object literals, with their top-level keys. A brace scan rather
// than a regex: `formFields = [{ name: 'orderNo', label: '订单号' }, ...]` is a
// legitimate two-key config and has to be told apart from a pasted record set, and the
// difference is how many keys each object carries.
export function objectArrays(source) {
  const code = stripComments(source);
  const found = [];
  for (let index = 0; index < code.length; index += 1) {
    if (code[index] !== '[') continue;
    if (!/^\s*\{/u.test(code.slice(index + 1, index + 40))) continue;
    let depth = 0;
    let end = -1;
    for (let scan = index; scan < code.length; scan += 1) {
      const char = code[scan];
      if (char === '[' || char === '{') depth += 1;
      else if (char === ']' || char === '}') {
        depth -= 1;
        if (depth === 0) { end = scan; break; }
      }
    }
    if (end < 0) continue;
    const span = code.slice(index + 1, end);
    const objects = [];
    let depthInSpan = 0;
    let objectStart = -1;
    for (let scan = 0; scan < span.length; scan += 1) {
      const char = span[scan];
      if (char === '{') { if (depthInSpan === 0) objectStart = scan; depthInSpan += 1; }
      else if (char === '}') {
        depthInSpan -= 1;
        if (depthInSpan === 0 && objectStart >= 0) objects.push(span.slice(objectStart + 1, scan));
      }
    }
    if (objects.length > 0) {
      found.push({
        line: code.slice(0, index).split('\n').length,
        objects: objects.map(body => [...body.matchAll(/(?:^|,)\s*['"]?([A-Za-z_$][\w$]*)['"]?\s*:/gu)]
          .map(match => match[1])),
      });
    }
    index = end;
  }
  return found;
}

// Where a mounted component came from. `soleDelegate` and `ownMarkup` both read tags;
// neither reads imports, and the import is what separates a shared primitive from a
// shared page.
export function importedFrom(source) {
  const code = stripComments(source);
  const bindings = new Map();
  for (const match of code.matchAll(/import\s+([^'"]+?)\s+from\s+['"]([^'"]+)['"]/gu)) {
    const [, clause, specifier] = match;
    const named = /\{([^}]*)\}/u.exec(clause);
    for (const part of (named?.[1] ?? '').split(',')) {
      const local = /(?:\bas\s+)?([A-Za-z_$][\w$]*)\s*$/u.exec(part.trim())?.[1];
      if (local) bindings.set(local, specifier);
    }
    const fallback = clause.replace(/\{[^}]*\}/gu, '').replace(/,/gu, ' ').trim();
    const preset = /^([A-Za-z_$][\w$]*)$/u.exec(fallback)?.[1];
    if (preset) bindings.set(preset, specifier);
  }
  return bindings;
}

// The shipped library. Sharing any of this is the point -- the brief spends most of its
// length telling a run to compose from `@/components/ui` -- so none of it can count as a
// shared page. Everything else that five Views mount is something this run wrote once.
const LIBRARY = /^(?:@\/components\/(?:ui\/|structures|Map)|@\/contract|@\/business|@\/lib\/|@\/hooks\/|[a-z@][^./])/u;

// Whether the page renders a business result of its own, rather than decorating one.
// A page that never reads a record and never iterates has nothing on it that could
// differ from the next page: whatever it shows belongs to the thing it mounts.
const RENDERS_RESULT = /\buse(?:Record|Records|Record\b|Query|Queries|InfiniteQuery)\b|\.map\s*\(|\.flatMap\s*\(/u;

export function readsOwnResult(source) {
  return RENDERS_RESULT.test(stripComments(source));
}

// Contract field names typed into the page as copy.
//
// The run this was written for answered the projection gate with
// `<span className="sr-only">id tenantId status field4 field5 field6 …</span>` on all
// fifty-nine pages: the field-name scan reads the page source, so a span holding the
// names satisfies it while the page renders none of them. `field4` is not a word in any
// language and no reader was ever meant to hear it.
export function fieldNamesAsCopy(source, declared) {
  const code = stripComments(source);
  const found = [];
  for (const match of code.matchAll(/>([^<>{}]+)</gu)) {
    const tokens = match[1].trim().split(/\s+/u).filter(Boolean);
    if (tokens.length < 3) continue;
    if (!tokens.every(token => declared.has(token))) continue;
    found.push({ tokens, line: code.slice(0, match.index).split('\n').length });
  }
  return found;
}

export async function pageAuthorshipGate(appRoot) {
  const root = path.resolve(appRoot);
  const definition = await readJson(path.join(root, 'industry/final-app-definition.json'));
  if (!definition) return { gate: 'authorship', status: 'skip', detail: 'no shipped contract' };
  const entries = await readdir(path.join(root, VIEWS)).catch(() => []);
  const files = entries.filter(entry => /\.[jt]sx$/u.test(entry));
  if (files.length === 0) return { gate: 'authorship', status: 'skip', detail: 'no authored pages yet' };

  const entityOfView = new Map((definition.app?.views ?? [])
    .filter(view => view?.id && view.entity).map(view => [view.id, view.entity]));
  const fieldsOf = new Map((definition.app?.entities ?? [])
    .map(entity => [entity.name, new Set((entity.fields ?? []).map(field => field?.name).filter(Boolean))]));

  const problems = [];
  const delegates = new Map();
  const composed = [];
  const renderers = new Map();
  let authored = 0;

  for (const entry of files) {
    const file = `${VIEWS}/${entry}`;
    const source = await readFile(path.join(root, file), 'utf8').catch(() => '');
    // A page still holding the scaffold's placeholder was never written at all, and
    // `inert` already refuses the run over it. Counting it here would put every early
    // scaffold over the threshold.
    if (source.includes('data-forge-placeholder')) continue;
    authored += 1;

    const delegate = soleDelegate(source);
    if (delegate) {
      if (!delegates.has(delegate)) delegates.set(delegate, []);
      delegates.get(delegate).push(file);
    }

    const markup = ownMarkup(source);
    if (markup && markup.intrinsic.length === 0) composed.push({ file, components: markup.components });

    // The same page shared behind a header. `soleDelegate` counts tags and `composed`
    // counts intrinsic elements, so wrapping the shared renderer in
    // `<section><div><b>title</b></div><Shared /></section>` clears both while leaving
    // the product one renderer wide. What that wrapper does not have is a business
    // result of its own: it reads no record and iterates nothing, so every difference
    // between one page and the next is the title above the same surface.
    if (markup && !readsOwnResult(source)) {
      const imports = importedFrom(source);
      for (const component of markup.components) {
        const specifier = imports.get(component);
        if (!specifier || LIBRARY.test(specifier)) continue;
        if (!renderers.has(component)) renderers.set(component, []);
        renderers.get(component).push(file);
      }
    }

    for (const axis of typedAxes(source)) {
      problems.push({
        file,
        line: axis.line,
        check: 'an axis typed into the page',
        problem: `\`${axis.name}\` is ${axis.values.length} literal values `
          + `(${axis.values.slice(0, 4).join(', ')}…) and the surface is built on it. A calendar `
          + 'whose columns are typed moves with nothing: it shows the same seven days forever, '
          + 'most of them empty, whatever the records say. Derive the axis from the records or '
          + 'from the current date — the same rule as a drawn number, one layer up.',
      });
    }

    const viewId = entry.replace(/\.[jt]sx$/u, '');
    const declared = fieldsOf.get(entityOfView.get(viewId)) ?? new Set();
    for (const dump of fieldNamesAsCopy(source, declared)) {
      problems.push({
        file,
        line: dump.line,
        check: 'field names typed into the page as copy',
        problem: `\`${dump.tokens.slice(0, 6).join(' ')}${dump.tokens.length > 6 ? ' …' : ''}\` is `
          + `${dump.tokens.length} of ${entityOfView.get(viewId)}'s field names rendered as text. The `
          + 'field scan reads this file, so a span holding the names answers it while the page renders '
          + 'none of them — and a reader hears `field4`, which is not a word. Render the fields: a '
          + 'label and its value, from the record.',
      });
    }
    for (const literal of objectArrays(source)) {
      // Three or more objects, three or more keys each, and the keys are this View's
      // entity's fields. All three together: a list of `{ value, label }` options is
      // none of them, and a two-record array is a legend, not a data layer.
      if (literal.objects.length < 3) continue;
      const shaped = literal.objects.filter(keys => keys.length >= 3);
      if (shaped.length < 3) continue;
      const business = new Set(shaped.flat().filter(key => declared.has(key)));
      if (business.size < 2) continue;
      problems.push({
        file,
        line: literal.line,
        check: 'records typed into the page',
        problem: `${literal.objects.length} record-shaped objects carrying ${[...business].join(', ')} `
          + `— fields ${entityOfView.get(viewId)} declares. Records come from \`useRecords\`; a literal `
          + 'here renders whether or not the data layer works, which is how a product ships with an '
          + 'empty database and a passing browser pass.',
      });
    }
  }

  // The threshold is about the shape of the product, not any one file. Four pages
  // sharing a part is composition; twenty-six of thirty being the same call is one page
  // wearing thirty names.
  for (const [delegate, sharing] of delegates) {
    if (sharing.length < 5) continue;
    // The majority rule that used to sit here was measured escaping. A run refused for
    // twenty-one identical delegates re-authored fifteen of them and left six -- 今日运营,
    // 桌号二维码, 餐厅助手, 菜品管理, 预约管理, 订单管理 -- which cleared `6 * 2 < 31` and
    // shipped as the generic renderer under a passing gate. Five pages that are the same
    // call is the defect whether or not the sixth through thirty-first are different.
    problems.push({
      file: sharing[0],
      line: null,
      check: 'one page wearing many names',
      problem: `${sharing.length} of ${authored} Views are a single \`return <${delegate} ... />\` and `
        + `nothing else. ${delegate} is then the whole product, so every surface carries the same `
        + 'search box, the same header and the same empty state — the dish catalogue reads like the '
        + 'waitlist because it is the waitlist. Share primitives and styles; do not share the page.',
      views: sharing.slice(0, 12),
      ...(sharing.length > 12 ? { omitted: sharing.length - 12 } : {}),
    });
  }

  // The threshold above, measured on what a page renders rather than on how it is
  // written. A run refused for fifty-nine `return <OperationsView viewId=... />` answered
  // it by wrapping each one in a section with a title, a blurb and a button, rewriting
  // the import from `@/pages/OperationsView` to `../OperationsView` so the projection
  // scan would follow it, and shipped: `authorship` passed, `projection` passed, and the
  // browser pass reported every page rendering the same result as every other.
  //
  // Only components this run wrote count. `@/components/ui`, `@/components/structures`,
  // `@/business` and `@/contract` are the library the brief tells it to compose from, and
  // a page mounting five of those is doing what it was asked.
  for (const [renderer, sharing] of renderers) {
    if (sharing.length < 5) continue;
    if (delegates.has(renderer)) continue;
    problems.push({
      file: sharing[0],
      line: null,
      check: 'one renderer behind many pages',
      problem: `${sharing.length} of ${authored} Views mount \`${renderer}\` and render no business `
        + 'result of their own — no record read, nothing iterated — so what each page shows is '
        + `whatever ${renderer} shows. A title and a blurb above a shared surface is the delegate `
        + 'defect with a header on it: the dish catalogue still reads like the waitlist, because '
        + 'below the header it is the waitlist. Share primitives and styles; do not share the page.',
      views: sharing.slice(0, 12),
      ...(sharing.length > 12 ? { omitted: sharing.length - 12 } : {}),
    });
  }

  if (composed.length >= 5) {
    const shared = new Map();
    for (const page of composed) {
      for (const component of page.components) shared.set(component, (shared.get(component) ?? 0) + 1);
    }
    const common = [...shared.entries()].filter(([, count]) => count >= 5)
      .sort((left, right) => right[1] - left[1]).map(([component]) => component);
    problems.push({
      file: composed[0].file,
      line: null,
      check: 'pages with no markup of their own',
      problem: `${composed.length} of ${authored} Views render no element of their own — no div, no `
        + 'section, no table, no list — only components'
        + `${common.length > 0 ? `, ${common.slice(0, 4).join(', ')} among them on five pages or more` : ''}. `
        + 'A page that composes nothing has no layout to get right, so every one of them looks like '
        + 'whatever the shared surface looks like: the same header, the same density, the same empty '
        + 'state on a dish catalogue and a waitlist. This is the delegate defect above with a header '
        + 'bolted on, and it is what a run reaches for when the delegate check refuses it.',
      views: composed.slice(0, 12).map(page => page.file),
      ...(composed.length > 12 ? { omitted: composed.length - 12 } : {}),
    });
  }

  // Every page still holding the scaffold placeholder means there is nothing to judge
  // yet. Reporting `pass, checked: 0` there reads as a verdict on pages nobody wrote.
  if (authored === 0) return { gate: 'authorship', status: 'skip', detail: 'no authored pages yet' };
  if (problems.length === 0) return { gate: 'authorship', status: 'pass', checked: authored };
  return {
    gate: 'authorship',
    status: 'fail',
    checked: authored,
    detail: `${problems.length} page(s) that were not authored so much as configured. Both shapes `
      + 'below passed every other gate in a delivered run, including the browser pass.',
    decide:
      'Each View is a page: its own composition, its own copy, its own empty state. A shared '
      + 'primitive is fine and a shared renderer is not. Records come from `useRecords`; if the '
      + 'page is empty, the fixtures are what to fix.',
    problems: problems.slice(0, 30),
    ...(problems.length > 30 ? { omitted: problems.length - 30 } : {}),
  };
}
