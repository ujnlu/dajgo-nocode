// The four answers a run should get without paying for a scaffold.
//
// `--database-tool` and `--runtime` are passed straight through to forge, which validates
// them in `bootstrap-selection.mjs` *after* resolving the pack and writing the selection.
// So a wrong value costs a scaffold's 18-49s to be told it was wrong, and neither list is
// guessable: a recorded run typed `--database-tool drizzle --runtime node`, naming the ORM
// this template actually uses and the runtime it actually runs on.
//
// That run paid four round trips to assemble one answer:
//
//   --runtime node                -> RUNTIME_TARGET_INVALID (a scaffold spin-up)
//   scaffold --help               -> `No brief at <cwd>/forge/brief.json` — `--help` was
//                                    read as the run root, so the answer was about a root
//                                    nobody meant
//   --database-tool drizzle       -> DATABASE_CAPABILITY_INVALID (another spin-up)
//   --database-tool execute_sql   -> preflight: `Database provider mysql is not
//                                    installable by this Skill` — after a *second* run
//                                    root had been briefed and derived for it
//
// The last one is the expensive one and the one nothing documented: the flag is accepted
// and the provider may not exist.
//
// `ProviderAdapters/` used to hold exactly one adapter, and the refusal was written as a
// constant saying so. That constant is what this test now refuses to re-encode: which
// adapters exist is a fact about the directory, the directory has since grown, and a test
// asserting "execute_sql is always refused" would go red on the arrival of the very thing
// it was protecting against. So the expectation is read off `ProviderAdapters/` per tool
// -- absent means refused by name, present means let through -- and the test says the same
// thing before and after any adapter lands.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { mkdir, writeFile } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import { requestHash } from '../scripts/delivery-decision.mjs';

import { commandUsage } from '../scripts/commands.mjs';

const run = promisify(execFile);
const here = path.dirname(new URL(import.meta.url).pathname);
const CLI = path.join(here, '..', 'nocode.mjs');

async function deliveryRoot() {
  const root = await scratchDir('scaffold-flags-');
  const request = 'Build a server-backed equipment register. Staff create and update equipment records; the server persists the authoritative shared register.';
  await mkdir(path.join(root, 'forge'));
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify({
    schemaVersion: 1, requestHash: requestHash(request), mode: 'server',
    evidence: [{start: 0, end: request.length, text: request, scope: 'current', purpose: 'business-authority', mode: 'server'}],
  }));
  return root; // Deliberately no brief: flag validation must run before scaffold.
}

async function nocode(...args) {
  try {
    const { stdout } = await run(process.execPath, [CLI, ...args]);
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.code ?? 1, stdout: String(error.stdout ?? '') };
  }
}

test('`scaffold --help` answers about scaffold, not about a run root named --help', async () => {
  const { code, stdout } = await nocode('scaffold', '--help');

  assert.equal(code, 0);
  assert.match(stdout, /nocode scaffold <root>/u);
  assert.doesNotMatch(stdout, /brief\.json/u, '`--help` was read as the positional root again');
  // The values are the whole reason this exists.
  assert.match(stdout, /auto\|local\|remote/u);
  assert.match(stdout, /local-sqlite/u);
});

test('every command answers its own --help', async () => {
  for (const command of ['brief', 'derive', 'fixtures', 'verify']) {
    const { code, stdout } = await nocode(command, '--help');
    assert.equal(code, 0, `${command} --help exited ${code}`);
    assert.match(stdout, new RegExp(`nocode ${command}`, 'u'));
  }
});

test('an invalid flag value is refused here, naming the values, without a scaffold', async () => {
  for (const [flag, value] of [['--runtime', 'node'], ['--database-tool', 'drizzle']]) {
    const { code, stdout } = await nocode('scaffold', await deliveryRoot(), flag, value);
    const answer = JSON.parse(stdout);

    assert.equal(code, 1);
    assert.equal(answer.status, 'blocked');
    assert.match(answer.error, /NOCODE_FLAG_INVALID/u);
    assert.ok(answer.error.includes(`${flag} ${value}`), `the answer does not name what was typed: ${answer.error}`);
    // Refused before forge is spawned: forge would have reported a missing brief for this
    // root long before it reached its own flag validation.
    assert.doesNotMatch(stdout, /brief\.json|RUNTIME_TARGET_INVALID|DATABASE_CAPABILITY_INVALID/u);
  }
});

test('a valid flag is refused exactly when its provider adapter is absent', async t => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { access } = await import('node:fs/promises');
  const adapters = path.join((await assetPaths()).root, 'ProviderAdapters');

  for (const [tool, provider, label] of [
    ['execute_sql', 'mysql', 'MySQL'],
    ['supabase_execute_sql', 'supabase-postgres', 'Postgres'],
  ]) {
    const present = await access(path.join(adapters, provider)).then(() => true, () => false);
    const { code, stdout } = await nocode('scaffold', await deliveryRoot(), '--database-tool', tool);
    const answer = JSON.parse(stdout);
    if (present) {
      // Let through to forge, which then fails on this fixture's missing brief -- reaching
      // forge is the evidence the flag validator did not stop here.
      assert.doesNotMatch(stdout, /NOCODE_DATABASE_PROVIDER_UNAVAILABLE/u,
        `${provider} is installed and the flag was still refused for having no adapter`);
      t.diagnostic(`ProviderAdapters/${provider} is installed; --database-tool ${tool} passes through`);
      continue;
    }
    assert.equal(code, 1);
    assert.match(answer.error, /NOCODE_DATABASE_PROVIDER_UNAVAILABLE/u);
    assert.match(answer.error, new RegExp(label, 'u'));
    // Names the directory that would fix it, rather than a claim about the tree.
    assert.match(answer.error, new RegExp(`ProviderAdapters/${provider}`, 'u'));
    // The handover sentence, because the honest answer is to build on the local provider
    // and say the transport did not come from the request.
    assert.match(answer.decide, /handover/u);
  }
});

test('the default path is untouched: no flag, no refusal', async () => {
  // The authorized fixture has no brief, so this must fail *later* than the flag check --
  // reaching forge is the evidence the validator let it through.
  const { stdout } = await nocode('scaffold', await deliveryRoot());

  assert.doesNotMatch(stdout, /NOCODE_FLAG_INVALID|NOCODE_DATABASE_PROVIDER_UNAVAILABLE/u);
});

test('the documented values are the validated values', async () => {
  const help = commandUsage('scaffold');
  const runtimes = /--runtime ([a-z|-]+)/u.exec(help);
  const tools = /--database-tool ([a-z_|-]+)/u.exec(help);
  assert.ok(runtimes && tools, `the notes moved: ${help}`);

  // Each documented value has to survive the validator, or the help is telling a run to
  // type something this refuses.
  for (const value of runtimes[1].split('|')) {
    const { stdout } = await nocode('scaffold', await deliveryRoot(), '--runtime', value);
    assert.doesNotMatch(stdout, /NOCODE_FLAG_INVALID/u, `--runtime ${value} is documented and refused`);
  }
  for (const value of tools[1].split('|')) {
    const { stdout } = await nocode('scaffold', await deliveryRoot(), '--database-tool', value);
    assert.doesNotMatch(stdout, /NOCODE_FLAG_INVALID/u, `--database-tool ${value} is documented and refused`);
  }
});
