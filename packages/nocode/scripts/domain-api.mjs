// The server half of "what the scaffold leaves you", read off the generated app's own
// sources — the same job `structures-api.mjs` does for the client, for the same reason,
// against a different measured failure.
//
// `structures-api.mjs` exists because the brief said this app ships no `EmptyState` and it
// ships thirty. This exists because the brief says nothing at all about `server/manus-domain`,
// and there is exactly one file in it a run is *supposed* to edit: `business-rules.ts`, the
// one file the compiler never rewrites. Everything a product's own rules need — a refusal
// that has to read other rows, a value derived from a related record, a side effect on a
// different record — goes through five hooks whose signatures were, until this, discoverable
// only by opening the directory SKILL.md tells a run not to open.
//
// Measured, on the run this was written for: it read `repository.ts` (three separate slices),
// `demo-fixtures.ts`, `demo-seed.ts`, `database.ts`, `actor-subject.ts`, `router.ts`,
// `context.ts` and `types.ts` — roughly 4,000 lines — to write ~200 lines of business rules,
// and still got the field keys wrong. Twelve `TS2339`s in one typecheck, every one of them
// `field.type` and `field.required` on a `DomainField` whose keys are `sourceType`,
// `logicalType` and `nullable`. Three names for one idea, in a type nothing printed.
//
// So this prints the two things that were guessed at: the hooks, and the field shape. Not
// the repository, not the seeding path, not the actor resolution — a run that needs those is
// doing something this skill has no opinion about, and a table of everything is the ~100k
// tokens the prohibition is about.
import path from 'node:path';
import { loadTypeScript } from './lib/tsx-ast.mjs';

// One line per member: `name?: type`, with the type collapsed to a single line. A method
// signature keeps its parameters, because `beforeCreate(input, context): Values | void` is
// the whole contract and `beforeCreate` alone is not.
function memberLines(ts, type, source) {
  return (type?.members ?? [])
    .map(member => {
      const name = member.name?.getText?.(source) ?? '';
      if (!name) return null;
      const optional = member.questionToken ? '?' : '';
      // A method signature prints as it is declared; a property prints `name: type`.
      const text = ts.isMethodSignature(member)
        ? member.getText(source)
        : `${name}${optional}: ${member.type?.getText?.(source) ?? 'unknown'}`;
      return text.replace(/\s*\n\s*/gu, ' ').replace(/;$/u, '');
    })
    .filter(Boolean);
}

/** The members of one exported `type X = { … }`, or null when it is not declared that way. */
function typeMembers(ts, source, name) {
  let found = null;
  const visit = node => {
    if (found) return;
    if (ts.isTypeAliasDeclaration(node) && node.name.getText(source) === name
      && ts.isTypeLiteralNode(node.type)) {
      found = memberLines(ts, node.type, source);
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

/**
 * `{ hooks, field, record }` read from the generated app, or `null` when TypeScript cannot
 * be resolved from it — worth having, not worth failing a scaffold over, and `doctor`
 * already refuses a run whose app has no dependencies installed.
 */
export async function domainApi(root) {
  const appRoot = path.resolve(root);
  const ts = loadTypeScript(appRoot);
  if (!ts) return null;
  const { readFile } = await import('node:fs/promises');
  const read = async file => {
    const text = await readFile(path.join(appRoot, 'server/manus-domain', file), 'utf8')
      .catch(() => null);
    return text === null ? null : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  };
  const rules = await read('business-rules.ts');
  const types = await read('types.ts');
  if (!rules || !types) return null;
  const hooks = typeMembers(ts, rules, 'BusinessRules');
  const context = typeMembers(ts, rules, 'BusinessRuleContext');
  const field = typeMembers(ts, types, 'DomainField');
  const entity = typeMembers(ts, types, 'DomainEntity');
  const actor = typeMembers(ts, types, 'DomainActor');
  if (!hooks?.length || !field?.length) return null;
  return { hooks, context, field, entity, actor };
}

/** The section text, from what `domainApi` found. */
export function domainSection({ hooks, context, field, entity, actor }) {
  const block = (title, lines) => (lines?.length
    ? `  ${title}\n${lines.map(line => `    ${line}`).join('\n')}\n`
    : '');
  return `## The one server file that is yours

Everything under \`server/manus-domain/\` is rewritten by the compiler on every \`scaffold\`,
with one exception: **\`business-rules.ts\`**. Rules written anywhere else in that directory
are not overwritten so much as deleted, and nothing reports their absence.

What belongs there is what the contract cannot state — a refusal that has to read other rows,
a value derived from a related record, a side effect on a *different* record. What does not
belong there is anything the payload can already declare: permissions, state machines,
assignment rules, \`generatedOnCreate\`, workflow steps. A rule written here is invisible to
\`nocode verify\`, so a rule the contract could have carried is one the gates stopped seeing.

Refuse by throwing \`DomainRepositoryError\`; the code picks the status the client sees —
\`CONFLICT\` (409), \`FORBIDDEN\` (403), \`BAD_REQUEST\` (400).

**The field keys are three names for one idea and this is the only place they are printed.**
A payload writes \`type\`, the compiled plan carries \`sourceType\` *and* \`logicalType\`, and
required is spelled \`nullable\` inverted. Reading \`field.type\` or \`field.required\` compiles
to nothing and fails \`tsc\` — twelve errors in one round, on a real run.

\`\`\`
${block('BusinessRules — the five hooks, and the whole seam', hooks)}${block('BusinessRuleContext — what each hook is told', context)}${block('DomainField — what a field actually carries', field)}${block('DomainEntity', entity)}${block('DomainActor', actor)}\`\`\`

Read off these files at scaffold time, so it says what they take rather than what they took.
`;
}

export const DOMAIN_MARKER = '<!-- nocode:domain-api -->';

/** The brief with this section in it, replacing any earlier copy. */
export function withDomainSection(brief, body) {
  const section = `${DOMAIN_MARKER}\n${body}${DOMAIN_MARKER}\n`;
  const start = brief.indexOf(DOMAIN_MARKER);
  const next = start === -1 ? -1 : brief.indexOf(DOMAIN_MARKER, start + DOMAIN_MARKER.length);
  if (start === -1 || next === -1) return `${brief.trimEnd()}\n\n${section}`;
  return brief.slice(0, start) + section + brief.slice(next + DOMAIN_MARKER.length + 1);
}
