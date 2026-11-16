import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';

test('plain contracts keep the dependency path byte-for-byte empty', async () => {
  const { capabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  assert.deepEqual(capabilityPlan({
    contract: { locale: 'zh-CN', integrations: [] },
    request: '做一个客户管理后台',
  }), { capabilities: [], packages: [], languagePacks: [] });
});

test('requested capabilities select a stable, pinned package set', async () => {
  const { capabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  const plan = capabilityPlan({
    contract: {
      locale: 'zh-CN',
      integrations: [{ id: 'mail', kind: 'smtp' }, { id: 'text', kind: 'sms' }],
    },
    request: '支持 Excel 原生导入、发票图片 OCR，并生成可下载 PDF',
  });
  assert.deepEqual(plan.capabilities, [
    'document.pdf', 'import.ocr', 'import.xlsx', 'integration.sms', 'integration.smtp',
  ]);
  assert.deepEqual(plan.packages, [
    '@pdf-lib/fontkit@1.1.1',
    '@tesseract.js-data/chi_sim@1.0.0',
    '@tesseract.js-data/eng@1.0.0',
    '@types/nodemailer@8.0.1',
    'nodemailer@9.1.1',
    'pdf-lib@1.17.1',
    'tesseract.js@7.0.0',
    'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',
  ]);
  assert.deepEqual(plan.languagePacks, ['chi_sim', 'eng']);
});

test('the planner writes a manifest and invokes one conditional install', async () => {
  const { applyCapabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  const appRoot = await scratchDir('nocode-capabilities-');
  const calls = [];
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['import.xlsx'],
    packages: ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz'],
    languagePacks: [],
  }, {
    runForge: async args => {
      calls.push(args);
      return { code: 0, stdout: JSON.stringify({ status: 'ok' }), stderr: '' };
    },
  });
  assert.equal(result.status, 'ok');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['install', appRoot, '--package', 'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz']);
  const written = JSON.parse(await readFile(path.join(appRoot, '.manus/capability-plan.json'), 'utf8'));
  assert.deepEqual(written.capabilities, ['import.xlsx']);
});

test('an empty plan never invokes the package manager', async () => {
  const { applyCapabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  const appRoot = await scratchDir('nocode-no-capabilities-');
  let calls = 0;
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: [], packages: [], languagePacks: [],
  }, {
    runForge: async () => { calls += 1; },
  });
  assert.equal(result.status, 'ok');
  assert.equal(calls, 0);
});

test('skip-install also skips optional capability downloads', async () => {
  const { applyCapabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  const appRoot = await scratchDir('nocode-skip-capabilities-');
  let calls = 0;
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['import.xlsx'], packages: ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz'], languagePacks: [],
  }, {
    skipInstall: true,
    runForge: async () => { calls += 1; },
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.install, 'skipped');
  assert.equal(calls, 0);
  const { readFile } = await import('node:fs/promises');
  const manifest = JSON.parse(await readFile(path.join(appRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.dependencies.xlsx, 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz');
});

test('OCR packages are copied into public assets for a network-free browser worker', async () => {
  const { applyCapabilityPlan } = await import('../scripts/lib/capability-plan.mjs');
  const appRoot = await scratchDir('nocode-ocr-assets-');
  const fixture = async (relative, value) => {
    const target = path.join(appRoot, 'node_modules', relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, value);
  };
  const result = await applyCapabilityPlan(appRoot, {
    capabilities: ['import.ocr'],
    packages: ['tesseract.js@7.0.0', '@tesseract.js-data/chi_sim@1.0.0'],
    languagePacks: ['chi_sim'],
  }, {
    runForge: async () => {
      await fixture('tesseract.js/dist/worker.min.js', 'worker');
      for (const name of [
        'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js',
        'tesseract-core-relaxedsimd-lstm.wasm.js',
      ]) await fixture(`tesseract.js-core/${name}`, name);
      await fixture('@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz', 'language');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  assert.equal(result.status, 'ok');
  assert.equal(await readFile(path.join(appRoot, 'client/public/ocr/worker.min.js'), 'utf8'), 'worker');
  assert.equal(await readFile(path.join(appRoot, 'client/public/ocr/core/tesseract-core-lstm.wasm.js'), 'utf8'), 'tesseract-core-lstm.wasm.js');
  assert.equal(await readFile(path.join(appRoot, 'client/public/ocr/chi_sim.traineddata.gz'), 'utf8'), 'language');
});

test('scaffold applies the capability plan before renderer source is emitted', async () => {
  const source = await readFile(new URL('../scripts/scaffold.mjs', import.meta.url), 'utf8');
  const apply = source.indexOf('applyCapabilityPlan(');
  const render = source.indexOf('renderApp(appRoot');
  assert.ok(apply > 0 && render > apply);
  assert.match(source, /capabilityPlan/u);
});
