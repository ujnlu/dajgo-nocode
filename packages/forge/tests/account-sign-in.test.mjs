import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// 纯类型注解、零 IO,所以 Node 的类型剥离能直接导入它 —— 这一组测的是真实行为,不是源码形状。
const {
  accountSignInAvailable, hashAccountPasscode, protectAccountPasscode,
  resolveAccountSignIn, verifyAccountPasscode,
} = await import(pathToFileURL(path.join(
  ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts',
)).href);

// 「创建评测客户 0901 后列表由 12 增至 13,刷新可读回邮箱和初始密码;随后 /login 显示"这个登录
// 标识和口令不匹配任何评测账号"」—— 一份私教 SaaS 的验收评审,判为 blocker。每一步都是产品
// 自己的流程,只有门不认它:`evalSignIn` 从前只查编译期写死的那张静态表。
function coachingPlan() {
  return {
    entities: [{
      name: 'Client',
      label: '客户',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', sourceType: 'text', logicalType: 'text', nullable: false },
        { name: 'email', label: '邮箱', sourceType: 'email', logicalType: 'email', nullable: false },
        { name: 'initialPassword', label: '初始密码', sourceType: 'text', logicalType: 'text', nullable: false },
      ],
    }],
    policies: [
      { kind: 'role', id: 'super', definition: { access: '*' } },
      { kind: 'role', id: 'client', definition: { subject: { entity: 'Client' }, entities: { Client: { read: true } } } },
    ],
  };
}

// 教练建的那一条。`_ownerId` 是**教练**,这正是这件事的难点所在。
function createdByCoach() {
  return [{
    id: 'c-0901', name: '评测客户 0901',
    email: 'Eval.Client@Example.com', initialPassword: 'Init-0901',
    version: 1, createdAt: 1, updatedAt: 1,
    _ownerId: 'persona-coach', _tenantId: 'gym-a',
  }];
}

const rowsOf = rows => entity => (entity === 'Client' ? rows : []);

test('教练创建的账号,用读回来的邮箱和初始密码能进来', () => {
  const actor = resolveAccountSignIn(coachingPlan(), 'eval.client@example.com', 'Init-0901', rowsOf(createdByCoach()));
  assert.ok(actor, '这正是被判 blocker 的那一步');
  assert.equal(actor.role, 'client', '角色来自契约里 `subject` 指着这个实体的那个角色');
});

test('进来的身份是那条记录本人,不是建它的教练', () => {
  const actor = resolveAccountSignIn(coachingPlan(), 'eval.client@example.com', 'Init-0901', rowsOf(createdByCoach()));
  // 用 `_ownerId` 当身份等于让客户以教练的身份进来 —— 那会把一个登录缺陷换成一个越权缺陷。
  assert.notEqual(actor.id, 'persona-coach');
  assert.equal(actor.subjectId, 'c-0901', '本人自己带着记录 id,`actorSubject` 才找得到「我是谁」');
  assert.equal(actor.tenantId, 'gym-a', '租户跟着记录走,否则人进来了什么都看不见');
});

test('标识不区分大小写,口令一个字符都不能差', () => {
  const plan = coachingPlan();
  const rows = rowsOf(createdByCoach());
  assert.ok(resolveAccountSignIn(plan, '  EVAL.CLIENT@EXAMPLE.COM  ', 'Init-0901', rows), '邮箱大小写和空格不该拦人');
  assert.equal(resolveAccountSignIn(plan, 'eval.client@example.com', 'init-0901', rows), null, '口令大小写敏感');
  // 以空格结尾的口令是一个不同的口令;标识不是。
  assert.equal(resolveAccountSignIn(plan, 'eval.client@example.com', 'Init-0901 ', rows), null);
  assert.equal(resolveAccountSignIn(plan, 'nobody@example.com', 'Init-0901', rows), null);
});

test('没有口令字段的实体不是账号', () => {
  // 「任何人输对邮箱就能进」比登不进去坏得多,所以这扇门对这种产品沉默。
  const plan = coachingPlan();
  plan.entities[0].fields = plan.entities[0].fields.filter(field => field.name !== 'initialPassword');
  assert.equal(accountSignInAvailable(plan), false);
  assert.equal(resolveAccountSignIn(plan, 'eval.client@example.com', 'Init-0901', rowsOf(createdByCoach())), null);
});

test('没有 `subject` 声明的契约,这条路整个不存在', () => {
  // 一个只有固定角色的产品(车辆控制台、后台工具)不该因为某张表恰好有 email 和 password 两列
  // 就多出一扇门。判据是契约说过「这个角色**就是**那条记录」。
  const plan = coachingPlan();
  plan.policies = plan.policies.filter(policy => policy.id !== 'client');
  assert.equal(accountSignInAvailable(plan), false);
  assert.equal(resolveAccountSignIn(plan, 'eval.client@example.com', 'Init-0901', rowsOf(createdByCoach())), null);
});

test('标识按字段类型找,不按字段名', () => {
  // 字段名是产品自己的语言(`email` / `邮箱` / `contactMail` 都出现过),类型是编译器写的。
  const plan = coachingPlan();
  plan.entities[0].fields[1] = {
    name: 'contactMail', label: '联系邮箱', sourceType: 'email', logicalType: 'email', nullable: false,
  };
  const rows = createdByCoach();
  rows[0].contactMail = rows[0].email;
  delete rows[0].email;
  assert.ok(resolveAccountSignIn(plan, 'eval.client@example.com', 'Init-0901', rowsOf(rows)));
});

test('口令字段按片段匹配,复合词也认', () => {
  // 真实字段名是 `initialPassword`、`loginPasscode`、`初始密码` 这种复合词,不是整词 `password`。
  for (const name of ['loginPasscode', 'pwd', '登录口令']) {
    const plan = coachingPlan();
    plan.entities[0].fields[2] = { name, label: name, sourceType: 'text', logicalType: 'text', nullable: false };
    const rows = createdByCoach();
    rows[0][name] = 'Init-0901';
    delete rows[0].initialPassword;
    assert.ok(resolveAccountSignIn(plan, 'eval.client@example.com', 'Init-0901', rowsOf(rows)), name);
  }
});

test('新账号只存哈希，初始口令只在创建结果中返回一次', () => {
  const plan = coachingPlan();
  const protectedValue = protectAccountPasscode(plan, plan.entities[0], {
    email: 'new@example.com', initialPassword: 'One-Time-9',
  });
  assert.equal(protectedValue.initialPasscode, 'One-Time-9');
  assert.notEqual(protectedValue.data.initialPassword, 'One-Time-9');
  assert.match(protectedValue.data.initialPassword, /^scrypt-v1\$/u);
  assert.ok(verifyAccountPasscode(protectedValue.data.initialPassword, 'One-Time-9'));
  assert.equal(verifyAccountPasscode(protectedValue.data.initialPassword, 'wrong'), false);
});

test('已有明文账号保持评测兼容，新口令使用随机盐', () => {
  assert.ok(verifyAccountPasscode('Init-0901', 'Init-0901'));
  assert.notEqual(hashAccountPasscode('same'), hashAccountPasscode('same'));
});

test('a successful legacy sign-in immediately upgrades the stored passcode', () => {
  const plan = coachingPlan();
  const rows = [{
    id: 'legacy-1', email: 'legacy@example.com', initialPassword: 'Old-Plaintext-9',
  }];
  let migrated = null;
  const actor = resolveAccountSignIn(
    plan,
    'legacy@example.com',
    'Old-Plaintext-9',
    () => rows,
    migration => { migrated = migration; },
  );
  assert.ok(actor);
  assert.equal(migrated.entity, plan.entities[0].name);
  assert.equal(migrated.id, 'legacy-1');
  assert.match(migrated.encoded, /^scrypt-v1\$/u);
  assert.ok(verifyAccountPasscode(migrated.encoded, 'Old-Plaintext-9'));
});
