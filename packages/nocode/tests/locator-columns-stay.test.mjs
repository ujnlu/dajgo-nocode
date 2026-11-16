import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { isUninventable, valueForField } from '../scripts/fixtures.mjs';
import { forgeFile, sharedFile } from './paths.mjs';

// `url` 和 `video` 从来没有自己的类型分支，于是落进按**标签**回答的文本词表。两种错法，
// 语料上两种都有：标签命中，散文进了定位符列（`文件地址` 拿到「和平路 128 号 3 层」，
// `纪念视频（YouTube 链接）` —— 画成播放器的那一列 —— 拿到「首页主视觉」）；标签落空，值缺席，
// 然后 `narrowEmptyColumns` 按「每一行都没有的事实」把整列从列表面拿走。
// 实测一份品牌站交付：歌曲列表丢了下载列、视频页丢了观看列、平台页丢了链接列 —— 产品存在的
// 三件事全不在页面上，而每一道静态门都是绿的。
test('a locator is never invented from the text vocabulary', () => {
  const pool = new Map();
  for (const type of ['url', 'video']) {
    for (const label of ['视频', '说明', '备注', '主题', '文件地址', '文档链接']) {
      const value = valueForField({ name: 'f', label, type }, 0, true, pool, 'X1号', 0);
      assert.equal(value, undefined, `${type} labelled ${label} was seeded ${JSON.stringify(value)}`);
    }
  }
});

// 图片照旧有值 —— 这一条收窄的是「造不出来的定位符」，不是「所有媒体」。一张别人的照片仍然是
// 一张真照片，而一个编出来的链接哪儿也去不了：`file` 那条分支上面写的就是这个区别。
test('an image is still seeded, and a required file still gets a real placeholder', () => {
  const pool = new Map();
  const image = valueForField({ name: 'cover', label: '封面', type: 'image' }, 0, true, pool, 'X1号', 0);
  assert.ok(image, 'an image field lost its photograph');
  assert.equal(isUninventable({ type: 'image' }), false);
  assert.equal(isUninventable({ type: 'file', required: true }), false, 'a required file gets a placeholder and must stay fillable');
  assert.equal(isUninventable({ type: 'file' }), true);
  assert.equal(isUninventable({ type: 'text' }), false);
});

// 判据要区分「业务上没有」和「生成器不肯造」。前者该把列收走，后者不该 —— 收走的是控件，
// 不是缺失本身，而管理员正是要在那一列里上传东西。
test('uninventable is exactly the set the narrowing must not treat as an empty column', () => {
  for (const type of ['url', 'video', 'link', 'website']) {
    assert.equal(isUninventable({ type }), true, `${type} is a locator this generator declines`);
  }
  for (const type of ['text', 'longText', 'number', 'currency', 'date', 'status', 'image']) {
    assert.equal(isUninventable({ type }), false, `${type} is an ordinary column`);
  }
});

// 三份同义实现必须逐字一致 —— 生成器那一侧（本模块）、forge 的 `fixture-integrity` 门、
// 以及共享的 `surface-projection`。三处各自持有一份字面量，是因为它们在三个不同的加载时机
// 运行；`SERVER_OWNED_TYPES` 用的是同一套安排，理由也是同一条：漂开的那一天，一列会被一侧
// 留下、被另一侧报成缺陷。
test('the three copies of the uninventable list say the same thing', async () => {
  const gate = await readFile(await forgeFile('scripts', 'fixture-integrity.mjs'), 'utf8');
  const shared = await readFile(await sharedFile('scripts', 'surface-projection.mjs'), 'utf8');
  const locators = /\['url', 'video', 'link', 'website'\]/u;
  assert.match(gate, locators, 'forge fixture-integrity lost the locator list');
  assert.match(shared, locators, 'shared surface-projection lost the locator list');
  for (const source of [gate, shared]) {
    assert.match(source, /\['file', 'attachment', 'document'\]\.includes\(type\) && field\?\.required !== true/u);
  }
});
