// 交付时说清楚 `/sign-in` 是什么。
//
// 每一次 scaffold 都会路由一个登录面，而它是身份选择器：服务端按所选角色返回数据与权限，
// 不校验密码。`eval-sign-in.tsx` 把这句话印在页面上，`references/sign-in.md` 用整节论证
// 它——两处都不在收到构建产物的人的必经路径上。一份外部评审正好落在这里：「如果用户说
// 『内部系统、管理员、登录、权限』，生成结果很容易让人误以为已经有正式认证」。缺的从来
// 不是机制，是没有任何一条命令的输出说过这句话。
//
// 报告而不是门：这里只有一种模式（真身份是 Manus OAuth，不归这个技能签发），所以三态
// 枚举会命名两个不存在的模式。
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { omitRepeatedRationale, signInReport } from '../scripts/verify.mjs';
import { scratchDir } from './paths.mjs';

test('默认那扇门报成 demo-persona，并指向它自己的组件', async () => {
  const root = await scratchDir('nocode-signin-');
  const report = await signInReport(root);
  assert.equal(report.mode, 'demo-persona');
  assert.match(report.surface, /eval-sign-in\.tsx$/u);
  // 一份交付里被评审按地址栏读出来的那几个路径，全都指向同一扇门。
  assert.deepEqual(report.paths, ['/sign-in', '/signin', '/login', '/log-in']);
  assert.match(report.note, /not authentication/u);
  assert.match(report.note, /production sign-in/u);
});

test('自写的登录页改的是 surface，不是这句话', async () => {
  const root = await scratchDir('nocode-signin-');
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(path.join(root, 'client/src/pages/SignIn.tsx'), 'export default () => null;\n');
  const report = await signInReport(root);
  assert.match(report.surface, /pages\/SignIn\.tsx$/u);
  // 自写页仍然只能绑 persona——scaffold 把它路由到同一个位置，`useSignInGate()` 是同一个。
  assert.equal(report.mode, 'demo-persona');
});

// 声明了评测账号的构建报的是另一件事,而且必须把账号本身交出来。
//
// 理由不是完整性:那种构建里没登录的访客**一个权限都没有**(`router.ts` 的
// `ANONYMOUS_ROLE`),所以交接时少了这张表,产品在审阅者手里就是打不开的 ——「指定评测账号
// 无法按要求登录」正是一份交付被判过的原话。
test('声明了评测账号的构建报成 passcode，并交出账号表', async () => {
  const root = await scratchDir('nocode-signin-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify({
    evalAccess: {
      passcode: 'eval-2026',
      accounts: [
        { identifier: 'admin@example.test', role: 'admin' },
        { identifier: 'guard@example.test', role: 'guard' },
      ],
    },
  }));
  const report = await signInReport(root);
  assert.equal(report.mode, 'passcode');
  assert.equal(report.passcode, 'eval-2026');
  assert.deepEqual(report.accounts, [
    { identifier: 'admin@example.test', role: 'admin' },
    { identifier: 'guard@example.test', role: 'guard' },
  ]);
  // 说的是这扇门为什么挡得住:校验在服务端,浏览器里写一个角色绑不到任何东西。
  assert.match(report.note, /on the server/u);
  assert.match(report.note, /binds nothing/u);
  // 而它仍然不是身份认证 —— 这句话在两种模式里都不能丢。
  assert.match(report.note, /not authentication/u);
});

// 账号表残缺(有口令没账号,或有账号没口令)不是一扇门,报法退回默认那一种。
test('残缺的账号表不算一扇门', async () => {
  const root = await scratchDir('nocode-signin-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/domain-plan.json'),
    JSON.stringify({ evalAccess: { passcode: 'eval-2026', accounts: [] } }));
  const report = await signInReport(root);
  assert.equal(report.mode, 'demo-persona');
  assert.equal(report.passcode, undefined);
});

test('论证说一次，事实每次都在', () => {
  const verdict = { status: 'ok', signIn: { mode: 'demo-persona', surface: 'x', paths: ['/sign-in'], note: 'long' } };
  const first = omitRepeatedRationale(verdict, []);
  assert.equal(first.verdict.signIn.note, 'long');
  const second = omitRepeatedRationale(verdict, first.said);
  assert.notEqual(second.verdict.signIn.note, 'long', '第二次不该再付这段散文');
  assert.equal(second.verdict.signIn.mode, 'demo-persona', '模式是事实，必须每次都在');
  assert.deepEqual(second.verdict.signIn.paths, ['/sign-in']);
});
