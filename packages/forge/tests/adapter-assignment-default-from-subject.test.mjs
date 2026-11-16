// `assignment` 的第二种效果 `default` 只填提交时留空的列,值语言的 `$subject.<field>` 读的是
// 当前身份「就是」的那一行。实测:配送平台的一键呼叫要靠产品自己的 business-rules 从店铺行
// 回填地址电话;这两样现在是契约键。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let runtime = null; let values = null;
test.before(async () => {
  if (unsupported) return;
  register('./adapter-resolver.mjs', import.meta.url);
  runtime = await import(path.join(ADAPTER, 'contract-runtime.ts'));
  values = await import(path.join(ADAPTER, 'workflow-values.ts'));
});
const shop = { id: 'eval-shop', role: 'shop', subjectId: 'initial-shop-1', subjectEntity: 'Shop' };
const subjectRow = { id: 'initial-shop-1', name: '鲜果时光', address: '望京西园三区 12 号楼底商', phone: '138-0000-1001' };
const policies = [{ kind: 'rule', group: 'assignment', id: 'call-defaults', definition: {
  type: 'assignment', entity: 'DeliveryCall', roles: ['shop'],
  effect: { set: { calledBy: '$user.id' }, default: { pickupAddress: '$subject.address', contactPhone: '{{ $subject.phone }}', urgency: '普通' } },
} }];

test('$subject.<field> resolves against the acting record, plain and templated, and to null without one', { skip: unsupported }, () => {
  const ctx = { actor: shop, record: {}, subject: subjectRow, now: 1 };
  assert.equal(values.resolveWorkflowValue('$subject.address', ctx), '望京西园三区 12 号楼底商');
  assert.equal(values.resolveWorkflowValue('电话 {{ $subject.phone }}', ctx), '电话 138-0000-1001');
  assert.equal(values.resolveWorkflowValue('$subject.address', { ...ctx, subject: null }), null);
  assert.deepEqual(values.unresolvedWorkflowValues?.('{{ $subject.phone }}', ['pickupAddress']) ?? [], [], 'the static checker knows the source');
});

test('default fills only what the submission left empty; set still stamps', { skip: unsupported }, () => {
  const filled = runtime.applyCreatePolicyValues(policies, 'DeliveryCall', { itemDescription: '礼盒' }, shop, subjectRow);
  assert.equal(filled.pickupAddress, '望京西园三区 12 号楼底商');
  assert.equal(filled.contactPhone, '138-0000-1001');
  assert.equal(filled.urgency, '普通');
  assert.equal(filled.calledBy, 'eval-shop');
  const typed = runtime.applyCreatePolicyValues(policies, 'DeliveryCall', { pickupAddress: '国贸三期', urgency: '加急', contactPhone: '' }, shop, subjectRow);
  assert.equal(typed.pickupAddress, '国贸三期', 'what the person typed is theirs');
  assert.equal(typed.urgency, '加急');
  assert.equal(typed.contactPhone, '138-0000-1001', 'a blank string is empty');
});

test('a role that is nobody in particular gets no subject values and no invented person', { skip: unsupported }, () => {
  const admin = { id: 'eval-admin', role: 'admin' };
  const adminPolicies = [{ ...policies[0], definition: { ...policies[0].definition, roles: ['admin'] } }];
  const filled = runtime.applyCreatePolicyValues(adminPolicies, 'DeliveryCall', {}, admin, null);
  assert.equal(filled.pickupAddress, undefined);
  assert.equal(filled.urgency, '普通', 'a literal default still applies');
});
