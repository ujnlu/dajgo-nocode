import test from 'node:test';
import assert from 'node:assert/strict';
import {
  disqualifyingFindings, roleReach, scoreBusiness, THRESHOLDS,
} from '../scripts/lib/business-score.mjs';

// The gate's own sentence, verbatim from a delivered 农业巡检 run. Parsed rather than
// recomputed, so the shape of that sentence is part of the contract between the two.
const NAV_DETAIL = '默认角色 operator 可达 17/17 个导航目的地；admin 17/17，manager 17/17，'
  + 'operator 17/17，auditor 12/17（有权却进不去 5），tenant_admin 17/17，super_admin 13/17（有权却进不去 4）';

const verdictWith = (rows = [], extra = {}) => ({
  status: 'ok',
  results: [
    { gate: 'typecheck', status: 'pass' },
    { gate: 'build', status: 'pass' },
    { gate: 'navigation-access', status: 'pass', detail: NAV_DETAIL },
    { gate: 'surface-kind', status: 'pass', detail: '请求没有点名任何页面形态' },
    { gate: 'fixtures', status: 'pass', notes: [] },
    { gate: 'row-visibility', status: 'pass', detail: '' },
    ...rows,
  ].filter((row, index, all) => all.findIndex(other => other.gate === row.gate) === index),
  ...extra,
});
// Replaces a default row rather than appending, since `verdictWith` keeps the first of
// each gate.
const withGate = (gate, row, extra) => verdictWith([], extra) && ({
  ...verdictWith([], extra),
  results: verdictWith([], extra).results.map(r => (r.gate === gate ? { gate, ...row } : r)),
});

test('a structural score identifies its scope and exposes sampled browser coverage', () => {
  const result = scoreBusiness(verdictWith(), { smoke: { status: 'ok', ran: 9,
    coverage: '9 of 43 contract-declared flows' } });
  assert.equal(result.scoreScope, 'structural-business-gates');
  assert.equal(result.officialScore, null);
  assert.deepEqual(result.acceptance.browser, { status: 'ok', checksRun: 9,
    declaredFlows: 43, scope: 'sample' });
  assert.equal(result.acceptance.externalServices, 'not-measured');
  assert.equal(result.acceptance.fullPrdAcceptance, 'not-measured');
});

test('missing browser evidence stays unknown rather than becoming a full pass', () => {
  const result = scoreBusiness(verdictWith());
  assert.equal(result.acceptance.browser.status, 'not-measured');
  assert.equal(result.acceptance.browser.checksRun, null);
});

test('a role is counted once, at its worst reading', () => {
  const roles = roleReach(NAV_DETAIL);
  // `operator` appears twice in that sentence — once as the default role and once in the
  // list. Counting it twice lets a product with one healthy role outvote its own gaps.
  assert.equal(roles.filter(r => r.role === 'operator').length, 1);
  const auditor = roles.find(r => r.role === 'auditor');
  assert.deepEqual({ reached: auditor.reached, granted: auditor.granted }, { reached: 12, granted: 17 });
});

test('reaching exactly half the granted destinations disqualifies, it does not average away', () => {
  // 便利店台账's auditor reaches 2 and is kept out of 2 more it holds `read` on. The counts
  // here are small enough that an exact half is a common reading rather than a rounding
  // artefact, which is why the boundary is `<=`.
  //
  // 括号是必须写的:斜杠后面那个数是**全部**导航目的地,不是这个角色被授权的量,所以
  // `auditor 2/4` 单独一句说的是「被授权 2 个、两个都走得到」——一个窄身份,不是一个被锁住的
  // 身份。这个夹具原来就少了这半句,于是这条断言一直在另一个平面上为真。
  const half = withGate('navigation-access', {
    status: 'pass', detail: 'auditor 2/4（有权却进不去 2），admin 4/4',
  });
  const scored = scoreBusiness(half);
  assert.ok(scored.findings.some(f => f.rule === 'roleLocked'),
    'a role reaching exactly half must be a blocker, not a major');
  assert.equal(scored.verdict, 'disqualified');
});

test('a named page shape the product does not contain is not absorbable', () => {
  const unmet = withGate('surface-kind', {
    status: 'warn', detail: '请求点名了 1 处页面形态，产物兑现 0 处；产物含有的种类：List',
  });
  const scored = scoreBusiness(unmet);
  const finding = scored.findings.find(f => f.rule === 'requestUnfulfilled');
  assert.ok(finding, 'a request that names a shape and gets none must be reported');
  assert.deepEqual({ named: finding.named, met: finding.met }, { named: 1, met: 0 });
  assert.equal(disqualifyingFindings(scored.findings).length > 0, true);
});

test('a met request shape scores nothing against the product', () => {
  const met = withGate('surface-kind', {
    status: 'pass', detail: '请求点名了 2 处页面形态，产物兑现 2 处',
  });
  assert.equal(scoreBusiness(met).findings.some(f => f.rule === 'requestUnfulfilled'), false);
});

test('a product that does not build has no business score', () => {
  const broken = withGate('build', { status: 'fail' });
  const scored = scoreBusiness(broken);
  assert.ok(scored.disqualifying.some(f => f.rule === 'buildFailed'));
  assert.equal(scored.verdict, 'disqualified');
});

test('a requested capability with no executable outcome disqualifies the product', () => {
  const scored = scoreBusiness(verdictWith(), { requirementTrace: { blocked: 1 } });
  assert.ok(scored.disqualifying.some(finding => finding.rule === 'requestOutcomeMissing'));
  assert.equal(scored.verdict, 'disqualified');
});

test('an unresolved semantic requirement disqualifies the product', () => {
  const scored = scoreBusiness(verdictWith(), {
    semanticProof: { proved: 2, repairable: 0, needsAi: 1, blocked: 0 },
  });
  const finding = scored.disqualifying.find(row => row.rule === 'requestSemanticRepairNeeded');
  assert.ok(finding);
  assert.equal(finding.needsAi, 1);
});

test('a deterministic repair that has not been applied still disqualifies the product', () => {
  const scored = scoreBusiness(verdictWith(), {
    semanticProof: { proved: 2, repairable: 1, needsAi: 0, blocked: 0 },
  });
  const finding = scored.disqualifying.find(row => row.rule === 'requestSemanticRepairable');
  assert.ok(finding);
  assert.equal(finding.repairable, 1);
});

test('pack-supplement unsurfaced verbs are carried, never scored', () => {
  // 953 of the corpus's 1,144 maintained entities have this shape. A dimension that fires
  // on 83% of the catalogue is a constant, not a measurement — `capability-coverage.mjs`
  // reached the same conclusion and reports rather than fails.
  const withGaps = verdictWith([], { capabilities: { unsurfaced: [
    { entity: 'A', provenance: 'pack-supplement' },
    { entity: 'B', provenance: 'pack-supplement' },
    { entity: 'C', provenance: 'pack-supplement' },
    { entity: 'D', provenance: 'pack-supplement' },
  ] } });
  const scored = scoreBusiness(withGaps);
  assert.equal(scored.unscored.verbsGrantedButUnsurfaced, 4);
  assert.equal(scored.findings.some(f => /unsurfaced/iu.test(f.rule)), false,
    'unsurfaced verbs must not reach the score');
});

test('a request-owned entity with no surface disqualifies the product', () => {
  const withGap = verdictWith([], { capabilities: { unbuilt: [
    { entity: 'Quote', label: '报价单', provenance: 'prompt' },
  ] } });
  const scored = scoreBusiness(withGap);
  const finding = scored.findings.find(f => f.rule === 'requestCapabilityMissing');
  assert.ok(finding, 'the request-owned gap never reached the business score');
  assert.equal(finding.kind, 'unbuilt');
  assert.equal(scored.verdict, 'disqualified');
});

test('request-owned unsurfaced and undrawable actions disqualify the product', () => {
  const withGaps = verdictWith([], { capabilities: {
    unsurfaced: [{ entity: 'Quote', unsurfaced: ['delete'], provenance: 'prompt' }],
    undrawable: [{ view: 'quote-board', undrawable: ['create'], provenance: 'prompt' }],
  } });
  const scored = scoreBusiness(withGaps);
  assert.deepEqual(
    scored.findings.filter(f => f.rule === 'requestCapabilityMissing').map(f => f.kind).sort(),
    ['undrawable', 'unsurfaced'],
  );
  assert.equal(scored.verdict, 'disqualified');
});

test('a hand-authored page without authorization guards disqualifies the product', () => {
  const withGap = verdictWith([], { capabilities: { unguarded: [
    { file: 'client/src/pages/admin.tsx', unguarded: ['route access', 'entity read access'] },
  ] } });
  const scored = scoreBusiness(withGap);
  assert.ok(scored.findings.some(f => f.rule === 'authorizationGuardMissing'));
  assert.equal(scored.verdict, 'disqualified');
});

test('the score says out loud that nothing was clicked', () => {
  // The failure mode this exists against: a green number read as "the product works".
  // Every measurement here is of a product standing still.
  assert.match(scoreBusiness(verdictWith()).notMeasured, /verify --browser/u);
});

test('a clean product scores 100', () => {
  const clean = withGate('navigation-access', { status: 'pass', detail: 'admin 4/4，operator 4/4' });
  const scored = scoreBusiness(clean);
  assert.equal(scored.score, 100);
  assert.equal(scored.verdict, 'good');
});

test('the thresholds are the ones the three calibration products were measured against', () => {
  // Worst role per product across six: 1.00 (物流调度 23/23), 0.71 (农业巡检 12/17), 0.67
  // (精品酒店 4/6), 0.59 (社区诊所 13/22), 0.50 (便利店 2/4), 0.20 (招聘管理 1/5).
  // `major` sits above the best *imperfect* one deliberately — a dimension satisfied by
  // every product it was calibrated on measures nothing. The sixth product is why this
  // one survived review: 物流调度 scores clean on it, so it is a spread and not a floor.
  assert.ok(THRESHOLDS.roleReachMajor > 0.71, 'major must not be satisfied by the best observed product');
  assert.equal(THRESHOLDS.roleReachBlocker, 0.5);
});


// 分母的两种读法在一份真产物上给出相反结论,而门自己是对的那一个。
//
// 实测来源:38 实体的酒店后台,8 个角色的授权范围各不相同(hotel-admin 62、service-manager
// 13…),每个角色都走得到它有 `read` 的每一页 —— `navigation-access` 判 pass,一个「有权却
// 进不去」的括号都没印。而这条规则把斜杠后面的 62 读成「被授权」,于是 8 个角色里 7 个被判
// blocker,`judge --business` 直接 disqualified。
test('被授权的量是 reach + 被挡住的量,不是导航总数', () => {
  const narrow = 'hotel-admin 62/62，service-manager 13/62，marketer 13/62';
  const roles = roleReach(narrow);
  for (const entry of roles) {
    assert.equal(entry.granted, entry.reached,
      `${entry.role} 没有被挡住的条目,被授权的量就等于走得到的量`);
    assert.equal(entry.ratio, 1);
  }
  assert.notEqual(scoreBusiness(withGate('navigation-access', { status: 'pass', detail: narrow })).verdict,
    'disqualified', '窄身份不是缺陷,门自己判 pass');

  // 而真正被锁住的那一个照样是 blocker:`navigation-access` 文件头记的那份产物,
  // hotel-admin 可达 23/62,其中 39 条它有 read 却被导航挡住。
  const locked = 'hotel-admin 23/62（有权却进不去 39），analyst 6/62（有权却进不去 37）';
  const worst = roleReach(locked).find(entry => entry.role === 'hotel-admin');
  assert.deepEqual({ reached: worst.reached, granted: worst.granted }, { reached: 23, granted: 62 });
  assert.ok(scoreBusiness(withGate('navigation-access', { status: 'fail', detail: locked }))
    .findings.some(finding => finding.rule === 'roleLocked'));
});
