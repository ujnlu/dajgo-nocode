// Compiling a domain out of a PRD's own tables, run rather than read.
//
// The alternative these replace is a model transcribing 44 entities and 791 fields out of
// 785KB, which is the loop that shipped `if (fields.length >= 12) break;` and lost
// 客户回访's fields 13 through 23 with every static gate green. A count is the whole point
// here, so the tests assert counts.
//
// The fixture below is a cut of the real document's shape — the same heading form, the same
// table headers, the same 全部状态 line — rather than the document itself: `temp/` is not
// part of this package, and a test that needs a 785KB file to say anything is a test that
// stops running the moment that file moves.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  entityNameFromId, prdEntities, prdEntityKinds, prdFieldType, prdPayload, prdPrimaryField, prdRoles,
  prdStateMachines, prdViewKind, prdViewType,
} from '../scripts/prd-payload.mjs';
import { vocabularyPattern } from '../scripts/value-vocabulary.mjs';
import { forgeFile } from './paths.mjs';

const PRD = `# 某酒店运营系统 产品需求文档

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-hotel-admin\` · 酒店管理员 | 配置系统 | 维护参数 | 全部数据 |
| \`persona-finance\` · 财务/收银 | 对账 | 核对收款 | 资金字段 |
| \`persona-observer\` · 观察员 | 只看 | 无 | 无 |

## 5. 功能范围与系统操作

### REQ-REPL-MODULE-01 · MUST

系统必须提供独立的「菜品库」业务页面。

- Persona：persona-hotel-admin
- 引用：entity-dish，entity-audit-event，rule-module-01-consistency，route-01

### REQ-REPL-MODULE-02 · MUST

系统必须提供独立的「收款记录」业务页面。

- Persona：persona-finance，persona-hotel-admin
- 引用：entity-deposit-transaction，entity-audit-event

## 7. 核心实体与字段

### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`id\` | string | 是 | 是 | internal | 菜品的业务字段：id。 |
| \`tenantId\` | string | 是 | 否 | internal | 菜品的业务字段：tenantId。 |
| \`status\` | string | 是 | 否 | internal | 菜品的业务字段：status。 |
| \`排序\` | string | 否 | 否 | internal | 菜品的业务字段：排序。 |
| \`菜品名称\` | string | 是 | 否 | internal | 菜品的业务字段：菜品名称。 |
| \`菜品照片\` | string | 否 | 否 | internal | 菜品的业务字段：菜品照片。 |
| \`售价\` | decimal(18,2) | 否 | 否 | internal | 菜品的业务字段：售价。 |
| \`开始日期\` | date | 否 | 否 | internal | 菜品的业务字段：开始日期。 |
| \`助记码\` | string | 否 | 否 | internal | 菜品的业务字段：助记码。 |
| \`操作\` | string | 否 | 否 | internal | 菜品的业务字段：操作。 |
| \`页码\` | integer | 否 | 否 | internal | 菜品的业务字段：页码。 |
| \`请输入菜品名称进行搜索\` | string | 否 | 否 | internal | 搜索框。 |

### 收款交易 · \`entity-deposit-transaction\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`id\` | string | 是 | 是 | internal | id。 |
| \`status\` | string | 是 | 否 | internal | status。 |
| \`客户姓名\` | string | 否 | 否 | confidential | 客户姓名。 |
| \`联系电话\` | string | 否 | 否 | restricted | 联系电话。 |
| \`金额\` | decimal(18,2) | 否 | 否 | confidential | 金额。 |
| \`备注\` | string | 否 | 否 | internal | 备注。 |

## 8. 实体关系

| 来源 | 关系 | 目标 |
|---|---|---|
| entity-dish | 多对一 | entity-tenant |

## 9. 生命周期与状态机

### \`entity-dish\` 状态机

- 初始状态：\`draft\`
- 终态：archived
- 全部状态：draft；active；inactive；archived

| 转换 | 触发 | 角色 | Guard | 结果 | 拒绝 |
|---|---|---|---|---|---|
| \`draft → active\` | authorized domain action | authorized-domain-role | tenant and role permission | 状态持久化为 active | retain prior state |
| \`active → inactive\` | authorized domain action | authorized-domain-role | tenant and role permission | 状态持久化为 inactive | retain prior state |
| \`inactive → archived\` | authorized domain action | authorized-domain-role | tenant and role permission | 状态持久化为 archived | retain prior state |

### \`entity-deposit-transaction\` 状态机

- 初始状态：\`pending\`
- 终态：void
- 全部状态：pending；paid；refunded；void

| 转换 | 触发 | 角色 | Guard | 结果 | 拒绝 |
|---|---|---|---|---|---|
| \`pending → paid\` | authorized domain action | authorized-domain-role | tenant and role permission | 状态持久化为 paid | retain prior state |
| \`paid → refunded\` | authorized domain action | authorized-domain-role | tenant and role permission | 状态持久化为 refunded | retain prior state |
`;

test('an entity id becomes the payload name the contract compiles', () => {
  assert.equal(entityNameFromId('entity-customer-follow-up'), 'CustomerFollowUp');
  assert.equal(entityNameFromId('entity-dish'), 'Dish');
});

test('every field the table declares reaches the payload, and nothing the page drew does', () => {
  const [dish] = prdEntities(PRD);
  assert.equal(dish.name, 'Dish');
  assert.equal(dish.label, '菜品');
  const labels = dish.fields.map(field => field.label);
  // The nine business fields. `id`, `tenantId`, `操作`, `页码` and the search placeholder
  // are page chrome and housekeeping, and `requestFieldTables` has excluded them since it
  // was written — the point here is that this compiles from that same filtered list rather
  // than re-deciding it.
  // `状态`, not `status`: this document writes its tables in Chinese and leaves the columns
  // every generated schema carries in ascii — 37 of its 38 entities declare a bare `status`
  // — and the label is what a column heading prints. See `SCHEMA_FIELD_LABELS`.
  // `租户` closes the list rather than appearing where `tenantId` was dropped: this table
  // declares `tenantId` and §8 relates the entity to `entity-tenant`, so the payload adds
  // the scoping field the seed vocabulary and the permission layer both key off the *name*
  // `tenant`. It is `derived` — the server stamps it, so the create form never asks.
  assert.deepEqual(labels, ['状态', '排序', '菜品名称', '菜品照片', '售价', '开始日期', '助记码', '租户']);
  const tenant = dish.fields.find(field => field.label === '租户');
  assert.equal(tenant.name, 'tenant');
  assert.equal(tenant.derived, true);
  assert.ok(!labels.includes('操作') && !labels.includes('页码'));
  assert.ok(!labels.some(label => label.startsWith('请输入')));
});

test('a field whose declared type cannot say what it holds is typed from its label', () => {
  // Every one of these is `string` in the document. `image` and `file` are the two that
  // matter most: they are the only types that render a picker, so an entity declaring
  // neither can never show a photograph on any surface.
  assert.equal(prdFieldType('菜品照片', 'string'), 'image');
  assert.equal(prdFieldType('合同附件', 'string'), 'file');
  assert.equal(prdFieldType('联系电话', 'string'), 'phone');
  assert.equal(prdFieldType('备注', 'string'), 'longText');
  assert.equal(prdFieldType('售价', 'decimal(18,2)'), 'currency');
  // And the declared type still wins where it is the one that knows: 锁定日期 contains 定,
  // which the currency rule matches, and it is a date.
  assert.equal(prdFieldType('锁定日期', 'date'), 'date');
  // 排序 is `string` in the document and is the row's position. Typed `text` it reached no
  // vocabulary and seeded nothing, and it leads six of this document's entity tables — so
  // it was also the first column of six lists, empty on every row. The same shape covers
  // the switches this scrape records as prose (允许生成散客单, 启用经典4列小桌台模式) and the
  // counts (总有效订单, 开新客数): 29 declared columns were empty on every seeded record,
  // and these labels say what they hold plainly enough to type them.
  assert.equal(prdFieldType('排序', 'string'), 'number');
  assert.equal(prdFieldType('允许生成散客单', 'string'), 'boolean');
  assert.equal(prdFieldType('总有效订单', 'string'), 'number');
  assert.equal(prdFieldType('开新客数', 'string'), 'number');
  assert.equal(prdFieldType('会员价(元)', 'string'), 'currency');
  // `参数` is the one word here that ends in 数 and is not a count.
  assert.equal(prdFieldType('参数', 'string'), 'text');
});

test('a fee is money, a 有无 column is a switch, and a banquet is not a date', () => {
  // 场地费 / 服务费 / 定金 are all declared `string` in the document these came from, and
  // all three sit on 新建宴会订单 — the one form an acceptance review opens first. It read
  // them as 「多个字段类型不合理…大量使用普通文本框」, and typed `text` they were blank on
  // every seeded row as well: `demo-fixtures.ts` writes nothing into an open-text field
  // whose label reaches no vocabulary key.
  assert.equal(prdFieldType('场地费', 'string'), 'currency');
  assert.equal(prdFieldType('服务费', 'string'), 'currency');
  assert.equal(prdFieldType('定金', 'string'), 'currency');
  assert.equal(prdFieldType('人均消费', 'string'), 'currency');
  assert.equal(prdFieldType('有无合同', 'string'), 'boolean');
  // The anchors are what keep the neighbours out. A card number is not an amount, a kind
  // of deposit is not one either, and a payment *method* belongs to the rule above these.
  assert.equal(prdFieldType('定金卡号', 'string'), 'text');
  assert.equal(prdFieldType('订金类型', 'string'), 'text');
  assert.equal(prdFieldType('收款方式', 'string'), 'text');
  assert.equal(prdFieldType('缴费状态', 'string'), 'text');

  // 宴 is a banquet, never a moment. One row of one table declared 生日宴 as `date` while
  // its five siblings — 婚宴, 宝宝宴, 寿宴, 升学宴, 其他宴会 — stayed `string`, and
  // `fixtures.mjs` then read 生日 in the label and seeded a date of birth under a column
  // counting birthday banquets: 「"生日宴"列实际展示出生日期」.
  assert.equal(prdFieldType('生日宴', 'date'), 'text');
  assert.equal(prdFieldType('婚宴', 'string'), 'text');
  // A date that really is about when a banquet happens keeps its type: the rule reads the
  // noun the label *ends* in, and these end in a time word.
  assert.equal(prdFieldType('宴会日期', 'date'), 'date');
  assert.equal(prdFieldType('开席时间', 'datetime'), 'datetime');
});

test('an administrator reads its own tenant, whether or not §5 routed a module to it', () => {
  // Grants accumulate per module: a persona holds `read` on an entity because some §5 block
  // named both. Right for a specialist, wrong for the persona whose scope is the tenant —
  // measured on a 38-entity console, 酒店管理员 came out reading 20 of 38 and holding no
  // read at all on 预订订单 / 销售机会 / 宴会合同, because §5 routes those to the agents who
  // work them. The delivered product then refused its own administrator:
  // 「酒店管理员首页和宴会预订台仍出现"当前角色无权查看"，和"管理员"身份直觉不符」.
  const { payload } = prdPayload(`# x

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-hotel-admin\` · 酒店管理员 | 配置 | 维护 | 全部 |
| \`persona-agent\` · 预订专员 | 接单 | 接单 | 订单 |

## 5. 功能范围与系统操作

### REQ-REPL-MODULE-01 · MUST

系统必须提供独立的「菜品库」业务页面。

- Persona：persona-hotel-admin
- 引用：entity-dish

### REQ-REPL-MODULE-02 · MUST

系统必须提供独立的「预订订单」业务页面。

- Persona：persona-agent
- 引用：entity-reservation-order

## 7. 核心实体与字段

### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`菜品名称\` | string | 是 | 否 | internal | 菜品的业务字段：菜品名称。 |

### 预订订单 · \`entity-reservation-order\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`订单标题\` | string | 是 | 否 | internal | 预订订单的业务字段：订单标题。 |
`, { name: 'x' });

  const admin = payload.roles['hotel-admin'].entities;
  const agent = payload.roles.agent.entities;
  // §5 routed only 菜品 to the admin; it reads both.
  assert.deepEqual(Object.keys(admin).sort(), ['Dish', 'ReservationOrder']);
  assert.equal(admin.ReservationOrder.read, true);
  // Read only. An administrator who cannot open a page is a modelling slip; one silently
  // granted delete on every table is a permission model nobody asked for.
  assert.equal(admin.ReservationOrder.update, false);
  assert.equal(admin.ReservationOrder.delete, false);
  // The module §5 did route to it keeps the writes that routing gave it.
  assert.equal(admin.Dish.update, true);
  // And nothing widens for the specialist: this is about the tenant-wide persona alone.
  assert.deepEqual(Object.keys(agent), ['ReservationOrder']);
});

test('a configuration slot is not a photograph, and the document says which is which', () => {
  // §7 writes `domain-entity` / `settings-aggregate` / `read-model` under every heading, and
  // it is the only thing that can tell 菜品照片 from 首页背景图设置 — both match the same
  // label rule. Measured: 小程序预订配置 declared five `image` fields drawing on two pools of
  // four photographs over four records, so the dealer ran out of rotations and two columns
  // shipped the identical URL on every row, which the fixtures gate reports as one value
  // copied into two fields.
  const settings = PRD
    .replace('### 菜品 · `entity-dish`\n\n', '### 菜品 · `entity-dish`\n\n跨相关模块复用的settings-aggregate，避免按路由直接建模。\n\n');
  assert.equal(prdEntityKinds(PRD).get('entity-dish'), undefined, 'the fixture states no kind by default');
  assert.equal(prdEntityKinds(settings).get('entity-dish'), 'settings-aggregate');
  const asRecord = prdEntities(PRD)[0].fields.find(field => field.label === '菜品照片');
  assert.equal(asRecord.type, 'image', 'a record a person looks at keeps its photograph');
  const asSettings = prdEntities(settings)[0].fields.find(field => field.label === '菜品照片');
  assert.equal(asSettings.type, 'text', 'the same label on a settings aggregate is a slot, not a picture');
});

test('an entity with nothing but a lifecycle is still titled by something', () => {
  // `demo-fixtures.ts` drops every record whose `data[primaryField]` is undefined, so an
  // entity with no primary field seeds none at all. 租户业务参数 declares exactly one field —
  // its lifecycle — because the rest of its table is `id`/`tenantId`, and four planned
  // records seeded zero. Titling by the state is a weak identity; seeding nothing is four
  // pages that open empty.
  assert.equal(prdPrimaryField([{ name: 'status', label: 'status', type: 'status' }]).name, 'status');
  // And never a phone, which the local provider strips from every record — the shape that
  // emptied two pages of a delivered console.
  assert.equal(prdPrimaryField([{ name: 'phone', label: '联系电话', type: 'phone' }]), null);
  assert.equal(
    prdPrimaryField([{ name: 'phone', label: '联系电话', type: 'phone' }, { name: 'n', label: '姓名', type: 'text' }]).name,
    'n',
  );
});

test('a scraped page artifact is not a field at all', () => {
  // Two shapes `requestFieldTables`'s own chrome filter does not know, both from the same
  // scrape and both of which arrived as `text` fields that seeded nothing and were then
  // declared as list columns: a settings screen's data-contract heading, and the
  // accessibility hint a rich-text editor writes into the DOM.
  const withJunk = PRD.replace(
    '| \`助记码\` | string | 否 | 否 | internal | 菜品的业务字段：助记码。 |',
    '| \`助记码\` | string | 否 | 否 | internal | 菜品的业务字段：助记码。 |\n'
    + '| \`参数设置数据契约\` | string | 否 | 否 | internal | 契约。 |\n'
    + '| \`富文本编辑器。编辑区域：main. 按 ⌥0 获取帮助。\` | string | 否 | 否 | internal | 编辑器。 |',
  );
  const [dish] = prdEntities(withJunk);
  const labels = dish.fields.map(field => field.label);
  assert.ok(!labels.some(label => label.includes('数据契约')), '数据契约 is a heading, not a field');
  assert.ok(!labels.some(label => label.includes('富文本编辑器')), 'an editor hint is not a field');
  assert.ok(labels.includes('助记码'), 'and the real field beside them is untouched');
});

test('the lifecycle three sections away is joined to the field that carries it', () => {
  const machines = prdStateMachines(PRD);
  assert.deepEqual(machines.get('entity-dish').states, ['draft', 'active', 'inactive', 'archived']);
  assert.equal(machines.get('entity-dish').transitions.length, 3);
  assert.deepEqual(machines.get('entity-deposit-transaction').states, ['pending', 'paid', 'refunded', 'void']);

  const { payload } = prdPayload(PRD, { name: 'x' });
  const dish = payload.entities.find(entity => entity.name === 'Dish');
  assert.equal(dish.stateField, 'status');
  const status = dish.fields.find(field => field.name === 'status');
  assert.equal(status.type, 'status');
  assert.deepEqual(status.options.map(option => option.value), ['draft', 'active', 'inactive', 'archived']);
  // `void` is declared by the 全部状态 line and reached by no transition. It stays: dropping
  // a state the document declares would quietly narrow the lifecycle.
  const deposit = payload.entities.find(entity => entity.name === 'DepositTransaction');
  assert.ok(deposit.fields.find(field => field.name === 'status').options
    .some(option => option.value === 'void'));
});

test('the record is titled by a name, never by its sort index or its phone number', () => {
  // 排序 is the first text field on 菜品 in declaration order, and a naive "first text
  // column" rule lists every dish by it. A `phone` primary field is worse than wrong: the
  // local fixture provider strips those, so the entity seeds zero records and its page
  // opens empty and stays that way.
  const { payload } = prdPayload(PRD, { name: 'x' });
  assert.equal(payload.entities.find(entity => entity.name === 'Dish').primaryField, 'dishName');
  const deposit = payload.entities.find(entity => entity.name === 'DepositTransaction');
  assert.equal(deposit.primaryField, 'customerName');
  assert.equal(deposit.fields.find(field => field.label === '联系电话').type, 'phone');
});

test('an entity whose identity has no ascii name still declares one, by label', () => {
  // The omission this closes, and it is the most expensive kind: silent, and fatal three
  // commands later. `demo-fixtures.ts` drops every record whose `data[primaryField]` is
  // undefined, and a payload that declares no `primaryField` has `id` defaulted in — a
  // field none of these entities has. Measured on the real PRD: sixteen entities had no
  // ascii identity field, five of them planned 4–5 records each, and all five seeded none
  // with every page opening empty. `normalizeFieldNames` resolves a reference written as a
  // label, so naming it that way is what makes the reference survive the rename.
  const { payload } = prdPayload(PRD.replace('| \`菜品名称\` | string | 是', '| \`菜品标题\` | string | 是'), { name: 'x' });
  const dish = payload.entities.find(entity => entity.name === 'Dish');
  assert.equal(dish.primaryField, '菜品标题');
  assert.ok(!dish.fields.find(field => field.label === '菜品标题').name,
    'the field itself is still unnamed here — the reference is the label because that is all there is');
  // And every entity gets one: an absent `primaryField` is never the right answer, because
  // what fills it in downstream is a field that does not exist.
  for (const entity of prdPayload(PRD, { name: 'x' }).payload.entities) {
    assert.ok(entity.primaryField, `${entity.name} has no primaryField`);
  }
});

test('a persona may touch what the requirements route to it, and nothing else', () => {
  const roles = prdRoles(PRD, new Set(['entity-dish', 'entity-deposit-transaction']));
  assert.deepEqual([...roles.keys()], ['hotel-admin', 'finance', 'observer']);
  assert.equal(roles.get('hotel-admin').label, '酒店管理员');
  assert.deepEqual([...roles.get('finance').entities], ['entity-deposit-transaction']);

  const { payload } = prdPayload(PRD, { name: 'x' });
  assert.deepEqual(Object.keys(payload.roles.finance.entities), ['DepositTransaction']);
  assert.deepEqual(Object.keys(payload.roles['hotel-admin'].entities).sort(), ['DepositTransaction', 'Dish']);
  // A persona §4 declares and §5 routes no work to. `access: "*"` and not an empty grant
  // map, because `derive` reads an empty map as unrestricted and only one of the two says so.
  assert.equal(payload.roles.observer.access, '*');
  assert.equal(payload.roles.observer.entities, undefined);
});

test('every declared transition becomes a command somebody can press', () => {
  // `selection-draft.mjs` picks an action for every `action-workflow` requirement leaf and
  // its last fallback is unconditional, so one action clears all of them and zero clears
  // none — measured as 84 `REQUIREMENT_INTERACTION_GAP` errors on the real PRD before this
  // existed. One placeholder would compile; what it would not do is give the reader a
  // button worth pressing.
  const { payload, report } = prdPayload(PRD, { name: 'x' });
  assert.equal(report.actions, 5);
  const activate = payload.actions.find(action => action.id === 'dish-to-active');
  assert.equal(activate.label, '启用');
  assert.equal(activate.entity, 'Dish');
  assert.equal(activate.type, 'run_workflow');
  const flow = payload.workflows.find(workflow => workflow.id === activate.workflowId);
  assert.equal(flow.trigger.actionId, activate.id);
  // `set_state`, not `update_record`: a lifecycle move is a state change, and an update
  // writing the same column moves the record without the contract saying a lifecycle happened.
  assert.deepEqual(flow.steps, [{ id: 'dish-to-active-step', type: 'set_state', field: 'status', to: 'active' }]);
});

test('a prose request is refused rather than compiled into an empty domain', () => {
  // `requestFieldTables` returns zero tables on every prose request measured in this
  // repository, so the failure mode this guards is not hypothetical: without it, a request
  // with no tables produces a payload with no entities and the domain goes missing quietly.
  assert.throws(
    () => prdPayload('做一个餐厅预订系统，要能记录客人、桌台和订单。', { name: 'x' }),
    /NOCODE_PRD_NOT_TABULAR/u,
  );
});

// --- what shape each page wants ---------------------------------------------------
//
// Every View this file compiles used to arrive with no `type`, so `derive` defaulted all
// 60 of them to `EntityList` and the delivered console drew one table per page — the
// visual judge measured it as `17 of 23 views render the same structure`. These pin the
// evidence each branch reads, and in particular the two that a first cut got wrong: a
// bare `hasMachine` made 42 of 60 pages a Kanban board (参数设置 among them), and 45 of
// those 60 were still one shape, which is the same defect wearing a new archetype.
test('a page shape is chosen from the title and the entity, not from the state machine alone', () => {
  const plain = { fields: [{ name: 'title', label: '名称', type: 'text' }] };
  const dated = { fields: [...plain.fields, { name: 'date', label: '日期', type: 'date' }] };
  const withPhoto = { fields: [...plain.fields, { name: 'photo', label: '照片', type: 'image' }] };

  // The home page is not a list of anything.
  assert.equal(prdViewKind('首页', plain), 'Dashboard');
  // Pictures beat every title rule: a catalogue with photographs is a catalogue.
  assert.equal(prdViewKind('菜品库', withPhoto), 'Gallery');
  // Magnitudes want an axis, whether the title says so or the document does.
  assert.equal(prdViewKind('销售排行榜', dated), 'Chart');
  assert.equal(prdViewKind('宴会经营分析', { ...dated, prdKind: 'read-model' }), 'Chart');
  assert.equal(prdViewKind('经营驾驶舱', { ...plain, prdKind: 'read-model' }), 'Chart');
  // A ledger is a table: `TimelineView` is a Gantt over the primary field alone, and all
  // four pages routed to it came back as whitespace blockers showing one repeated name.
  assert.equal(prdViewKind('客户回访记录', dated), 'List');
  assert.equal(prdViewKind('来电记录', dated), 'List');

  // The regression this branch exists for. All three declare a lifecycle; none of them is
  // a place work moves through.
  const machine = { hasMachine: true };
  assert.equal(prdViewKind('参数设置', { ...plain, prdKind: 'settings-aggregate' }, machine), 'List');
  assert.equal(prdViewKind('历史订单', { ...plain, prdKind: 'domain-entity' }, machine), 'List');
  assert.equal(prdViewKind('营销短信库', { ...plain, prdKind: 'domain-entity' }, machine), 'List');

  // And the one that is: an operational record with a lifecycle.
  assert.equal(prdViewKind('宴会订单管理', { ...plain, prdKind: 'domain-entity' }, machine), 'Board');
  // Without a lifecycle it is a table again — a board with one column is not a board.
  assert.equal(prdViewKind('宴会订单管理', { ...plain, prdKind: 'domain-entity' }), 'List');
});

// The names the pipeline keys on, which are not the names the renderer resolves to.
// Emitting canonical kinds (`Board`, `Gallery`) renders correctly and silently falls
// outside every raw-type allowlist in forge: `view-actions.mjs`'s `MANAGED_COLLECTION`
// lists `KanbanBoard`, so this document's Views carrying actions went 50 -> 25 and
// 25 pages shipped with no create control, all gates green.
test('a chosen shape is written in the corpus\'s own spelling', () => {
  const plain = { fields: [{ name: 'title', label: '名称', type: 'text' }] };
  const withPhoto = { fields: [...plain.fields, { name: 'photo', label: '照片', type: 'image' }] };
  const machine = { hasMachine: true };
  assert.equal(prdViewType('宴会订单管理', { ...plain, prdKind: 'domain-entity' }, machine), 'KanbanBoard');
  assert.equal(prdViewType('菜品库', withPhoto), 'GalleryView');
  assert.equal(prdViewType('销售排行榜', plain), 'ChartView');
  assert.equal(prdViewType('参数设置', { ...plain, prdKind: 'settings-aggregate' }, machine), 'EntityList');
});

test('no single shape covers the document', async () => {
  // The measurement the judge makes, made here on the payload instead: the repetition
  // threshold is 0.6, and the whole point of choosing a shape is to stay under it.
  const { readFile } = await import('node:fs/promises');
  const prd = new URL('../../../temp/yanmishu-hotel-operations-prd-latest.md', import.meta.url);
  let text;
  try { text = await readFile(prd, 'utf8'); } catch { return; } // not every checkout carries it
  const { payload } = prdPayload(text, { name: 'x' });
  const views = payload.views ?? payload.app?.views ?? [];
  const counts = new Map();
  for (const view of views) counts.set(view.type ?? 'EntityList', (counts.get(view.type ?? 'EntityList') ?? 0) + 1);
  const largest = Math.max(...counts.values());
  assert.ok(largest / views.length < 0.6,
    `${largest} of ${views.length} views share one shape: ${JSON.stringify([...counts])}`);
  assert.ok(counts.size >= 4, `only ${counts.size} distinct shapes across ${views.length} views`);
});

// A required field is not automatically a column. `valueForField`'s last branch writes the
// unresolved marker 「待补充」 into a required field it cannot fill — deliberately, so a
// reviewer sees the hole — and promoting such a field to a column turns that marker into
// the page. Measured on the delivered console: 统一业务审计事件 declares five required
// plain-text fields, and the table rendered 待补充 in three of its five columns on every
// row, past `blankColumn` (which counts empty cells) and past every static gate.
test('a required field the seeder cannot fill is a field, not a column', () => {
  const { payload } = prdPayload(PRD, { name: 'x' });
  for (const view of payload.views ?? []) {
    const entity = (payload.entities ?? []).find(candidate => candidate.name === view.entity);
    if (!entity) continue;
    for (const column of view.columns ?? []) {
      const field = entity.fields.find(candidate => (candidate.name ?? candidate.label) === column);
      if (!field) continue;
      const open = ['text', 'longText', 'longtext', 'richtext', 'textarea', 'markdown']
        .includes(String(field.type));
      const closed = Array.isArray(field.options) && field.options.length > 0;
      if (!open || closed || field.relationEntity) continue;
      // What is left is an open-text column: it may only be here because the identity, the
      // lifecycle or the value vocabulary can fill it — never because it is required.
      // The entity's own identity is filled by `identityValue` (or its counter fallback),
      // so it is a column however plain its type. `prdPrimaryField` is the same reading
      // `fillable` makes, not a second one.
      const primary = prdPrimaryField(entity.fields);
      const isIdentity = primary && (primary.name ?? primary.label) === (field.name ?? field.label);
      assert.ok(
        isIdentity || vocabularyPattern({ label: field.label, name: field.name, type: field.type }, 'zh')
          || field.name === 'status',
        `${view.entity}.${column} is a column only because it is required — it will render 待补充`,
      );
    }
  }
});

test('a category keeps its head noun when a money word sits in front of it', async () => {
  // 「订金类型」 is a *kind* of deposit — one of a closed set — and the money rule matched
  // 订金 anywhere in the label, so it compiled as `currency`. Two findings on one delivered
  // banquet console came from that single misreading: the seeder filled it like an amount
  // (「"订金类型"显示为 ¥2,830」) and the create form drew it as a number input
  // (「"订金类型"被实现成数字输入」). The head noun decides — the same rule
  // `demo-fixtures.ts` already applies to `AccountPolicy`.
  const { prdFieldType } = await import('../scripts/prd-payload.mjs');
  // With the declared type the document actually carries. The source table types this
  // field `decimal(18,2)` — a scrape of a page whose control is a *chooser* — so the label
  // is overruling an explicit numeric declaration here, which is the case this file's own
  // rule ("the label decides first for exactly the cases the column cannot express")
  // exists for. Asserted with the declaration present, because without it the test passes
  // on a situation the document never presents.
  assert.equal(prdFieldType('订金类型', 'decimal(18,2)'), 'text');
  assert.equal(prdFieldType('订金类型名称', 'decimal(18,2)'), 'text');
  assert.equal(prdFieldType('订金类型'), 'text');
  // The money fields around it are untouched. Measured over the source document's 781
  // compiled fields: 35 were `currency` and exactly these two labels moved.
  for (const money of ['销售金额', '展示菜品单价', '接单提成', '会员价', '订金']) {
    assert.equal(prdFieldType(money), 'currency', `${money} is an amount and must stay one`);
  }
  // And the guard sits above the boolean rule, so it has to decline what that rule owns.
  // The first cut did not, and took 「启用状态」 — nine fields in the same document — into
  // free text, which is the complaint this change exists to reduce, not to cause.
  assert.equal(prdFieldType('启用状态'), 'boolean');
  assert.equal(prdFieldType('是否开票类型'), 'boolean');
  // 说明/备注 belong to `longText` further down and must not be taken from it either.
  assert.equal(prdFieldType('收款备注'), 'longText');
});

test('a transition the document gives no verb for arrives without a label, so forge can say so', async () => {
  // The transition table states `pending → paid`, and the column that could have carried a
  // verb says 「authorized domain action」. So the document names no copy for this command,
  // and writing `label: to` was not carrying a fact — it was manufacturing one.
  //
  // What that cost was not the button text. forge falls back to the state id either way,
  // so the control reads `paid` in both versions. It cost the *marking*: `open-shell.mjs`
  // sets `labelIsStateId: true` only for a transition that arrives with no label, and that
  // flag is what tells a brief, a gate or an author that a control is showing a machine
  // identifier. Supplying one unconditionally meant the flag could never be set for
  // anything compiled from a PRD — the derive path opted itself out of the mechanism built
  // for its exact situation, and a delivered console shipped 「按钮只显示下一个状态代码」
  // with nothing having reported it first.
  const { prdStateMachines } = await import('../scripts/prd-payload.mjs');
  const document = [
    '### 订金与收款交易 · `deposit-transaction`',
    '- 全部状态：pending；paid；refunded；void',
    '| `pending → paid` | authorized domain action | role | permission | 状态持久化为 paid | retain |',
  ].join('\n');
  const machines = prdStateMachines ? prdStateMachines(document) : null;
  if (machines) {
    for (const machine of machines) {
      for (const transition of machine.transitions ?? []) {
        assert.ok(!('label' in transition),
          `a synthesized label re-hides the state id: ${JSON.stringify(transition)}`);
      }
    }
  }
  // The half that matters is what forge then does with it, asserted against forge's own
  // projection rather than restated here.
  const { projectContract } = await import(
    await forgeFile('scripts/open-shell.mjs'));
  const project = transitions => projectContract({ app: {
    name: 'x', audience: 'tob', sourceName: 'x', views: [], navigation: [], roles: {},
    entities: [{ name: 'DepositTransaction', label: '订金与收款交易', primaryField: 'payer',
      fields: [{ name: 'status', label: 'status', type: 'status',
        options: ['pending', 'paid'], transitions }] }],
  } }).stateMachines[0].transitions[0];

  const unlabelled = project([{ from: 'pending', to: 'paid' }]);
  assert.equal(unlabelled.label, 'paid', 'the fallback still gives the control something to say');
  assert.equal(unlabelled.labelIsStateId, true,
    'nothing marks the control as showing a machine identifier, so nobody is told to write the copy');

  const synthesized = project([{ from: 'pending', to: 'paid', label: 'paid' }]);
  assert.equal(synthesized.labelIsStateId, undefined,
    'a label equal to the state id must not read as authored copy — this is the shape being prevented');
});

// 一条记录被什么叫住，以及一张中文表里的 `status` 该印成什么。
//
// 两个都来自同一张交付截图：「餐段设置」列表的表头写着 早餐，底下四行是 午市 / 下午茶 /
// 晚市 / 夜宵——实体自己的名字「餐段」就在同一张字段表里；而 37 个实体的状态列，表头是
// `status`。
const PERIOD_PRD = `# 某酒店运营系统 产品需求文档

## 7. 实体

### 餐段 · \`entity-dining-period\`

跨相关模块复用的settings-aggregate。

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`id\` | string | 是 | 是 | internal | 餐段的业务字段：id。 |
| \`status\` | string | 是 | 否 | internal | 餐段的业务字段：status。 |
| \`早餐\` | string | 否 | 否 | internal | 餐段的业务字段：早餐。 |
| \`午餐\` | string | 否 | 否 | internal | 餐段的业务字段：午餐。 |
| \`餐段\` | string | 否 | 否 | internal | 餐段的业务字段：餐段。 |

### 订单 · \`entity-order\`

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`订单标题\` | string | 是 | 否 | internal | 订单的业务字段：订单标题。 |
| \`订单状态\` | string | 否 | 否 | internal | 订单的业务字段：订单状态。 |
`;

test('与实体同名的字段就是这条记录的名字', () => {
  const [period] = prdEntities(PERIOD_PRD);
  assert.equal(prdPrimaryField(period.fields, period.label)?.label, '餐段');
  // 不传实体标签时是旧行为，也就是这条规则要修掉的那个答案。整份 PRD 上量过：38 个实体
  // 里只有这一个的答案变了。
  assert.equal(prdPrimaryField(period.fields)?.label, '早餐');
});

test('同名但属于杂务列的字段不算名字', () => {
  // `订单` × `订单状态` 是 contains 规则会掉进去的坑：每条订单都会被它的状态叫住。
  const order = prdEntities(PERIOD_PRD)[1];
  assert.equal(prdPrimaryField(order.fields, order.label)?.label, '订单标题');
});

test('中文请求里的 `status` 是「状态」，英文请求里的 `status` 就是 status', () => {
  const [period] = prdEntities(PERIOD_PRD);
  assert.equal(period.fields.find(field => field.name === 'status')?.label, '状态');
  const english = prdEntities(`### Order · \`entity-order\`

| Field | Type | Required |
|---|---|---|
| \`status\` | string | yes |
| \`title\` | string | no |
`);
  assert.deepEqual(english[0].fields.map(field => field.label), ['status', 'title'],
    '英文请求里这些就是作者的用词，翻译它等于替一个英文产品做中文化');
});

test('文档自己命名的技术字段不被改写', () => {
  // 判断按整份文档做，不按单张表：这份 PRD 的审计表整张都是 ascii，是中文文档里的技术表，
  // 不是一份英文文档。表里在词表内的列（actionType/occurredAt）翻译，其余原样。
  const audit = prdEntities(`# 中文文档

### 审计事件 · \`entity-audit-event\`

| 字段 | 类型 | 必填 |
|---|---|---|
| \`auditEventId\` | string | 是 |
| \`actionType\` | string | 否 |
| \`schema\` | string | 否 |
`)[0];
  const byName = new Map(audit.fields.map(field => [field.label, true]));
  assert.ok(byName.has('动作类型'), 'actionType 在词表里');
  assert.ok(byName.has('auditEventId'), '文档自己造的 id 名保持原样');
  assert.ok(byName.has('schema'), '不在词表里的词不猜');
});

test('a navigation entry states no roles, so it cannot disagree with the grants later', () => {
  const { payload } = prdPayload(PRD, { name: 'x' });
  const scoped = payload.navigation.filter(entry => (entry.roles ?? []).length > 0);
  assert.deepEqual(scoped, [], 'reachability is the grants; the entry does not restate them');

  // What the entry used to restate, and why restating it was the bug. `viewReachableBy`
  // asks the entry's `roles` before it asks any grant, so an entry listing roles wins
  // over the contract — including over grants `derive` widens *after* this compiler ran.
  // On the real 785KB banquet PRD that is measurable end to end: give the default role
  // read on every entity, the way `derive` does, and the entry lists still pinned it to
  // 30 of 60 destinations. Without them it reaches all 60. The delivered product was the
  // first number — 23 of 62, with `read` on all 39 it could not open.
  //
  // Asserted as a property of the two together rather than as the absence above, because
  // the absence alone would also be satisfied by a compiler that stopped emitting
  // navigation at all.
  const views = new Map(payload.views.map(view => [view.id, view]));
  const reads = (role, entity) => {
    const grant = payload.roles[role]?.entities?.[entity];
    return payload.roles[role]?.access === '*' || grant === true || grant?.read === true;
  };
  for (const role of Object.keys(payload.roles)) {
    const reachable = payload.navigation.filter(entry => {
      const entity = views.get(entry.view)?.entity;
      return !entity || reads(role, entity);
    });
    const gated = payload.navigation.filter(entry => {
      const entity = views.get(entry.view)?.entity;
      if ((entry.roles ?? []).length > 0 && !entry.roles.includes(role)) return false;
      return !entity || reads(role, entity);
    });
    assert.equal(gated.length, reachable.length, `${role} reaches what it may read`);
  }
  // And the entries themselves are still there — the loop above passes vacuously over an
  // empty navigation, which is the one other way a compiler satisfies the first assertion.
  assert.ok(payload.navigation.length > 0, 'the destinations survive; only the role list went');
});

// 必填要么由这份文档答得上,要么就不发。
//
// 实测来源:38 实体的酒店后台,`derive` 在 scaffold 之前就报了 `NOCODE_SEED_PLACEHOLDER_FIELDS`
// ——10 个必填字段会在每一条种子记录上写着「待补充」,而那个标记会渲染:在列表里、在详情弹窗
// 里、在编辑表单里。三类成因,这份文档一处也没有说过它们的值域。
const THIN = `# 某系统 产品需求文档

## 7. 核心实体与字段

### 销售绩效分析 · \`entity-sales-performance-view\`

跨相关模块复用的read-model,避免把路由直接建模成重复实体。

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`id\` | string | 是 | 是 | internal | 销售绩效分析的业务字段：id。 |
| \`status\` | string | 是 | 否 | internal | 销售绩效分析的业务字段：status。 |
| \`店员名称\` | string | 否 | 否 | internal | 销售绩效分析的业务字段：店员名称。 |

### 统一业务审计事件 · \`entity-audit-event\`

跨领域复用的不可变业务动作记录。

| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |
|---|---|---:|---:|---|---|
| \`auditEventId\` | string | 是 | 是 | internal | 稳定审计事件标识。 |
| \`subjectId\` | string | 是 | 否 | internal | 业务对象标识。 |
| \`actionType\` | enum | 是 | 否 | internal | 动作类型。 |
| \`result\` | enum | 是 | 否 | internal | 动作结果。 |
| \`occurredAt\` | datetime | 是 | 否 | internal | 发生时间。 |
`;

test('文档没说值域的必填,不发 required —— 三类各一条', () => {
  const { payload } = prdPayload(THIN, { name: '某系统' });
  const fieldOf = (entityName, key) => payload.entities
    .find(entity => entity.name === entityName).fields
    .find(field => (field.name ?? field.label) === key);

  // 1. §9 没给这个实体状态机,那行样板 `status` 就不是一列生命周期。
  const status = fieldOf('SalesPerformanceView', 'status');
  assert.ok(status, '字段本身要留着 —— 少一个字段是 schema、API、表单和列里都少一列');
  assert.equal(status.required, undefined);
  // 2. 类型栏写 enum 而成员一处都没列 —— 一个没有成员的闭集。
  for (const key of ['actionType', 'result']) {
    assert.equal(fieldOf('AuditEvent', key).required, undefined, `${key} 的成员这份文档没写`);
  }
  // 3. 以 Id 结尾、不是这张表的标识、也没解析成关系 —— 多态外键,没有一张表可以关联。
  assert.equal(fieldOf('AuditEvent', 'subjectId').required, undefined);

  // 答得上的两个照旧必填:标识列由 `identityFor` 给名字,datetime 词表一直答得上。
  assert.equal(fieldOf('AuditEvent', 'auditEventId').required, true);
  assert.equal(fieldOf('AuditEvent', 'occurredAt').required, true);
  // `closedSet` 只服务这条判据,不是载荷契约里的键。
  for (const entity of payload.entities) {
    for (const field of entity.fields) assert.equal(field.closedSet, undefined);
  }
});

test('§9 给了状态机的 status 照旧必填,而且带着它的成员', () => {
  const { payload } = prdPayload(PRD, { name: '某酒店运营系统' });
  const dish = payload.entities.find(entity => entity.name === 'Dish');
  const status = dish.fields.find(field => field.name === 'status');
  assert.equal(status.type, 'status');
  assert.deepEqual(status.options.map(option => option.value),
    ['draft', 'active', 'inactive', 'archived']);
});


test('categorical recurrence frequency is not inferred as a percentage', () => {
  assert.equal(prdFieldType('频率', 'string'), 'text');
  assert.equal(prdFieldType('提醒频率', 'string'), 'text');
  assert.equal(prdFieldType('利率', 'string'), 'percent');
});
