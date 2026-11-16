// What a workflow step's `values` may say, and what each one resolves to.
//
// The vocabulary was five exact tokens -- `$now`, `$user.id`, `$user.role`, `$tenant.id`,
// `$record.<field>` -- matched by whole-string equality. Anything a step wanted to *build*
// out of them was unsayable, and three delivered products said so in their own words:
//
//   - A digital memorial's pack stamps `slug` and `qrCodeUrl` on every new deceased
//     record. The only value that can reach a field is another field, so both were written
//     `$record.id` and both came out a UUID. The request asks for
//     `/memorial/joao-batista-da-silva`; the product shipped
//     `/memorial/8f3a...`, and `qrCodeUrl` -- a UUID where an image address belongs --
//     rendered as a broken image on every memorial created through the form. The run's
//     note: 「workflow 的步骤语法只支持 `$record.<字段>` 与字面量，没有 slugify」.
//   - An incident console stamps `referenceNumber: "$record.id"` for the same reason, so
//     the reference number a bilingual audit trail quotes is a UUID.
//   - A household budget product needs a de-duplication key that is 「账单名 + 发送日期」.
//     Its run recorded 「workflow 的值替换只支持 `$record.<字段>` / `$now` / `$user.id`,
//     拼不出「账单+日期」的复合键」 and shipped the rule as prose in `rules.automation`
//     with nothing enforcing it.
//
// One mechanism answers all three: a string may carry `{{ … }}` holes. Outside a hole the
// text is literal, so `https://api.qrserver.com/v1/create-qr-code/?data={{ $record.slug }}`
// is an address and `{{ $record.name | slug }}` is a path segment. A value with no `{{` in
// it takes exactly the path it took before -- the five exact tokens, then itself -- so
// every step written against the old vocabulary resolves to the byte it always did.
//
// Deliberately not an expression language. No arithmetic, no comparison, no branching:
// the sources are the ones a step could already name and the functions are pure,
// total and string-shaped. A workflow that needs to decide something still cannot, and
// that limit is reported rather than smuggled in here.

export type WorkflowValueActor = {
  id: string;
  role: string;
  tenantId?: string;
  subjectId?: string;
};

export type WorkflowValueContext = {
  actor: WorkflowValueActor;
  record: Record<string, unknown>;
  // The row the acting identity *is* (`role.subject.entity`), when it has one. A shop
  // calling a courier is a Shop row; `$subject.address` reads its address. Absent for a
  // role that is nobody in particular (an admin, a persona), and every `$subject.<field>`
  // then resolves to null -- the hole reads empty rather than inventing a person.
  subject?: Record<string, unknown> | null;
  app?: { publicUrl?: string };
  // Passed rather than read so every hole in one step -- and every step of one transition
  // -- stamps the same instant. `transitionSideEffectValues` already took a `now` for
  // this reason; the holes have to share it or a two-field timestamp disagrees with itself.
  now: number;
};

const TEMPLATE = /\{\{([^}]*)\}\}/gu;
// `$record.<field> + 1` / `$record.<field> - 2` — the one piece of arithmetic a stock adjust
// («库存支持增减操作»), a loyalty stamp or any counter needs, and the only one this language
// has. Whole-string, one column, one `+`/`-`, one non-negative literal; anything else is not
// arithmetic and falls through to the plain `$record.<field>` read. An empty or non-numeric
// column counts from 0, so the first press on a fresh row lands on the literal rather than NaN.
const ARITHMETIC = /^\$record\.([A-Za-z_][A-Za-z0-9_]*)\s*([+-])\s*(\d+(?:\.\d+)?)$/u;

// Combining marks, so `João` folds to `joao` rather than dropping the letter it sits on.
const COMBINING = /\p{M}+/gu;
// Everything that is not a letter, a number or a mark, in any script. CJK, Hangul and
// Arabic survive as themselves: a slug is a URL path segment, the browser percent-encodes
// what it must, and transliterating somebody's name into ASCII is a worse answer than
// leaving it in the language it was written in.
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(COMBINING, '')
    .toLowerCase()
    .replace(NOT_WORD, '-')
    .replace(/^-+|-+$/gu, '');
}

function asDate(value: unknown): Date | null {
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string' && value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

// The pipes a hole may apply, left to right. Each takes the text so far and returns text;
// a function that cannot make sense of its input returns it unchanged rather than throwing,
// because a step is a stamp and half a stamp beats a 500.
const FUNCTIONS: Record<string, (input: string, raw: unknown) => string> = {
  slug: input => slugify(input),
  upper: input => input.toUpperCase(),
  lower: input => input.toLowerCase(),
  trim: input => input.trim(),
  // For a value going into a query string -- the address half of a QR code, a share link.
  urlencode: input => encodeURIComponent(input),
  date: (input, raw) => {
    const date = asDate(raw) ?? asDate(input);
    return date ? date.toISOString().slice(0, 10) : input;
  },
  time: (input, raw) => {
    const date = asDate(raw) ?? asDate(input);
    return date ? date.toISOString().slice(11, 16) : input;
  },
  datetime: (input, raw) => {
    const date = asDate(raw) ?? asDate(input);
    return date ? date.toISOString().slice(0, 16).replace('T', ' ') : input;
  },
  // The day-first calendar date, zero-padded: `05/03/2026`.
  //
  // Why a pipe rather than a display setting: a request that writes the format down is
  // writing down a *value*, not a preference. `formatFieldValue` renders a `datetime`
  // column through `Intl.DateTimeFormat(CONTRACT.locale)`, and the locale a product
  // speaks is not a free choice -- a request written in Chinese ships `zh-CN`, whose
  // convention is `2026/3/5`. An IT ticket console whose PRD reads
  // 「日期时间（精确到分钟，格式 DD/MM/YYYY HH:MM）」 therefore had nowhere to say it:
  // the only two answers available were to render the wrong format or to change the
  // language of the whole product.
  //
  // `date` / `time` / `datetime` above are ISO because ISO is what a key, a filename or
  // a de-duplication token wants. This one is the other job -- a value a person reads --
  // and it pairs with the existing `time` pipe, so `{{ $record.openedAt | dmy }}
  // {{ $record.openedAt | time }}` is the full `DD/MM/YYYY HH:MM` the request asked for.
  //
  // UTC, like every function on this list: `toISOString` is what `date` and `time` read,
  // and a stamp that disagrees with the two beside it is worse than one that is
  // uniformly server time.
  dmy: (input, raw) => {
    const date = asDate(raw) ?? asDate(input);
    if (!date) return input;
    const iso = date.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  },
};

export const WORKFLOW_VALUE_FUNCTIONS = Object.keys(FUNCTIONS);

// Which columns this entity stamps with a `| slug` pipe on creation.
//
// `| slug` is not one formatting choice among the ten above: it is the author saying "this
// column is a URL path segment". A path segment has to resolve to one record, and
// `slugify` alone cannot promise that -- it is a pure function of the text it is handed, so
// two people called 陈美玲 get the same slug and the shared link reaches whichever row was
// written last. Measured on a delivered digital memorial: creating two deceased with the
// same name rewrote both operator-typed slugs to one value, and the first record had no
// reachable public page at all. The acceptance review named it
// `memorial.slug.same-name-collision` and scored it a major core defect (multiplier 0.8).
//
// Why the pipe and not the column's name: guessing from `slug` / `path` / `handle` is wrong
// in both directions -- a `slug` column the operator fills by hand needs no stamp, and a
// `publicRef` column stamped from a name needs one. The pipe is a declaration the author
// actually made.
//
// Only `record_created`. On update the operator is editing the column on purpose, and
// renaming somebody's link because a second person shares their name is a worse answer than
// letting the edit stand.
export function slugStampedFields(
  workflows: ReadonlyArray<{
    definition: { enabled?: boolean };
    trigger: unknown;
    steps: ReadonlyArray<Record<string, unknown>>;
  }>,
  entityName: string,
): string[] {
  const fields = new Set<string>();
  for (const workflow of workflows) {
    if (workflow.definition?.enabled === false) continue;
    const trigger = workflow.trigger;
    if (!trigger || typeof trigger !== 'object') continue;
    const triggerRecord = trigger as Record<string, unknown>;
    if (triggerRecord.type !== 'record_created' || triggerRecord.entity !== entityName) continue;
    for (const step of workflow.steps) {
      if (step.type !== 'update_record' || !step.values || typeof step.values !== 'object') continue;
      for (const [field, value] of Object.entries(step.values as Record<string, unknown>)) {
        if (typeof value !== 'string') continue;
        // `{{ $record.fullName | slug }}`, and the same hole inside a longer address.
        if (/\{\{[^}]*\|[^}]*\bslug\b[^}]*\}\}/u.test(value)) fields.add(field);
      }
    }
  }
  return [...fields];
}

/**
 * The same path segment, made to name one record.
 *
 * `-2`, `-3`, … rather than a hash or the record id: the point of a slug is that a person
 * can read it and type it, and `chen-meiling-2` still says who it is. Counting from 2
 * because the first one keeps the bare name -- the common case is one person with that name,
 * and making *that* URL `chen-meiling-1` would be a worse link for every product that never
 * collides.
 *
 * Case-insensitive: it compares URL path segments, `slugify` has already lowercased what it
 * produced, and a hand-typed `Chen-Meiling` sitting in an existing row is the same address.
 */
export function distinctSlug(candidate: string, taken: Iterable<unknown>): string {
  const used = new Set<string>();
  for (const value of taken) if (typeof value === 'string' && value) used.add(value.toLowerCase());
  if (!used.has(candidate.toLowerCase())) return candidate;
  for (let suffix = 2; ; suffix += 1) {
    const next = `${candidate}-${suffix}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}


// One source, before any pipe. Returns the stored value, not a string: `date` needs the
// number to read a timestamp, and a hole with no pipe stringifies it below.
function sourceValue(source: string, context: WorkflowValueContext): unknown {
  if (source === '$now') return context.now;
  if (source === '$user.id') return context.actor.id;
  if (source === '$user.subjectId') return context.actor.subjectId ?? null;
  if (source === '$user.role') return context.actor.role;
  if (source === '$tenant.id') return context.actor.tenantId ?? null;
  if (source === '$app.publicUrl') return context.app?.publicUrl ?? null;
  if (source.startsWith('$record.')) return context.record[source.slice('$record.'.length)] ?? null;
  if (source.startsWith('$subject.')) return context.subject?.[source.slice('$subject.'.length)] ?? null;
  // A quoted literal, so a hole can carry a separator a step would otherwise have to put
  // outside it: `{{ $record.bill }}{{ '-' }}{{ $now | date }}`.
  const quoted = /^'([^']*)'$/u.exec(source) ?? /^"([^"]*)"$/u.exec(source);
  if (quoted) return quoted[1];
  // Not a source this understands. The hole renders empty rather than printing its own
  // syntax into the record -- a field reading `{{ $order.total }}` on a page is worse than
  // a field reading nothing, and `unresolvedWorkflowValues` reports it statically.
  return null;
}

function stringify(value: unknown, source: string, context: WorkflowValueContext): string {
  if (value === null || value === undefined) return '';
  // A bare `{{ $now }}` is asking for a readable instant, not 1756531200000. The exact
  // token `$now` outside a template still returns the number, because that is what a
  // `datetime` column stores and what every existing step means by it.
  if (source === '$now' && typeof value === 'number') {
    return new Date(value).toISOString().slice(0, 16).replace('T', ' ');
  }
  return String(value);
}

function resolveHole(expression: string, context: WorkflowValueContext): string {
  const [source, ...pipes] = expression.split('|').map(part => part.trim());
  const raw = sourceValue(source, context);
  let text = stringify(raw, source, context);
  for (const pipe of pipes) {
    const apply = FUNCTIONS[pipe];
    // An unknown function leaves the text alone. Dropping the value or throwing would both
    // punish the record for a typo in the contract; the static gate names it instead.
    if (apply) text = apply(text, raw);
  }
  return text;
}

// The one entry point. `context.now` is the caller's instant, so a step and the transition
// side effects beside it agree.
export function resolveWorkflowValue(value: unknown, context: WorkflowValueContext): unknown {
  // The original five, unchanged and first: these return the *stored* type -- a number for
  // `$now`, whatever the column holds for `$record.<field>` -- and a template always
  // returns a string, so a step that means the value has to keep reaching it exactly.
  if (value === '$now') return context.now;
  if (value === '$user.id') return context.actor.id;
  if (value === '$user.subjectId') return context.actor.subjectId ?? null;
  if (value === '$user.role') return context.actor.role;
  if (value === '$tenant.id') return context.actor.tenantId ?? null;
  if (value === '$app.publicUrl') return context.app?.publicUrl ?? null;
  if (typeof value === 'string' && value.startsWith('$record.') && !value.includes('{{')) {
    const arithmetic = ARITHMETIC.exec(value);
    if (arithmetic) {
      const base = context.record[arithmetic[1]];
      const current = typeof base === 'number' ? base : Number(base ?? 0);
      const delta = Number(arithmetic[3]);
      return (Number.isFinite(current) ? current : 0) + (arithmetic[2] === '-' ? -delta : delta);
    }
    return context.record[value.slice('$record.'.length)] ?? null;
  }
  if (typeof value === 'string' && value.startsWith('$subject.') && !value.includes('{{')) {
    return context.subject?.[value.slice('$subject.'.length)] ?? null;
  }
  if (typeof value === 'string' && value.includes('{{')) {
    return value.replace(TEMPLATE, (_match, expression: string) =>
      resolveHole(expression, context));
  }
  return value;
}

// Every `{{ … }}` hole a contract writes, with what is wrong with it -- for the static gate,
// which can see the entity a step writes to and this file cannot.
export function workflowValueDefects(
  value: unknown,
  knownFields: readonly string[],
): { expression: string; reason: string }[] {
  if (typeof value !== 'string' || !value.includes('{{')) return [];
  const defects: { expression: string; reason: string }[] = [];
  for (const match of value.matchAll(TEMPLATE)) {
    const expression = match[1].trim();
    const [source, ...pipes] = expression.split('|').map(part => part.trim());
    const known = source === '$now' || source === '$user.id' || source === '$user.subjectId' || source === '$user.role'
      || source === '$tenant.id' || source === '$app.publicUrl' || source.startsWith('$subject.')
      || /^'[^']*'$/u.test(source) || /^"[^"]*"$/u.test(source);
    if (!known) {
      if (!source.startsWith('$record.')) {
        defects.push({ expression, reason: `unknown source \`${source}\`` });
      } else if (knownFields.length > 0
        && !knownFields.includes(source.slice('$record.'.length))) {
        defects.push({ expression, reason: `\`${source}\` names no field on the entity` });
      }
    }
    for (const pipe of pipes) {
      if (!(pipe in FUNCTIONS)) defects.push({ expression, reason: `unknown function \`${pipe}\`` });
    }
  }
  return defects;
}
