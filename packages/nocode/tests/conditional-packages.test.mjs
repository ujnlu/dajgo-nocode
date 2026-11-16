// 按需安装的包,不得被无条件发出的文件静态引用。
//
// `capability-plan.mjs` 只在契约用得上时才装 `xlsx` / `tesseract.js` / `pdf-lib` /
// `nodemailer`,而 TypeScript 对一个**字面量**说明符是要去解析的。于是一个引用了这类包却
// 总是被发出去的文件,会让**没有**选中那条能力的产品——多数产品——在 typecheck 上背一条
// `TS2307: Cannot find module '<pkg>'`,报的还不是那个产品的问题。
//
// 实测:`server/manus-domain/integrations.ts` 的 smtp 适配器写着 `await import('nodemailer')`,
// 而 `integration.smtp` 只在契约声明了 smtp 集成时才装它。一份 38 实体的产品因此常年挂着
// 这条 warn,`nodemailer` 在产物里 `ERR_MODULE_NOT_FOUND`,SMTP 投递从来跑不通。
//
// 三个客户端能力模块是**允许**引用的:能力关掉时 `render-app.mjs` 的
// `optionalCapabilityModules` 把它们整体换成抛错的桩,带着引用的那个文件根本不会被发出去。
// 这条测试守的就是这个区别 —— 引用条件包的文件,必须是会被换掉的那种。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile, stat, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { prepareCapabilityModules } from '../scripts/render-app.mjs';
import { PACKAGE_BY_CAPABILITY, capabilityPlan } from '../scripts/lib/capability-plan.mjs';
import { sharedFile, templateFile, scratchDir } from './paths.mjs';

// 能力关掉时被整体替换掉的那几个,见 `render-app.mjs` 的 `optionalCapabilityModules`。
const STUBBED = new Set(['xlsx-import.ts', 'xlsx-export-engine.ts', 'ocr-import.ts', 'record-pdf.ts', 'record-pdfa.ts']);

const CONDITIONAL = [...new Set(Object.values(PACKAGE_BY_CAPABILITY).flat()
  .map(spec => spec.slice(0, spec.lastIndexOf('@')))
  .filter(name => !name.startsWith('@types/')))];

async function sourceFiles(root) {
  const found = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(?:ts|tsx)$/u.test(entry.name)) found.push(full);
    }
  }
  await walk(root);
  return found;
}

test('条件安装的包只被会被桩替换的文件引用', async () => {
  assert.ok(CONDITIONAL.length >= 4, `按需安装的包应该不止几个,拿到 ${JSON.stringify(CONDITIONAL)}`);
  const roots = [
    path.dirname(await templateFile('package.json')),
    path.dirname(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/integrations.ts')),
    path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'template-fragment'),
  ];
  const scanned = [];
  for (const root of roots) {
    if (!await stat(root).then(() => true).catch(() => false)) continue;
    scanned.push(...await sourceFiles(root));
  }
  assert.ok(scanned.length > 50, `扫到的源文件太少(${scanned.length}),路径多半没解析对`);

  const offences = [];
  for (const file of scanned) {
    if (STUBBED.has(path.basename(file))) continue;
    const source = await readFile(file, 'utf8');
    for (const name of CONDITIONAL) {
      // 字面量说明符才会被 TypeScript 解析 —— 走变量的那种正是这条规则的答法。
      // 逐字比对而不是拼正则:包名里有 `.` 和 `@`,拼出来的正则读起来比它守的规则还难。
      const literal = [`from '${name}'`, `from "${name}"`, `import('${name}')`, `import("${name}")`]
        .some(spelling => source.includes(spelling));
      if (literal) offences.push(`${path.basename(file)} → ${name}`);
    }
  }
  assert.deepEqual(offences, [],
    '这些文件无条件发出,却静态引用了按需安装的包;说明符走变量,或者把文件放进 optionalCapabilityModules');
});

for (const enabled of [false, true]) test(`PDF capability ${enabled ? 'enabled preserves real modules' : 'disabled stubs all conditional modules'}`, async () => {
  const app = await scratchDir('pdf-capability-');
  const structures = path.join(app, 'client/src/components/structures');
  try {
    await mkdir(structures, { recursive: true });
    await mkdir(path.join(app, '.manus'), { recursive: true });
    const sources = {};
    for (const file of ['record-pdf.ts', 'record-pdfa.ts']) {
      sources[file] = await readFile(new URL(`../template-fragment/structures/${file}`, import.meta.url), 'utf8');
      await writeFile(path.join(structures, file), sources[file]);
    }
    await writeFile(path.join(app, '.manus/capability-plan.json'), JSON.stringify({ capabilities: enabled ? ['document.pdf'] : [] }));
    await prepareCapabilityModules(app);
    for (const file of Object.keys(sources)) {
      const generated = await readFile(path.join(structures, file), 'utf8');
      if (enabled) assert.equal(generated, sources[file]);
      else {
        assert.doesNotMatch(generated, /import\(['"](?:pdf-lib|@pdf-lib\/fontkit)['"]\)/);
        assert.match(generated, /PDF generation was not compiled/);
        assert.match(generated, file === 'record-pdf.ts' ? /downloadRecordPdf/ : /archivalPdf/);
      }
    }
    const plan = capabilityPlan({ contract: { capabilities: enabled ? ['document.pdf'] : [] } });
    assert.deepEqual(plan.packages.filter(name => name.includes('pdf-lib')).sort(), enabled ? ['@pdf-lib/fontkit@1.1.1', 'pdf-lib@1.17.1'] : []);
  } finally { await rm(app, { recursive: true, force: true }); }
});
