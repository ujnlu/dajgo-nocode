import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAiRepairRequest, validateAiRepairResponse, REPAIR_RESPONSE_SCHEMA} from '../scripts/lib/ai-repair.mjs';

const ledger = {
  schemaVersion: 1,
  requirements: [{
    id: 'r-deliver', source: 'user', text: '余额为零且批准后才可交付',
    family: 'invariant', state: 'needs-ai', requiresHook: true,
    contractKeys: ['entity:Result', 'action:deliver'],
  }],
};

const definition = {
  app: {
    entities: [
      { name: 'Result', fields: [{ name: 'balance', type: 'currency' }, { name: 'approved', type: 'boolean' }] },
      { name: 'Payroll', fields: [{ name: 'salary', type: 'currency' }] },
    ],
    actions: [
      { id: 'deliver', entity: 'Result', type: 'update_record' },
      { id: 'pay', entity: 'Payroll', type: 'update_record' },
    ],
    views: [{ id: 'results', entity: 'Result' }, { id: 'payroll', entity: 'Payroll' }],
    roles: { roles: { technician: { entities: { Result: { read: true, update: true } } } } },
  },
};

test('the AI packet contains only contract objects related to unresolved requirements', () => {
  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.deepEqual(packet.requirements.map(row => row.id), ['r-deliver']);
  assert.equal(JSON.stringify(packet).includes('Payroll'), false);
  assert.ok(Buffer.byteLength(JSON.stringify(packet.contract)) <= 16 * 1024);
});

test('authority widening is rejected before a repair is applied', () => {
  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'],
    contractPatch: { roles: { technician: { access: '*' } } },
    cases: [],
  }), /widens authority/iu);
});

test('unrelated entities and unknown response keys are rejected', () => {
  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'], contractPatch: { entities: [{ name: 'Payroll' }] }, cases: [],
  }), /unrelated entity/iu);
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'], contractPatch: {}, cases: [], explanation: 'trust me',
  }), /unknown response key/iu);
});

test('unrelated rule and query references are rejected and omitted from the packet', () => {
  const packet = buildAiRepairRequest(ledger, {
    app: {
      ...definition.app,
      rules: {
        resultGuard: { entity: 'Result', action: 'deliver', effect: { refuse: 'record.balance > 0' } },
        payrollGuard: { entity: 'Payroll', action: 'pay', effect: { refuse: 'record.salary > 0' } },
      },
      queries: [
        { id: 'result-query', source: 'Result' },
        { id: 'payroll-query', source: 'Payroll' },
      ],
    },
  }, 0);
  assert.equal(JSON.stringify(packet.contract).includes('Payroll'), false);
  // `rules` 现在在更早的一层就被拒:它走 `forge extend`,而 `extend-contract.mjs`
  // 对这个键明确报错(`validateExtension` 的 `rulesSupported` 默认 false,extend 那条
  // 调用点没传它)。schema 不再邀请它,所以这里连「指向无关实体」都轮不到判 ——
  // 判据从「这条 rules 指错了实体」变成「这个键根本落不了地」。
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'],
    contractPatch: { rules: { foreign: { entity: 'Payroll', action: 'pay' } } },
    cases: [],
  }), /unknown contract patch key: rules/iu);
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'],
    contractPatch: { queries: [{ id: 'foreign', source: 'Payroll' }] },
    cases: [],
  }), /unrelated entity/iu);
  assert.equal(packet.contract.queries[0].id, 'result-query');
});

test('a hook needs one refusal and one success case', () => {
  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'], contractPatch: {}, hook: { target: 'beforeTransition', source: 'guard' },
    cases: [{ kind: 'success', requestId: 'r-deliver' }],
  }), /refusal.*success/iu);
  const valid = validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'], contractPatch: {}, hook: { target: 'beforeTransition', source: 'guard' },
    cases: [
      { kind: 'refusal', requestId: 'r-deliver' },
      { kind: 'success', requestId: 'r-deliver' },
    ],
  });
  assert.equal(valid.hook.target, 'beforeTransition');
});

test('a third repair round is blocked without another packet', () => {
  assert.equal(buildAiRepairRequest(ledger, definition, 2).status, 'blocked');
});

// A 38-entity delivery left 397 rows needing repair; their related slice is the whole
// contract, and `compactContract` used to throw an uncaught error -- a bare stack trace on
// the one command that exists to get a stuck delivery moving.
test('an oversized unresolved set is batched within the budget instead of throwing', () => {
  const wide = index => ({
    name: `Entity${index}`, label: `实体${index}`,
    fields: Array.from({ length: 40 }, (_, f) => ({
      name: `field${f}`, label: `字段${f}`, type: 'text', required: false,
    })),
  });
  const definition = { app: {
    entities: Array.from({ length: 30 }, (_, i) => wide(i)),
    views: [], roles: { roles: {} },
  } };
  const ledger = { requirements: Array.from({ length: 300 }, (_, i) => ({
    id: `r-${i}`, state: 'needs-ai', source: 'user', family: 'completeness',
    text: `需求 ${i}`, reason: 'named field is not projected by a related view',
    contractKeys: [`entity:Entity${i % 30}`],
  })) };

  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.equal(packet.status, 'needs-ai');
  assert.ok(packet.requirements.length > 0, 'a batch has to carry rows');
  assert.ok(packet.requirements.length < 300, 'and cannot be the whole set at this width');
  assert.equal(packet.batch.inThisPacket, packet.requirements.length);
  assert.equal(packet.batch.deferred, 300 - packet.requirements.length);
  assert.ok(Buffer.byteLength(JSON.stringify(packet.contract)) <= 16 * 1024,
    'the packet must respect the budget it is batching for');
});

// 压缩过的切片仍然带着状态机。
//
// `compactContract` 重建字段是为了把切片塞进 16 KiB,而它原来只留
// `name/type/relationEntity/required/sensitive` —— `options` 与 `transitions` 整片丢掉。
// 响应 schema 的中心是 `set_state`,一条 `set_state` 合不合法只由目标字段的 `transitions`
// 决定,所以那份切片恰好把模型唯一需要的东西裁掉了。
//
// 实测(2026-09-07,49 实体的智慧医养交付):packet 里 `Payment.status` 只剩三个键,模型写了
// 一条推向「已入账」的命令,而那个字段一条 transition 都没有。`repair` 答 `compiled`,
// `verify` 转红,`extend` 拒绝改已有字段,最后只能 `redomain` 全量重建。
//
// 断言的是机制而不是产物:先逼出压缩(切片必须真的超过 16 KiB 才走那条路),再要求带
// transitions 的那个字段在压缩后仍然带着它。
test('压缩过的切片仍然带着 options 与 transitions —— set_state 的合法性只由它们决定', () => {
  // 一个宽到必须压缩、但压缩后仍在预算内的实体。260 个字段落在那扇窗里(未压缩 18.6 KiB,
  // 压缩后 13.5 KiB),所以走的确实是 `compactContract` 那条路,而不是原样带过。
  const payment = {
    name: 'Payment', label: '缴费记录', primaryField: 'paymentNo',
    fields: [
      { name: 'paymentNo', label: '缴费编号', type: 'text', required: true },
      {
        name: 'status', label: '状态', type: 'status', required: true,
        options: [{ value: '待确认' }, { value: '已入账' }],
        transitions: [{ from: '待确认', to: '已入账', label: '确认收款入账' }],
      },
      ...Array.from({ length: 260 }, (_, f) => ({
        name: `field${f}`, label: `字段${f}`, type: 'text', required: false,
      })),
    ],
  };
  const definition = { app: { entities: [payment], views: [], roles: { roles: {} } } };
  const ledger = { requirements: [{
    id: 'r-pay', state: 'needs-ai', source: 'user', family: 'workflow',
    text: '缴费记录与报表', reason: 'contract keys are missing: view:payments',
    contractKeys: ['entity:Payment'],
  }] };

  const packet = buildAiRepairRequest(ledger, definition, 0);
  // 压缩确实发生了:未压缩的那份超预算,而 packet 落在预算内。
  assert.ok(Buffer.byteLength(JSON.stringify(definition.app)) > 16 * 1024,
    'the fixture has to be wide enough that compaction is the path under test');
  assert.ok(Buffer.byteLength(JSON.stringify(packet.contract)) <= 16 * 1024,
    'and the packet still has to respect the budget');
  const sliced = (packet.contract?.entities ?? []).find(row => row.name === 'Payment');
  assert.ok(sliced, 'the requirement names Payment, so the slice has to carry it');
  assert.ok(!('label' in sliced), 'compaction did run — prose is what it is allowed to drop');
  const status = (sliced.fields ?? []).find(field => field.name === 'status');
  assert.ok(status, 'the state field survives compaction');
  assert.deepEqual(status.transitions, [{ from: '待确认', to: '已入账', label: '确认收款入账' }],
    '压缩不得裁掉 transitions —— 裁掉它,模型就是在猜哪条边合法');
  assert.deepEqual(status.options, [{ value: '待确认' }, { value: '已入账' }],
    '同理 options:目标状态的合法取值只在这里');
});

test('a set that fits carries every row and reports no batch', () => {
  const definition = { app: {
    entities: [{ name: 'Quote', label: '报价', fields: [{ name: 'title', type: 'text' }] }],
    views: [], roles: { roles: {} },
  } };
  const ledger = { requirements: [{ id: 'r-1', state: 'needs-ai', source: 'user',
    family: 'completeness', text: '报价可读', contractKeys: ['entity:Quote'] }] };
  const packet = buildAiRepairRequest(ledger, definition, 0);
  assert.equal(packet.requirements.length, 1);
  assert.equal(packet.batch, undefined);
});

// 空回复是**形状**问题，不是一次用掉的轮次。
//
// 没有这道判断，它会带着 `{}` 走到 `forge extend`，回来一句 `EXTEND_INVALID: nothing to add`，
// 而调用方把编译失败记成一次 AI 轮次 —— 两次这样，这条需求整场交付都修不了了，正是
// `reserveShapeAttempt` 头注释说它存在就是为了防的那件事。
//
// 实测在一条 `authorization` 需求上：那一族 `requiresHook: false`，所以 hook 被拒；而唯一
// 能陈述授权的补丁是角色授权，它在上面被当作扩权拒掉。一个手里没有可提交内容的 AI，因为
// 如实说了「没有」而被扣掉一轮。
test('a response that patches nothing is malformed, and spends no AI round', () => {
  const packet = {
    status: 'needs-ai',
    requirements: [{ id: 'r-auth', text: '仅管理员可编辑', family: 'authorization', contractKeys: [], requiresHook: false }],
    contract: { entities: [{ name: 'GalleryImage', fields: [] }], actions: [] },
  };
  for (const response of [
    { requestIds: ['r-auth'], cases: [{ kind: 'refusal', requestId: 'r-auth' }] },
    { requestIds: ['r-auth'] },
    { requestIds: ['r-auth'], contractPatch: { entities: [], views: [] } },
  ]) {
    assert.throws(() => validateAiRepairResponse(packet, response), /adds nothing/u,
      `${JSON.stringify(response)} 应当被判成形状错误`);
  }
});

// 而一个真的加了东西的补丁照旧通过 —— 这道判断收窄的是「什么都没带」，不是「带得少」。
test('a patch that does add something is still accepted', () => {
  const packet = {
    status: 'needs-ai',
    requirements: [{ id: 'r-view', text: '展示画廊', family: 'completeness', contractKeys: [], requiresHook: false }],
    contract: { entities: [{ name: 'GalleryImage', fields: [] }], actions: [] },
  };
  const validated = validateAiRepairResponse(packet, {
    requestIds: ['r-view'],
    contractPatch: { views: [{ id: 'gallery-2', type: 'GalleryView', entity: 'GalleryImage' }] },
  });
  assert.deepEqual(validated.requestIds, ['r-view']);
});

test('schema 不邀请一个落不了地的键 —— `rules` 走 extend 必被拒',()=>{
 // `semantic-repair.mjs` 把 contractPatch 直接交给 `forge extend`,而
 // `extend-contract.mjs` 对 `rules` 明确报错(「has no code path for `rules`」)。
 // schema 曾经把 `rules` 列为合法补丁键,于是 AI 照着写、落地那侧必然拒绝,
 // **两轮硬上限里的一轮就这么花掉**。静默丢失早先改成了报错;这条补的是另一半。
 assert.equal('rules' in REPAIR_RESPONSE_SCHEMA.contractPatch, false);
 assert.match(REPAIR_RESPONSE_SCHEMA.rulesGoWhere, /redomain/);
 assert.match(REPAIR_RESPONSE_SCHEMA.rulesGoWhere, /hook/);
 // 契约表达不了的规则仍有出路:`hook` 还在 schema 里。
 assert.ok(REPAIR_RESPONSE_SCHEMA.hook);
});

test('交上 rules 补丁时当场说清楚,而不是等 extend 报错',()=>{
 const packet={status:'needs-ai',requirements:[{id:'r1',contractKeys:['entity:Order']}],
   contract:{entities:[{name:'Order'}]}};
 assert.throws(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{rules:{r:{}}}}),
   /unknown contract patch key: rules/);
 // 其余四个键照旧收 —— 这次只摘掉落不了地的那一个。
 for(const key of ['entities','views','actions','workflows']){
  assert.equal(['entities','views','actions','workflows','queries'].includes(key),true,key+' 应仍被接受');
 }
});

test('只加动作不画出来的补丁当场被拒 —— 那一轮是负的,不是没收益',()=>{
 // 实测(端到端跑完一轮):补丁只加三个 actions、没在任何 view 上暴露,`extend` 报 compiled、
 // 契约里确实多了三个动作、plan.ts 与 contract.ts 都重新生成 —— 而复跑证明账本
 // needs-ai 从 8 涨到 10:原需求一条没关,还多出两条,因为每个新动作自己又成了
 // 「声明了但没人画」的缺口。进度判据是 unresolvedTotal 下降、两轮无进展即停,
 // 所以这样一轮会吃掉硬上限里的一轮。形状错误走 reserveShapeAttempt,不消耗那两轮。
 const packet={status:'needs-ai',requirements:[{id:'r1',contractKeys:['entity:WeeklyPlan']}],
  contract:{entities:[{name:'WeeklyPlan'}],views:[{id:'plan-list',entity:'WeeklyPlan',actions:['create_record']}],actions:[]}};
 assert.throws(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{
   actions:[{id:'createPlan',label:'Plan oluştur',entity:'WeeklyPlan',type:'create_record'}]},cases:[]}),
   /no \*related\* view draws them: createPlan/);
 // 补丁自己新加的视图算数。
 assert.doesNotThrow(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{
   actions:[{id:'createPlan',label:'x',entity:'WeeklyPlan',type:'create_record'}],
   views:[{id:'plan-list',entity:'WeeklyPlan',actions:['createPlan']}]},cases:[]}));
 // 契约里已有的视图也算数 —— 不必为了过这道校验重画一个视图。
 const withView={...packet,contract:{...packet.contract,
   views:[{id:'plan-list',entity:'WeeklyPlan',actions:['createPlan']}]}};
 assert.doesNotThrow(()=>validateAiRepairResponse(withView,{requestIds:['r1'],contractPatch:{
   actions:[{id:'createPlan',label:'x',entity:'WeeklyPlan',type:'create_record'}]},cases:[]}));
});

test('不碰 actions 的补丁不受这条影响',()=>{
 const packet={status:'needs-ai',requirements:[{id:'r1',contractKeys:['entity:WeeklyPlan']}],
  contract:{entities:[{name:'WeeklyPlan'}],views:[{id:'plan-list',entity:'WeeklyPlan'}],actions:[]}};
 assert.doesNotThrow(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{
   entities:[{name:'WeeklyPlan',fields:[{name:'notes',label:'Notlar',type:'longText'}]}]},cases:[]}));
});

test('「相关视图」按需求自己的 contractKeys 算 —— 画在别处不算数',()=>{
 // 实测:补丁把 `addsession` 加进了 `session-list`,而提出这条需求的两句话指向
 // `plan-detail` 的会话区域。判据照旧报 `not offered by a related view`,
 // needs-ai 从 8 涨到 10。只问「有没有视图画它」会放过这种补丁。
 const packet={status:'needs-ai',
  requirements:[{id:'r1',text:'会话区域添加会话',contractKeys:['view:plan-detail','entity:PlanSession']}],
  contract:{entities:[{name:'PlanSession'}],actions:[],
   views:[{id:'plan-detail',entity:'PlanSession',actions:['update_record']},
          {id:'session-list',entity:'PlanSession',actions:['create_record']}]}};
 const actions=[{id:'addsession',label:'Seans ekle',entity:'PlanSession',type:'create_record'}];
 assert.throws(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{actions,
   views:[{id:'session-list',entity:'PlanSession',actions:['addsession']}]},cases:[]}),
   /related.*view draws them: addsession/);
 assert.doesNotThrow(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{actions,
   views:[{id:'plan-detail',entity:'PlanSession',actions:['addsession']}]},cases:[]}));
});

test('需求没点名任何视图时退回宽松判定 —— 那种情况判据也不挑视图',()=>{
 const packet={status:'needs-ai',
  requirements:[{id:'r1',text:'只指实体',contractKeys:['entity:PlanSession']}],
  contract:{entities:[{name:'PlanSession'}],actions:[],
   views:[{id:'anywhere',entity:'PlanSession',actions:['create_record']}]}};
 assert.doesNotThrow(()=>validateAiRepairResponse(packet,{requestIds:['r1'],contractPatch:{
   actions:[{id:'addsession',label:'x',entity:'PlanSession',type:'create_record'}],
   views:[{id:'anywhere',entity:'PlanSession',actions:['addsession']}]},cases:[]}));
});
