// 「未登录读泄露」这条断言，要先问这扇门挡的是什么。
//
// 实测记录（light-web-b-plus-c-03，findings F3）：一个 B+C 双受众产品，`smoke.json`
// 第一条判 `signed-out-read-leak` /「/digital-memorial-portal-home rendered 6 record(s)
// to a context with no session」，`status` 被拉成 `blocked`。独立复核两次，两个方向都是对的：
//
//   匿名读公开纪念馆        → 200，6 条        （应放行，放行了）
//   匿名写 ToB 实体        → 403 Role is not allowed to create（应拒绝，拒绝了）
//   伪造 persona 提权 admin → 403             （应拒绝，拒绝了）
//   匿名写 ToC 允许项       → 200 且可 readback（应放行，放行了）
//
// 拒绝发生在授权投影层（`router.ts` 只对 `scope: 'all'` 挡匿名，对 `elevated` 落到
// localDemoRole=`visitor`，而 visitor 的 policy 是 read:true / create:false），
// 不是靠前端不画按钮。产物没错，是断言错了。
//
// 代价是真实的：这条误报排第一，直接把整份 verdict 拒黑，真正该被看见的第 2、3 条
// （`create-refused` / `update-refused`，data URL 无效）被埋在它后面。
//
// 判据本来就在仓库里，只是没接到这里：`persona-authority.ts` 的 `doorScopeOf` 早就把
// `all`（不登录什么都看不到）和 `elevated`（公开浏览照旧，只有提权要口令）分成两档，
// `verify.mjs:1292` 和 `preview.mjs:80` 两处都读了 `declared.scope === 'elevated'`，
// 只有 smoke 把「声明了门」当成「匿名不许读到任何东西」。
//
// 所以这里钉的是：
//   1. `scope: 'all'` 时行为一个字不变 —— 匿名读到记录或看到写控件，照旧是 leak；
//   2. `scope: 'elevated'` 时匿名读到记录不是缺陷，那正是公开的那一半；
//   3. 但 `elevated` 也不是免检：匿名手里出现**门后角色**，或者匿名能看到地板之上的
//      写控件，仍然是 leak —— 否则这条修复会把真的越权也放过去。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { doorScopeOfPlan, signedOutVerdict } from '../scripts/smoke.mjs';

const flow = { route: '/portal-home', viewId: 'portal-home' };

test('全挡的门：匿名读到记录还是 leak，一个字不变', () => {
  const verdict = signedOutVerdict({
    ...flow, doorScope: 'all', records: 6, mutationControls: 0, activeRole: null,
  });
  assert.equal(verdict.status, 'fail');
  assert.equal(verdict.finding, 'signed-out-read-leak');
});

test('全挡的门：匿名只看到写控件也还是 leak', () => {
  const verdict = signedOutVerdict({
    ...flow, doorScope: 'all', records: 0, mutationControls: 3, activeRole: null,
  });
  assert.equal(verdict.status, 'fail');
  assert.equal(verdict.finding, 'signed-out-read-leak');
});

test('只挡提权的门：匿名读到公开记录不是缺陷 —— 那就是公开的那一半', () => {
  const verdict = signedOutVerdict({
    ...flow, doorScope: 'elevated', records: 6, mutationControls: 0,
    activeRole: 'visitor', gatedRoles: ['admin', 'editor'],
  });
  assert.equal(verdict.status, 'pass', '这条误报把真 blocker 排到了后面');
  assert.match(verdict.evidence, /elevated|floor|公开|public/iu);
});

test('只挡提权的门也不是免检：匿名手里拿到门后角色，仍然是 leak', () => {
  const verdict = signedOutVerdict({
    ...flow, doorScope: 'elevated', records: 6, mutationControls: 0,
    activeRole: 'admin', gatedRoles: ['admin', 'editor'],
  });
  assert.equal(verdict.status, 'fail');
  assert.equal(verdict.finding, 'signed-out-elevated-role');
  assert.match(verdict.why, /admin/u);
});

test('没有门的产物照旧不判 —— 公开读者是它要的读者', () => {
  const verdict = signedOutVerdict({
    ...flow, doorScope: null, records: 6, mutationControls: 2, activeRole: null,
  });
  assert.equal(verdict.status, 'skip');
});

test('页面状态读不出来时报的是读不出来，不是通过', () => {
  const verdict = signedOutVerdict({ ...flow, doorScope: 'all', records: null });
  assert.equal(verdict.status, 'skip');
});

// 档位从产物自己的 `domain-plan.json` 读，跟服务端 `doorScopeOf` 同一份声明。
test('门的档位读的是 evalAccess.scope，跟服务端同一个判据', () => {
  assert.equal(doorScopeOfPlan({ evalAccess: { passcode: 'x', accounts: [{ role: 'a', identifier: 'i' }], scope: 'elevated' } }), 'elevated');
  assert.equal(doorScopeOfPlan({ evalAccess: { passcode: 'x', accounts: [{ role: 'a', identifier: 'i' }] } }), 'all');
  assert.equal(doorScopeOfPlan({ app: { evalAccess: { passcode: 'x', accounts: [{ role: 'a', identifier: 'i' }], scope: 'elevated' } } }), 'elevated');
  assert.equal(doorScopeOfPlan({}), null);
  assert.equal(doorScopeOfPlan(null), null);
  // 声明了 scope 却没有账号/口令 —— 那不是一扇门，别当门判。
  assert.equal(doorScopeOfPlan({ evalAccess: { scope: 'elevated', accounts: [] } }), null);
});

// 接线：判据存在而调用方没读它，是这条误报的原样复发。
test('探针真的把档位读进去了，并且 blocked 不再被这一条单独触发', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  assert.match(source, /signedOutVerdict\(/u, '探针必须走这条纯判据，而不是内联那套旧断言');
  assert.match(source, /doorScopeOfPlan|doorScope/u, '档位必须被读出来传进去');
  const probe = source.slice(source.indexOf('async function runSignedOutProbe'));
  assert.doesNotMatch(
    probe.slice(0, probe.indexOf('async function runRoleTamperProbe')),
    /finding: 'signed-out-read-leak'/u,
    '判据不许在探针里再写第二份 —— 两份就会对同一扇门给出两种答案',
  );
});
