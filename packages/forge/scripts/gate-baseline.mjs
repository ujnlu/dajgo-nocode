// What was green last time, so a pass over authored files can be judged rather than
// trusted.
//
// `SKILL.md` used to refuse a design skill any pass over authored files, and the
// reason was sound at the time: QA locates every surface by structure --
// `data-view-id`, `data-view-target`, `data-business-action-label`, the declared-column
// markers -- and a skill that has never seen the contract cannot preserve markers it
// does not know are load-bearing. What made the refusal necessary was that nothing
// could tell afterwards whether it had.
//
// Six gates read exactly those markers now, and `verify --static` runs them in about
// nine seconds. So the question changed shape: not "may an outside skill touch these
// files" but "did it break something that was working". That is a diff, and this is
// the file it diffs against.
//
// Deliberately not a lock. It records what passed and reports what stopped passing; a
// gate that was already failing and still fails is not a regression, and a run is free
// to make things worse in ways no gate reads. It closes the mechanical half.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { STATIC_GATES, COMPILER_GATES, sealRows, validRows } from './lib/machine-evidence.mjs';

const BASELINE = '.manus/gate-baseline.json';
const GREEN = new Set(['pass', 'skip', 'warn']);

function digest(result) {
  return createHash('sha256').update(JSON.stringify(result)).digest('hex').slice(0, 12);
}

// The same gate, saying the same thing, for the Nth time.
//
// A measured run read `mutation-readiness: warn` -- 2,358 characters naming the same
// three pending entities -- in 18 of its 19 `verify` results, and the whole `results`
// array was 52,668 characters across those 19, about 17.5k tokens of a context that
// reached 120k. Nothing in it had changed. A run rereads its whole context every turn,
// so a warning that has not moved since the last run is paid for again on every turn
// after it, and it is the same sentence each time.
//
// Only what is informational collapses. A `fail` or a `blocked` is what the next edit
// is aimed at, and a run that lost the earlier copy cannot act on `see above` -- those
// print in full however often they repeat. This is about the ones a run has read,
// understood and cannot currently act on.
export function compactAgainst(previous, results) {
  if (!previous) return { results, collapsed: [] };
  const collapsed = [];
  const compacted = (results ?? []).map(result => {
    if (!result?.gate || ['fail', 'blocked'].includes(result.status)) return result;
    if (previous[result.gate] !== digest(result)) return result;
    collapsed.push(result.gate);
    return { gate: result.gate, status: result.status, unchanged: true };
  });
  return { results: compacted, collapsed };
}

// Every run, unlike the baseline below: this one answers "did this change since last
// time", which has to track the last time whatever it looked like.
export async function recordRun(appRoot, results) {
  const target = path.join(appRoot, BASELINE);
  const previous = await readFile(target, 'utf8').then(text => JSON.parse(text)).catch(() => ({}));
  const last = Object.fromEntries(
    (results ?? []).filter(result => result?.gate).map(result => [result.gate, digest(result)]),
  );
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify({ ...previous, schemaVersion: 1, last }, null, 2)}\n`);
  return last;
}

// The static gates as a function of the tree, cached on a digest of the tree.
//
// A measured run computed the full static half 26 times in 50 minutes and about half of
// those were over an unchanged tree: `verify --static && verify` chained in one command
// computes it twice back to back, and the static-then-browser rhythm the docs themselves
// recommend recomputes at the browser step what passed seconds earlier. Each computation
// is ~9-15s of tsc and vite build. The gates are deterministic reads of the tree, so an
// unchanged key is the same answer, and rerunning them is paying wall-clock to be told so.
//
// Reused whatever the recorded statuses were, failures included: if nothing changed, the
// failure is still there, and answering instantly is strictly better than spending 13
// seconds to rediscover it. Any edit changes the key and the gates run for real.
// `slot` is which cache this is. Two of them, because the static half holds two different
// functions of the tree: 23 gates that read `industry/` and two compilers that cannot. One
// key over both meant a `fixtures --apply` — an `industry/`-only write on most runs — spent
// ~15s recompiling inputs it had not touched. See `compilerVerifyKey` in `stages.mjs`.
//
// Both live in the same file under their own names, so a run holding an older baseline
// finds no `compiler` slot, gets `null`, and computes for real. No migration, no stale hit.
export async function recordStatic(appRoot, key, results, slot = 'static') {
  if (!key) return;
  const gates = slot.startsWith('machine-') ? (slot.includes('compiler') ? COMPILER_GATES : STATIC_GATES) : null;
  const evidence = gates ? sealRows(results, gates) : null;
  if (gates && !evidence) return;
  const target = path.join(appRoot, BASELINE);
  const previous = await readFile(target, 'utf8').then(text => JSON.parse(text)).catch(() => ({}));
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify({
    ...previous,
    schemaVersion: 1,
    [slot]: { key, results, ...(evidence ? { evidence } : {}) },
  }, null, 2)}
`);
}

export async function reusableStatic(appRoot, key, slot = 'static') {
  if (!key) return null;
  const stored = await readFile(path.join(appRoot, BASELINE), 'utf8')
    .then(text => JSON.parse(text)[slot] ?? null)
    .catch(() => null);
  if (!stored || stored.key !== key || !Array.isArray(stored.results)) return null;
  if (slot.startsWith('machine-') && !validRows(stored.results, stored.evidence,
    slot.includes('compiler') ? COMPILER_GATES : STATIC_GATES)) return null;
  return stored.results;
}

export async function lastRun(appRoot) {
  return readFile(path.join(appRoot, BASELINE), 'utf8')
    .then(text => JSON.parse(text).last ?? null)
    .catch(() => null);
}

export function gateStatuses(results) {
  return Object.fromEntries(
    (results ?? [])
      .filter(result => result?.gate)
      .map(result => [result.gate, result.status]),
  );
}

// Recorded only from a run where nothing failed. A baseline taken mid-repair would
// bless the failures as the state to preserve, which is the opposite of the job.
export async function recordBaseline(appRoot, results) {
  const statuses = gateStatuses(results);
  if (Object.values(statuses).some(status => !GREEN.has(status))) return null;
  const target = path.join(appRoot, BASELINE);
  const previous = await readFile(target, 'utf8').then(text => JSON.parse(text)).catch(() => ({}));
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(
    target,
    `${JSON.stringify({ ...previous, schemaVersion: 1, gates: statuses }, null, 2)}\n`,
  );
  return statuses;
}

export async function regressions(appRoot, results) {
  const previous = await readFile(path.join(appRoot, BASELINE), 'utf8')
    .then(text => JSON.parse(text).gates ?? {})
    .catch(() => null);
  if (!previous) return null;
  const now = gateStatuses(results);
  const broken = Object.entries(now)
    .filter(([gate, status]) => !GREEN.has(status) && GREEN.has(previous[gate]))
    .map(([gate, status]) => `${gate}: ${previous[gate]} → ${status}`);
  if (broken.length === 0) return null;
  return {
    gates: broken,
    detail: `${broken.length} gate(s) that passed on the last clean run are failing now. `
      + 'Whatever was edited since then broke something that was working.',
    decide:
      'If this followed a design or refactor pass over authored files, revert the pass and '
      + 're-run it against one page first. The markers those gates read — `data-view-id`, '
      + '`data-view-target`, `data-business-action`, the declared columns and the form '
      + 'fields — are load-bearing for browser QA, and a pass that has not seen the '
      + 'contract strips them without knowing.',
  };
}
