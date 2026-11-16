import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluationAccountActor }
  from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';

// `identifierFieldOf` 只认 `email` / `phone` 类型,否则退到 `primaryField`。而这条流水线的
// 另一条出厂规则要求把邮箱声明成 `text`——`email` 类型的列会被种子生成器无条件剥空。两条
// 规则各自都对,合在一起就让「邮箱写成 text」的契约永远绑不到评测账号:静默退回
// `persona-<role>`,`subjectId` 为空,`actorSubject` 只好按 `_ownerId` 猜,两个角色可能落到
// 同一条记录 —— 实测里,普通用户按下的命令把申请人记成了管理员。
const plan = {
  entities: [{
    name: 'User', primaryField: 'name',
    fields: [{ name: 'name', sourceType: 'text' }, { name: 'email', sourceType: 'text' },
      { name: 'role', sourceType: 'enum' }],
  }],
  policies: [
    { kind: 'role', id: 'admin', definition: { subject: { entity: 'User' } } },
    { kind: 'role', id: 'client', definition: { subject: { entity: 'User' } } },
  ],
};
const rows = [
  { id: 'u1', name: '陈立衡', email: 'eval.role1@example.test', role: '管理员' },
  { id: 'u2', name: '周砚清', email: 'eval.role2@example.test', role: '普通用户' },
];
const rowsOf = () => rows;

test('a text-typed email column still binds the evaluation account to its own record', () => {
  const actor = evaluationAccountActor(plan, { identifier: 'eval.role2@example.test', role: 'client' }, rowsOf);
  assert.equal(actor.subjectId, 'u2');
  assert.equal(actor.subjectEntity, 'User');
  assert.equal(actor.role, 'client');
  const other = evaluationAccountActor(plan, { identifier: 'eval.role1@example.test', role: 'admin' }, rowsOf);
  assert.equal(other.subjectId, 'u1', '两个账号必须落到两条记录上');
});

// 猜出来的身份比空身份坏得多 —— `actor-subject.ts` 拒绝「取第一行」是同一条理由。
test('an identifier no row holds, or two rows hold, binds nothing rather than guessing', () => {
  const missing = evaluationAccountActor(plan, { identifier: 'nobody@example.test', role: 'client' }, rowsOf);
  assert.equal(missing.subjectId, undefined);
  assert.equal(missing.id, 'persona-client');

  const ambiguous = () => [...rows, { id: 'u3', name: '同名', email: 'eval.role2@example.test' }];
  const twice = evaluationAccountActor(plan, { identifier: 'eval.role2@example.test', role: 'client' }, ambiguous);
  assert.equal(twice.subjectId, undefined, '两条记录持有同一个标识时不许挑一条');
});
