// 带口令的评测账号与免口令 persona 是两种身份通道，浏览器 QA 不能混用。
//
// 一份真实的冷链控制台先通过 `evalSignIn` 拿到了服务端票据，随后角色审计却又点击门后
// 唯一的当前身份选项。那个控件调用的是免口令 `switchTo`，于是合法票据被
// `persona-admin:admin` 覆盖，服务端按预期拒绝；后续导航、表单和 CRUD 全部被误报为空。
// 这里钉住两边：有门时每个角色都重新拿服务端票据；没有门时原来的可见角色切换照旧。

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { scratchDir, sharedFile } from './paths.mjs';

async function collector() {
  return import(await sharedFile('scripts', 'browser-qa-collector.mjs'));
}

async function evalAppRoot() {
  const root = await scratchDir('nocode-eval-role-audit-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry', 'domain-plan.json'), JSON.stringify({
    evalAccess: {
      passcode: 'door-passcode',
      accounts: [
        { role: 'admin', identifier: 'admin@example.test' },
        { role: 'member', identifier: 'member@example.test' },
      ],
    },
  }));
  return root;
}

test('门后的角色激活直接使用服务端登录，不点击会覆盖票据的单选身份控件', async () => {
  const { activateRole, loadEvalCredentials } = await collector();
  await loadEvalCredentials(await evalAppRoot());
  const calls = [];
  const page = {
    evaluate: async (_callback, args) => {
      calls.push({ kind: 'eval-sign-in', args });
      return { signedIn: true };
    },
    url: () => 'http://127.0.0.1:4319/sign-in?next=%2Fhome',
    goto: async (url, options) => { calls.push({ kind: 'goto', url, options }); },
    waitForLoadState: async () => {},
    locator: selector => {
      assert.equal(selector, '[data-active-role]', '有门时不应先读取或点击角色切换器');
      return {
        first() { return this; },
        getAttribute: async () => 'member',
      };
    },
  };

  assert.equal(await activateRole(page, 'member'), true);
  assert.deepEqual(calls.map(call => call.kind), ['eval-sign-in', 'goto']);
  assert.equal(calls[0].args.identifierValue, 'member@example.test');
  assert.equal(calls[0].args.passcode, 'door-passcode');
  assert.equal(calls[1].url, 'http://127.0.0.1:4319/');
  assert.equal(calls[1].options.waitUntil, 'domcontentloaded');
});

test('服务端拒绝评测登录时不刷新页面，也不把前端角色字符串当作成功', async () => {
  const { activateRole, loadEvalCredentials } = await collector();
  await loadEvalCredentials(await evalAppRoot());
  let navigated = false;
  const page = {
    evaluate: async () => ({ signedIn: false }),
    url: () => 'http://127.0.0.1:4319/sign-in',
    goto: async () => { navigated = true; },
  };

  assert.equal(await activateRole(page, 'admin'), false);
  assert.equal(navigated, false);
});

test('没有登录门时仍通过产品自己的角色切换器激活 persona', async () => {
  const { activateRole, loadEvalCredentials } = await collector();
  await loadEvalCredentials(await scratchDir('nocode-open-role-audit-'));
  let selected = null;
  const switcher = {
    first() { return this; },
    count: async () => 1,
    isVisible: async () => true,
    isEnabled: async () => true,
    evaluate: async () => true,
    selectOption: async role => { selected = role; },
  };
  const page = { locator: () => switcher };

  assert.equal(await activateRole(page, 'member'), true);
  assert.equal(selected, 'member');
});

test('门后的单一当前身份不是缺角色；开放 persona 菜单仍必须列全角色', async () => {
  const { missingRoleSwitcherOptions } = await collector();
  assert.deepEqual(missingRoleSwitcherOptions({
    roles: ['admin', 'member'],
    values: ['admin'],
    serverIssuedEvalAccess: true,
  }), []);
  assert.deepEqual(missingRoleSwitcherOptions({
    roles: ['admin', 'member'],
    values: ['admin'],
    serverIssuedEvalAccess: false,
  }), ['member']);
});
