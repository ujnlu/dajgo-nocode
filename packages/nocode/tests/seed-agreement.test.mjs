// 计划说有记录、运行时不播种 —— 这一整类缺陷此前只有浏览器看得见。
//
// 这些测试用的是**真的那个播种器**：`assets/manus-web-dev/ProviderAdapters/local-sqlite`
// 里那份 `demo-fixtures.ts`，也就是每个生成应用带在身上、启动时真的会跑的那一份。
// 抄一段正则进 fixture 里也能让今天的断言变绿，然后在上游第一次改动时开始漂移 ——
// 而这个模块存在的理由，恰恰就是两份判据漂移过一次。
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  blockedByEntityName, entitiesClaimingRecords, providerDroppedEntities, seedAgreement,
} from '../scripts/lib/seed-agreement.mjs';
import { seedAgreementGate } from '../scripts/verify.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SEEDER = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts');

// 播种器和它同目录的依赖一起复制。
//
// 这里原先只 copy 了 `demo-fixtures.ts` 一个文件,于是那份文件**事实上不能 import 同目录的
// 任何东西** —— 而真实的生成应用里 `workflow-values.ts` / `account-sign-in.ts` /
// `actor-subject.ts` 都在它旁边(实测 round-1 的产物,四个文件齐全)。那不是一条真实约束,
// 是这个夹具的简化;它把「播种器能不能复用运行时的判据」这个问题挡在了门外。
const SEEDER_DEPENDENCIES = ['workflow-values.ts', 'account-sign-in.ts', 'actor-subject.ts'];

async function copySeeder(root) {
  const from = path.dirname(REAL_SEEDER);
  const to = path.join(root, 'server/manus-domain');
  await copyFile(REAL_SEEDER, path.join(to, 'demo-fixtures.ts'));
  for (const name of SEEDER_DEPENDENCIES) {
    await copyFile(path.join(from, name), path.join(to, name)).catch(() => {});
  }
}

// 一个 toC 产品加两个实体：一个是公开目录（咖啡豆），一个是交易记录（订单）。
// `demo-fixtures.ts` 对后者的拒绝是刻意的 —— 一个品牌站不该开局持有别人下的单。
function domainPlan({ audience = 'toc' } = {}) {
  return {
    schemaVersion: 1,
    audience,
    authorization: { defaultRole: 'admin' },
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    entities: [
      {
        name: 'CoffeeBean',
        label: '咖啡豆',
        primaryField: 'name',
        fields: [
          { name: 'name', label: '名称', sourceType: 'text', logicalType: 'text', nullable: false },
          { name: 'origin', label: '产地', sourceType: 'text', logicalType: 'text', nullable: true },
        ],
      },
      {
        name: 'Order',
        label: '订单',
        primaryField: 'orderNo',
        fields: [
          { name: 'orderNo', label: '订单号', sourceType: 'text', logicalType: 'text', nullable: false },
          { name: 'amount', label: '金额', sourceType: 'integer', logicalType: 'integer', nullable: true },
        ],
      },
    ],
  };
}

const fixturePlan = entries => ({ schemaVersion: 1, mode: 'demo', entities: entries });

async function appWith({ plan, fixtures }) {
  const root = await scratchDir('seed-agreement-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  // 生成应用自己就是 `"type": "module"`；少了它，Node 会把 `.ts` 当 CommonJS 读，
  // 类型擦除还没轮到就先在 `export` 上炸掉 —— 检查会判 blocked，而不是悄悄通过。
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'probe', type: 'module' }));
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(plan));
  if (fixtures) await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(fixtures));
  // 应用自带的那一份，从真源拷来 —— 这也是生成器自己做的事。
  await copySeeder(root);
  await writeFile(
    path.join(root, 'server/manus-domain/types.ts'),
    'export type DomainPlan = unknown;\nexport type DomainField = unknown;\n',
  );
  return root;
}

test('声明了记录才算数：empty-state 与零记录的条目不是分歧', () => {
  assert.deepEqual(
    entitiesClaimingRecords(fixturePlan([
      { entity: 'A', mode: 'initial-data', records: [{}, {}] },
      { entity: 'B', mode: 'empty-state', records: [] },
      { entity: 'C', mode: 'initial-data', records: [] },
      { entity: 'D', mode: 'demo', records: [{}] },
    ])),
    [{ entity: 'A', records: 2 }, { entity: 'D', records: 1 }],
  );
});

test('一个 toC 产品的订单：计划写了记录，运行时一条都不播种', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }, { orderNo: 'ORD-2' }] },
    ]),
  });
  const report = await seedAgreement(root);
  assert.equal(report.status, 'disagrees');
  assert.deepEqual(report.dropped, [
    { entity: 'Order', records: 2, identityField: 'orderNo', cause: 'entity' },
  ]);
  await rm(root, { recursive: true, force: true });
});

// 变异检验：同一份计划、同一个播种器，只把 audience 从 toc 改成 tob，检查必须变绿。
// 一个在两种输入上都报同一个答案的检查，什么都没有检查。
test('同一份计划在 toB 产品里不再是分歧 —— 拒绝规则本身就只对 toC 成立', async () => {
  const root = await appWith({
    plan: domainPlan({ audience: 'tob' }),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
    ]),
  });
  const report = await seedAgreement(root);
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.dropped, []);
  await rm(root, { recursive: true, force: true });
});

test('计划标成 empty-state 之后，同一个产品不再有分歧', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
      { entity: 'Order', mode: 'empty-state', reason: '本地 provider 不播种交易记录', records: [] },
    ]),
  });
  assert.equal((await seedAgreement(root)).status, 'ok');
  await rm(root, { recursive: true, force: true });
});

// 反事实探针是 fixtures 侧用的那一条路：记录还没写的时候问同一个播种器。
// 它必须和事后核对给出同一个答案，否则前移的修法和后置的门会互相打架。
test('反事实探针与事后核对指认同一批实体', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
    ]),
  });
  const after = await seedAgreement(root);
  const before = await providerDroppedEntities(root, [
    { entity: 'CoffeeBean', identityField: 'name' },
    { entity: 'Order', identityField: 'orderNo' },
  ]);
  assert.equal(before.status, 'ok');
  assert.deepEqual([...before.dropped], after.dropped.map(row => row.entity));
  await rm(root, { recursive: true, force: true });
});

// 缺证据判 blocked，不判 ok。`buildDemoFixtures` 见到任何一条 `pending` 就整份放弃计划、
// 改走 bootstrap 种子 —— 那时它的返回值回答的不是「这份计划会怎样」，读成通过就是
// 拿一次没做过的检查当证据。
test('计划里还有 pending 条目时判 blocked，而不是通过', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'pending' },
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
    ]),
  });
  const report = await seedAgreement(root);
  assert.equal(report.status, 'blocked');
  assert.match(report.why, /pending/u);
  await rm(root, { recursive: true, force: true });
});

test('装载不了播种器时判 blocked', async () => {
  const root = await scratchDir('seed-agreement-bare-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(domainPlan()));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(fixturePlan([
    { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
  ])));
  const report = await seedAgreement(root);
  assert.equal(report.status, 'blocked');
  await rm(root, { recursive: true, force: true });
});

// 入口测试。检查器对了而门没接上，是这个仓库栽过的形状（`contractDefects` 第一次
// 命中时抛 ReferenceError）。所以断言的是 `verify` 真正放进 `results` 的那一行。
test('verify 的 seeding 门把分歧报成 fail，并说出该改什么', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
    ]),
  });
  const gate = await seedAgreementGate(root);
  assert.equal(gate.gate, 'seeding');
  assert.equal(gate.status, 'fail');
  assert.equal(gate.problems.length, 1);
  assert.match(gate.problems[0], /Order/u);
  assert.match(gate.problems[0], /empty-state/u);
  await rm(root, { recursive: true, force: true });
});

// 三种成因要求的修法互不相通：一个说重新 derive，一个说补记录的值，一个说改合同。
// 上一版对每一条都只印实体级那一种，于是一份 tob 产品上的 7 个记录级丢弃被读成了
// 「让 `isOperatorManagedEntity` 认它」—— 那个分支在 tob 上根本到不了，诊断因此
// 花了 5 分半读生成应用的服务端源码。这些断言钉的是分辨本身。
function planWithout(primaryField) {
  return {
    schemaVersion: 1,
    audience: 'tob',
    authorization: { defaultRole: 'admin' },
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    entities: [{
      name: 'RoutineItem',
      label: '训练项目',
      primaryField,
      fields: [
        { name: 'day', label: '训练日', sourceType: 'text', logicalType: 'text', nullable: true },
        { name: 'sets', label: '组数', sourceType: 'integer', logicalType: 'integer', nullable: true },
      ],
    }],
  };
}

test('计划给的 identity 不是声明字段：成因判 identity，并指回 payload 的 primaryField', async () => {
  // `primaryField ?? 'id'` 留下的正是这个形状 —— `id` 不是声明字段，
  // 所以没有任何一条记录可能带上它，整个实体一条都播不下去。
  const root = await appWith({
    plan: planWithout('id'),
    fixtures: fixturePlan([
      { entity: 'RoutineItem', mode: 'initial-data', identityField: 'sets', records: [{ day: '周一', sets: 4 }] },
    ]),
  });
  const report = await seedAgreement(root);
  assert.equal(report.dropped[0].cause, 'identity');
  const gate = await seedAgreementGate(root);
  assert.match(gate.problems[0], /primaryField/u);
  assert.match(gate.problems[0], /derive/u);
  // 实体级那一套修法不该出现在这里 —— 它对这条成因是错的建议。
  assert.doesNotMatch(gate.problems[0], /isOperatorManagedEntity/u);
  await rm(root, { recursive: true, force: true });
});

test('identity 是声明字段但记录里没值：成因判记录级，不需要重新 scaffold', async () => {
  const root = await appWith({
    plan: planWithout('day'),
    fixtures: fixturePlan([
      { entity: 'RoutineItem', mode: 'initial-data', identityField: 'day', records: [{ sets: 4 }] },
    ]),
  });
  const report = await seedAgreement(root);
  assert.equal(report.dropped[0].cause, 'record');
  const gate = await seedAgreementGate(root);
  assert.match(gate.problems[0], /--review/u);
  assert.doesNotMatch(gate.problems[0], /isOperatorManagedEntity/u);
  await rm(root, { recursive: true, force: true });
});

test('实体级丢弃仍然印实体级的修法', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'Order', mode: 'initial-data', records: [{ orderNo: 'ORD-1' }] },
    ]),
  });
  const gate = await seedAgreementGate(root);
  assert.match(gate.problems[0], /isOperatorManagedEntity/u);
  await rm(root, { recursive: true, force: true });
});

// 实体级里的第二档:挡住它的是**名字**,而不是授权。
//
// 这一档存在的理由是一次实测:一份 ru-RU 产品的 `Employee` 照着「补状态机、补 transitions」
// 那句话改了一轮 `redomain`,一分半,结果一个字没变 —— `strictlyPrivateEntity` 是
// `isOperatorManagedEntity` 的第一行,命中之后那三个条件一个都不会被读到。
function planWithEmployee() {
  const plan = domainPlan();
  plan.stateMachines = [{ entity: 'Employee' }];
  plan.policies = [{
    kind: 'role',
    id: 'manager',
    definition: { entities: { Employee: { read: true, transitions: true } } },
  }];
  plan.authorization = {};
  plan.entities.push({
    name: 'Employee',
    label: '员工',
    primaryField: 'fullName',
    fields: [
      { name: 'fullName', label: '姓名', sourceType: 'text', logicalType: 'text', nullable: false },
      { name: 'state', label: '状态', sourceType: 'status', logicalType: 'enum', nullable: false },
    ],
  });
  return plan;
}

test('名字挡住的实体:门说的是改名或接受空页，不是「补授权」', async () => {
  const root = await appWith({
    plan: planWithEmployee(),
    fixtures: fixturePlan([
      { entity: 'Employee', mode: 'initial-data', records: [{ fullName: '张三' }] },
    ]),
  });
  const gate = await seedAgreementGate(root);
  assert.equal(gate.status, 'fail');
  const problem = gate.problems.find(one => one.startsWith('Employee'));
  assert.ok(problem, '这个实体应当被报出来');
  assert.match(problem, /strictlyPrivateEntity/u, '要指出挡住它的是哪一条规则');
  assert.match(problem, /改成它在这个产品里的角色|实体名/u, '要给出改名这条路');
  assert.doesNotMatch(
    problem,
    /让播种器认它/u,
    '「补状态机、补 transitions」那句话在这一档里做不到，印出来就是一次白跑的 redomain',
  );
  await rm(root, { recursive: true, force: true });
});

test('反事实问的是真判据:满足三个条件后仍被拒的才算名字挡住', async () => {
  const root = await appWith({ plan: planWithEmployee(), fixtures: fixturePlan([]) });
  assert.equal(await blockedByEntityName(root, 'Employee', '员工'), true);
  // 同一个产品里换个名字就不再命中 —— 判据读的是名字和标签，两处都要干净。
  assert.equal(await blockedByEntityName(root, 'Participant', '参与者'), false);
  assert.equal(await blockedByEntityName(root, 'Participant', '员工'), true);
  await rm(root, { recursive: true, force: true });
});

test('无分歧时 seeding 门 pass，并说清核对过几个实体', async () => {
  const root = await appWith({
    plan: domainPlan(),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
    ]),
  });
  const gate = await seedAgreementGate(root);
  assert.equal(gate.status, 'pass');
  assert.match(gate.detail, /1 /u);
  await rm(root, { recursive: true, force: true });
});

test('核对不了也判 fail —— 一个没跑起来的检查报通过，报的是它没检查过的东西', async () => {
  const root = await scratchDir('seed-agreement-empty-');
  const gate = await seedAgreementGate(root);
  assert.equal(gate.status, 'fail');
  assert.match(gate.detail, /无法核对/u);
  await rm(root, { recursive: true, force: true });
});

// 第三种成因:实体根本不在 `industry/domain-plan.json` 里。老版 `extend` 重写了 `plan.ts` 与
// `domain-contract.json` 却没写回它,播种器按名字找不到就整条丢掉;此前这一档被读成
// 「identity 记成 undefined,重新 derive + scaffold」,一份 HR 交付照着查了 12 分钟。
test('实体不在 domain-plan.json 里时,成因是 plan-missing,而不是 identity', async () => {
  const root = await appWith({
    plan: domainPlan({ audience: 'tob' }),
    fixtures: fixturePlan([
      { entity: 'CoffeeBean', mode: 'initial-data', records: [{ name: '云南小粒' }] },
      { entity: 'ReferralRecord', mode: 'initial-data', records: [{ candidate: '高书宁' }] },
    ]),
  });
  await writeFile(path.join(root, 'industry/domain-contract.json'), JSON.stringify({
    app: { entities: [{ name: 'CoffeeBean' }, { name: 'ReferralRecord', primaryField: 'candidate' }] },
  }));
  const report = await seedAgreement(root);
  assert.equal(report.status, 'disagrees');
  assert.deepEqual(report.dropped, [
    { entity: 'ReferralRecord', records: 1, identityField: undefined, cause: 'plan-missing', inContract: true },
  ]);
  const gate = await seedAgreementGate(root);
  assert.equal(gate.status, 'fail');
  assert.match(gate.problems[0], /domain-plan\.json` 里没有这个实体/u);
  assert.match(gate.problems[0], /plan\.ts/u);
  assert.doesNotMatch(gate.problems[0], /重新 derive/u);
  await rm(root, { recursive: true, force: true });
});
