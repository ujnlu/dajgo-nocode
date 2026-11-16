// 「这个实体该不该被播种」这一个问题，问两侧要得到同一个答案。
//
// 这条语义有两份实现，住在编译边界的两边：
//
//   计划侧  assets/manus-web-dev/scripts/generation-governance.mjs
//           `providerBlocksDemoFixtures(appDefinition, entity)`   读 app.roles / app.views
//   运行时  .../ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts
//           `buildDemoFixtures(plan, now, fixturePlan)`            读 plan.policies / stateMachines
//
// 两份拷贝已经漂移过两次，每次的代价都一样：计划侧判「可以播种」并因此拒绝
// `empty-state`，运行时判「不播种」并把整份记录丢在地上。所有 `forge verify` 的门读的都是
// `industry/fixture-plan.json`，所以一份写满真实记录的计划能全绿通过，而应用一行也不供。
//
// `demo-fixtures.ts` 里那段注释（`strictlyPrivateEntity` 上方）已经把这件事记过一次，
// 写着两处「must not answer differently」。而在此之前，唯一守着这句话的检查是
// `tests/toc-fixture-deadlock.test.mjs` 的「classify from the same list」——
// 它比对的是两个**正则字面量的文本**，不是两侧的**答案**。所以 commit 8c15c6c4 往计划侧
// 加了一条 `hasForeignRecordSubject` / `soleRoleDeclaresEntity` 豁免、运行时一个字没动，
// 那条文本比对照旧全绿：漂移发生在正则之外的控制流里，它看不见。
//
// 这个文件问的是答案本身。两侧的输入编码不同（`app.roles` 对 `plan.policies`），所以样本
// 只写一次契约，再用产品自己的 `compileDomainPlan` 编成运行时那一份 —— 这正是真实流水线
// 里发生的事，而不是把同一份数据手抄两遍。
//
// 而它自己也漏报过一次，漏在**样本集**上而不是在机制上。commit 49eb25e6 把私有实体判据
// 从名字换成契约形状，只改了计划侧，运行时 `seedableAsSoleOwnerRecord` 一个字没动 ——
// 这条测试照旧全绿。原因是当时四类样本里**没有一个实体名命中 `STRICTLY_PRIVATE_ENTITY`**：
// 那条改动只在 `strictlyPrivateEntity(...) === true` 的那条分支上分岔，而
// Transaction / Order / DeliveryAddress / AuctionProperty / TrialBooking 里，命中私密词的
// 两个（Order · 订单 不命中；DeliveryAddress 命中）都落在 `access:'*'` 通配那一类里，
// 阀门的前提（逐实体点名授权）根本不成立，于是两侧都走不到分岔点。样本集覆盖不到的分支，
// 「两侧答案相等」这个断言再正确也量不出来。
//
// 所以第五、六类样本是**成对**加的：一个走阀门开着的那一侧（私密词 + 契约没点名主体），
// 一个走关着的那一侧（私密词 + 契约点了名）。任何一侧只改一份拷贝，这里立刻分岔。
// 往后给这两个谓词加任何新分支，都要在 SAMPLES 里补一个真的会走到那条分支的样本 ——
// 否则这道门就又变成一句没有覆盖的正确断言。
import assert from 'node:assert/strict';
import test from 'node:test';
import { repoFile } from './paths.mjs';
import { pathToFileURL } from 'node:url';
const governance = await import(pathToFileURL(await repoFile('assets/manus-web-dev/scripts/generation-governance.mjs')).href);
const { compileDomainPlan } = await import(pathToFileURL(await repoFile('assets/manus-web-dev/scripts/domain-plan.mjs')).href);
const runtime = await import(
  pathToFileURL(await repoFile('assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts')).href
).catch(() => null);

const TEXT = (name, label) => [
  { name, label, type: 'text' },
];

// A field carrying the party's contact channel, in the spelling `providerStripsField`
// already refuses to write. Used below to build the *closed* half of a valve sample.
const CONTACT_FIELD = { name: 'holderEmail', label: '持有人邮箱', type: 'email' };

function entity(name, label, extra = {}) {
  return {
    name,
    label,
    primaryField: 'code',
    fields: [
      ...TEXT('code', '编号'),
      ...TEXT('title', '名称'),
      ...(extra.fields ?? []),
    ],
    ...(extra.stateField ? { stateField: extra.stateField } : {}),
  };
}

// 一台真的状态机：带 transitions 的字段。`declaresTransitions` 要的就是这个，
// 一个没有机器的 `transitions: true` 什么也没授予。
const LIFECYCLE_FIELD = {
  name: 'state',
  label: '状态',
  type: 'status',
  options: ['new', 'doing', 'done'],
  transitions: [
    { from: 'new', to: 'doing' },
    { from: 'doing', to: 'done' },
  ],
};

function contract({ roles, entities, views, relationships }) {
  return {
    audience: 'toc',
    app: {
      name: 'sample',
      auth: { enabled: true, loginRequired: false },
      roles,
      entities,
      views,
      ...(relationships ? { relationships } : {}),
    },
  };
}

// 三类已知样本。每一类都是实测过的一种漂移形状，不是想出来的。
const SAMPLES = [
  // 一、单角色，且契约**逐实体点名**授权 —— 应放行。
  // 这是 8c15c6c4 修的那一类：一个单人产品（个人记账）把九个实体全写在 `owner.entities`
  // 里并逐个说明动词，没有第二方、没有 `own` 作用域。计划侧改完之后放行，运行时照旧按
  // 名字里的「交易/账单」整个丢掉。
  {
    id: '单角色 + 逐实体点名授权',
    contract: contract({
      roles: {
        defaultRole: 'owner',
        roles: {
          owner: {
            label: '本人',
            entities: {
              Transaction: { read: true, create: true, update: true, delete: true },
              PlannedBill: { read: true, create: true, update: true },
            },
          },
        },
      },
      entities: [entity('Transaction', '交易流水'), entity('PlannedBill', '计划账单')],
      views: [
        { id: 'tx', type: 'EntityList', entity: 'Transaction', columns: ['code', 'title'] },
        { id: 'bill', type: 'EntityList', entity: 'PlannedBill', columns: ['code', 'title'] },
      ],
    }),
    entities: ['Transaction', 'PlannedBill'],
  },
  // 二、单角色，但只有 `access: '*'` 通配 —— 应拦。
  // 一张空白 admin 通配授权对任何**具体**实体都不构成陈述，几乎每个应用都会声明一条、
  // 私有实体也包在里面。放行它就是把商店的 `Order`（顾客的购买）当成店主自己的账本。
  {
    id: '单角色 + 只有 access:* 通配',
    contract: contract({
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      entities: [entity('Order', '订单'), entity('DeliveryAddress', '收货地址')],
      views: [
        { id: 'o', type: 'EntityList', entity: 'Order', columns: ['code', 'title'] },
        { id: 'a', type: 'EntityList', entity: 'DeliveryAddress', columns: ['code', 'title'] },
      ],
    }),
    entities: ['Order', 'DeliveryAddress'],
  },
  // 三、公开目录实体 —— 应强制有初始记录。
  // 法拍房那一次：`access:'*'` 的默认角色读得到一切，计划侧因此接受 `initial-data`，
  // 而运行时的 `isPublicCatalogEntity` 只看逐实体权限表（通配角色没有那张表），
  // 于是判「不是公开可读」，把真实房源全丢了，页面开在「找到 0 套标的」。
  {
    id: '公开目录实体（通配默认角色）',
    contract: contract({
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      entities: [entity('AuctionProperty', '法拍房源'), entity('Product', '商品')],
      views: [
        { id: 'ap', type: 'EntityList', entity: 'AuctionProperty', columns: ['code', 'title'] },
        { id: 'pr', type: 'EntityList', entity: 'Product', columns: ['code', 'title'] },
      ],
    }),
    entities: ['AuctionProperty', 'Product'],
  },
  // 四、后台工作队列：非公开角色读它并被授予它的迁移，且实体确实有一台状态机。
  // coffee 泳道那 15 条只有浏览器看得见的发现就出在这里 —— 计划侧的 `operatorManaged`
  // 豁免曾经从来没有到达运行时那一份。
  {
    id: '后台工作队列（员工角色驱动生命周期）',
    contract: contract({
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { label: '访客', entities: { TrialBooking: { read: false, create: true } } },
          advisor: {
            label: '顾问',
            entities: { TrialBooking: { read: true, update: true, transitions: true, actions: true } },
          },
        },
      },
      entities: [entity('TrialBooking', '试听预约', { fields: [LIFECYCLE_FIELD], stateField: 'state' })],
      views: [{ id: 'tb', type: 'KanbanBoard', entity: 'TrialBooking', stateField: 'state', columns: ['code', 'title'] }],
    }),
    entities: ['TrialBooking'],
  },
  // 五、单角色 + 逐实体点名，且实体名**命中私密词** —— 应放行。
  //
  // 这一类是这个文件缺掉的那一格，缺掉的代价就是它存在的理由第四次发作：
  // commit 49eb25e6 把「私有实体」判据从名字换成契约形状，只改了计划侧
  // （`contractDeclaresRecordSubject`），运行时 `seedableAsSoleOwnerRecord` 照旧
  // `!strictlyPrivateEntity(...)`，于是个人记账本的 `Account · 账户` 计划放行、运行时拒绝。
  // 上面四类样本里没有一个实体名命中 `STRICTLY_PRIVATE_ENTITY`，所以这条漂移
  // **恰好落在样本集的盲区里**：两侧的 `strictlyPrivateEntity` 对 Transaction / Order /
  // AuctionProperty / TrialBooking 给的答案本来就相同，那一项差异在样本上永远不显影。
  //
  // 阀门**开着**的那一侧：整份契约里没有第二个主体，`Account` 不指向任何人，
  // 没有联系方式也没有凭证字段 —— 契约没说这行是谁的，就只能是这一位使用者自己的。
  {
    id: '单角色 + 私密词实体（契约未点名任何主体）',
    contract: contract({
      roles: {
        defaultRole: 'owner',
        roles: {
          owner: {
            label: '预算管理员',
            entities: {
              Account: { read: true, create: true, update: true, delete: true },
              Liability: { read: true, create: true, update: true, delete: true },
            },
          },
        },
      },
      entities: [entity('Account', '账户'), entity('Liability', '负债')],
      views: [
        { id: 'ac', type: 'EntityList', entity: 'Account', columns: ['code', 'title'] },
        { id: 'li', type: 'EntityList', entity: 'Liability', columns: ['code', 'title'] },
      ],
    }),
    entities: ['Account', 'Liability'],
  },
  // 六、同样的单角色 + 私密词实体，但契约**点名了那个人** —— 应拦。
  //
  // 与第五类配对，钉住方向而不只是一致：只要「统一」是靠把私密词一律放行达成的，
  // 这一类立刻红。两种点名方式各出一个命中私密词的实体：`MemberAccount · 成员账户` 有一条
  // 指向人的外向引用（这行是**关于**那个成员的），`ContactCard · 名片` 带着一个被 provider
  // 剥掉的联系方式字段。第三个实体 `Member · 成员` 是对照 —— 它自己不命中私密词，
  // 所以阀门对它不适用，两侧都按普通单人实体放行。
  {
    id: '单角色 + 私密词实体（契约点名了主体）',
    contract: contract({
      roles: {
        defaultRole: 'owner',
        roles: {
          owner: {
            label: '管家',
            entities: {
              Member: { read: true, create: true, update: true, delete: true },
              MemberAccount: { read: true, create: true, update: true, delete: true },
              ContactCard: { read: true, create: true, update: true, delete: true },
            },
          },
        },
      },
      entities: [
        entity('Member', '成员'),
        entity('MemberAccount', '成员账户', {
          fields: [{ name: 'member', label: '所属成员', type: 'relation' }],
        }),
        entity('ContactCard', '名片', { fields: [CONTACT_FIELD] }),
      ],
      views: [
        { id: 'me', type: 'EntityList', entity: 'Member', columns: ['code', 'title'] },
        { id: 'ma', type: 'EntityList', entity: 'MemberAccount', columns: ['code', 'title'] },
        { id: 'cc', type: 'EntityList', entity: 'ContactCard', columns: ['code', 'title'] },
      ],
      relationships: [
        { sourceEntity: 'MemberAccount', targetEntity: 'Member', sourceField: 'member', type: 'relation' },
      ],
    }),
    entities: ['Member', 'MemberAccount', 'ContactCard'],
  },
];

// 运行时侧没有导出「该不该播种」这个谓词，它只导出 `buildDemoFixtures`。所以就按真实
// 路径问：给这个实体写一条**只带 identity 值**的探针记录，看它活不活下来。
// 只带 identity 是为了把**记录级**丢弃（缺 `primaryField` 值）排除掉，剩下的就只有
// 实体级的分类判断 —— 也就是要比对的那一个答案。
function runtimeBlocks(plan, entityName) {
  const target = (plan.entities ?? []).find(item => item.name === entityName);
  const identity = target?.primaryField ?? 'code';
  const fixturePlan = {
    schemaVersion: 1,
    mode: 'demo',
    entities: [{
      entity: entityName,
      mode: 'initial-data',
      records: [{ [identity]: `probe-${entityName}` }],
    }],
  };
  const seeded = runtime.buildDemoFixtures(plan, undefined, fixturePlan) ?? [];
  return !seeded.some(fixture => fixture.entity === entityName);
}

function planBlocks(definition, entityName) {
  const target = definition.app.entities.find(item => item.name === entityName);
  return governance.providerBlocksDemoFixtures(definition, target);
}

test('计划侧与运行时对「该不该播种」逐个样本给出同一个答案', {
  skip: runtime ? false : '这个 Node 不做 TypeScript 类型擦除',
}, () => {
  const disagreements = [];
  for (const sample of SAMPLES) {
    const plan = compileDomainPlan(sample.contract);
    for (const entityName of sample.entities) {
      const fromPlan = planBlocks(sample.contract, entityName);
      const fromRuntime = runtimeBlocks(plan, entityName);
      if (fromPlan !== fromRuntime) {
        disagreements.push(
          `${sample.id} / ${entityName}: 计划侧 blocks=${fromPlan}，运行时 blocks=${fromRuntime}`,
        );
      }
    }
  }
  assert.deepEqual(
    disagreements,
    [],
    `两侧对同一个 (契约, 实体) 给出了不同答案，计划会写记录而运行时不播种：\n${disagreements.join('\n')}`,
  );
});

// 上面那条只证明两侧**一致**，一致到「两边都拦」也算一致 —— 而两边都拦会把一个公开目录
// 静默清空，那正是这条语义最初存在的理由。所以把每类样本各自应有的方向也钉住，
// 否则「统一」可以靠把答案一律改成 `true` 来达成。反过来，第六类钉住的是另一个方向：
// 也不许靠把私密词一律改成 `false` 来达成一致。
test('一致之外，每类已知样本各自的方向也要对', {
  skip: runtime ? false : '这个 Node 不做 TypeScript 类型擦除',
}, () => {
  const answer = sample => {
    const plan = compileDomainPlan(sample.contract);
    return Object.fromEntries(sample.entities.map(name => [name, runtimeBlocks(plan, name)]));
  };

  const [
    soleOwner,
    blanketOnly,
    publicDirectory,
    backOffice,
    privateWordUnnamed,
    privateWordNamed,
  ] = SAMPLES.map(answer);

  // 单角色且逐实体点名：没有第二方，这些行就是这一位使用者自己的，应放行。
  assert.deepEqual(soleOwner, { Transaction: false, PlannedBill: false });
  // 只有通配：一条空白 admin 对具体实体什么也没说，顾客的订单与住址仍然不许伪造。
  assert.deepEqual(blanketOnly, { Order: true, DeliveryAddress: true });
  // 公开目录：产品对陌生人开着，没有记录就是一个空目录。
  assert.deepEqual(publicDirectory, { AuctionProperty: false, Product: false });
  // 后台队列：非公开角色驱动它的生命周期，没有行就没有任何迁移可以被走一遍。
  assert.deepEqual(backOffice, { TrialBooking: false });
  // 私密词但契约没点名任何主体：个人记账本自己的资产账户，与形状相同的兄弟实体同进同出。
  assert.deepEqual(privateWordUnnamed, { Account: false, Liability: false });
  // 私密词且契约点了名：`MemberAccount` 指向那个成员、`ContactCard` 带着识别他的联系方式 ——
  // 两种点名方式都必须继续挡，不管契约只声明了一个角色。
  //
  // `Member · 成员` 自己**不**命中 `STRICTLY_PRIVATE_ENTITY`（词表里没有 member / 成员），
  // 所以这条阀门对它根本不适用，它按普通单人实体放行 —— 这正是要钉住的边界：
  // 这条修法只在私密词命中时改变答案，对没命中的实体一个字都没碰。
  assert.deepEqual(privateWordNamed, { Member: false, MemberAccount: true, ContactCard: true });
});
