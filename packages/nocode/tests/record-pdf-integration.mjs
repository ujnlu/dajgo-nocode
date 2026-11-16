// node tests/record-pdf-integration.mjs DEPENDENCY_ROOT OUTPUT_DIR FONTKIT_ROOT FONT_FILE
// Explicit integration check: real installed libraries, not part of dependency-free unit tests.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { recordPdf } from '../template-fragment/structures/record-pdf.ts';
import { vectorRecords, suppliedFontRecord } from './fixtures/record-pdf-inputs.mjs';

const [dependencyRoot, outputDir, fontkitRoot, fontFile] = process.argv.slice(2);
if (!dependencyRoot || !outputDir || !fontkitRoot || !fontFile) {
  throw new Error('Pass DEPENDENCY_ROOT OUTPUT_DIR FONTKIT_ROOT FONT_FILE.');
}
const requireDeps = createRequire(path.resolve(dependencyRoot, 'package.json'));
const requireFontkit = createRequire(path.resolve(fontkitRoot, 'package.json'));
const pdfLib = requireDeps('pdf-lib');
const fontkit = requireFontkit('@pdf-lib/fontkit');
const cases = { ...vectorRecords, 'supplied-font': { ...suppliedFontRecord, fontBytes: await readFile(fontFile) } };
await mkdir(outputDir, { recursive: true });
for (const [name, input] of Object.entries(cases)) {
  const bytes = await recordPdf(input, { pdfLib, fontkit });
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
  const reopened = await pdfLib.PDFDocument.load(bytes);
  const count = reopened.getPageCount();
  if (['short', 'long-text', 'unbroken-text'].includes(name)) assert.equal(count, 1);
  else assert.ok(count > 1, `${name} must paginate`);
  for (const page of reopened.getPages()) {
    assert.equal(page.getWidth(), 595.28);
    assert.equal(page.getHeight(), 841.89);
  }
  await writeFile(path.join(outputDir, `${name}.pdf`), bytes);
  // Extraction tools compare all content in order, independent of line/page breaks.
  await writeFile(path.join(outputDir, `${name}.expected.txt`), [input.title, ...input.fields.map(([k, v]) => `${k}: ${v}`)].join('\n'));
  console.log(`${name}: ${count} pages, ${bytes.byteLength} bytes; reopened successfully`);
}
