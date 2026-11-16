// 列表页页头的「更多」折叠区,两端一起钉住。
//
// 页头此前是十一个等重控件排一排(六个状态筛选片 + 导出 CSV + 复制为文本 + 导出 Excel +
// 批量导入 + 新建)。实测 1440 下的订单明细:页头 109px、控件折成两排,而**主操作「新建」
// 落在第二排**;390 下四排、301px。导出与批量导入因此收进了一个默认合上的折叠区。
//
// 收起来的代价落在证据那一侧:`scripts/smoke.mjs` 的 `observeExports` 是按
// `button[data-export-capability=…]` 在真实页面上**数**导出按钮的,合上之后它数到 0,
// 会把这一页跳过并报「导出没有落盘」—— 一个导出好好的产品被判成没有回执。
//
// 这个仓库已经为「约定只写了一端」付过一次账(`data-status` 有消费方没有产生方)。所以这条
// 测试同时读渲染器和探针:折叠区在,探针就必须先按开关;探针里那个选择器改了名,这里就红。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const MARKER = 'data-toolbar-more';

test('导出与批量导入收在折叠区里,而不是散在页头那一排上', async () => {
  const list = await read('template-fragment/structures/entity-list-view.tsx');
  const panelAt = list.indexOf('{toolsOffered && toolsOpen && (');
  assert.ok(panelAt > 0, '折叠区的条件渲染不见了');
  const panelEnd = list.indexOf('</div>\n          )}\n        </div>', panelAt);
  assert.ok(panelEnd > panelAt, '找不到折叠区的收口');
  const panel = list.slice(panelAt, panelEnd);
  for (const marker of [
    'data-export-capability="export.csv"',
    'data-export-capability="export.clipboard"',
    'data-export-capability="export.xlsx"',
    'data-document-capability="document.pdf"',
    '<RecordImportDialog',
  ]) {
    assert.ok(panel.includes(marker), `${marker} 不在折叠区里 —— 它又回到页头那一排上了`);
  }
  // 条件渲染,不是 hidden:一个看不见却还在 DOM 里的按钮,对数控件的门是存在的控件,
  // 对 Playwright 又是点不动的,两边都会读错。
  assert.doesNotMatch(list.slice(panelAt, panelAt + 400), /\bhidden=\{/u,
    '折叠区要么渲染要么不渲染,不许用 hidden 留在 DOM 里');
  // 主操作和它同一层,而且排在它后面 —— 这一排的最后一个位置是「新建」的。
  const groupAt = list.indexOf('<div className="ms-auto flex shrink-0 items-center gap-2">');
  assert.ok(groupAt > 0, '命令组不见了');
  const createAt = list.indexOf('action="create"', groupAt);
  const groupEnd = list.indexOf('\n          </div>', groupAt);
  assert.ok(createAt > groupAt && createAt < groupEnd, '「新建」必须在命令组里');
  assert.ok(list.indexOf(`${MARKER}="true"`, groupAt) < createAt,
    '「更多」排在「新建」前面,主操作占这一排的最后一个位置');
});

test('筛选与命令分成两层:状态片在页头那条规则下面', async () => {
  const list = await read('template-fragment/structures/entity-list-view.tsx');
  const headerAt = list.indexOf('<div className={PAGE_HEADER}>');
  const headerEnd = list.indexOf('{/* 筛选条', headerAt);
  assert.ok(headerAt > 0 && headerEnd > headerAt);
  const header = list.slice(headerAt, headerEnd);
  assert.ok(!header.includes('data-state-filter='), '状态筛选片不该再画在页头里');
  assert.ok(!header.includes('data-saved-view='), '存下来的筛选不该再画在页头里');
  assert.ok(!header.includes('data-bulk-count='), '批量条不该再画在页头里');
  assert.ok(list.indexOf('data-list-filter-bar="true"') > headerEnd, '筛选条在规则下面');
  assert.ok(list.indexOf('data-bulk-bar="true"') > list.indexOf('<CollectionSummary'),
    '批量条画在表格正上方,不在页头里');
});

test('smoke 的导出探针先按开那个折叠区,再数按钮', async () => {
  const smoke = await read('scripts/smoke.mjs');
  const fn = smoke.slice(smoke.indexOf('async function observeExports('));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  const pressAt = body.indexOf(`[${MARKER}]`);
  assert.ok(pressAt > 0, `observeExports 没有按 [${MARKER}] —— 折叠着的导出按钮它一个也数不到`);
  const countAt = body.indexOf('page.locator(selector).count()');
  assert.ok(countAt > pressAt, '按开关必须发生在数按钮之前');
  assert.match(body.slice(pressAt, countAt), /\.click\(/u, '找到了开关但没有按');
  // 已经开着就别再按一次 —— 那是把它按回去。
  assert.match(body.slice(pressAt, countAt), /aria-expanded/u,
    '按之前要看 aria-expanded,否则第二次调用会把折叠区关上');
});
