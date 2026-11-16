import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile } from './paths.mjs';

// 一条生命周期在真实数据上根本走不起来 —— 因为没有一行处在它任何一条边的起点上。
//
// 实测形状(frappe-light-c-only-02,`.data/app.sqlite` 回读):`PlannedBill` 声明了
// `paymentState: 待支付 -> 已支付`(带 `sideEffects.paidAt`),契约里有 `bill-mark-paid`
// 动作、有 `set_state field: paymentState` 的 workflow,`plan.ts` 也照样编出了这台机器。
// 而三行种子数据的 `paymentState` 全是 `null`。`rowTransitions`
// (`repository.ts` 约 1370)拿 `String(record[machine.field] ?? '')` 算出 `from = ''`,
// `'待支付'` 和 `'已支付'` 都不等于 `''`,于是这台机器的两条边全被滤掉。页面上「本月支付
// 状态」那一列每格都是 `—`,整页 0 个 checkbox,整条黄金流程推不动。
//
// 同一行上另一台机器却活着:`cadence`(每月/双周/每年…,一个频度枚举)被编成了
// `PlannedBill.stateField`,它的值是填了的,所以 `_transitions` 回来是 `["每月"]` —— 非空。
// 于是客户端不会回落到实体级答案(`repository.ts` 把那条回落记作「键缺失时」才走),
// 屏幕上显示的是一个「改为每月」的频度切换,而不是「标记已支付」。
//
// 这两件事是同一个病的两面,而且有因果。`domain-plan.mjs` 只在
// `entity.stateField === field.name` 时给 status 列补 `default: options[0]`,而
// `inferredStateField` 在两列都带 transitions 时退化成**声明顺序** —— `cadence` 排在
// `paymentState` 前面就赢了。状态机装在了一个根本不是状态的列上(症状 2),于是真正的状态列
// 拿不到初始值(症状 1)。实测:这个契约里 10 个 status 列,`default` 全是 `undefined`。
//
// 这个文件是复现,不是修复。修复点在 `assets/manus-web-dev/scripts/domain-plan.mjs`
// (`inferredStateField` / `compileEntity`),不在本 lane 的清单内 —— 见汇报里的越界请求。
// 最后两条测试钉的是**不许在 repository.ts 里打容忍补丁**,那一半是本 lane 拥有的,
// 并且结论是「什么都不该改」。
const REPOSITORY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');
const RESOLUTION = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/state-machine-resolution.ts');
const DOMAIN_PLAN = await sharedFile('scripts/domain-plan.mjs');

// 复现用的最小契约,与实测形状同构:一个频度枚举声明在前,真正的生命周期声明在后,两者都带
// transitions,实体自己没写 `stateField`,而 workflow 的 `set_state` 点名了后者。
//
// 刻意不用真实业务词。这里要的是「先声明的枚举 vs 被 workflow 点名的列」这个结构,换成任何
// 两个名字都必须给出同样的答案 —— 这也是这条修法不许长成字段名白名单的原因。
const CONTRACT = {
  app: {
    id: 'seed-state-probe',
    name: 'Seed State Probe',
    entities: [
      {
        name: 'Cycle',
        primaryField: 'name',
        fields: [
          { name: 'name', type: 'text', required: true },
          {
            name: 'frequency',
            type: 'status',
            options: [{ value: 'F1' }, { value: 'F2' }],
            transitions: [{ from: 'F1', to: 'F2', label: 'to F2' }],
          },
          {
            name: 'settlement',
            type: 'status',
            options: [{ value: 'S-open' }, { value: 'S-done' }],
            transitions: [
              { from: 'S-open', to: 'S-done', label: 'settle', sideEffects: { settledAt: '{{ $now }}' } },
              { from: 'S-done', to: 'S-open', label: 'reopen' },
            ],
          },
          { name: 'settledAt', type: 'datetime' },
        ],
      },
    ],
    roles: { owner: { label: 'Owner', access: '*' } },
    actions: [
      { id: 'cycle-settle', label: 'Settle', entity: 'Cycle', type: 'run_workflow', workflowId: 'cycle-settle' },
    ],
    workflows: [
      {
        id: 'cycle-settle',
        label: 'Settle',
        enabled: true,
        trigger: { type: 'record_command', entity: 'Cycle', actionId: 'cycle-settle', label: 'Settle' },
        // 契约在这里说出了「生命周期在哪一列」。这是声明,不是猜测 —— 与 d6574d2b /
        // 52faa0d9 同一条纪律:契约已经说了的事,不要再猜一遍。
        steps: [{ id: 'set', type: 'set_state', field: 'settlement', to: 'S-done' }],
      },
    ],
    views: [],
    navigation: [],
  },
};

const compiled = async () => {
  const { compileDomainPlan } = await import(DOMAIN_PLAN);
  return compileDomainPlan(CONTRACT);
};

// 症状 2 —— 状态机装到了一个不是状态的列上。
test('被 workflow 的 set_state 点名的那一列,才是实体的生命周期列', async () => {
  const plan = await compiled();
  const entity = plan.entities.find(item => item.name === 'Cycle');
  assert.equal(
    entity.stateField, 'settlement',
    '声明顺序让频度枚举赢了 stateField,状态机因此装在一个不是状态的列上',
  );
});

// 症状 1 —— 种子/新建记录落在一个不合法的空状态上。
//
// `domain-plan.mjs` 已经有这条规则(status 列补 `default: options[0]`),只是它问的是原始
// 契约里写没写 `stateField`;绝大多数契约没写,于是这条规则对谁都不生效。凡是带 transitions
// 的 status 列 —— 也就是一台真机器 —— 都得有初始值,否则它自己的边从第一天起不可达。
test('带 transitions 的状态列必须有初始值,否则它自己的边从第一天就不可达', async () => {
  const plan = await compiled();
  const entity = plan.entities.find(item => item.name === 'Cycle');
  const settlement = entity.fields.find(field => field.name === 'settlement');
  assert.equal(
    settlement.default, 'S-open',
    'paymentState 就是这样落成 null 的:没有 default,`from` 算出空串,两条边全被滤掉',
  );
  // 同一行上的第二台机器也一样。`stateField` 只有一个值,但一个实体可以有多台机器,而
  // 「初始状态」是每台机器各自的事 —— 只补 `stateField` 那一列会留下另一半的空状态。
  const frequency = entity.fields.find(field => field.name === 'frequency');
  assert.equal(
    frequency.default, 'F1',
    '实体的第二台机器同样需要初始状态;只补 stateField 那一列会留下一半的不可达',
  );
});

// 两面合起来的那个可观测后果。
//
// `rowTransitions` 活在 `repository.ts` 里,而那个文件 import 了 drizzle、测试进程加载不了,
// 所以这里按 `plan` 复算同一个式子(连 `normalizeData` 补 default 的那一步一起),断言
// 修好之后生命周期那条边出现了。修之前 `from` 是空串,结果是 `[]`。
test('新记录上,生命周期那条边是可达的', async () => {
  const plan = await compiled();
  const entity = plan.entities.find(item => item.name === 'Cycle');
  // 一条只填了业务列的种子行 —— `seedReplay` 写的就是这个形状:AI 拟的那几列,生命周期列
  // 一个不写。`normalizeData` 的非 partial 分支会补上 `field.default`。
  const row = { name: 'row-1' };
  for (const field of entity.fields) {
    if (row[field.name] === undefined && field.default !== undefined) row[field.name] = field.default;
  }
  const reachable = plan.stateMachines
    .filter(item => item.entity === 'Cycle')
    .flatMap(machine => {
      const from = String(row[machine.field] ?? '');
      return machine.transitions
        .filter(item => item.from.includes('*') || item.from.includes(from))
        .map(item => `${machine.field}->${item.to}`);
    });
  assert.ok(
    reachable.includes('settlement->S-done'),
    `生命周期那条边不可达,行上只有 ${JSON.stringify(reachable)} —— `
    + '这就是「0 个 checkbox、整列都是 —」的服务端原因',
  );
});

// 已有机制,不要重造。
//
// `resolveActionStateMachine` 已经把「先读声明、再看 transitions、最后声明顺序」这条规则写
// 下来了,而 `entity.stateField` 是它的第 2 步输入。修在 `stateField` 上,那台解析器和客户端
// 就一起对上了 —— 而不是在 `repository.ts` 里再写第二条规则。
test('解析器仍然把实体声明的 stateField 排在 transitions 推断之前', async () => {
  const { resolveActionStateMachine } = await import(RESOLUTION);
  const plan = await compiled();
  assert.equal(
    resolveActionStateMachine(plan, 'Cycle', undefined)?.field, 'settlement',
    '不带 field 的 set_state 必须落在生命周期上',
  );
  // 点名的列仍然赢 —— 修正 `stateField` 不许改变这一条。
  assert.equal(resolveActionStateMachine(plan, 'Cycle', 'frequency')?.field, 'frequency');
});

// 本 lane 拥有的那一半,结论是「什么都不该改」。
//
// 空状态的容忍补丁(「值为空就当它在第一个状态」)会把症状盖住,而且盖得很糟:那样一来一行的
// 状态到底是什么,读取路径和存储里的值就不是同一个答案了 —— 而状态写在哪里、由谁写,是这套
// 东西唯一的事实来源。初始状态该在**播种/新建**时落到行上,不是在读取时假装。
//
// 这两条是回归钉子:任何一次「顺手让 rowTransitions 容忍一下」的改动都会在这里报红。
test('rowTransitions 不许对空状态打容忍补丁', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  const start = source.indexOf('function rowTransitions(');
  assert.ok(start > 0, 'rowTransitions 应该还在');
  const region = source.slice(start, source.indexOf('\n}', start));
  // 还是原来那个式子:读行上的值,不替它编一个。
  assert.match(region, /const from = String\(record\[machine\.field\] \?\? ''\);/u);
  // 没有「空就当初始态」那类回落。
  assert.doesNotMatch(region, /states\[0\]|initialState|\|\| machine\.states/u);
});

test('applyStateMove 也读行上的真实状态,不替空值编一个初始态', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  const start = source.indexOf('function applyStateMove(');
  assert.ok(start > 0, 'applyStateMove 应该还在');
  const region = source.slice(start, start + 2000);
  assert.match(region, /const from = String\(current\[machine\.field\]\);/u);
  assert.doesNotMatch(region, /states\[0\]|initialState/u);
});
