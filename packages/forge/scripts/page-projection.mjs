// What the browser pass will say about a page, asked of the page's source.
//
// Three of the failure categories a real run spends its repair rounds on are decided
// by the contract and the file, and nothing about them needs a browser:
//
//   `<view> has unexpected visible fields:月份,在职人数,饮料总价,...`
//   `<view>:missing update fields:month,beverageTotal,...`
//   `<view>:missing create entry`
//
// A measured run hit all three on all twelve of its pages, and found out 49 minutes
// in, after a 60-second browser pass over an app that had already typechecked and
// built. Every page then had to be reopened and patched -- the last 30 minutes of an
// 85-minute run, and it had not converged when the run ended. The information was on
// disk before the first page was written.
//
// The rules are not restated here. `projectedColumns`, `requiresUpdateFormProjection`
// and `contractFieldIsReadOnly` are imported from the modules the browser pass itself
// calls, so this gate cannot come to a different answer than the pass it is trying to
// pre-empt -- the failure mode of every static mirror of a runtime check.
//
// Where it cannot be exact it stays quiet. A name assembled at runtime is invisible to
// a file read, so every check here is one-directional: it reports a token that is
// *absent* from the source, or a header whose literal text matches nothing declared.
// A page that computes its columns reports nothing and is checked by the browser pass
// as before. False negatives are the price; a gate that fails a correct page is how a
// gate gets disabled.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

// `<TH ...>text</TH>`, `<th ...>text</th>`. The closing tag is matched so the text is
// the header's own, and the body is rejected if it holds an element or an expression:
// `<TH>{col.label}</TH>` is a computed header and this file cannot read it.
const HEADER = /<(TH|th)(\s[^>]*?)?>([^<>{}]*)<\/\1>/gsu;

// The browser pass excludes these from the comparison by the same list. A row-number
// or actions heading is chrome, not a business field.
const SYSTEM_COLUMN_LABEL = /^(?:#|actions?|operations?|select|row|序号|操作|选择)$/iu;

// A header carrying its field name declares which column it is, and the pass reads the
// attribute rather than the text. Both are checked, against the same declared set.
const HEADER_FIELD = /\bdata-(?:column|field-name)\s*=\s*["']([^"']+)["']/u;

// A heading the pass skips entirely: the author marked it as chrome.
const HEADER_ROLE = /\bdata-column-role\s*=/u;

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

// The tokens a declared column can legitimately appear as: its field name, and the
// labels the contract gives it. Lowercased, because the pass compares that way.
function columnTokens(view, entity, columns) {
  const fields = Array.isArray(entity?.fields) ? entity.fields : [];
  return columns.map(name => {
    const declared = fields.find(field => (field?.name ?? field?.id ?? field?.key) === name);
    return [...new Set([name, declared?.label, declared?.title]
      .filter(Boolean)
      .map(value => String(value).toLocaleLowerCase()))];
  });
}

// The same containment test the pass applies to a rendered column label, so a header
// reading `总价 (元)` still matches a column labelled `总价`.
function matchesToken(label, tokens) {
  const normalized = String(label).toLocaleLowerCase();
  return tokens.some(token => normalized === token
    || normalized.includes(token)
    || token.includes(normalized));
}

export function headersIn(source) {
  const code = stripComments(source);
  const headers = [];
  for (const match of code.matchAll(HEADER)) {
    const [, , attributes = '', text = ''] = match;
    if (HEADER_ROLE.test(attributes)) continue;
    const label = text.trim().replace(/\s+/gu, ' ');
    const field = attributes.match(HEADER_FIELD)?.[1] ?? null;
    if (!field && label.length === 0) continue;
    headers.push({ field, label, line: lineOf(code, match.index) });
  }
  return headers;
}

// Whether a form field name could reach the DOM from this file at all. `data-qa-field`
// and `name` are what the pass reads off a control; `EntityForm` writes both from the
// `name` of each entry in the `fields` it is given. So the question a file read can
// answer is the weak one -- does this string appear anywhere as a field name -- and a
// `no` is conclusive: nothing can render `data-qa-field="month"` from a file in which
// `month` never occurs.
const FIELD_NAME_USES = [
  /\bname\s*:\s*['"]([^'"]+)['"]/gu,
  /\bdata-qa-field\s*=\s*["']([^"']+)["']/gu,
  /\bname\s*=\s*["']([^"']+)["']/gu,
  /\bfieldProps\(\s*['"]([^'"]+)['"]/gu,
  /\bdata-field-name\s*=\s*["']([^"']+)["']/gu,
];

export function fieldNameTokensIn(source) {
  const code = stripComments(source);
  const names = new Set();
  for (const pattern of FIELD_NAME_USES) {
    for (const match of code.matchAll(pattern)) names.add(match[1]);
  }
  return names;
}

// A page that spreads the contract's own field list -- `fields={entityFields(Contract)}`
// or `{...FORM_FIELDS}` from an imported module -- names nothing this file can read,
// and every expected field would report as missing. One indirection is enough to make
// the whole form unreadable, so the form check stands down for that page rather than
// reporting a dozen fields it cannot see.
const FORM_FIELDS_COMPUTED = [
  /\bentityFields\s*\(/u,
  /\bfields\s*=\s*\{\s*[A-Za-z_$][\w$]*\s*\}/u,
  /\bfields\s*=\s*\{\s*\.\.\./u,
  // The function that computes them. `form-sections.ts` derives the projection from the
  // contract, so a page that calls it has the fields at render time and their names are not
  // tokens in this file.
  //
  // `view={…}` was in this list for one round and is deliberately not: it was calibrated
  // against a `<RecordFormDialog view={view} …>` written from memory, and the component
  // takes no `view` at all — the renderer passes `fields={fields}`, which the rule above
  // already matches. A rule that exempts a prop nothing passes exempts every page that
  // happens to name a variable `view`, and buys nothing for the shape it was added for.
  /\bformFieldsFor\s*\(/u,
];

// `create` needs an entry point the pass can click: a marked command, or a button
// whose text reads like one. Absence of all of them is `missing create entry`.
const CREATE_ENTRY = [
  /\bdata-business-action\s*=\s*["'](?:create|add|submit)["']/u,
  /\bdata-business-capability\s*=\s*["'][^"']*(?:create|add)[^"']*["']/u,
  /\bdata-view\s*=\s*["']EntityForm["']/u,
  /\bmode\s*=\s*["']create["']/u,
  /(?:create|新增|新建|添加|录入)/iu,
];

// The other half of a management surface, and the half no gate ever asked about.
//
// A View declaring `delete` says this actor may remove these records; `useRemoveRecord`
// is in `@/business` and the server implements it. Read the same one-directional way as
// `CREATE_ENTRY` -- the widest of these is a bare word anywhere in the file -- because
// the point is to catch a page that offers no removal at all, not to police how one is
// spelled. A row menu whose item reads 删除 satisfies it, and so does an `AlertDialog`
// behind one.
const DELETE_CONTROL = [
  /\bdata-business-action\s*=\s*["'](?:delete|remove|archive)["']/u,
  /\bdata-business-capability\s*=\s*["'][^"']*(?:delete|remove)[^"']*["']/u,
  /\buseRemoveRecord\s*\(/u,
  /(?:delete|remove|删除|移除|作废|下架)/iu,
];

// A create form on a list page opens over the page, not inside it.
//
// The browser pass reports this as `create-form-not-in-an-overlay`, and it is the
// complaint that arrives most often in words rather than as a gate: 新建要弹出组件，
// 非得给我塞到当前页面里. Left to the author, the cheapest thing to write is
// `{showForm && <EntityForm mode="create"/>}` under the table, and that is what keeps
// shipping -- eight blank fields wedged between the header and the records.
//
// Read one-directionally, like every other check in this file: the page renders a
// create-mode form and holds *no* overlay component at all. A page that opens a
// `Dialog` and puts the form somewhere else is invisible here and is the browser pass's
// to catch.
const CREATE_FORM_RENDERED = [
  /\bdata-mode\s*=\s*["']create["']/u,
  /\bmode\s*=\s*\{?\s*["']create["']\s*\}?/u,
];

// The same form, opened from a row instead of from the toolbar.
//
// The overlay rule below was written for `create` and matched on `data-mode="create"`
// alone, so an edit form rendered inline was invisible to it — and `update` is the worse
// half of the defect, not the lesser one. A delivered dish catalogue put `编辑桂花酒酿奶冻`
// under the table: the row that was clicked sits at the top of the screen and the form for
// it opens below every remaining row, so the click appears to do nothing and the record
// being edited is off-screen from the field being typed into. Nothing caught it: the static
// rule only knew `create`, and the browser pass reports `create-form-not-in-an-overlay` and
// has no `update` counterpart either.
const UPDATE_FORM_RENDERED = [
  /\bdata-mode\s*=\s*["'](?:update|edit)["']/u,
  /\bmode\s*=\s*\{?\s*["'](?:update|edit)["']\s*\}?/u,
];

const OVERLAY_COMPONENT = [
  /<\/?(?:Dialog|Sheet|Drawer|AlertDialog|ManusDialog|Modal)\b/u,
  // A component whose name ends in one of them. `RecordFormDialog` is this template's own
  // create/update overlay — it renders `Dialog`/`DialogContent` itself — and matched none
  // of the patterns here, so every authored page that opened the shipped dialog was told
  // its form was not in an overlay and asked to wrap it in a second one. Element-scoped so
  // it reads a rendered component and not a `showDialog` state variable.
  /<\/?[A-Z]\w*(?:Dialog|Sheet|Drawer|Modal)\b/u,
  /\bDialogContent\b|\bSheetContent\b|\bDrawerContent\b/u,
  /\brole\s*=\s*["'](?:dialog|alertdialog)["']/u,
  /\bdata-overlay-surface\s*=/u,
];

// The page's own relative imports, one level deep, concatenated. Bare specifiers are
// packages and `@/` is the app's runtime, which this gate is not asking about.
const RELATIVE_IMPORT = /\bfrom\s+['"](\.[^'"]*)['"]/gu;
// The same import written the way this template actually writes it.
//
// `localPartSources` exists because a page that composes a local part keeps its form and
// its markers in that part, and reading only the page reports all of them missing. It
// matched relative specifiers only — and no page in this template writes one. Every
// generated file and every hand-authored replacement uses the `@/` alias, so the
// mechanism was correct and unreachable.
//
// Measured on a delivered run: `pages/views/plate-search.tsx` became
// `return <PlateSearchConsole />` importing `@/pages/PlateSearchConsole`, and this gate
// read three lines. It reported all fourteen of the entity's fields as absent, plus a
// missing create entry, a missing delete control and a missing empty state — every one of
// them present in the file next door. The run patched that file three times, re-verified,
// got the identical four findings, and finally reverted the page to the generated
// pass-through to make them stop. Nine minutes, and the product it shipped had the guards
// nowhere.
const ALIAS_IMPORT = /\bfrom\s+['"](@\/[^'"]*)['"]/gu;
// What an alias import must not drag in. These are the generated layer — the business
// hooks, the shared structures, the primitives, the contract — and following them would
// paste ~1,600 lines of somebody else's markers into every page's source, which does not
// make a page correct, it makes this gate silent. A denylist rather than an allowlist for
// the reason the scaffold result gives for its own: a new author-owned directory should
// be followed on its own, and a new generated one is a line added here.
const GENERATED_LAYER = /^@\/(?:business|view-renderer|contract|lib|hooks|contexts|_core|components\/(?:structures|ui)\/)/u;

// Exported because `inert-controls` needs the same one level of following: a handler
// named `handleCandle` and imported from `./tribute-actions` is not visible in the page
// that renders the button, and a check that stops at the file boundary reports the page
// as fine.
export async function localPartSources(root, file, source) {
  const dir = path.dirname(path.join(root, file));
  const clientRoot = path.join(root, 'client/src');
  const specifiers = [
    ...[...source.matchAll(RELATIVE_IMPORT)].map(match => path.resolve(dir, match[1])),
    ...[...source.matchAll(ALIAS_IMPORT)]
      .filter(match => !GENERATED_LAYER.test(match[1]))
      .map(match => path.join(clientRoot, match[1].slice(2))),
  ];
  const seen = new Set();
  let joined = '';
  for (const base of specifiers) {
    for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const candidate = base + extension;
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      const part = await readFile(candidate, 'utf8').catch(() => null);
      if (part === null) continue;
      joined += `\n${part}`;
      break;
    }
  }
  return joined;
}

// The file the *route* renders, which is not always the file named after the View.
//
// This gate built `client/src/pages/views/<id>.tsx` and read that, which is where the
// compiler puts a page and where it stays for every generated product. It is not where
// a page has to stay. A measured run authored `pages/PlateSearchConsole.tsx`, pointed
// `App.tsx`'s own `<Route path="/plate-search">` at it, and then -- to clear the four
// findings this gate had raised against the authored page -- reverted
// `pages/views/plate-search.tsx` to the generated three-line pass-through. Every check
// here then read a file the product no longer renders: the gate went green, the waiver
// came back, `capabilities.unguarded` went from warn to pass, and the page a visitor
// actually opens had none of the guards either one of them is about.
//
// So the route is asked first. `App.tsx` is generated and its route table is a literal
// -- `<Route path="/x" component={Name} />` -- and `Name` is imported at the top of the
// same file, so both halves are a file read rather than an inference. Anything this
// cannot resolve exactly (a computed path, a route built in a loop, an import this does
// not find) falls back to the View's own page file, which is where it looked before and
// is right for every product nobody has rerouted.
export async function routedPageFile(root, view, { readSource } = {}) {
  const fallback = `client/src/pages/views/${view.id}.tsx`;
  const read = readSource ?? (relative =>
    readFile(path.join(root, relative), 'utf8').catch(() => null));
  const shell = await read('client/src/App.tsx');
  if (shell === null) return fallback;
  const routePath = typeof view.path === 'string' && view.path.startsWith('/')
    ? view.path
    : `/${view.id}`;
  // The component this path is routed to. Both spellings the shell writes are matched:
  // `component={Name}` and a child element `<Name />`.
  const route = new RegExp(
    `<Route\\s+path=(?:"|')${escapeForRegex(routePath)}(?:"|')\\s*`
      + `(?:component=\\{(\\w+)\\}\\s*/?>|>\\s*<(\\w+)\\s*/?>)`,
    'u',
  );
  const matched = stripComments(shell).match(route);
  const component = matched?.[1] ?? matched?.[2];
  if (!component) return fallback;
  // Where that component comes from. A default import of an alias path (`@/pages/...`)
  // or a relative one; the alias is `client/src`, which `vite.config.ts` and
  // `tsconfig.json` both declare and every generated page already uses.
  const imported = stripComments(shell).match(
    new RegExp(`\\bimport\\s+${component}\\s+from\\s+['"]([^'"]+)['"]`, 'u'),
  );
  const specifier = imported?.[1];
  if (!specifier) return fallback;
  const base = specifier.startsWith('@/')
    ? path.posix.join('client/src', specifier.slice(2))
    : specifier.startsWith('.')
      ? path.posix.normalize(path.posix.join('client/src', specifier))
      : null;
  if (base === null) return fallback;
  for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const candidate = `${base}${extension}`;
    if (await read(candidate) !== null) return candidate;
  }
  return fallback;
}

function escapeForRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function pageProjectionProblems({ view, entity, form, source, file }) {
  const problems = [];
  const code = stripComments(source);

  // Columns. Only an `EntityList` is held to an exact projection -- the same condition
  // the pass sets on `exactFieldProjection`.
  if (view?.type === 'EntityList') {
    const columns = view.__projectedColumns ?? [];
    // No declared columns is not "no opinion" -- it is a contract no page satisfies,
    // and `contract-defects` blocks on it by name. Nothing to say about the page.
    if (columns.length > 0) {
      const tokens = columnTokens(view, entity, columns);
      const headers = headersIn(source);
      const declared = new Set(columns);
      const seen = new Set();
      for (const header of headers) {
        if (header.field) {
          if (declared.has(header.field)) { seen.add(header.field); continue; }
          problems.push({
            file,
            line: header.line,
            check: 'unexpected visible fields',
            problem: `column \`${header.field}\` is not one of ${view.id}'s declared columns `
              + `(${columns.join(', ')})`,
          });
          continue;
        }
        if (SYSTEM_COLUMN_LABEL.test(header.label)) continue;
        const index = tokens.findIndex(group => matchesToken(header.label, group));
        if (index >= 0) { seen.add(columns[index]); continue; }
        problems.push({
          file,
          line: header.line,
          check: 'unexpected visible fields',
          problem: `header \`${header.label}\` matches none of ${view.id}'s declared columns `
            + `(${columns.join(', ')}); the browser pass fails a column it did not expect as `
            + 'loudly as one that is missing. A header written in the product\'s language '
            + 'rather than the contract\'s is not the failure here: put '
            + '`data-column="<field>"` on the `th` and the text is not read at all. A '
            + 'row-actions heading takes `data-column-role="actions"` and may then say '
            + '`Ações`; without it only the English and Chinese words count as chrome.',
        });
      }
      // The other direction, and only when the headers were readable at all: a page
      // whose every header is computed reports none, and saying every column is missing
      // would be the false positive this file exists to avoid.
      if (headers.length > 0) {
        const lowered = code.toLocaleLowerCase();
        const missing = columns.filter((name, index) => !seen.has(name)
          // Its own tokens, not the flattened set: asking whether *any* column's label
          // occurs anywhere in the file is a test every page passes.
          && !tokens[index].some(token => lowered.includes(token)));
        if (missing.length > 0) {
          problems.push({
            file,
            line: null,
            check: 'did not render declared field',
            problem: `${view.id} declares ${missing.join(', ')}, and neither the column name nor `
              + 'its label occurs in this file. A translated header counts once it carries '
              + '`data-column="<field>"`',
          });
        }
      }
    }
  }

  // A list with no empty state.
  //
  // The screen a new product shows most and designs least: `forge fixtures` seeds a few
  // records, every page is built against those, and the first filter that matches nothing
  // renders a table head over white space. The collector already reads `[data-empty-state]`
  // -- it is part of the domain-result fingerprint -- but it only *observes* one, so a
  // product that has never had an empty list ships without ever being asked.
  //
  // Held to the marker, not to what is inside it: whether the empty state is drawn or
  // typed is a design judgement this file cannot make, and `references/design-pass.md`
  // makes it. One-directional like the rest: the page and its own parts carry no
  // `data-empty-state` at all.
  if (view?.type === 'EntityList' && !/\bdata-empty-state\b/u.test(code)) {
    problems.push({
      file,
      line: null,
      check: 'missing empty state',
      problem: `${view.id} lists records and renders no \`data-empty-state\`. A filter that `
        + 'matches nothing, a tenant with no rows yet, a first run before any record exists — '
        + 'all of them land on this page, and a table head over white space is what they get. '
        + 'Mark the region so the browser pass can see it, and draw it rather than typing it: '
        + 'the empty state is the most-seen and least-designed screen in a new product',
    });
  }

  // A View the pack says shows a chart, and a page that draws none.
  //
  // `charts` is declared on 105 Views in the catalogue -- an id, a type, a title, the
  // entity it reads and the aggregate it is -- and the browser pass checks it only where
  // `type === 'ChartView'`, which is 58 of them. The other 47 are Dashboards, and a
  // Dashboard's declared donuts were checked by nothing at all. A delivered banquet
  // back-office shipped a Dashboard declaring two of them with no chart on the page and
  // four invented KPI tiles above it.
  //
  // Read one-directionally like the rest of this file: the page and its own parts hold no
  // `data-chart-type` at all. A page that renders a chart through an indirection this
  // cannot see is the browser pass's to judge.
  if ((view?.charts ?? []).length > 0 && !/\bdata-chart-type\s*=/u.test(code)) {
    problems.push({
      file,
      line: null,
      check: 'missing-visible-chart',
      problem: `${view.id} declares ${view.charts.length} chart(s) — `
        + `${view.charts.map(chart => `${chart.chartType ?? '?'} ${chart.title ?? chart.id}`).join(', ')} — `
        + 'and this page renders no `data-chart-type`. The markers are what the browser pass '
        + 'sees a chart by: `data-chart-type`, `data-chart-point-count` greater than zero, and '
        + '`data-chart-invalid-count="0"`. `recharts` is already in the app; the numbers come '
        + 'from the entity and aggregate the contract declares, not from a literal',
    });
  }

  // The mutation forms' field projection. `expected.fields` on the pass is exactly this
  // filter, and a name absent from the file cannot reach the DOM. Create and update
  // project the identical set -- the pass reads `missing create fields` and
  // `missing update fields` off the same list -- so one absence is reported under
  // whichever of the two the View declares, and under `create` when it declares both:
  // the same edit closes them, and naming it twice would double the plan.
  const projects = (view.__hasCreate && 'create') || (view.__requiresUpdateForm && 'update') || null;
  if (projects && !FORM_FIELDS_COMPUTED.some(pattern => pattern.test(code))) {
    const present = fieldNameTokensIn(source);
    const missing = (view.__mutationFields ?? []).filter(name => !present.has(name));
    if (missing.length > 0) {
      problems.push({
        file,
        line: null,
        check: `missing ${projects} fields`,
        problem: `${view.id}'s ${projects} form has to project ${(view.__mutationFields ?? []).length} `
          + `field(s); ${missing.join(', ')} appear nowhere in this file`
          + (view.__hasCreate && view.__requiresUpdateForm
            ? '. The update form projects the same set, and the pass reports it separately'
            : ''),
      });
    }
  }

  if (view.__hasCreate && !CREATE_ENTRY.some(pattern => pattern.test(code))) {
    problems.push({
      file,
      line: null,
      check: 'missing create entry',
      problem: `${view.id} declares \`create\` and this file has no control the browser pass can `
        + 'find: no `data-business-action="create"`, no create-mode `EntityForm`, and no button '
        + 'whose text reads as one',
    });
  }

  if (view.__hasDelete && !DELETE_CONTROL.some(pattern => pattern.test(code))) {
    problems.push({
      file,
      line: null,
      check: 'missing delete control',
      problem: `${view.id} declares \`delete\` and this file offers no way to remove a record: no `
        + '`data-business-action="delete"`, no `useRemoveRecord`, and no control whose text reads '
        + 'as one. The roles grant it and the server implements it, so the page is the only place '
        + 'it is missing',
    });
  }

  // And where that form opens, on a View whose job is showing records. `EntityList` is
  // the type the pass measures the same way -- a dedicated create page has no list to
  // cover and keeps its form on the route.
  if (view.type === 'EntityList' && !OVERLAY_COMPONENT.some(pattern => pattern.test(code))) {
    const inline = [
      view.__hasCreate && CREATE_FORM_RENDERED.some(pattern => pattern.test(code)) ? 'create' : null,
      view.__requiresUpdateForm && UPDATE_FORM_RENDERED.some(pattern => pattern.test(code))
        ? 'update' : null,
    ].filter(Boolean);
    if (inline.length > 0) {
      const both = inline.length === 2;
      problems.push({
        file,
        line: null,
        check: `${inline.join(' and ')} form${both ? 's' : ''} not in an overlay`,
        problem: `${view.id} lists records and renders its ${inline.join(' and ')} `
          + `form${both ? 's' : ''} inside the page`
          + (inline.includes('update')
            ? ', so clicking 编辑 on a row opens the form below every remaining row: the click '
              + 'reads as doing nothing, and the record being edited is off-screen from the '
              + 'fields being typed into'
            : ', so opening it pushes the records down behind a blank form')
          + '. Wrap it in `Dialog`/`DialogContent`, `Sheet`/`SheetContent` or '
          + '`Drawer`/`DrawerContent` from `components/ui`, keep `data-view="EntityForm"` and '
          + `\`data-mode="${inline[0]}"\` on the form inside, and keep the control that opens it `
          + 'where it is — a row action stays on the row and a toolbar entry stays in the '
          + 'toolbar; what changes is where the form appears, not what opens it'
          + (inline.includes('create')
            ? '. The browser pass reports the create half as `create-form-not-in-an-overlay`'
            : '. The browser pass has no check for the update half, which is why this one is '
              + 'read from the source')
          + '.',
      });
    }
  }

  return problems;
}

export async function pageProjectionGate(appRoot) {
  const root = path.resolve(appRoot);
  const [definition, projection] = await Promise.all([
    readJson(path.join(root, 'industry/final-app-definition.json')),
    readJson(path.join(root, 'industry/surface-projection.json')),
  ]);
  if (!definition) return { gate: 'projection', status: 'skip', detail: 'no shipped contract' };

  // Read from the shared scripts the browser pass itself runs, through the same
  // `assetPaths()` resolver every other forge stage uses.
  const { scripts } = await (await import('./lib/assets.mjs')).assetPaths();
  const [{ projectedColumns }, { requiresUpdateFormProjection, contractFieldIsReadOnly }] =
    await Promise.all([
      import(path.join(scripts, 'surface-projection.mjs')),
      import(path.join(scripts, 'browser-qa-collector.mjs')),
    ]);

  const app = definition.app ?? {};
  const entities = new Map((app.entities ?? []).map(entity => [entity.name, entity]));
  const formByEntity = new Map((app.views ?? [])
    .filter(view => view.type === 'EntityForm' && typeof view.entity === 'string')
    .map(view => [view.entity, view]));

  // The browser pass builds its destinations from `app.navigation`, not from every
  // declared View. A View nothing routes to is never visited and never reported, and a
  // gate that claims to say what the pass would say has to draw the same boundary.
  const routed = new Set((app.navigation ?? [])
    .map(item => item?.view ?? item?.viewId)
    .filter(Boolean));

  const problems = [];
  let checked = 0;
  for (const view of app.views ?? []) {
    if (!view?.id || !view.entity) continue;
    if (routed.size > 0 && !routed.has(view.id)) continue;
    const entity = entities.get(view.entity);
    if (!entity) continue;
    const file = await routedPageFile(root, view);
    const own = await readFile(path.join(root, file), 'utf8').catch(() => null);
    if (own === null) continue;
    // A page that composes a shared local part -- one `<OpsPage>` behind fifty list
    // Views -- keeps its form and its markers in that file, and this gate reads only
    // the page. It reported all fourteen fields of a form that renders correctly as
    // "appear nowhere in this file", on every page that shared the composition, and
    // the only way to satisfy it was to stop sharing. Follow the page's own relative
    // imports one level and read those too: still a source scan, and still local to
    // what this page is made of.
    const source = own + (await localPartSources(root, file, own));
    // A page still holding the scaffold's placeholder has not been authored, and the
    // `inert` gate already refuses the run over it. Asked of the page's own source and of
    // the attribute `open-shell.mjs` actually writes — `unrendered-media.mjs` asked the
    // word of the joined text instead, and a comment in an imported file that *mentions*
    // the marker turned that gate off for every page of every dajgo-nocode product.
    if (/data-forge-placeholder\s*=/u.test(own)) continue;
    checked += 1;

    const form = formByEntity.get(entity.name);
    const initialValues = form?.initialValues && typeof form.initialValues === 'object'
      ? form.initialValues
      : {};
    const explicitFields = Array.isArray(form?.fields) && form.fields.length > 0
      ? new Set(form.fields)
      : null;
    const actions = (view.actions ?? [])
      .map(action => (typeof action === 'string' ? action : action?.type ?? action?.id ?? action?.name))
      .filter(Boolean);

    problems.push(...pageProjectionProblems({
      view: {
        ...view,
        __projectedColumns: projectedColumns(view, projection),
        __requiresUpdateForm: requiresUpdateFormProjection({ view, entity, form }),
        __hasCreate: actions.some(action => /create|add|submit/iu.test(action)),
        __hasDelete: actions.some(action => /delete|remove|archive/iu.test(action)),
        __mutationFields: (entity.fields ?? [])
          .filter(field => field?.name
            && !contractFieldIsReadOnly(field)
            && !Object.hasOwn(initialValues, field.name)
            && (!explicitFields || explicitFields.has(field.name)))
          .map(field => field.name),
      },
      entity,
      form,
      source,
      file,
    }));
  }

  if (checked === 0) return { gate: 'projection', status: 'skip', detail: 'no authored pages yet' };
  if (problems.length === 0) return { gate: 'projection', status: 'pass', checked };
  return {
    gate: 'projection',
    status: 'fail',
    checked,
    detail: `${problems.length} projection defect(s) the browser pass would report, read from the `
      + 'contract and the page source. Each one costs a 60-second pass and a repair round to '
      + 'find any other way.',
    decide:
      'The declared columns are in `@/contract` under the View — render exactly those, no '
      + 'more. An update form projects every field the entity declares that the server does '
      + 'not own. A `create` action needs a control the pass can click, and on a list View '
      + 'that control opens a Dialog, Sheet or Drawer — never a form inside the page.',
    problems: problems.slice(0, 40),
    ...(problems.length > 40 ? { omitted: problems.length - 40 } : {}),
  };
}
