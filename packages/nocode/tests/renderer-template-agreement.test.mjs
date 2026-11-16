import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { assertBusinessExports, exportedNames, importedNames } from '../scripts/render-app.mjs';
import { scratchDir, templateFile } from './paths.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const FRAGMENT_ROOT = path.resolve(here, '../template-fragment');

// The renderer and the template are two halves of one product shipping from two installs,
// and until this check existed nothing compared them. A measured run scaffolded through a
// second forge install whose `business/index.ts` predated `navigationRolesFor`,
// `viewReachableBy` and `useRecordsAcross`, and read the result as sixty renderer bugs:
// five measured minutes hand-adding those three functions to six generated files that the
// next scaffold rewrites, before the cause surfaced.
//
// The first test is the premise -- the pair *this* repo ships has to agree, or the check
// below is a gate on a state the skill itself is in. The second is the mechanism: a
// template missing one name has to be something the check can still see.
test('every name these structures import from @/business, the shipped template exports', async () => {
  const businessDir = await templateFile('client/src/business');
  const available = await exportedNames(businessDir, 'index');
  assert.ok(available.size > 20, `read ${available.size} exports from ${businessDir}`);

  const required = new Set();
  const structures = path.join(FRAGMENT_ROOT, 'structures');
  for (const file of await readdir(structures)) {
    const source = await import('node:fs/promises').then(fs => fs.readFile(path.join(structures, file), 'utf8'));
    for (const name of importedNames(source)) required.add(name);
  }
  assert.ok(required.size > 10, `read ${required.size} imported names from ${structures}`);

  const missing = [...required].filter(name => !available.has(name)).sort();
  assert.deepEqual(missing, [],
    'these structures would fail typecheck in an app scaffolded from this template');
});

test('a template one name behind the renderer is refused by name, not by typecheck', async () => {
  const appRoot = await scratchDir('nocode-template-agreement-');
  const businessDir = path.join(appRoot, 'client/src/business');
  await mkdir(businessDir, { recursive: true });
  await writeFile(path.join(businessDir, 'index.ts'), "export * from './records';\nexport { ViewNav } from './ViewNav';\n");
  await writeFile(path.join(businessDir, 'records.ts'), 'export function useRecords() {}\n');
  await writeFile(path.join(businessDir, 'ViewNav.tsx'), 'export function ViewNav() {}\n');
  const page = path.join(appRoot, 'page.tsx');
  await writeFile(page, "import { useRecords, useRecordsAcross } from '@/business';\n");

  await assert.rejects(
    () => assertBusinessExports(appRoot, [page]),
    error => {
      assert.match(error.message, /NOCODE_TEMPLATE_BEHIND_RENDERER/u);
      assert.match(error.message, /useRecordsAcross/u, 'the missing name is the whole finding');
      assert.ok(!/useRecords\b(?![A-Za-z])/u.test(error.message.replace(/useRecordsAcross/gu, '')),
        'a name the template does export must not be reported');
      return true;
    },
  );

  // The same app once the template catches up: `export *` has to be followed, or every
  // run of an ordinary product fails a check about a problem it does not have.
  await writeFile(path.join(businessDir, 'records.ts'),
    'export function useRecords() {}\nexport function useRecordsAcross() {}\n');
  await assertBusinessExports(appRoot, [page]);
});

// A business layer this check cannot read is a different app, not a broken one.
test('an unreadable business layer is silence, not a refusal', async () => {
  const appRoot = await scratchDir('nocode-template-agreement-absent-');
  const page = path.join(appRoot, 'page.tsx');
  await mkdir(appRoot, { recursive: true });
  await writeFile(page, "import { whateverThisIs } from '@/business';\n");
  await assertBusinessExports(appRoot, [page]);
});
