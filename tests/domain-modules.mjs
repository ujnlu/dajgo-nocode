// Loading a `manus-domain` module in a test runner.
//
// The modules in `ProviderAdapters/local-sqlite/server/manus-domain` import their siblings
// without a file extension, which is what the app's bundler resolves and what every other
// file in that directory does. Node's own ESM resolver does not, so a test that reached one
// by `import('…/action-permissions.ts')` worked only while that module imported nothing but
// types — and silently stopped working the moment it imported a sibling.
//
// That is not a reason to change the import style at the source: the app build is the
// consumer, and bending a template to suit a test is how a template stops matching the
// thing it generates. So the closure is copied to a temp directory with the specifiers
// rewritten, which is the trick `state-machine-selection.test.mjs` already played inline.
// One implementation, because three copies of a loader drift the same way three copies of a
// rule do. `loadDomainModuleDir` exists for the one caller that needs more than the
// namespace objects -- `scheduled-jobs-sqlite.test.mjs` spawns worker processes that import
// the same closure by absolute URL -- so the rewrite still lives here and not there.
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAIN = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
// `manus-domain` sits at `server/manus-domain` in a generated app, so `../../shared/x`
// resolves next to it. The temp closure is flat, so those have to be placed by hand.
const SHARED = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/forge/templates/web-db-user/shared',
);

// Both spellings, because the directory uses both: most modules import a sibling without an
// extension and let the bundler resolve it, while `demo-fixtures.ts`, `period-report.ts`,
// `account-sign-in.ts`, `workflow-bindings.ts` and `database.ts` write `./x.ts` -- which the
// harnesses that copy a hand-picked file list depend on, since they do no rewriting at all.
// Matching only the first spelling meant this loader silently did not follow the second: the
// module was left importing a file that was never copied, and the closure was incomplete.
const SIBLING = /from '\.\/([a-z0-9-]+)(?:\.ts)?'/gu;
const SHARED_IMPORT = /from '\.\.\/\.\.\/shared\/([a-z0-9-]+)(?:\.ts)?'/gu;

const rewrite = (text) =>
  text.replace(SIBLING, "from './$1.ts'").replace(SHARED_IMPORT, "from '../shared/$1.ts'");

// Follows the sibling imports rather than taking a list, so a module that grows a
// dependency does not also have to be added to every test that loads it.
async function collect(name, seen, shared) {
  if (seen.has(name)) return;
  const text = await readFile(path.join(DOMAIN, `${name}.ts`), 'utf8');
  seen.set(name, rewrite(text));
  for (const [, module] of text.matchAll(SHARED_IMPORT)) shared.add(module);
  for (const [, sibling] of text.matchAll(SIBLING)) await collect(sibling, seen, shared);
}

export async function loadDomainModule(name) {
  return (await loadDomainModules([name]))[name];
}

export async function loadDomainModules(names) {
  return (await loadDomainModuleDir(names)).modules;
}

// Returns the temp directory alongside the loaded namespaces, for callers that have to hand
// the same closure to something other than their own `import` -- a child process, say.
// `dir` is a directory path; `${pathToFileURL(dir)}/` plus `name.ts` is what a worker imports.
export async function loadDomainModuleDir(names) {
  const seen = new Map();
  const shared = new Set();
  for (const name of names) await collect(name, seen, shared);
  const dir = await mkdtemp(path.join(tmpdir(), 'manus-domain-'));
  const domain = path.join(dir, 'manus-domain');
  await mkdir(domain);
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  for (const [name, text] of seen) await writeFile(path.join(domain, `${name}.ts`), text);
  for (const name of shared) {
    await mkdir(path.join(dir, 'shared'), { recursive: true });
    await writeFile(
      path.join(dir, 'shared', `${name}.ts`),
      rewrite(await readFile(path.join(SHARED, `${name}.ts`), 'utf8')),
    );
  }
  const modules = {};
  for (const name of names) modules[name] = await import(path.join(domain, `${name}.ts`));
  return { modules, dir: domain };
}
