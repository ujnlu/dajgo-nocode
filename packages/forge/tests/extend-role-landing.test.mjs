// `roleLandingViews` was derive-only: `extend` had no code path for the key at all, so a
// payload carrying only it was refused as empty and one carrying it beside a view had it
// silently dropped. Moving a role's home redirect cost a full `redomain` — replaying the
// whole domain to change one string.
//
// The measured case is the delivery protocol every evaluated request ends with: a table
// naming each eval account's expected landing, almost always `/dashboard`. A product that
// sent its accountant to the journal list instead had no command that could correct it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(path.join(ROOT, 'scripts/extend-contract.mjs'), 'utf8');

test('a landing-only payload is something to add', () => {
  assert.match(source, /const landingMoves = Object\.keys\(payload\.roleLandingViews \?\? \{\}\)\.length > 0/u);
  const guard = source.slice(source.indexOf('const roleGrants ='), source.indexOf('nothing to add'));
  assert.match(guard, /&& !landingMoves/u, '判空还是没算上它，landing-only 的载荷照旧被拒');
});

test('the key is actually applied, per role, keeping the ones this payload does not name', () => {
  assert.match(source, /app\.roleLandingViews = \{ \.\.\.\(app\.roleLandingViews \?\? \{\}\), \[role\]: view \}/u,
    '整块替换会把这次没点名的角色的落点抹掉');
});

test('a landing naming no View is refused, not written', () => {
  const block = source.slice(source.indexOf('const landings = payload.roleLandingViews'));
  assert.match(block.slice(0, 1200), /throw new ExtendError\(unknown\)/u,
    '指向不存在视图的落点是一次跳进 404 的重定向');
});

test('what moved is reported — a silent move looks exactly like the key being dropped', () => {
  assert.match(source, /roleLandings: movedLandings/u);
});
