import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

export const REPAIR_ROUND_LEDGER_PATH = '.manus/repair-rounds.json';

// SKILL already states the stop rule -- "a cost loop is immediate only after the same
// category repeats three times without a product change" -- but nothing enforced it.
// The two mechanisms that could have are both blind to this shape: the failure
// fingerprint hashes the diagnostic text, so a run that renames the duplicated heading
// every round produces a new fingerprint every round; and the confirmed-cost-loop test
// in repair-contract.mjs matches prose the agent writes about itself. A recorded
// release ran browser QA eight times in 21 minutes with eight distinct fingerprints and
// was still failing when the transcript ended.
//
// "Without a product change" is the part that has to go. That run edited product source
// every round and still did not converge -- the edits kept answering the reported string
// instead of the cause. Presence of the category across rounds is the signal; what the
// agent did in between is not evidence that it helped.
//
// Presence, though, is not the same as *no progress*, and the first version of this
// counted only presence: a category that went from twelve failures to five to two was
// stopped on its third round with two left, because it had been present three times.
// That is a repair budget, and a repair budget is the wrong instrument -- it fires on
// runs that are working, and the run cannot argue with it because a count is not
// evidence about the app. So a round that takes the category below every count it has
// had before restarts its counter: while the failures keep falling, a category may run
// as many rounds as it needs. What is bounded is standing still.
export const CATEGORY_NO_PROGRESS_LIMIT = 3;

// A per-category limit alone is dodgeable by rotation: five categories taking turns
// never reaches three unproductive rounds each while the run grows without bound. The
// recorded run reached eight rounds this way. Same escape hatch: a round whose total
// failure count is a new low for the run restarts this counter too.
export const TOTAL_NO_PROGRESS_LIMIT = 6;

// Problems arrive as "desktop.duplicateSemanticSections: <text>". The category is the
// stable half; the text after the colon is the half that mutates between rounds, which
// is exactly why it must not participate in the identity of a repeat.
export function categoryOfProblem(problem) {
  const text = String(problem ?? '').trim();
  if (!text) return null;
  const scoped = text.split(':', 1)[0];
  const parts = scoped.split('.');
  const category = (parts.length > 1 ? parts.slice(1).join('.') : parts[0]).trim();
  return category.length > 0 ? category : null;
}

export function categoriesFromProblems(problems) {
  const categories = new Map();
  for (const problem of problems ?? []) {
    const category = categoryOfProblem(problem);
    if (!category) continue;
    const message = String(problem ?? '').slice(0, 240);
    const seen = categories.get(category) ?? [];
    if (!seen.includes(message)) seen.push(message);
    categories.set(category, seen);
  }
  return categories;
}

export function emptyRepairRoundLedger() {
  return { schemaVersion: 1, rounds: 0, lowestTotal: null, categories: {}, resolved: [] };
}

// A round counts against a category only if it did not shrink it. `lowest` is the
// smallest count that category has ever been observed at; going below it is the
// progress that resets `rounds` to 1, and staying at or above it is what accumulates.
function nextCount(prior, observedCount) {
  const lowest = Number.isFinite(prior?.lowest) ? prior.lowest : Infinity;
  const improved = observedCount < lowest;
  return {
    rounds: improved || !Number.isFinite(prior?.rounds) ? 1 : prior.rounds + 1,
    lowest: Math.min(lowest, observedCount),
  };
}

// A category that disappears is progress, and progress must clear its counter -- an app
// whose duplicate sections were genuinely fixed in round two should not inherit that
// count when an unrelated category appears in round five.
export function recordRepairRound(ledger, problems) {
  const previous = ledger ?? emptyRepairRoundLedger();
  const observed = categoriesFromProblems(problems);
  const categories = {};
  for (const [category, messages] of observed) {
    const prior = previous.categories?.[category];
    const priorMessages = Array.isArray(prior?.messages) ? prior.messages : [];
    const merged = [...priorMessages];
    for (const message of messages) if (!merged.includes(message)) merged.push(message);
    categories[category] = {
      ...nextCount(prior, messages.length),
      // Keeping every distinct wording this category produced is the whole payload of a
      // tripped verdict: five different heading strings across five rounds is the proof
      // that the repairs answered the text and never reached the cause.
      messages: merged.slice(0, 8),
    };
  }
  const resolved = [...new Set([
    ...(previous.resolved ?? []),
    ...Object.keys(previous.categories ?? {}).filter(category => !observed.has(category)),
  ])];
  const total = [...observed.values()].reduce((sum, messages) => sum + messages.length, 0);
  const run = nextCount(
    { rounds: previous.rounds, lowest: previous.lowestTotal ?? undefined },
    total,
  );
  return {
    schemaVersion: 1,
    rounds: run.rounds,
    lowestTotal: run.lowest,
    categories,
    resolved,
  };
}

export function stuckCategories(ledger, limit = CATEGORY_NO_PROGRESS_LIMIT) {
  return Object.entries(ledger?.categories ?? {})
    .filter(([, entry]) => Number.isFinite(entry?.rounds) && entry.rounds >= limit)
    .map(([category, entry]) => ({
      category,
      rounds: entry.rounds,
      distinctMessages: entry.messages?.length ?? 0,
      messages: entry.messages ?? [],
    }))
    .sort((left, right) => right.rounds - left.rounds);
}

// Not a failure code, and not a ceiling on how many defects a run may close: the run may
// well be one edit from passing, and nothing here fires while the counts are falling. It
// is a handoff for the case where they are not, so it carries what the next reader needs
// to pick a root cause instead of a next symptom.
export function repairRoundVerdict(ledger, limits = {}) {
  const categoryLimit = limits.categoryNoProgressLimit ?? limits.categoryRoundLimit ?? CATEGORY_NO_PROGRESS_LIMIT;
  const totalLimit = limits.totalNoProgressLimit ?? limits.totalRoundLimit ?? TOTAL_NO_PROGRESS_LIMIT;
  const stuck = stuckCategories(ledger, categoryLimit);
  const rounds = Number.isFinite(ledger?.rounds) ? ledger.rounds : 0;
  if (stuck.length === 0 && rounds < totalLimit) return null;
  const reason = stuck.length > 0
    ? `${stuck.map(entry => `${entry.category} went ${entry.rounds} repair rounds without getting smaller`).join('; ')}`
    : `${rounds} repair rounds without the total failure count reaching a new low`;
  return {
    code: 'REPAIR_NOT_CONVERGING',
    reason,
    rounds,
    limits: { categoryNoProgressLimit: categoryLimit, totalNoProgressLimit: totalLimit },
    stuckCategories: stuck,
    resolvedCategories: ledger?.resolved ?? [],
    instruction: stuck.length > 0
      ? 'Stop repeating this repair. Each listed category has gone the whole no-progress window without shrinking, so the edits have been answering the reported text rather than its cause -- distinct message wordings across rounds are recorded beside each one. Name one root cause that explains every wording of a single category, state it, and fix that cause; hand the residue back only if no such cause can be named. This is not a spent budget: close one failure in a listed category and its count resumes.'
      : 'Stop repeating this repair. The run went its whole no-progress window without the total failure count reaching a new low, and the categories rotated rather than cleared. Regroup on a root cause that spans them, or report the residue below. A round that closes more than it opens clears this verdict.',
  };
}

export async function readRepairRoundLedger(appRoot) {
  try {
    const raw = await readFile(path.join(appRoot, REPAIR_ROUND_LEDGER_PATH), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : emptyRepairRoundLedger();
  } catch {
    return emptyRepairRoundLedger();
  }
}

export async function writeRepairRoundLedger(appRoot, ledger) {
  const target = path.join(appRoot, REPAIR_ROUND_LEDGER_PATH);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(ledger, null, 2)}\n`);
  return ledger;
}

// A passing release ends the loop, so the next failure starts from a clean budget
// rather than inheriting the count that a since-fixed defect ran up.
export async function clearRepairRoundLedger(appRoot) {
  return writeRepairRoundLedger(appRoot, emptyRepairRoundLedger());
}

export async function trackRepairRound({ appRoot, problems }) {
  const ledger = recordRepairRound(await readRepairRoundLedger(appRoot), problems);
  await writeRepairRoundLedger(appRoot, ledger);
  return { ledger, verdict: repairRoundVerdict(ledger) };
}
