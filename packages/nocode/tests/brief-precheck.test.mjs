// Pasted from a real run on a Mac install, against a fresh `d11/`:
//
//   Error: No brief at …/d11/forge/brief.json. Run `forge brief` first.
//       at loadBrief (…/vendor/dajgo-forge/scripts/stages.mjs:47:13)
//
// forge throws that uncaught, so stdout is empty, so this layer relayed `forgeResult: null`
// plus the stack. Three things were wrong with the one sentence in it that was advice:
// `forge` is not on PATH in a nocode install; `brief` cannot be run the way "Run forge
// brief first" implies, because it needs the request itself on stdin; and the root is the
// likeliest thing actually wrong, which that sentence cannot say because forge does not
// know this run has other roots.
//
// So it is a precheck, not a better error: the states below want different answers, and
// only some of them are "run brief". A root that ran `derive` first is the one that reads
// as briefed and is not -- `derive` writes a `forge/brief.json` of its own -- and it is
// the case forge's own message could never have got right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scaffold } from '../scripts/scaffold.mjs';
import { scratchDir } from './paths.mjs';

test('a root that was never briefed is told to brief it, with the request', async () => {
  const root = await scratchDir('precheck-');
  const result = await scaffold(root, { skipInstall: true });
  assert.equal(result.status, 'blocked');
  assert.equal(result.stage, 'brief-missing');
  // The command as this CLI spells it, and with the flag without which it fails again.
  assert.match(result.fix, /nocode brief/u);
  assert.match(result.fix, /--prompt-stdin/u);
  assert.match(result.fix, /request itself on stdin/u);
  assert.doesNotMatch(result.fix, /`forge brief`/u);
  // And it never reached forge: the precheck is what makes this cheap and specific.
  assert.equal(result.forgeResult, undefined);
  await rm(root, { recursive: true, force: true });
});

test('a root carrying an app but no brief is a copied root, not an unbriefed one', async () => {
  // Re-briefing it resolves a fresh pack over an app that already exists. The fix is to
  // bring `forge/` along, or to stop trying to scaffold and just change what is there.
  const root = await scratchDir('precheck-');
  await mkdir(path.join(root, 'generated-app/industry'), { recursive: true });
  await writeFile(path.join(root, 'generated-app/industry/final-app-definition.json'), '{"app":{}}');
  const result = await scaffold(root, { skipInstall: true });
  assert.equal(result.stage, 'brief-missing');
  assert.match(result.why, /copied here without its `forge\/` directory/u);
  assert.match(result.fix, /nocode summary/u, 'and the way to work on the app that is here');
  assert.doesNotMatch(result.fix, /nocode brief/u, 'briefing this root is the wrong answer');
  await rm(root, { recursive: true, force: true });
});

test('a root where brief already failed is not told to run brief again', async () => {
  // Telling somebody to run the command they just ran is telling them to repeat a failure.
  const root = await scratchDir('precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/nocode-flow.log'),
    '# header\n2026-08-31T06:59:27.409Z brief fail cmd=0.1s gap=-\n');
  const result = await scaffold(root, { skipInstall: true });
  assert.equal(result.stage, 'brief-missing');
  assert.match(result.why, /last attempt failed/u);
  assert.match(result.fix, /read why `brief` refused before re-running/u);
  assert.match(result.fix, /nocode derive/u, 'a request no pack covers is authored, not re-briefed');
  await rm(root, { recursive: true, force: true });
});

test('a brief that succeeded and then had its file removed still reads as unbriefed', async () => {
  // The verdict only redirects the advice when the last attempt failed. A log saying `ok`
  // over a missing brief.json is a deleted file, and running brief again is right.
  const root = await scratchDir('precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/nocode-flow.log'),
    '2026-08-31T06:00:00.000Z brief fail cmd=0.1s gap=-\n2026-08-31T06:01:00.000Z brief ok cmd=0.3s gap=1.0s\n');
  const result = await scaffold(root, { skipInstall: true });
  assert.match(result.fix, /nocode brief/u, 'the last attempt is the one that counts');
  await rm(root, { recursive: true, force: true });
});

test('a root that derived without briefing is told to brief it, not that it is unbriefed', async () => {
  // The state a real run produced: `nocode derive <fresh root> --stdin` returns ok, and the
  // scaffold after it died inside forge with `ENOENT ... forge/user-prompt.md` and a node
  // stack, because `derive` writes a provisional `forge/brief.json` of its own and the
  // gate here only asked about that file. Both are asserted: the brief being present is
  // the whole reason the old check passed.
  const root = await scratchDir('precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/brief.json'), '{"packs":["tob/x"]}');
  const result = await scaffold(root, { skipInstall: true });
  assert.equal(result.status, 'blocked');
  assert.equal(result.stage, 'request-missing', 'not `brief-missing`: the brief is on disk');
  assert.match(result.detail, /forge\/user-prompt\.md/u, 'names the file forge actually reads');
  assert.match(result.fix, /nocode brief/u);
  assert.match(result.fix, /--prompt-stdin/u);
  assert.match(result.fix, /not a restart/u, 'briefing after derive keeps the derived pack');
  // And it never reached forge, which is the whole point: the ENOENT this replaces came
  // out of a spawned forge with an empty stdout.
  assert.equal(result.forgeResult, undefined);
  await rm(root, { recursive: true, force: true });
});

test('a briefed root with its request on disk is not stopped', async () => {
  // The guard has to stay a guard: adding the second file to the check must not turn an
  // ordinary `brief` -> `scaffold` into a refusal. Asserted on the precheck's own verdict
  // rather than on a scaffold that would go on to spawn forge.
  const root = await scratchDir('precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/brief.json'), '{"packs":["tob/x"]}');
  await writeFile(path.join(root, 'forge/user-prompt.md'), 'a request\n');
  const result = await scaffold(root, { skipInstall: true });
  assert.notEqual(result.stage, 'brief-missing');
  assert.notEqual(result.stage, 'request-missing');
  await rm(root, { recursive: true, force: true });
});
