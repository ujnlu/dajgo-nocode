// 公开页上通向那扇门的入口。
//
// 判词逐字是「公开页没有规定文案与位置的登录入口」（`landing.login-trigger-missing`，
// 一份公开目录加门后管理员的交付，D1 里 rep=0 —— 也就是一分都没拿到）。
//
// 拆开看，门那一半当时全在：`render-app.mjs` 的 `SIGN_IN_PATHS` 认四种拼法，
// `SIGN_IN_NAMESPACES` 从页面前缀加 `evalAccess.loginPath` 的父前缀推出来，
// `signInDestination()` 按角色分落点，`EvalSignIn` 也画得出那张表单。缺的是**一个还没登录过
// 的读者看得见的东西指向它**：产品里唯一通向门的控件写着「切换账号」，藏在一个以他当前身份为
// 标签的下拉面板里面。他没有账号可切，也没有理由点开那个下拉。
//
// 所以这一族测试钉三件事：那个入口存在（文案）、它在这一排的行末（位置）、以及它**不在**
// `RoleSwitcher` 的根节点里面 —— 最后一条不是洁癖，是浏览器 QA 的 `activateRole` 在想点的
// 选项不可见时先点那个根节点来展开面板，根节点里多一个可点的锚点就是让那次展开有几率变成一次
// 整页跳转。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { repoFile, templateFile } from './paths.mjs';

async function switcherSource() {
  return readFile(await templateFile('client/src/business/RoleSwitcher.tsx'), 'utf8');
}

test('有门而这个人还没进过门时，才画那个登录入口', async () => {
  const source = await switcherSource();
  assert.match(source, /export function SignInEntry\(/u,
    '看得见的入口是一个自己的导出，不是面板里那条路的别名');

  const guard = source.match(/function doorNotYetEntered\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(guard, '判据要有一个自己的名字 —— 三个条件写在 JSX 里读不出为什么');

  // `loading` 那一帧还不知道这个人是谁。先给每个已登录的读者画一次登录入口，是用一次闪烁
  // 换一个没有的信息 —— 和 `App.tsx` 里那道 `!loading && evalSignIn.required` 同一条理由。
  assert.match(guard, /if \(actor\.loading\) return false;/u,
    '在飞的那一帧不画：那时「他是谁」还没有答案');
  // 没有门的产品一个字都不多。`gatedRoles` 为空表示每个角色都在地板上。
  assert.match(guard, /gatedRoles\.length === 0\) return false;/u,
    '没有门的产品不该长出一个通向 404 的入口');
  // `signedIn` 是服务端说的。`evalAccess.accounts` 允许把默认角色也印在那张表上，那种账号
  // 进来之后当前角色仍然不在 `gatedRoles` 里，而他已经进过门了。
  assert.match(guard, /if \(actor\.signedIn\) return false;/u,
    '进过门的人看到的应该是「退出登录」，不是第二个登录入口');
  assert.match(guard, /return !gatedRoles\.includes\(actor\.role\);/u,
    '当前角色在名单里就意味着他是从门里来的');
});

test('入口是一个锚点，带着回到刚才那一页的 next', async () => {
  const source = await switcherSource();
  const entry = source.slice(source.indexOf('export function SignInEntry('));
  // `<a href>` 而不是 `<button onClick>`：门画在 Shell 之外（`App.tsx` 的 `AppBody`），
  // 进门是一次完整加载，而这正是一个普通锚点做的事 —— 顺带它可以被右键、中键和收藏。
  assert.match(entry, /<a\s/u, '一个登录入口该是一个链接');
  assert.match(entry, /href=\{`\/sign-in\?next=\$\{encodeURIComponent\(here\)\}`\}/u,
    'next 让人回到刚才那一页，和面板里那条路同一个参数');
  assert.match(entry, /typeof window === 'undefined'/u, 'window 缺席时不抛');
  assert.match(entry, /data-sign-in="true"/u, '验收和 QA 都要认得出这是那扇门的入口');
  // QA 会给每个可见控件要一个领域结果，而一扇门不是领域结果 —— 和 `RoleSwitcher` 根节点上
  // 那个标记同一个原因。
  assert.match(entry, /data-business-utility="true"/u,
    '门不是业务命令，别让 QA 按结果去量它');
});

test('入口站在角色切换器旁边，不站在它里面', async () => {
  const source = await switcherSource();
  const switcherEnd = source.indexOf('export function SignInEntry(');
  assert.ok(switcherEnd > 0);
  assert.ok(!source.slice(0, switcherEnd).includes('data-sign-in="true"'),
    'QA 的 activateRole 会先点 RoleSwitcher 的根节点来展开面板；'
    + '根节点里多一个锚点就是让那一次展开有几率变成一次整页跳转');

  const index = await readFile(await templateFile('client/src/business/index.ts'), 'utf8');
  assert.match(index, /export \{ RoleSwitcher, SignInEntry \} from '\.\/RoleSwitcher';/u,
    '@/business 是这一层唯一的入口，导不出来等于没有');
});

test('面板里那条路对没登录过的人说「登录」，不说「切换账号」', async () => {
  const source = await switcherSource();
  const panel = source.match(/data-switch-account="true"[\s\S]*?<\/button>/u)?.[0] ?? '';
  assert.ok(panel, '面板里那条通向门的路还在');
  assert.match(panel, /throughDoor \? SWITCH_ACCOUNT_TEXT : SIGN_IN_TEXT/u,
    '站在公开地板上的读者一个账号都没有 —— 对他这一行的意思是「登录」');
});

test('两种外壳都画它，而且 ToC 那一排把它排在行末', async () => {
  const source = await readFile(await repoFile('no-code/dajgo-nocode/scripts/render-app.mjs'), 'utf8');
  assert.match(source, /RoleSwitcher, SignInEntry/u,
    '导入要无条件 —— 两种外壳都引用它，noUnusedLocals 也就不会判红');

  // ToC 头部：`<RoleSwitcher />` 之后、账号槽位之前。那一格靠 `ms-auto` 推到行末，所以
  // 「排在 RoleSwitcher 之后」在渲染出来就是「这一排最靠行末的控件」。
  const header = source.indexOf('<RoleSwitcher />');
  assert.ok(header > 0, 'ToC 头部那一版还在');
  const afterHeader = source.slice(header, header + 900);
  assert.match(afterHeader, /<SignInEntry \/>/u, 'ToC 头部要画它');
  assert.ok(afterHeader.indexOf('<SignInEntry />') < afterHeader.indexOf('data-own-account-slot'),
    '入口在账号槽位之前 —— 槽位空着时不占位，入口才是行末看得见的那一个');

  // 轨道底部那一版。这里传的是 `w-full`：轨道是一列，行末在这里没有意义，占满这一格才有。
  assert.match(source, /<SignInEntry className="mt-1 w-full" \/>/u,
    '轨道那一版要占满这一格，和它上下的控件一致');
});
