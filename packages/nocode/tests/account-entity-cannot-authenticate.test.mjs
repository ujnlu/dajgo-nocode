// 声明成账号的实体，建出来的行登得进去吗。
//
// 一个角色写了 `subject: { entity: X }`，说的就是「X 的行是人，这些人自己登进来」。而运行时判一
// 个实体能不能当账号的判据是**同时**要有登录标识字段和口令字段（`account-sign-in.ts` 的
// `accountEntityOf`）。标识那半几乎总在（`email` → `phone` → 兜底 `primaryField`）；口令那半只能
// 按名字找 —— 契约里没有 `password` 类型，一个初始密码就是一个 `text`。找不到时运行时**故意
// 沉默**，原话是「一个没有口令字段的实体不是账号，而『任何人输对邮箱就能进』比登不进去坏得多，
// 宁可这扇门对这个产品沉默」。
//
// 沉默是对的，代价落在 derive：载荷同时说了两句互相矛盾的话 —— 「X 的行是账号」和「X 没有口令
// 列」。于是产品里那条「建一个能登录的人」的路建出来的是一行数据，不是一个账号，而没有任何一层
// 会报错。实测一份交付因此拿了 D0=0.5：「黄金流程的第一步要求教练创建可登录客户账号，而产品只能
// 创建无法认证的客户记录」。
//
// 第三个条件（有人能 create X）不是为了保守而加的挡板，是判据的一部分：评测账号是靠
// `evalAccess.passcode` 进来的，不碰实体的口令列，所以只用预置行、没人新建的产品没有这个矛盾。
import assert from 'node:assert/strict';
import test from 'node:test';

import { accountEntityCannotAuthenticate } from '../scripts/derive-precheck.mjs';

const payload = ({ clientFields, roles }) => ({
  entities: [{ name: 'Client', primaryField: 'name', fields: clientFields }],
  roles: { defaultRole: 'coach', roles },
});

const NAME_AND_EMAIL = [
  { name: 'name', type: 'text' },
  { name: 'email', type: 'email' },
];

const COACH_CREATES = {
  coach: { entities: { Client: { read: true, create: true } } },
  client: { subject: { entity: 'Client' }, entities: { Client: { read: true } } },
};

test('主体实体没有口令列而有人能新建时拦下', () => {
  const found = accountEntityCannotAuthenticate(
    payload({ clientFields: NAME_AND_EMAIL, roles: COACH_CREATES }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block', '建出来的账号登不进去是 D0,而 D0 是乘数');
  assert.equal(found[0].code, 'NOCODE_ACCOUNT_ENTITY_CANNOT_AUTHENTICATE');
  assert.deepEqual(found[0].problems, [{ role: 'client', entity: 'Client', creators: ['coach'] }]);
  assert.match(found[0].detail, /coach/u, '要点名谁能建,作者才知道那条路在哪');
  assert.match(found[0].fix, /subject/u, '另一条出路(删掉 subject)也要给');
});

test('口令列在就不说话 —— 名字片段、标签、中文都认', () => {
  for (const field of [
    { name: 'password', type: 'text' },
    { name: 'initialPassword', type: 'text' },
    { name: 'loginPasscode', type: 'text' },
    { name: 'pwd', type: 'text' },
    { name: 'secret', label: '初始密码', type: 'text' },
    { name: 'secret', label: '登入口令', type: 'text' },
  ]) {
    assert.deepEqual(
      accountEntityCannotAuthenticate(
        payload({ clientFields: [...NAME_AND_EMAIL, field], roles: COACH_CREATES }),
      ),
      [],
      `\`${field.name}\` / \`${field.label ?? ''}\` 应该被认成口令列`,
    );
  }
});

test('没人能新建时不说话 —— 预置行走 evalAccess.passcode,不碰实体的口令列', () => {
  assert.deepEqual(
    accountEntityCannotAuthenticate(payload({
      clientFields: NAME_AND_EMAIL,
      roles: {
        coach: { entities: { Client: { read: true, update: true } } },
        client: { subject: { entity: 'Client' }, entities: { Client: { read: true } } },
      },
    })),
    [],
  );
});

test('没有角色声明 subject 时不说话 —— 那些行本来就不是账号', () => {
  assert.deepEqual(
    accountEntityCannotAuthenticate(payload({
      clientFields: NAME_AND_EMAIL,
      roles: { coach: { entities: { Client: { read: true, create: true } } } },
    })),
    [],
  );
});

test('subject 指向一个不存在的实体时不由这道门说话', () => {
  // 那是另一条判据的事（`NOCODE_SUBJECT_BINDING_MISSING` 一族）。一道门只说一件事，
  // 否则同一处缺声明会被两条不同的话各报一次，作者不知道该改哪个。
  assert.deepEqual(
    accountEntityCannotAuthenticate({
      entities: [{ name: 'Client', primaryField: 'name', fields: NAME_AND_EMAIL }],
      roles: {
        roles: {
          coach: { entities: { Client: { create: true } } },
          ghost: { subject: { entity: 'Nobody' }, entities: {} },
        },
      },
    }),
    [],
  );
});

test('形状缺失时不炸', () => {
  for (const input of [undefined, null, {}, { roles: null }, { entities: 'x', roles: {} }]) {
    assert.deepEqual(accountEntityCannotAuthenticate(input), []);
  }
});
