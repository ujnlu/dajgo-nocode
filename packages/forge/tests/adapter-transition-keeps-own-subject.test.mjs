// 迁移侧效把「本人」写进关系列时不该被 subject 剥离拿走。实测:配送平台的 接单 边声明
// `sideEffects: { courier: "$user.subjectId" }`,`stripActorSubjectRelations` 把它当客户端
// 指定的归属剥掉 —— 状态改成 已接单、courier 空着、配送员自己的作用域读不再放行、写后回读 403,
// 而状态已经提交。这里钉住纯判断:等于本人(id 或标识串)的值留下,别的照样剥。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let subject = null;
test.before(async () => { if (unsupported) return; register('./adapter-resolver.mjs', import.meta.url); subject = await import(path.join(ADAPTER, 'actor-subject.ts')); });

const actor = { id: 'eval-courier', role: 'courier', subjectId: 'initial-courier-1', subjectEntity: 'Courier', subjectIdentity: '张伟' };

test('a side effect assigning the actor\'s own subject survives the strip, by id or by identity', { skip: unsupported }, () => {
  const stripped = { status: '已接单', acceptedAt: 1 };
  assert.deepEqual(subject.actorOwnSubjectValues(stripped, { courier: 'initial-courier-1', acceptedAt: 1 }, ['courier'], actor), { status: '已接单', acceptedAt: 1, courier: 'initial-courier-1' });
  assert.deepEqual(subject.actorOwnSubjectValues(stripped, { courier: '张伟' }, ['courier'], actor), { status: '已接单', acceptedAt: 1, courier: '张伟' });
});

test('a value naming somebody else stays stripped, and an actor with no subject changes nothing', { skip: unsupported }, () => {
  const stripped = { status: '已接单' };
  assert.deepEqual(subject.actorOwnSubjectValues(stripped, { courier: 'initial-courier-2' }, ['courier'], actor), { status: '已接单' });
  assert.deepEqual(subject.actorOwnSubjectValues(stripped, { courier: 'initial-courier-1' }, ['courier'], { id: 'x', role: 'admin' }), { status: '已接单' });
  assert.deepEqual(subject.actorOwnSubjectValues(stripped, { courier: 'initial-courier-1' }, [], actor), { status: '已接单' });
});
