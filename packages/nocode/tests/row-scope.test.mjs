// Who may read whose rows, and whether the payload said so in a spelling that works.
//
// Two acceptance reviews, two products, one absence:
//
//   「客户可以读取全部训练、营养计划，未严格限定为自己的计划，存在隐私边界问题」
//   「导航权限设计不合理：客户却能看到排班、客户、账号、后台仪表盘等不属于自己的入口」
//
// Nothing was broken. `repository.ts` has resolved reads per row the whole time — the list
// endpoint filters through the same `allowed()` the mutations use, and 374 read grants in
// the 416 shipped packs are written that way. What was missing is that no document shown to
// the authoring turn said the spelling existed, so `read: true` is what gets written.
//
// The four spellings, measured against the generated app's own `scopedPermissionValue` and
// `recordPermissionExpressionMatches` (driven through the app's `tsx`, because `repository.ts`
// imports its neighbours without extensions and node cannot load it directly):
//
//   { read: true }                          own=true   others=true
//   { read: true, scope: 'own' }            own=true   others=false
//   { read: 'record.customer == user.id' }  own=true   others=false
//   { read: 'own' }                         own=FALSE  others=false
//
// The last row is why `grantIsEvaluable` exists and is asserted as hard as the leak is.
// `read: 'own'` is the spelling somebody reaches for after seeing `scope: 'own'`; it is not
// a syntax error anywhere, it fails closed on every row including the actor's own, and every
// static gate stays green over the empty page it produces.

import assert from 'node:assert/strict';
import test from 'node:test';
import { grantIsEvaluable, ownershipSentences, unevaluableGrants, unscopedReaders } from '../scripts/row-scope.mjs';

test('a grant is evaluable exactly when the runtime can act on it', () => {
  // `allowed()`'s three accepted shapes.
  for (const value of [true, false, undefined, 'record.customer == user.id',
    'record.ownerId == user.id', 'record.a == user.id || record.b == "x"', 'owner', 'tenant']) {
    assert.ok(grantIsEvaluable(value), `${JSON.stringify(value)} 被误判为不可求值`);
  }
  // And the ones that evaluate false for every row.
  for (const value of ['own', 'self', 'mine', 'nonsense', 'record.customer = user.id']) {
    assert.ok(!grantIsEvaluable(value), `${JSON.stringify(value)} 被误判为可求值`);
  }
});

test('the two silent failures are reported as the opposite things they are', () => {
  const found = unevaluableGrants({
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { access: '*' },
        customer: {
          entities: {
            Appointment: { read: 'own', create: true },
            Invoice: { read: true, scope: 'self' },
            // Both correct spellings, which must stay silent.
            Plan: { read: 'record.client == user.id' },
            Note: { read: true, scope: 'own' },
          },
        },
      },
    },
  });
  const byEntity = Object.fromEntries(found.map(entry => [entry.entity, entry]));
  assert.deepEqual(Object.keys(byEntity).sort(), ['Appointment', 'Invoice']);
  // An unevaluable expression fails closed: the role reads nothing, not even its own.
  assert.match(byEntity.Appointment.effect, /own records too|ships empty/u);
  // An unrecognised `scope` fails open, which is the dangerous direction.
  assert.match(byEntity.Invoice.effect, /stays unscoped|every row/u);
});

test('an ownership sentence is recognised in both the ways requests write it', () => {
  // The two real requests, verbatim. Each fires through a different half of the rule.
  assert.equal(ownershipSentences('管理员管理理发师和服务项目，顾客只能看自己的预约').length, 1);
  assert.equal(ownershipSentences('客户通过登录访问个人区域，查看训练与营养计划，上传练习视频').length, 1);
  assert.equal(ownershipSentences('Customers can only see their own bookings.').length, 1);
  // And the ordinary prose six of the other prompts on disk are made of.
  for (const line of [
    '管理员可以创建、编辑、删除服务项目，并查看全部预约记录',
    '平台需保持简洁、高效且实用',
    'The dashboard lists every order placed today.',
  ]) {
    assert.equal(ownershipSentences(line).length, 0, `误报：「${line}」`);
  }
});

test('a role that reads every row is named, and one that cannot is not', () => {
  const readers = unscopedReaders({
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { access: '*' },                                   // not a subject of anything
        customer: {
          label: '顾客',
          entities: {
            Appointment: { read: true, create: true },             // reads rows it writes
            Service: { read: true },                               // the shop's catalogue
            Barber: { read: true },
            Invoice: { read: true, scope: 'own' },                 // already scoped
            Audit: { read: 'record.owner == user.id' },            // already scoped
          },
        },
      },
    },
  });
  assert.equal(readers.length, 1);
  assert.equal(readers[0].role, 'customer');
  // The scoped two are gone; the ordering signal separates the one the request meant from
  // the catalogue it did not.
  assert.deepEqual(readers[0].entities.sort(), ['Appointment', 'Barber', 'Service']);
  assert.deepEqual(readers[0].alsoCreates, ['Appointment']);
});

test('a fully scoped payload says nothing', () => {
  assert.deepEqual(unscopedReaders({
    roles: { defaultRole: 'admin', roles: {
      admin: { access: '*' },
      customer: { entities: { Appointment: { read: true, scope: 'own', create: true } } },
    } },
  }), []);
});

test('a literal right-hand side is evaluable: record.active == true filters a catalogue', () => {
  assert.equal(grantIsEvaluable('record.active == true'), true);
  assert.equal(grantIsEvaluable('record.deletedAt == null && record.owner == user.id'), true);
  assert.equal(grantIsEvaluable('record.tier == 3'), true);
  assert.equal(grantIsEvaluable('record.active == yes'), false);
});
