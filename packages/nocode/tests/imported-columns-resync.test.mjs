// 注意（2026-09-01）：`unfillableColumnProjection` 已不再接线 —— `open-shell.mjs` 不再合并它。
// 产品决定「列上去，内容为空就为空」把播种前的这条预测和播种后的两条同类规则一起停掉了，
// 完整理由写在 `open-shell.mjs` 的调用点。下面测的是这个函数本身仍然算得对，不是它仍在生效。
// 附件导入进来的列，被一个在导入之前算出来的预测从页面上摘掉了——而且每道静态门都是绿的。
//
// `scaffold` 用 `unfillable-fields.mjs` 预测「种子生成器填不动哪些字段」，forge 的
// `openShell` 在同一步把这个收窄烘进 `client/src/contract.ts`。这个预测对**生成**的记录是
// 准的（781 字段实测误裁 0），对**导入**的记录是瞎的：生成器只答得上词表认识的字段形状，而
// 附件的列名是表格作者随手起的。
//
// 实测（24 个文件的档案，导进 `c1…c38`）：某实体的六列是 序号/购买日期/月份/名称/数量/价格，
// 预测留下 `[序号, 月份]`、摘掉另外四列——而那四列在全部 987 行导入记录上都有值。交付出去的
// 是一张没有品名、没有价格的采购流水，一张没有设备的资产台账，一张没有价格的价目表。用户连
// 报九条「显示不全」。
//
// **每道静态门都过了**：`projection-reach` 比的是投影和契约，而这两份东西是同一个预测写的，
// 它们当然一致——谁都没有去读那批记录。
//
// `fixtures --apply` 早就会从盘上的计划把记录带得动的列还回去（`narrowEmptyColumns` 的
// `restored`）。附件这条路走不到它：`data --apply` 自己写计划，之后的 `fixtures --apply`
// 在已定稿的产品上先答 `not-required` 再说，而 SKILL.md 的流程是 `data --apply` 直接进
// `verify`。所以这里由刚写完记录的那条命令去问同一个函数。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resyncImportedColumns, restoredColumnNote } from '../scripts/data-profile.mjs';
import { unfillableFields } from '../scripts/unfillable-fields.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

// 用户那份档案里的一张表，原样：通用字段名 + 中文表头。
const app = {
  locale: 'zh-CN',
  entities: [{
    name: 'BeveragePurchase',
    label: '饮料采购明细',
    primaryField: 'c1',
    fields: [
      { name: 'c1', label: '序号', type: 'text' },
      { name: 'c2', label: '购买日期', type: 'text' },
      { name: 'c3', label: '月份', type: 'text' },
      { name: 'c4', label: '名称', type: 'text' },
      { name: 'c5', label: '数量', type: 'text' },
      { name: 'c6', label: '价格', type: 'text' },
    ],
  }],
  views: [{
    id: 'archive-beverages',
    entity: 'BeveragePurchase',
    titleField: 'c1',
    columns: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'],
  }],
};

const imported = {
  entities: [{
    entity: 'BeveragePurchase',
    identityField: 'c1',
    mode: 'initial-data',
    source: 'imported',
    records: [
      { c1: '1', c2: '2025-05-22', c3: '2025-5', c4: '白桃气泡水', c5: '15', c6: '54' },
      { c1: '2', c2: '2025-05-22', c3: '2025-5', c4: '气泡水荔枝味', c5: '15', c6: '54' },
    ],
  }],
};

const CONTRACT_TAIL = 'export type AppContract = typeof CONTRACT;\n';
const contractSource = views => 'import type { Something } from "./types";\n\n'
  + `export const CONTRACT: AppContract = ${JSON.stringify({ views }, null, 2)} as const;\n\n`
  + CONTRACT_TAIL;

// scaffold 那一刻的投影，由**真的那个预测**算出来而不是手搓一个 tag——这条测试要钉的正是
// 「预测 → 收窄 → 导入 → 还回」整条链，手写的条目会把链子从中间断开。
async function importedRoot() {
  const { unfillableColumnProjection } = await import(
    await sharedFile('scripts', 'surface-projection.mjs'));
  const projection = unfillableColumnProjection(app, unfillableFields({ app }));
  assert.deepEqual(
    projection.surfaces['archive-beverages'].columns,
    ['c1', 'c3'],
    '预测在导入之前只留下词表答得上的那两列——这就是交付出去的那张表',
  );
  const dir = await scratchDir('imported-columns-');
  await mkdir(path.join(dir, 'generated-app/industry'), { recursive: true });
  await mkdir(path.join(dir, 'generated-app/client/src'), { recursive: true });
  const write = (file, value) => writeFile(
    path.join(dir, 'generated-app', file), JSON.stringify(value),
  );
  await write('industry/final-app-definition.json', { app });
  await write('industry/surface-projection.json', { schemaVersion: 1, surfaces: projection.surfaces });
  await write('industry/fixture-plan.json', imported);
  await writeFile(
    path.join(dir, 'generated-app/client/src/contract.ts'),
    contractSource([{ id: 'archive-beverages', archetype: 'EntityList', columns: ['c1', 'c3'] }]),
  );
  return dir;
}

const contractColumns = async (dir, index = 0) => JSON.parse(
  (await readFile(path.join(dir, 'generated-app/client/src/contract.ts'), 'utf8'))
    .match(/AppContract\s*=\s*([\s\S]*?\n\})\s*as const;/u)[1],
).views[index].columns;

test('导入之后，记录带得动的列回到页面上', async () => {
  const dir = await importedRoot();
  const projection = await resyncImportedColumns(dir);
  assert.deepEqual(projection.restored, [{
    view: 'archive-beverages',
    restored: ['c2', 'c4', 'c5', 'c6'],
  }]);
  // 契约才是渲染器读的那一份。只改 `industry/` 的话页面一列都不会多。
  assert.deepEqual(await contractColumns(dir), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
});

// run root 和 app root 两种形状都得认：SKILL.md 的每条命令收的是 run root，而
// `narrowEmptyColumns` 读的是 `generated-app/` 里的文件。
test('收 run root，不是只收 generated-app', async () => {
  const dir = await importedRoot();
  const projection = await resyncImportedColumns(path.join(dir, 'generated-app'));
  assert.deepEqual(projection.restored[0].restored, ['c2', 'c4', 'c5', 'c6']);
});

// 产品决定 2026-09-01：「列上去，内容为空就为空」。导入之后仍然空着的列也留在页面上 ——
// 空格子说的是「这一行没有这个值」，整列消失说的是「这个产品不记这件事」，而表单还在收它。
// 这条原本断言的是相反行为（空列摘掉），随那次决定一起翻过来。
test('导入之后仍然空着的列照样在页面上，空着', async () => {
  const dir = await importedRoot();
  await writeFile(
    path.join(dir, 'generated-app/industry/fixture-plan.json'),
    JSON.stringify({
      entities: [{
        entity: 'BeveragePurchase',
        identityField: 'c1',
        mode: 'initial-data',
        source: 'imported',
        records: [{ c1: '1', c3: '2025-5', c4: '白桃气泡水', c5: '', c6: '   ' }],
      }],
    }),
  );
  const projection = await resyncImportedColumns(dir);
  assert.deepEqual(projection.restored, [{ view: 'archive-beverages', restored: ['c2', 'c4', 'c5', 'c6'] }]);
  // 声明的六列全在:`c4` 带着值,`c2`/`c5`/`c6` 空着,标题都在。
  assert.deepEqual(await contractColumns(dir), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
});

// 记录在盘上是既成事实，重算只是读它。读不成不该把一次成功的导入变成失败。
test('算不出来就当没算，不抛给调用方', async () => {
  const dir = await scratchDir('imported-columns-empty-');
  assert.equal(await resyncImportedColumns(dir), null);
  assert.equal(restoredColumnNote(null), null);
});

// 只播报「还回来了」这一半：收窄在这条路上是常态，也已经在结果的 `narrowed` 里；一列在交付
// 页面上重新出现是对产品的改动，得让人不打开 JSON 就知道。
test('还回来的列有一行播报，纯收窄没有', async () => {
  const note = restoredColumnNote({ narrowed: [{ view: 'a', dropped: ['x'] }] });
  assert.equal(note, null);
  const said = restoredColumnNote({ restored: [{ view: 'archive-beverages', restored: ['c4', 'c6'] }] });
  assert.match(said, /2 column\(s\)/u);
  assert.match(said, /1 list surface\(s\)/u);
});
