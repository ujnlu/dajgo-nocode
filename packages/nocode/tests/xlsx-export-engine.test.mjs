import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { capabilityPlan, applyCapabilityPlan } from '../scripts/lib/capability-plan.mjs';
import { scratchDir } from './paths.mjs';

const packageSpec = 'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
test('explicit Excel export selects SheetJS while default export retains the built-in writer', () => {
  assert.deepEqual(capabilityPlan({ contract: { capabilities: ['export.xlsx'] } }).packages, [packageSpec]);
  assert.deepEqual(capabilityPlan({ contract: { capabilities: ['import.xlsx', 'export.xlsx'] } }).packages, [packageSpec]);
  assert.deepEqual(capabilityPlan({ request: 'View customer records' }).packages, []);
});

test('rendering emits the requested library engine or a working dependency-free fallback', async () => {
  const { renderApp } = await import('../scripts/render-app.mjs');
  for (const enabled of [false, true]) {
    const root = await scratchDir('xlsx-engine-');
    await mkdir(path.join(root, 'client/src'), { recursive: true });
    await mkdir(path.join(root, 'industry'), { recursive: true });
    const contract = { id: 'test', name: 'Test', locale: 'en', entities: [], views: [], actions: [], queries: [], roles: [], stateMachines: [], navigation: [] };
    await writeFile(path.join(root, 'client/src/contract.ts'), `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`);
    await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ audience: 'tob' }));
    await writeFile(path.join(root, 'package.json'), '{}');
    await applyCapabilityPlan(root, capabilityPlan({ contract: { capabilities: enabled ? ['export.xlsx'] : [] } }), { skipInstall: true });
    await renderApp(root, {});
    const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    const engine = await readFile(path.join(root, 'client/src/components/structures/xlsx-export-engine.ts'), 'utf8');
    const list = await readFile(path.join(root, 'client/src/components/structures/entity-list-view.tsx'), 'utf8');
    const builtin = await readFile(path.join(root, 'client/src/components/structures/xlsx-export.ts'), 'utf8');
    assert.match(list, /import \{ downloadXlsx \} from '.\/xlsx-export-engine'/u);
    assert.match(builtin, /export function buildXlsx/u);
    assert.doesNotMatch(builtin, /import\('xlsx'\)/u);
    if (enabled) {
      assert.equal(manifest.dependencies.xlsx, packageSpec.slice(5));
      assert.match(engine, /import\('xlsx'\)/u);
    } else {
      assert.equal(manifest.dependencies?.xlsx, undefined);
      assert.doesNotMatch(engine, /import\('xlsx'\)/u);
      assert.match(engine, /export \{ downloadXlsx \} from '.\/xlsx-export'/u);
      assert.doesNotMatch(engine, /throw|not compiled/u);
    }
  }
});
