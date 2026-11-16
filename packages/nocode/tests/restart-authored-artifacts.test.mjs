import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUSINESS_RULES, restartCost } from '../scripts/scaffold.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const RULES = 'export const businessRules = { beforeCreate(input) { return input; } };\n';

async function setup() {
  const root = await scratchDir('restart-authored-artifacts-');
  const archive = path.join(root, 'generated-app.interrupted-1');
  const fresh = path.join(root, 'generated-app');
  await mkdir(archive);
  await mkdir(fresh);
  return { root, archive, fresh };
}

async function put(root, relative, contents) {
  await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
  await writeFile(path.join(root, relative), contents);
}

test('forge 没列出恢复项时，仍恢复手写测试、二进制夹具和业务规则', async () => {
  for (const restore of [undefined, []]) {
    const { archive, fresh } = await setup();
    const fixture = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x80]);
    await put(archive, 'tests/acceptance.spec.mjs', 'test source');
    await put(archive, 'tests/fixtures/template.docx', fixture);
    await put(archive, 'server/tests/rules.test.ts', 'rule test source');
    await put(archive, BUSINESS_RULES, RULES);
    const stub = await readFile(await sharedFile('ProviderAdapters/local-sqlite', BUSINESS_RULES));
    await put(fresh, BUSINESS_RULES, stub);

    const result = await restartCost({ movedTo: archive, ...(restore ? { restore } : {}) }, { appRoot: fresh });

    assert.equal(await readFile(path.join(fresh, 'tests/acceptance.spec.mjs'), 'utf8').catch(() => null), 'test source');
    assert.deepEqual(await readFile(path.join(fresh, 'tests/fixtures/template.docx')), fixture);
    assert.equal(await readFile(path.join(fresh, 'server/tests/rules.test.ts'), 'utf8'), 'rule test source');
    assert.equal(await readFile(path.join(fresh, BUSINESS_RULES), 'utf8'), RULES);
    assert.deepEqual(result.authoredTestsRestored.files.sort(), [
      'server/tests/rules.test.ts', 'tests/acceptance.spec.mjs', 'tests/fixtures/template.docx',
    ]);
    assert.equal(result.authoredTestsRestored.validation, 'required');
    assert.equal(result.businessRulesRestored.validation, 'required');
    assert.match(result.RESTART_COST, /re-run|rerun/iu);
    assert.doesNotMatch(result.RESTART_COST, /complete as it stands/iu);
    assert.deepEqual(await readFile(path.join(archive, 'tests/fixtures/template.docx')), fixture, '归档保持原样');
  }
});

test('恢复不会覆盖新文件，逐项报告冲突，不带回运行数据和通过记录', async () => {
  const { archive, fresh } = await setup();
  const excluded = [
    'node_modules/dependency/index.js', '.data/app.sqlite', '.env', '.manus/flow-proof.json',
    'tests/.env', 'tests/.manus/flow-proof.json', 'tests/node_modules/pkg/index.js',
    'tests/test-results/run.json', 'tests/playwright-report/index.html', 'tests/coverage/result.json',
    'server/manus-domain/repository.ts', 'industry/final-app-definition.json',
  ];
  for (const file of excluded) await put(archive, file, 'must remain archived');
  await put(archive, 'tests/rules.spec.mjs', 'old acceptance assertions');
  await put(fresh, 'tests/rules.spec.mjs', 'new generated test');
  await put(archive, 'tests/fixtures/input.csv', 'name\nAlice');
  await put(archive, BUSINESS_RULES, RULES);
  await put(fresh, BUSINESS_RULES, 'export const businessRules = { afterCreate() {} };');

  const result = await restartCost({ movedTo: archive, restore: [] }, { appRoot: fresh });

  assert.equal(await readFile(path.join(fresh, 'tests/rules.spec.mjs'), 'utf8'), 'new generated test');
  assert.equal(await readFile(path.join(fresh, BUSINESS_RULES), 'utf8'), 'export const businessRules = { afterCreate() {} };');
  assert.ok(result.authoredTestsRestored, '必须报告恢复文件和冲突');
  assert.deepEqual(result.authoredTestsRestored.files, ['tests/fixtures/input.csv']);
  assert.deepEqual(result.authoredTestsRestored.conflicts.map(item => item.path), ['tests/rules.spec.mjs']);
  assert.equal(result.businessRulesRestored.file, null);
  assert.deepEqual(result.businessRulesRestored.conflicts.map(item => item.path), [BUSINESS_RULES]);
  assert.match(result.RESTART_COST, /conflict/iu);
  for (const file of excluded) await assert.rejects(readFile(path.join(fresh, file)), { code: 'ENOENT' }, file);
});

test('归档里的软链接不能引入白名单之外的文件', async () => {
  const { root, archive, fresh } = await setup();
  const outside = path.join(root, 'outside');
  await put(outside, 'secret.txt', 'outside bytes');
  await put(archive, 'tests/real.spec.mjs', 'real source');
  await symlink(outside, path.join(archive, 'tests/linked-fixtures'));
  await symlink(path.join(outside, 'secret.txt'), path.join(archive, 'tests/linked.spec.mjs'));
  await mkdir(path.join(archive, 'server'));
  await symlink(outside, path.join(archive, 'server/tests'));
  const result = await restartCost({ movedTo: archive, restore: [] }, { appRoot: fresh });
  assert.ok(result.authoredTestsRestored, '必须报告跳过的软链接');
  assert.deepEqual(result.authoredTestsRestored.files, ['tests/real.spec.mjs']);
  assert.deepEqual(result.authoredTestsRestored.skipped.map(item => item.path).sort(), [
    'server/tests', 'tests/linked-fixtures', 'tests/linked.spec.mjs',
  ]);
  await assert.rejects(readFile(path.join(fresh, 'tests/linked.spec.mjs')), { code: 'ENOENT' });
  await assert.rejects(readFile(path.join(fresh, 'server/tests/secret.txt')), { code: 'ENOENT' });
});

test('目标目录或规则文件的软链接不能把恢复写到应用外', async () => {
  const { root, archive, fresh } = await setup();
  const outside = path.join(root, 'outside');
  await mkdir(outside);
  await put(archive, 'tests/new.spec.mjs', 'authored source');
  await put(archive, BUSINESS_RULES, RULES);
  await put(outside, 'rules.ts', 'external original');
  await symlink(outside, path.join(fresh, 'tests'));
  await mkdir(path.join(fresh, 'server/manus-domain'), { recursive: true });
  await symlink(path.join(outside, 'rules.ts'), path.join(fresh, BUSINESS_RULES));
  const result = await restartCost({ movedTo: archive, restore: [] }, { appRoot: fresh });
  assert.ok(result.authoredTestsRestored, '必须报告目标路径冲突');
  assert.deepEqual(result.authoredTestsRestored.files, []);
  assert.deepEqual(result.authoredTestsRestored.conflicts.map(item => item.path), ['tests/new.spec.mjs']);
  assert.deepEqual(result.businessRulesRestored.conflicts.map(item => item.path), [BUSINESS_RULES]);
  assert.equal(await readFile(path.join(outside, 'rules.ts'), 'utf8'), 'external original');
  await assert.rejects(readFile(path.join(outside, 'new.spec.mjs')), { code: 'ENOENT' });
});

test('目标与归档相同时无需覆盖，规则恢复也不会被称为业务验证通过', async () => {
  const { archive, fresh } = await setup();
  await put(archive, 'tests/a.spec.mjs', 'same test');
  await put(fresh, 'tests/a.spec.mjs', 'same test');
  await put(archive, BUSINESS_RULES, RULES);
  await put(fresh, BUSINESS_RULES, RULES);
  const result = await restartCost({ movedTo: archive, restore: [] }, { appRoot: fresh });
  assert.ok(result.authoredTestsRestored, '必须报告已存在的测试');
  assert.deepEqual(result.authoredTestsRestored.alreadyPresent, ['tests/a.spec.mjs']);
  assert.deepEqual(result.authoredTestsRestored.conflicts, []);
  assert.equal(result.businessRulesRestored.validation, 'required');
  assert.equal(result.businessRulesRestored.status, 'already-present');
  assert.match(result.businessRulesRestored.carried, /contract|business/iu);
});

test('验收测试写在哪都被带回来，不只是那四个约定目录', async () => {
  const { archive, fresh } = await setup();
  // `nocode evidence` accepts any *.test.* / *.spec.* inside the app, so a requirement-owned
  // suite is written beside its subject. A measured run put one at server/ root, lost it to
  // `redomain`, and only noticed one `verify` later.
  await put(archive, 'server/pioneer-prd.test.mjs', 'acceptance source');
  await put(archive, 'client/src/business/records.spec.ts', 'client spec source');
  await put(archive, 'server/manus-domain/repository.ts', 'compiler-owned implementation');
  await put(archive, 'node_modules/vitest/dist/index.test.js', 'dependency test');

  await restartCost({ movedTo: archive }, { appRoot: fresh });

  const read = relative => readFile(path.join(fresh, relative), 'utf8').catch(() => null);
  assert.equal(await read('server/pioneer-prd.test.mjs'), 'acceptance source');
  assert.equal(await read('client/src/business/records.spec.ts'), 'client spec source');
  assert.equal(await read('server/manus-domain/repository.ts'), null, '实现由 scaffold 重写，不该恢复');
  assert.equal(await read('node_modules/vitest/dist/index.test.js'), null, '依赖里的测试不是产物');
});

test('新脚手架已有同名测试时保留归档副本而不是覆盖', async () => {
  const { archive, fresh } = await setup();
  await put(archive, 'server/pioneer-prd.test.mjs', 'archived assertions');
  await put(fresh, 'server/pioneer-prd.test.mjs', 'freshly generated assertions');

  const result = await restartCost({ movedTo: archive }, { appRoot: fresh });

  assert.equal(await readFile(path.join(fresh, 'server/pioneer-prd.test.mjs'), 'utf8'),
    'freshly generated assertions');
  assert.ok(result.authoredTestsRestored.conflicts.some(row => row.path === 'server/pioneer-prd.test.mjs'));
});
