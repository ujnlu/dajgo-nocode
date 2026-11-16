// 日历画不出行上的控件，补齐动作却把 update/delete 填了上去 —— 正是这个文件说要避免的
// 「凭空多出来的按钮」，只不过是它自己造的。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { forgeRoot } from '../scripts/lib/assets.mjs';

async function viewActions() {
  const source = path.join(await forgeRoot(), 'scripts', 'view-actions.mjs');
  return import(source);
}

test('日历仍然算「由人维护的一批记录」，但不算「画得出行控件」', async () => {
  const { maintainsCollection, drawsRowControls } = await viewActions();
  assert.equal(maintainsCollection('CalendarView'), true, '日历上的记录确实由人维护');
  assert.equal(drawsRowControls('CalendarView'), false, '格子里是条目，不是带控件的行');
});

test('列表、看板、图库照旧拿到全部动词', async () => {
  const { drawsRowControls } = await viewActions();
  for (const type of ['EntityList', 'KanbanBoard', 'GalleryView']) {
    assert.equal(drawsRowControls(type), true, `${type} 画得出行控件`);
  }
});

test('不是集合的面两个问题都答否', async () => {
  const { maintainsCollection, drawsRowControls } = await viewActions();
  for (const type of ['Dashboard', 'ChartView', 'EntityForm', 'EntityDetail']) {
    assert.equal(maintainsCollection(type), false);
    assert.equal(drawsRowControls(type), false);
  }
});

test('日历只留 create —— 在某一天上新增是日历讲得通的动作', async () => {
  const source = await readFile(path.join(await forgeRoot(), 'scripts', 'view-actions.mjs'), 'utf8');
  const at = source.indexOf('const granted = grantedVerbs');
  assert.ok(at > 0, '补齐的那一步要先算出被授予的动词');
  const block = source.slice(at, at + 320);
  assert.match(block, /drawsRowControls\(view\.type\)/u);
  assert.match(block, /verb === 'create'/u);
});
