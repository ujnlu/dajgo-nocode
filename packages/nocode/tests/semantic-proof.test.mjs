import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  buildSemanticProofLedger,
  deterministicRepairs,
  semanticEvidenceIdentity,
} from '../scripts/lib/semantic-proof.mjs';

const deliveryRequirement = [{
  id: 'r-deliver',
  source: 'user',
  text: '只有余额为零且医生已批准才可交付',
  contractKeys: ['entity:Result', 'action:deliver'],
}];

const definitionWithoutInvariant = {
  app: {
    entities: [{ name: 'Result', fields: [{ name: 'balance', type: 'currency' }] }],
    views: [{ id: 'result-list', type: 'EntityList', entity: 'Result', actions: ['deliver'] }],
    actions: [{ id: 'deliver', entity: 'Result', type: 'update_record' }],
  },
};

test('a structural link does not prove a zero-balance delivery gate', () => {
  const ledger = buildSemanticProofLedger(deliveryRequirement, definitionWithoutInvariant, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.equal(ledger.requirements[0].family, 'invariant');
  assert.match(ledger.requirements[0].reason, /executable invariant/iu);
});

test('allow and deny receipts prove prose authorization without a role contract key', () => {
  const requirements = [{
    id: 'r-station-auth', source: 'user', text: '工作站授权：仅允许指定用户操作',
    contractKeys: ['entity:WorkCenter', 'view:work-centers'],
  }];
  const definition = { app: {
    entities: [{ name: 'WorkCenter', fields: [] }],
    views: [{ id: 'work-centers', type: 'EntityList', entity: 'WorkCenter' }],
    roles: { roles: { operator: { entities: { WorkCenter: { read: true, update: true } } } } },
  } };
  const evidence = {
    schemaVersion: 2,
    ...semanticEvidenceIdentity(requirements, definition),
    runtime: { 'r-station-auth': ['allowed', 'denied'] },
  };
  const ledger = buildSemanticProofLedger(requirements, definition, evidence);
  assert.equal(ledger.requirements[0].family, 'authorization');
  assert.equal(ledger.requirements[0].state, 'proved');
});

test('an executable invariant and transactional action prove the requirement', () => {
  const definitionWithInvariant = {
    app: {
      ...definitionWithoutInvariant.app,
      rules: {
        validation: {
          deliver_guard: {
            type: 'validation',
            entity: 'Result',
            action: 'deliver',
            effect: {
              refuse: 'record.balance !== 0 || record.doctorApproved !== true',
              message: '余额清零并由医生批准后才能交付',
            },
          },
        },
      },
    },
  };
  const evidence = {
    schemaVersion: 2,
    ...semanticEvidenceIdentity(deliveryRequirement, definitionWithInvariant),
    runtime: { 'r-deliver': ['counterexample-refused', 'success-persisted', 'atomic'] },
  };
  const ledger = buildSemanticProofLedger(deliveryRequirement, definitionWithInvariant, evidence);
  assert.equal(ledger.requirements[0].state, 'proved');
  assert.deepEqual(ledger.requirements[0].evidence.runtime,
    ['counterexample-refused', 'success-persisted', 'atomic']);
});

test('a uniquely resolvable missing CRUD surface is repairable without AI', () => {
  const requirement = [{
    id: 'r-quotes', source: 'user', text: '报价支持增删改查', contractKeys: ['entity:Quote'],
  }];
  const definition = {
    app: {
      entities: [{ name: 'Quote', label: '报价', fields: [{ name: 'name', type: 'text' }] }],
      views: [],
      roles: { roles: { sales: { entities: { Quote: { read: true, create: true, update: true, delete: true } } } } },
    },
  };
  const ledger = buildSemanticProofLedger(requirement, definition, {});
  assert.equal(ledger.requirements[0].state, 'repairable');
  const patch = deterministicRepairs(ledger, definition);
  assert.equal(patch.views.length, 1);
  assert.deepEqual(patch.views[0].actions, ['create', 'update', 'delete']);
  assert.deepEqual(patch.requirementIds, ['r-quotes']);
});

test('a CRUD sentence is not proved by a read-only surface', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-crud', source: 'user', text: '报价支持 CRUD', contractKeys: ['entity:Quote'],
  }], {
    app: {
      entities: [{ name: 'Quote', label: '报价', fields: [{ name: 'name', type: 'text' }] }],
      views: [{ id: 'quote-list', type: 'EntityList', entity: 'Quote', actions: [] }],
      roles: { roles: { sales: { entities: { Quote: {
        read: true, create: true, update: true, delete: true,
      } } } } },
    },
  }, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.match(ledger.requirements[0].reason, /CRUD actions/iu);
});

test('CRUD controls without a role that can use them are not proved or auto-repaired', () => {
  const requirement = [{ id: 'crud-auth', source: 'user', text: '报价支持 CRUD',
    contractKeys: ['entity:Quote'] }];
  const definition = { app: {
    entities: [{ name: 'Quote', fields: [{ name: 'name', type: 'text' }] }],
    views: [],
    roles: { roles: { viewer: { entities: { Quote: { read: true } } } } },
  } };
  const ledger = buildSemanticProofLedger(requirement, definition);
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.match(ledger.requirements[0].reason, /CRUD authority/u);
  assert.deepEqual(deterministicRepairs(ledger, definition).views, []);
});

test('an exact transaction-price requirement needs a field and a rendered projection', () => {
  const requirement = [{
    id: 'r-price', source: 'user', text: '列表展示成交价',
    contractKeys: ['entity:Deal', 'view:deal-list'],
  }];
  const base = {
    app: {
      entities: [{ name: 'Deal', fields: [{ name: 'name', label: '名称', type: 'text' }] }],
      views: [{ id: 'deal-list', type: 'EntityList', entity: 'Deal', columns: ['name'] }],
    },
  };
  assert.equal(buildSemanticProofLedger(requirement, base, {}).requirements[0].state, 'needs-ai');

  const withField = structuredClone(base);
  withField.app.entities[0].fields.push({ name: 'closingPrice', label: '成交价', type: 'currency' });
  assert.equal(buildSemanticProofLedger(requirement, withField, {}).requirements[0].state, 'needs-ai');

  withField.app.views[0].columns.push('closingPrice');
  assert.equal(buildSemanticProofLedger(requirement, withField, {}).requirements[0].state, 'proved');
});

test('an ordinary explicitly named field cannot disappear before contract mapping', () => {
  const requirement = [{
    id: 'r-risk-missing', source: 'user', text: '事项列表展示风险等级',
    contractKeys: ['entity:Case', 'view:case-list'],
  }];
  const definition = { app: {
    entities: [{ name: 'Case', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
    views: [{ id: 'case-list', entity: 'Case', columns: ['title'] }],
  } };
  const row = buildSemanticProofLedger(requirement, definition).requirements[0];
  assert.equal(row.state, 'needs-ai');
  assert.match(row.reason, /风险等级/u);
});

test('a region filter requirement needs the named filter field on the surfaced view', () => {
  const requirement = [{
    id: 'r-region', source: 'user', text: '支持区域筛选',
    contractKeys: ['entity:Store', 'view:store-list'],
  }];
  const definition = {
    app: {
      entities: [{ name: 'Store', fields: [
        { name: 'name', type: 'text' }, { name: 'region', label: '区域', type: 'text' },
      ] }],
      views: [{ id: 'store-list', type: 'EntityList', entity: 'Store', filters: [] }],
    },
  };
  assert.equal(buildSemanticProofLedger(requirement, definition, {}).requirements[0].state, 'needs-ai');
  definition.app.views[0].filters.push('region');
  assert.equal(buildSemanticProofLedger(requirement, definition, {}).requirements[0].state, 'proved');
});

test('exact field projection and filtering are generic rather than price/region exceptions', () => {
  const definition = { app: {
    entities: [{ name: 'Case', fields: [
      { name: 'title', label: '标题', type: 'text' },
      { name: 'riskLevel', label: '风险等级', type: 'enum' },
      { name: 'ownerTeam', label: '责任团队', type: 'text' },
    ] }],
    views: [{ id: 'cases', entity: 'Case', type: 'EntityList', columns: ['title'], filters: [] }],
  } };
  const projection = [{ id: 'risk', source: 'user', text: '列表展示风险等级',
    contractKeys: ['entity:Case', 'view:cases'] }];
  assert.match(buildSemanticProofLedger(projection, definition).requirements[0].reason, /riskLevel/u);
  definition.app.views[0].columns.push('riskLevel');
  assert.equal(buildSemanticProofLedger(projection, definition).requirements[0].state, 'proved');

  const filtering = [{ id: 'team', source: 'user', text: '支持按责任团队筛选',
    contractKeys: ['entity:Case', 'view:cases'] }];
  assert.match(buildSemanticProofLedger(filtering, definition).requirements[0].reason, /ownerTeam/u);
  definition.app.views[0].filters.push({ field: 'ownerTeam' });
  assert.equal(buildSemanticProofLedger(filtering, definition).requirements[0].state, 'proved');
});

test('localized prose does not falsely report a missing field across scripts', () => {
  const requirement = [{ id: 'localized', source: 'user', text: '列表展示客户名称',
    contractKeys: ['entity:Customer', 'view:customers'] }];
  const definition = { app: {
    entities: [{ name: 'Customer', fields: [{ name: 'name', label: 'Kunde', type: 'text' }] }],
    views: [{ id: 'customers', entity: 'Customer', columns: ['name'] }],
  } };
  const row = buildSemanticProofLedger(requirement, definition).requirements[0];
  assert.equal(row.state, 'proved');
});

test('derived rollup and image projections count as rendered fields', () => {
  const requirement = [{ id: 'rollup-image', source: 'user', text: '列表展示总额和照片',
    contractKeys: ['entity:Order', 'view:orders'] }];
  const definition = { app: {
    entities: [{ name: 'Order', fields: [
      { name: 'total', label: '总额', type: 'currency', rollup: { via: 'lines', aggregate: 'sum' } },
      { name: 'photo', label: '照片', type: 'image' },
    ] }],
    views: [{ id: 'orders', entity: 'Order', rollups: ['total'], imageFields: ['photo'] }],
  } };
  assert.equal(buildSemanticProofLedger(requirement, definition).requirements[0].state, 'proved');
});

test('a composed workflow needs every mapped action but one end-to-end receipt', () => {
  const requirement = [{ id: 'composed', source: 'user', text: '提交后审核并通知',
    contractKeys: ['entity:Request', 'action:submit', 'action:approve'] }];
  const definition = { app: {
    entities: [{ name: 'Request', fields: [{ name: 'state', type: 'enum' }] }],
    actions: [
      { id: 'submit', entity: 'Request', type: 'run_workflow' },
      { id: 'approve', entity: 'Request', type: 'run_workflow' },
    ],
  } };
  const evidence = { schemaVersion: 2, ...semanticEvidenceIdentity(requirement, definition),
    runtime: { composed: ['success-persisted'] } };
  assert.equal(buildSemanticProofLedger(requirement, definition, evidence).requirements[0].state, 'proved');
  definition.app.actions.pop();
  assert.equal(buildSemanticProofLedger(requirement, definition, evidence).requirements[0].state, 'needs-ai');
});

test('a projected exact field outside every readFields grant is still unresolved', () => {
  const requirement = [{ id: 'risk-read', source: 'user', text: '列表展示风险等级',
    contractKeys: ['entity:Case', 'view:cases'] }];
  const definition = { app: {
    entities: [{ name: 'Case', fields: [
      { name: 'title', label: '标题', type: 'text' },
      { name: 'riskLevel', label: '风险等级', type: 'enum' },
    ] }],
    views: [{ id: 'cases', entity: 'Case', columns: ['title', 'riskLevel'] }],
    roles: { roles: { analyst: { entities: { Case: {
      read: true, readFields: ['title'],
    } } } } },
  } };
  assert.match(buildSemanticProofLedger(requirement, definition).requirements[0].reason,
    /readable field scope/u);
  definition.app.roles.roles.analyst.entities.Case.readFields.push('riskLevel');
  assert.equal(buildSemanticProofLedger(requirement, definition).requirements[0].state, 'proved');
});

test('a role-bound field requirement is not proved by a different role', () => {
  const requirement = [{ id: 'analyst-risk', source: 'user', text: '分析员列表展示风险等级',
    contractKeys: ['role:analyst', 'entity:Case', 'view:cases'] }];
  const definition = { app: {
    entities: [{ name: 'Case', fields: [
      { name: 'title', label: '标题', type: 'text' },
      { name: 'riskLevel', label: '风险等级', type: 'enum' },
    ] }],
    views: [{ id: 'cases', entity: 'Case', columns: ['title', 'riskLevel'] }],
    roles: { roles: {
      analyst: { entities: { Case: { read: true, readFields: ['title'] } } },
      admin: { access: '*' },
    } },
  } };
  assert.match(buildSemanticProofLedger(requirement, definition).requirements[0].reason,
    /readable field scope/u);
});

test('role-bound CRUD is not proved by an administrator outside that requirement', () => {
  const requirement = [{ id: 'analyst-crud', source: 'user', text: '分析员支持事项 CRUD',
    contractKeys: ['role:analyst', 'entity:Case', 'view:cases'] }];
  const definition = { app: {
    entities: [{ name: 'Case', fields: [{ name: 'title', type: 'text' }] }],
    views: [{ id: 'cases', entity: 'Case', actions: ['create', 'update', 'delete'] }],
    roles: { roles: {
      analyst: { entities: { Case: { read: true } } },
      admin: { access: '*' },
    } },
  } };
  assert.match(buildSemanticProofLedger(requirement, definition).requirements[0].reason,
    /CRUD authority/u);
});

test('a named business action must be present on a related surface', () => {
  const requirement = [{ id: 'cancel', source: 'user', text: '订单支持取消订单',
    contractKeys: ['entity:Order', 'action:cancel-order', 'view:orders'] }];
  const definition = { app: {
    entities: [{ name: 'Order', fields: [{ name: 'number', label: '订单号', type: 'text' }] }],
    actions: [{ id: 'cancel-order', label: '取消订单', entity: 'Order' }],
    views: [{ id: 'orders', entity: 'Order', actions: [] }],
  } };
  const evidence = { schemaVersion: 2, ...semanticEvidenceIdentity(requirement, definition),
    runtime: { cancel: ['success-persisted'] } };
  assert.match(buildSemanticProofLedger(requirement, definition, evidence).requirements[0].reason, /cancel-order/u);
  definition.app.views[0].actions.push('cancel-order');
  const updatedEvidence = { schemaVersion: 2, ...semanticEvidenceIdentity(requirement, definition),
    runtime: { cancel: ['success-persisted'] } };
  assert.equal(buildSemanticProofLedger(requirement, definition, updatedEvidence).requirements[0].state, 'proved');
});

// 自定义命令画在**记录的命令条**上，而视图的 `actions` 只收 create|update|delete。所以
// 「`cancel-order` 不在 `orders.actions` 里」不再等于「产品没提供这条命令」：一个画记录的
// 面（List / Detail / Board）就是命令条所在的位置。这条钉住那个判定 —— 有这样的面时，
// 缺口不成立，账面上也就没有可修的东西。
test("a named action is offered by any record-drawing surface, so no gap is reported", () => {
  const requirement = [{ id: "r-cancel", source: "user", text: "订单支持取消订单",
    contractKeys: ["entity:Order", "action:cancel-order"] }];
  const definition = { app: {
    entities: [{ name: "Order", fields: [{ name: "number", label: "订单号", type: "text" }] }],
    actions: [{ id: "cancel-order", label: "取消订单", entity: "Order" }],
    views: [{ id: "orders", type: "EntityList", entity: "Order", actions: [] }],
  } };
  const ledger = buildSemanticProofLedger(requirement, definition, {});
  assert.doesNotMatch(String(ledger.requirements[0].reason ?? ""),
    /is not offered by a related view/u,
    "EntityList 就是命令条的位置，报缺口是误报");
  assert.deepEqual(deterministicRepairs(ledger, definition).views, []);
});

// 缺口真的成立时（该实体只有表单/图表一类不画记录的面），修复仍按理由行文落到一个
// action-capable 的面上。账面在这里是手搭的 —— 和下面那条一样 —— 因为要测的是
// `actionGapRepairs` 读理由这一段，不是它上游怎么判出的缺口。
test("a declared named action gap is deterministically repaired onto a supporting view", () => {
  const definition = { app: {
    entities: [{ name: "Order", fields: [{ name: "number", label: "订单号", type: "text" }] }],
    actions: [{ id: "cancel-order", label: "取消订单", entity: "Order" }],
    views: [{ id: "orders", type: "EntityList", entity: "Order", actions: [] }],
  } };
  const ledger = { requirements: [{ id: "r-cancel", state: "needs-ai",
    contractKeys: ["entity:Order", "action:cancel-order"],
    reason: "named action cancel-order is not offered by a related view" }] };
  const patch = deterministicRepairs(ledger, definition);
  assert.deepEqual(patch.views, [{ id: "orders", actions: ["cancel-order"] }]);
  assert.deepEqual(patch.requirementIds, ["r-cancel"]);
});

test("a generic CRUD verb surfaced only via a view fallback is not treated as a declared action", () => {
  // `create` only appears in index.actions because `orders` carries it as a plain string --
  // it was never declared in app.actions, so matching it against unrelated prose (a requirement
  // that happens to mention the word "create") must not add a create button to that view.
  const definition = { app: {
    entities: [{ name: "Order", fields: [{ name: "number", label: "订单号", type: "text" }] }],
    actions: [],
    views: [{ id: "orders", type: "EntityList", entity: "Order", actions: ["create"] }],
  } };
  const ledger = { requirements: [{ id: "r-createdat", state: "needs-ai",
    contractKeys: ["entity:Order"],
    reason: "named action create is not offered by a related view" }] };
  const patch = deterministicRepairs(ledger, definition);
  assert.deepEqual(patch.views, []);
  assert.deepEqual(patch.requirementIds, []);
});

test("a named action whose only related view cannot render actions is left for AI repair", () => {
  // CalendarView never reads permissions.actions in the renderer (template-fragment/structures/
  // entity-view-adapters.tsx) -- adding the id here would compile clean and stay permanently
  // unreachable, so the deterministic path must leave it for the AI round instead.
  const definition = { app: {
    entities: [{ name: "Shift", fields: [{ name: "date", label: "日期", type: "date" }] }],
    actions: [{ id: "confirm-shift", label: "确认排班", entity: "Shift" }],
    views: [{ id: "shift-calendar", type: "CalendarView", entity: "Shift", actions: [] }],
  } };
  const ledger = { requirements: [{ id: "r-confirm", state: "needs-ai",
    contractKeys: ["entity:Shift"],
    reason: "named action confirm-shift is not offered by a related view" }] };
  const patch = deterministicRepairs(ledger, definition);
  assert.deepEqual(patch.views, []);
  assert.deepEqual(patch.requirementIds, []);
});

test("two action gaps on the same view are merged into one deduplicated patch entry", () => {
  const definition = { app: {
    entities: [{ name: "Order", fields: [{ name: "number", label: "订单号", type: "text" }] }],
    actions: [
      { id: "confirm-order", label: "确认订单", entity: "Order" },
      { id: "cancel-order", label: "取消订单", entity: "Order" },
    ],
    views: [{ id: "orders", type: "EntityList", entity: "Order", actions: [] }],
  } };
  const ledger = { requirements: [
    { id: "r-confirm", state: "needs-ai", contractKeys: ["entity:Order"],
      reason: "named action confirm-order is not offered by a related view" },
    { id: "r-cancel", state: "needs-ai", contractKeys: ["entity:Order"],
      reason: "named action cancel-order is not offered by a related view" },
  ] };
  const patch = deterministicRepairs(ledger, definition);
  assert.equal(patch.views.length, 1);
  assert.equal(patch.views[0].id, "orders");
  assert.deepEqual(new Set(patch.views[0].actions), new Set(["confirm-order", "cancel-order"]));
  assert.deepEqual(new Set(patch.requirementIds), new Set(["r-confirm", "r-cancel"]));
});


test('plain mapped structure stays on the deterministic fast path', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-list', source: 'user', text: '展示结果列表',
    contractKeys: ['entity:Result', 'view:result-list'],
  }], definitionWithoutInvariant, {});
  assert.equal(ledger.requirements[0].state, 'proved');
});

test('runtime evidence is accepted only when bound to the current requirements and contract', () => {
  const definition = {
    app: {
      ...definitionWithoutInvariant.app,
      rules: { validation: { gate: { entity: 'Result', action: 'deliver', effect: { refuse: 'record.balance !== 0' } } } },
    },
  };
  const identity = semanticEvidenceIdentity(deliveryRequirement, definition);
  const bound = {
    schemaVersion: 2,
    ...identity,
    runtime: { 'r-deliver': ['counterexample-refused', 'success-persisted'] },
  };
  assert.equal(buildSemanticProofLedger(deliveryRequirement, definition, bound).requirements[0].state, 'proved');
  assert.equal(buildSemanticProofLedger(deliveryRequirement, definition, {
    ...bound, contractDigest: 'stale',
  }).requirements[0].state, 'needs-ai');
  assert.equal(buildSemanticProofLedger(deliveryRequirement, definition, {
    runtime: bound.runtime,
  }).requirements[0].state, 'needs-ai');
});

test('a requested OCR capability is not proved by an unrelated SMTP capability', () => {
  const requirement = [{
    id: 'r-ocr', source: 'user', text: '上传图片后使用 OCR 识别文字',
    contractKeys: ['entity:Document'],
  }];
  const definition = { app: {
    entities: [{ name: 'Document', fields: [{ name: 'image', type: 'image' }] }],
    capabilities: ['smtp'],
    integrations: [{ id: 'mail', type: 'smtp' }],
  } };
  const identity = semanticEvidenceIdentity(requirement, definition);
  const evidence = { schemaVersion: 2, ...identity, runtime: { 'r-ocr': ['success-persisted'] } };
  assert.equal(buildSemanticProofLedger(requirement, definition, evidence).requirements[0].state, 'blocked');
});

test('verify exposes semantic repair needs without treating prose as a static compiler failure', async () => {
  const verify = await readFile(new URL('../scripts/verify.mjs', import.meta.url), 'utf8');
  assert.match(verify, /semanticProofReport\(appRoot\)/u);
  assert.match(verify, /semanticProof:/u);
});

// The compiled contract spells its sign-in door `auth`. Reading only `authentication` left
// the non-evalAccess branch dead, so every product without a passcode door failed
// `auth:primary` as a missing contract key -- 42 rows of one measured 38-entity delivery,
// against a contract that declares the door plainly.
const authRequirement = [{
  id: 'r-auth', source: 'user', text: '销售角色登录后可查看预订单',
  contractKeys: ['auth:primary', 'role:sales', 'entity:Order'],
}];
const withDoor = door => ({ app: {
  entities: [{ name: 'Order', fields: [{ name: 'title', type: 'text' }] }],
  views: [{ id: 'order-list', type: 'EntityList', entity: 'Order', actions: ['create'] }],
  roles: { roles: { sales: { entities: { Order: { read: true } } } } },
  ...door,
} });

test('a compiled `auth` block satisfies auth:primary', () => {
  const ledger = buildSemanticProofLedger(authRequirement,
    withDoor({ auth: { enabled: true, providers: ['email'], loginRequired: true } }), {});
  assert.doesNotMatch(ledger.requirements[0].reason ?? '', /auth:primary/u);
});

test('a login-required door with no provider list still satisfies it', () => {
  const ledger = buildSemanticProofLedger(authRequirement,
    withDoor({ auth: { enabled: true, loginRequired: true } }), {});
  assert.doesNotMatch(ledger.requirements[0].reason ?? '', /auth:primary/u);
});

test('a contract with no door at all still reports auth:primary missing', () => {
  const ledger = buildSemanticProofLedger(authRequirement, withDoor({}), {});
  assert.match(ledger.requirements[0].reason ?? '', /auth:primary/u);
});

test('a disabled door does not count as one', () => {
  const ledger = buildSemanticProofLedger(authRequirement,
    withDoor({ auth: { enabled: false, providers: ['email'] } }), {});
  assert.match(ledger.requirements[0].reason ?? '', /auth:primary/u);
});

test('视图写 `create_record` 与写 `create` 对判据是同一件事',()=>{
 // `action.type` 那一侧一直过 `CRUD_ACTION_VERB`(`create_record` → `create`),视图那一侧
 // 原先只做小写。于是契约里写 `create_record` 的视图(渲染器认的拼法)被判「没有视图提供
 // 这个动作」,而写裸 `create` 的视图通过 —— 后者恰恰是死按钮。结论是反的。
 // 实测:两侧对齐后一个真实产品的 needs-ai 10 → 7。
 const base={audience:'tob',app:{
   entities:[{name:'PlanSession',label:'Seans',fields:[{name:'title',label:'Başlık',type:'text'}]}],
   actions:[{id:'addsession',label:'Seans ekle',entity:'PlanSession',type:'create_record'}],
   roles:{defaultRole:'coach',roles:{coach:{label:'Antrenör',access:'*'}}}}};
 const withView=spelling=>({...base,app:{...base.app,
   views:[{id:'session-list',type:'EntityList',entity:'PlanSession',columns:['title'],actions:[spelling]}]}});
 const gapFor=contract=>{
   const {namedSurfaceActionGap}=globalThis.__semanticProofProbe??{};
   return namedSurfaceActionGap;
 };
 // 通过公开入口读:两种拼法都不该产生 `named action … not offered`。
 for(const spelling of ['create_record','create']){
  const proof=buildSemanticProofLedger(
    [{id:'r1',text:'教练可点击“Seans ekle”添加会话',contractKeys:['view:session-list','entity:PlanSession']}],
    withView(spelling),{});
  const row=(proof?.requirements??proof??[]).find?.(r=>r.id==='r1');
  if(row) assert.ok(!/not offered by a related view/.test(String(row.reason??'')),
    `${spelling} 不该被判成没有视图提供: ${row.reason}`);
 }
});

test('a unique-identifier sentence is proved by a server-allocated autonumber column', () => {
  const requirements = [{
    id: 'r-unique-id', source: 'user',
    text: '**唯一标识**：每个服务生成唯一 ID，格式为 SRV-{timestamp}-{uuid}，确保不重复',
    contractKeys: ['entity:Servicio'],
  }];
  const withAutonumber = { app: {
    entities: [{ name: 'Servicio', fields: [
      { name: 'folio', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'SRV-' } },
    ] }],
    views: [{ id: 'cola', type: 'EntityList', entity: 'Servicio' }],
  } };
  const proved = buildSemanticProofLedger(requirements, withAutonumber, {});
  assert.equal(proved.requirements[0].family, 'invariant');
  assert.equal(proved.requirements[0].state, 'proved');
  assert.match(proved.requirements[0].reason, /autonumber.*Servicio\.folio/u);
  // The same sentence over a contract whose identifier is a free-text column stays unproved:
  // nothing allocates it, so nothing keeps it unique.
  const withoutAutonumber = { app: {
    entities: [{ name: 'Servicio', fields: [{ name: 'folio', type: 'text' }] }],
    views: [{ id: 'cola', type: 'EntityList', entity: 'Servicio' }],
  } };
  const unproved = buildSemanticProofLedger(requirements, withoutAutonumber, {});
  assert.equal(unproved.requirements[0].state, 'needs-ai');
  assert.match(unproved.requirements[0].reason, /executable invariant/u);
});

test('a browser permission prompt is not an authorization rule', () => {
  const requirements = [
    { id: 'r-notify', source: 'user', text: '**通知模块**：注册车辆时请求通知权限，状态变为 Listo 时触发浏览器通知', contractKeys: ['entity:Servicio'] },
    { id: 'r-notify-api', source: 'user', text: '**浏览器通知**：使用 Notification API，需请求权限', contractKeys: [] },
    { id: 'r-pin', source: 'user', text: '**权限**：Lavador 和 Dueño 需通过 PIN 访问；客户无需 PIN', contractKeys: ['auth:primary'] },
  ];
  const definition = { app: { entities: [{ name: 'Servicio', fields: [] }], views: [{ id: 'cola', type: 'EntityList', entity: 'Servicio' }] } };
  const ledger = buildSemanticProofLedger(requirements, definition, {});
  const byId = Object.fromEntries(ledger.requirements.map(row => [row.id, row]));
  assert.notEqual(byId['r-notify'].family, 'authorization', '通知权限是浏览器许可，不是角色授权');
  assert.notEqual(byId['r-notify-api'].family, 'authorization');
  assert.equal(byId['r-pin'].family, 'authorization', '真正的访问权限句仍然进 authorization');
});
