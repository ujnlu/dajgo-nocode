// 单据上的条码键写成字符串时，「下载 PDF」按下去是 500。
//
// `barcode` 不是一列，是**一个** `{ field }`，而最顺手的写法是把字段名直接写成字符串
// （`"barcode": "saleNo"`）。运行时取 `spec.barcode.field` 得到 `undefined`，`valueOf` 第一句
// `path.split('.')` 抛 `Cannot read properties of undefined`，整张单据 500 —— 而 `verify` 的
// `contract-defects` 当时是绿的，因为那道门只查 `fields` 和 `summary`。
//
// 那两个键**已经**为同一个坑硬化过一次（`rowsOf` 上面的注释记着 summary 写成一句话时的 500），
// 紧挨着的 `barcode` 原样留着 —— 豁免只写了一端。这几条钉的是两端一起：门会在 verify 时说，
// 而运行时即使被绕过也只是「这一行不印」，不是 500。
//
// 实测（frappe-complex-03 的销售单）：修前 `document` 答 500，修后 200，条码
// `BTA-2026-0001`，两组明细与三行合计都在。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { documentLayoutDefects } from '../scripts/contract-defects.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const contract = barcode => ({
  app: {
    entities: [{
      name: 'Sale',
      fields: [{ name: 'saleNo' }, { name: 'customer' }, { name: 'totalAmount' }],
    }],
    documents: [{
      id: 'sale-receipt',
      entity: 'Sale',
      label: '销售单',
      kind: 'receipt',
      fields: [{ label: '销售单号', field: 'saleNo' }],
      ...(barcode === undefined ? {} : { barcode }),
    }],
  },
});

test('条码写成字符串时,门要在 verify 时说,而不是等运行时 500', () => {
  const problems = documentLayoutDefects(contract('saleNo'));
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0], /declares `barcode` as string/u);
  // 报出来还不够 —— 得说清正确的写法，否则读的人只知道错了不知道怎么改。
  assert.match(problems[0], /"barcode": \{ "field": "<column>" \}/u);
});

test('写对了不报,没写也不报', () => {
  assert.deepEqual(documentLayoutDefects(contract({ field: 'saleNo' })), []);
  assert.deepEqual(documentLayoutDefects(contract(undefined)), []);
});

test('条码指着一个不存在的列,同样要说', () => {
  const problems = documentLayoutDefects(contract({ field: 'nosuch' }));
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0], /barcode reads `nosuch`/u);
  assert.match(problems[0], /Sale declares no such field/u);
});

test('运行时把字符串当作 { field } 收下 —— 一个写坏的声明不该是 500', async () => {
  const model = await readFile(
    path.resolve(here, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/document-model.ts'),
    'utf8',
  );
  assert.match(model, /typeof spec\.barcode === 'string'\s*\n?\s*\? \{ field: spec\.barcode \}/u,
    '字符串形状不再被收下了：那正是 `path.split` 抛在 undefined 上的那一条路');
  // 连字段名都说不出的形状(一个数组、一个空对象)要跳过,而不是抛。
  assert.match(model, /typeof spec\.barcode\.field === 'string'\s*\n?\s*\? spec\.barcode : null/u,
    '没有 field 的形状不再被跳过了');
  assert.match(model, /const barcode = barcodeSpec \?/u, '取值那一句没有读归一后的那个 spec');
});
