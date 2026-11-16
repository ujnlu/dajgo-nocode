// 进度行是唯一会离开交付机的东西。
//
// 起因是一份贴回来的运行结果：九行 `pass`/`fail`/`skip`，`fail role tamper employee→hr-manager`
// 是其中唯一的红，而这一行说不出它是哪一种失败。那个探针会报两种，修法方向相反：
// `role-tamper-unreadable` 是那个账号根本没登录上（查凭据和门），`client-trusted-role` 是服务端
// 认了浏览器自己拼的身份串（查 `gatedRolesOf`）。答案在 JSON 里，而 JSON 正是被截掉的那部分。
//
// 这里钉三条：非 pass 的行带上 finding 与 why；pass 的行一个字不变；以及绑定失败时 429 不再被
// 记成红——它和「这个账号登不上」在页面上长得一模一样，只有前者的修法是「等一会儿再跑」。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { progressLine } from '../scripts/smoke.mjs';

test('a failing progress line names the finding and the reason', () => {
  const line = progressLine('fail', 'role tamper employee→hr-manager', {
    status: 'fail',
    finding: 'client-trusted-role',
    why: 'replacing the employee session with a client-authored hr-manager persona elevated the active role',
  });
  assert.match(line, /^fail role tamper employee→hr-manager — client-trusted-role: /u);
  assert.match(line, /elevated the active role$/u);
});

test('a passing progress line is exactly what it was', () => {
  assert.equal(
    progressLine('pass', 'create departments as hr-manager', { status: 'pass', evidence: 'a row was written' }),
    'pass create departments as hr-manager',
  );
});

test('a skip carries its reason too, and a reason-less verdict still prints its label', () => {
  assert.equal(
    progressLine('skip', 'delete employees as hr-manager', { status: 'skip', why: 'no delete control is offered' }),
    'skip delete employees as hr-manager — no delete control is offered',
  );
  assert.equal(progressLine('fail', 'notification Offer', {}), 'fail notification Offer');
});

test('a multi-line reason arrives on one line, and a very long one is bounded', () => {
  const line = progressLine('fail', 'x', { why: `first\n   second\tthird ${'y'.repeat(600)}` });
  assert.ok(!line.includes('\n'), 'the progress line must stay one line');
  assert.match(line, /first second third/u);
  assert.ok(line.length < 460, `bounded, got ${line.length}`);
});

// 源码断言,因为这两处要真跑一次浏览器才走得到。判据是「这一支存在」,不是它的措辞。
test('the tamper probe splits a throttled sign-in from an account that cannot bind', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const probe = source.slice(
    source.indexOf('async function runRoleTamperProbe'),
    source.indexOf('const NOTIFICATION_SPY'),
  );
  assert.ok(probe.length > 0, 'runRoleTamperProbe must still be there to grade');
  assert.match(probe, /binding\.throttled/u, 'a 429 is this pass arriving too fast, not an escalation defect');
  assert.match(probe, /finding: 'sign-in-throttled'/u);
  assert.match(probe, /finding: 'role-tamper-unreadable'/u);
});

test('a flow that never signed in announces itself instead of continuing in silence', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const branch = source.slice(source.indexOf("finding: binding.throttled ? 'sign-in-throttled' : 'persona-unbound'"));
  const announced = branch.indexOf('onProgress?.(progressLine(');
  const continued = branch.indexOf('continue;');
  assert.ok(announced > -1 && announced < continued, 'the unbound verdict must be printed before the loop moves on');
});
