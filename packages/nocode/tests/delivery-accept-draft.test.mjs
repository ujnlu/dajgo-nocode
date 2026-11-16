import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  autoAcceptedDecision, validateDeliveryDecision, deliveryCommand,
} from '../scripts/delivery-decision.mjs';
import { scratchDir } from './paths.mjs';

// `delivery` costs 2m14s per run and 100% of it is model time — a round spent annotating a
// draft whose per-span annotations reach no compiler at all. Only `mode` leaves this module,
// and its one consumer is a two-valued gate. So the round is skippable exactly where the
// request itself carries nothing an author would have to weigh.
//
// The calibration that made it safe, and the reason the refusal is wide rather than narrow:
// across 156 real requests in this repo, 154 of 154 frozen decisions chose `server` — but the
// gate that would catch a wrong one (`DELIVERY_SERVER_EXCLUDED`) fired on *none* of them, so
// its true-positive rate is untested. This path therefore does not lean on it: any signal at
// all, and the author decides.
const withRequest = async text => {
  const root = await scratchDir('nocode-delivery-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), text);
  return root;
};

const PLAIN = '做一个小型宠物医院预约管理系统：管理员维护医生和诊室，前台登记宠物主人和宠物。';

test('a request with no delivery signal is accepted as `server`, and the decision validates', async () => {
  const attempt = autoAcceptedDecision(PLAIN);
  assert.equal(attempt.refused, undefined);
  assert.equal(attempt.decision.mode, 'server');
  // The decision is not trusted because this module built it — it goes through the same
  // validator an authored file does.
  const verdict = validateDeliveryDecision(PLAIN, attempt.decision);
  assert.equal(verdict.status, 'ok');
  assert.equal(verdict.delivery, 'server');
  assert.equal(verdict.semanticReview, 'required', 'skipping the typing does not skip the responsibility');
});

// Each of these is a sentence an author would have had to weigh. None may be auto-accepted.
for (const [label, text] of [
  ['an explicit server exclusion', '做一个待办清单，纯前端实现，不需要后端。'],
  ['a browser-local data layer', '做一个记账本，数据存在 localStorage 里就行。'],
  ['offline-first', '做一个巡检 App，离线优先，网络恢复后同步。'],
  ['English front-end-only', 'Build a front-end-only dashboard, no back-end.'],
]) {
  test(`${label} refuses the shortcut and hands back the draft`, async () => {
    const attempt = autoAcceptedDecision(text);
    assert.ok(attempt.refused?.length, 'the signal must be named, not silently overridden');
    assert.equal(attempt.decision, undefined, 'a refused request gets no decision at all');
    const root = await withRequest(text);
    const result = await deliveryCommand(root, undefined, { acceptDraft: true });
    assert.equal(result.status, 'needs-decision');
    assert.equal(result.code, 'DELIVERY_SIGNALS_NEED_AN_AUTHOR');
    assert.ok(result.draft?.evidence?.length, 'and the draft it would have annotated');
  });
}

test('the accepted decision is written to the root and says it was not reviewed per span', async () => {
  const root = await withRequest(PLAIN);
  const result = await deliveryCommand(root, undefined, { acceptDraft: true });
  assert.equal(result.status, 'ok');
  assert.equal(result.autoAccepted, true);
  assert.equal(result.spans, 'whole-request');
  assert.match(result.disclose, /without a per-span review/u);
  assert.equal(result.semanticReview, 'required');
  const frozen = JSON.parse(await readFile(path.join(root, 'forge/delivery-decision.json'), 'utf8'));
  assert.equal(frozen.mode, 'server');
  assert.equal(frozen.evidence.length, 1, 'one span over the whole request, not a per-line pretence');
});

// A real `user-prompt.md` is a file: it has a trailing newline, and sometimes a leading one.
// The span offsets are UTF-16 code units into the exact request bytes, and the validator
// checks all three of ordering, exactness and full non-whitespace coverage — so whitespace at
// either end is where a hand-rolled span construction breaks. Measured over the 156 real
// requests in this repo, zero constructions failed; these pin the two shapes that would.
for (const [label, text] of [
  ['a trailing newline', `${PLAIN}\n`],
  ['leading and trailing blank lines', `\n\n${PLAIN}\n\n`],
  ['CRLF line endings', `${PLAIN}\r\n第二行需求。\r\n`],
]) {
  test(`the span survives ${label}`, () => {
    const attempt = autoAcceptedDecision(text);
    assert.equal(attempt.refused, undefined);
    assert.equal(validateDeliveryDecision(text, attempt.decision).status, 'ok');
  });
}

test('without the flag nothing changes — the draft still comes back for an author', async () => {
  const root = await withRequest(PLAIN);
  const result = await deliveryCommand(root, undefined);
  assert.equal(result.status, 'needs-decision');
  assert.equal(result.autoAccepted, undefined);
  assert.equal(result.code, undefined, 'the plain draft path is not the refusal path');
});
