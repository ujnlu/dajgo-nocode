// `fixtures --apply` 每次都会算出「哪些列没有种子记录填得动」，理由它自己写得清清楚楚：
// 「这列会在每一行渲染成一个标题和一个破折号」。但唯一消费这份投影的是 forge 的
// `openShell()`，而它在 `scaffold` 期间就跑完了——早于 `fixtures` 得出这个结论。没有任何
// 一步会回头重烘契约，所以这一轮算出来的收窄，对这一轮的页面是空的。
//
// 实测（宴喜楼 62 视图）：`reservation-period` 的契约列是
// `[mealPeriod, status, lunch, dinner, field2]`，投影说应当只剩 `[mealPeriod, status]`，
// `nocode judge` 就在这一页上报了 3 条 blankColumn。同一份产物把列从 230 加厚到 359 之后，
// fill 降 36%、whitespace 降 26%，blankColumn 从 2 涨到 41——省下的空白被破折号吃掉了。
//
// 这道检查不修它（修法在 forge 的编译边界上，三个候选各自是一个产品决策），它只保证这个
// 差额每次 verify 都看得见，而不是只有跑 judge 才发现。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { projectionReachReport } from '../scripts/verify.mjs';
import { scratchDir } from './paths.mjs';

async function appWith(views, surfaces) {
  const root = await scratchDir('nocode-proj-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/surface-projection.json'),
    JSON.stringify({ schemaVersion: 1, surfaces }),
  );
  await writeFile(
    path.join(root, 'client/src/contract.ts'),
    // 形状要和真产物一致，两处都不能省：类型注解，以及**缩进过的** JSON——
    // `extractContract` 的正则要求闭合花括号独占一行（`([\s\S]*?\n\})\s*as const;`），
    // 紧凑的 JSON.stringify 会被判成「没有契约」，测试于是绿在一个从没被读过的夹具上。
    `export const CONTRACT: AppContract = ${JSON.stringify({ entities: [], views, roles: [] }, null, 2)} as const;\n`,
  );
  return root;
}

test('投影裁掉、契约仍声明的列被报出来，并说清成因', async () => {
  const root = await appWith(
    [{ id: 'reservation-period', columns: ['mealPeriod', 'status', 'lunch', 'dinner'] }],
    { 'reservation-period': { by: 'nocode-fixtures', columns: ['mealPeriod', 'status'] } },
  );
  const r = await projectionReachReport(root);
  assert.equal(r.status, 'warn');
  assert.deepEqual(r.views, [{ view: 'reservation-period', columns: ['lunch', 'dinner'] }]);
  // 数出来的是列不是视图——一个视图搁浅三列和三个视图各搁浅一列，代价不一样。
  assert.match(r.detail, /^2 个列/u);
  // 必须说清「重跑 scaffold 没用」，否则下一个人的第一反应就是重跑。
  assert.match(r.decide, /重跑 `scaffold` 不会修好它/u);
});

test('契约已经和投影一致时通过', async () => {
  const root = await appWith(
    [{ id: 'reservation-period', columns: ['mealPeriod', 'status'] }],
    { 'reservation-period': { by: 'nocode-fixtures', columns: ['mealPeriod', 'status'] } },
  );
  assert.equal((await projectionReachReport(root)).status, 'pass');
});

test('投影没点名的视图不参与——它没被裁过，不是搁浅', async () => {
  const root = await appWith(
    [{ id: 'a', columns: ['x', 'y'] }, { id: 'b', columns: ['z'] }],
    { a: { columns: ['x', 'y'] } },
  );
  assert.equal((await projectionReachReport(root)).status, 'pass');
});

test('没有投影或没有契约时跳过，而不是报成通过', async () => {
  // 「没看」和「看过且干净」在报告里必须长得不一样——本仓为这个假绿付过两次学费。
  const root = await scratchDir('nocode-proj-empty-');
  assert.equal((await projectionReachReport(root)).status, 'skip');
});

// 同一道门的另一半，也是这道门原本看不见的那一半：**记录填得动、契约却不画**的列。
//
// 上面那些用例问的是「投影裁掉的列有没有从契约里消失」。最坏的情况下这两份东西是同一个预测
// 写的——`scaffold` 先按「种子生成器填不动哪些字段」算出收窄，`openShell` 立刻烘进契约——
// 于是它们一致，谁都没读过记录，这道门在下面这种交付上一路绿灯：
//
// 24 个文件的档案导进 `c1…c38`，某实体六列 序号/购买日期/月份/名称/数量/价格，契约只剩
// `[序号, 月份]`，另外四列在全部 987 行导入记录上都有值。交付出去的是没有品名也没有价格的
// 采购流水，用户连报九条「显示不全」，而 typecheck / build / data / fixtures / routes 全绿。
async function importedApp({ projectionEntry, records, columns = ['c1', 'c2', 'c3', 'c4'] } = {}) {
  const root = await appWith(
    [{ id: 'archive-beverages', columns: ['c1', 'c3'] }],
    projectionEntry ? { 'archive-beverages': projectionEntry } : {},
  );
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        entities: [{
          name: 'BeveragePurchase',
          primaryField: 'c1',
          fields: columns.map(name => ({ name, label: name, type: 'text' })),
        }],
        views: [{ id: 'archive-beverages', entity: 'BeveragePurchase', titleField: 'c1', columns }],
      },
    }),
  );
  await writeFile(
    path.join(root, 'industry/fixture-plan.json'),
    JSON.stringify({
      entities: [{
        entity: 'BeveragePurchase',
        identityField: 'c1',
        mode: 'initial-data',
        records: records ?? [{ c1: '1', c2: '2025-05-22', c3: '2025-5', c4: '白桃气泡水' }],
      }],
    }),
  );
  return root;
}

test('记录里有值、契约里不画的列被报出来', async () => {
  const root = await importedApp({
    projectionEntry: { by: 'nocode-unfillable', columns: ['c1', 'c3'] },
  });
  const r = await projectionReachReport(root);
  assert.equal(r.status, 'warn');
  assert.deepEqual(r.hiddenViews, [{ view: 'archive-beverages', columns: ['c2', 'c4'] }]);
  assert.match(r.detail, /有值/u);
});

// 判据只推翻**预测**。把一列从列表上拿掉可以是一个决定，而人写的条目没有 `by`。
test('人写的投影条目不被记录推翻', async () => {
  const root = await importedApp({
    projectionEntry: { columns: ['c1', 'c3'], reason: '这张表只看月份' },
  });
  assert.equal((await projectionReachReport(root)).status, 'pass');
});

// provider 抹掉的字段在客户端上永远没有值，记录里有不代表页面画得出来。
test('provider 抹掉的字段不算被藏起来', async () => {
  const root = await appWith(
    [{ id: 'archive-beverages', columns: ['c1'] }],
    { 'archive-beverages': { by: 'forge-provider-dead', columns: ['c1'] } },
  );
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({
      app: {
        entities: [{
          name: 'BeveragePurchase',
          primaryField: 'c1',
          fields: [
            { name: 'c1', label: '序号', type: 'text' },
            { name: 'c2', label: '联系电话', type: 'phone' },
          ],
        }],
        views: [{ id: 'archive-beverages', entity: 'BeveragePurchase', titleField: 'c1', columns: ['c1', 'c2'] }],
      },
    }),
  );
  await writeFile(
    path.join(root, 'industry/fixture-plan.json'),
    JSON.stringify({
      entities: [{
        entity: 'BeveragePurchase',
        identityField: 'c1',
        mode: 'initial-data',
        records: [{ c1: '1', c2: '13800000000' }],
      }],
    }),
  );
  assert.equal((await projectionReachReport(root)).status, 'pass');
});

// 空白不算填得动——和 `narrowEmptyColumns` 同一个读法，否则这道门会为一列空格叫起来。
test('只有空白值的列不算被藏起来', async () => {
  const root = await importedApp({
    projectionEntry: { by: 'nocode-unfillable', columns: ['c1', 'c3'] },
    records: [{ c1: '1', c2: '   ', c3: '2025-5', c4: '' }],
  });
  assert.equal((await projectionReachReport(root)).status, 'pass');
});
