// 「Client 训练与营养页面同时展示李萌、王浩然、刘子墨及评测新客户的计划」—— 同一份私教
// SaaS 的验收 blocker,`row-visibility.test.mjs` 开头记的是它上一次的 P0(所有个人数据为
// 空)。同一个位置翻了两次车,两次的方向相反,而两次的成因是同一个:契约里没有一种写法能
// 表达「这一行是不是这个登录进来的人自己的」。
//
// 只有 `record.<字段> == user.id` 可写,而它的值比较对每一行都为假 —— 关系字段存的是目标
// 记录的 id,不是任何人的 user id —— 于是实际生效的是 `scopedGrantAllows` 的 `_ownerId`
// 回退,而 `_ownerId` 回答的是「谁创建了这条记录」。教练建的计划归属在教练名下:写了收窄
// 就是空页面(第一次),不写就是所有人的计划(第二次)。
//
// 所以补的是两半:`user.subjectId` 这个键,和编译器自动写出它。这个文件把两半钉在一起,
// 并且用**应用真的会跑的那一份**求值器去问,不在这里抄一遍判据。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { forgeFile, sharedFile } from './paths.mjs';

// 两边都按技能自己的解析层取:在仓库里和在装好的包里,这两个文件位置不同(见 `paths.mjs`)。
const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);
const { compileDomainPlan } = await import(
  pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')).href);

// 教练建计划、客户读计划,外加一个与人无关的公开实体。
function coachApp() {
  return {
    audience: 'hybrid',
    app: {
      id: 'coach',
      entities: [
        { name: 'Client', label: '客户', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
        {
          name: 'TrainingPlan',
          label: '训练计划',
          primaryField: 'title',
          fields: [
            { name: 'title', label: '名称', type: 'text' },
            { name: 'client', label: '客户', type: 'relation', relationEntity: 'Client' },
          ],
        },
        { name: 'Service', label: '服务介绍', primaryField: 'title', fields: [{ name: 'title', label: '标题', type: 'text' }] },
      ],
      roles: {
        defaultRole: 'client',
        roles: {
          staff: {
            label: '教练',
            entities: {
              Client: { read: true, create: true, update: true, delete: true },
              TrainingPlan: { read: true, create: true, update: true, delete: true },
              Service: { read: true },
            },
          },
          client: {
            label: '客户',
            subject: { entity: 'Client' },
            entities: { TrainingPlan: { read: true }, Service: { read: true } },
          },
        },
      },
    },
  };
}

const grantsOf = (plan, role) => plan.policies
  .find(policy => policy.kind === 'role' && policy.id === role)?.definition?.entities ?? {};

test('声明了「就是一条记录」的角色,读授权被收窄到指向它自己的那些行', () => {
  const grants = grantsOf(compileDomainPlan(coachApp()), 'client');
  assert.equal(grants.TrainingPlan.read, 'record.client == user.subjectId');
});

test('收窄只碰能表达的实体 —— 与人无关的实体照旧全表可读', () => {
  // 这一条比上一条更要紧:收窄一个没有归属关系的实体,产品就打不开了,而那是修这类缺陷
  // 最常见的失败方式。`Service` 没有指向 `Client` 的字段,它不是任何人的。
  const grants = grantsOf(compileDomainPlan(coachApp()), 'client');
  assert.equal(grants.Service.read, true);
});

test('不是任何记录的角色一个字都不动', () => {
  const grants = grantsOf(compileDomainPlan(coachApp()), 'staff');
  assert.deepEqual(grants.TrainingPlan, { create: true, delete: true, read: true, update: true });
});

test('create 不收窄 —— 还没有行,没有归属可言', () => {
  const contract = coachApp();
  contract.app.roles.roles.client.entities.TrainingPlan = { read: true, create: true, update: true };
  const grant = grantsOf(compileDomainPlan(contract), 'client').TrainingPlan;
  assert.equal(grant.create, true);
  assert.equal(grant.update, 'record.client == user.subjectId');
});

test('作者写的 user.id 口径被翻译成执行得了的形', () => {
  // 不是改写他的判断,是让他的判断生效。`record.client == user.id` 的意思一望而知,而它
  // 执行不了:关系存的是目标记录的标识,值比较对每一行都假,只剩 `_ownerId` 回退,回答的
  // 是「谁创建了这条记录」。HR 包自己就是这么写的,那份交付被验收读成「面试官可看到多个
  // 不同面试官的12条记录」。
  const contract = coachApp();
  contract.app.roles.roles.client.entities.TrainingPlan = { read: 'record.client == user.id' };
  assert.equal(
    grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read,
    'record.client == user.subjectId',
  );
});

test('只翻译指向本人的那种字段 —— 真存 user id 的字段原样留下', () => {
  const contract = coachApp();
  contract.app.entities[1].fields.push({ name: 'ownerId', label: '创建人', type: 'text' });
  contract.app.roles.roles.client.entities.TrainingPlan = { read: 'record.ownerId == user.id' };
  assert.equal(
    grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read,
    'record.ownerId == user.id',
  );
});

test('混合表达式只改该改的那半边', () => {
  const contract = coachApp();
  contract.app.entities[1].fields.push({ name: 'ownerId', label: '创建人', type: 'text' });
  contract.app.roles.roles.client.entities.TrainingPlan = {
    read: 'record.client == user.id || record.ownerId == user.id',
  };
  assert.equal(
    grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read,
    'record.client == user.subjectId || record.ownerId == user.id',
  );
});

test('作者自己写了口径就不改写他的', () => {
  const contract = coachApp();
  contract.app.roles.roles.client.entities.TrainingPlan = { read: 'record.client == user.tenantId' };
  assert.equal(
    grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read,
    'record.client == user.tenantId',
  );
});

test('多条指向同一个人的边全部收进同一条表达式,且顺序不随编译漂移', () => {
  const contract = coachApp();
  contract.app.entities[1].fields.push({ name: 'reviewer', label: '复核人', type: 'relation', relationEntity: 'Client' });
  const first = grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read;
  assert.equal(first, 'record.client == user.subjectId || record.reviewer == user.subjectId');
  assert.equal(grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read, first);
});

test('`relation: { entity }` 这种拼法也读得出来', () => {
  const contract = coachApp();
  const field = contract.app.entities[1].fields[1];
  delete field.relationEntity;
  field.relation = { entity: 'Client' };
  assert.equal(
    grantsOf(compileDomainPlan(contract), 'client').TrainingPlan.read,
    'record.client == user.subjectId',
  );
});

test('只读的「本人」角色也推得出主体 —— 它什么都不建,照样是那个人', async () => {
  // 条件 1 曾经只看 `create`,于是一个「只看自己的计划、什么都不建」的客户推不出主体,
  // 收窄不生效,仍然全表泄露。语料标定:放宽到 `create ∪ read` 后全库只多出一个角色,
  // 而那一个(`interviewer -> Employee`)是真阳性。
  const { deriveActorSubjects } = await import(
    pathToFileURL(await forgeFile('scripts', 'actor-subject.mjs')).href);
  const contract = coachApp();
  // 客户只读,一个 create 都没有。
  contract.app.roles.roles.client.entities = { TrainingPlan: { read: true }, Service: { read: true } };
  const { subjects } = deriveActorSubjects(contract.app.entities, contract.app.roles.roles);
  assert.deepEqual(subjects.client, { entity: 'Client' });
});

// ---------------------------------------------------------------------------------------
// 读的那一侧,用应用真的会跑的那个求值器。

const PLAN_READ = 'record.client == user.subjectId';
const 李萌 = { id: 'p1', client: 'c-limeng', _ownerId: 'persona-staff' };
const 王浩然 = { id: 'p2', client: 'c-wanghaoran', _ownerId: 'persona-staff' };

test('本人读得到自己的那一行 —— 哪怕这条记录是教练建的', () => {
  // 这正是 `user.id` 答不了的那道题:`_ownerId` 是教练,而读的人是客户。
  const 客户 = { id: 'account:Client:c-limeng', role: 'client', subjectId: 'c-limeng' };
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 李萌, 客户), true);
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 王浩然, 客户), false);
});

test('归属不能替本人开门 —— 别人的行不因为我建了它就归我读', () => {
  // `scopedGrantAllows` 对 `user.id` 有一条 `_ownerId` 回退,而它对这条表达式必须不生效:
  // 否则教练在自己的客户端页面上又读回了全部,收窄等于没做。
  const 教练 = { id: 'persona-staff', role: 'staff', subjectId: 'c-someone-else' };
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 李萌, 教练), false);
});

test('没有主体的身份读作假,不是真', () => {
  // 匿名请求、以及任何不是某条记录的角色。「它没有主体」不能成为「它拿到全部行」的理由 ——
  // 无 cookie 的新浏览器直接读到客户私有页,是同一份验收的另一条 blocker。
  for (const actor of [
    { id: 'anonymous', role: 'client' },
    { id: 'anonymous', role: 'client', subjectId: '' },
  ]) {
    assert.equal(rules.scopedGrantAllows(PLAN_READ, 李萌, actor), false);
  }
});

test('种子写的关系值也匹配得上 —— 否则页面开局全空', () => {
  // 关系字段存哪一个引用,由那条记录的来历决定:播种器写目标的标识串,表单的 `Select` 写
  // 目标的行 id。只认后者时,一个收窄正确、服务端确实在过滤的产品量出来是 0/6 —— 实测,
  // 而「全空」正是这份产品上一次被判 P0 的症状。两个引用都要认。
  const 种子行 = { id: 'p9', client: '何思远', _ownerId: 'system-initial-data' };
  const 本人 = {
    id: 'persona-client', role: 'client',
    subjectId: 'initial-client-1', subjectIdentity: '何思远',
  };
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 种子行, 本人), true);
  // 而标识串对不上的行,仍然读不到。
  assert.equal(
    rules.scopedGrantAllows(PLAN_READ, { ...种子行, client: '马若彤' }, 本人),
    false,
  );
});

test('两个引用缺一不可 —— 只带其中一个也要认得出对应的那种行', () => {
  const 表单行 = { id: 'p1', client: 'initial-client-1' };
  const 种子行 = { id: 'p2', client: '何思远' };
  const 只有行id = { id: 'a', role: 'client', subjectId: 'initial-client-1' };
  const 只有标识 = { id: 'a', role: 'client', subjectIdentity: '何思远' };
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 表单行, 只有行id), true);
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 种子行, 只有标识), true);
  assert.equal(rules.scopedGrantAllows(PLAN_READ, 种子行, 只有行id), false);
});

test('编译器写出来的那条表达式,求值器认得', () => {
  // 两半各自正确、拼起来对不上,是这类修复最容易留下的缝:上面每一条断言都可以在
  // 「编译器写 A、求值器认 B」的情况下同时通过。所以这一条把两边接起来问一次。
  const compiled = grantsOf(compileDomainPlan(coachApp()), 'client').TrainingPlan.read;
  const 客户 = { id: 'account:Client:c-limeng', role: 'client', subjectId: 'c-limeng' };
  assert.equal(rules.scopedGrantAllows(compiled, 李萌, 客户), true);
  assert.equal(rules.scopedGrantAllows(compiled, 王浩然, 客户), false);
});
