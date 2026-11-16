// 授权表达式的右值可以是字面量:`record.active == true` 让「列表只显示 active=true」成为一条读授权。
import assert from 'node:assert/strict';
import test from 'node:test';
import { recordPermissionExpressionMatches } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts';

const actor = { id: 'acc-1', role: 'operator' };

test('boolean, null and numeric literals compare against the stored value', () => {
  assert.equal(recordPermissionExpressionMatches('record.active == true', { active: true }, actor), true);
  assert.equal(recordPermissionExpressionMatches('record.active == true', { active: false }, actor), false);
  assert.equal(recordPermissionExpressionMatches('record.active == false', { active: false }, actor), true);
  assert.equal(recordPermissionExpressionMatches('record.deletedAt == null', {}, actor), true);
  assert.equal(recordPermissionExpressionMatches('record.deletedAt == null', { deletedAt: '2026-09-06' }, actor), false);
  assert.equal(recordPermissionExpressionMatches('record.tier == 3', { tier: 3 }, actor), true);
  assert.equal(recordPermissionExpressionMatches('record.tier == 3', { tier: 2 }, actor), false);
});

test('a string stored where a boolean was promised does not pass as true', () => {
  assert.equal(recordPermissionExpressionMatches('record.active == true', { active: 'true' }, actor), false);
});

test('literals combine with the actor references through && and ||', () => {
  assert.equal(recordPermissionExpressionMatches('record.active == true && record.owner == user.id', { active: true, owner: 'acc-1' }, actor), true);
  assert.equal(recordPermissionExpressionMatches('record.active == true && record.owner == user.id', { active: true, owner: 'acc-2' }, actor), false);
  assert.equal(recordPermissionExpressionMatches('record.status == "有效" || record.active == true', { status: '已删除', active: true }, actor), true);
});
