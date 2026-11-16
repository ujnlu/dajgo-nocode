// 预览打开的是登录页，账号和口令已经在地址里。
//
// 口令原本只在 `preview` 的返回体里，返回体是给模型看的；一次实测里模型读完直接跑下一步，
// 用户看到的是「现在启动预览服务」和一页空的登录框。地址自己带凭据，登录页读它预填，
// 就没有人需要转述。这里钉住那条地址的形状，以及没有门的产品还是开根地址。
import assert from 'node:assert/strict';
import test from 'node:test';

import { signInUrlFor } from '../scripts/preview.mjs';

const DOOR = {
  signIn: {
    path: '/sign-in',
    passcode: 'tdfjh2gmu3',
    accounts: [{ identifier: 'facility_admin', role: 'facility_admin' }, { identifier: 'finance', role: 'finance' }],
  },
};

test('the sign-in page with the first account and the passcode in the query', () => {
  const url = signInUrlFor('http://127.0.0.1:4347', DOOR);
  assert.equal(url, 'http://127.0.0.1:4347/sign-in?identifier=facility_admin&passcode=tdfjh2gmu3');
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('identifier'), 'facility_admin');
  assert.equal(parsed.searchParams.get('passcode'), 'tdfjh2gmu3');
});

test('a trailing slash on the server URL and characters in the passcode are handled', () => {
  const url = signInUrlFor('http://127.0.0.1:4347/', { signIn: { ...DOOR.signIn, passcode: 'a b&c=d' } });
  assert.equal(new URL(url).pathname, '/sign-in');
  assert.equal(new URL(url).searchParams.get('passcode'), 'a b&c=d');
});

test('a product without an evaluation door opens the root URL instead', () => {
  assert.equal(signInUrlFor('http://127.0.0.1:4347', {}), null);
  assert.equal(signInUrlFor('http://127.0.0.1:4347', { signIn: { path: '/sign-in', passcode: '', accounts: [] } }), null);
  assert.equal(signInUrlFor('not a url', DOOR), null);
});

// 预填哪一个账号 —— 名单首位和「打开就看得见这个产品」没有关系。
//
// 实测于 38 实体的宴秘书酒店台:名单按标识排序,首位是 `analyst`(8 个实体、17 个动词),
// 而同一扇门里的 `hotel-admin` 是 38 个实体、83 个动词。交出去的链接预填了前者,接手的人
// 打开产品,62 个页面里五十几个对他是空的或者进不去。产品是对的,链接选错了人。
import { broadestAccount } from '../scripts/preview.mjs';

const POLICIES = [
  { kind: 'role', id: 'analyst', definition: { entities: { A: { read: true } } } },
  { kind: 'role', id: 'hotel-admin', definition: { entities: { A: { read: true, create: true, update: true, delete: true }, B: { read: true } } } },
  { kind: 'role', id: 'finance', definition: { entities: { A: { read: true }, B: { read: true } } } },
];
const ACCOUNTS = [{ identifier: 'analyst', role: 'analyst' },
  { identifier: 'finance', role: 'finance' }, { identifier: 'hotel-admin', role: 'hotel-admin' }];

test('预填的是这份契约授权最宽的那个账号,不是名单首位', () => {
  assert.equal(broadestAccount(ACCOUNTS, POLICIES)?.identifier, 'hotel-admin');
  // 实体数并列时看动词数:finance 与 hotel-admin 都是 2 个实体,后者的动词多。
  assert.equal(broadestAccount(
    ACCOUNTS.filter(a => a.identifier !== 'analyst'), POLICIES)?.identifier, 'hotel-admin');
});

test('`access: "*"` 排最前,它没有逐实体的授权表可数', () => {
  const policies = [...POLICIES, { kind: 'role', id: 'owner', definition: { access: '*' } }];
  const accounts = [...ACCOUNTS, { identifier: 'owner', role: 'owner' }];
  assert.equal(broadestAccount(accounts, policies)?.identifier, 'owner');
});

test('每个角色一样宽时保持名单原序,并列不换人', () => {
  const flat = [
    { kind: 'role', id: 'a', definition: { entities: { X: { read: true } } } },
    { kind: 'role', id: 'b', definition: { entities: { X: { read: true } } } },
  ];
  const accounts = [{ identifier: 'a', role: 'a' }, { identifier: 'b', role: 'b' }];
  assert.equal(broadestAccount(accounts, flat)?.identifier, 'a');
  // 契约没给角色定义时也不换人 —— 广度都算 0。
  assert.equal(broadestAccount(accounts, [])?.identifier, 'a');
});

test('地址用 door 的 prefill;没有 prefill 的门逐字符照旧', () => {
  const door = { signIn: { ...DOOR.signIn, prefill: 'finance' } };
  assert.equal(new URL(signInUrlFor('http://127.0.0.1:4347', door)).searchParams.get('identifier'), 'finance');
  // prefill 指向一个名单里没有的标识时退回首位,而不是造一个进不去的地址。
  const stale = { signIn: { ...DOOR.signIn, prefill: 'nobody' } };
  assert.equal(new URL(signInUrlFor('http://127.0.0.1:4347', stale)).searchParams.get('identifier'), 'facility_admin');
});
