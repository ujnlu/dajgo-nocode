// 服务端收下了、这个面画不回来的那次 create，也在库里留了一行。
//
// `smoke-qa-residue.test.mjs` 钉住的是「判 pass 的 create 要被拿出来」。这条钉的是另一半：
// 判 `skip`/`unprojected` 的那次 —— `commitVerdict` 的原话是「the server accepted a create
// and the value this flow typed is not on <view> after a reload」。它拒绝给产品打分是对的
//（有界卡片、范围过滤、读不回自己写的面，看起来都长这样），但那一行确确实实进了数据库。
//
// 清理这一侧原来按 `status === 'pass'` 过滤，于是这一行永远看不见。而同一个文件里
// `editedSentinels` 上面那段注释早就把理由写完了，只是写给了 update：
//   「Every update the server took, not only the passing ones. `unprojected` is a save it
//    accepted on a surface that does not draw it back … so a filter on `pass` would leave
//    that sentinel sitting in a seed record.」
// 一模一样的论证，对 create 一字不差地成立，只是从没接上去。
//
// 实测代价：一个 `product-form` 是专门 EntityForm 的产品，create 流必然判 unprojected
//（表单页画不回自己刚写的记录），交付出去的产品列表第四张卡片就是
// `QA-Product-1788554774263`，配一张粉色占位图，坐在评审第一眼看的那一页上。
//
// 把手的形状与 update 不同：create 写的那行不是种子行，所以拿 sentinel 去**删**，不是去还原。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createdRecords, restoreSeedData } from '../scripts/smoke.mjs';

const unprojected = (extra = {}) => ({
  kind: 'mutation', verb: 'create', entity: 'Product', status: 'skip', reason: 'unprojected',
  createdWith: 'QA-Product-1788554774263', ...extra,
});

test('unprojected 的 create 带着 sentinel 出来，read-refused 也是', () => {
  assert.deepEqual(createdRecords([unprojected()]), [
    { entity: 'Product', sentinel: 'QA-Product-1788554774263' },
  ]);
  assert.deepEqual(
    createdRecords([unprojected({ status: 'fail', reason: undefined, finding: 'read-refused' })]),
    [{ entity: 'Product', sentinel: 'QA-Product-1788554774263' }],
  );
});

test('读到了 id 就用 id —— sentinel 只是拿不到 id 时的退路', () => {
  assert.deepEqual(
    createdRecords([unprojected({ status: 'pass', reason: undefined, createdId: 'abc-123' })]),
    [{ entity: 'Product', id: 'abc-123' }],
  );
});

test('服务端没收下的那些，一条都不算', () => {
  // 提交压根没发出去（pass-gap）、被拒绝、以及 200 但没落库，都没有留下行。
  assert.deepEqual(createdRecords([
    unprojected({ status: 'skip', reason: 'pass-gap' }),
    unprojected({ status: 'fail', reason: undefined, finding: 'create-refused' }),
    unprojected({ status: 'fail', reason: undefined, finding: 'create-not-persisted' }),
  ]), []);
});

test('它被算作已结清 —— 删掉了就不该再报成遗留', async () => {
  const report = await restoreSeedData([unprojected()], '/tmp/app', {
    replay: async () => ({ status: 'replayed', restored: [], notReplayable: [], notRefreshed: [] }),
    remove: async (_root, created) => {
      assert.deepEqual(created, [{ entity: 'Product', sentinel: 'QA-Product-1788554774263' }]);
      return { removed: ['Product/fa5b0788'] };
    },
    release: async () => null,
  });
  assert.deepEqual(report.qaRecordsRemoved, { removed: ['Product/fa5b0788'] });
  assert.equal(report.seedRecovery, undefined, '删干净了就不该再印数据库删除那条恢复步骤');
});
