// 「严格私密」这条规则原本靠名字猜语义，于是把个人记账本里的**资产账户**
// 当成了别人的**私密账户**。
//
// 实测记录（frappe-light-c-only-02，R8 findings N1）：`derive` 自己只报了一条降级 ——
//   {"rule":"toc-entity-seeds-empty","entity":"Account","cause":"name"}
// `cause` 就是 `name`。同一份契约里 `Liability 负债` / `IncomeSource 收入来源` 各播 6 行，
// `Account 账户` 播 0 行，页面开在「还没有账户」；`fixtures --apply` 因此返回
// `seed-coverage-zero`，带 3 条 danglingLinks（IncomeSource.account / PlannedBill.account /
// Transaction.account）；新建计划账单对话框里「关联账户」写着「暂无可选项」，
// 而「关联负债」列得出全部 6 条。把实体改名成 `Wallet 钱包` 就放行 —— 反证了判的是**词**。
//
// 修法不是把 `account|账户` 从词表里删掉：那会重新打开真正的隐私洞。判据换成
// **契约怎么声明的**。一份记录如果属于某个特定的人，契约里会说出那个人是谁 ——
// 要么这个实体有一条指向「人/主体」实体的外向引用（这条记录是**关于**谁的），
// 要么它带着识别这个人的联系方式/凭证字段（provider 本来就会把这些剥掉）。
//
// 个人记账本里的资产账户两样都没有：整份契约里根本没有第二个主体，
// `Account` 只有 name / institution / balance / accountKind，没有任何外向引用。
// 多用户产品里存别人账户的那个 `Account` 两样至少有一样。
//
// 沿用的是上一轮给 ToC 单角色种子加第二必要条件时的同一条思路
// （`soleRoleDeclaresEntity`：契约逐实体点名授权才算证据，`access:'*'` 通配不算）——
// 证据从声明里读，不从名字里猜。不涉及任何实体名白名单。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { sharedFile, repoFile} from './paths.mjs';

const { fixtureModeConstraint, providerBlocksDemoFixtures } = await import(
  pathToFileURL(await sharedFile('scripts/generation-governance.mjs')).href);

// 实测那份契约里 `Account 账户` 的真实形状，逐字段照抄
// （app/generated-app/industry/final-app-definition.json）。
const ASSET_ACCOUNT = {
  name: 'Account',
  label: '账户',
  primaryField: 'name',
  fields: [
    { name: 'name', label: '账户名称', type: 'text', required: true },
    { name: 'institution', label: '开户机构', type: 'text' },
    { name: 'balance', label: '当前余额', type: 'currency' },
    { name: 'accountKind', label: '账户类型', type: 'status', options: [{ value: '储蓄账户' }, { value: '支票账户' }] },
  ],
};

const LIABILITY = {
  name: 'Liability',
  label: '负债',
  primaryField: 'name',
  fields: [
    { name: 'name', label: '负债名称', type: 'text', required: true },
    { name: 'outstanding', label: '未还余额', type: 'currency' },
  ],
};

// 单人记账本：一个 owner 角色，逐实体点名授权，没有 public 角色，没有按记录归属的 scope。
// `Account` 被三个实体引用，但它自己不指向任何人。
const personalLedger = () => ({
  audience: 'toc',
  app: {
    auth: { enabled: true, loginRequired: false },
    roles: {
      defaultRole: 'owner',
      roles: {
        owner: {
          label: '预算管理员',
          entities: {
            Account: { read: true, create: true, update: true, delete: true },
            Liability: { read: true, create: true, update: true, delete: true },
            Transaction: { read: true, create: true, update: true, delete: true },
          },
        },
      },
    },
    entities: [
      ASSET_ACCOUNT,
      LIABILITY,
      {
        name: 'Transaction',
        label: '交易',
        primaryField: 'name',
        fields: [
          { name: 'name', label: '交易摘要', type: 'text', required: true },
          { name: 'amount', label: '金额', type: 'currency' },
          { name: 'account', label: '账户', type: 'relation' },
        ],
      },
    ],
    relationships: [
      { sourceEntity: 'Transaction', targetEntity: 'Account', sourceField: 'account', type: 'relation' },
    ],
    views: [
      { id: 'accounts', type: 'EntityList', entity: 'Account', route: '/accounts', columns: ['name', 'balance'] },
      { id: 'liabilities', type: 'EntityList', entity: 'Liability', route: '/liabilities', columns: ['name'] },
      { id: 'transactions', type: 'EntityList', entity: 'Transaction', route: '/transactions', columns: ['name'] },
    ],
  },
});

const entityOf = (definition, name) => definition.app.entities.find(item => item.name === name);

// —— 红：现在失败的那一条 ——
test('单人记账本里的资产账户应该被播种 —— 兄弟实体都播了，只有它因为名字被挡', () => {
  const definition = personalLedger();

  // 对照组：形状一模一样、只是名字里没有私密词的兄弟实体，一直是放行的。
  assert.equal(
    providerBlocksDemoFixtures(definition, entityOf(definition, 'Liability')), false,
    '负债本来就放行 —— 这是对照，说明两者的差别只在名字',
  );
  assert.equal(
    providerBlocksDemoFixtures(definition, entityOf(definition, 'Account')), false,
    '同一份契约里，资产账户与负债在契约形状上没有任何区别，不该只因为名字里有「账户」被挡',
  );
  assert.notEqual(
    fixtureModeConstraint(definition, entityOf(definition, 'Account'))?.mode, 'empty-state',
    '钉成 empty-state 就是 /accounts 开在「还没有账户」、三条 danglingLinks 的直接原因',
  );
});

// —— 守门：改松阀门就会红的那一条 ——
//
// 这条现在就是绿的，修完也必须还绿。它的每个分支都单独把「有外人主体」以外的
// 现有拦截条件排除掉了（角色数 1、逐实体点名授权、没有 scope own、主键是普通 text），
// 所以拦住它的只能是新判据本身。
test('多用户产品里存别人的账户仍然不得被造 —— 契约点名了那个人是谁', () => {
  // 一、这个实体有一条指向「人」实体的外向引用：这些行是**关于**某个成员的。
  const vault = personalLedger();
  vault.app.entities = [
    {
      name: 'Member',
      label: '成员',
      primaryField: 'name',
      fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
    },
    {
      ...ASSET_ACCOUNT,
      fields: [
        ...ASSET_ACCOUNT.fields,
        { name: 'member', label: '所属成员', type: 'relation' },
      ],
    },
  ];
  vault.app.roles.roles.owner.entities = {
    Member: { read: true, create: true, update: true, delete: true },
    Account: { read: true, create: true, update: true, delete: true },
  };
  vault.app.relationships = [
    { sourceEntity: 'Account', targetEntity: 'Member', sourceField: 'member', type: 'relation' },
  ];
  vault.app.views = [
    { id: 'members', type: 'EntityList', entity: 'Member', route: '/members', columns: ['name'] },
    { id: 'accounts', type: 'EntityList', entity: 'Account', route: '/accounts', columns: ['name'] },
  ];
  assert.equal(
    providerBlocksDemoFixtures(vault, entityOf(vault, 'Account')), true,
    '账户指向一个成员，就是契约在说这行属于某个特定的人 —— 不许伪造',
  );
  assert.equal(fixtureModeConstraint(vault, entityOf(vault, 'Account'))?.mode, 'empty-state');

  // 二、这个实体带着识别那个人的联系方式：同样是契约点了名。
  const withContact = personalLedger();
  withContact.app.entities = [
    {
      ...ASSET_ACCOUNT,
      fields: [
        ...ASSET_ACCOUNT.fields,
        { name: 'holderEmail', label: '持有人邮箱', type: 'email' },
      ],
    },
  ];
  withContact.app.roles.roles.owner.entities = {
    Account: { read: true, create: true, update: true, delete: true },
  };
  withContact.app.relationships = [];
  withContact.app.views = [
    { id: 'accounts', type: 'EntityList', entity: 'Account', route: '/accounts', columns: ['name'] },
  ];
  assert.equal(
    providerBlocksDemoFixtures(withContact, entityOf(withContact, 'Account')), true,
    '账户里存着持有人的邮箱，那就是别人的账户',
  );

  // 三、凭证字段：存的是别人的登录方式，比联系方式更不该被凭空造出来。
  const withCredential = personalLedger();
  withCredential.app.entities = [
    {
      ...ASSET_ACCOUNT,
      fields: [
        ...ASSET_ACCOUNT.fields,
        { name: 'loginPassword', label: '登录密码', type: 'text' },
      ],
    },
  ];
  withCredential.app.roles.roles.owner.entities = {
    Account: { read: true, create: true, update: true, delete: true },
  };
  withCredential.app.relationships = [];
  withCredential.app.views = [
    { id: 'accounts', type: 'EntityList', entity: 'Account', route: '/accounts', columns: ['name'] },
  ];
  assert.equal(
    providerBlocksDemoFixtures(withCredential, entityOf(withCredential, 'Account')), true,
    '存别人凭证的账户，不管契约里有几个角色都不许伪造',
  );
});

// 阀门只在「单人产品 + 逐实体点名」这个前提里开。前提不成立时，
// 名字判据照旧是最后一道，`tests/toc-fixture-deadlock.test.mjs` 那四条钉的就是它。
test('前提不成立时判据一个字都没松 —— 通配授权 / 有外人主体照旧挡', () => {
  const blanket = personalLedger();
  blanket.app.roles = { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } };
  assert.equal(
    providerBlocksDemoFixtures(blanket, entityOf(blanket, 'Account')), true,
    '通配授权没有对这个实体说任何话，不能当成「这是本人自己的账户」的证据',
  );

  const scoped = personalLedger();
  scoped.app.roles.roles.owner.entities.Account = { read: true, create: true, scope: 'own' };
  assert.equal(
    providerBlocksDemoFixtures(scoped, entityOf(scoped, 'Account')), true,
    '按记录归属的授权说明这个角色一次代表一个人 —— 有外人主体要保护',
  );

  const twoParties = personalLedger();
  twoParties.app.roles.roles.visitor = { label: '访客', entities: { Account: { read: true } } };
  assert.equal(
    providerBlocksDemoFixtures(twoParties, entityOf(twoParties, 'Account')), true,
    '两个角色就是两个人，谁的账户都可能是对方的',
  );
});

// 名字判据本身**没有**被削弱：主体确实是个人的那一类实体，即使契约形状再干净，
// 也照旧挡 —— 这一条是把「不许把正则改宽了事」这个约束钉住。
test('主体本身就是个人的实体，形状再干净也照旧挡', () => {
  for (const [name, label] of [
    ['PatientCase', '病例'],
    ['CustomerProfile', '客户档案'],
    ['DeliveryAddress', '收货地址'],
    ['CartItem', '购物车商品'],
  ]) {
    const definition = personalLedger();
    const subject = {
      name,
      label,
      primaryField: 'title',
      fields: [{ name: 'title', label: '名称', type: 'text', required: true }],
    };
    definition.app.entities = [subject];
    definition.app.relationships = [];
    definition.app.roles.roles.owner.entities = {
      [name]: { read: true, create: true, update: true, delete: true },
    };
    definition.app.views = [
      { id: 'list', type: 'EntityList', entity: name, route: '/list', columns: ['title'] },
    ];
    assert.equal(
      providerBlocksDemoFixtures(definition, subject), true,
      `${name} · ${label} 的主体就是一个人，这条不许被放宽`,
    );
  }
});

// 计划侧与运行时必须对同一个 (契约, 实体) 给出同一个答案。
//
// R7 的 N3 就是这个形状：commit 8c15c6c4 只改了计划侧
// （`assets/manus-web-dev/scripts/generation-governance.mjs`），运行时那一份
// （`.../local-sqlite/server/manus-domain/demo-fixtures.ts`）一个字没动，于是计划写满记录、
// 运行时整份丢在地上；`forge verify` 的门读的是 `industry/fixture-plan.json` 所以全绿，
// 应用一行也不供 —— 整整一轮才发现。`tests/seed-predicate-agreement.test.mjs` 就是为这件事
// 写的，但它的四类样本里没有一个是「单人产品 + 私密词实体」，所以这条修法的漂移它看不见。
//
// **这条修复目前只落在计划侧**：`demo-fixtures.ts` 在这条 lane 的文件清单之外，
// 按 FIX-RULES 不许改。所以下面这条不是断言「两侧已经一致」，而是把**当前的**不一致
// 逐个实体量出来并打印，等运行时那一半合上之后它会自动变成「零条不一致」。
// 只要它还在报 `Account`，端到端就还是 0 行 —— 计划会写 6 条，运行时全丢。
const { compileDomainPlan } = await import(pathToFileURL(await repoFile('assets/manus-web-dev/scripts/domain-plan.mjs')).href);
const runtime = await import(
  pathToFileURL(await repoFile('assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts')).href
).catch(() => null);

function runtimeBlocks(plan, entityName) {
  const target = (plan.entities ?? []).find(item => item.name === entityName);
  const identity = target?.primaryField ?? 'name';
  const seeded = runtime.buildDemoFixtures(plan, undefined, {
    schemaVersion: 1,
    mode: 'demo',
    entities: [{ entity: entityName, mode: 'initial-data', records: [{ [identity]: `probe-${entityName}` }] }],
  }) ?? [];
  return !seeded.some(fixture => fixture.entity === entityName);
}

function drift(definition, names) {
  const plan = compileDomainPlan(definition);
  return names.flatMap((name) => {
    const fromPlan = providerBlocksDemoFixtures(definition, entityOf(definition, name));
    const fromRuntime = runtimeBlocks(plan, name);
    return fromPlan === fromRuntime ? [] : [`${name}: 计划侧 blocks=${fromPlan}，运行时 blocks=${fromRuntime}`];
  });
}

test('单人记账本的资产账户：运行时那一半还没合上，把差量量出来', {
  skip: runtime ? false : '这个 Node 不做 TypeScript 类型擦除',
}, () => {
  const gaps = drift(personalLedger(), ['Account', 'Liability', 'Transaction']);
  // 兄弟实体（负债、交易）两侧本来就一致，这条修法一个字也没碰它们。
  assert.deepEqual(
    gaps.filter(line => !line.startsWith('Account:')), [],
    '这条修复只该影响命中私密词的那个实体，其它实体两侧必须继续一致',
  );
  if (gaps.length) {
    // 不是失败，是把待办打在脸上：运行时合上之后这里会变空。
    console.error(
      '待合的运行时半边（demo-fixtures.ts:233 `seedableAsSoleOwnerRecord`，本 lane 清单外）：\n  '
      + `${gaps.join('\n  ')}\n  `
      + '计划侧已放行，运行时仍按名字拒绝 —— 端到端仍是 0 行。',
    );
  }
});

test('别人的账户：两侧都必须继续挡', {
  skip: runtime ? false : '这个 Node 不做 TypeScript 类型擦除',
}, () => {
  const definition = personalLedger();
  definition.app.entities = [
    {
      name: 'Member',
      label: '成员',
      primaryField: 'name',
      fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
    },
    { ...ASSET_ACCOUNT, fields: [...ASSET_ACCOUNT.fields, { name: 'member', label: '所属成员', type: 'relation' }] },
  ];
  definition.app.roles.roles.owner.entities = {
    Member: { read: true, create: true, update: true, delete: true },
    Account: { read: true, create: true, update: true, delete: true },
  };
  definition.app.relationships = [
    { sourceEntity: 'Account', targetEntity: 'Member', sourceField: 'member', type: 'relation' },
  ];
  definition.app.views = [
    { id: 'members', type: 'EntityList', entity: 'Member', route: '/members', columns: ['name'] },
    { id: 'accounts', type: 'EntityList', entity: 'Account', route: '/accounts', columns: ['name'] },
  ];
  const plan = compileDomainPlan(definition);
  assert.equal(providerBlocksDemoFixtures(definition, entityOf(definition, 'Account')), true, '计划侧挡');
  assert.equal(runtimeBlocks(plan, 'Account'), true, '运行时也挡');
  // 阀门关着的这一侧两边一致，所以没有任何漂移窗口 —— 守门测试在两侧都成立。
  assert.deepEqual(drift(definition, ['Account']), []);
});
