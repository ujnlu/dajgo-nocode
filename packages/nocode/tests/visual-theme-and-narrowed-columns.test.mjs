// 两件在这之前**没有任何一道门出过声**的事,都是实测抓到的。
//
// 1. 声明了 `visualSystem` 的产品,主题编译失败会被整个吞掉:`create-vite-app.mjs` 的
//    `advisory` 分支只在 `compile-tokens` 模式下重抛,其余情况 catch 是空的,于是
//    `business-theme.css` 不写、产品退回模板自带的灰色调色板,而 28 道静态门全绿。
//    触发形状:typography 的 `family` 写成 `"Inter"` 而不是一整条字体栈。
// 2. 播不上种的列会被 `narrowEmptyColumns` 从列表面上摘掉,而 `domainSignature` 仍然
//    逐字写着它 —— 静态看是齐的,页面上少一列。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import { narrowedColumnReport, visualThemeGate } from '../scripts/verify.mjs';

async function appWith(files) {
  const root = await scratchDir('visual-theme-');
  for (const [file, body] of Object.entries(files)) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  return root;
}

test('主题编译失败留下的说明会被门读出来,而不是没人知道', async () => {
  const root = await appWith({
    'industry/visual-theme-error.json': JSON.stringify({
      schemaVersion: 1, code: 'WARNING_VISUAL_THEME_NOT_COMPILED',
      why: 'Invalid font stack: Inter',
      effect: 'business-theme.css was not written', declared: {},
    }),
  });
  const verdict = await visualThemeGate(root);
  assert.equal(verdict.gate, 'visual-theme');
  assert.equal(verdict.status, 'fail');
  assert.match(verdict.detail, /Invalid font stack: Inter/u);
  // 修法要说清楚:字体栈不是字族名 —— 这正是踩中的那一脚。
  assert.match(verdict.fix, /字体栈/u);
});

test('主题编译成功时这道门不出声', async () => {
  const verdict = await visualThemeGate(await appWith({ 'industry/other.json': '{}' }));
  assert.equal(verdict.status, 'pass');
});

const SIGNATURE = 'ServiceOrder||EntityList|code|title|guidance|status||create|update|delete';
// `extractContract` 认的是逐字的 `export const CONTRACT: AppContract =`,别的写法它直接抛。
const contractWith = columns => `export const CONTRACT: AppContract = ${JSON.stringify({
  locale: 'zh-CN', entities: [], views: [{ id: 'service-list', archetype: 'EntityList',
    columns, domainSignature: SIGNATURE }],
}, null, 1)} as const;\n`;

test('被预测摘掉的列会被点名,连同它自己的理由', async () => {
  const root = await appWith({
    'client/src/contract.ts': contractWith(['code', 'title', 'status']),
    'industry/surface-projection.json': JSON.stringify({
      surfaces: { 'service-list': { by: 'nocode-fixtures', columns: ['code', 'title', 'status'],
        reason: 'no seeded record carries guidance' } },
    }),
  });
  const report = await narrowedColumnReport(root);
  assert.ok(report, '摘了列却没有报告,正是这条判据要挡的');
  // 只有 guidance —— signature 尾段的 create/update/delete 是动作,不是列。
  assert.deepEqual(report.narrowed[0].lost, ['guidance']);
  assert.equal(report.narrowed[0].by, 'nocode-fixtures');
  assert.match(report.detail, /service-list/u);
});

// 播不上种的列里有一类**永远**播不上：provider 入库时按类型丢掉的 `phone`/`email`。
// 对它们说「跑一轮 `--review` 把值写上」是一条死路 —— 计划里写什么，下一次 apply 都照样丢。
// 实测那次 7 个面丢的 7 列全是这一类，而报告把同一句填得上的建议发给了它们。
const CONTACT_SIGNATURE = 'Supplier||EntityList|code|title|phone|status||create|update|delete';
const contactContract = columns => `export const CONTRACT: AppContract = ${JSON.stringify({
  locale: 'zh-CN',
  entities: [{ name: 'Supplier', fields: [
    { name: 'code', type: 'text' }, { name: 'title', type: 'text' },
    { name: 'phone', type: 'phone' }, { name: 'status', type: 'status' },
  ] }],
  views: [{ id: 'supplier', archetype: 'EntityList', columns, domainSignature: CONTACT_SIGNATURE }],
}, null, 1)} as const;\n`;

test('provider 抹掉的那类列单独说，不发那条跑不通的建议', async () => {
  const root = await appWith({
    'client/src/contract.ts': contactContract(['code', 'title', 'status']),
    'industry/surface-projection.json': JSON.stringify({
      surfaces: { supplier: { by: 'nocode-fixtures', columns: ['code', 'title', 'status'],
        reason: 'no seeded record carries phone' } },
    }),
  });
  const report = await narrowedColumnReport(root);
  assert.deepEqual(report.narrowed[0].lost, ['phone']);
  assert.deepEqual(report.narrowed[0].neverSeeded, ['phone']);
  assert.deepEqual(report.neverSeeded, [{ view: 'supplier', columns: ['phone'] }]);
  // 死路要被点名，出路要说清是改类型 + redomain，不是再跑一轮审校。
  assert.match(report.neverSeededFix, /redomain/u);
  assert.match(report.neverSeededFix, /text/u);
});

// 反面：能播上种的列照旧只拿那条「补种子」的建议，不能被误伤成「永远填不上」。
test('普通空列不进 neverSeeded', async () => {
  const root = await appWith({
    'client/src/contract.ts': contractWith(['code', 'title', 'status']),
    'industry/surface-projection.json': JSON.stringify({
      surfaces: { 'service-list': { by: 'nocode-fixtures', columns: ['code', 'title', 'status'] } },
    }),
  });
  const report = await narrowedColumnReport(root);
  assert.deepEqual(report.narrowed[0].lost, ['guidance']);
  assert.equal(report.narrowed[0].neverSeeded, undefined);
  assert.equal(report.neverSeeded, undefined);
  assert.equal(report.neverSeededFix, undefined);
});

test('列没被摘时不出声', async () => {
  const root = await appWith({
    'client/src/contract.ts': contractWith(['code', 'title', 'guidance', 'status']),
    'industry/surface-projection.json': JSON.stringify({
      surfaces: { 'service-list': { by: 'nocode-fixtures', columns: ['code', 'title', 'guidance', 'status'] } },
    }),
  });
  assert.equal(await narrowedColumnReport(root), undefined);
});
