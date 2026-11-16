// 角色**是**这张表里的一行，却拿着整张表的 `read: true`。
//
// `scopeSubjectRoleReads` 对带关系指向主体实体的表按本人收窄，唯独主体实体自己这一格不动 ——
// 而且是有意的：没声明这张表时它补 `read: 'record.id == user.subjectId'`，声明了就原样保留，
// 因为「公开通讯录」是个正当的产品决定。于是两种意思写出来一模一样，中间差着一整张表的私人数据。
//
// 实测一份 AI SaaS 交付：guest 与 member 的 subject 都是 User，两个角色都写着
// `User: { read: true }`，游客于是读到全部 10 个人的邮箱与积分余额，而三道门全绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectSelfReadsUnscoped } from '../scripts/derive-precheck.mjs';

const entities = [
  { name: 'User', label: '用户', primaryField: 'name', fields: [
    { name: 'name', label: '昵称', type: 'text' },
    { name: 'email', label: '邮箱', type: 'text' },
    { name: 'creditsBalance', label: '积分余额', type: 'number' }] },
  { name: 'Conversation', label: '对话', primaryField: 'title', fields: [
    { name: 'title', label: '标题', type: 'text' },
    { name: 'owner', label: '发起人', type: 'relation', relationEntity: 'User' }] },
];
const roles = grants => ({ entities, roles: { defaultRole: 'guest', roles: {
  admin: { access: '*' },
  member: { subject: { entity: 'User', roleField: 'role' }, entities: grants },
} } });

test('裸的 read: true 被点名，并数出这张表会暴露哪些列', () => {
  const rows = subjectSelfReadsUnscoped(roles({ User: { read: true, update: true }, Conversation: { read: true } }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'member');
  assert.equal(rows[0].entity, 'User');
  assert.deepEqual(rows[0].verbs, ['read', 'update']);
  // 主字段之外的列才是陌生人多拿到的东西，所以只数它们。
  assert.deepEqual(rows[0].exposes, ['邮箱', '积分余额']);
});

test('作者自己写了口径就不再说话', () => {
  assert.deepEqual(subjectSelfReadsUnscoped(roles({ User: { read: 'record.id == user.subjectId', update: true } })), []);
});

test('bindRelations:false 是作者已经表过态，不重复出声', () => {
  const payload = { entities, roles: { member: {
    subject: { entity: 'User', bindRelations: false }, entities: { User: { read: true } } } } };
  assert.deepEqual(subjectSelfReadsUnscoped(payload), []);
});

test('没声明这张表的授权时不出声 —— 那一格编译器会自己补成只读本人', () => {
  assert.deepEqual(subjectSelfReadsUnscoped(roles({ Conversation: { read: true } })), []);
});

test('没有 subject 的角色与关系表都不在这条规则里', () => {
  assert.deepEqual(subjectSelfReadsUnscoped({ entities, roles: { admin: { access: '*' } } }), []);
  assert.deepEqual(subjectSelfReadsUnscoped(roles({ Conversation: { read: true, update: true } })), []);
});
