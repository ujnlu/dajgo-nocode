// `redomain` 带着 `fixture-plan.json` 走，forge 却对契约变过的实体整个重新索要记录，审校过的
// 值静默回到「用户1号」。实测一份设备台账丢了两次。盖回去按列：仍然合法的值才盖。
import assert from 'node:assert/strict';
import test from 'node:test';
import { overlayCarriedValues } from '../scripts/fixtures.mjs';

const fields = [
  { name: 'name', type: 'text' },
  { name: 'login', type: 'text' },
  { name: 'role', type: 'select', options: [{ value: 'admin' }, { value: 'member' }] },
  { name: 'weeklyHours', type: 'number' },
  { name: 'signature', type: 'image' },
  { name: 'joinedAt', type: 'datetime' },
  { name: 'status', type: 'status', options: [{ value: '已加入' }, { value: '已邀请' }] },
  { name: 'code', type: 'text', sourceType: 'autonumber' },
  { name: 'spent', type: 'currency', derived: true },
  { name: 'email', type: 'email' },
];
const pending = { stateField: 'status', expectedStates: ['已邀请', '已加入'] };

test('legal carried values replace generated ones; illegal, derived and autonumber ones do not', () => {
  const record = { name: '用户1号', login: undefined, role: 'admin', weeklyHours: 1, signature: undefined, joinedAt: undefined, status: '已邀请', code: 'U-0001', spent: undefined };
  const carried = { name: '何思远', login: 'he.siyuan', role: 'owner', weeklyHours: 40, signature: '已签名 · 2026-08', joinedAt: '2026-06-01T08:00:00.000Z', status: '已删除', code: 'U-9999', spent: 120, email: 'a@b.c' };
  const kept = overlayCarriedValues(record, carried, fields, pending);
  assert.equal(record.name, '何思远');
  assert.equal(record.login, 'he.siyuan');
  assert.equal(record.role, 'admin', 'a value outside the closed set stays generated');
  assert.equal(record.weeklyHours, 40);
  assert.equal(record.signature, undefined, 'text in an image column is what forge refused; it is not carried');
  assert.equal(record.joinedAt, '2026-06-01T08:00:00.000Z');
  assert.equal(record.status, '已邀请', 'a state the machine no longer has stays generated');
  assert.equal(record.code, 'U-0001', 'an autonumber is a sequence, not a value to carry');
  assert.equal(record.spent, undefined, 'a derived column is computed on read');
  assert.equal(record.email, undefined, 'the provider strips email anyway');
  assert.equal(kept, 4);
  assert.equal(overlayCarriedValues(record, null, fields, pending), 0);
});
