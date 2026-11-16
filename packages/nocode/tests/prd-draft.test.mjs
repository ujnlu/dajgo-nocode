// Drafting a domain out of a request that states one in prose, run rather than read.
//
// The measurement these exist to protect, from the eight delivered runs of one evaluation
// set (医疗实验室 / 经销商销售 / 事件上报 / 健身教练 / 个人预算 / 家庭开支 / 数字纪念馆 /
// 车辆安保): `nocode prd-payload` refused **7 of 7** readable requests with
// `NOCODE_PRD_NOT_TABULAR`, so every run hand-enumerated its payload, and each run's own
// `forge/nocode-flow.log` puts the gap before its first `derive` at **7.9-10.6 minutes**
// (64.2 minutes across the eight) against **73.8 minutes** of pipeline command time for
// all eight runs put together. With the prose readers wired in, all eight requests read:
// 63 objects and 141 stated fields.
//
// The fixtures below are cuts of those requests' *shapes* rather than the requests: four
// declaration forms, four industries, and the false positives each one produced. `temp/`
// is not part of this package, and a test that needs a file outside it to say anything is
// a test that stops running the moment that file moves.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bareLabel, prdAccessRoles, prdPersonaLabels, prdProseLifecycles, prdProseObjects,
  prdProseRoles, prdTitle,
} from '../scripts/prd-prose.mjs';
import { PLACEHOLDER_NAME, entityNaming, pageSurfaces, prdDraft } from '../scripts/prd-draft.mjs';
import { fieldCeiling, requestStatedFieldCounts } from '../scripts/request-fields.mjs';

// Shape 1 (plain `label：field、field`) and shape 4 (a bold label with its fields beneath),
// plus the lifecycle line and the access contract every request in this family closes with.
const CLINIC = `# 某医疗实验室管理系统

## 2. 用户、场景与交付形态
- 超级管理员：拥有系统所有权限。
- 技师：负责填写测试结果值。

## 3. 核心对象与关系
患者：阿拉伯语名、英语名、姓氏、出生日期、就诊日期、转诊医生。
测试：名称、提供者、价格、预计发布日期。
结果：关联患者就诊、状态、文件URL、编辑历史。
删除记录：删除者姓名、删除时间。

## 6. 状态、规则、权限与异常
- 结果状态颜色：待处理（灰色）、进行中（蓝色）、已完成（绿色）、已交付（黄色），剩余余额始终红色。
- 支付规则：同一天只能提交一次支付，否则报错。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |
|---|---|---|---|---|
| Admin（超级管理员） | \`eval.admin@lab.example.test\` | \`EvalOnly!2026\` | 超级管理员仪表盘 | 待接诊患者 |
| Worker（技师） | \`eval.technician@lab.example.test\` | \`EvalOnly!2026\` | 技师工作台 | 已分配检验 |
`;

// Shape 2 (bulleted and bold) from a different industry, carrying the two false positives
// that shape produced: a persona enumeration inside a field list, and a rule sentence.
const FITNESS = `# 某健身教练客户管理平台

## 3. 核心对象与关系
- **客户（Client）**：包含全名、年龄、初始体重、邮箱、状态（活跃/不活跃）、续费日期及教练私密备注。客户由教练创建账号，可登录访问个人区域。
- **练习（Exercise）**：包含名称、分类、肌肉群、演示GIF/视频、指令等，存储于练习库中。
- **管理员（Admin）**：分为超级管理员（SUPER）和员工（STAFF），员工仅能处理客户相关操作，不能管理练习、食物、见证或管理员。

## 6. 状态、规则、权限与异常
- **客户状态**：活跃/不活跃。不活跃客户无法登录。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |
|---|---|---|---|---|
| SUPER（超级管理员/教练） | \`eval.super@fitness.example.test\` | \`EvalOnly!2026\` | 教练管理仪表盘 | 活跃客户 |
| STAFF（员工） | \`eval.staff@fitness.example.test\` | \`EvalOnly!2026\` | 员工客户工作台 | 可处理客户 |
| Client（活跃客户） | \`eval.client@fitness.example.test\` | \`EvalOnly!2026\` | 客户个人区域 | 已分配计划 |
`;

// Shape 3, from a third industry: one sentence naming every object, some with an ascii
// spelling beside them and some with a parenthesised field list.
const HOUSEHOLD = `# Household Expense Tracker 产品需求文档

## 3. 核心对象与关系

核心对象包括：家庭（Household）、支出（Expense）、预算（名称、周期、金额）、通知（Notification）。

家庭包含多个用户，用户通过邀请加入家庭。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |
|---|---|---|---|---|
| Household Owner（家庭所有者） | \`eval.owner@household.example.test\` | \`EvalOnly!2026\` | 家庭仪表盘 | 多月支出 |
| Household Member（家庭成员） | \`eval.member@household.example.test\` | \`EvalOnly!2026\` | 家庭成员仪表盘 | 成员范围支出 |
`;

// Shape 4, from a fourth industry, where the object is a bold line on its own and the
// bullets under it are mostly rules.
const GATEHOUSE = `# 某车辆查询与安保辅助系统

## 3. 核心对象与关系

**车辆**
- 车牌号：允许相同车牌存在多条登记。
- 车辆分类固定为住户、预约访客、住户请求、施工、员工、免确认、企业车辆七类。
- 支持按完整车牌、后四位、楼栋、房号、住户名和备注检索。

**搜索历史**
用户可查看的历史搜索记录。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |
|---|---|---|---|---|
| 管理员 | \`eval.admin@gate.example.test\` | \`EvalOnly!2026\` | 管理员车辆数据工作台 | 全部车辆 |
| 保安室工作人员 | \`eval.guard@gate.example.test\` | \`EvalOnly!2026\` | 车辆查询页 | 可查询车辆 |
`;

test('the four declaration shapes each read, across four industries', () => {
  assert.deepEqual(
    prdProseObjects(CLINIC, { excluded: prdPersonaLabels(CLINIC) }).map(object => object.label),
    ['患者', '测试', '结果', '删除记录'],
  );
  assert.deepEqual(
    prdProseObjects(FITNESS, { excluded: prdPersonaLabels(FITNESS) }).map(object => object.label),
    ['客户（Client）', '练习（Exercise）', '管理员（Admin）'],
  );
  assert.deepEqual(
    prdProseObjects(HOUSEHOLD, { excluded: prdPersonaLabels(HOUSEHOLD) }).map(object => object.label),
    ['家庭（Household）', '支出（Expense）', '预算', '通知（Notification）'],
  );
  // The shape that used to read inside out: the bullets became the entities and the bold
  // labels became nothing.
  assert.deepEqual(
    prdProseObjects(GATEHOUSE, { excluded: prdPersonaLabels(GATEHOUSE) }).map(object => object.label),
    ['车辆', '搜索历史'],
  );
});

test('a field list is the fields, and a relation summary is not an object', () => {
  const [patient] = prdProseObjects(CLINIC);
  assert.deepEqual(patient.fields, ['阿拉伯语名', '英语名', '姓氏', '出生日期', '就诊日期', '转诊医生']);
  assert.equal(prdProseObjects(CLINIC)[2].fields.length, 4);
  // 关系 opens a line of exactly the declaration shape and names every object again.
  const objects = prdProseObjects(`## 3. 核心对象与关系\n订单：编号、金额、下单日期。\n关系：订单关联客户与商品。\n`);
  assert.deepEqual(objects.map(object => object.label), ['订单']);
});

test('a persona enumeration inside a field list is not a field list', () => {
  // 「用户（员工、经销商经理、老板、管理员）」 — the request's own personas, in the position a
  // field list occupies. The access contract already names them, in a different spelling.
  const dealer = `# 某经销商跟踪系统
## 3. 核心对象与关系
核心对象包括：用户（员工、经销商经理、老板、管理员）、经销商（Bayi）、销售（Satış）。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 | 预置演示数据 |
|---|---|---|---|---|
| Personel（员工） | \`eval.personel@bta.example.test\` | \`EvalOnly!2026\` | 员工销售仪表盘 | 本人销售 |
| Yönetici（经销商经理） | \`eval.yonetici@bta.example.test\` | \`EvalOnly!2026\` | 经销商经理仪表盘 | 门店销售 |
| Kurucu（老板） | \`eval.kurucu@bta.example.test\` | \`EvalOnly!2026\` | 老板全局仪表盘 | 跨门店销售 |
| Developer（管理员） | \`eval.developer@bta.example.test\` | \`EvalOnly!2026\` | 系统管理仪表盘 | 全部数据 |
`;
  const [user] = prdProseObjects(dealer, { excluded: prdPersonaLabels(dealer) });
  assert.equal(user.label, '用户');
  assert.deepEqual(user.fields, []);
  // …and without the exclusion it is exactly the four personas, which is the shape this
  // rule exists to reject rather than a hypothetical.
  assert.deepEqual(prdProseObjects(dealer)[0].fields, ['员工', '经销商经理', '老板', '管理员']);
});

test('a sentence that states a rule is not mined for fields', () => {
  const [, , admin] = prdProseObjects(FITNESS, { excluded: prdPersonaLabels(FITNESS) });
  assert.equal(admin.label, '管理员（Admin）');
  // 食物 and 见证 are real entities of that request, just not fields of this one; the modal
  // is what says the sentence is about what somebody may do.
  assert.deepEqual(admin.fields, []);
  // A bullet under a bold label states a field only when it is a `<term>：` or carries a
  // field lead-in. 「车辆分类固定为住户、预约访客、…」 enumerates one field's values and
  // 「支持按完整车牌、后四位、…检索」 enumerates search keys.
  const [vehicle] = prdProseObjects(GATEHOUSE, { excluded: prdPersonaLabels(GATEHOUSE) });
  assert.deepEqual(vehicle.fields, ['车牌号']);
});

test('the access contract states the roles, their ids and where each one lands', () => {
  assert.deepEqual(prdAccessRoles(CLINIC), [
    // 标识和口令是同一张表的第 2、3 列,而在这之前只取了 id、label 和落点——PRD 写这张表
    // 就是给审阅者照着登录的,一份交付被判「指定评测账号无法按要求登录」。
    { id: 'admin', label: 'Admin（超级管理员）', identifier: 'eval.admin@lab.example.test', passcode: 'EvalOnly!2026', landing: '超级管理员仪表盘' },
    { id: 'technician', label: 'Worker（技师）', identifier: 'eval.technician@lab.example.test', passcode: 'EvalOnly!2026', landing: '技师工作台' },
  ]);
  // `## 9. 验收场景与评测入口` names the same thing one section earlier and carries no
  // table; the roles are in the section that holds a login-bearing row.
  const withDecoy = CLINIC.replace('## 评测访问契约', '## 9. 验收场景与评测入口\n本维度未由用户明确约束。\n\n## 评测访问契约');
  assert.deepEqual(prdAccessRoles(withDecoy).map(role => role.id), ['admin', 'technician']);
});

test('a lifecycle line becomes a status field, and its order becomes the chain', () => {
  const lifecycles = prdProseLifecycles(CLINIC, ['患者', '测试', '结果', '删除记录']);
  assert.deepEqual([...lifecycles.keys()], ['结果']);
  assert.deepEqual(lifecycles.get('结果').states, ['待处理', '进行中', '已完成', '已交付']);
  assert.deepEqual(lifecycles.get('结果').transitions, [
    { from: '待处理', to: '进行中' },
    { from: '进行中', to: '已完成' },
    { from: '已完成', to: '已交付' },
  ]);
  // 支付规则 is a rule, not a lifecycle, and 剩余余额始终红色 is the rest of the sentence —
  // a comma-separated split read it as a fifth state, which reaches the contract as a
  // lifecycle value and draws a button on every record.
  assert.equal(lifecycles.size, 1);
  // A state may open with the negation the *field* reader drops. 「活跃/不活跃」 came back one
  // state short of a lifecycle and was skipped entirely, on a request whose whole client
  // model is that switch.
  const fitness = prdProseLifecycles(FITNESS, ['客户（Client）', '练习（Exercise）']);
  assert.deepEqual(fitness.get('客户（Client）').states, ['活跃', '不活跃']);
  const client = prdDraft(FITNESS).payload.entities[0];
  // 状态列的名字不再恒是 `'status'` —— 每个字段现在都带一个按自己标签合成的 ascii 名
  // (`prose-domain.mjs` 的 `draftFieldNames`),而 `stateField` 就是指向它的那一个键。
  // 之前那个恒定的 `'status'` 是 `formula`/`lookupField`/`colorField` 在散文路径上全部
  // 指不到东西的同一个根因:57.6% 的字段连名字都没有。
  assert.equal(client.stateField, client.fields.at(-1).name);
  assert.deepEqual(client.fields.at(-1).options, [
    { value: '活跃', label: '活跃' },
    { value: '不活跃', label: '不活跃' },
  ]);
});

test('an ascii name comes from the request, then the corpus, then a reported placeholder', () => {
  const { names, invented } = entityNaming(
    ['客户（Client）', '患者', '删除记录'],
    new Map([['患者', 'Patient']]),
  );
  assert.equal(names.get('客户（Client）'), 'Client');
  assert.equal(names.get('患者'), 'Patient');
  assert.equal(names.get('删除记录'), 'Entity3');
  // The placeholder is reported, because it reaches the route table and the database.
  assert.deepEqual(invented, [{ name: 'Entity3', label: '删除记录' }]);
  // A lower-camel dictionary entry is still an entity name.
  assert.equal(entityNaming(['客户'], new Map([['客户', 'customer']])).names.get('客户'), 'Customer');
  // Two labels resolving to one name is a collision the payload cannot carry.
  const collided = entityNaming(['用户（User）', '使用者（User）'], new Map());
  assert.deepEqual([...collided.names.values()], ['User', 'User2']);
});

test('the draft types what a prose request never declares', () => {
  const { payload } = prdDraft(CLINIC);
  const patient = payload.entities.find(entity => entity.label === '患者');
  const typeOf = label => patient.fields.find(field => field.label === label).type;
  // A date typed `text` draws a one-line text box and seeds nothing. Calibrated against the
  // corpus's own 11,073 declared field types: 1,108 right, 12 wrong.
  assert.equal(typeOf('出生日期'), 'date');
  assert.equal(typeOf('就诊日期'), 'date');
  assert.equal(typeOf('阿拉伯语名'), 'text');
  const result = payload.entities.find(entity => entity.label === '结果');
  assert.equal(result.fields.find(field => field.label === '文件URL').type, 'file');
  // The bare 状态 this object states loses to the lifecycle §6 states for it — one field,
  // not two — and keeps its place when nothing elaborates it. Found through `stateField`
  // rather than by the literal name `'status'`: every field now carries a name synthesized
  // from its own label, so the state column is named after 结果状态 like the rest.
  assert.equal(result.fields.find(field => field.name === result.stateField).type, 'status');
  assert.equal(result.fields.filter(field => /状态/u.test(field.label)).length, 1);
  const [portal] = prdDraft('## 3. 核心对象与关系\n纪念馆：全名、墓穴编号、状态。\n').payload.entities;
  assert.equal(portal.stateField, undefined);
  assert.equal(portal.fields.at(-1).label, '状态');
  // A credential is never demo data: `demo-fixtures.ts` strips a `sensitive` field before
  // anything is written.
  const [secretive] = prdDraft(`## 3. 核心对象与关系\n账号：登录名、密码、创建时间。\n`).payload.entities;
  assert.equal(secretive.fields.find(field => field.label === '密码').sensitive, true);
  assert.equal(secretive.fields.find(field => field.label === '创建时间').type, 'datetime');
});

test('the draft is a payload `derive` can run: every entity named, every entity non-empty', () => {
  for (const request of [CLINIC, FITNESS, HOUSEHOLD, GATEHOUSE]) {
    const { payload, report } = prdDraft(request);
    assert.ok(payload.entities.length > 0);
    for (const entity of payload.entities) {
      assert.match(entity.name, /^[A-Z][A-Za-z0-9]*$/u, `${entity.label} has no ascii name`);
      assert.ok(entity.fields.length > 0, `${entity.name} carries no field`);
      for (const field of entity.fields) assert.ok(String(field.label ?? '').trim().length > 0);
    }
    // An object the request names and states no fields for still reaches the payload, with
    // one identity field and a line in the report — not silently dropped, and not invented.
    const placeholders = payload.entities.filter(entity =>
      entity.fields.length === 1 && entity.fields[0].name === 'name');
    assert.equal(report.toAuthor.entitiesWithoutStatedFields.length, placeholders.length);
  }
  const { payload, report } = prdDraft(GATEHOUSE);
  assert.deepEqual(report.toAuthor.entitiesWithoutStatedFields, ['Entity2 ← 搜索历史']);
  assert.equal(payload.entities[1].fields[0].label, '搜索历史名称');
});

test('grants fail loud rather than open: the administrator writes, everybody else reads', () => {
  const { payload, report } = prdDraft(FITNESS);
  const roles = payload.roles.roles;
  // `super` is the administrator of that request and it is the first row; `管理员` matches
  // the last row of another. Both resolve through the same vocabulary.
  assert.equal(payload.roles.defaultRole, 'super');
  const entity = payload.entities[0].name;
  assert.deepEqual(roles.super.entities[entity], {
    read: true, create: true, update: true, delete: true, actions: true, transitions: true,
  });
  // An empty grant map is what `derive` reads as *unrestricted*, so leaving these out would
  // ship a product with no permission boundary and no gate would say so.
  assert.deepEqual(roles.staff.entities[entity], { read: true });
  assert.deepEqual(roles.client.entities[entity], { read: true });
  assert.deepEqual(report.toAuthor.rolesHoldingOnlyRead, ['staff', 'client']);
  // The administrator is not always the first row.
  assert.equal(prdDraft(GATEHOUSE).payload.roles.defaultRole, 'admin');
});

test('the report names every list the authoring turn still owes', () => {
  const { report } = prdDraft(CLINIC);
  assert.equal(report.status, 'draft');
  assert.equal(report.read.entities, 4);
  assert.equal(report.read.lifecycles, 1);
  assert.deepEqual(report.read.landings, ['admin → 超级管理员仪表盘', 'technician → 技师工作台']);
  // Order-inferred transitions are the one thing here that is a guess; the report says
  // which entity carries them so the authoring turn reviews exactly those lines.
  assert.deepEqual(report.toAuthor.transitionsInferredFromOrder, ['Entity3']);
  assert.ok(report.toAuthor.entityNames.includes('Entity2 ← 测试'));
  for (const unwritten of ['queries', 'entityPresentation', 'imagery', 'knowledge']) {
    assert.ok(report.toAuthor.unwritten.includes(unwritten));
  }
  // `actions` and `workflows` left this list when the lifecycle above started drafting one
  // command per state move — `forge scaffold` refuses a payload that declares neither.
  for (const written of ['actions', 'workflows']) {
    assert.ok(!report.toAuthor.unwritten.includes(written));
  }
  // Views and navigation moved off this list when `prd-pages.mjs` started writing them,
  // and a report that still owed them would send the authoring turn to redo the work.
  for (const written of ['views', 'navigation']) {
    assert.ok(!report.toAuthor.unwritten.includes(written));
  }
});

test('a document that declares no objects is refused rather than drafted empty', () => {
  // 这份 fixture 一个域小节都没有(`## 1. 产品目标与范围` 既不是 declaring 也不是
  // elaborating),所以它落在**原始文案**那一侧。分界读的是 `objectSectionCandidates` 的
  // 候选段计数 —— 同一个权威,不是第二份判据。
  assert.throws(
    () => prdDraft('# 某产品\n\n## 1. 产品目标与范围\n做一个很好的产品。\n'),
    /NOCODE_PRD_RAW_PROSE_NO_DOMAIN/u,
  );
});

test('the raw-prose refusal names the next step, the guidance and its section', () => {
  // R14 的结论:文档改变不了行为。所以这道门必须自己把指引的**路径**和**节名**点出来,
  // 而不是指望作者想起去读 references/。这条测试钉住那三样东西都在拒绝信息里。
  let message = '';
  try {
    prdDraft('# 某产品\n\n随便一段散文，没有任何域小节。\n');
  } catch (error) {
    message = String(error.message);
  }
  assert.match(message, /NOCODE_PRD_RAW_PROSE_NO_DOMAIN/u);
  // 指引的路径与节名 —— 点名到节，不只是点名到文件。
  assert.match(message, /references\/derive-payload\.md/u);
  assert.ok(message.includes('原始文案：`--draft` 读不出骨架时，这一节就是那一步'));
  // 键表的权威，以及九个维度这件事本身。
  assert.match(message, /nocode payload derive/u);
  assert.match(message, /nine dimensions/u);
  // 铁律 4:拒绝信息必须点名逃逸开关的全名,否则这道门撞上了绕不过去。
  assert.match(message, /--allow-raw-prose-domain/u);
  // 铁律 3 的那半:为什么不自动猜,连同拒掉它的那个数字。
  assert.match(message, /0 are entities/u);
});

test('a structured PRD whose sections declare nothing keeps the section-shaped refusal', () => {
  // 分界的另一侧:有域小节(`## 功能模块` 是 elaborating 候选段)但一个对象都没声明。
  // 这一侧不该被当成原始文案 —— 误判成 raw 会把一份读得出域的文档推去手写。
  let message = '';
  try {
    prdDraft('# 某产品\n\n## 功能模块\n- 一段不成声明的散文。\n');
  } catch (error) {
    message = String(error.message);
  }
  assert.match(message, /NOCODE_PRD_NO_OBJECT_SECTION/u);
  assert.doesNotMatch(message, /NOCODE_PRD_RAW_PROSE_NO_DOMAIN/u);
  // 视野印出来:读过哪几段,各几行。
  assert.match(message, /elaborating\(\d+ lines\)/u);
});

test('--allow-raw-prose-domain lets the refused document through and records that it did', () => {
  // 铁律 4:门必须能被放行。一道拒绝而无法放行的门比没有门更糟。
  //
  // 注意这份 fixture 没有 H1 —— 放行读的是「给整份文档扣一个 declaring 标题」,而一个 H1 会
  // 把那个小节就地结束掉。这正是原始文案的形状(`internal-admin-system-base` 全文也没有 H1)。
  const prose = '首页工作台：展示总花费、在职人数。\n合同审批：法务审核、业务确认。\n';
  const { payload, report } = prdDraft(prose, { allowRawProseDomain: true });
  assert.ok(payload.entities.length > 0);
  // 而读出来的这两个「实体」是 0/2 —— 首页工作台是一个页面,合同审批是一个模块。这就是
  // 这个开关必须留痕的理由,也是它默认关着的理由。
  assert.deepEqual(report.rawProseDomain.labels, ['首页工作台', '合同审批']);
  // 放行必须在产物上留痕,否则下一个读这份草稿的人分不清这些表是文案里真有的还是被
  // 开关读出来的。
  assert.equal(report.rawProseDomain.allowedBy, '--allow-raw-prose-domain');
  assert.equal(report.rawProseDomain.objectsRead, payload.entities.length);
  assert.match(report.rawProseDomain.warning, /NOCODE_PRD_RAW_PROSE_DOMAIN_ALLOWED/u);
  assert.match(report.rawProseDomain.warning, /0 entities out of 11/u);
});

test('a tabular request is sent back to the compiler that reads its tables', () => {
  // Routed here it would come out worse than refused: `### <label> · `entity-x`` opens an
  // object and every `| 字段 | 类型 |` row is skipped as a table line, so each entity would
  // arrive with a placeholder identity field and none of the fields the document states.
  const tabular = `# 某酒店运营系统

## 7. 核心实体与字段

### 菜品 · \`entity-dish\`

| 字段 | 类型 | 必填 |
|---|---|---:|
| \`菜品名称\` | string | 是 |
| \`售价\` | decimal(18,2) | 否 |
`;
  assert.throws(() => prdDraft(tabular), /NOCODE_PRD_IS_TABULAR/u);
});

test('a request with no access contract still drafts, with no roles rather than open ones', () => {
  const { payload } = prdDraft('## 3. 核心对象与关系\n订单：编号、金额、下单日期。\n商品：名称、单价。\n');
  assert.equal(payload.roles, undefined);
  // 3 and 3: 商品 also carries the `image` field, because the photo library holds pictures
  // of one and a catalogue of goods with no picture is the emptiest page this renderer draws.
  assert.deepEqual(payload.entities.map(entity => entity.fields.length), [3, 3]);
  assert.equal(payload.entities[1].fields.at(-1).type, 'image');
});

test('the title is the product name, and a bare label drops its parenthetical', () => {
  assert.equal(prdTitle(HOUSEHOLD), 'Household Expense Tracker 产品需求文档');
  assert.equal(prdDraft(CLINIC).payload.name, '某医疗实验室管理系统');
  assert.equal(prdDraft(CLINIC, { name: '指定名字' }).payload.name, '指定名字');
  assert.equal(bareLabel('客户（Client）'), '客户');
  assert.equal(bareLabel('客户'), '客户');
});

test('a prose request states field counts, and a truncated payload is caught by them', () => {
  const counts = requestStatedFieldCounts(CLINIC);
  assert.equal(counts.get('患者'), 6);
  assert.equal(counts.get('删除记录'), 2);
  // A hand-authored domain has one biggest entity, and this asks about several stopping at
  // the same count. Measured over the eight delivered payloads against their own prose
  // requests: `null` for all eight.
  const authored = {
    entities: [
      { name: 'Patient', label: '患者', fields: new Array(16).fill({ name: 'f' }) },
      { name: 'LabTest', label: '测试', fields: new Array(11).fill({ name: 'f' }) },
      { name: 'TestResult', label: '结果', fields: new Array(9).fill({ name: 'f' }) },
      { name: 'DeletionLog', label: '删除记录', fields: new Array(8).fill({ name: 'f' }) },
    ],
  };
  assert.equal(fieldCeiling(authored, CLINIC), null);
  // The same payload through a loop that ends `if (fields.length >= 3) break;`.
  const truncated = { entities: authored.entities.map(entity => ({ ...entity, fields: entity.fields.slice(0, 3) })) };
  const ceiling = fieldCeiling(truncated, CLINIC);
  assert.equal(ceiling.ceiling, 3);
  assert.equal(ceiling.entitiesAtCeiling, 4);
  assert.deepEqual(
    ceiling.outDeclaredByRequest.map(entry => entry.entity), ['Patient', 'LabTest', 'TestResult'],
  );
  assert.equal(ceiling.outDeclaredByRequest[0].declaredInRequest, 6);
  // Exact before loose: 测试 must not be measured against 测试结果's count.
  assert.equal(requestStatedFieldCounts(CLINIC).get('测试'), 4);
});

// --- the page tree -----------------------------------------------------------------------
//
// Measured on the same eight runs: the drafts carried 0 views and 0 navigation entries and
// the delivered payloads carried 126 of each, 18.6% of the bytes those runs authored by
// hand. One of them spent a second authoring turn and a `redomain` because its first
// `verify` failed `surface-kind` — four requirements naming 仪表板, all bound to an
// `EntityList`.

// One request stating its pages every way this reads them, over entities §3 declares.
const PORTAL = `# 某社区门户

## 3. 核心对象与关系
- **公告（Notice）**：标题、正文、发布日期、状态。
- **住户（Resident）**：姓名、楼栋、房号、联系电话。
- **报修单（Repair）**：报修事项、报修日期、处理状态。
- **访客记录（VisitorLog）**：访客姓名、来访日期。

## 6. 状态、规则、权限与异常
- 报修单状态：待受理、处理中、已完成。

## 7. 页面与信息架构
- 仪表盘：本月报修与访客统计。
- 公告管理（/notices/）：发布与下架公告。
- 住户管理：住户列表与检索。
- 报修详情页：一张单子的完整处理过程。
- 报修管理：全部报修单。
- 登录页：账号与密码。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 |
|---|---|---|---|
| Admin（管理员） | \`eval.admin@portal.example.test\` | \`EvalOnly!2026\` | 仪表盘 |
`;

test('the pages the request lists become the views, with its own titles and routes', () => {
  const { payload, report } = prdDraft(PORTAL);
  const byId = new Map(payload.views.map(view => [view.id, view]));
  const notices = payload.views.find(view => view.entity === 'Notice');
  assert.equal(notices.title, '公告管理');
  assert.equal(notices.route, '/notices');
  assert.equal(notices.id, 'notices');
  assert.ok(payload.views.some(view => view.entity === 'Resident' && view.title === '住户管理'));
  // Navigation points at views that exist — `derive` refuses an entry naming an id nothing
  // declares, and that refusal costs a whole round trip.
  for (const entry of payload.navigation) assert.ok(byId.has(entry.view), entry.view);
  assert.equal(payload.navigation.length, payload.views.length);
  assert.equal(report.read.views, payload.views.length);
});

test('every entity keeps a surface, whether or not a page named it', () => {
  // The property that makes emitting views safe at all: declaring any `views` turns
  // `derive`'s per-entity synthesis off entirely, so a draft that emits fewer surfaces than
  // `derive` would have is a draft that silently loses pages. `VisitorLog` is named by no
  // page in PORTAL.
  const { payload } = prdDraft(PORTAL);
  const subjects = new Set(payload.views.flatMap(view => [view.entity, ...(view.entities ?? [])]));
  for (const entity of payload.entities) {
    assert.ok(subjects.has(entity.name), `${entity.name} has no surface`);
  }
});

test('a second page over one entity in one shape is reported, not drawn twice', () => {
  const { payload, report } = prdDraft(PORTAL);
  // In *one shape*: 报修 now also gets a KanbanBoard, because it is the one entity in this
  // request with a state machine, and of the 233 factory packs with exactly one such entity
  // the 50 that ship a board all put it there — 50/50. A board and a list are two different
  // readings, so the rule this test is about — one View per (entity, kind) — is asked of the
  // lists.
  const repairs = payload.views.filter(view => view.entity === 'Repair' && (view.type ?? 'EntityList') === 'EntityList');
  assert.equal(repairs.length, 1);
  assert.equal(payload.views.filter(view => view.entity === 'Repair' && view.type === 'KanbanBoard').length, 1);
  assert.equal(payload.views.filter(view => view.entity === 'Notice').length, 1);
  // The unqualified title wins over the record-scoped one even though the request states
  // the record-scoped one first: 「我的事件」 titled one delivered console's only incident
  // page with 「事件管理」 three lines below it.
  assert.equal(repairs[0].title, '报修管理');
  // 报修详情页 states a reading this renderer has no kind for and no entity label it can
  // reach; either way it is named rather than silently dropped.
  assert.ok([...report.toAuthor.pagesSharingASurface, ...report.toAuthor.pagesWithoutEntity]
    .includes('报修详情页'));
});

test('a page no entity answers is reported rather than drawn over an invented subject', () => {
  const { report } = prdDraft(PORTAL);
  assert.ok(report.toAuthor.pagesWithoutEntity.includes('登录页'));
  // …and nothing in the payload renders it.
  assert.ok(!prdDraft(PORTAL).payload.views.some(view => view.title === '登录页'));
});

test('an overview page the request names becomes a Dashboard over several entities', () => {
  // `verify`'s `surface-kind` gate fails a product that ships none of the kinds its request
  // named. 6 of the 8 measured requests name a 仪表盘 in their page list.
  const { payload } = prdDraft(PORTAL);
  const dashboard = payload.views.find(view => view.type === 'Dashboard');
  assert.equal(dashboard.title, '仪表盘');
  assert.ok(dashboard.entities.length >= 2);
  // Region cards, written the one way `projectContract` reads them: it builds `regions`
  // out of `view.children` and reads no key called `regions` at all.
  assert.equal(dashboard.children.length, dashboard.entities.length);
  for (const child of dashboard.children) assert.ok(child.inline.entity);
  // No `actions`: `smoke` reads a create control on a Dashboard against the first entity's
  // grants, and an overview page nobody described is a summary rather than a workbench.
  assert.equal(dashboard.actions, undefined);
  // It is the first destination, because it is the page the reader opens first.
  assert.equal(payload.views[0], dashboard);
  assert.equal(payload.navigation[0].view, dashboard.id);
});

test('a page that names its shape gets it; one that names none stays a list', () => {
  // The shape comes from what the request says, never from what the entity looks like: a
  // rule of the latter kind was measured against the 416 packs' own authored view types and
  // every version of it failed — a state field predicts `Board` at 13% precision.
  const board = PORTAL.replace('- 报修管理：全部报修单。', '- 报修看板：按处理状态分列。');
  const views = prdDraft(board).payload.views;
  assert.equal(views.find(view => view.entity === 'Repair').type, 'KanbanBoard');
  assert.equal(prdDraft(PORTAL).payload.views.find(view => view.entity === 'Resident').type, undefined);
});

test('columns are the fields the seeder will fill, not the fields in declaration order', () => {
  const { payload } = prdDraft(PORTAL);
  const residents = payload.views.find(view => view.entity === 'Resident');
  // 联系电话 is typed `phone`, which the local provider strips from every seeded record —
  // a field, never a column. Left to `derive`'s `synthesizedColumns` it comes back.
  assert.ok(!residents.columns.includes('联系电话'), JSON.stringify(residents.columns));
  // By `name` where the field has one — `derive`'s `normalizeFieldNames` resolves either,
  // and 姓名 arrives carrying the corpus's own `fullName`.
  assert.ok(residents.columns.includes('fullName'), JSON.stringify(residents.columns));
  assert.ok(residents.columns.length <= 6);
});

test('a request that lists no pages still gets one surface per entity', () => {
  // 2 of the 8 measured requests delegate their page tree outright, and the draft has to be
  // no worse there than it was before any of this: exactly `derive`'s own synthesis.
  const unlisted = PORTAL.replace(/## 7[\s\S]*?(?=## 评测)/u, '');
  const { payload, report } = prdDraft(unlisted);
  // One list per entity, plus the board for the one entity that has a state machine.
  assert.equal(payload.views.filter(view => view.type !== 'KanbanBoard').length, payload.entities.length);
  assert.equal(payload.views.filter(view => view.type === 'KanbanBoard').length, 1);
  assert.equal(report.read.pages, 0);
  for (const view of payload.views) assert.ok(view.entity);
});

test('`pageSurfaces` binds to the longest entity label a title carries', () => {
  const entities = [
    { name: 'Incident', label: '事件', fields: [{ name: 'title', label: '标题', type: 'text' }] },
    { name: 'IncidentType', label: '事件类型', fields: [{ name: 'name', label: '名称', type: 'text' }] },
  ];
  const { views } = pageSurfaces('## 7. 页面\n- 事件类型管理：类型清单。\n- 事件管理：全部事件。\n', entities);
  assert.equal(views.find(view => view.title === '事件类型管理').entity, 'IncidentType');
  assert.equal(views.find(view => view.title === '事件管理').entity, 'Incident');
});

// --- an identity the request already said is not one ---------------------------------------

test('a key the request says may repeat is not made the identity', () => {
  // `fixtures` fails a seed plan whose records repeat their identity, the identity is in
  // `--review`'s `doNotChange` list, and `derive` is refused on a scaffolded root — so this
  // costs a `redomain`. One delivered run paid exactly that: 「车牌号：允许相同车牌存在多条
  // 登记」 is the first line under the entity, the draft picked 车牌号 anyway, and
  // `fixtures --apply --reviewed` came back with three `repeats the identity` rows.
  const gate = `# 某车辆安保系统

## 3. 核心对象与关系
**车辆**
- 车牌号：允许相同车牌存在多条登记。
- 车辆可标记 VIP。
`;
  const { payload, report } = prdDraft(gate);
  const vehicle = payload.entities[0];
  assert.notEqual(vehicle.primaryField, '车牌号');
  // Kept as a field — the request declared it, and dropping a column is the one thing a
  // draft may never do.
  assert.ok(vehicle.fields.some(field => field.label === '车牌号'));
  // `autonumber` is what the shipped corpus declares for this shape: `InspectionTask.taskNo`,
  // `BookingOrder.orderNo`, `Payment.paymentNo` are all the `primaryField` of an entity whose
  // business identity is not unique.
  const key = vehicle.fields.find(field => field.name === vehicle.primaryField);
  assert.equal(key.type, 'autonumber');
  assert.equal(report.toAuthor.keyedByRegistrationNumber.length, 1);
});

test('an entity with another usable column keeps it rather than growing a number', () => {
  const gate = `# 某车辆安保系统

## 3. 核心对象与关系
**车辆**
- 车牌号：允许相同车牌存在多条登记。
- 车主姓名：登记人。
`;
  const { payload, report } = prdDraft(gate);
  // `primaryField` 现在是那一列的 ascii **名字**而不是它的中文标签 —— 每个字段都带名字了,
  // 而 `primaryField` 的契约本来就是「指向哪一列」。
  const key = payload.entities[0].fields.find(field => field.name === payload.entities[0].primaryField);
  assert.equal(key.label, '车主姓名');
  assert.deepEqual(report.toAuthor.keyedByRegistrationNumber, []);
});

test('an ordinary request grows no registration number', () => {
  // The reader fired once across the eight measured requests and on nothing else. A rule
  // this narrow is only worth having if it stays narrow.
  for (const request of [CLINIC, FITNESS, PORTAL]) {
    assert.deepEqual(prdDraft(request).report.toAuthor.keyedByRegistrationNumber, []);
  }
});

// A request somebody wrote rather than generated: no `| 字段 |` tables, no evaluation-access
// table, its state machines under the object heading and its roles in a bulleted list. All
// three of the readers below answered nothing on it, and the run that met it threw the
// draft away and hand-authored 51 entities, 33 state machines and 6 roles instead — 5m30s
// of one 15-minute run, its single largest turn.
const PROCUREMENT = `# 智慧医养系统建设

## 4. 核心对象与关系
部门：部门名称、职责说明、上级部门
床位：床位编号、房号床号、床位等级、所在区域、床位状态
入住申请：老人、申请日期、申请人、意向床位等级、备注、状态
请假记录：老人、开始时间、结束时间、请假事由、审批人、状态
账单：老人、账期、费用明细、账单金额、审核人、状态

状态定义：
入住申请状态：草稿、待回访、待审批、已批准、已驳回、已入住
请假状态：待审批、请假中、待销假、已销假、超时未销假
床位状态：空闲、已预定、已入住、维护中
账单批价状态：待批价、待审核、已审核、已驳回

## 5. 角色与访问
- 超级管理员（系统管理员）：全部模块。
- 医护人员（医生/护士）：健康照护、评估、医嘱、病历、查房。
- 财务人员：财务管理、结账、批价、缴费。
`;

test('a lifecycle stated in the object section is a state machine, not five more entities', () => {
  const objects = prdProseObjects(PROCUREMENT, { excluded: prdPersonaLabels(PROCUREMENT) });
  // The four `X状态：a、b、c` lines are `<label>：<field>、<field>` down to the character,
  // so the object reader used to return them as objects whose fields were 草稿 and 待回访.
  assert.deepEqual(objects.map(object => object.label), ['部门', '床位', '入住申请', '请假记录', '账单']);

  const lifecycles = prdProseLifecycles(PROCUREMENT, objects.map(object => object.label));
  assert.deepEqual([...lifecycles.keys()], ['入住申请', '请假记录', '床位', '账单']);
  // 入住申请 by its own name; 请假记录 from a subject that drops the noun; 账单 from one
  // that adds a step in the middle of the word. All three resolutions, on one document.
  assert.deepEqual(lifecycles.get('床位').states, ['空闲', '已预定', '已入住', '维护中']);
  assert.deepEqual(lifecycles.get('账单').states, ['待批价', '待审核', '已审核', '已驳回']);
  assert.deepEqual(lifecycles.get('请假记录').states.slice(0, 2), ['待审批', '请假中']);
});

test('a lifecycle line reaches the drafted payload as a status field with transitions', () => {
  const { payload } = prdDraft(PROCUREMENT, { name: '医养' });
  const bed = payload.entities.find(entity => entity.label === '床位');
  const status = bed.fields.find(field => field.name === bed.stateField);
  assert.equal(status.type, 'status');
  assert.deepEqual(status.options.map(option => option.value), ['空闲', '已预定', '已入住', '维护中']);
  // The state machine, not a dropdown: `forge` draws no lifecycle control without these.
  assert.deepEqual(status.transitions[0], { from: '空闲', to: '已预定' });
  // And the states are not also fields of some 床位状态 entity that never existed.
  assert.ok(!payload.entities.some(entity => entity.label.endsWith('状态')));
});

test('roles stated in prose are read when the request carries no access table', () => {
  assert.deepEqual(prdAccessRoles(PROCUREMENT), [], 'this request has no evaluation-access table');
  const dictionary = new Map([['超级管理员', 'super_admin'], ['医护人员', 'clinician'], ['财务人员', 'finance']]);
  assert.deepEqual(prdProseRoles(PROCUREMENT, dictionary).map(role => role.id),
    ['super_admin', 'clinician', 'finance']);

  const { payload } = prdDraft(PROCUREMENT, { name: '医养', roleDictionary: dictionary });
  // The boundary itself: no roles at all is what `derive` reads as *unrestricted*, so the
  // product would have shipped one open admin and no gate would have said so.
  assert.deepEqual(Object.keys(payload.roles.roles), ['super_admin', 'clinician', 'finance']);
  assert.equal(payload.roles.defaultRole, 'super_admin');
  const bed = payload.entities.find(entity => entity.label === '床位').name;
  assert.equal(payload.roles.roles.clinician.entities[bed].create, undefined, 'a non-administrator drafts read-only');
  assert.equal(payload.roles.roles.super_admin.entities[bed].delete, true);
});

test('a role bullet that is a requirement about roles is not a role', () => {
  const requirements = `# 某系统

## 3.1 角色管理模块
- **REQ-3.1.2** 角色管理：分别管理员和超级管理员，可对内部人员信息进行新增。
- 权限管理：权限设置管理人员相关权限。

## 4. 核心对象与关系
员工：姓名、部门
`;
  assert.deepEqual(prdProseRoles(requirements), [], 'a REQ line and a module bullet name no persona');
});

test('a corpus name that is itself a placeholder is not a name', () => {
  // 68 of the index's 1,137 pairs read `Capability311`, and their labels are exactly the
  // back-office vocabulary a request like the one above uses.
  assert.ok(PLACEHOLDER_NAME.test('Capability321'));
  const { names, invented } = entityNaming(['数据字典', '床位'], new Map([
    ['数据字典', 'Capability321'],
    ['床位', 'Bed'],
  ]));
  assert.equal(names.get('床位'), 'Bed');
  assert.equal(names.get('数据字典'), 'Entity1', 'the placeholder is refused rather than adopted');
  assert.deepEqual(invented.map(entry => entry.label), ['数据字典'], 'and it is reported as unnamed');
});

test('a lifecycle drafts one command per state move, so scaffold has something to bind', () => {
  // `forge scaffold` refuses a payload whose requirements include commands and whose
  // `actions` are empty (`REQUIREMENT_INTERACTION_GAP`) — one stage and one full lap after
  // `derive`. A request that states four lifecycles has stated those commands already.
  const { payload, report } = prdDraft(PROCUREMENT, { name: '医养' });
  const bed = payload.entities.find(entity => entity.label === '床位').name;
  const moves = payload.actions.filter(action => action.entity === bed);
  assert.deepEqual(moves.map(action => action.label), ['标记为已预定', '标记为已入住', '标记为维护中']);
  assert.deepEqual(moves.map(action => action.id),
    [1, 2, 3].map(index => `${bed.replace(/([a-z0-9])([A-Z])/gu, '$1-$2').toLowerCase()}-move-${index}`),
    'ids are ascii and numbered, because the state they move to is not');
  const workflow = payload.workflows.find(entry => entry.id === moves[1].id);
  // `field` 是那一列的名字,而它不再恒是 `'status'` —— 每个字段都带一个按标签合成的 ascii 名。
  const bedEntity = payload.entities.find(entity => entity.name === bed);
  assert.deepEqual(workflow.steps,
    [{ id: 'set', type: 'set_state', field: bedEntity.stateField, to: '已入住' }]);
  assert.equal(workflow.trigger.actionId, moves[1].id);
  assert.equal(report.read.stateCommands, payload.actions.length);
  assert.ok(!report.toAuthor.unwritten.includes('actions'), 'and the report stops calling them unwritten');
});

test('a request with no lifecycle drafts no commands and says so', () => {
  const flat = `# 某目录

## 3. 核心对象与关系
供应商：名称、联系人、电话
`;
  const { payload, report } = prdDraft(flat, { name: '目录' });
  assert.equal(payload.actions, undefined, 'a command nothing asked for is a button that does nothing');
  assert.ok(report.toAuthor.unwritten.includes('actions'));
});

test('an image field is declared wherever the photo library holds pictures of that label', () => {
  // The tier is the whole rule: 房间 matches a tag of its own, 老人 and 账单 fall through to
  // the product tier and would be handed the same five industry photographs — one stock
  // picture repeated down three unrelated tables.
  const hotel = `# 某酒店管理系统

## 3. 核心对象与关系
房间：房号、房型、价格
账单：客人、金额
`;
  const { payload, report } = prdDraft(hotel, { name: '酒店' });
  assert.deepEqual(report.read.photographed, ['房间']);
  const room = payload.entities.find(entity => entity.label === '房间');
  assert.equal(room.fields.find(field => field.type === 'image').name, 'photo');
  const invoice = payload.entities.find(entity => entity.label === '账单');
  assert.ok(!invoice.fields.some(field => field.type === 'image'));
  // And the eldercare console declares them where the library has a subject for the label:
  // 部门 is photographed as the office it is, 床位 as the room it is in. Its ledgers — 请假
  // 记录, 账单, 入住申请 — still declare none, because no tag is about those and the
  // product tier would hand all three the *same* seven industry photographs.
  assert.deepEqual(prdDraft(PROCUREMENT, { name: '医养' }).report.read.photographed, ['部门', '床位']);
  // A photographed entity on a back office keeps its columns: `RecordThumb` draws the
  // picture in the table row, and a grid of stock office photographs is not what an
  // operator opened 部门管理 for. A `toc` catalogue still gets the grid.
  const office = prdDraft(PROCUREMENT, { name: '医养', audience: 'tob' });
  assert.equal(office.payload.views.find(view => view.entity
    === office.payload.entities.find(entity => entity.label === '部门').name).type, undefined);
});

test('a lead-in word inside a field does not eat the fields in front of it', () => {
  // `FIELD_LEAD` ends `…|记录|记载|由` with a lazy `^.*?`, so it strips to the first match
  // anywhere in the line. 请假事由 is 由 four items in, and the entity shipped without 老人,
  // 开始时间, 结束时间 or 请假事由 — gone from the schema, the API, every form and every
  // column, with every gate downstream green because they measure the product against the
  // payload. Found by seeding the product, not by reading the regex: `fixtures --apply`
  // refused the plan because the three fields that survived could not tell twelve rows apart.
  assert.deepEqual(
    prdProseObjects('## 3. 核心对象与关系\n请假记录：老人、开始时间、结束时间、请假事由、家属签字、审批人、状态\n')[0].fields,
    ['老人', '开始时间', '结束时间', '请假事由', '家属签字', '审批人', '状态'],
  );
  // 记录 is the more common of the two, and it is a field label on plenty of entities.
  assert.deepEqual(
    prdProseObjects('## 3. 核心对象与关系\n护士：姓名、护理记录、状态\n')[0].fields,
    ['姓名', '护理记录', '状态'],
  );
  // And the lead-in still leads where it really is one — both shapes the eight-request set
  // writes.
  assert.deepEqual(
    prdProseObjects('## 3. 核心对象与关系\n客户：包含全名、年龄、邮箱\n')[0].fields,
    ['全名', '年龄', '邮箱'],
  );
  assert.deepEqual(
    prdProseObjects('## 3. 核心对象与关系\n会员：由全名、年龄、初始体重组成\n')[0].fields.slice(0, 2),
    ['全名', '年龄'],
  );
});

// 草稿的 `locale` 决定交付出来的是左右还是右左结构：`main.tsx` 按 `CONTRACT.locale` 设
// `documentElement.dir`。这个键以前取 `interfaceLanguages[0]`，而那份名单的顺序是
// `NAMED_LANGUAGE_ALIASES` 的下标 —— 一份「支持阿拉伯语和英语双语界面」的 PRD 因此在两次
// 运行里草拟出两台产品。现在由 `generation-locale.mjs` 的 `preferredInterfaceLanguage`
// 回答，nocode.mjs 把答案作为 `interfaceLocale` 传进来。
test('the draft declares the interface language the caller resolved, not the first row of a list', () => {
  const request = '## 3. 核心对象与关系\n患者：阿拉伯语名、英语名、就诊日期。\n';
  const both = ['ar-SA', 'en-US'];
  assert.equal(
    prdDraft(request, { interfaceLanguages: both, interfaceLocale: 'ar-SA' }).payload.locale,
    'ar-SA',
  );
  // `--locale` 仍然压过它。
  assert.equal(
    prdDraft(request, {
      interfaceLanguages: both, interfaceLocale: 'ar-SA', locale: 'en-US',
    }).payload.locale,
    'en-US',
  );
  // 只拿到名单的调用方退回名单的第一个，行为和以前一样。
  assert.equal(prdDraft(request, { interfaceLanguages: both }).payload.locale, 'ar-SA');
  // 请求没点名界面语言，就不声明 —— brief 自己解析出来的那一个站住。
  assert.equal(prdDraft(request).payload.locale, undefined);
});

// --- a page whose kind states what its subject must be ---------------------------------

// 「日历页面（/calendar/）」 was reported `pagesWithoutEntity` on the delivered 预算 request
// and no view was emitted for it at all, while 「账单页面（/bills/）」 — over the one entity
// in the domain carrying a `date` column and a `currency` column — shipped as a plain
// `EntityList`. So the product had no `/calendar` route, and the request's own calendar
// requirement had nowhere to land. `entityForPage` is a label match and 日历 is not any
// entity's label, which is the whole of the failure: `prdProsePages` had *already* read
// `kind: 'Calendar'` off that title with `surface-kind.mjs`'s own vocabulary, and
// `pageSurfaces` threw the answer away one line before it could be used.
//
// The bind below reads no title and no business word. A page that declares its own kind
// declares a structural requirement on its subject — a `Calendar` needs a `date` column,
// the same predicate `prdSchedule` reads to decide whether it can write an axis at all —
// and where exactly one entity in the domain satisfies it, that entity is what the page is
// about. Where two do, the answer is a guess and the page stays unbound: a calendar drawn
// over the wrong records renders a full month grid that is silently about something else.

test('a calendar page binds to the one entity carrying a date column', () => {
  const entities = [
    {
      name: 'Bill',
      label: '计划账单',
      fields: [
        { name: 'name', label: '名称', type: 'text' },
        { name: 'amount', label: '预期金额', type: 'currency' },
        { name: 'dueDate', label: '到期日', type: 'date' },
      ],
    },
    { name: 'Category', label: '分类', fields: [{ name: 'name', label: '名称', type: 'text' }] },
  ];
  const { views, report } = pageSurfaces(
    '## 7. 页面与信息架构\n- 日历页面（/calendar/）：显示月度日历和日详情。\n', entities,
  );
  const calendar = views.find(view => view.route === '/calendar');
  assert.ok(calendar, 'the page the request routed has to exist');
  assert.equal(calendar.entity, 'Bill');
  assert.equal(calendar.type, 'CalendarView');
  // The axis too: `ViewRenderer` mounts `TemporalCalendarView` on `view.schedule` and the
  // `Calendar` kind together, so a bind with no `schedule` is the fallback adapter again.
  assert.equal(calendar.schedule.dateField, 'dueDate');
  assert.equal(calendar.schedule.amountField, 'amount');
  assert.deepEqual(report.unbound, []);
});

test('a calendar page over two dated entities stays unbound and is reported', () => {
  // Two candidates is a guess, and the wrong one renders a month of somebody else's
  // records. Reported so the authoring turn answers it.
  const entities = [
    { name: 'Bill', label: '计划账单', fields: [{ name: 'dueDate', label: '到期日', type: 'date' }] },
    { name: 'Txn', label: '交易', fields: [{ name: 'paidOn', label: '支付日期', type: 'date' }] },
  ];
  const { views, report } = pageSurfaces(
    '## 7. 页面与信息架构\n- 日历页面（/calendar/）：显示月度日历。\n', entities,
  );
  assert.equal(views.find(view => view.route === '/calendar'), undefined);
  assert.deepEqual(report.unbound, ['日历页面']);
  assert.deepEqual(report.ambiguous, [
    { page: '日历页面', kind: 'CalendarView', candidates: ['Bill', 'Txn'] },
  ]);
});

test('a calendar page over a domain with no date column stays unbound', () => {
  const entities = [
    { name: 'Category', label: '分类', fields: [{ name: 'name', label: '名称', type: 'text' }] },
  ];
  const { views, report } = pageSurfaces(
    '## 7. 页面与信息架构\n- 日历页面（/calendar/）：显示月度日历。\n', entities,
  );
  assert.equal(views.find(view => view.route === '/calendar'), undefined);
  assert.deepEqual(report.unbound, ['日历页面']);
});

test('a label match still outranks the structural bind', () => {
  // 日程 is an entity here, so the page is about it whatever else carries a date. The
  // structural rule is a fallback for a title nothing answers, never an override.
  const entities = [
    { name: 'Schedule', label: '日历', fields: [{ name: 'name', label: '名称', type: 'text' }] },
    { name: 'Bill', label: '账单', fields: [{ name: 'dueDate', label: '到期日', type: 'date' }] },
  ];
  const { views } = pageSurfaces(
    '## 7. 页面与信息架构\n- 日历页面（/calendar/）：月视图。\n', entities,
  );
  assert.equal(views.find(view => view.route === '/calendar').entity, 'Schedule');
});

test('the structural bind reads no name at all', () => {
  // The discipline every rule in this repo is held to: scramble every label and name in the
  // domain and the answer has to be the same one. A rule that survives this is reading the
  // shape; a rule that does not is the twelfth guesser.
  const scrambled = [
    {
      name: 'q7x',
      label: 'q7x',
      fields: [
        { name: 'f0b', label: 'f0b', type: 'text' },
        { name: 'z2k', label: 'z2k', type: 'currency' },
        { name: 'm9v', label: 'm9v', type: 'date' },
      ],
    },
    { name: 'w3d', label: 'w3d', fields: [{ name: 'p1c', label: 'p1c', type: 'text' }] },
  ];
  const { views } = pageSurfaces(
    '## 7. 页面与信息架构\n- 日历页面（/calendar/）：显示月度日历和日详情。\n', scrambled,
  );
  const calendar = views.find(view => view.route === '/calendar');
  assert.equal(calendar.entity, 'q7x');
  assert.equal(calendar.type, 'CalendarView');
  assert.equal(calendar.schedule.dateField, 'm9v');
});

test('a page whose kind names no structural requirement is not bound structurally', () => {
  // `Dashboard` answers no single entity and already has its own branch; `Chart` and
  // `Gallery` name a rendering, not a shape the schema can be asked about — the 416 packs
  // measured an image field predicting `Gallery` at 0% precision. Only the two kinds whose
  // requirement is a column type or a transition graph get to bind.
  const entities = [
    { name: 'Photo', label: '照片', fields: [{ name: 'file', label: '文件', type: 'image' }] },
  ];
  const { report } = pageSurfaces(
    '## 7. 页面与信息架构\n- 画廊页面（/gallery/）：图墙。\n', entities,
  );
  assert.deepEqual(report.unbound, ['画廊页面']);
});

// A bullet whose label is an ascii system name plus its Chinese alias in parentheses is
// longer than the 24-character cap that keeps sentences out of the object list. Measured
// on a fleet console: `RequisicaoAbastecimento（加油请求）` -- one of five objects, the only
// one past 18 ascii characters -- was dropped from the draft, and the four beside it read.
test('an object whose label carries a long ascii alias is still read as an object', () => {
  const text = `## 3. 核心对象与关系

- **Veiculo（车辆）**：包含车牌、型号、年份。
- **RequisicaoAbastecimento（加油请求）**：关联车辆、司机，记录请求数量、燃料类型、日期。
- **BaixaAbastecimento（加油确认）**：由加油员确认实际加油量、里程表、加油站/油泵，关联请求。
`;
  const objects = prdProseObjects(text);
  const labels = objects.map(object => object.label);
  assert.ok(labels.some(label => label.includes('加油请求')), labels.join(' | '));
  const request = objects.find(object => object.label.includes('加油请求'));
  assert.deepEqual(request.fields.map(field => field.label ?? field), ['请求数量', '燃料类型', '日期']);
  // A sentence whose first clause happens to precede a colon is still a sentence.
  assert.equal(prdProseObjects('## 3. 核心对象与关系\n\n系统需要在每一次加油确认完成之后立刻通知车队经理并记录时间：以便审计。\n').length, 0);
});
