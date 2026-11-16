// 必填的绑定关系在 subject 存在时仍然没被回填,于是建单对**所有角色**返 400。
//
// 实测(frappe-complex-03,`r9-evidence/r9-create.json`):逐字段补齐 16 轮,
// 每一轮把上一轮报缺的字段补上再送一次。前三轮 `sent` 从 7 涨到 9,第四轮报
// `Sale.salesperson is required` —— 然后 **`sent` 从此停在 10,连续 13 轮一字不变**:
//
//   { attempt: 4,  status: 400, message: "Sale.salesperson is required", sent: 10 }
//   { attempt: 16, status: 400, message: "Sale.salesperson is required", sent: 10 }
//   final: { ok: false, stoppedBecause: "gave up after 16 fields" }
//   saleCountBefore: 16, saleCountAfter: 16, newRows: []
//
// `sent` 不涨是这条缺陷的签名:探针**每一轮都送了** `salesperson`,而服务端每一轮都报它缺失。
// 所以不是「少填了一个字段」——任何值都过不了,因为那个键在到达必填校验之前就被摘掉了。
// 同一轮的报告另一处确认 subject 侧是好的:「`subject` 解析:四角色各绑一条
// `initial-personnel-N`」。**subject 有,回填没发生。**
//
// ## 链路
//
// `create` 里这一段(`repository.ts`):
//
//   const createSubject = actorSubject(domainPlan, actor, rowsOf);      // ← 有值
//   const boundInput = applyActorSubjectRelations(…, createSubject);    // ← 该在这儿回填
//
// 而 `applyActorSubjectRelations` 的两条出口(`actor-subject.ts`):
//
//   const bound = new Set(actorBoundRelationFields(plan, entity, actor.role));
//   if (bound.size === 0) return input;            // ← 一条也没绑:原样放行
//   const withoutBound = …filter(键不在 bound 里)   // ← 客户端送的值一律先摘掉
//   if (!subject) return withoutBound;             // ← 摘了不填 ⇒ 必填校验报缺失
//   return { …withoutBound, …每个 bound 填 subject.id };
//
// 第三行是「摘掉」,第四行才是「填回」。所以**只要 `bound` 认出了这个字段而 subject 没解析出来,
// 结果就是净摘除** —— 客户端送什么都没用,`sent` 涨不上去,400 恒定。这是刻意的失败关闭
// (函数自己的注释写着理由:宁可让 `nullable: false` 报 required,也不让客户端的值落库)。
//
// 而本轮 subject **是有值的**,所以走的一定是另一条:`bound.size === 0`,
// 也就是 `actorBoundRelationFields` 一个字段都没认出来 —— 于是既没摘也没填,
// 客户端送来的那个名字串原样进 `normalizeData`,而它不是一个 id……
//
// 两条都要能分辨,所以这个文件把 `actorBoundRelationFields` 的**认别**和
// `applyActorSubjectRelations` 的**回填**分开钉。
//
// ## 为什么根因在 `actorBoundRelationFields` 的收窄那一段
//
// 那一段读契约的 scoped read 去判断「哪条链代表这个人」:
//
//   const read = definition?.entities?.[entity.name]?.read;
//   if (typeof read !== 'string') return candidates;
//   const scoped = […read.matchAll(/record\.(\w+)\s*==\s*user\.subjectId/gu)].map(m => m[1]);
//   return scoped.length > 0 ? candidates.filter(name => scoped.includes(name)) : candidates;
//
// 正则只认 `user.subjectId` 一种写法。而这道题的契约写的是
// **`Personel.Sale : { read: "record.salesperson == user.id" }`**(`findings.md:137`)——
// 同一件事的另一种拼法,而且是运行时**自己承认**的那一种:
// `recordPermissionExpressionMatches` 的正则把 `user.id` 与 `user.subjectId` 并列收在
// 同一个分支里,`rowScoped` 也把 `value.includes('user.id')` 当作行级收窄。
//
// 于是这份契约落在 `scoped.length === 0` 那一档,返回**全部** candidates ——
// 看起来是「宽松放行」,但它和 `user.subjectId` 那一档的区别在别处:两条链都指向 Personnel 时,
// 它分不出哪条是本人。这个文件钉的是「同一件事的两种拼法必须得到同一个答案」。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);

const plain = name => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: false });
const relationField = (name, entity, { nullable = false } = {}) => ({
  name, label: name, sourceType: 'relation', logicalType: 'relation', relation: entity, nullable,
});

// 形状取自 frappe-complex-03:`Sale.salesperson` 是必填关系,指向角色自己**是**的那个实体。
// 断言不认识 'Sale'/'salesperson'/'Personnel' 这几个词本身。
const SUBJECT_ENTITY = 'Personnel';
const BOUND_FIELD = 'salesperson';

const SALE = {
  name: 'Sale',
  label: 'Sale',
  primaryField: 'saleNumber',
  fields: [
    plain('saleNumber'),
    plain('province'),
    relationField(BOUND_FIELD, SUBJECT_ENTITY),
    relationField('customer', 'Customer'),
  ],
};

// 本人那条记录。`_ownerId` 由 `demo-seed` / `resolveCreateAuthority` 盖上,
// 这是 `actorSubject` 唯一认的凭据。
const SUBJECT_ROW = {
  id: 'initial-personnel-3',
  [SUBJECT_ENTITY === 'Personnel' ? 'fullName' : 'name']: '翟悦宁',
  _ownerId: 'persona-personel',
};

const PERSONNEL = {
  name: SUBJECT_ENTITY,
  label: SUBJECT_ENTITY,
  primaryField: 'fullName',
  fields: [plain('fullName'), plain('branch')],
};

const ACTOR = { id: 'persona-personel', role: 'Personel', subjectId: 'initial-personnel-3' };

/**
 * 一份契约,scoped read 的拼法可换。
 *
 * 两种拼法在语义上是同一句话:「这一行的 <关系列> 指向的就是登录进来的这个人」。
 */
function planWith(readExpression) {
  return {
    entities: [SALE, PERSONNEL],
    stateMachines: [],
    actions: [],
    policies: [{
      kind: 'role',
      id: 'Personel',
      definition: {
        subject: { entity: SUBJECT_ENTITY, roleField: 'role' },
        entities: {
          Sale: { read: readExpression, create: true, update: true },
          [SUBJECT_ENTITY]: {},
        },
      },
    }],
  };
}

const BY_SUBJECT_ID = `record.${BOUND_FIELD} == user.subjectId`;
const BY_USER_ID = `record.${BOUND_FIELD} == user.id`;

// ---------------------------------------------------------------------------------------
// 0. 前提:运行时自己把两种拼法当成同一件事

test('前提:运行时把 `user.id` 与 `user.subjectId` 并列当作行级收窄', () => {
  // 表达式判据把两者收在同一个分支里 —— 这就是「两种拼法是同一件事」的出处。
  assert.equal(
    rules.recordPermissionExpressionMatches(
      BY_SUBJECT_ID, { [BOUND_FIELD]: 'initial-personnel-3' }, ACTOR,
    ),
    true,
    '`user.subjectId` 拼法:字段存的目标 id 对上本人的记录 id',
  );
  // `user.id` 那一路由 `scopedGrantAllows` 的 `_ownerId` 回退承接,同样是行级收窄。
  assert.equal(
    rules.scopedGrantAllows(BY_USER_ID, { [BOUND_FIELD]: 'x', _ownerId: ACTOR.id }, ACTOR),
    true,
    '`user.id` 拼法:由 `_ownerId` 回退承接,运行时确实把它当行级收窄在读',
  );
});

// ---------------------------------------------------------------------------------------
// 1. 红:两种拼法必须认出同一个绑定字段

test('`user.subjectId` 拼法认得出这个绑定字段(对照组,修复前后都绿)', () => {
  const bound = rules.actorBoundRelationFields(planWith(BY_SUBJECT_ID), SALE, 'Personel');
  assert.deepEqual(bound, [BOUND_FIELD],
    '这是收窄那一段本来就认得的拼法 —— 它绿着,说明机制在,只是不认另一种写法');
});

test('`user.id` 拼法必须认出同一个绑定字段', () => {
  const bound = rules.actorBoundRelationFields(planWith(BY_USER_ID), SALE, 'Personel');
  assert.deepEqual(bound, [BOUND_FIELD],
    '同一句话的另一种拼法 —— 运行时自己在 `recordPermissionExpressionMatches` / `rowScoped` '
      + '里把 `user.id` 与 `user.subjectId` 并列,收窄这一段却只认后者。'
      + '两条链都指向 subject 实体时,它就分不出哪条代表本人');
});

test('两条链都指向 subject 实体时,`user.id` 拼法要能挑出被点名的那一条', () => {
  // 这是收窄那一段存在的全部理由:一张单上既有「销售员」也有「审核人」,
  // 两列都指向 Personnel。契约点名了哪一列代表本人,就只绑那一列 ——
  // 否则「把申请人同时变成他自己的处理人」。
  const twoLinks = {
    ...SALE,
    fields: [...SALE.fields, relationField('reviewer', SUBJECT_ENTITY, { nullable: true })],
  };

  const bySubjectId = rules.actorBoundRelationFields(planWith(BY_SUBJECT_ID), twoLinks, 'Personel');
  assert.deepEqual(bySubjectId, [BOUND_FIELD],
    '对照组:被点名的那一条,另一条不绑');

  const byUserId = rules.actorBoundRelationFields(planWith(BY_USER_ID), twoLinks, 'Personel');
  assert.deepEqual(byUserId, [BOUND_FIELD],
    '`user.id` 拼法必须给出同一个答案 —— 修复前它落进「一个都没点名」那一档,'
      + '于是把 `reviewer` 也一起绑成本人,正是收窄那一段要挡的那件事');
});

// ---------------------------------------------------------------------------------------
// 2. 回填:认出来之后,值必须真的落进负载

test('subject 存在时,必填绑定关系要被回填成本人的记录 id', () => {
  const plan = planWith(BY_USER_ID);
  const subject = rules.actorSubject(plan, ACTOR, name => (name === SUBJECT_ENTITY ? [SUBJECT_ROW] : []));
  assert.ok(subject, '前提:subject 解析得出 —— 报告里「四角色各绑一条 initial-personnel-N」');
  assert.equal(subject.id, SUBJECT_ROW.id);

  // 客户端**不送**这个字段(表单把它画成名字而不是控件),服务端负责填。
  const submitted = { saleNumber: 'SAL-9001', province: '伊斯坦布尔', customer: '王建国' };
  const bound = rules.applyActorSubjectRelations(plan, SALE, submitted, ACTOR, subject);

  assert.equal(bound[BOUND_FIELD], SUBJECT_ROW.id,
    `回填没发生 —— 这就是 16 轮 400 的落点。必填列缺值 ⇒ \`Sale.${BOUND_FIELD} is required\`,`
      + '而探针每一轮都送了它,`sent` 停在 10 一字不变');
});

test('客户端送来别人的 id 时,回填要盖掉它而不是接受', () => {
  const plan = planWith(BY_USER_ID);
  const subject = rules.actorSubject(plan, ACTOR, name => (name === SUBJECT_ENTITY ? [SUBJECT_ROW] : []));
  const forged = { saleNumber: 'SAL-9002', [BOUND_FIELD]: 'initial-personnel-9' };
  const bound = rules.applyActorSubjectRelations(plan, SALE, forged, ACTOR, subject);
  assert.equal(bound[BOUND_FIELD], SUBJECT_ROW.id,
    '这个字段不是客户端的 —— 送来别人的行必须被盖掉。这条是回填机制的安全那一半,'
      + '不许为了让建单通过而改成「只在空着时填」');
});

test('守门:subject 解析不出来时仍然失败关闭,不接受客户端的值', () => {
  const plan = planWith(BY_USER_ID);
  const forged = { saleNumber: 'SAL-9003', [BOUND_FIELD]: 'initial-personnel-9' };
  const bound = rules.applyActorSubjectRelations(plan, SALE, forged, ACTOR, null);
  assert.ok(!(BOUND_FIELD in bound),
    'subject 问不出来时,客户端送的值必须被摘掉(留给 `nullable: false` 报 required)—— '
      + '这是原函数刻意的失败关闭,不许因为「要让建单通过」被放开');
});

// ---------------------------------------------------------------------------------------
// 3. 边界:不许误伤

test('没有 `subject` 声明的角色,一个字段都不绑', () => {
  const plan = planWith(BY_USER_ID);
  plan.policies.push({
    kind: 'role',
    id: 'Yonetici',
    definition: { entities: { Sale: { read: `record.${BOUND_FIELD} == user.id` } } },
  });
  assert.deepEqual(rules.actorBoundRelationFields(plan, SALE, 'Yonetici'), [],
    '契约没说这个角色**是**某个实体,就没有可绑的本人 —— 语料里绝大多数角色是这一档');
});

test('`bindRelations: false` 仍然一票否决', () => {
  const plan = planWith(BY_USER_ID);
  plan.policies[0].definition.subject.bindRelations = false;
  assert.deepEqual(rules.actorBoundRelationFields(plan, SALE, 'Personel'), [],
    '作者显式关掉回填时,拼法认得再准也不许绑');
});

test('`actorFields` 显式点名时,它说了算', () => {
  const plan = planWith(BY_USER_ID);
  plan.policies[0].definition.entities.Sale.actorFields = [];
  assert.deepEqual(rules.actorBoundRelationFields(plan, SALE, 'Personel'), [],
    '显式列表是最强的声明,拼法推断不许越过它');
});

test('指向别的实体的关系列不受影响', () => {
  const plan = planWith(BY_USER_ID);
  const bound = rules.actorBoundRelationFields(plan, SALE, 'Personel');
  assert.ok(!bound.includes('customer'),
    '`customer` 指向 Customer,不是这个角色**是**的那个实体 —— 它照旧是个正常的选择器');
});

test('收窄那一段不许写死字段名或实体名', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(path.join(DOMAIN, 'actor-subject.ts'), 'utf8');
  const body = source.match(
    /\nexport function actorBoundRelationFields\([\s\S]*?\n\}/u,
  )?.[0] ?? '';
  assert.ok(body, '找不到 `actorBoundRelationFields`');
  const code = body.replace(/\/\/[^\n]*/gu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
  for (const word of ['Sale', 'salesperson', 'Personnel', 'Personel', 'reviewer']) {
    assert.ok(!new RegExp(`['"\`]${word}`, 'u').test(code),
      `判据里写下了 \`${word}\` —— 哪条链代表本人要由契约的 read 表达式说`);
  }
});
