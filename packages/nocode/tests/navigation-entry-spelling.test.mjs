import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';
import { navAdmits } from '../scripts/smoke.mjs';
import { navigationEntriesFor, navigationTarget } from '../scripts/lib/navigation-target.mjs';

// 导航条目有两种拼法，语料里两种都在用（417 个包：329 个 `view`，88 个 `viewId`），而
// `industry/final-app-definition.json` 保留包自己写的那份。只读 `.view` 的读者在那 88 个包
// 上整片失效，且静默 —— 找不到条目不是报错，是「没有这条导航」。两端在这里一起钉住。
const definition = spelling => ({
  app: {
    entities: [{ name: 'Photo', label: '照片', fields: [{ name: 'caption', label: '说明', type: 'text' }] }],
    views: [
      { id: 'admin-photos', type: 'EntityList', entity: 'Photo', columns: ['caption'], actions: ['delete'] },
    ],
    navigation: [{ label: '照片管理', [spelling]: 'admin-photos', roles: ['admin'] }],
    roles: [{ id: 'admin', label: '管理员' }, { id: 'visitor', label: '访客' }],
  },
});

const requirements = [{
  id: 'r-admin-photos',
  source: 'user',
  text: '照片管理：多图上传、灯箱浏览、删除',
  contractKeys: ['entity:Photo', 'view:admin-photos', 'navigation:admin-photos'],
}];

test('a navigation entry is read by either spelling, and by nothing else', () => {
  assert.equal(navigationTarget({ view: 'a' }), 'a');
  assert.equal(navigationTarget({ viewId: 'a' }), 'a');
  assert.equal(navigationTarget({ view: 'a', viewId: 'b' }), 'a', '`view` wins where a pack carries both');
  assert.equal(navigationTarget({ view: '' }), null, 'an empty string is not a destination');
  assert.equal(navigationTarget({ view: 42 }), null);
  assert.equal(navigationTarget(null), null);
  assert.deepEqual(navigationEntriesFor(null, 'a'), [], 'a contract with no navigation is not a crash');
  assert.equal(navigationEntriesFor([{ viewId: 'a' }, { view: 'b' }], 'a').length, 1);
});

// The row this defect actually cost. `navigation:<id>` was false on every `viewId` pack, so its
// completeness requirements sat at `needs-ai` for good: `judge --business` disqualifies on any
// `needsAi > 0`, and the AI repair round it sends a run to cannot patch navigation at all --
// `contractPatch` has no such key. One measured delivery spent 13m49s there and proved nothing.
for (const spelling of ['view', 'viewId']) {
  test(`a completeness key resolves against navigation spelled \`${spelling}\``, () => {
    const ledger = buildSemanticProofLedger(requirements, definition(spelling), {});
    const row = ledger.requirements[0];
    assert.doesNotMatch(
      String(row.reason ?? ''), /contract keys are missing/u,
      'the entry is in the contract; reporting it missing is the reader being half-written',
    );
  });
}

// The fix reads a second spelling; it does not make the key unfalsifiable. An entry pointing at
// a view this contract does not declare is still a gap, and has to keep saying so.
test('a navigation entry pointing at no declared view still fails the key', () => {
  const dangling = definition('viewId');
  dangling.app.navigation = [{ label: '照片管理', viewId: 'not-a-view', roles: ['admin'] }];
  const ledger = buildSemanticProofLedger(requirements, dangling, {});
  assert.match(String(ledger.requirements[0].reason ?? ''), /navigation:admin-photos/u);
});

// The second reader, and the one inside a release gate: `navAdmits` answers "admits everyone"
// when it finds no entry, so a spelling it cannot read reads as no navigation at all -- and the
// flow planner then grades a (role, view) pair the product withholds.
for (const spelling of ['view', 'viewId']) {
  test(`navAdmits honours role scoping on navigation spelled \`${spelling}\``, () => {
    const contract = definition(spelling);
    assert.equal(navAdmits(contract, 'admin-photos', 'admin'), true);
    assert.equal(
      navAdmits(contract, 'admin-photos', 'visitor'), false,
      'an entry scoped to admin withholds the view; an unreadable entry silently admits everyone',
    );
    assert.equal(navAdmits(contract, 'a-view-with-no-entry', 'visitor'), true, 'no entry still admits');
  });
}
