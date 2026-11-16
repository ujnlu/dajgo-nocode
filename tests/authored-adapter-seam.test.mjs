import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDatabaseProvider } from '../packages/shared/scripts/compile-database-provider.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const providerAdaptersRoot = path.resolve(here, '../packages/shared/ProviderAdapters');
const SEAM = 'server/manus-domain/business-rules.ts';

// The generated app is where a business's own rules have to live, and until this seam
// existed there was nowhere in `server/manus-domain/` to put them: every file there is
// copied out of the adapter with `force: true` on each scaffold. A delivered barbershop
// console wrote its overlap refusal, its slot bookkeeping and its account provisioning
// into `repository.ts`, and survived two rebuilds only because the run copied the file to
// /tmp and back by hand. Nothing reported the risk -- all 24 static gates were green
// either way, because they measure the product against its contract and these rules are
// not in it.
async function generatedApp() {
  const root = await mkdtemp(path.join(tmpdir(), 'adapter-seam-'));
  await mkdir(path.join(root, 'server'), { recursive: true });
  await writeFile(
    path.join(root, 'server/routers.ts'),
    "import { router } from './_core/trpc';\n\nexport const appRouter = router({\n});\n",
  );
  await writeFile(
    path.join(root, 'package.json'),
    `${JSON.stringify({ name: 'app', scripts: {}, dependencies: {} }, null, 2)}\n`,
  );
  await writeFile(path.join(root, '.gitignore'), 'node_modules\n');
  return root;
}

const install = root => installDatabaseProvider({
  outputRoot: root,
  providerAdaptersRoot,
  target: { provider: 'local-sqlite', runtimeAuthority: 'server', localOnly: true },
  plan: { contractDigest: 'digest', entities: [], policies: [], stateMachines: [], actions: [], workflows: [], queries: [] },
  fixturePlan: null,
});

test('a first scaffold ships the seam, so the import always resolves', async () => {
  const root = await generatedApp();
  await install(root);
  const stub = await readFile(path.join(root, SEAM), 'utf8');
  assert.match(stub, /export const businessRules/u, 'the seam did not ship');
  assert.match(stub, /never rewrites/u, 'the stub does not say what makes it different');
});

test('a rescaffold keeps the product\'s rules and still replaces the compiler\'s own file', async () => {
  const root = await generatedApp();
  await install(root);

  // What the barbershop run actually wrote, in the two places it could have written it.
  const authored = "import type { BusinessRules } from './business-rules';\n"
    + 'export const businessRules = { beforeCreate: () => undefined };\n';
  await writeFile(path.join(root, SEAM), authored);
  const repositoryPath = path.join(root, 'server/manus-domain/repository.ts');
  const compilerOwned = await readFile(repositoryPath, 'utf8');
  await writeFile(repositoryPath, `${compilerOwned}\n// a hand-written rule, in the file the compiler owns\n`);

  await install(root);

  assert.equal(await readFile(path.join(root, SEAM), 'utf8'), authored,
    'the rescaffold overwrote the product\'s own rules -- the seam bought nothing');
  assert.equal(await readFile(repositoryPath, 'utf8'), compilerOwned,
    'repository.ts was not restored, so a compiler fix would not reach a rebuilt app');
});

// A seam nothing reads is a file, not a seam. Asserted against the adapter source: this
// repo has no TypeScript, and what has to hold is that each hook has a call site.
test('repository.ts calls every hook the seam declares', async () => {
  const domain = path.join(providerAdaptersRoot, 'local-sqlite/server/manus-domain');
  const repository = await readFile(path.join(domain, 'repository.ts'), 'utf8');
  const seam = await readFile(path.join(domain, 'business-rules.ts'), 'utf8');
  const declared = [...seam.matchAll(/^ {2}(before[A-Z]\w+|after[A-Z]\w+)\?\(/gmu)].map(m => m[1]);
  assert.ok(declared.length >= 5, `the seam declares ${declared.length} hooks, expected the five wired ones`);
  for (const hook of declared) {
    assert.ok(repository.includes(`businessRules.${hook}?.(`),
      `\`${hook}\` is declared and never called, so a rule written against it never runs`);
  }
  // Both doors into a state move, or a rule holds until somebody presses the other button.
  const transitions = repository.match(/businessRules\.beforeTransition\?\.\(/gu) ?? [];
  assert.equal(transitions.length, 2,
    'beforeTransition must be called from `transition` and from `applyStateMove`');
});

// The brief is the one file a forge run reads whole, and it is where "what is yours"
// is stated. A seam only the people who already found it know about is a seam nobody
// reaches for -- the delivered console that motivated this one never looked, because
// nothing it read said the file existed.
test('the brief names the seam and every hook it declares', async () => {
  const seam = await readFile(
    path.join(providerAdaptersRoot, 'local-sqlite', SEAM), 'utf8');
  const brief = await readFile(
    path.resolve(here, '../packages/forge/scripts/render-brief.mjs'), 'utf8');
  const section = brief.slice(brief.indexOf('business-rules.ts'), brief.indexOf("push('## Components')"));
  assert.ok(section.length > 0, 'the brief does not mention the seam at all');
  for (const hook of [...seam.matchAll(/^ {2}(before[A-Z]\w+|after[A-Z]\w+)\?\(/gmu)].map(m => m[1])) {
    assert.ok(section.includes(hook), `the brief never names \`${hook}\`, so nothing sends an author to it`);
  }
  // The half a hand-written version got wrong twice.
  assert.match(section, /BOTH doors/u, 'the brief does not say beforeTransition covers both doors');
});
