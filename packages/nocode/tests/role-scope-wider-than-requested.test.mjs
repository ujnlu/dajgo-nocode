// 请求的角色表说这个角色只看得到一部分，payload 却把整张表给了它。
//
// 判据两头都是**声明**：请求那头是角色表里的「数据范围」一列（`本商户` / `本门店`），payload
// 那头是这个角色对某个实体的 `read` 为字面 `true` —— 既没有 `scope`，也不是一条表达式。
//
// `NOCODE_OWNERSHIP_SCOPE_MISSING` 管不到这里：它的前置条件是 `ownershipSentences(request)` 非
// 空，而实测那份真实请求返回 **0 句** —— 分区口径根本不在散文里，在表格的一列里。于是「员工和
// 商户管理员均取得跨商户 12 店数据，员工还能结账其他门店订单」一路绿灯：D0 判 0.1（乘数，其余
// 分被乘掉九成），D5.1 判 0。
//
// 收窄写得出来，不是机制缺失：`recordPermissionExpressionMatches` 的右值白名单里有
// `user.tenantId`，`SCOPE_VALUES` 也收了 `'tenant'`。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { roleScopeWiderThanRequested } from '../scripts/derive-precheck.mjs';
import { declaredRoleScopes, ownershipSentences } from '../scripts/row-scope.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NIGHTPOS = path.resolve(
  HERE,
  '../../../docs/verification/justice-loop/prd-declaring-section-shape/fixtures',
  'nightpos-review/user-prompt.md',
);

const REQUEST = [
  '| 角色 | 职责 | 数据范围 |',
  '| --- | --- | --- |',
  '| 平台运营 | 开通与停用商户 | 全平台 |',
  '| 商户管理员 | 维护门店与员工 | 本商户 |',
  '| 服务员 | 开台、点单、提交结账 | 本门店 |',
].join('\n');

const withWaiter = orderPolicy => ({
  roles: {
    defaultRole: 'waiter',
    roles: {
      ops: { label: '平台运营', access: '*' },
      waiter: { label: '服务员', entities: { Order: orderPolicy } },
    },
  },
});

// 语料不在就明说跳过 —— 包里不带 `docs/`,原先这条在安装态直接 ENOENT 报红,而路径还被
// 解析成了包外的 `/tmp/docs/...`。守卫写法抄 `payload-shape-lint.test.mjs`:目录整个不在
// 是「这是装好的技能」,目录在却读不到才是真缺陷,两者不能混成一句「读不到就算了」。
test('那一列在真实请求里读得出来,而散文那套读不出来',
  { skip: existsSync(NIGHTPOS) ? false : '语料在 `docs/verification/justice-loop`，只存在于开发检出，不随包分发' }, async () => {
  const request = await readFile(NIGHTPOS, 'utf8');
  const scopes = declaredRoleScopes(request);
  assert.deepEqual([...scopes.keys()], ['平台运营', '商户管理员', '店长', '服务员']);
  assert.equal(scopes.get('服务员').cell, '本门店');
  assert.equal(scopes.get('服务员').narrowed, true);
  assert.equal(scopes.get('平台运营').narrowed, false, '「全平台」那一档不算收窄');

  // 这是这道门存在的全部理由。这一行变绿的那天,这道门就可以退休了。
  assert.equal(
    ownershipSentences(request).length,
    0,
    '如果散文那套开始认这份请求了,先确认两道门不会对同一件事各报一次',
  );
});

test('声明本门店而 read 是字面 true 时拦下', () => {
  const found = roleScopeWiderThanRequested(REQUEST, withWaiter({ read: true, create: true }));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block', '跨门店读到别人的行是 D0,不是可以权衡的产品决定');
  assert.equal(found[0].code, 'NOCODE_ROLE_SCOPE_WIDER_THAN_REQUESTED');
  assert.deepEqual(found[0].problems, [{ role: 'waiter', said: '本门店', entities: ['Order'] }]);
  assert.match(found[0].detail, /本门店/u, '要把请求原话回读出来');
});

test('收窄的两种写法都算收窄', () => {
  for (const policy of [
    { read: 'record.store == user.tenantId' },
    { read: true, scope: 'tenant' },
    { read: true, scope: 'own' },
  ]) {
    assert.deepEqual(
      roleScopeWiderThanRequested(REQUEST, withWaiter(policy)),
      [],
      `${JSON.stringify(policy)} 应该算已收窄`,
    );
  }
});

test('范围写「全平台」的角色不受这道门管,哪怕它是 access: *', () => {
  assert.deepEqual(roleScopeWiderThanRequested(REQUEST, {
    roles: { roles: { ops: { label: '平台运营', access: '*' } } },
  }), []);
});

test('声明收窄却拿 access: * 时也拦,并说清那是每一行', () => {
  const found = roleScopeWiderThanRequested(REQUEST, {
    roles: { roles: { waiter: { label: '服务员', access: '*' } } },
  });
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].problems, [{ role: 'waiter', said: '本门店', entities: ['*'] }]);
});

test('标签认不上就跳过 —— 宁可少报', () => {
  // 少报的代价是回到今天的状态;误报的代价是拦掉一份本来对的交付。
  assert.deepEqual(roleScopeWiderThanRequested(REQUEST, {
    roles: { roles: { waiter: { label: '前台', entities: { Order: { read: true } } } } },
  }), []);
});

test('角色 id 和表里的标签一样时也认', () => {
  const found = roleScopeWiderThanRequested(REQUEST, {
    roles: { roles: { 服务员: { entities: { Order: { read: true } } } } },
  });
  assert.equal(found.length, 1);
});

test('请求里没有这一列时一个字都不说', () => {
  const noColumn = '| 角色 | 登录标识 | 密码 | 预期落点 |\n| --- | --- | --- | --- |\n'
    + '| 记账 | `eval.role1@example.test` | `x` | `/dashboard` |';
  for (const request of [noColumn, '随便做个进销存', '', undefined]) {
    assert.deepEqual(roleScopeWiderThanRequested(request, withWaiter({ read: true })), []);
  }
});

test('形状缺失时不炸', () => {
  for (const payload of [undefined, null, {}, { roles: null }, { roles: { roles: 'x' } }]) {
    assert.deepEqual(roleScopeWiderThanRequested(REQUEST, payload), []);
  }
});
