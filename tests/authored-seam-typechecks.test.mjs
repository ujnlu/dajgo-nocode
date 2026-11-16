// 五份交付的 `npm run check` 倒在同一个文件的同一行同一列。
//
// `server/manus-domain/business-rules.ts(61,9): error TS7053` —— `nightpos-pressure-plus`、
// `pt-comex`、`frappe-complex-03`、`light-web-b-plus-c-03`、`light-web-hard-b-only-02`，五份
// 毫无关系的产品，五份 D3.1「交付可复现与配置分离」各扣一刀，加权合计 1.025。
//
// 同一行同一列意味着它不是谁写错了：那是 scaffold 出来的骨架，而这个文件又是编译器唯一不重写的
// 那一个，所以每一份交付都带着同一行出厂。
//
// 两道网眼刚好错开，所以它活了五轮：
//  - 仓库自己的测试用剥类型的 loader 跑 `.ts`，不做类型检查 —— 于是本地全绿。
//  - `stages.mjs` 的 `typecheckGate` 按 `isAuthoredPath` 分边，而那个判断第一句就要求
//    `client/src/` 前缀。服务端的任何一行错都被算成「模板缺陷」，只 `warn`，而 `warn` 不拦。
//
// 这一族测试把两半都钉住：那个类型标注在，以及那个文件被算成作者的。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAuthoredPath } from '../packages/forge/scripts/open-shell.mjs';

const SEAM = 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/business-rules.ts';

test('relatedRecord 里那一行冻出来的记录带着显式类型', async () => {
  const source = await readFile(new URL(`../${SEAM}`, import.meta.url), 'utf8');
  const body = source.match(/export function relatedRecord\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(body, 'relatedRecord 还在');
  // 少了 `: RelatedRecord`，TS 从这个对象字面量推出来的是 `Readonly<{ id: string }>` ——
  // 把 `Record<string, unknown>` 展开进一个带显式属性的字面量，索引签名会被丢掉。于是下一行
  // 的 `record[primaryField]`（`primaryField` 是 `string`）没有索引签名可用。
  assert.match(body, /const record: RelatedRecord = Object\.freeze\(\{/u,
    '缺这个标注就是 TS7053 —— 五份交付的 npm run check 都倒在这一行');
  assert.match(body, /record\[primaryField\]/u, '用索引读的那一行还在，所以标注不能省');
});

test('展开进字面量的地方全都带着标注 —— 一处的代价是五份交付', async () => {
  const source = await readFile(new URL(`../${SEAM}`, import.meta.url), 'utf8');
  // 同一个形状再出现一次就是同一张账单再来一次。要求每个 `Object.freeze({ ...as Record<...>`
  // 都有一个左边的类型标注。
  const frozen = [...source.matchAll(/(\w+(?:: \w+)?) = Object\.freeze\(\{\s*\n\s*\.\.\.[^\n]*as Record<string, unknown>/gu)];
  assert.ok(frozen.length > 0, '至少有那一处');
  for (const [, binding] of frozen) {
    assert.match(binding, /: \w+$/u,
      `\`${binding}\` 少一个类型标注 —— 展开会丢掉索引签名，下一次索引访问就是 TS7053`);
  }
});

test('那个 seam 被算成作者的，所以它的类型错误会拦住交付', () => {
  // 这是第二道网眼。修好了那一行、却不改这个判断，下一处 TS7053 照样只是一条 warn。
  assert.equal(isAuthoredPath('server/manus-domain/business-rules.ts'), true,
    '编译器唯一不重写的那个文件是作者的 —— 它的错必须拦');
  assert.equal(isAuthoredPath('./server/manus-domain/business-rules.ts'), true,
    'tsc 打出来的路径可能带 ./');
});

test('服务端其余的文件仍然不算作者的', () => {
  // 那些是 scaffold 每次覆写的。在那些行上 fail 就是让作者去修一个下一次 scaffold 会还原的
  // 东西 —— 也就是这道 split 一开始要防的那件事。
  for (const runtime of [
    'server/manus-domain/repository.ts',
    'server/manus-domain/router.ts',
    'server/manus-domain/plan.ts',
    'server/index.ts',
    'client/src/business/records.ts',
    'client/src/contract.ts',
  ]) {
    assert.equal(isAuthoredPath(runtime), false, `${runtime} 不该被算成作者写的`);
  }
  // 而页面和外壳仍然是作者的。
  for (const authored of ['client/src/App.tsx', 'client/src/pages/views/orders.tsx']) {
    assert.equal(isAuthoredPath(authored), true, `${authored} 该被算成作者写的`);
  }
});
