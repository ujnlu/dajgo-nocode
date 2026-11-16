import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { staticGateState } from '../scripts/preview.mjs';
import { scratchDir } from './paths.mjs';

// `preview` now runs *before* `verify` — it reads nothing the static gates write, so ordering
// it after them was sequence rather than dependency, and it cost the person waiting 3m15s
// (median over 162 recorded runs). The price of that move is that the URL can serve a page
// `verify` is about to reject, so the command has to say which of those two it is handing over.
//
// Asserted here rather than by reading the wording in SKILL.md: the sentence a run has to say
// is only true if this function can tell the two states apart, and a text assertion would pass
// on a function that always answered `verified`.
const ledger = async lines => {
  // 走 `scratchDir` 而不是裸 `mkdtemp`：它把目录登记进进程退出时的清扫器，所以一个中途
  // 抛出的用例不会把 /tmp 留下。第 65 行那个 `tmpdir()` 拼出来的路径**不建目录**，它要的
  // 就是「不存在」这件事，所以不归这条约定管。
  const root = await scratchDir('nocode-gatestate-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(
    path.join(root, 'forge/nocode-flow.log'),
    `${lines.map((line, index) => `2026-09-07T0${index}:00:00.000Z ${line} cmd=1.0s gap=0.1s`).join('\n')}\n`,
  );
  return root;
};

test('a URL the static gates have never seen is not handed over as verified', async () => {
  const root = await ledger(['brief ok', 'derive ok', 'scaffold ok', 'fixtures ok']);
  try {
    const state = await staticGateState(root);
    assert.equal(state.verified, false);
    assert.match(state.note, /have not run/u, 'the note is what the run repeats to the person');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a green verify with nothing changed after it is verified', async () => {
  const root = await ledger(['scaffold ok', 'fixtures ok', 'verify ok', 'preview ok']);
  try {
    assert.deepEqual(await staticGateState(root), { verified: true });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a failing verify is not laundered into an unverified-but-quiet URL', async () => {
  const root = await ledger(['scaffold ok', 'fixtures ok', 'verify fail']);
  try {
    const state = await staticGateState(root);
    assert.equal(state.verified, false);
    assert.match(state.note, /rejected/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

// The case the whole field exists for: the gates passed, and then the app changed. A run that
// reported the old green here would be citing a verdict about pages that are no longer served.
test('work after the last green verify makes the URL unverified again, and names it', async () => {
  const root = await ledger(['verify ok', 'fixtures ok', 'redomain ok', 'preview ok']);
  try {
    const state = await staticGateState(root);
    assert.equal(state.verified, false);
    assert.match(state.note, /fixtures/u, 'the note names what changed');
    assert.match(state.note, /redomain/u);
    assert.doesNotMatch(state.note, /preview/u, 'starting a server is not a change to the build');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an unreadable ledger answers `unknown`, never `verified`', async () => {
  const state = await staticGateState(path.join(tmpdir(), 'nocode-gatestate-absent'));
  assert.equal(state.verified, null, 'absence of a ledger is not evidence of a green one');
  assert.notEqual(state.verified, true);
});
