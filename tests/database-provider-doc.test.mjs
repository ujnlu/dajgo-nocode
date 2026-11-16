// Which database a generated app gets was reachable only by reading `stages.mjs`.
// Asked directly — 「创建的APP默认都走sqlite存储吗?」 — and the answer was yes unconditionally,
// but not for the reason a reader would guess: `resolveDatabaseTarget` refuses to default
// at all, and `local-sqlite` separately demands explicit local-only provenance. Both were
// satisfied by `--runtime` resolving to `local`, and the prompt never entered into it —
// so a request asking for Supabase in as many words shipped on SQLite.
//
// `packages/forge/scripts/database-request.mjs` closed that: the request now selects the
// target, and these flags override it. The assertions below moved with it. What did not
// move is the fact a run has to know before any gate fires — the choice is made once, at
// scaffold, and is not editable afterwards.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { explain } from '../packages/forge/scripts/explain.mjs';
import { COMMANDS } from '../packages/forge/scripts/commands.mjs';

test('the flags that choose the database are in the command list', () => {
  const scaffold = COMMANDS.find(command => command.name === 'scaffold');
  const notes = (scaffold.notes ?? []).map(note => (Array.isArray(note) ? note.join(' ') : note)).join('\n');

  assert.match(notes, /--runtime local\|remote/u);
  assert.match(notes, /default local/u);
  assert.match(notes, /SQLite/u);
  assert.match(notes, /--database-tool/u);
  // The part that costs a fresh scaffold to get wrong.
  assert.match(notes, /fixed at scaffold/u);
  // And the part that used to be false: the request is what selects the target.
  assert.match(notes, /the request chooses/u);
});

test('every message the database gates print reaches the topic', () => {
  for (const message of [
    'DATABASE_CAPABILITY_REQUIRED: connect a Dajgo platform database capability',
    'DATABASE_TARGET_CONFLICT: requested supabase-postgres conflicts with existing local-sqlite',
    'DATABASE_LOCAL_INTENT_REQUIRED: local-sqlite requires an explicit local-only user prompt',
    'sqlite',
    'which database',
  ]) {
    const answer = explain(message);
    assert.equal(answer.status, 'ok', message);
    assert.equal(answer.topic, 'database-provider', message);
  }
});

test('the topic says the request chooses it, and the flag overrides', () => {
  const answer = explain('DATABASE_CAPABILITY_REQUIRED');
  assert.match(answer.rule, /--runtime local\|remote/u);
  assert.match(answer.rule, /--database-tool execute_sql\|supabase_execute_sql/u);
  // The half that changed. Kept as an assertion rather than deleted: a reader who was
  // told once that the flag decides has to be told that it no longer only does.
  assert.match(answer.rule, /The request decides/u);
  assert.match(answer.why, /database-request\.mjs/u);
  // And the promise that came with it — a request naming no database is unchanged.
  assert.match(answer.why, /naming none still\s+takes the same path/u);
  // Two named databases is a refusal, not a coin toss: the target is fixed at scaffold.
  assert.match(answer.why, /DATABASE_REQUEST_AMBIGUOUS/u);
  // Supabase is a permissions change, not only a storage one.
  assert.match(answer.why, /row-level security/u);
  assert.match(answer.fix, /fresh root/u);
  assert.match(answer.fix, /database-target\.json/u);
});

test('the skill file kept the pre-gate fact and not the retelling', async () => {
  const skill = await readFile(new URL('../packages/forge/SKILL.md', import.meta.url), 'utf8');
  // A run has to know before any gate fires that the default exists and is changeable.
  assert.match(skill, /--runtime remote \/ --database-tool for a platform database/u);
  // Everything only needed after a gate prints something lives in `explain`, which is
  // the policy the SKILL.md size budget exists to enforce.
  assert.doesNotMatch(skill, /DATABASE_CAPABILITY_REQUIRED/u);
  // Kept in step with the same ceiling in `packages/forge/tests/forge.test.mjs`, which
  // carries the accounting. It moved to 20,500 for the pack's visual reference — the one
  // instruction a run needs before the first page and can reach from nowhere else — and
  // to 25,500 for the same shape of rule one level up: the browser is opened by `forge
  // verify` and by nothing else, and not until the last page is written. That was in the
  // verify output, in `explain`, and in the gate that refuses the pass, and runs drove a
  // browser at a half-built app regardless, because the always-loaded surface never said
  // it. A rule a run breaks before it reads any gate has nowhere else to live. Raised to
  // 30,000 with it; the accounting over there records that the margin against the
  // compiler-led skill's 32,725 is down to 8% and that this argument will not carry a
  // fourth raise.
  assert.ok(Buffer.byteLength(skill) < 30_000, `SKILL.md is ${Buffer.byteLength(skill)} bytes`);
});
