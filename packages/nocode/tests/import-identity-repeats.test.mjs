import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedFile } from './paths.mjs';

// 一份采购流水里两行完全相同，是这门生意的常态，不是映射写错了。
//
// 上一版对这种文件给出的修法是「identity 需要一个 `constants` 键」——**这条修法不可能成立**：
// 常量在这个文件的每一行上取值相同，把它并进一个本来就撞的组合，撞得一模一样；它能分开的是
// 两个文件，从来不是一个文件里的两行。交付回来的 24 文件档案上，模型照这句话给 8 个文件各写
// 了一个常量，其中一个 `{"date":"雪糕采购记录"}` 把台账真实的日期列覆盖成了一个标签，然后
// 整个会话在这里结束。
const { identityShortfall, identityCandidates } = await import(
  await sharedFile('scripts/tabular-data-pipeline.mjs'));

const HEADERS = ['购买日期', '名称', '数量', '付款日期'];
const ROWS = [
  { 购买日期: '2026-03-01', 名称: '可乐', 数量: '2', 付款日期: '' },
  { 购买日期: '2026-03-01', 名称: '可乐', 数量: '2', 付款日期: '' },
  { 购买日期: '2026-03-02', 名称: '薯片', 数量: '1', 付款日期: '2026-03-05' },
];

test('任何组合都不唯一时，不再推荐一个不可能奏效的常量', () => {
  const candidate = identityCandidates(HEADERS, ROWS);
  assert.deepEqual(candidate.identityColumns, [], '这份文件确实没有唯一组合');
  const said = identityShortfall({ entity: 'SnackPurchase' }, ['付款日期'], candidate);
  assert.match(said, /no combination of them is distinct/u);
  assert.match(said, /A `constants` key does not fix that/u);
  assert.match(said, /tells two files apart and never two rows of one/u);
});

test('已经声明 primaryFieldRepeats 的实体，被告知直接选一列，而不是再声明一次', () => {
  const said = identityShortfall(
    { entity: 'SnackPurchase' }, ['付款日期'], identityCandidates(HEADERS, ROWS),
    { identityRepeats: true, entity: 'SnackPurchase' });
  assert.match(said, /SnackPurchase already declares `primaryFieldRepeats`/u);
  assert.doesNotMatch(said, /Declare `primaryFieldRepeats: true`/u,
    '它已经声明过了，再让它声明一次就是上一版那条死路');
});

test('没有声明的，被告知去声明，并且被告知这要付一次 redomain', () => {
  const said = identityShortfall(
    { entity: 'SnackPurchase' }, ['付款日期'], identityCandidates(HEADERS, ROWS),
    { identityRepeats: false, entity: 'SnackPurchase' });
  assert.match(said, /Declare `primaryFieldRepeats: true` on SnackPurchase/u);
  assert.match(said, /`redomain` after `scaffold`/u);
});

// 有唯一组合的文件走的还是老路：直接把那个组合报出来。
test('有唯一组合时仍然直接给出答案', () => {
  const headers = ['物品名称', '总价'];
  const rows = [{ 物品名称: '显示器', 总价: '1200' }, { 物品名称: '显示器', 总价: '1500' }];
  const said = identityShortfall({ entity: 'OfficeAsset' }, ['备注'],
    identityCandidates(headers, rows));
  assert.match(said, /is distinct across all 2 of them/u);
  assert.doesNotMatch(said, /primaryFieldRepeats/u);
});
