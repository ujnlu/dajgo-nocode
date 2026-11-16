import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewProblems, reviewShards } from '../scripts/fixtures.mjs';

// 一份小区车辆 PRD 明写「允许相同车牌存在多条登记，并在查询结果里集中展示」。种子校验拒绝
// 重复标识,于是载荷凭空发明了一个 `registrationId` 当主键,交付出去的产品把「등록 ID」——
// 一个内部登记号——印在每一行的标题位上。验收读到的是「向用户暴露内部登记标识」。
//
// 领域自己有话说,而契约里没有地方让它说。这条键就是那个地方。
const contract = (extra = {}) => ({
  entities: [
    {
      name: 'Vehicle',
      fields: [
        { name: 'plateNumber', label: '차량 번호', type: 'text', required: true },
        { name: 'residentName', label: '입주민명', type: 'text' },
      ],
    },
    ...(extra.pointedAt
      ? [{ name: 'Ticket', fields: [{ name: 'vehicle', label: '차량', type: 'relation', relationEntity: 'Vehicle' }] }]
      : []),
  ],
});

const twoPlates = {
  fixtures: {
    entities: [{
      entity: 'Vehicle',
      identityField: 'plateNumber',
      records: [
        { plateNumber: '12가3456', residentName: '김*준' },
        { plateNumber: '12가3456', residentName: '정*훈' },
      ],
    }],
  },
};

const request = (identityRepeats) => ({
  entities: [{ entity: 'Vehicle', identityField: 'plateNumber', ...(identityRepeats ? { identityRepeats: true } : {}) }],
});

test('a repeated identity is a defect unless the domain says the business repeats it', () => {
  const refused = reviewProblems(twoPlates, request(false), contract());
  assert.equal(refused.length, 1);
  assert.match(refused[0], /repeats the identity/u);

  // 声明之后,同一份记录通过。
  assert.deepEqual(reviewProblems(twoPlates, request(true), contract()), []);
});

test('a relation pointing at the entity keeps the refusal once a seeded row references the shared identity, and says which field points', () => {
  // 关系值在这个仓库里到处都是目标记录的**标识字符串**:分片合并按它重新连线,
  // `demo-fixtures.ts` 的 `fixturesByIdentity` 按它解析覆盖链接。两条同名记录在那张表里
  // 会塌成一条 —— 但只在**真的有一条关系值指向那个重复的标识**时。
  const referenced = {
    fixtures: { entities: [
      ...twoPlates.fixtures.entities,
      { entity: 'Ticket', identityField: 'vehicle', records: [{ vehicle: '12가3456' }] },
    ] },
  };
  const pointedRequest = { entities: [...request(true).entities, { entity: 'Ticket', identityField: 'vehicle', identityRepeats: true }] };
  const problems = reviewProblems(referenced, pointedRequest, contract({ pointedAt: true }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Ticket\.vehicle/u, '要说清是哪个字段指着它');
  assert.match(problems[0], /primaryFieldRepeats/u, '要说清声明为什么没被采纳');
  assert.match(problems[0], /a seeded record references "12가3456"/u, '要说清是哪条引用让它歧义');
});

test('a relation pointing at the entity does not by itself forbid the repeat the domain declared', () => {
  // 一份允许重复车牌的安保台账让 `SearchLog.vehicle` 指向 `Vehicle`,种子里的检索记录只指向
  // 不重复的车牌 —— 原先这里一律拒绝,整份审校交不回去。被指着不是歧义,指向重复的标识才是。
  assert.deepEqual(reviewProblems(twoPlates, request(true), contract({ pointedAt: true })), []);
});

test('an empty identity is still an empty identity', () => {
  const blank = {
    fixtures: { entities: [{ entity: 'Vehicle', identityField: 'plateNumber', records: [{ plateNumber: '  ' }] }] },
  };
  assert.match(reviewProblems(blank, request(true), contract())[0], /has no `plateNumber`/u);
});

test('the review shard carries the rule it is reviewed against', () => {
  const shard = shardOf(true);
  assert.equal(shard.identityRepeats, true);
  assert.match(shard.note, /may share one/u, '审校方要读到这一列可以重');
  assert.doesNotMatch(shard.note, /two records may not share one/u);

  const strict = shardOf(false);
  assert.equal(strict.identityRepeats, undefined);
  assert.match(strict.note, /two records may not share one/u);
});

function shardOf(identityRepeats) {
  const plan = {
    fixtures: { entities: [{
      entity: 'Vehicle',
      identityField: 'plateNumber',
      ...(identityRepeats ? { identityRepeats: true } : {}),
      mode: 'initial-data',
      records: twoPlates.fixtures.entities[0].records,
    }] },
  };
  return reviewShards(plan, contract())[0];
}

// `X repeats one record` 挡住 `--apply` 时，账目要摊开而不是让人再写一遍探针。
//
// 这条拒绝官方给的修法是「vary what the record is about」，而记录数是 `recordCountFor` 的
// `Math.max(状态覆盖, seedFloorFor(...))` 决定的：供给算出的诚实答案只能往上抬、抬不下来，
// 所以评审里改多少遍值,行数都不动。一次 HR 运行为它付了四轮 review→改→apply、跨三次
// redomain,每轮拿回来的都是同样的行数。
test('repeats one record 被拒时,算出这一行数字是怎么来的', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { repeatSupplyLedger } = await import('../scripts/fixtures.mjs');
  // `scratchDir`,不是 `mkdtemp` —— `scratch-hygiene.test.mjs` 扫的就是这个,自己开的临时
  // 目录会留在 /tmp 里。
  const { scratchDir } = await import('./paths.mjs');

  const root = await scratchDir('nocode-ledger-');
  const app = path.join(root, 'generated-app');
  await mkdir(path.join(app, 'industry'), { recursive: true });
  await writeFile(path.join(app, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'Department',
        label: '部门',
        primaryField: 'name',
        fields: [
          { name: 'name', label: '部门名称', type: 'text' },
          { name: 'contactEmail', label: '联系邮箱', type: 'email', required: true },
          { name: 'code', label: '部门编码', type: 'text' },
          { name: 'status', label: '状态', type: 'status', options: ['启用', '停用'] },
          { name: 'parent', label: '上级部门', type: 'relation', relationEntity: 'Department' },
        ],
      }],
      views: [],
    },
  }));
  await writeFile(path.join(app, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Department',
      identityField: 'name',
      stateField: 'status',
      expectedStates: ['启用', '停用'],
      mode: 'initial-data',
      records: [
        { name: '行政部', code: 'DEPT-01', status: '启用' },
        { name: '采购部', code: 'DEPT-01', status: '启用' },
      ],
    }],
  }));

  const ledger = await repeatSupplyLedger(
    root,
    'FIXTURE_PLAN_INVALID: Department repeats one record: name 行政部 and 采购部 differ in nothing else',
  );

  // 真实证据:拒绝消息点名的那两行,逐列比出来 —— 不重算任何东西。
  assert.deepEqual(ledger.identical.rows, ['行政部', '采购部']);
  assert.deepEqual(ledger.identical.sameOn.map(item => item.column), ['code', 'status']);
  assert.deepEqual(ledger.identical.differOn, []);

  // 重算的那半:每个字段各自能给几个不同值,以及为什么给不出。
  const byField = new Map(ledger.byField.map(item => [item.field, item]));
  // provider 入库时丢掉 email,所以它区分不了任何两行 —— 这是 0,不是 1。
  assert.equal(byField.get('contactEmail').distinct, 0);
  // 固定选项和关系各自说明自己为什么不是「行数」的答案。
  assert.equal(byField.get('status').distinct, 2);
  assert.equal(byField.get('parent').distinct, null);
  assert.match(byField.get('parent').why, /关系指向 Department/u);
  // 标识列不在账目里 —— 它正是那条拒绝说「只有它不一样」的列。
  assert.equal(byField.has('name'), false);

  assert.equal(ledger.records, 2);
  assert.equal(ledger.statesToCover, 2);
  // 评审改不动行数这句话必须在,它是这份账目存在的理由。
  assert.match(ledger.why, /评审改不动它/u);
  assert.match(ledger.probeNote, /identical/u);

  // 别的拒绝不触发它。
  assert.equal(await repeatSupplyLedger(root, 'FIXTURES_INVALID: coverage missing'), null);
});

// 撞车的是哪两行，只能从计划里按 tuple 复算 —— 不能拿消息里的名字去回查行。
//
// 消息点的是两个主字段值,而声明了 `primaryFieldRepeats` 的实体上同名行有很多条:按名字取到
// 的第一条同名行往往不是撞车的那条,逐列比出来的 `differOn` 于是非空,读的人据此得出「校验器
// 忽略日期」这类错结论。实测一次:会话据它推了七分钟错理论,再用「给每个源文件补序号」的散弹
// 修法蒙对。校验器用的是整条记录去掉主字段的全量 tuple(`stableValue` 只排键,日期在内),并在
// 第一次撞车处 break —— 复算走同一条路,`differOn` 空掉才是这段该说的话。
test('同名重复时,撞车的那两行按 tuple 复算,不按名字回查', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { repeatSupplyLedger } = await import('../scripts/fixtures.mjs');
  const { scratchDir } = await import('./paths.mjs');

  const root = await scratchDir('nocode-ledger-repeats-');
  const app = path.join(root, 'generated-app');
  await mkdir(path.join(app, 'industry'), { recursive: true });
  await writeFile(path.join(app, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'PurchaseRecord',
        label: '费用流水',
        primaryField: 'name',
        primaryFieldRepeats: true,
        fields: [
          { name: 'name', label: '名称', type: 'text' },
          { name: 'purchaseDate', label: '购买日期', type: 'date' },
          { name: 'amount', label: '小计', type: 'currency' },
        ],
      }],
      views: [],
    },
  }));
  await writeFile(path.join(app, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'PurchaseRecord',
      identityField: 'name',
      mode: 'initial-data',
      records: [
        // 第 0 行与第 2 行同名,别的列全不同 —— 按名字回查会取到这一行。
        { name: '苏打水', purchaseDate: '2025-05-22', amount: '54' },
        { name: '气泡水', purchaseDate: '2025-06-02', amount: '30' },
        // 真正撞车的是第 2 与第 3 行:名字不同,别的列一模一样。
        { name: '苏打水', purchaseDate: '2025-07-01', amount: '12' },
        { name: '柠檬水', purchaseDate: '2025-07-01', amount: '12' },
      ],
    }],
  }));

  const detail = 'FIXTURE_PLAN_INVALID: PurchaseRecord repeats one record: '
    + 'name 苏打水 and 柠檬水 differ in nothing else';
  const ledger = await repeatSupplyLedger(root, detail);

  // 行号是这条断言的全部:老实现拿的是第 0 行。
  assert.deepEqual(ledger.identical.at, [2, 3]);
  assert.deepEqual(ledger.identical.rows, ['苏打水', '柠檬水']);
  // 逐列比完没有一列不同 —— 这正是校验器拒绝的理由。老实现在这里给
  // `['purchaseDate', 'amount']`,也就是「日期被忽略了」那个错结论的来源。
  assert.deepEqual(ledger.identical.differOn, []);
  assert.deepEqual(ledger.identical.sameOn.map(item => item.column), ['purchaseDate', 'amount']);
  // 消息点的名字和复算的对得上,就不必多说一句。
  assert.equal('messageNamed' in ledger.identical, false);

  // 计划在拒绝之后改过时,消息点的名字会和复算的对不上 —— 说出来,而不是安静地报另一对。
  const stale = await repeatSupplyLedger(
    root,
    'FIXTURE_PLAN_INVALID: PurchaseRecord repeats one record: name 气泡水 and 苏打水 differ in nothing else',
  );
  assert.deepEqual(stale.identical.rows, ['苏打水', '柠檬水']);
  assert.deepEqual(stale.identical.messageNamed, ['气泡水', '苏打水']);
  assert.match(stale.identical.why, /计划在这条拒绝之后改过/u);
});
