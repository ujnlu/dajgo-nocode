// The payload contract, printed the way the profile is: the whole document on disk, an
// index on stdout.
//
// The decision this replaces is written down in `nocode.mjs` and was right about the
// danger and wrong about the outcome: "a section flag was considered and left out — a
// partial answer here is what sent the last run to the source". Measured on a run that
// took the whole answer: `payload derive` is 86.7 KB over 44 keys, the first call was
// truncated by the harness before the end, and the run then made **four more** calls,
// piping each through `node -e` to slice out the keys it needed — roughly 113k tokens of
// tool output for one authoring turn, and a tool result is paid again by every turn after
// it. The whole document was never read once.
//
// So this is not a partial answer: the whole contract goes to a named file, the index says
// what every key is for, and `--key` prints any of them verbatim. Nobody is sent to the
// source, because the source of this document is the document.

/** Keys short enough that indexing them would cost more than printing them. */
export const INLINE_BYTES = 600;

/** The first sentence of a key's prose, on one line, for the index row. */
function opens(value, limit = 130) {
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    return `{ ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? ', …' : ''} }`;
  }
  const text = String(value ?? '').replace(/\s+/gu, ' ').trim();
  // `。` and ` — ` end a sentence here as often as `. ` does: this help is written in both
  // languages and an index row that stops at the first period alone reads as a fragment.
  const end = text.search(/(?:\.\s|。|——| — )/u);
  const first = end > 0 ? text.slice(0, end + 1) : text;
  return first.length > limit ? `${first.slice(0, limit - 1)}…` : first;
}

/**
 * `{ inline, index, bytes }` — what to print whole, what to print as one line each, and
 * how big the document is.
 *
 * Pure, and separate from the writing, so the two decisions this makes (which keys are
 * spine and how a row reads) are the ones a test can hold still.
 */
export function payloadIndex(help, { inlineBytes = INLINE_BYTES } = {}) {
  const entries = Object.entries(help ?? {});
  const inline = {};
  const index = [];
  let bytes = 0;
  for (const [key, value] of entries) {
    const size = JSON.stringify(value ?? null).length;
    bytes += size;
    if (size <= inlineBytes) {
      inline[key] = value;
      continue;
    }
    index.push({ key, bytes: size, opens: opens(value) });
  }
  return { inline, index, bytes };
}

/**
 * The printed form: the spine whole, every other key one row, and the two ways to read the
 * rest. `documentPath` is absolute — a relative one is read against whichever directory
 * the next tool call happens to start in.
 */
export function payloadIndexResult(help, { which = 'derive', documentPath, inlineBytes = INLINE_BYTES } = {}) {
  const { inline, index, bytes } = payloadIndex(help, { inlineBytes });
  return {
    ...inline,
    keys: index,
    documentPath,
    bytes,
    read: `The whole contract is at \`${documentPath}\`, and every key above is in it in full. `
      + `\`nocode payload ${which} --key <a,b>\` prints those keys verbatim; `
      + `\`nocode payload ${which} --whole\` prints all ${bytes} bytes, which is what the `
      + 'index exists to stop being the default. Read the rows, then ask for the two or three '
      + 'rows this payload actually needs. A row is a section of this contract, not a field of '
      + 'the payload: the payload\'s own top-level fields (`name`, `locale`, `entities`, …) are '
      + 'declared in `shape` above, and asking `--key` for one of them prints `shape`. Every '
      + 'key here compiles and is read by something that ships, and the index is about what '
      + 'reaches the context rather than about what the contract supports.',
  };
}

/**
 * The payload's top-level fields, read off the `shape` section — the identifiers at brace
 * depth one, so `name`, `locale`, `entities` and not the `label`, `type`, `tag` and `code`
 * nested or quoted inside them.
 *
 * Exported for the test, and separate from `selectedKeys` because it is the one parser here.
 */
export function payloadFields(help) {
  const shape = typeof help?.shape === 'string' ? help.shape : '';
  const segments = [];
  let depth = 0;
  let current = '';
  for (const char of shape) {
    if (char === '{' || char === '[') {
      depth += 1;
      if (depth === 1) continue;
    } else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
    if (depth === 1 && char === ',') {
      segments.push(current);
      current = '';
      continue;
    }
    if (depth >= 1) current += char;
  }
  segments.push(current);
  return segments
    .map(segment => segment.match(/^\s*([A-Za-z_]\w*)\??\s*(?::|$)/u)?.[1])
    .filter(Boolean);
}

/**
 * The keys `--key a,b` asked for — sections of the contract, printed verbatim.
 *
 * A name that is not a section but is a top-level payload field (`name`, `audience`,
 * `locale`, `entities`) answers with `shape`, once, and a note saying so: the measured
 * miss was a run asking for `name,audience,locale,dir,entities,landingPlan` and getting a
 * refusal for six of them, four of which the contract does document — under `shape`, which
 * is the only place a payload's own fields are listed. The index calls its rows keys, the
 * payload calls its fields keys, and a reader who has seen one contract before guesses
 * the second meaning.
 *
 * Names that are neither are listed under `unknown` next to whatever did resolve, and are
 * a refusal only when nothing did — a wrong key is nearly always a guessed one, and the
 * reply carries both vocabularies so the next guess is not one.
 */
export function selectedKeys(help, requested) {
  const asked = String(requested).split(',').map(name => name.trim()).filter(Boolean);
  const known = new Set(Object.keys(help ?? {}));
  const fields = new Set(payloadFields(help));
  const sections = asked.filter(name => known.has(name));
  const viaShape = asked.filter(name => !known.has(name) && fields.has(name));
  const missing = asked.filter(name => !known.has(name) && !fields.has(name));
  const vocabulary = {
    keys: [...known],
    payloadFields: [...fields],
  };
  const unknownDetail = missing.length > 0
    ? `not a section of the ${'`'}payload${'`'} contract and not a top-level payload field: ${missing.join(', ')}. `
      + '`--key` names sections (the index rows, under `keys`); the payload\'s own fields are the '
      + 'ones `shape` declares (under `payloadFields`), and asking for one of those prints `shape`.'
    : null;
  if (asked.length === 0 || (sections.length === 0 && viaShape.length === 0)) {
    return {
      status: 'blocked',
      code: 'NOCODE_PAYLOAD_KEY_UNKNOWN',
      detail: asked.length === 0
        ? '`--key` takes a comma-separated list of keys from the index.'
        : unknownDetail,
      ...vocabulary,
    };
  }
  const selected = Object.fromEntries(sections.map(name => [name, help[name]]));
  if (viaShape.length > 0) {
    if (!('shape' in selected)) selected.shape = help.shape;
    selected.note = `${viaShape.join(', ')}: top-level payload field${viaShape.length > 1 ? 's' : ''}, `
      + 'not a section of this contract — declared in `shape` above, which is the whole of what '
      + 'the contract says about the top level. The sections that expand one of them carry the '
      + 'same name when there is one (`roles`, `views`, `navigation`, `evalAccess`).';
  }
  if (missing.length > 0) {
    selected.unknown = { names: missing, detail: unknownDetail, ...vocabulary };
  }
  return selected;
}
