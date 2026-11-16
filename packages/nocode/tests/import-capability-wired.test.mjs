import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { prepareCapabilityModules } from '../scripts/render-app.mjs';
import { scratchDir } from './paths.mjs';

const dialogUrl = new URL('../template-fragment/structures/record-import-dialog.tsx', import.meta.url);

test('the import dialog exposes only compiled Excel and OCR controls', async () => {
  const source = await readFile(dialogUrl, 'utf8');
  assert.match(source, /NOCODE_CAPABILITIES/u);
  assert.match(source, /parseWorkbook/u);
  assert.match(source, /recognizeImportImage/u);
  assert.match(source, /import\.xlsx/u);
  assert.match(source, /import\.ocr/u);
  assert.match(source, /data-ocr-confirm/u);
  assert.match(source, /ocrConfirmed/u);
});

// Exercise the emitted modules, so moving plan loading into its shared helper
// cannot hide a missing stub or make this guard depend on a helper's file name.
const modules = {
  'xlsx-import.ts': { exports: ['parseWorkbook'], capability: 'import.xlsx', error: /XLSX import was not compiled/ },
  'ocr-import.ts': { exports: ['ocrReviewPlan', 'recognizeImportImage'], capability: 'import.ocr', error: /OCR import was not compiled/ },
  'record-pdf.ts': { exports: ['recordPdf', 'downloadRecordPdf'], capability: 'document.pdf', error: /PDF generation was not compiled/ },
  'record-pdfa.ts': { exports: ['archivalPdf'], capability: 'document.pdf', error: /PDF generation was not compiled/ },
};

for (const enabled of [false, true]) test(`render-app ${enabled ? 'preserves enabled' : 'stubs disabled'} capability modules and emits their selection`, async () => {
  const app = await scratchDir('capability-modules-wired-');
  const structures = path.join(app, 'client/src/components/structures');
  await mkdir(structures, { recursive: true });
  await mkdir(path.join(app, '.manus'), { recursive: true });
  const capabilities = enabled ? [...new Set(Object.values(modules).map(value => value.capability))] : [];
  await writeFile(path.join(app, '.manus/capability-plan.json'), JSON.stringify({ capabilities, languagePacks: ['eng', 'eng'] }));
  const originals = {};
  for (const file of Object.keys(modules)) {
    originals[file] = await readFile(new URL(`../template-fragment/structures/${file}`, import.meta.url), 'utf8');
    await writeFile(path.join(structures, file), originals[file]);
  }
  const result = await prepareCapabilityModules(app);
  assert.deepEqual(result.enabled, capabilities.sort());
  const generatedConstants = await readFile(path.join(app, 'client/src/nocode-capabilities.ts'), 'utf8');
  assert.match(generatedConstants, /readonly enabled: readonly string\[\]/u);
  const load = source => import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`);
  const { NOCODE_CAPABILITIES } = await load(generatedConstants);
  assert.deepEqual(NOCODE_CAPABILITIES.enabled, capabilities.sort());
  assert.deepEqual(NOCODE_CAPABILITIES.languagePacks, ['eng']);
  for (const [file, contract] of Object.entries(modules)) {
    const generated = await readFile(path.join(structures, file), 'utf8');
    if (enabled) {
      assert.equal(generated, originals[file], `${file}: an enabled implementation must remain intact`);
      continue;
    }
    assert.doesNotMatch(generated, /(?:from\s*|import\s*\()['"](?:xlsx|tesseract\.js|pdf-lib|@pdf-lib\/fontkit)['"]/u);
    const stub = await load(generated);
    for (const name of contract.exports) {
      assert.equal(typeof stub[name], 'function', `${file} must preserve ${name}`);
      if (name === 'ocrReviewPlan') assert.throws(() => stub[name]({}), contract.error);
      else await assert.rejects(stub[name]({}), contract.error);
    }
  }
});
