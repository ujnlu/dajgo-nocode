// The one line that says *why* a command failed, on the stream a failure is read from.
//
// Every command prints its verdict as JSON on stdout and its progress on stderr, and the
// ledger's summary line — `nocode flow · verify fail 6.9s · …` — is on stderr too. Measured
// against this repo's own scratch roots, a **blocked** verify's stderr is byte-for-byte the
// stderr of a green one except for the word `fail`:
//
//   forge verify --static: static gates only
//   nocode flow · verify fail 6.9s · 11 stages, 3 failed: … · forge/nocode-flow.log
//
// That is the whole of what a pasted failure carried. The cause — `build, click-targets`,
// or `fixtures`, or `brief-missing` — was on stdout, in a 4-30 KB document, and a reader
// who has the summary line but not that document has a failure with no name.
//
// So the failing verdict names itself where the failure is announced. Deliberately *not*
// in the JSON: every command prints exactly one document, several of them forge's own
// verbatim, and a key added to that contract is a key some caller's parse did not expect
// (same rule flow-log.mjs states for its own line).
//
// Bounded on purpose. This is a pointer to the verdict, not a second copy of it: a tool
// result stays in context for every later turn, so a stderr block that restates the
// findings is paid once per turn for the rest of the session.

/** The verdict statuses that mean "this did not pass", as the branches in nocode.mjs set them. */
export const FAILING_STATUSES = new Set(['blocked', 'fail', 'failed', 'incomplete', 'over', 'refused']);

const MAX_NAMES = 6;
const MAX_PROSE = 140;

function clip(text, limit = MAX_PROSE) {
  const one = String(text).replace(/\s+/gu, ' ').trim();
  return one.length > limit ? `${one.slice(0, limit - 1)}…` : one;
}

/** A finding's own name, under whichever key the producing gate uses for it. */
function nameOf(entry) {
  if (!entry || typeof entry !== 'object') return null;
  for (const key of ['gate', 'check', 'flow', 'name', 'id', 'entity']) {
    if (typeof entry[key] === 'string' && entry[key].trim()) return entry[key].trim();
  }
  return null;
}

function failedNames(list) {
  if (!Array.isArray(list)) return [];
  const names = [];
  for (const entry of list) {
    if (entry?.status !== undefined && !FAILING_STATUSES.has(entry.status)) continue;
    const name = nameOf(entry);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function joined(names) {
  if (names.length === 0) return null;
  const shown = names.slice(0, MAX_NAMES).join(', ');
  return names.length > MAX_NAMES ? `${shown} +${names.length - MAX_NAMES} more` : shown;
}

/**
 * The stderr line for this verdict, or `null` when it passed — or when it failed and says
 * nothing this can name, which is a verdict shape to fix rather than a line to invent.
 *
 * `command` is only the label; the cause is read entirely off the verdict.
 */
export function failureCause(verdict, command) {
  if (!verdict || typeof verdict !== 'object') return null;
  const status = verdict.status;
  if (typeof status !== 'string' || !FAILING_STATUSES.has(status)) return null;

  // Named findings first: they are the actionable half, and they are what the reader
  // greps the verdict for. `results` is verify's and smoke's; `problems` is fixtures' and
  // compose's; `blocks` is derive's.
  const named = joined(failedNames(verdict.results))
    ?? joined(failedNames(verdict.problems))
    ?? joined(failedNames(verdict.blocks));
  // A verdict that failed as a whole rather than at a finding — no brief, no request text,
  // a seeder that threw — carries a `stage` naming the step and prose saying what is missing.
  const stage = typeof verdict.stage === 'string' && verdict.stage.trim() ? verdict.stage.trim() : null;
  const code = typeof verdict.code === 'string' && verdict.code.trim() ? verdict.code.trim() : null;
  const prose = [verdict.why, verdict.detail, verdict.error].find(
    value => typeof value === 'string' && value.trim(),
  );

  const head = named ?? code ?? stage;
  // Named findings stand alone. `build`, `click-targets`, `fixtures` are the handles the
  // repair is looked up by, and one of them is rarely the only one — appending each one's
  // prose is how a pointer turns into the second copy of the verdict this must not be. The
  // whole-verdict shapes get their sentence, because there the name is all there is.
  const cause = head
    ? (prose && !named ? `${head} — ${clip(prose)}` : head)
    : (prose ? clip(prose, 200) : null);
  if (!cause) return null;
  return `nocode ${command ?? 'command'} ${status} · ${cause}`;
}
