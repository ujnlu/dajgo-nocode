// ToC 的「不许编造别人提交的记录」这条规则，前提得先成立。
//
// 实测记录（frappe-light-c-only-02，findings F1）：`providerBlocksDemoFixtures` 整条规则
// 被 `appDefinition?.audience !== 'toc'` 一句挡住，只对 ToC 生效；而一份只声明了一个
// owner 角色、没有任何 public 角色的 ToC 契约走到 `if (!publiclyReadable) return !operatorManaged`
// 时，两个集合都是空的 —— `publiclyReadable` 空是因为没有 public 角色，
// `operatorManaged` 空是因为只有一个角色且这些实体没有 lifecycle —— 于是返回
// provider-blocked，实体被钉成 `empty-state`。
//
// 同一份契约执行两次真谓词的对照（原报告 probe/p7-modes.mjs）：
//   audience = 'toc' → 四个实体全是 empty-state
//   audience = 'tob' → 九个实体全是 initial-data
// 领域一个字没变，只翻了受众标志位。后果是 ToC 产品的日历页/交易页零记录，
// 而 Rubric 逐字要求那些演示数据。
//
// 规则自己的理由是「编造某个访客提交的个人记录，比一个空着的界面更糟」。这个理由在
// 多租户消费级产品里是对的，但它有一个前提：**存在一个别人**。一份只有单个 owner 角色、
// 没有 public 角色、也没有任何按记录归属的授权（`scope: 'own'` / `record.x == user.subjectId`）
// 的契约，没有需要保护的外人主体 —— 那些记录就是这个产品自己的演示内容。
//
// 所以这里钉的是：前提不成立时，按名字判「像交易」的那条测试不许再挡播种。
// 判据从契约的角色与授权声明里读出来，不涉及任何行业名/实体名/字段名白名单。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { sharedFile } from './paths.mjs';

const { fixtureModeConstraint, providerBlocksDemoFixtures } = await import(
  pathToFileURL(await sharedFile('scripts/generation-governance.mjs')).href);

// 交易形状的实体，名字命中 TRANSACTIONAL_ENTITY（`transaction`），没有 lifecycle。
const LEDGER = {
  name: 'LedgerTransaction',
  label: '交易',
  primaryField: 'title',
  fields: [
    { name: 'title', label: '名称', type: 'text', required: true },
    { name: 'amount', label: '金额', type: 'number' },
  ],
};

// 单人产品：一个角色，全量授权，没有 public 角色，没有按记录归属的 scope。
const soleOwner = (audience = 'toc') => ({
  audience,
  app: {
    audience,
    entities: [LEDGER],
    roles: {
      defaultRole: 'owner',
      roles: {
        owner: { entities: { LedgerTransaction: { read: true, create: true, update: true, delete: true } } },
      },
    },
    auth: { enabled: true, loginRequired: true },
    views: [{ id: 'ledger-list', type: 'List', entity: 'LedgerTransaction', route: '/ledger', actions: ['create', 'update'] }],
  },
});

// 同一份契约，但记录是按人归属的：owner 之外还有一个公众角色能自己提交自己的记录。
const multiTenant = () => {
  const definition = soleOwner('toc');
  definition.app.auth = { enabled: false, loginRequired: false };
  definition.app.roles = {
    defaultRole: 'visitor',
    roles: {
      visitor: { entities: { LedgerTransaction: { read: 'own', create: true, scope: 'own' } } },
      owner: { entities: { LedgerTransaction: { read: true, create: true, update: true, delete: true } } },
    },
  };
  return definition;
};

test('单 owner、无 public 角色的 ToC 契约：交易实体不再被判 provider-blocked', () => {
  const definition = soleOwner('toc');
  assert.equal(
    providerBlocksDemoFixtures(definition, LEDGER), false,
    '没有外人主体可保护时，「编造别人提交的记录」这个前提不成立',
  );
});

test('同一份契约改成 tob 得到同一个答案 —— 受众标志位不再单独决定播种', () => {
  const asToc = providerBlocksDemoFixtures(soleOwner('toc'), LEDGER);
  const asTob = providerBlocksDemoFixtures(soleOwner('tob'), LEDGER);
  assert.equal(asToc, asTob, '领域一个字没变，只翻受众就换答案，正是这条缺陷本身');
  assert.equal(asToc, false);
});

test('模式约束不再把它钉成 empty-state', () => {
  const constraint = fixtureModeConstraint(soleOwner('toc'), LEDGER);
  assert.notEqual(
    constraint?.mode, 'empty-state',
    'ToC 单人产品的交易实体被钉成 empty-state，就是日历页/交易页零记录的直接原因',
  );
});

test('真有别人的记录要保护时，照旧挡住', () => {
  const definition = multiTenant();
  assert.equal(
    providerBlocksDemoFixtures(definition, LEDGER), true,
    '存在按记录归属的公众提交时，这条规则的前提成立，必须继续挡',
  );
  assert.equal(fixtureModeConstraint(definition, LEDGER)?.mode, 'empty-state');
});

test('严格私密的实体，前提怎么算都挡 —— 这条不许被放宽', () => {
  // `STRICTLY_PRIVATE_ENTITY` 认的是「这条记录的主体是个人」那一类词（patient / 患者 / customer …）。
  const secret = {
    name: 'PatientCase',
    label: '患者档案',
    primaryField: 'title',
    fields: [{ name: 'title', label: '名称', type: 'text', required: true }],
  };
  const definition = soleOwner('toc');
  definition.app.entities = [secret];
  definition.app.roles.roles.owner.entities = { PatientCase: { read: true, create: true } };
  assert.equal(providerBlocksDemoFixtures(definition, secret), true);
});

test('主键字段会被 provider 剥掉的实体，前提怎么算都挡', () => {
  const contact = {
    name: 'OwnerNote',
    label: '备注',
    primaryField: 'email',
    fields: [{ name: 'email', label: '邮箱', type: 'email', required: true }],
  };
  const definition = soleOwner('toc');
  definition.app.entities = [contact];
  definition.app.roles.roles.owner.entities = { OwnerNote: { read: true, create: true } };
  assert.equal(providerBlocksDemoFixtures(definition, contact), true);
});

test('回执实体照旧挡 —— 交付历史是适配器写的证据，不是演示数据', () => {
  const definition = soleOwner('toc');
  definition.app.integrations = [{ config: { receipt: { entity: 'LedgerTransaction' } } }];
  assert.equal(providerBlocksDemoFixtures(definition, LEDGER), true);
});

// 实测那份契约走的是**另一条**分支，这条把它钉住。
//
// 它写着 `auth: { enabled: true, loginRequired: false }`，于是 `roleAudience` 把
// `defaultRole: 'owner'` 算进 `publicRoleIds` —— 九个实体全部 publiclyReadable，
// `if (!publiclyReadable)` 那条根本不执行，真正下判的是最后一行按名字判的
// `TRANSACTIONAL_ENTITY.test(operationalName)`。所以「前提」必须管到那一行，
// 只修 `!publiclyReadable` 分支的话实测零变化。
test('单人产品即使被算成 publicRole，名字像交易也不该挡 —— 实测走的就是这条', () => {
  const definition = soleOwner('toc');
  definition.app.auth = { enabled: true, providers: ['email'], loginRequired: false };
  assert.equal(providerBlocksDemoFixtures(definition, LEDGER), false);
  // 不再是 empty-state；这个实体被一个 List 视图渲染，于是它落到「公开目录必须有记录」那条上。
  assert.equal(fixtureModeConstraint(definition, LEDGER)?.mode, 'initial-data');
});

// 单角色但记录按人归属：这个角色一次代表一个人，前提照旧成立。
test('单角色 + scope own：一个角色轮流代表很多人，照旧挡', () => {
  const definition = soleOwner('toc');
  definition.app.auth = { enabled: true, providers: ['email'], loginRequired: false };
  definition.app.roles.roles.owner.entities.LedgerTransaction = {
    read: true, create: true, scope: 'own',
  };
  assert.equal(providerBlocksDemoFixtures(definition, LEDGER), true);
});

// 授权写成表达式那一种拼法，跟 `scope: 'own'` 同真同假。
test('授权用 record.x == user.subjectId 表达归属时，同样算有外人主体', () => {
  const definition = soleOwner('toc');
  definition.app.auth = { enabled: true, providers: ['email'], loginRequired: false };
  definition.app.roles.roles.owner.entities.LedgerTransaction = {
    read: 'record.ownerRef == user.subjectId', create: true,
  };
  assert.equal(providerBlocksDemoFixtures(definition, LEDGER), true);
});

// 「没有外人主体」是前提不成立的**必要**条件，不是充分条件。
//
// 上面那几条只数了角色个数和按记录归属的授权。一家店铺只声明一个 `access: '*'` 的
// 管理员，角色数同样是 1、同样没有 `scope: 'own'` —— 但它的 `Order` 是顾客的购买记录，
// 跟店主自己的记账不是一回事。只按角色数放行会把它一起放出来，那正是
// `tests/toc-fixture-deadlock.test.mjs` 里「一个人自己的东西不许凭空造」那条隐私规则
// 反过来读。
//
// 区分点在声明里，而且这个文件已经画过一次（`operatorManagedEntityNames`）：
// `access: '*'` 对任何具体实体都不构成证据（几乎每个应用都会声明一个，私密实体也盖在
// 里面）；逐实体授权才是对这个实体说的话。个人预算把九个实体逐个写进 `owner.entities`
// 并逐个给了动词；店铺的管理员一个都没写，所以没有任何声明主张 `Order` 是店主自己的
// 账，而不是顾客的订单。
test('单角色但只有 access:* 通配授权：没点到这个实体，就照旧挡', () => {
  const definition = soleOwner('toc');
  definition.app.auth = { enabled: true, providers: ['email'], loginRequired: false };
  // 角色数还是 1，也没有 scope own —— 只是把逐实体授权换成通配。
  definition.app.roles = {
    defaultRole: 'admin',
    roles: { admin: { label: '管理员', access: '*' } },
  };
  assert.equal(
    providerBlocksDemoFixtures(definition, LEDGER), true,
    '通配授权没有对这个实体说任何话，不能当成「这是店主自己的账」的证据',
  );

  // 同一份契约，把这个实体逐个写进授权，就是在声明它属于这个 owner 的工作台。
  definition.app.roles.roles.admin.entities = {
    LedgerTransaction: { read: true, create: true, update: true, delete: true },
  };
  assert.equal(providerBlocksDemoFixtures(definition, LEDGER), false);
});
