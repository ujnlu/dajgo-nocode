// 载荷形状检查：坏载荷四条全中，49 份已交付载荷零误报。
//
// 这四条不是想出来的，是从真实事故还原的：`transitions` 写在实体上（不报错、状态机编译成
// 空数组、KanbanBoard 降成表格、详情里一个推进按钮都没有、`verify` 全绿）、关系字段写
// `entity` 而不是 `relationEntity`（编译阶段才报 `EXTEND_INVALID`，也就是一次往返之后）、
// 顶层 `defaultRole` 被静默丢掉、`colorTokens` 用了 `typography` 才用的 `role` 键。
//
// 语料校准是这条检查存在的前提：49 份已交付载荷上命中 0 次。一条会在正常载荷上响的规则
// 比没有规则更糟——它会教人把对的写法改成错的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { payloadShapeDefects } from '../scripts/payload-shape.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNS = path.resolve(HERE, '../../../docs/verification/justice-loop/runs');

const good = () => ({
  name: '探针产品',
  locale: 'zh-CN',
  roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
  entities: [
    {
      name: 'Order',
      fields: [
        { name: 'orderNo', type: 'text', required: true },
        { name: 'customer', type: 'relation', relationEntity: 'Customer' },
        {
          name: 'state',
          type: 'status',
          options: [{ value: '新建', category: 'active' }, { value: '完成', category: 'done' }],
          transitions: [{ from: '新建', to: '完成', label: '完成' }],
        },
      ],
    },
    { name: 'Customer', fields: [{ name: 'customerName', type: 'text', required: true }] },
  ],
  views: [], navigation: [],
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#ffffff' }] },
});

test('形状正确的载荷一条都不报', () => {
  assert.deepEqual(payloadShapeDefects(good()), []);
});

test('`transitions` 写在实体上 —— 最贵的那一条，因为它不报错', () => {
  const payload = good();
  const order = payload.entities[0];
  const status = order.fields.find(field => field.type === 'status');
  order.transitions = status.transitions;
  delete status.transitions;
  const [finding, ...rest] = payloadShapeDefects(payload);
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_TRANSITIONS_ON_ENTITY');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.entities, ['Order']);
  // 「为什么」要说出后果，不只是「写错了」——读的人下一步才不用去翻代码。
  assert.match(finding.why, /空数组|降成表格|全绿/u);
});

test('关系字段用 `entity`，以及指向没声明的实体', () => {
  const misnamed = good();
  const field = misnamed.entities[0].fields.find(row => row.type === 'relation');
  field.entity = field.relationEntity;
  delete field.relationEntity;
  const one = payloadShapeDefects(misnamed);
  assert.equal(one.length, 1);
  assert.equal(one[0].code, 'NOCODE_RELATION_KEY_MISNAMED');

  const dangling = good();
  dangling.entities[0].fields.find(row => row.type === 'relation').relationEntity = 'Nowhere';
  const two = payloadShapeDefects(dangling);
  assert.equal(two.length, 1);
  assert.equal(two[0].code, 'NOCODE_RELATION_TARGET_UNDECLARED');
});

test('顶层 defaultRole 只在 roles 是按 id 的映射时才报', () => {
  const flat = good();
  flat.defaultRole = 'admin';
  flat.roles = flat.roles.roles;
  assert.equal(payloadShapeDefects(flat)[0].code, 'NOCODE_DEFAULT_ROLE_TOP_LEVEL');

  // 包装形里带 defaultRole 是**正确**写法，不能报。
  const wrapped = good();
  wrapped.defaultRole = 'admin';
  assert.equal(payloadShapeDefects(wrapped).some(row => row.code === 'NOCODE_DEFAULT_ROLE_TOP_LEVEL'), false);
});

test('colorTokens 用 role；typography 用 role 是对的，不能连坐', () => {
  const payload = good();
  payload.visualSystem.colorTokens = [{ role: 'canvas', value: '#ffffff' }];
  payload.visualSystem.typography = [{ role: 'body', family: 'Inter, sans-serif' }];
  const codes = payloadShapeDefects(payload).map(row => row.code);
  assert.deepEqual(codes, ['NOCODE_COLOR_TOKEN_KEY']);
});

test('不会被读的顶层键报 warn，不拦', () => {
  const payload = good();
  payload.app = { name: '包了一层' };
  const finding = payloadShapeDefects(payload).find(row => row.code === 'NOCODE_TOP_LEVEL_KEY_UNREAD');
  assert.equal(finding.severity, 'warn');
  assert.deepEqual(finding.keys, ['app']);
});

test('49 份已交付载荷上零命中 —— 这条检查的前提', async t => {
  const dirs = await readdir(RUNS, { withFileTypes: true }).catch(() => []);
  const payloads = [];
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const file = path.join(RUNS, dir.name, 'payload.json');
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) continue;
    try { payloads.push([dir.name, JSON.parse(text)]); } catch { /* 坏 JSON 由别处报 */ }
  }
  // 目录整个不在，说明这是装好的技能而不是开发检出 —— 包里不带 `docs/`。这时跳过并说清
  // 原因；而目录**在**却读不到 20 份，是语料被清空了，那仍然要红。两者不能混成一句
  // 「读不到就算了」——那正是这个仓库付过代价的假绿。
  if (dirs.length === 0) {
    t.skip('载荷语料在 `docs/verification/justice-loop/runs`，只存在于开发检出，不随包分发');
    return;
  }
  assert.ok(payloads.length >= 20, `语料太少，校准不成立：只读到 ${payloads.length} 份`);
  const noisy = payloads
    .map(([name, payload]) => [name, payloadShapeDefects(payload).map(row => row.code)])
    .filter(([, codes]) => codes.length > 0);
  assert.deepEqual(noisy, [], '已交付的载荷上响了，说明规则把对的写法判成了错的');
});

// ⑥ `schedule.amountField` 指到一列数不出来的东西上。
//
// 实测一份 NightPOS 排班表:`{ dateField: "workDate", amountField: "startAt" }`,`startAt`
// 是 `datetime`。渲染器把「这一天的量」按数字读,`Number(ISO 串)` 是 NaN,格式化到
// 「解析不出就原样印」那一支 —— 桌面视口 12 条记录 12 个字面的 `NaN`,`judge --url` 判
// blocker,而 typecheck / build / 契约门 / `smoke` 全绿。渲染器现在挡住了它,这一条报的是
// 剩下的那一半:声明在,日历上没有任何东西对应它。
const calendar = () => {
  const payload = good();
  payload.entities.push({
    name: 'Schedule',
    fields: [
      { name: 'scheduleNo', type: 'text', required: true },
      { name: 'workDate', type: 'date', required: true },
      { name: 'startAt', type: 'datetime', required: true },
      { name: 'workedMinutes', type: 'number' },
    ],
  });
  payload.views.push({
    id: 'store-schedule', type: 'CalendarView', entity: 'Schedule',
    schedule: { dateField: 'workDate', amountField: 'startAt', maxItemsPerDay: 8 },
  });
  return payload;
};

test('schedule.amountField 指向 datetime —— 印出 12 个 NaN 的那一条', () => {
  const [finding, ...rest] = payloadShapeDefects(calendar());
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_SCHEDULE_AMOUNT_NOT_NUMERIC');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.amounts, [{ view: 'store-schedule', field: 'Schedule.startAt', type: 'datetime' }]);
  assert.match(finding.why, /NaN/u);
});

test('数得出来的列、以及没写 amountField 的日历,一条都不报', () => {
  for (const type of ['number', 'currency', 'duration', 'percent', 'integer']) {
    const payload = calendar();
    payload.entities.at(-1).fields.find(field => field.name === 'startAt').type = type;
    assert.deepEqual(payloadShapeDefects(payload), [], `${type} 是量,不该报`);
  }
  const absent = calendar();
  delete absent.views.at(-1).schedule.amountField;
  assert.deepEqual(payloadShapeDefects(absent), []);
  // 列根本不存在是另一条毛病(derive 自己会说),这里不越权。
  const missing = calendar();
  missing.views.at(-1).schedule.amountField = 'nowhere';
  assert.deepEqual(payloadShapeDefects(missing), []);
});

// 前移进来的四条「引用指向不存在的东西」。
//
// 每一条的判据都是照抄下游那一句拒绝，测试也照着那一句写：改坏一处，只响那一条；把下游会做的
// `asciiSlug` 归一化写进去（`wf_restock` 引 `wf-restock`），一条都不能响。
const wired = () => {
  const payload = good();
  payload.entities.push({
    name: 'Ticket',
    fields: [
      { name: 'ticketNo', type: 'text', required: true },
      { name: 'state', type: 'status', options: [{ value: '待处理' }, { value: '已处理' }] },
    ],
  });
  // `admin` 在这里收窄成只读：`good()` 给它的 `access: '*'` 会替每一个实体答「授予了」，
  // 于是下面那几条授权判据全部空跑。授权由 `agent` 一个人拿着，才问得出问题。
  payload.roles.roles.admin = { label: '管理员', entities: { Order: { read: true }, Customer: { read: true }, Ticket: { read: true } } };
  payload.roles.roles.agent = { label: '坐席', entities: { Ticket: { read: true, create: true, update: true } } };
  payload.queries = [{ id: 'open-tickets', source: 'Ticket', where: 'state == "待处理"' }];
  payload.workflows = [{
    id: 'wf-close-ticket',
    trigger: { type: 'record_command', actionId: 'close-ticket' },
    steps: [{ type: 'set_state', entity: 'Ticket', field: 'state', to: '已处理' }],
  }];
  payload.actions = [{ id: 'close-ticket', label: '结单', entity: 'Ticket', type: 'run_workflow', workflowId: 'wf-close-ticket' }];
  payload.views = [
    { id: 'ticket-list', type: 'EntityList', entity: 'Ticket', query: 'open-tickets', actions: ['create', 'update'] },
  ];
  payload.navigation = [{ label: '工单', view: 'ticket-list' }];
  return payload;
};

test('接线正确的载荷，新加的四条一条都不报', () => {
  assert.deepEqual(payloadShapeDefects(wired()), []);
});

test('action 引用没有声明的 workflow —— derive 编译阶段 throw 的那一条', () => {
  const payload = wired();
  payload.actions[0].workflowId = 'wf-nowhere';
  const [finding, ...rest] = payloadShapeDefects(payload);
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_COMMAND_REFERENCE_UNDECLARED');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.references, ['action close-ticket → workflow wf-nowhere']);
  // `why` 要说后果，而后果是下游那句 `throw` 的原话。
  assert.match(finding.why, /DERIVE_INVALID|EXTEND_INVALID/u);
});

test('record_command 触发器引用没有声明的 action，同一条', () => {
  const payload = wired();
  payload.workflows[0].trigger.actionId = 'no-such-action';
  const codes = payloadShapeDefects(payload).map(row => row.code);
  assert.deepEqual(codes, ['NOCODE_COMMAND_REFERENCE_UNDECLARED']);
});

test('别的触发类型上的 actionId 不看 —— 下游那个 `continue` 也不看', () => {
  const payload = wired();
  payload.workflows[0].trigger = { type: 'record_created', entity: 'Ticket', actionId: 'no-such-action' };
  assert.deepEqual(payloadShapeDefects(payload), []);
});

test('声明与引用同拼 `wf_restock` 是能跑通的写法，不能报', () => {
  // `normalizeContractEntries` 把 id 过 `asciiSlug` 变成 `wf-restock`，
  // `assertCommandReferences` 对引用侧也补一次 slug —— 两边都改，所以它解析得到。
  const payload = wired();
  payload.workflows[0].id = 'wf_close_ticket';
  payload.actions[0].workflowId = 'wf_close_ticket';
  payload.workflows[0].trigger.actionId = 'close_ticket';
  payload.actions[0].id = 'close_ticket';
  assert.deepEqual(payloadShapeDefects(payload), []);
});

test('视图读没有声明的查询', () => {
  const payload = wired();
  payload.views[0].query = 'closed-tickets';
  const [finding, ...rest] = payloadShapeDefects(payload);
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_VIEW_QUERY_UNDECLARED');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.views, ['ticket-list → closed-tickets']);
  assert.match(finding.why, /CONTRACT_LAYER_INVALID/u);

  // `{ id }` 的写法读同一个键；查询 id 用下划线拼、视图也用下划线引，仍然对得上。
  const nested = wired();
  nested.views[0].query = { id: 'open_tickets' };
  assert.deepEqual(payloadShapeDefects(nested), []);

  // 查询**存在**、只是 id 会被改名而引用没跟着走：那是 `derive-precheck` 的
  // `NOCODE_QUERY_ID_RENAMED_REFERENCE`，不是这一条。同一处毛病不报两个 code。
  const renamed = wired();
  renamed.queries[0].id = '未分析想法';
  renamed.views[0].query = '未分析想法';
  assert.deepEqual(payloadShapeDefects(renamed), []);
});

test('导航指向没有声明的视图', () => {
  const payload = wired();
  payload.navigation.push({ label: '看板', view: 'ticket-board' });
  const [finding, ...rest] = payloadShapeDefects(payload);
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_NAVIGATION_VIEW_UNDECLARED');
  assert.equal(finding.severity, 'block');
  assert.deepEqual(finding.entries, ['ticket-board']);
  assert.match(finding.detail, /ticket-list/u);
});

test('视图 id 被改名时导航是跟着改的，不是悬空', () => {
  // `normalizeViewIds` 把 `supplier_payables` 编成 `supplier-payables`，并在同一趟里改写
  // 引用它的导航条目。按最终名单字面比会把这份正确的载荷报成坏的。
  const payload = wired();
  payload.views[0].id = 'ticket_list';
  payload.navigation[0].view = 'ticket_list';
  assert.deepEqual(payloadShapeDefects(payload), []);
});

test('没有声明 views 时不问导航 —— 那时的视图是 derive 从 entities 合成的', () => {
  const payload = wired();
  payload.views = [];
  payload.navigation = [{ label: '工单', view: 'ticket-list' }];
  assert.deepEqual(payloadShapeDefects(payload).map(row => row.code), []);
});

test('视图声明的动词没有任何角色被授予 —— warn，因为没有一道门会拒', () => {
  const payload = wired();
  payload.views[0].actions = ['create', 'update', 'delete'];
  const [finding, ...rest] = payloadShapeDefects(payload);
  assert.equal(rest.length, 0);
  assert.equal(finding.code, 'NOCODE_VIEW_VERB_UNGRANTED');
  assert.equal(finding.severity, 'warn');
  assert.deepEqual(finding.verbs, [{ view: 'ticket-list', entity: 'Ticket', verb: 'delete' }]);
  assert.match(finding.why, /flow-coverage-zero/u);
});

test('授权的四种写法都算数，不能误报', () => {
  // `access: '*'`（不点名实体）、数组授权、归属表达式串（带行过滤的授权，不是拒绝）、
  // `inherits` 继承。`grantedVerbsFor` 认得这四种，抄一份的话每一种都是一次误报。
  const unrestricted = wired();
  unrestricted.roles.roles.agent = { label: '坐席', access: '*' };
  assert.deepEqual(payloadShapeDefects(unrestricted), []);

  const array = wired();
  array.roles.roles.agent = { label: '坐席', entities: { Ticket: ['read', 'create', 'update'] } };
  assert.deepEqual(payloadShapeDefects(array), []);

  const scoped = wired();
  scoped.roles.roles.agent = {
    label: '坐席',
    entities: { Ticket: { read: true, create: 'record.ownerId == user.id', update: 'record.ownerId == user.id' } },
  };
  assert.deepEqual(payloadShapeDefects(scoped), []);

  const inherited = wired();
  inherited.roles.roles.base = { label: '底座', entities: { Ticket: { read: true, create: true, update: true } } };
  inherited.roles.roles.agent = { label: '坐席', inherits: ['base'] };
  assert.deepEqual(payloadShapeDefects(inherited), []);
});

test('`false` 是显式撤销，不是没写 —— 它仍然是「没有人被授予」', () => {
  const payload = wired();
  payload.roles.roles.agent = { label: '坐席', entities: { Ticket: { read: true, create: false, update: true } } };
  const codes = payloadShapeDefects(payload).map(row => row.code);
  assert.deepEqual(codes, ['NOCODE_VIEW_VERB_UNGRANTED']);
  assert.deepEqual(payloadShapeDefects(payload)[0].verbs, [{ view: 'ticket-list', entity: 'Ticket', verb: 'create' }]);
});

test('角色有 create 而没有视图画它 —— 这一条**不报**', () => {
  // 反过来那半在 49 份已交付载荷里 12 份会命中、共 62 处，够不上这份文件的校准线；它是
  // `capability-coverage.mjs` 的 `unsurfaced`（那里标定为 report-only），而且
  // `view-actions.mjs` 的 `viewActionDefaults` 会在 derive 之后按角色授权把动词补回去。
  const payload = wired();
  payload.views[0].actions = ['create'];
  assert.deepEqual(payloadShapeDefects(payload), []);
});

test('一份四条全中的坏载荷，四条一次报完', () => {
  const payload = wired();
  payload.actions[0].workflowId = 'wf-nowhere';
  payload.views[0].query = 'closed-tickets';
  payload.views[0].actions = ['create', 'update', 'delete'];
  payload.navigation.push({ label: '看板', view: 'ticket-board' });
  const codes = payloadShapeDefects(payload).map(row => row.code).sort();
  assert.deepEqual(codes, [
    'NOCODE_COMMAND_REFERENCE_UNDECLARED',
    'NOCODE_NAVIGATION_VIEW_UNDECLARED',
    'NOCODE_VIEW_QUERY_UNDECLARED',
    'NOCODE_VIEW_VERB_UNGRANTED',
  ]);
  // 每一条都要能被读的人直接用：说了后果、说了怎么改。
  for (const finding of payloadShapeDefects(payload)) {
    assert.ok(finding.severity === 'block' || finding.severity === 'warn', finding.code);
    assert.ok(finding.detail && finding.fix && finding.why, finding.code);
  }
});
