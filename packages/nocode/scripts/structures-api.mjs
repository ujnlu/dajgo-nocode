// What this renderer ships, as signatures, generated from the sources themselves.
//
// `forge/brief.md` is the one document SKILL.md tells a run to read whole instead of the
// source, and its *What the scaffold leaves you* section ends: "There is no `EmptyState`,
// `StatusBadge`, `Metric` or `LoadingBlock` here and no plan to add one — an empty state,
// a status pill and a KPI are compositions, and compositions are yours."
//
// True of dajgo-forge, whose template has no `components/structures` beyond six
// primitives. False of every app this skill produces: `empty-state.tsx`,
// `record-form-dialog.tsx`, `status-tone.tsx`, `load-failure.tsx`, `collection-summary.tsx`
// and two dozen others sit in the app while the brief says they do not exist. A run that
// believes it then has two options, and a measured run took both: hand-roll them — which
// is what earns `missing empty state` and `create form not in an overlay` — and read the
// sources, ~50k tokens of files whose own headers say "you almost certainly do not need to
// read it". Every later turn re-reads all of it, which is why a run gets slower the longer
// it goes rather than slower on any one step.
//
// The signatures are extracted rather than written. A hand-kept table is a second source
// of truth for a prop list, and this file exists because the first one was wrong.
import path from 'node:path';
import { loadTypeScript } from './lib/tsx-ast.mjs';

// Modules whose exports are the renderer's internals rather than an author's building
// blocks: the per-kind surfaces `ViewRenderer` dispatches to (a page does not call
// `EntityListView`, it *is* one), and the tables the renderer reads. Everything else is
// listed. A denylist rather than an allowlist for the reason the scaffold result gives for
// its own: a structure added tomorrow shows up on its own, and one that should be hidden
// is a line added here.
const RENDERER_INTERNALS = new Set([
  // Tables and planners the renderer reads, not parts a page composes from.
  'icon-vocabulary', 'landing-plan', 'hero-record', 'month-scope', 'measure-additivity',
  'sidebar-nav',
]);

// The eleven surfaces `ViewRenderer` dispatches to were on the list above for one round,
// on the reasoning that "a page does not call `EntityListView`, it *is* one". That stopped
// being true in the same session: a page may hand its View to one of them and keep its own
// markup around it, and `capability-coverage.mjs` now reads that as the renderer's markup
// rather than as a hand-rolled page. Hiding them from the table would have left the one
// composition this flow blesses undocumented in the one document it tells a run to read.

function membersOf(type, ts) {
  return type.members
    .map(member => `${member.name?.getText?.() ?? ''}${member.questionToken ? '?' : ''}`)
    .filter(Boolean)
    .join(' ');
}

/**
 * `{ a, b }: { a: X; b?: Y }` -> `a b?` — the prop names, in declaration order.
 *
 * A named type is followed one step, in the same file. `RecordFormDialog` declares
 * `RecordFormDialogProps` beside itself, and it is the component this table most has to be
 * right about: it is the create/update overlay every authored list needs, and the props
 * guessed at for it in this session were `view` and an `onSubmit` taking values — it takes
 * neither. Three typecheck rounds, on the exact question this table exists to answer.
 */
function propsOf(ts, node, sourceFile) {
  const parameter = node?.parameters?.[0];
  const type = parameter?.type;
  if (!type) return parameter ? '…' : '';
  if (ts.isTypeLiteralNode(type)) return membersOf(type, ts);
  if (ts.isTypeReferenceNode(type)) {
    const name = type.typeName?.getText?.();
    const alias = sourceFile?.statements?.find(statement => ts.isTypeAliasDeclaration(statement)
      && statement.name?.getText?.() === name);
    if (alias && ts.isTypeLiteralNode(alias.type)) return membersOf(alias.type, ts);
  }
  return '…';
}

function functionLike(ts, declaration) {
  if (!declaration) return null;
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  const initializer = declaration.initializer;
  if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
    return initializer;
  }
  return null;
}

/**
 * The exported surface of one module, as `{ component, props }` / `{ helper }` entries.
 *
 * Only what an author can reach: an export, named, at the top level. A component is a
 * capitalised export and is printed as the JSX an author would write; anything else is a
 * helper and is printed as a call.
 */
export function moduleApi(ts, sourceFile) {
  const entries = [];
  for (const statement of sourceFile.statements) {
    const exported = statement.modifiers?.some(one => one.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const name = statement.name.getText();
      entries.push(/^[A-Z]/u.test(name)
        ? { component: name, props: propsOf(ts, statement, sourceFile) }
        : { helper: name });
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const name = declaration.name?.getText?.();
        if (!name) continue;
        const fn = functionLike(ts, declaration);
        entries.push(fn && /^[A-Z]/u.test(name)
          ? { component: name, props: propsOf(ts, fn, sourceFile) }
          : fn ? { helper: name } : { value: name });
      }
    }
  }
  return entries;
}

/**
 * The whole surface, as the markdown section appended to `forge/brief.md`.
 *
 * `null` when TypeScript cannot be resolved from the generated app — the section is worth
 * having and is not worth failing a scaffold over, and `doctor` already refuses a run
 * whose app has no dependencies installed.
 */
export async function structuresApi(root) {
  // Absolute, because `loadTypeScript` builds a `createRequire` from it and a relative
  // path resolves against the *module's* location rather than the caller's cwd — it
  // returns null in silence, which reads as "this app has no TypeScript".
  const appRoot = path.resolve(root);
  const ts = loadTypeScript(appRoot);
  if (!ts) return null;
  const { readdir, readFile } = await import('node:fs/promises');
  const dir = path.join(appRoot, 'client/src/components/structures');
  let names = [];
  try {
    names = (await readdir(dir)).filter(name => /\.tsx?$/u.test(name) && name !== 'index.ts');
  } catch {
    return null;
  }
  const modules = [];
  for (const name of names.sort()) {
    const id = name.replace(/\.tsx?$/u, '');
    if (RENDERER_INTERNALS.has(id)) continue;
    const source = await readFile(path.join(dir, name), 'utf8').catch(() => null);
    if (source === null) continue;
    const parsed = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    const entries = moduleApi(ts, parsed);
    if (entries.length > 0) modules.push({ id, entries });
  }
  return modules.length === 0 ? null : modules;
}

/** The section text, from what `structuresApi` found. */
export function structuresSection(modules) {
  const lines = modules.map(({ id, entries }) => {
    const printed = entries.map(entry => (entry.component
      ? `<${entry.component}${entry.props ? ` ${entry.props}` : ''}>`
      : entry.helper ? `${entry.helper}()` : entry.value));
    return `  @/components/structures/${id}\n    ${printed.join('  ')}`;
  });
  return `## What this renderer ships, beyond the six

The section above ends by saying there is no \`EmptyState\` here and that an empty state, a
status pill and a KPI are yours to compose. That is dajgo-forge's answer and it is not this
app's: \`dajgo-nocode\` renders every View through one shared renderer, and the parts that
renderer is made of are in this app, importable, already carrying the markers the browser
pass and the static gates read. Compose from these before writing one.

Two of them are worth naming outright, because a page that hand-rolls either is reported by
\`nocode verify\` and cannot be repaired without them: \`EmptyState\` carries
\`data-empty-state\`, which \`projection\` requires of every list; \`RecordFormDialog\` is the
create/update overlay, and a form written into the page instead is \`create form not in an
overlay\`. \`pick({zh, en, …})\` from \`copy.ts\` is how chrome reaches the product's language —
an authored string in the wrong script is what the \`locale\` gate fails on.

A \`?\` marks an optional prop. Generated from these files at scaffold time, so it says what
they take rather than what they took.

\`\`\`
${lines.join('\n')}
\`\`\`
`;
}

export const STRUCTURES_MARKER = '<!-- nocode:structures-api -->';

/**
 * The brief with this section in it, replacing any earlier copy.
 *
 * Between markers rather than appended each time: `scaffold --restart` and `redomain` both
 * rewrite the brief and run this again, and three stacked copies of a 1,700-token table is
 * the context cost this section exists to remove, paid three times.
 */
// The brief's own escape hatch, named as a command this run can actually type.
//
// forge writes `One section: \`forge facts <root> --section <name>\`` into the header of
// every brief, which is right in a forge run and unreachable in this one: forge is vendored
// at `vendor/dajgo-forge/forge.mjs` and nothing on PATH answers to `forge`. A measured run
// read the header, could not use it, re-read the whole 11k-token brief, and then read ~7,800
// lines of generated source for facts that brief already carried.
//
// Rewritten rather than appended, because the header is the one place a reader looks before
// deciding whether to read the rest, and a correction further down the file is read after
// the decision it was supposed to inform.
export function withReachableFactsCommand(brief) {
  return brief.replace(/`forge facts <root>/gu, '`nocode facts <root>');
}

export function withStructuresSection(brief, body) {
  const section = `${STRUCTURES_MARKER}\n${body}${STRUCTURES_MARKER}\n`;
  const start = brief.indexOf(STRUCTURES_MARKER);
  const next = start === -1 ? -1 : brief.indexOf(STRUCTURES_MARKER, start + STRUCTURES_MARKER.length);
  if (start === -1 || next === -1) return `${brief.trimEnd()}\n\n${section}`;
  return brief.slice(0, start) + section + brief.slice(next + STRUCTURES_MARKER.length + 1);
}
