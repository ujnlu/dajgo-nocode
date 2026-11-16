import test from 'node:test';
import assert from 'node:assert/strict';
import { staticVerdictAdvice } from '../scripts/verify.mjs';

// forge's `--static` verdict over a nocode app is always `blocked`, because `projection`
// and `authorship` are waived rather than passed — so the `next` line it writes is always
// the failing one. Spreading forge's result and overriding only `status` carried that line
// onto every green run this skill has ever reported: `"status": "ok"`, a results list with
// no `fail` in it, and `Fix the failing static gates, then rerun forge verify` underneath.
const green = [
  { gate: 'typecheck', status: 'pass' },
  { gate: 'navigation-access', status: 'pass', detail: '默认角色 client 可达 8/10 个导航目的地' },
  { gate: 'locale', status: 'skip', detail: 'pt-BR is written in Latin script' },
  { gate: 'capabilities', status: 'warn' },
];

test('a green verdict says what to do with a green verdict', () => {
  const advice = staticVerdictAdvice('./app', green);
  assert.doesNotMatch(advice.next, /failing/u, 'nothing is failing; there is nothing to fix');
  // SKILL.md starts `preview` *before* the static gates, so the green line confirms a URL
  // somebody is already looking at rather than announcing one. It still names the command,
  // because a run whose server died has to be told how to get it back.
  assert.match(advice.next, /nocode preview \.\/app/u, 'the command stays reachable from here');
  assert.match(advice.next, /if none is running/u, 'but it is the recovery, not the next step');
  assert.doesNotMatch(
    advice.next, /^Static gates pass\. `nocode preview/u,
    'the green step is not "now open the product" — the product has been open since `fixtures`',
  );
  assert.match(advice.next, /--browser/u, 'and the opt-in is where the extra confidence lives');
  // Not forge's own green line: a nocode run is not "unverified until the browser pass",
  // that pass is opt-in by design and saying otherwise contradicts SKILL.md.
  assert.doesNotMatch(advice.next, /not verified until/u);
  assert.equal(advice.ask, undefined, 'no gate is failing, so no `explain` line exists to run');
});

test('a blocked verdict names the gates that are actually failing', () => {
  const advice = staticVerdictAdvice('./app', [
    ...green,
    { gate: 'navigation-access', status: 'fail', detail: '默认角色 client 可达 6/16' },
    { gate: 'seeding', status: 'fail', explain: 'nocode explain seeding' },
  ]);
  assert.match(advice.next, /navigation-access, seeding/u, 'a reader must not have to find them');
  assert.doesNotMatch(advice.next, /typecheck/u, 'a passing gate is not in the repair list');
  // `ask` is forge's own line about `explain`, and it is worth its bytes only while a
  // failing gate carries one.
  assert.equal('ask' in advice, false, 'a failing gate carries `explain`, so forge\'s line stands');
  assert.equal(
    staticVerdictAdvice('./app', [{ gate: 'seeding', status: 'fail' }]).ask, undefined,
    'and it is dropped when no failing gate has an `explain` to run',
  );
});
