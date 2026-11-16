import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// `industry/fixture-plan.json` is the one file the generated server reads at runtime --
// everything else about the domain is compiled into `server/manus-domain/plan.ts` and
// bundled. It has to stay a read, because `forge fixtures --apply` authors it after the
// app is scaffolded and it must take effect on the next boot without a recompile. What
// it cannot stay is fatal: `ensureLocalInitialData` runs at import of the router, so a
// plan that was never authored, or a `node dist/index.js` launched from a directory
// other than the app root, ended the process before the first request with a bare
// ENOENT stack naming a path nobody could tell was cwd-relative.
//
// The adapter is TypeScript and this package installs no compiler, so the source is
// read here; the behaviour it asserts was exercised against the transpiled function.

const seed = () => readFile(
  new URL(
    '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/demo-seed.ts',
    import.meta.url,
  ),
  'utf8',
);

test('a missing fixture plan warns with the resolved path instead of killing boot', async () => {
  const source = await seed();
  const reader = /export function readInitialDataPlan\(\)[\s\S]*?\n}\n/.exec(source)?.[0] ?? '';

  assert.match(reader, /code !== 'ENOENT'\) throw error/, 'only ENOENT is survivable');
  assert.match(reader, /console\.warn\(/, 'a skipped seed has to say so');
  assert.match(reader, /\$\{resolved\}/, 'the warning names the absolute path it looked at');
  assert.match(
    reader,
    /resolved against the working directory/,
    'the warning has to explain why the path is what it is, not just that it is missing',
  );
  assert.match(reader, /return null;/, 'the server still serves');
});

test('a malformed fixture plan names the file rather than the parser position alone', async () => {
  const source = await seed();
  const reader = /export function readInitialDataPlan\(\)[\s\S]*?\n}\n/.exec(source)?.[0] ?? '';

  assert.match(
    reader,
    /is not valid JSON: \$\{\(error as Error\)\.message\}/,
    'the parse failure carries both the file and the reason',
  );
});

test('the seed consumes the guarded reader, not a bare readFileSync', async () => {
  const source = await seed();
  const guarded = /export function ensureLocalInitialData\(\)[\s\S]*?const fixtures =/.exec(source)?.[0] ?? '';

  assert.match(guarded, /const fixturePlan = readInitialDataPlan\(\);/);
  assert.match(guarded, /if \(!fixturePlan\) return;/, 'no plan means no seeding, not a crash');
  assert.doesNotMatch(guarded, /readFileSync/, 'the unguarded read must not come back');
});
