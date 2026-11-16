import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { forgeRoot } from '../scripts/lib/assets.mjs';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));

// A measured run wrote `industry/fixture-plan.json` by hand, applied it, and was told
// `not-required: already authored` — correct, and a dead end. It then tried
// `--apply --reviewed` (blocked: no review written) and `forge fixtures --help` (an
// error). Three round trips to find a sequence two commands long.
test('`forge fixtures --help` answers instead of erroring, and names the editable file', async () => {
  const forge = await forgeRoot();
  const { stdout } = await run(process.execPath, [path.join(forge, 'forge.mjs'), 'fixtures', '--help']);
  const help = JSON.parse(stdout);
  assert.match(help.usage, /forge fixtures/u);
  assert.match(help.rewrite, /planning-response\.json/u);
  assert.match(help.rewrite, /not `industry\/fixture-plan\.json`/u,
    'the file a run reaches for first is the one that has to be ruled out by name');
});

// `--help` must not be swallowed by the unknown-flag refusal it exists to pre-empt, and
// the refusal itself must still fire for a flag that really is unknown.
test('an actually-unknown fixtures flag is still refused', async () => {
  const forge = await forgeRoot();
  await assert.rejects(
    run(process.execPath, [path.join(forge, 'forge.mjs'), 'fixtures', '.', '--restart']),
    error => {
      assert.match(String(error.stderr), /fixtures has no --restart/u);
      return true;
    },
  );
});

test('`not-required` says which file to edit and which command writes it', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/fixtures.mjs'), 'utf8');
  const exit = source.slice(
    source.indexOf("if (request.status === 'not-required') {"),
    source.indexOf("if (request.status !== 'authoring-required') {"),
  );
  assert.ok(exit.length > 0);
  assert.match(exit, /planning-response\.json/u);
  assert.match(exit, /--review/u, 'the response file is written by --review, never by hand');
  assert.match(exit, /--apply --reviewed/u);
  assert.match(exit, /fixture-plan\.json/u,
    'the file that does not work has to be named, or the next run edits it again');
});
