// 保存视图：验收判「灵活性与效率 1/4：无批量操作、保存视图和角色化快捷入口」的最后一半。
// 存在浏览器里而不是库里是个决定：一份筛选是这个人此刻的读法，不是这条业务数据的一部分。
import test from 'node:test';
import assert from 'node:assert/strict';

const M = '../template-fragment/structures/saved-views.ts';
const fake = (initial = {}) => {
  const box = { ...initial };
  return {
    box,
    getItem: key => (key in box ? box[key] : null),
    setItem: (key, value) => { box[key] = value; },
  };
};

test('键按 View 和实体分开，带版本前缀', async () => {
  const { savedViewsKey } = await import(M);
  assert.notEqual(savedViewsKey('a', 'X'), savedViewsKey('a', 'Y'));
  assert.notEqual(savedViewsKey('a', 'X'), savedViewsKey('b', 'X'));
  assert.match(savedViewsKey('a', 'X'), /v1/u);
});

test('存了能读回来，同名是覆盖不是长出第二条', async () => {
  const { writeSavedView, readSavedViews, savedViewsKey } = await import(M);
  const s = fake();
  const key = savedViewsKey('applications', 'JobApplication');
  writeSavedView(key, { name: '待我审', search: '', state: '待审批' }, s);
  writeSavedView(key, { name: '待我审', search: '北京', state: '待审批' }, s);
  const all = readSavedViews(key, s);
  assert.equal(all.length, 1, `同名应覆盖：${JSON.stringify(all)}`);
  assert.equal(all[0].search, '北京');
});

test('读出来的一律过形状检查——存进去的是我们写的，读出来的不一定', async () => {
  const { readSavedViews } = await import(M);
  assert.deepEqual(readSavedViews('k', fake({ k: '不是 JSON' })), []);
  assert.deepEqual(readSavedViews('k', fake({ k: '{"not":"array"}' })), []);
  // 没名字的丢掉；state 的空串归一成 null
  const rows = readSavedViews('k', fake({
    k: JSON.stringify([{ name: '', search: 'x' }, { name: ' 我的 ', search: 1, state: '  ' }]),
  }));
  assert.deepEqual(rows, [{ name: '我的', search: '', state: null }]);
});

test('存不下也不能让列表画不出来', async () => {
  const { writeSavedView, readSavedViews } = await import(M);
  const throwing = {
    getItem() { throw new Error('site data disabled'); },
    setItem() { throw new Error('site data disabled'); },
  };
  assert.deepEqual(readSavedViews('k', throwing), []);
  assert.deepEqual(writeSavedView('k', { name: 'a', search: '', state: null }, throwing), []);
});

test('上限之外顶掉最旧的，删除按名字', async () => {
  const { writeSavedView, removeSavedView, readSavedViews } = await import(M);
  const s = fake();
  for (let i = 0; i < 12; i += 1) {
    writeSavedView('k', { name: `第${i}条`, search: String(i), state: null }, s);
  }
  const all = readSavedViews('k', s);
  assert.equal(all.length, 8);
  assert.equal(all[0].name, '第11条', '最新的排最前');
  assert.equal(removeSavedView('k', '第11条', s).length, 7);
});

test('什么都没筛的时候没什么可存', async () => {
  const { isEmptyFilter } = await import(M);
  assert.equal(isEmptyFilter('', null), true);
  assert.equal(isEmptyFilter('  ', '  '), true);
  assert.equal(isEmptyFilter('北京', null), false);
  assert.equal(isEmptyFilter('', '待审批'), false);
});
