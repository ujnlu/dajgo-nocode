// dajgo-nocode 不为每个 app 跑浏览器 QA，成立的前提是**共享渲染器**被跑过。
// `bench/renderer-gate.mjs` 是那一半：指纹渲染器面，变了才跑三条泳道，并且报的是
// **相对基线新引入了什么**，而不是把已知欠账每轮重列一遍。
//
// 这些断言针对的是三处容易悄悄失效的地方：归一化把两条不同的发现合并成一条、
// 「已验证」的桶被当成失败、以及缺证据被读成通过。
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { collectFindings, normalizeFinding, rendererDigest } from '../bench/renderer-gate.mjs';

// 校准语料：collector 自己的 `*.push(` 模板字面量，加上一次真实观测里的原句。
// 规则只针对「同一条缺陷下一轮换了个数字」这一件事。
test('归一化吃掉易变的数字与解释，留下缺陷的身份', () => {
  assert.equal(
    normalizeFinding('3 View(s) carry less than 55% of what bean-catalog carries — these pages read as the same product only in palette'),
    '# View(…) carry less than #% of what bean-catalog carries',
  );
  assert.equal(
    normalizeFinding('the product disagrees with itself about the shape of a command — radius, letter case: r4|none (bean-catalog, +10) vs r33554400|none (home)'),
    'the product disagrees with itself about the shape of a command',
  );
  assert.equal(normalizeFinding('visit-processing:invalid-chart-values:3'), 'visit-processing:invalid-chart-values:#');
  assert.equal(normalizeFinding('story-detail:business-content-wraps-per-character'), 'story-detail:business-content-wraps-per-character');
});

// 合并两条不同的发现，会让门在半个修复上变绿。首屏为空的是两个页面，
// 修好一个另一个还在。
test('同一类缺陷落在不同 View 上仍是两条', () => {
  const a = normalizeFinding('home first screen carries no business surface — at 116 character(s) it is not a reading page either');
  const b = normalizeFinding('ops-overview first screen carries no business surface — at 151 character(s) it is not a reading page either');
  assert.notEqual(a, b);
  assert.match(a, /^home /u);
  assert.match(b, /^ops-overview /u);
});

test('失败桶按条计入，「已验证」的桶一条都不算缺陷', () => {
  const { findings } = collectFindings({
    desktop: {
      routeStateFailures: ['a did not render declared field x', 'b did not render declared field y'],
      verifiedReadRefusals: Array.from({ length: 13 }, (_, i) => `refusal-${i}`),
      verifiedBusinessActionLabels: ['新建', '编辑'],
      consoleErrors: [],
      horizontalOverflow: false,
    },
  });
  assert.equal(findings.length, 2);
  assert.ok(findings.every(row => row.bucket === 'routeStateFailures'));
});

test('横向溢出为真时是一条发现，为假时不是', () => {
  assert.equal(collectFindings({ desktop: { horizontalOverflow: true } }).findings.length, 1);
  assert.equal(collectFindings({ desktop: { horizontalOverflow: false } }).findings.length, 0);
});

test('桌面与移动端的同一条发现是两条 —— 只在手机上出现的缺陷是另一个事实', () => {
  const { findings } = collectFindings({
    desktop: { consoleErrors: ['boom'] },
    mobile: { consoleErrors: ['boom'] },
  });
  assert.equal(findings.length, 2);
  assert.deepEqual(findings.map(row => row.viewport).sort(), ['desktop', 'mobile']);
});

test('未走通的流程算发现，走通的不算', () => {
  const { findings } = collectFindings({
    desktop: {
      primaryTaskFlows: [
        { id: 'create-order', status: 'passed' },
        { id: 'update-order', status: 'failed' },
      ],
    },
  });
  assert.equal(findings.length, 1);
  assert.match(findings[0].key, /update-order:failed/u);
});

// collector 新增一个失败桶而这里不认识，必须报出来。静静地不看它，和它永远为空，
// 在报告里长得一模一样 —— 这道门存在的理由本身就是「静态全绿而浏览器 failed」。
test('不认识的数组桶被点名，而不是被沉默地跳过', () => {
  const { findings, unknownBuckets } = collectFindings({
    desktop: { brandNewFailures: ['something the collector started reporting'] },
  });
  assert.equal(findings.length, 0);
  assert.deepEqual(unknownBuckets, ['brandNewFailures']);
});

test('渲染器指纹读内容不读 mtime，改一个字节就变', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'renderer-digest-'));
  await mkdir(path.join(root, 'template-fragment/structures'), { recursive: true });
  await mkdir(path.join(root, 'scripts'), { recursive: true });
  const write = (rel, body) => writeFile(path.join(root, rel), body);
  await write('template-fragment/structures/a.tsx', 'export const A = 1;\n');
  await write('scripts/render-app.mjs', 'export const shell = 1;\n');
  await write('scripts/render-capabilities.mjs', 'export const caps = 1;\n');
  await write('scripts/compose.mjs', 'export const compose = 1;\n');
  // 第五项在技能根之外：它是 scaffold 逐字复制进每个 app 的那份共享服务端运行时，
  // 所以两个根都要给。
  await mkdir(path.join(root, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain'), { recursive: true });
  await write('packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
    'export const repository = 1;\n');

  const before = await rendererDigest(root, root);
  assert.equal(before.fileCount, 5);
  const again = await rendererDigest(root, root);
  assert.equal(again.digest, before.digest, '同样的内容必须给出同样的指纹');

  await write('template-fragment/structures/a.tsx', 'export const A = 2;\n');
  const after = await rendererDigest(root, root);
  assert.notEqual(after.digest, before.digest);

  // 改共享服务端同样点亮 —— 它决定的是「按下去之后发生什么」，而那正是浏览器看得见的一半。
  await write('template-fragment/structures/a.tsx', 'export const A = 1;\n');
  await write('packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
    'export const repository = 2;\n');
  const server = await rendererDigest(root, root);
  assert.notEqual(server.digest, before.digest, '改共享服务端运行时必须点亮这道门');
  await rm(root, { recursive: true, force: true });
});

test('渲染器面缺文件时抛错，而不是给出一个更短的指纹', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'renderer-digest-bare-'));
  await assert.rejects(() => rendererDigest(root, root), /renderer surface missing/u);
  await rm(root, { recursive: true, force: true });
});
