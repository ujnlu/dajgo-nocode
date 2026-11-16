import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Three places in this pipeline answer "may the default role read this entity", and for
// one shape of contract they used to disagree.
//
// `forge derive` writes a single `admin` role with `access: '*'` and makes it the default
// whenever the request declared no roles -- which a request for a public-facing product
// usually does not. `publiclyReadableEntityNames` reads that as "every entity is public"
// and lets `forge fixtures --apply` author `initial-data`; `permissionFor` reads it the
// same way and serves those entities to anonymous visitors. `isPublicCatalogEntity`, the
// one the server seeds from, read only the per-entity permission map -- which a blanket
// role does not have -- and so classified every entity of a ToC product as not publicly
// readable and dropped every authored record at boot.
//
// A delivered 法拍房 site opened on `找到 0 套标的` over a fixture plan holding real
// listings. Nothing caught it: every gate reads the plan file, and the plan file was
// correct. The disagreement was the whole defect, so it is the invariant under test.

const read = relative => readFile(new URL(relative, import.meta.url), 'utf8');

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';

const fixtures = await import(`${ADAPTER}demo-fixtures.ts`).catch(() => null);

// A ToC contract in the shape `forge derive` writes when the request names no roles.
function derivedToCPlan(roleDefinition) {
  return {
    audience: 'toc',
    authorization: { defaultRole: 'admin', localDemoRole: 'admin', accessPolicy: 'closed' },
    policies: [{ kind: 'role', id: 'admin', definition: roleDefinition }],
    entities: [{
      name: 'AuctionProperty',
      label: '法拍房源',
      primaryField: 'caseNumber',
      fields: [
        { name: 'caseNumber', label: '标的编号', logicalType: 'text', sourceType: 'text' },
        { name: 'community', label: '小区', logicalType: 'text', sourceType: 'text' },
      ],
    }],
  };
}

const AUTHORED = {
  entities: [{
    entity: 'AuctionProperty',
    mode: 'initial-data',
    records: [
      { caseNumber: '(2026)京0108执1234号', community: '中关村1号院' },
      { caseNumber: '(2026)京0108执1235号', community: '万柳书院' },
    ],
  }],
};

test('a ToC catalogue whose default role holds blanket access seeds its authored records', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const seeded = fixtures.buildDemoFixtures(
    derivedToCPlan({ access: '*', label: '管理员' }),
    undefined,
    AUTHORED,
  );

  assert.equal(seeded.length, 2, 'both authored listings reach the database');
  assert.deepEqual(
    seeded.map(fixture => fixture.data.caseNumber),
    ['(2026)京0108执1234号', '(2026)京0108执1235号'],
  );
});

test('the per-entity spelling of the same permission still seeds', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const seeded = fixtures.buildDemoFixtures(
    derivedToCPlan({ label: '管理员', entities: { AuctionProperty: { read: true } } }),
    undefined,
    AUTHORED,
  );

  assert.equal(seeded.length, 2);
});

// The guard this sits next to, unchanged: a ToC product does not open holding invented
// personal data, however wide the default role's access is.
test('blanket access does not seed a private entity into a ToC product', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const plan = derivedToCPlan({ access: '*', label: '管理员' });
  plan.entities[0] = { ...plan.entities[0], name: 'ConsultLead', label: '咨询线索', primaryField: 'name' };

  const seeded = fixtures.buildDemoFixtures(plan, undefined, {
    entities: [{
      entity: 'ConsultLead',
      mode: 'initial-data',
      records: [{ name: '张先生' }, { name: '李女士' }],
    }],
  });

  assert.deepEqual(seeded, [], 'a lead is submitted, never seeded');
});

test('an entity the default role cannot read is still not a public catalogue', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const seeded = fixtures.buildDemoFixtures(
    derivedToCPlan({ label: '管理员', entities: {} }),
    undefined,
    AUTHORED,
  );

  assert.deepEqual(seeded, [], 'no permission anywhere means no public seed');
});

// The other half of the same failure: the seeder is allowed to drop records, and doing
// it in silence is what let an empty product past every gate.
test('a dropped entity is named in the log rather than vanishing', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const said = [];
  const warn = console.warn;
  console.warn = message => said.push(String(message));
  try {
    fixtures.warnAboutDroppedRecords(
      {
        entities: [
          { entity: 'AuctionProperty', mode: 'initial-data', records: [{}, {}, {}] },
          { entity: 'DiligenceReport', mode: 'initial-data', records: [{}, {}] },
          { entity: 'ConsultLead', mode: 'empty-state', records: [] },
        ],
      },
      [{ entity: 'DiligenceReport' }],
      'industry/fixture-plan.json',
    );
  } finally {
    console.warn = warn;
  }

  assert.equal(said.length, 1);
  assert.match(said[0], /AuctionProperty \(3\)/u, 'the entity and how many records it lost');
  assert.doesNotMatch(said[0], /DiligenceReport/u, 'an entity that seeded is not a problem');
  assert.doesNotMatch(said[0], /ConsultLead/u, 'empty-state is an authored answer, not a drop');
  assert.match(said[0], /industry\/fixture-plan\.json/u, 'the file the records came from');
  assert.match(said[0], /primaryField/u, 'and the reasons a record gets dropped');
});

test('a plan that seeds everything it declared says nothing', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const said = [];
  const warn = console.warn;
  console.warn = message => said.push(String(message));
  try {
    fixtures.warnAboutDroppedRecords(
      { entities: [{ entity: 'AuctionProperty', mode: 'initial-data', records: [{}] }] },
      [{ entity: 'AuctionProperty' }],
      'industry/fixture-plan.json',
    );
  } finally {
    console.warn = warn;
  }

  assert.deepEqual(said, []);
});

// The behavioural tests above skip on a Node without type stripping, and the invariant
// they protect is worth asserting on every Node: all three readers of a role definition
// answer `access: '*'` before they look for a per-entity map.
test('every reader of a role definition knows what blanket access means', async () => {
  const sources = {
    'demo-fixtures.ts — isPublicCatalogEntity, what the server seeds from':
      await read(`${ADAPTER}demo-fixtures.ts`),
    'repository.ts — permissionFor, what the API serves from':
      await read(`${ADAPTER}repository.ts`),
    'generation-governance.mjs — publiclyReadableEntityNames, what the plan validator accepts from':
      await read('../packages/shared/scripts/generation-governance.mjs'),
  };

  for (const [where, source] of Object.entries(sources)) {
    assert.match(
      source,
      /access === '\*'/u,
      `${where} decides read permission and must answer \`access: '*'\``,
    );
  }
});

// ---------------------------------------------------------------------------
// 第四处分歧：后台工作队列。
//
// `generation-governance.mjs` 的 `providerBlocksDemoFixtures` 里有一条 `operatorManaged`
// 豁免 —— 一个员工角色读它并驱动它的生命周期，那这些行是这门生意自己的工作队列，
// 不是某位访客的档案。那条豁免加在了计划侧，从来没有到达运行时这一份，于是三条规则
// 互相顶牛，没有任何一种 mode 能同时满足：
//
//   fixtureModeConstraint  -> initial-data（非公开角色读它且被授予迁移）
//   demo-fixtures.ts       -> 名字里有「订单」，整个实体丢掉
//   fixtureProblems        -> 既然 modeRequired 是 initial-data，就不许标 empty-state
//
// 实测代价：一条咖啡品牌泳道，静态门 16 pass / 2 warn / 0 fail，浏览器 15 条发现，
// 全部落在这两个实体的三个页面上，且每一条读起来都像渲染器缺陷。
function consoleToCPlan({ transitions = true, machine = true, entity = 'Order', label = '订单' } = {}) {
  return {
    audience: 'toc',
    authentication: { enabled: true, loginRequired: false, providers: ['email'] },
    authorization: { defaultRole: 'admin', localDemoRole: 'admin', accessPolicy: 'closed' },
    policies: [
      { kind: 'role', id: 'admin', definition: { access: '*', label: '运营管理员' } },
      {
        kind: 'role',
        id: 'storeManager',
        definition: { label: '门店店长', entities: { [entity]: { read: true, update: true, transitions } } },
      },
    ],
    ...(machine
      ? { stateMachines: [{ entity, field: 'state', id: `${entity}.state`, states: [{ value: '待付款' }, { value: '已付款' }] }] }
      : {}),
    entities: [{
      name: entity,
      label,
      primaryField: 'orderNo',
      fields: [
        { name: 'orderNo', label: '订单号', logicalType: 'text', sourceType: 'text' },
        { name: 'state', label: '订单状态', logicalType: 'text', sourceType: 'text' },
      ],
    }],
  };
}

const ORDERS = {
  entities: [{
    entity: 'Order',
    mode: 'initial-data',
    records: [{ orderNo: 'ORD-0001', state: '待付款' }, { orderNo: 'ORD-0002', state: '已付款' }],
  }],
};

test('一个员工驱动生命周期的后台队列，在 toC 产品里也照样播种', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const plan = consoleToCPlan();
  assert.equal(fixtures.isOperatorManagedEntity(plan, 'Order', '订单'), true);
  const seeded = fixtures.buildDemoFixtures(plan, undefined, ORDERS);
  assert.equal(seeded.length, 2, '计划声明了两条订单，播种器必须留下两条');
});

// 变异检验三例：豁免的每一个合取项各拆一次，检查都必须变回「丢弃」。
// 一个在放宽输入上仍然报同一答案的豁免，等于没有条件。
test('没有状态机时豁免不成立 —— `transitions: true` 之下无机器就什么都没授予', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const plan = consoleToCPlan({ machine: false });
  assert.equal(fixtures.isOperatorManagedEntity(plan, 'Order', '订单'), false);
  assert.equal(fixtures.buildDemoFixtures(plan, undefined, ORDERS).length, 0);
});

test('只读不驱动生命周期的角色不构成后台队列', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  const plan = consoleToCPlan({ transitions: false });
  assert.equal(fixtures.isOperatorManagedEntity(plan, 'Order', '订单'), false);
  assert.equal(fixtures.buildDemoFixtures(plan, undefined, ORDERS).length, 0);
});

test('「一个人自己的档案」压过后台队列豁免，与计划侧同序', {
  skip: fixtures ? false : 'this Node does not strip TypeScript types',
}, () => {
  // 同样的形状，只把实体换成患者：员工也读它、也驱动它的状态，但记录的主体是那个人。
  const plan = consoleToCPlan({ entity: 'Order', label: '患者随访' });
  assert.equal(fixtures.isOperatorManagedEntity(plan, 'Order', '患者随访'), false);
  assert.equal(fixtures.buildDemoFixtures(plan, undefined, ORDERS).length, 0);
});

test('运行时的后台队列判据与计划侧 `operatorManagedEntityNames` 问的是同三个问题', async () => {
  const governance = await read('../packages/shared/scripts/generation-governance.mjs');
  const runtime = await read(`${ADAPTER}demo-fixtures.ts`);
  // 计划侧那三条：读权限、transitions/actions、以及实体确实声明了迁移。
  assert.match(governance, /permission\?\.transitions !== true && permission\?\.actions !== true/u);
  assert.match(governance, /if \(!declaresTransitions\(entitiesByName\.get\(entityName\)\)\) continue;/u);
  // 运行时必须问同样三条，否则这条豁免会以另一种方式再漂移一次。
  assert.match(runtime, /permission\.transitions === true \|\| permission\.actions === true/u);
  assert.match(runtime, /machines\.some\(machine => machine\?\.entity === entityName\)/u);
  assert.match(runtime, /if \(strictlyPrivateEntity\(entityName, entityLabel\)\) return false;/u);

  // 「一个人自己的档案」这一条现在是两边共有的一个具名函数，而不是两处各写一遍的正则调用。
  // 断言它们**一字不差**，而不是断言某一行长什么样：上一版把运行时那一行钉死成
  // `STRICTLY_PRIVATE_ENTITY.test(\`${entityName} ${entityLabel}\`)`，于是把这条规则提取成
  // 函数（两边同时提取、判据不变）时，测试报的是「漂移了」，而实际发生的恰好相反。
  const bodyOf = source => {
    const at = source.indexOf('function strictlyPrivateEntity');
    assert.notEqual(at, -1, 'both copies must define strictlyPrivateEntity');
    return source.slice(at, source.indexOf('\n}\n', at))
      .replace(/: string/gu, '')
      .replace(/\s+/gu, ' ');
  };
  assert.equal(bodyOf(runtime), bodyOf(governance),
    '两份 strictlyPrivateEntity 必须逐字相同，否则这条豁免会以另一种方式再漂移一次');
});
