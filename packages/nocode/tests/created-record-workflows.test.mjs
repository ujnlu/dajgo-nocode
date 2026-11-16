// 「新投递和创建面试对应的通知工作流在普通创建路径中不会实际创建通知记录」 —— 一份交付后的
// HR 控制台的验收评审。
//
// 契约声明了两条 `record_created` → `create_record NotificationLog` 的工作流，那是产品对
// PRD §5 通知表的全部回答。`applyCreateWorkflowValues` 跑在 insert 之前，因此只认得改写
// *这一行* 的两种步骤（`set_state` / `update_record`）；`create_record` 写的是另一行，于是被
// 跳过——而唯一执行它的地方在 `runAction` 里，普通创建根本不经过。契约声明得出来、`verify`
// 全绿、创建返回 200、第二条记录从来没有过。
//
// 416 个出厂包里这个形状是 0 个，所以语料里没有任何东西演练过它；写得出这个形状的全是
// derive 出来的契约，而 `forge derive --help` 正是把 `create_record` 和 `record_created`
// 并排文档化的那份说明。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const REPOSITORY = await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');
const source = await readFile(REPOSITORY, 'utf8');
const { bindWorkflowRecord, workflowRequirementRefusal } = await import(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/workflow-bindings.ts'));

// runner、投影后的绑定和收件人分发都取真实函数；授权读取与最终写入在边界记录。
// 真仓储/SQLite的组合另由 tests/workflow-projection-bindings.test.mjs 验证。
function workflowHarness(workflows, dependencies = {}) {
  const notified = [];
  const functions = ['createWorkflowRecords', 'boundWorkflowSource', 'readSourceForWorkflow', 'executeCreateStep', 'runCreatedRecordWorkflows'].map(name => {
    const fn = source.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, 'mu'))?.[0];
    assert.ok(fn, `缺少真实函数 ${name}`);
    return fn;
  });
  const calls = [];
  let current;
  const run = runInNewContext(`${stripTypeScriptTypes(functions.join('\n'))}\nrunCreatedRecordWorkflows`, {
    domainPlan: { workflows, entities: [] },
    bindWorkflowRecord,
    workflowRequirementRefusal,
    domainRepository: { get(entity, id, actor) {
      assert.equal(entity, current.entity); assert.equal(id, current.record.id); assert.equal(actor, current.actor);
      const { _tenantId, _ownerId, ...projected } = current.record;
      return projected;
    } },
    createFromWorkflow: (...args) => calls.push(args),
    executeNotifyStep: (...args) => notified.push(args),
    // `readSourceForWorkflow` 被拒时走的那条回落:裸读 + 和 `create` 响应同一种投影。
    read: () => undefined,
    publicRecord: record => { const { _tenantId, _ownerId, ...projected } = record; return projected; },
    withRollups: (entity, stored, published) => published,
    DomainRepositoryError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    ...dependencies,
  }, { filename: REPOSITORY });
  return { run(entity, record, actor) { current = { entity, record, actor }; return run(entity, record, actor); }, calls, notified };
}

test('创建之后走一遍 record_created 的 create_record 步骤', () => {
  assert.match(source, /function runCreatedRecordWorkflows\(/u);
  const runner = source.slice(
    source.indexOf('function runCreatedRecordWorkflows('),
    source.indexOf('function applyStateMove('),
  );
  assert.match(runner, /triggerRecord\.type !== 'record_created'/u);
  assert.match(runner, /step\.type !== 'create_record'/u);
  // 走的是命令那条路已经在用的同一个写入器，不是第二份准备逻辑。
  const created = { id: 'application-1', candidate: 'candidate-1' };
  const actor = { id: 'staff-1', role: 'staff' };
  const step = { type: 'create_record', entity: 'NotificationLog', values: { candidate: '$record.candidate' } };
  const workflow = (trigger, steps = [step], enabled = true) => ({ definition: { enabled }, trigger, steps });
  const h = workflowHarness([
    workflow({ type: 'record_created', entity: 'Application' }),
    workflow({ type: 'record_created', entity: 'Interview' }),
    workflow({ type: 'record_transitioned', entity: 'Application' }),
    workflow({ type: 'record_created', entity: 'Application' }, [step], false),
    workflow(null),
    workflow('record_created'),
    workflow({ type: 'record_created', entity: 'Application' }, [
      { ...step, type: 'update_record' }, { ...step, entity: null },
    ]),
  ]);
  h.run('Application', created, actor);
  assert.deepEqual(h.calls, [['NotificationLog', step.values, actor, created, undefined, 'Application']],
    '只执行启用且匹配实体的创建步骤，并保留来源和操作者');
  // 不级联：这条链上做出来的记录不再触发它自己的 create_record，否则两个互相创建的实体不停机。
  // 由 `createFromWorkflow` 自己不回调这个函数来保证——钉的是调用图，不是那句注释。
  const writer = source.slice(
    source.indexOf('function createFromWorkflow('),
    source.indexOf('function runCreatedRecordWorkflows('),
  );
  assert.ok(!writer.includes('runCreatedRecordWorkflows'), 'create_record 写入器不回头触发这一轮');
});

test('它跑在 create 里，而且和插入同一个事务', () => {
  const body = source.slice(source.indexOf('\n  create(entityName'), source.indexOf('\n  update('));
  const opened = body.indexOf('inTransaction(');
  const inserted = body.indexOf('INSERT INTO manus_records');
  const ran = body.indexOf('runCreatedRecordWorkflows(entityName, row, actor)');
  assert.ok(opened > 0, 'create 开了事务');
  assert.ok(inserted > opened, '插入在事务里');
  assert.ok(ran > inserted, '副作用在插入之后');
});

test('状态迁移触发器执行记录日志和外部通知两类副作用', () => {
  const runner = source.slice(
    source.indexOf('function runTransitionedRecordWorkflows('),
    source.indexOf('function applyStateMove('),
  );
  assert.match(runner, /step\.type === 'create_record'/u,
    '活动/审计实体仍通过 create_record 追加');
  assert.match(runner, /executeCreateStep\(step, actor, after, entityName, workflow\.id\)/u);
  assert.match(runner, /step\.type === 'notify'/u,
    '状态变更不能静默跳过声明的通知');
  assert.match(runner, /executeNotifyStep\(step, actor, after, entityName, workflow\.id\)/u);

  const transitionBody = source.slice(source.indexOf('\n  transition('), source.indexOf('\n  runAction('));
  const update = transitionBody.indexOf('UPDATE manus_records SET data');
  const workflow = transitionBody.indexOf('runTransitionedRecordWorkflows(');
  assert.ok(update >= 0 && workflow > update, '先保存迁移，再在同一事务中追加日志并入队通知');
});

test('关系值复制到文本列时印的是名字，不是那一行的 id', () => {
  assert.match(source, /function readableWorkflowValue\(/u);
  const helper = source.slice(
    source.indexOf('function readableWorkflowValue('),
    source.indexOf('function createFromWorkflow('),
  );
  // 目的地本身也是指向同一个实体的关系时不替换——那种步骤要的就是这条链接，链接就是 id。
  assert.match(helper, /destination\.relation === relationEntity/u);
  // 替换成目标记录自己的 primaryField。
  assert.match(helper, /related\.primaryField/u);
  // 两种标识符都问过：种子写的是身份串，人在下拉里挑的是行 id。
  assert.match(helper, /read\(relationEntity, resolved\)/u);
});

// 真跑 `createFromWorkflow` 到 `prepareCreateData` 那一行为止，捕获它算出来的 input。
// 上一版这条测试断言的是源码里有 `field.required !== true` —— 而 `required` 是**载荷**侧的
// 拼法，`derive` 在编译时把它折成 plan 的 `nullable`（`derive-domain.mjs`:「`nullable` is
// `field.required !== true`」）。运行时的 `DomainField` 里没有 `required` 这个键，也没有
// 索引签名，所以那个判断恒为真、整个 for 循环从来没有执行过一次，而一条钉死表达式的
// 文本断言把这件事钉成了「已实现」。文本断言证明不了一段代码跑过。
function createHarness(entity, dependencies = {}) {
  const names = ['createFromWorkflow', 'isMissingRequiredValue'];
  const functions = names.map(name => {
    const fn = source.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, 'mu'))?.[0];
    assert.ok(fn, `缺少真实函数 ${name}`);
    return fn;
  });
  const seen = {};
  const SENTINEL = Symbol('prepareCreateData');
  const run = runInNewContext(
    `${stripTypeScriptTypes(functions.join('\n'))}\ncreateFromWorkflow`,
    {
      entityPlan: () => entity,
      // 值替换那一层照原样取真函数会把依赖面拉到整个文件;这两个桩只做恒等,
      // 因为这条测试问的是**必填继承有没有发生**,不是 `$record.` 怎么展开。
      workflowValue: (value) => value,
      // `displaySource` 把关系列换成目标名字给文本列用;这里只测必填继承,原样透传。
    displaySource: (_entity, record) => record,
    readableWorkflowValue: (resolved) => resolved,
      prepareCreateData: (_plan, _entity, input) => { seen.input = input; throw SENTINEL; },
      // `prepareCreateData(domainPlan, …, nextAutonumber)` 的实参在被桩接住之前就要先求值,
      // 所以这两个名字必须在上下文里存在 —— 桩掉一个函数不等于桩掉它的调用点。
      // `createFromWorkflow` 现在先过 `businessRules.beforeCreate`（28916f68）；桩成空对象,
      // 这条测试问的仍是必填继承,不是钩子。
      businessRules: {},
      domainPlan: { entities: [], workflows: [] },
      nextAutonumber: () => 1,
      ...dependencies,
    },
    { filename: REPOSITORY },
  );
  return {
    input(values, sourceRecord, fieldMappings) {
      try { run('Target', values, { id: 'a', role: 'staff' }, sourceRecord, fieldMappings); }
      catch (error) { if (error !== SENTINEL) throw error; }
      return seen.input;
    },
  };
}

test('create_record 对未显式映射的同名必填业务字段使用来源记录值', () => {
  // `nullable: false` 是 plan 侧「必填」的唯一拼法。
  const entity = { fields: [
    { name: 'amount', nullable: false },
    { name: 'transactionDate', nullable: false },
    { name: 'memo', nullable: true },
  ] };
  const h = createHarness(entity);
  const sourceRecord = { id: 'quote-1', amount: 1200, transactionDate: '2026-09-04', memo: '来源备注' };

  // 作者只声明了关系绑定,两个必填业务字段从来源记录补上 —— 这是这段代码存在的理由。
  const filled = h.input({ customer: 'c-1' }, sourceRecord);
  assert.equal(filled.amount, 1200);
  assert.equal(filled.transactionDate, '2026-09-04');
  // 可空字段不继承:补洞只补必填,否则工作流会把来源记录整行抄过去。
  assert.equal('memo' in filled, false);

  // 显式声明优先,继承只补洞。
  const explicit = h.input({ amount: 999 }, sourceRecord);
  assert.equal(explicit.amount, 999);
  // fieldMappings 写过的也算已写。
  const mapped = h.input(null, sourceRecord, { amount: 'id' });
  assert.equal(mapped.amount, 'quote-1');

  // 来源自己也没有值时不造值 —— 让插入按契约拒绝,而不是塞一个空字符串进去。
  const missing = h.input({ customer: 'c-1' }, { id: 'quote-2', amount: '', transactionDate: null });
  assert.equal(missing.amount, undefined);
  assert.equal(missing.transactionDate, undefined);
});

test('必填继承读的是 plan 的 nullable,不是载荷的 required', () => {
  // 回归钉子:`required` 只存在于载荷,运行时的字段对象里没有这个键。读它等于
  // 整个 for 循环恒不执行,而每一道静态门都会是绿的(`declared-but-unread-keys`)。
  const asPayloadWrote = { fields: [{ name: 'amount', required: true }] };
  const h = createHarness(asPayloadWrote);
  // 这个形状在运行时不存在;真出现了也不该被当成必填而去继承。
  assert.equal(h.input({}, { amount: 7 }).amount, undefined);
  const asPlanCompiled = { fields: [{ name: 'amount', nullable: false }] };
  assert.equal(createHarness(asPlanCompiled).input({}, { amount: 7 }).amount, 7);
});

test('创建通知只发给同租户且仍有资格的账号，收件人覆盖模板中的旧值', () => {
  const step = {
    type: 'create_record', entity: 'NotificationLog',
    recipients: { role: 'reviewer', field: 'recipient' },
    values: { recipient: 'old-id', message: '$record.title' },
  };
  const people = [
    { id: 'eligible', _tenantId: 'T1' },
    { id: 'inactive', _tenantId: 'T1' },
    { id: 'other-tenant', _tenantId: 'T2' },
  ];
  const checked = [];
  const h = workflowHarness([{
    definition: {}, trigger: { type: 'record_created', entity: 'Application' }, steps: [step],
  }], {
    roleDefinition: role => {
      assert.equal(role, 'reviewer');
      return { subject: { entity: 'Account', roleField: 'role' } };
    },
    entityPlan: entity => entity === 'Account'
      ? { fields: [{ name: 'role' }] }
      : { fields: [{ name: 'recipient', relation: 'Account' }] },
    relationTargetOf: field => field.relation,
    rowsOf: entity => { assert.equal(entity, 'Account'); return people; },
    accountTenantOf: () => undefined,
    accountActorActive: (plan, actor) => {
      checked.push({ ...actor });
      return actor.subjectId === 'eligible';
    },
  });
  const actor = { id: 'staff-1', role: 'staff', tenantId: 'T2' };
  const created = { id: 'application-1', title: '面试', _tenantId: 'T1' };
  h.run('Application', created, actor);
  assert.deepEqual(checked.map(person => [person.subjectId, person.role, person.tenantId]), [
    ['eligible', 'reviewer', 'T1'], ['inactive', 'reviewer', 'T1'],
  ]);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(structuredClone(h.calls[0]), [
    'NotificationLog', { recipient: 'eligible', message: '$record.title' }, actor,
    { id: 'application-1', title: '面试' }, undefined, 'Application',
  ]);
  assert.equal(step.values.recipient, 'old-id', '分发不能改写工作流模板');
});

test('收件人关系配置不匹配时拒绝，不退回无收件人的普通创建', () => {
  const h = workflowHarness([{
    definition: {}, trigger: { type: 'record_created', entity: 'Application' },
    steps: [{ type: 'create_record', entity: 'NotificationLog', recipients: { role: 'missing', field: 'recipient' } }],
  }], {
    roleDefinition: () => undefined,
    entityPlan: () => ({ fields: [] }),
  });
  assert.throws(() => h.run('Application', { id: 'a' }, { id: 'staff', role: 'staff' }),
    error => error.code === 'BAD_REQUEST');
  assert.deepEqual(h.calls, []);
});


test('record_created 的 notify 步骤要真的发出去 —— 声明得出来就必须执行得到', () => {
  // 实测:`runCreatedRecordWorkflows` 的循环体第一行是
  // `if (step.type !== 'create_record') continue`,于是每一条
  // `record_created → notify` 的工作流都是死的 —— 服务端静默 200,outbox 里什么都没有。
  // 一份交付出去的实验室产品把 WhatsApp/邮件通知声明在这个触发器上,评审记的是
  // 「通知 step 未从实际 UI 触发,属于死工作流」;设备管理那一份的资质到期邮件同形。
  //
  // `notify` 只写 outbox,不改这一行,所以它没有 `set_state` / `update_record` 那两种
  // 步骤的自激风险(`applyStateMove` 自己会回调 `runTransitionedRecordWorkflows`)。
  const created = { id: 'application-1', candidate: 'candidate-1' };
  const actor = { id: 'staff-1', role: 'staff' };
  const notify = { type: 'notify', integration: 'smtp', template: 'welcome' };
  const create = { type: 'create_record', entity: 'NotificationLog', values: {} };
  const h = workflowHarness([
    { id: 'wf-notify', definition: {}, trigger: { type: 'record_created', entity: 'Application' }, steps: [notify] },
    // 同一条工作流里两种步骤都要跑,不能因为先看见 create 就把 notify 吞掉。
    { id: 'wf-both', definition: {}, trigger: { type: 'record_created', entity: 'Application' }, steps: [create, notify] },
    // 别的实体、别的触发器、停用的,都不该发。
    { definition: {}, trigger: { type: 'record_created', entity: 'Interview' }, steps: [notify] },
    { definition: {}, trigger: { type: 'record_transitioned', entity: 'Application' }, steps: [notify] },
    { definition: { enabled: false }, trigger: { type: 'record_created', entity: 'Application' }, steps: [notify] },
  ]);
  h.run('Application', created, actor);
  assert.equal(h.notified.length, 2, 'record_created 上的两条 notify 都要发');
  assert.equal(h.calls.length, 1, 'create_record 照旧只走一次');
  // 参数形状与 `record_transitioned` 那一侧逐字一致:同一个写入器,不是第二份实现。
  const [step, passedActor, source, sourceEntity, workflowId] = h.notified[0];
  assert.equal(step.integration, 'smtp');
  assert.equal(passedActor, actor);
  assert.equal(source.id, 'application-1');
  assert.equal(sourceEntity, 'Application');
  // 工作流 id 要传下去 —— outbox 里的一条记录必须说得出它是哪条工作流发的。
  assert.equal(workflowId, 'wf-notify');
  assert.equal(h.notified[1][4], 'wf-both');
});

// 提交公开表单的那个角色通常只有 `create` 没有 `read`(预约申请、联系表单、广告落地页的线索)。
// 实测一份交付的落地页:访客每一次提交都 403「Role is not allowed to read Lead」,线索回滚 ——
// `record_created` 工作流用访客的身份把刚写进去的线索读回来做绑定。创建者读自己刚创建的
// 那一行做绑定,不该过读者的门;门说不行时,按 `create` 响应自己那种投影回落。
test('只有 create 没有 read 的角色,提交后的 record_created 步骤照样跑', () => {
  const created = { id: 'lead-1', fullName: 'Probe Visitor', utmAdset: 'Adset A', _tenantId: null, _ownerId: null };
  const actor = { id: 'visitor-1', role: 'visitor' };
  const step = { type: 'create_record', entity: 'FunnelEvent', values: { sessionId: '{{ $record.fullName }}', step: 'submitted' } };
  const denied = [];
  const h = workflowHarness([{ definition: { enabled: true }, trigger: { type: 'record_created', entity: 'Lead' }, steps: [step] }], {
    domainRepository: { get(entity, id) { denied.push([entity, id]); const error = new Error(`Role is not allowed to read ${entity}`); error.code = 'FORBIDDEN'; throw error; } },
    read: (entity, id) => (entity === 'Lead' && id === 'lead-1' ? created : undefined),
  });
  h.run('Lead', created, actor);
  assert.deepEqual(denied, [['Lead', 'lead-1']], '先问过读者的门');
  assert.equal(h.calls.length, 1, '门说不行,步骤照样跑');
  const [entity, values, who, bound] = h.calls[0];
  assert.equal(entity, 'FunnelEvent');
  assert.equal(who, actor);
  assert.equal(bound.fullName, 'Probe Visitor', '绑定读的是刚写进去的那一行');
  assert.equal(bound._tenantId, undefined, '和 create 的响应同一种投影:簿记列不外泄');
  assert.equal(values, step.values);
});

test('别的错误不吞:读回时炸的不是权限,就照样往上抛', () => {
  const created = { id: 'lead-2', fullName: 'X' };
  const step = { type: 'create_record', entity: 'FunnelEvent', values: { step: 'submitted' } };
  const h = workflowHarness([{ definition: { enabled: true }, trigger: { type: 'record_created', entity: 'Lead' }, steps: [step] }], {
    domainRepository: { get() { const error = new Error('boom'); error.code = 'INTERNAL_SERVER_ERROR'; throw error; } },
  });
  assert.throws(() => h.run('Lead', created, { id: 'v', role: 'visitor' }), /boom/u);
  assert.equal(h.calls.length, 0);
});
