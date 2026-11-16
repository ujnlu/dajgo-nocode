// A submission surface for people with no account is a public surface, whatever the
// request calls it. 「候选人自助投递门户（Web Form）」 was a P0 row of an HR request; nothing
// in `PUBLIC_SURFACE` matched, the brief was silent, and the delivered product had no way
// for a candidate to apply. The subject is what makes it public — a member's self-service
// booking is signed in and must stay quiet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSurfaceGap, requestsPublicSurface } from '../scripts/public-surface.mjs';

test('a candidate application portal is a public surface', () => {
  const admin = { roles: [{ id: 'hr_manager' }, { id: 'interviewer' }] };
  for (const prompt of [
    '| 15 | 平台 | 候选人自助投递门户（Web Form） | 社招官网（简化） |',
    'Web Form 投递生成候选人+申请',
    '家长通过报名入口提交报名表，无需账号',
    '公众访客提交观测记录',
  ]) {
    assert.ok(publicSurfaceGap({ prompt, ...admin }), prompt);
  }
  assert.ok(requestsPublicSurface('候选人自助投递门户').includes('候选人自助投递'));
});

test('a signed-in audience serving itself is not one', () => {
  for (const quiet of [
    '会员自助预约团课，教练排课',
    '员工自助提交请假申请，经理审批',
    '健身房的团课预约和私教排课系统，管理教练课程会员排期',
  ]) {
    assert.equal(publicSurfaceGap({ prompt: quiet, roles: [{ id: 'admin' }] }), null, quiet);
  }
});
