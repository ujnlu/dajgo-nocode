import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  isGeneratedBarrel,
  materializeImportClosure,
  resolveImportClosure,
} from '../packages/shared/scripts/copy-component-closure.mjs';
import {
  copiedAssetReachabilityProblems,
  pruneUnreachableCopies,
} from '../packages/shared/scripts/component-materialization.mjs';

async function library() {
  const root = await mkdtemp(path.join(tmpdir(), 'lib-'));
  await mkdir(path.join(root, 'shared'), { recursive: true });
  await mkdir(path.join(root, 'core/Widget'), { recursive: true });
  await writeFile(path.join(root, 'shared/Used.tsx'), 'export const Used = 1;\n');
  await writeFile(path.join(root, 'shared/Spare.tsx'), 'export const Spare = 2;\n');
  await writeFile(
    path.join(root, 'shared/index.ts'),
    'export * from "./Used";\nexport * from "./Spare";\n',
  );
  await writeFile(
    path.join(root, 'core/Widget/index.tsx'),
    'import { Used } from "../../shared";\nexport const Widget = () => Used;\n',
  );
  return root;
}

async function app(libRoot) {
  const root = await mkdtemp(path.join(tmpdir(), 'app-'));
  const src = path.join(root, 'client/src');
  await mkdir(src, { recursive: true });
  await writeFile(
    path.join(src, 'main.tsx'),
    'import { Widget } from "@/manus-business-components/core/Widget";\nexport default Widget;\n',
  );
  await materializeImportClosure({
    sourceRoot: libRoot,
    outputRoot: path.join(src, 'manus-business-components'),
    entries: ['core/Widget/index.tsx'],
    appRoot: root,
  });
  return root;
}

test('a body-free re-export file is machinery, a component index is not', () => {
  assert.equal(isGeneratedBarrel('export * from "./A";\nexport * from "./B";\n'), true);
  assert.equal(isGeneratedBarrel('export { A } from "./A";\n'), true);
  assert.equal(isGeneratedBarrel('import { x } from "./x";\nexport const C = () => x;\n'), false);
  assert.equal(isGeneratedBarrel('export const C = 1;\nexport * from "./A";\n'), false);
});

test('a stale barrel refreshes instead of being frozen as an adaptation', async () => {
  const libRoot = await library();
  const appRoot = await app(libRoot);
  const barrel = path.join(appRoot, 'client/src/manus-business-components/shared/index.ts');
  // Any out-of-ledger write — a whole-directory copy, a leftover from an earlier run.
  await writeFile(barrel, await readFile(path.join(libRoot, 'shared/index.ts'), 'utf8'));
  const result = await materializeImportClosure({
    sourceRoot: libRoot,
    outputRoot: path.join(appRoot, 'client/src/manus-business-components'),
    entries: ['core/Widget/index.tsx'],
    appRoot,
  });
  assert.deepEqual(result.adapted, []);
  assert.ok(!(await readFile(barrel, 'utf8')).includes('./Spare'));
});

test('walking the generated tree survives a reference prune already removed', async () => {
  const libRoot = await library();
  const appRoot = await app(libRoot);
  const businessRoot = path.join(appRoot, 'client/src/manus-business-components');
  await writeFile(
    path.join(businessRoot, 'shared/index.ts'),
    'export * from "./Used";\nexport * from "./Gone";\n',
  );
  // The library walk must still refuse a dangling reference: there it is a real defect.
  await assert.rejects(
    resolveImportClosure({ sourceRoot: businessRoot, entries: ['core/Widget/index.tsx'] }),
    /Missing component import: \.\/Gone/,
  );
  const tolerant = await resolveImportClosure({
    sourceRoot: businessRoot,
    entries: ['core/Widget/index.tsx'],
    tolerateMissingModules: true,
  });
  assert.ok(!tolerant.files.some(file => file.includes('Gone')));
});

test('prune repairs the barrel it orphaned, so the gate stops reporting it', async () => {
  const libRoot = await library();
  const appRoot = await app(libRoot);
  const barrel = path.join(appRoot, 'client/src/manus-business-components/shared/index.ts');
  await writeFile(barrel, 'export * from "./Used";\nexport * from "./Gone";\n');
  const { pruned } = await pruneUnreachableCopies(appRoot);
  assert.ok(pruned.includes('client/src/manus-business-components/shared/index.ts'));
  assert.ok(!(await readFile(barrel, 'utf8')).includes('./Gone'));
  const problems = await copiedAssetReachabilityProblems(appRoot);
  assert.ok(!problems.some(problem => problem.includes('Missing component import')));
});
