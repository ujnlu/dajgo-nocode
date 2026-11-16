// Four things a `derive` payload can say that a later stage is certain to object to,
// each decidable from the payload alone and each currently first seen one to three
// stages later. `predictableRefusals` in derive-domain.mjs is the check; this is the
// evidence it was built from and the guard on the premises it rests on.
//
// Every rule here was validated against a measured run of a 12-entity cold-chain
// payload before it was written, on both the firing and the non-firing side:
//
//   `actions: []`             -> scaffold refused 4x REQUIREMENT_INTERACTION_GAP; adding
//                                one action cleared all four and scaffold passed.
//   `consignors.phone` column -> the `fixtures` gate failed; dropping the column passed.
//   `ops-overview` 1 entity   -> painted 5.0% of a 1440x900 fold; at five entities the
//                                same page painted 16.7%, verify still ok.
//   3 orphan `EntityDetail`   -> `routes` warn; two nav entries left exactly one warn.
//
// The last test in this file is the important one. Three of the four rules predict what
// a specific line of *other* code will do, and a rule like that is worthless the moment
// that line changes without this one. So the premises are asserted against the real
// files rather than restated here -- if `demo-fixtures.ts` stops blanking `phone`, or
// `route-reachability.mjs` stops warning about an unopened View, these tests fail and
// say which premise died. A lint that quietly keeps predicting a rule nobody enforces
// any more is worse than no lint: it spends the reader's attention on a non-problem.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain, predictableRefusals } from '../scripts/derive-domain.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-refusals-'));

// One action, so `no-actions` stays quiet in every test that is not about it.
const ACTIONS = [{ id: 'ship', label: '发运', entity: 'Order', type: 'update_record' }];

function payload({ fields, views, navigation, actions = ACTIONS }) {
  return {
    name: '冷链运营',
    locale: 'zh-CN',
    entities: [
      {
        name: 'Order',
        label: '订单',
        primaryField: 'code',
        fields: [{ name: 'code', label: '单号', type: 'text', required: true }, ...fields],
      },
      { name: 'Lot', label: '批次', primaryField: 'lotNo', fields: [{ name: 'lotNo', label: '批号', type: 'text', required: true }] },
    ],
    roles: [{ id: 'admin', label: '管理员' }],
    views,
    navigation,
    actions,
  };
}

async function refusals(input) {
  const authored = await deriveDomain(await root(), input, { prompt: '冷链仓储运营' });
  const warning = authored.WARNING_PREDICTABLE_REFUSALS;
  return {
    blocks: (warning?.blocks ?? []).map(entry => entry.rule),
    degrades: (warning?.degrades ?? []).map(entry => entry.rule),
    warning,
  };
}

const listView = extra => ({ id: 'orders', type: 'EntityList', title: '订单', entity: 'Order', ...extra });
const nav = [{ label: '订单', view: 'orders' }];

test('a payload declaring no actions is told so, and one action silences it', async () => {
  const without = await refusals(payload({
    fields: [], views: [listView({ columns: ['code'] })], navigation: nav, actions: [],
  }));
  assert.ok(without.blocks.includes('no-actions'),
    'zero actions is the shape that produced four REQUIREMENT_INTERACTION_GAP blockers');

  const with_ = await refusals(payload({
    fields: [], views: [listView({ columns: ['code'] })], navigation: nav,
  }));
  assert.ok(!with_.blocks.includes('no-actions'),
    'one action clears every action-workflow leaf: selection-draft.mjs\'s last fallback is unconditional');
});

test('a column the fixtures always blank is named, and a normal column is not', async () => {
  const blanked = await refusals(payload({
    fields: [{ name: 'phone', label: '电话', type: 'phone' }],
    views: [listView({ columns: ['code', 'phone'] })],
    navigation: nav,
  }));
  assert.ok(blanked.degrades.includes('column-always-blank'));
  const entry = blanked.warning.degrades.find(item => item.rule === 'column-always-blank');
  assert.deepEqual(entry.columns, ['phone']);
  assert.equal(entry.view, 'orders');

  // The same field, off the View. The rows still carry no phone, but nothing puts the
  // hole on screen, so there is nothing for a reader to misread as missing data.
  const offscreen = await refusals(payload({
    fields: [{ name: 'phone', label: '电话', type: 'phone' }],
    views: [listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(!offscreen.degrades.includes('column-always-blank'));
});

test('a required contact field is the harder case: the entity seeds no rows at all', async () => {
  const required = await refusals(payload({
    fields: [{ name: 'phone', label: '电话', type: 'phone', required: true }],
    views: [listView({ columns: ['code', 'phone'] })],
    navigation: nav,
  }));
  assert.ok(required.blocks.includes('entity-seeds-nothing'),
    'demo-fixtures.ts:255 returns [] for the whole entity, not just the field');
  // Not also reported as a blank column: the column is not blank, the table is empty.
  // Saying both would send the reader to delete a column that is not the problem.
  assert.ok(!required.degrades.includes('column-always-blank'));

  const sensitive = await refusals(payload({
    fields: [{ name: 'note', label: '备注', type: 'text', sensitive: true }],
    views: [listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(sensitive.blocks.includes('entity-seeds-nothing'),
    '`sensitive` zeroes the entity whether or not the field is required');
});

// The `EntityForm` half of `detail-view-nothing-opens`. Reported from a delivered Turkish
// dealer console: `sales` declared `create` and `sales-new` was an `EntityForm` over the
// same entity, so the shipped product carried a `Satış Ekle` navigation entry opening a
// full-page form beside a `+ Yeni` button on `Satışlar` opening a dialog over the same 18
// fields. The reviewer's question was why the separate entry existed at all, and nothing
// in the flow had asked it.
test('a standalone create form over an entity whose list already creates is named', async () => {
  const duplicated = await refusals(payload({
    fields: [],
    views: [
      listView({ columns: ['code'], actions: ['create', 'update'] }),
      { id: 'orders-new', type: 'EntityForm', title: '新建订单', entity: 'Order', actions: ['create'] },
    ],
    navigation: [...nav, { label: '新建订单', view: 'orders-new' }],
  }));
  assert.ok(duplicated.degrades.includes('form-view-duplicates-create'));
  const entry = duplicated.warning.degrades.find(item => item.rule === 'form-view-duplicates-create');
  assert.equal(entry.view, 'orders-new');
  assert.equal(entry.entity, 'Order');
  assert.deepEqual(entry.alsoCreatedBy, ['orders'],
    'the finding has to name the surface that already carries the entry, or the reader cannot compare them');

  // The shape `FormView` exists for: the form is the only way in, because no records
  // surface over the entity offers create. Firing here would refuse the one product this
  // View is right for.
  const soleEntry = await refusals(payload({
    fields: [],
    views: [
      listView({ columns: ['code'] }),
      { id: 'orders-new', type: 'EntityForm', title: '新建订单', entity: 'Order', actions: ['create'] },
    ],
    navigation: [...nav, { label: '新建订单', view: 'orders-new' }],
  }));
  assert.ok(!soleEntry.degrades.includes('form-view-duplicates-create'),
    'a read-only list declares no create, so the form is the only door and the rule must stay quiet');
});

test('a Dashboard reading one entity is named; reading several it is not', async () => {
  const thin = await refusals(payload({
    fields: [],
    views: [{ id: 'overview', type: 'Dashboard', title: '总览', entities: ['Order'] }, listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(thin.degrades.includes('single-entity-dashboard'));

  const wide = await refusals(payload({
    fields: [],
    views: [{ id: 'overview', type: 'Dashboard', title: '总览', entities: ['Order', 'Lot'] }, listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(!wide.degrades.includes('single-entity-dashboard'),
    'two entities is a real overview: measured 16.7% fold fill against 5.0% at one');
});

// `derived: true` 的全部作用是把这一列从新建表单、编辑表单和行内编辑里拿掉。没有任何一处
// 计算它 —— 服务端类型上的 `derivedFrom` 是 policies 的键，不是字段的。于是一个照着帮助
// 文本（原话：「the update form prints the computed value read-only」）去声明 预算总额 的
// 作者，拿到的是一列永远为空、且产品里没有任何控件能填的字段。
//
// 反过来那一半已经被一份交付的行政运营控制台记下来了：它把 预算总额/余额/差异/使用率 全
// 声明成可填的普通 currency，评审记「预算计算没有自动化」。同样四个字段的两种读法都不对，
// 只有这一种是无声的。
test('没人写的 derived 列会被点名，导入或工作流写的不会', async () => {
  const orphan = await refusals(payload({
    fields: [{ name: 'totalBudget', label: '预算总额', type: 'currency', derived: true }],
    views: [listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(orphan.degrades.includes('derived-field-nothing-writes'));
  const named = orphan.warning.degrades.find(entry => entry.rule === 'derived-field-nothing-writes');
  assert.deepEqual(named.fields, ['totalBudget'], '要点到具体哪一列，不然作者还得自己找');
  // 三条出路都要说出来，尤其是导入 —— 那是这个键存在的常见理由，而它在 payload 里看不见。
  assert.match(named.decide, /data-mapping\.json/u);
  assert.match(named.decide, /business-rules\.ts/u);

  // 工作流步骤写这一列，就不是没人写。
  const stamped = await refusals({
    ...payload({
      fields: [{ name: 'totalBudget', label: '预算总额', type: 'currency', derived: true }],
      views: [listView({ columns: ['code'] })],
      navigation: nav,
    }),
    workflows: [{
      id: 'settle', label: '结算', enabled: true,
      trigger: { type: 'record_created', entity: 'Order', phase: 'after_save' },
      steps: [{ id: 'stamp', type: 'update_record', values: { totalBudget: '$record.code' } }],
    }],
  });
  assert.ok(!stamped.degrades.includes('derived-field-nothing-writes'));

  // 不声明 derived 的普通列，本来就有输入框，这条规则不该管。
  const editable = await refusals(payload({
    fields: [{ name: 'totalBudget', label: '预算总额', type: 'currency' }],
    views: [listView({ columns: ['code'] })],
    navigation: nav,
  }));
  assert.ok(!editable.degrades.includes('derived-field-nothing-writes'));
});

// 服务端无条件把每一次写入记进 `manus_audit`（带操作人和时间），`RecordDetailDialog` 又把
// 每条记录自己的这段历史画出来。所以自己再建一个 AuditLog 实体，是在真的那条轨迹旁边加了
// 第二条手工维护的；而普通实体没有任何东西往里写行，它路由出来的页面就一直是空的。
// 那份交付的控制台正是如此：评审记「操作审计页面为空」，而产品其实一直在审计每一次写入。
test('自建审计实体会被点名，因为运行时已经在记了', async () => {
  const doubled = await refusals({
    ...payload({ fields: [], views: [listView({ columns: ['code'] })], navigation: nav }),
    entities: [
      { name: 'Order', label: '订单', primaryField: 'code', fields: [{ name: 'code', label: '单号', type: 'text', required: true }] },
      { name: 'AuditLog', label: '操作审计', primaryField: 'eventName', fields: [{ name: 'eventName', label: '操作事件', type: 'text', required: true }] },
    ],
  });
  const named = doubled.warning.degrades.find(entry => entry.rule === 'audit-entity-duplicates-the-runtime');
  assert.ok(named, '一个叫 AuditLog / 操作审计 的实体应当被点名');
  assert.equal(named.entity, 'AuditLog');
  // 不能只说「别建」——要说清真的那条在哪，否则读的人会以为产品根本没有审计。
  assert.match(named.note, /manus_audit/u);
  assert.match(named.note, /detail dialog/u);
  // 也不能顺手劝人给它播种：编出来的审计轨迹比空页面更坏。
  assert.match(named.decide, /invented actors/u);
  // 那次交付的空页面是照要求做的,不是默认行为 —— 别把「会是空的」写成结论,
  // 该说的是「真的那条轨迹在哪」。
  assert.match(named.decide, /handover/u);

  const plain = await refusals(payload({
    fields: [], views: [listView({ columns: ['code'] })], navigation: nav,
  }));
  assert.ok(!plain.degrades.includes('audit-entity-duplicates-the-runtime'));
});

// 按词匹配是这个仓库付过一次代价的错。语料里 81 个实体命中裸 `audit`,其中
// `MiniBarAudit | 迷你吧稽核` 是酒店迷你吧的实物盘点,跟操作日志毫无关系;
// 收成 audit+log/event/record 这一形状后剩 80 个,全是 AuditLog / AuditEvent / ClaimAuditLog。
test('业务意义上的稽核不算操作日志', async () => {
  const stocktake = await refusals({
    ...payload({ fields: [], views: [listView({ columns: ['code'] })], navigation: nav }),
    entities: [
      { name: 'Order', label: '订单', primaryField: 'code', fields: [{ name: 'code', label: '单号', type: 'text', required: true }] },
      { name: 'MiniBarAudit', label: '迷你吧稽核', primaryField: 'roomNo', fields: [{ name: 'roomNo', label: '房号', type: 'text', required: true }] },
    ],
  });
  assert.ok(!stocktake.degrades.includes('audit-entity-duplicates-the-runtime'));
});

test('a Detail View nothing opens is named; one the navigation names is not', async () => {
  const orphan = await refusals(payload({
    fields: [],
    views: [listView({ columns: ['code'] }), { id: 'order-detail', type: 'EntityDetail', title: '订单详情', entity: 'Order' }],
    navigation: nav,
  }));
  assert.ok(orphan.degrades.includes('detail-view-nothing-opens'));

  const opened = await refusals(payload({
    fields: [],
    views: [listView({ columns: ['code'] }), { id: 'order-detail', type: 'EntityDetail', title: '订单详情', entity: 'Order' }],
    navigation: [...nav, { label: '订单详情', view: 'order-detail' }],
  }));
  assert.ok(!opened.degrades.includes('detail-view-nothing-opens'));
});

test('a payload with none of the four carries no warning at all', async () => {
  const clean = await refusals(payload({
    fields: [{ name: 'total', label: '金额', type: 'number' }],
    views: [
      listView({ columns: ['code', 'total'] }),
      { id: 'overview', type: 'Dashboard', title: '总览', entities: ['Order', 'Lot'] },
    ],
    navigation: [...nav, { label: '总览', view: 'overview' }],
  }));
  assert.equal(clean.warning, undefined,
    'the block is absent rather than empty when there is nothing to say');
});

// The premises. Each rule above predicts what another file does; these assert that file
// still does it. A failure here means the lint is now predicting a rule that no longer
// exists, and the rule -- not the test -- is what has to change.
test('the downstream rules these predictions rest on are still written that way', async () => {
  const fixtures = await readFile(
    path.join(here, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts'),
    'utf8',
  );
  // The whole-entity form (line 255 when this was written) and the per-field form (262).
  assert.match(fixtures, /!field\.nullable && \['email', 'phone'\]\.includes\(field\.sourceType\)/u,
    'entity-seeds-nothing predicts that a required email/phone field zeroes the entity');
  // 这条原本钉的是那一行的字面写法。规则后来被抽成了 `providerStripsField()`，同一个判断
  // 从内联的 `... ) return []` 变成一次函数调用，字面匹配就落空了 —— 而规则本身还在，
  // 只是多了一个登录标识的例外（那一列不剥，否则交付说明印的账号库里没有）。
  // 所以改钉那个函数的定义：判断内容不变，抽不抽成函数都算数。
  assert.match(fixtures, /function providerStripsField\([^)]*\)[\s\S]{0,120}?field\?\.sensitive === true \|\| \['email', 'phone'\]\.includes\(String\(field\?\.sourceType \?\? ''\)\)/u,
    'column-always-blank predicts that such a field is dropped from every seeded record');

  // What makes both decidable from a payload: `sourceType` is the payload's own `type`,
  // and `nullable` is the negation of its `required`. Without these two lines the rules
  // above would be guessing at a mapping rather than reading one.
  //
  // One value is now diverted: a field declaring `sourceType: "autonumber"` compiles to
  // that instead of to its `type`, so the runtime allocates the serial the payload contract
  // says it will. The premise these two rules rest on is unaffected — they read `email` and
  // `phone`, and a field of either type carries no such declaration — but it is the same
  // line, so the assertion names the branch rather than the old literal.
  const plan = await readFile(path.join(here, '../../shared/scripts/domain-plan.mjs'), 'utf8');
  assert.match(plan, /sourceType: field\.sourceType === 'autonumber' \? 'autonumber' : field\.type/u);
  assert.match(plan, /nullable: field\.required !== true/u);

  const routes = await readFile(path.join(here, '../scripts/route-reachability.mjs'), 'utf8');
  assert.match(routes, /no navigation entry/u,
    'detail-view-nothing-opens predicts the routes gate still warns about an unopened View');

  // The unconditional last fallback that makes one action enough for every leaf. If this
  // stops being unconditional, `no-actions`'s advice ("one is enough") stops being true.
  const selection = await readFile(
    path.join(here, '../../shared/scripts/selection-draft.mjs'), 'utf8',
  );
  assert.match(selection, /candidates\.find\(candidate => candidate\.kind === 'action'\)/u,
    'no-actions tells the author one action clears every leaf, which rests on this fallback');
});

// The fifth rule, and the only one that calls downstream code instead of restating it.
//
// It exists because the four above were wrong about a real payload in a way that looked
// right. On a 9-entity toC coffee brand, `entity-seeds-nothing` predicted `Order` would
// seed no records because it carries a required `phone` -- and `Order` did seed nothing.
// The phone was never read: `fixtureModeConstraint` had already set the entity
// `empty-state` on the label `订单`, and the same run emptied `StoreVisit` (`到店预约`)
// which nothing predicted. Measured `fixture-plan.json` from that run:
// `Order:empty-state`, `StoreVisit:empty-state`, the other seven `initial-data`.
//
// A toC payload, so `providerBlocksDemoFixtures` engages -- on `tob` it returns false at
// the first line, which is why every test above is unaffected by this rule.
function tocPayload({ roles, entities, audience = 'toc' }) {
  return {
    name: '咖啡品牌',
    locale: 'zh-CN',
    audience,
    entities,
    roles,
    views: entities.map(entity => ({
      id: `${entity.name.toLowerCase()}-list`,
      type: 'EntityList',
      title: entity.label,
      entity: entity.name,
      columns: [entity.primaryField],
    })),
    navigation: entities.map(entity => ({ label: entity.label, view: `${entity.name.toLowerCase()}-list` })),
    actions: ACTIONS,
  };
}

const bean = { name: 'CoffeeBean', label: '咖啡豆', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text', required: true }] };
const order = { name: 'Order', label: '订单', primaryField: 'orderNo', fields: [{ name: 'orderNo', label: '单号', type: 'text', required: true }] };
const roast = { name: 'RoastBatch', label: '烘焙批次', primaryField: 'batchNo', fields: [{ name: 'batchNo', label: '批号', type: 'text', required: true }] };

// `Object.keys(roles)[0]` becomes `defaultRole` when the payload does not name one
// (derive-domain.mjs), so the order these are declared in decides the whole rule.
const openDefault = { admin: { label: '管理员', access: '*' }, visitor: { label: '访客', entities: { CoffeeBean: { read: true } } } };
const visitorDefault = { visitor: { label: '访客', entities: { CoffeeBean: { read: true } } }, admin: { label: '管理员', access: '*' } };

test('an entity the fixture planner will not seed is named, with the cause that decides the fix', async () => {
  // `admin` first, so every entity counts as publicly readable and only the name test
  // can fire. Reproduces the measured run: two entities out, both on their labels.
  const byName = await refusals(tocPayload({ roles: openDefault, entities: [bean, order, roast] }));
  const named = byName.warning.degrades.filter(entry => entry.rule === 'toc-entity-seeds-empty');
  assert.deepEqual(named.map(entry => entry.entity), ['Order'],
    '`订单` matches TRANSACTIONAL_ENTITY; `咖啡豆` and `烘焙批次` do not');
  assert.equal(named[0].cause, 'name',
    'no permission change moves this one, and the advice has to say so');

  // The same three entities, `visitor` declared first. Nothing about the domain changed
  // -- only which role is the default -- and `RoastBatch` goes from seeded to empty.
  const byAuth = await refusals(tocPayload({ roles: visitorDefault, entities: [bean, order, roast] }));
  const all = byAuth.warning.degrades.filter(entry => entry.rule === 'toc-entity-seeds-empty');
  assert.deepEqual(
    Object.fromEntries(all.map(entry => [entry.entity, entry.cause])),
    { Order: 'name', RoastBatch: 'authorization' },
    'the default role cannot read RoastBatch, so the planner will not seed it either',
  );
  assert.match(all.find(entry => entry.entity === 'RoastBatch').decide, /Grant the default role/u,
    'the authorization cause is the fixable one and its advice is the one that names the fix');
});

test('a toB payload is untouched by the toC seeding rule', async () => {
  const tob = await refusals(tocPayload({ roles: openDefault, entities: [bean, order, roast], audience: 'tob' }));
  assert.ok(!tob.degrades.includes('toc-entity-seeds-empty'),
    'providerBlocksDemoFixtures returns false on its first line for any audience but toc');
});

test('the planner\'s refusal suppresses the field-level rule rather than doubling it', async () => {
  // `Order` with a required `phone` is the exact shape that misattributed. Both rules
  // can see it; only the one that will actually decide may speak.
  const orderWithPhone = {
    ...order,
    fields: [...order.fields, { name: 'phone', label: '电话', type: 'phone', required: true }],
  };
  const seen = await refusals(tocPayload({ roles: openDefault, entities: [bean, orderWithPhone] }));
  assert.ok(seen.degrades.includes('toc-entity-seeds-empty'));
  assert.ok(!seen.blocks.includes('entity-seeds-nothing'),
    'the required phone is real but never consulted: the planner stops earlier, so telling '
    + 'the author to make it optional would send them to edit something that changes nothing');
});

test('the fifth rule\'s premise -- scaffold still decides seeding with this function', async () => {
  const governance = await readFile(
    path.join(here, '../../shared/scripts/generation-governance.mjs'), 'utf8');
  const fixtures = await readFile(path.join(here, '../scripts/fixtures.mjs'), 'utf8');

  // Read as a pure function of (definition, entity) and called with a lifted default
  // role to split the causes. Both properties have to hold for the counterfactual to
  // mean anything.
  assert.match(governance, /export function fixtureModeConstraint\(appDefinition, entity\)/u,
    'the rule calls this directly; a signature change silently breaks the prediction');
  assert.match(governance, /if \(appDefinition\?\.audience !== 'toc' \|\| !entity\) return false/u,
    'the toC gate is what makes this rule inapplicable to every toB payload above');
  // The authorization cause: lifting the default role to access:'*' is what flips it.
  // The branch now carries one exemption -- an entity a staff role reads *and* is granted
  // the transitions of is back-office, not one visitor's private file -- so the assertion
  // names both halves. Without the second half the first would keep passing over a line
  // that had quietly stopped depending on the default role's read grant at all.
  assert.match(governance, /if \(!publiclyReadable\) return !operatorManaged;/u,
    'the authorization cause: lifting the default role to access:\'*\' is what flips it');
  assert.match(governance, /const operatorManaged = operatorManagedEntityNames\(appDefinition\)\.has\(entity\.name\)\s*\n\s*&& !hasProviderBlockedPrimaryField\(entity\)\s*\n\s*&& !strictlyPrivateEntity\(entity\.name, entity\.label\);/u,
    'the exemption is narrow: a granted lifecycle does not license inventing a person, '
    + 'so a strictly private entity and one keyed by a stripped field stay refused');

  // And that scaffold is still the consumer. A prediction about a function nobody calls
  // any more is the failure mode this whole file's last test exists to catch.
  assert.match(fixtures, /fixtureModeConstraint,/u,
    'forge fixtures reads the constraint from generation-governance to write fixture-plan.json');
});

// Said in full once, by reference after that -- and in full again the moment it changes.
//
// The block above repeats verbatim on every `derive` over a root, because an author
// editing one line of a payload re-derives the same refusals from it. Six identical
// copies landed in one measured session at ~5.4KB each, and a tool result is paid again
// by every turn that follows it, so the repetition is the expensive half of a warning
// whose content was already read the first time.
//
// The property under test is not "it prints less". It is the pair: a repeat collapses,
// and a payload edit that actually moves a refusal brings the whole list back without
// being asked. A collapse that never un-collapses would be this warning silently
// disappearing, which is worse than printing it six times.
test('a repeated refusal set collapses, and a changed one comes back in full', async () => {
  const { refusalWarning } = await import('../scripts/derive-domain.mjs');
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const nodePath = (await import('node:path')).default;

  const root = await mkdtemp(nodePath.join(tmpdir(), 'refusals-'));
  const refusals = {
    blocks: Array.from({ length: 8 }, (_, index) => ({
      rule: 'entity-seeds-nothing',
      entity: `Entity${index}`,
      note: 'n'.repeat(300),
      decide: 'd'.repeat(200),
    })),
    degrades: [{ rule: 'single-entity-dashboard', view: 'overview', note: 'x'.repeat(300) }],
  };

  const first = await refusalWarning(root, refusals);
  assert.equal(first.blocks.length, 8, 'the first run over a root says it in full');
  assert.equal(first.degrades.length, 1);
  assert.ok(!first.unchangedSinceLastRun);

  const second = await refusalWarning(root, refusals);
  assert.ok(second.unchangedSinceLastRun, 'an identical set collapses to one line');
  assert.ok(!('blocks' in second), 'and does not also carry the list');
  assert.ok(
    Buffer.byteLength(JSON.stringify(second)) * 5 < Buffer.byteLength(JSON.stringify(first)),
    'the collapsed form has to actually be smaller, not merely shaped differently',
  );

  // Nothing is lost while it is collapsed: the file the summary points at carries the
  // rows, so the pointer is never stale and never missing.
  const stored = JSON.parse(await readFile(second.reportPath, 'utf8'));
  assert.equal(stored.blocks.length, 8);
  assert.equal(stored.blocks[3].note, refusals.blocks[3].note);

  // One refusal clears -- exactly what an author editing the payload is trying to do --
  // and the full list is what they get back.
  const fewer = { ...refusals, blocks: refusals.blocks.slice(0, 7) };
  const third = await refusalWarning(root, fewer);
  assert.equal(third.blocks.length, 7, 'a moved refusal reprints the whole list');
  assert.ok(!third.unchangedSinceLastRun);
});

// The sixth rule: a lifecycle nobody may drive, and a command nobody may run.
//
// `actions` and `transitions` are authorities of their own beside the four CRUD verbs,
// implied by none of them. A role holding `update: true` on an entity whose status field
// declares transitions still gets a 403 from `manusDomain.transition`, and the control
// the renderer drew for it renders permanently disabled.
//
// Measured on a delivered Portuguese fitness console. The payload declared three state
// machines and one custom action and gave neither role either authority. Every static
// gate passed and `verify` was green; the defect surfaced three stages later as
// `403 Role is not allowed to run transition Ativar plano on WorkoutPlan`, after
// scaffold, seed and a browser pass, and cost a repair loop that hand-patched the
// compiled `plan.ts` twice.
//
// Calibrated before it was written, over all 416 shipped packs: it fires on 1 of the 398
// that declare a state machine and 0 of the 251 that declare a custom action. The single
// hit is a true positive -- `toc/toc-legal-trust-firm`'s `LegalConsultationLead` declares
// a lifecycle that not even `admin` may advance. A rule at that precision is worth
// reporting; the last test here holds it there.

const lifecyclePayload = (grant, { actions = [] } = {}) => ({
  name: '训练管理',
  locale: 'zh-CN',
  entities: [
    {
      name: 'WorkoutPlan',
      label: '训练计划',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', type: 'text', required: true },
        {
          name: 'status',
          label: '阶段',
          type: 'status',
          options: [{ value: 'draft' }, { value: 'active' }],
          transitions: [{ from: 'draft', to: 'active', label: '启用' }],
        },
      ],
    },
  ],
  roles: { trainer: { label: '教练', entities: { WorkoutPlan: grant } } },
  views: [{ id: 'plans', type: 'EntityList', title: '训练计划', entity: 'WorkoutPlan', actions: ['create', 'update'] }],
  navigation: [{ label: '训练计划', view: 'plans' }],
  actions,
});

test('a lifecycle no role may drive is named, and granting `transitions` silences it', async () => {
  const without = await refusals(lifecyclePayload({ read: true, create: true, update: true }));
  assert.ok(without.degrades.includes('transitions-granted-to-nobody'),
    'update: true does not carry transitions -- the server 403s and the control draws disabled');

  const with_ = await refusals(lifecyclePayload({ read: true, create: true, update: true, transitions: true }));
  assert.ok(!with_.degrades.includes('transitions-granted-to-nobody'),
    'the authority the payload grants is the authority the rule asks for');
});

test('a command no role may run is named separately, because neither authority implies the other', async () => {
  const commands = [{ id: 'activate', label: '启用', entity: 'WorkoutPlan', type: 'update_record' }];

  // `transitions` granted, `actions` not: the rules must not cover for each other.
  const half = await refusals(lifecyclePayload(
    { read: true, update: true, transitions: true }, { actions: commands },
  ));
  assert.ok(half.degrades.includes('actions-granted-to-nobody'),
    'transitions does not imply actions');
  assert.ok(!half.degrades.includes('transitions-granted-to-nobody'));

  const both = await refusals(lifecyclePayload(
    { read: true, update: true, transitions: true, actions: true }, { actions: commands },
  ));
  assert.ok(!both.degrades.includes('actions-granted-to-nobody'));
});

test('an unrestricted role holds both, so the default single-admin payload stays quiet', async () => {
  const authored = await deriveDomain(await root(), {
    ...lifecyclePayload({ read: true }),
    roles: undefined,
  }, { prompt: '训练计划管理' });
  const degrades = (authored.WARNING_PREDICTABLE_REFUSALS?.degrades ?? []).map(entry => entry.rule);

  assert.ok(!degrades.includes('transitions-granted-to-nobody'),
    '`access: "*"` is every authority, and it is what an omitted `roles` compiles to');
});

test('the rule stays this precise against the shipped corpus', async () => {
  const packRoot = path.join(here, '..', '..', 'shared', 'IndustryPacks');
  const packs = [];
  for (const audience of ['tob', 'toc']) {
    for (const slug of await readdir(path.join(packRoot, audience))) {
      try {
        const { app } = JSON.parse(
          await readFile(path.join(packRoot, audience, slug, 'app-definition.json'), 'utf8'),
        );
        if (app?.entities) packs.push({ id: `${audience}/${slug}`, app });
      } catch { /* not a pack directory */ }
    }
  }
  assert.ok(packs.length > 300, `expected the shipped corpus, read ${packs.length} packs`);

  const stateful = [];
  const fired = [];
  for (const { id, app } of packs) {
    const declaresLifecycle = (app.entities ?? []).some(
      entity => (entity.fields ?? []).some(field => (field.transitions ?? []).length > 0),
    );
    if (!declaresLifecycle) continue;
    stateful.push(id);
    const { degrades } = predictableRefusals(
      { entities: app.entities ?? [], actions: app.actions ?? [] }, [], [], app.roles?.roles ?? {},
    );
    if (degrades.some(entry => entry.rule === 'transitions-granted-to-nobody')) fired.push(id);
  }

  // Not an exact-count assertion: a pack author fixing that one lead lifecycle should not
  // fail this. The claim is the precision -- under 2% of stateful packs, which is what
  // separates a finding worth reading from a line every run scrolls past.
  assert.ok(stateful.length > 300, `expected most packs to declare a lifecycle, read ${stateful.length}`);
  assert.ok(fired.length / stateful.length < 0.02,
    `fired on ${fired.length}/${stateful.length} stateful packs: ${fired.slice(0, 5).join(', ')}`);
});

// `columns` is two keys wearing one name, and this precheck read only one of them.
//
// On an `EntityList` it is the field projection every test above is about; on a
// `GalleryView` it is a grid column *count* -- `pest-gallery` ships `columns: 3` and
// `shipped-contract.mjs` names the split. A payload that copied the corpus's own idiom
// onto its own gallery never reached a refusal: `(view.columns ?? []).filter` threw
// `is not a function` out of the precheck, so `derive` died on a payload the rest of the
// compiler compiles. The refusal set for that payload is empty, which is the point --
// a count carries no column that can be blank.
test('a gallery declaring a column count derives, rather than crashing the precheck', async () => {
  const gallery = await refusals(payload({
    fields: [{ name: 'photo', label: '图片', type: 'image' }],
    views: [
      listView({ columns: ['code'] }),
      { id: 'catalogue', type: 'GalleryView', title: '图册', entity: 'Order', columns: 3 },
    ],
    navigation: [...nav, { label: '图册', view: 'catalogue' }],
  }));
  assert.ok(!gallery.degrades.includes('column-always-blank'),
    'a column count names no field, so no field of it can be always-blank');
});

// ── defaultRole 就是管理员 ────────────────────────────────────────────────────────────
//
// `unauthenticated-is-default-role.test.mjs` 钉的是编译器：匿名角色的取值不得依赖谁持
// `access:'*'`。它拦不住载荷自己把 `defaultRole` 写成那个角色 —— 一份交付的车辆控制台正是
// 这么写的，验收判「未登录用户可能直接获得管理员能力」。这条规则读授权、不读名字。
test('a payload whose default role holds every verb is named before it is built', async () => {
  const { predictableRefusals } = await import('../scripts/derive-domain.mjs');
  const payload = {
    entities: [{ name: 'Vehicle', label: '车辆', fields: [{ name: 'plate', label: '车牌', type: 'text' }] }],
  };
  const roles = {
    admin: { label: '管理员', access: '*' },
    guard: { label: '保安', entities: { Vehicle: { read: true, create: false, update: true, delete: false } } },
  };
  const fired = predictableRefusals(payload, [], [], roles, 'admin').blocks
    .find(block => block.rule === 'default-role-is-unrestricted');
  assert.ok(fired, 'an anonymous request holding delete on everything must be named');
  assert.match(fired.note, /anonymous visitor holds create, update and delete/u);
  assert.match(fired.decide, /guard/u, 'the narrower role the product already declares is the answer');

  // 名字不参与判断:语料上四个命中里三个的默认角色叫 support-agent / responder /
  // relationship-manager,按名字找会一个都找不到。
  const renamed = predictableRefusals(payload, [], [], { responder: roles.admin, viewer: roles.guard }, 'responder');
  assert.ok(renamed.blocks.some(block => block.rule === 'default-role-is-unrestricted'));

  // 四动词逐个写出来和 `access:'*'` 是同一句话。
  const spelledOut = { ...roles, admin: { label: '管理员', entities: { Vehicle: { read: true, create: true, update: true, delete: true } } } };
  assert.ok(predictableRefusals(payload, [], [], spelledOut, 'admin').blocks
    .some(block => block.rule === 'default-role-is-unrestricted'));
});

test('a single-role product has no narrower identity to demand', async () => {
  const { predictableRefusals } = await import('../scripts/derive-domain.mjs');
  const payload = { entities: [{ name: 'Vehicle', label: '车辆', fields: [] }] };
  // `normalizeRoles` 给不写 roles 的载荷写的就是这一个 admin。对它报警等于要求作者编一个
  // 请求里没有的角色出来。
  const only = predictableRefusals(payload, [], [], { admin: { label: '管理员', access: '*' } }, 'admin');
  assert.equal(only.blocks.some(block => block.rule === 'default-role-is-unrestricted'), false);

  // 默认角色本来就窄的产品不动。
  const narrow = predictableRefusals(payload, [], [], {
    admin: { label: '管理员', access: '*' },
    guard: { label: '保安', entities: { Vehicle: { read: true } } },
  }, 'guard');
  assert.equal(narrow.blocks.some(block => block.rule === 'default-role-is-unrestricted'), false);
});

// ── 一个角色都没写 ──────────────────────────────────────────────────────────────────
//
// 上面那条对**只有一个角色**的载荷故意沉默,理由是对的:单一受众的产品没有更窄的身份可退,
// 要求一个就是编一个请求里没有的角色。
//
// 但那条豁免把两件事收在了一起。载荷**自己写了**一个 admin,和载荷**一个角色都没写**、
// `normalizeRoles` 替它写出 `{ admin: { access: '*' } }` 并把 `defaultRole` 也定成它 ——
// 从 `predictableRefusals` 收到的 `roles` 上看这两者一模一样,所以第二种也一起沉默了。
//
// 而第二种的后果就是那条 P0 本身:`router.ts` 用 `defaultRole` 回答不带身份的请求,于是匿名
// 访问者在每个实体上持有 create / update / delete。这件事现在**有**记录 —— `report.defaults
// .roles` 写着 `no roles given; a single admin with full access was written` —— 但它躺在
// `defaults` 里,和「替你填了个标题」同一个音量,说的是「我帮你补了个默认值」,而不是「你没说
// 谁用这个产品,所以现在谁都是管理员」。
//
// 这条规则不编角色。它说的是**你没声明**、以及没声明的后果是什么,决定权仍然在作者手上。
// 语料标定:417 个已发布的包**全部**声明了角色,而且全是多角色,所以这条在整份语料上一次都
// 不响 —— 与这个文件里其余几条同一种标定方式。判据读的是 `payload.roles` 本身,不是
// `normalizeRoles` 之后的结果,因为「有没有说过」只有原文答得出来。
test('一个角色都没写的载荷:合成出来的 admin 不能只当默认值报', async () => {
  const { predictableRefusals } = await import('../scripts/derive-domain.mjs');
  const payload = {
    entities: [{ name: 'Vehicle', label: '车辆', fields: [{ name: 'plate', label: '车牌', type: 'text' }] }],
  };
  // 这正是 `normalizeRoles` 对一份不写 roles 的载荷写出来的那一对。
  const fired = predictableRefusals(payload, [], [], { admin: { label: '管理员', access: '*' } }, 'admin')
    .blocks.find(block => block.rule === 'roles-not-declared');
  assert.ok(
    fired,
    '载荷没说谁用这个产品,而匿名请求因此持有全部动词 —— 这件事要和它的后果一起被点名',
  );
  assert.match(fired.note, /create, update and delete/u, '要说出后果,不是只说「已替你补上」');
  assert.match(fired.decide, /roles/u, '决定权留给作者:说出角色,而不是由这条规则编一个');
});

test('载荷自己写了那一个 admin 时不响 —— 那是作者说的,不是合成的', async () => {
  const { predictableRefusals } = await import('../scripts/derive-domain.mjs');
  const entities = [{ name: 'Vehicle', label: '车辆', fields: [{ name: 'plate', label: '车牌', type: 'text' }] }];
  const normalized = { admin: { label: '管理员', access: '*' } };
  const nested = predictableRefusals(
    { entities, roles: { defaultRole: 'admin', roles: normalized } }, [], [], normalized, 'admin',
  );
  assert.equal(
    nested.blocks.some(block => block.rule === 'roles-not-declared'), false,
    '作者亲手写下的单角色产品是一句声明,不是一个空集',
  );
  // 裸 map 的拼法(没有 `defaultRole` 外层)同样算声明 —— 与 `normalizeRoles` 读的两种拼法一致。
  const bare = predictableRefusals({ entities, roles: normalized }, [], [], normalized, 'admin');
  assert.equal(bare.blocks.some(block => block.rule === 'roles-not-declared'), false);
  // 数组拼法也是声明。
  const list = predictableRefusals(
    { entities, roles: [{ name: 'admin', label: '管理员', access: '*' }] }, [], [], normalized, 'admin',
  );
  assert.equal(list.blocks.some(block => block.rule === 'roles-not-declared'), false);
});

// —— 审批与校验规则：声明了，却没有任何东西执行它 ————————————————————————————
//
// 这两条和这个文件里其余几条是同一种断言:从 payload 一个人就能算出来的、否则要到交付评审
// 才会被人按出来的降级。它们量的都是「谁执行」,不是「写得好不好」。
//
// 语料给了判据,不是我猜的:416 个已发布的包里 382 条 approval 规则**全部**带 `effect`,
// 一条只写 `condition` 的都没有;382 个 `approval_gate` 步骤分布在 200 个包里。也就是说
// 「只有一句话的审批规则」在语料里根本不存在,这两条因此在整份语料上一次都不响。
//
// 实测的反例是一份实验室控制台:审批规则写成 `{ roles: ['doctor','admin'], condition:
// 'approvalStatus must be Approved before status becomes Delivered' }`,旁边的
// `approve-result` 是一条 `update_record`,技师握着 `LabResult: ['*']`。评审用技师账号按下
// 了「批准」,核心流程正确性判 4/15。合同里两处都写着「只有医生能批」,服务端一处都没有。
test('an approval rule with no effect is reported as enforced by nothing', () => {
  const { blocks } = predictableRefusals({
    entities: [{ name: 'LabResult', fields: [] }],
    workflows: [{
      id: 'approve-result',
      trigger: { type: 'record_command', entity: 'LabResult' },
      steps: [{ id: 'set', type: 'update_record', values: { approvalStatus: 'Approved' } }],
    }],
    rules: {
      approval: {
        'doctor-approval': {
          type: 'approval',
          entity: 'LabResult',
          roles: ['doctor', 'admin'],
          condition: 'approvalStatus must be Approved before status becomes Delivered',
        },
      },
    },
  });
  const block = blocks.find(candidate => candidate.rule === 'approval-rule-nothing-enforces');
  assert.ok(block, 'a condition-only approval rule has to be reported');
  assert.equal(block.entity, 'LabResult');
  // 修法必须把两半都说出来 —— 只补 `effect` 而没有 gate 步骤的规则照样不会被问到。
  assert.match(block.decide, /approverRoles/u);
  assert.match(block.decide, /approval_gate/u);
  // 声明过的审批人要原样带进修法里,而不是让作者重猜一遍。
  assert.match(block.decide, /doctor/u);
});

// 第二种拼法失败得不一样,所以分开报:审批人写全了,但没有任何一步去问他们。
// `approval-policy.ts` 只在 `approval_gate` 这一步上拒绝,别处一概不拒绝。
test('an approval rule with an effect but no gate step is reported separately', () => {
  const payload = entity => ({
    entities: [{ name: 'Claim', fields: [] }],
    workflows: [{
      id: 'settle',
      trigger: { type: 'record_command', entity: 'Claim' },
      steps: [
        ...(entity ? [{ id: 'gate', type: 'approval_gate', policy: 'claim-approval' }] : []),
        { id: 'set', type: 'set_state', field: 'status', to: '已结案' },
      ],
    }],
    rules: {
      approval: {
        'claim-approval': {
          type: 'approval',
          entity: 'Claim',
          effect: {
            approverRoles: ['manager'],
            requiredApprovals: 1,
            stateField: 'status',
            approvedState: '已结案',
          },
        },
      },
    },
  });
  const ungated = predictableRefusals(payload(false)).blocks
    .map(block => block.rule).filter(rule => rule.startsWith('approval-rule-'));
  assert.deepEqual(ungated, ['approval-rule-has-no-gate']);
  // 两半都写齐了就必须彻底安静 —— 语料里 382 条走的正是这一条路径。
  const gated = predictableRefusals(payload(true)).blocks
    .map(block => block.rule).filter(rule => rule.startsWith('approval-rule-'));
  assert.deepEqual(gated, []);
});

// `validation` 在这套栈里一个读者都没有:`types.ts` 声明了这个键,没有任何文件读它。
// 所以它不是「写错了」,是「写了也不执行」,而这件事从 payload 上看不出来。
// 第三种失败：审批人写得很规矩，只是这个产品里没有这个角色。
//
// 前两条问「这条审批可执行吗」，这条问「有人能执行吗」。`approvalRoleRefusal` 按名单逐字
// 拒绝，所以一条点名 `admin` 而产品只有 `clinician`/`technician` 的规则，把三个角色全拒了
// —— 而闸门守着的那个命令是唯一的签字入口，记录就停在那儿。上游每一条检查都是满意的：
// 规则有 `effect`，也有 gate。
test('an approval whose approver this product does not have is named', () => {
  const payload = (roles, approverRoles) => ({
    entities: [{ name: 'Result', fields: [] }],
    roles,
    workflows: [{
      id: 'approve',
      trigger: { type: 'record_command', entity: 'Result' },
      steps: [
        { id: 'gate', type: 'approval_gate', policy: 'result-approval' },
        { id: 'set', type: 'set_state', field: 'status', to: '已审' },
      ],
    }],
    rules: {
      approval: {
        'result-approval': {
          type: 'approval',
          entity: 'Result',
          effect: { approverRoles, requiredApprovals: 1, stateField: 'status', approvedState: '已审' },
        },
      },
    },
  });
  const fired = (roles, approverRoles) => predictableRefusals(payload(roles, approverRoles)).blocks
    .filter(block => block.rule === 'approval-rule-names-unknown-role');

  const staff = [{ id: 'technician' }, { id: 'clinician' }];
  const [stranded] = fired(staff, ['admin']);
  assert.ok(stranded, '名单里一个存在的角色都没有，必须报出来');
  assert.equal(stranded.entity, 'Result');
  assert.match(stranded.note, /`admin`/u);
  assert.match(stranded.note, /nobody in this product can sign/u);
  // 修法要说清「拼对这个 id」同时是两件事：不再拒绝，以及把控件画给该按的人。
  assert.match(stranded.decide, /recordActionAllowed/u);

  // `access: '*'` 兜得住，但兜住的不是这条规则写给的那个人 —— 说法要不一样。
  const [adminOnly] = fired([...staff, { id: 'super_admin', access: '*' }], ['admin']);
  assert.match(adminOnly.note, /for the administrator and for nobody it was written about/u);

  // 名单里有一个是真的，其余拼错：报，但别说成没人能签。
  const [partial] = fired(staff, ['clinician', 'admin']);
  assert.match(partial.note, /The named roles that do exist can still sign/u);

  assert.deepEqual(fired(staff, ['clinician']), [], '全都对得上就不该有话说');
  // 没有声明角色的 payload 无从判断 —— 沉默，而不是把每条审批都报一遍。
  assert.deepEqual(fired(undefined, ['admin']), []);
});

// 判据标定在语料自己身上。
//
// 一条会在普通契约上乱响的检查，教给读者的第一件事是忽略它。整份语料 387 条审批规则里
// 只响 3 条，全部落在同一个包上：`smart-eldercare-platform` 把 `admin` / `manager` 写进
// 三条规则的 `approverRoles`，而它自己的角色是 assessor / auditor / caregiver /
// clinician / facility_admin / finance / super_admin / warehouse —— 那三条审批只有
// `access: '*'` 的 super_admin 签得动，而规则写的不是他。
//
// 这是语料内容的缺陷，不是判据的：照报，别为了让这行断言变绿去改那个包。
test('语料标定：387 条审批规则里只有 3 条点名了产品没有的角色', async () => {
  const { fileURLToPath } = await import('node:url');
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../precomputed/packs');
  const files = (await readdir(dir)).filter(name => name.endsWith('.json'));
  assert.ok(files.length > 400, `expected the whole corpus, walked ${files.length}`);
  const fired = [];
  let rules = 0;
  for (const file of files) {
    const pack = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    const approval = Object.fromEntries(
      (pack.rules ?? []).filter(rule => rule.type === 'approval').map(rule => [rule.id, rule]));
    rules += Object.keys(approval).length;
    if (Object.keys(approval).length === 0) continue;
    fired.push(...predictableRefusals({
      entities: pack.entities ?? [],
      roles: pack.roles ?? [],
      workflows: pack.workflows ?? [],
      rules: { approval },
    }).blocks
      .filter(block => block.rule === 'approval-rule-names-unknown-role')
      .map(block => `${pack.pack}: ${block.approvalRule}`));
  }
  assert.equal(rules, 387);
  assert.equal(fired.length, 3, fired.join('\n'));
  assert.ok(fired.every(entry => entry.startsWith('tob/smart-eldercare-platform:')), fired.join('\n'));
});

// 一条永远走不通的边，在 payload 还在作者手里时就说出来。
//
// `conditionRefusal` 对认不出的运算符是拒绝而不是「不满足」——这是对的，但那句话到达的时候
// 产品已经交付了。三种拼法各自造出一条谁都走不通的边，而三种在这里都看得见。
test('一条永远为假的迁移条件在 derive 这一轮被点名', () => {
  const payload = condition => ({
    entities: [{
      name: 'Order',
      label: '订单',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '单号', type: 'text', required: true },
        { name: 'balance', label: '余额', type: 'number' },
        {
          name: 'status',
          label: '状态',
          type: 'status',
          options: [{ value: 'A' }, { value: 'B' }],
          transitions: [{ from: 'A', to: 'B', label: '走', condition }],
        },
      ],
    }],
    roles: [{ id: 'admin', label: '管理员' }],
    views: [],
    navigation: [],
    actions: [],
  });
  const fired = condition => predictableRefusals(payload(condition)).blocks
    .filter(block => block.rule === 'transition-condition-never-true');

  // `in` / `not_in` 是词，比较是符号——所以 `lt` 是最该预料到的那个拼法。
  assert.match(fired({ field: 'balance', operator: 'lt', value: 0 })[0].note, /`lt` is not one of/u);
  assert.match(fired({ field: 'balance', operator: 'in', value: 'x' })[0].note,
    /needs an array `value`/u);
  // 字段名写错最隐蔽：`record[field]` 恒为 undefined，除 `!=` 外每条边都恒假，而 `!=` 恒真
  // ——同一个缺陷穿着相反的答案。
  assert.match(fired({ field: 'unpaid', operator: '<=', value: 0 })[0].note,
    /not a column of Order/u);
  assert.match(fired({ field: 'balance' })[0].note, /no `field` or no `operator`/u);
  assert.deepEqual(fired({ field: 'balance', operator: '<=', value: 0 }), [],
    '写对的阈值不该有话说');
  // 修法要把可用的运算符原样给出来，而不是让作者去翻源码。
  assert.match(fired({ field: 'balance', operator: 'lt', value: 0 })[0].decide, /not_in/u);
});

test('语料标定：417 个包里没有一条永远为假的迁移条件', async () => {
  const { fileURLToPath } = await import('node:url');
  const packRoot = path.join(
    path.dirname(fileURLToPath(import.meta.url)), '../../shared/IndustryPacks');
  const fired = [];
  let packs = 0;
  for (const audience of ['tob', 'toc']) {
    for (const slug of await readdir(path.join(packRoot, audience))) {
      let app;
      try {
        ({ app } = JSON.parse(
          await readFile(path.join(packRoot, audience, slug, 'app-definition.json'), 'utf8')));
      } catch { continue; }
      packs += 1;
      fired.push(...predictableRefusals({
        entities: app.entities ?? [], roles: app.roles ?? [], views: [], navigation: [], actions: [],
      }).blocks
        .filter(block => block.rule === 'transition-condition-never-true')
        .map(block => `${audience}/${slug}: ${block.transition}`));
    }
  }
  assert.ok(packs > 400, `expected the whole corpus, walked ${packs}`);
  assert.deepEqual(fired, [], '语料上报了，说明这条规则开始产生噪声');
});

test('validation rules are reported as prose, with the one place that can refuse a write', () => {
  const { blocks } = predictableRefusals({
    entities: [{ name: 'Payment', fields: [] }],
    rules: {
      validation: {
        'one-payment-per-day': { type: 'validation', entity: 'Payment', condition: '同日仅一次' },
        'refund-ceiling': { type: 'validation', entity: 'Payment', condition: '退款不超过已付' },
      },
    },
  });
  const block = blocks.find(candidate => candidate.rule === 'validation-rule-is-prose');
  assert.ok(block, 'declared validation rules have to be reported as unenforced');
  assert.deepEqual(block.rules, ['one-payment-per-day', 'refund-ceiling']);
  assert.match(block.decide, /business-rules\.ts/u);
  assert.match(block.decide, /beforeCreate/u);
  // 一条都没声明时不能出声:这条规则报的是「声明了但没人执行」,不是「你该写校验」。
  assert.equal(
    predictableRefusals({ entities: [], rules: {} }).blocks
      .some(candidate => candidate.rule === 'validation-rule-is-prose'),
    false,
  );
});

// —— 指标的 `query`：一个解析不出来的 id 会静默变回总数 ————————————————
//
// `metrics` 此前只说得出「数哪个实体」，说不出「数哪些行」。一份交付的实验室控制台首屏写着
// 「待付供应商项 12」，而旁边那张列表（用同一份 payload 早就写好的 `open-payables` 查询筛过）
// 只有 3 条。验收判「工作台核心数字错误」——对的标题下面挂着错的数。
//
// 补上 `query` 之后多出一种新的错法，就是这条守的：`projectContract` 会丢掉解析不出的 id，
// 于是瓦片悄悄变回数全部行，而一个打错的 id 看起来和它本来要修的那个缺陷一模一样。
test('a metric naming an undeclared query is reported before it silently counts everything', () => {
  const payload = {
    entities: [{ name: 'SupplierPayable', fields: [] }, { name: 'Payment', fields: [] }],
    queries: [{
      id: 'open-payables', label: '未结应付', source: 'SupplierPayable',
      where: "record.status == 'Open'",
    }],
    views: [{
      id: 'overview',
      metrics: [
        { id: 'ok', label: '未结供应商项', entity: 'SupplierPayable', aggregate: 'count', query: 'open-payables' },
        { id: 'typo', label: '打错的', entity: 'SupplierPayable', aggregate: 'count', query: 'open-payable' },
        { id: 'crossed', label: '实体不符', entity: 'Payment', aggregate: 'count', query: 'open-payables' },
        { id: 'total', label: '全部应付项', entity: 'SupplierPayable', aggregate: 'count' },
      ],
    }],
  };
  const block = predictableRefusals(payload).blocks
    .find(candidate => candidate.rule === 'metric-query-undeclared');
  assert.ok(block, '解析不出的指标查询必须被点名');
  // 写对的那条和根本没写 query 的那条都不许出声——后者是「这个数就是全部行」的正当写法。
  assert.deepEqual(block.metrics.map(entry => entry.metric), ['打错的', '实体不符']);
  // 两种错法的成因不同，报出来的话也要不同。
  assert.match(block.metrics[0].why, /names no declared query/u);
  assert.match(block.metrics[1].why, /SupplierPayable[\s\S]*Payment|Payment[\s\S]*SupplierPayable/u,
    '实体不符要把查询读的实体和指标数的实体都说出来');
  // 修法要给出能抄的形状，并且点名 label——瓦片把它印成口径。
  assert.match(block.decide, /label/u);
  assert.match(block.decide, /source/u);

  // 全部写对时彻底安静。
  const clean = {
    ...payload,
    views: [{ id: 'overview', metrics: [payload.views[0].metrics[0], payload.views[0].metrics[3]] }],
  };
  assert.equal(
    predictableRefusals(clean).blocks.some(b => b.rule === 'metric-query-undeclared'),
    false,
  );
});

// —— `validation` 的两半：散文报，可执行的回执 ————————————————————————
//
// 这条判据曾经把整族 `validation` 都报成「本栈没有任何读取者」，而 `record-invariants.ts`
// 早就把 `effect.refuse` 编译成服务端检查了。连着三个产品照着这句话把已经生效的规则
// 重新实现进 `business-rules.ts`，或者干脆删掉。报错说一个能用的机制坏了，比不报更贵。
test('an executable `effect` is not reported as prose, and is echoed back as a receipt', () => {
  const result = predictableRefusals({
    entities: [{ name: 'Caja', fields: [] }, { name: 'Payment', fields: [] }],
    rules: {
      validation: {
        'cierre-no-negativo': {
          type: 'validation', entity: 'Caja', condition: 'el cierre no puede ser negativo',
          effect: { refuse: 'record.montoCierre < 0', message: 'negativo' },
        },
        'pago-unico': {
          type: 'validation', entity: 'Payment',
          effect: { unique: ['payDate', 'patient'], message: '重复' },
        },
        'solo-prosa': { type: 'validation', entity: 'Payment', condition: '同日仅一次' },
      },
    },
  });
  const block = result.blocks.find(candidate => candidate.rule === 'validation-rule-is-prose');
  assert.ok(block, '只带 condition 的那条仍然要报');
  assert.deepEqual(block.rules, ['solo-prosa'], '带可执行 effect 的两条不该混进来');
  assert.match(block.note, /2 rule\(s\) in this same key do carry an executable/u);
  assert.deepEqual(result.enforcedValidations, [
    { id: 'cierre-no-negativo', entity: 'Caja', effect: ['refuse'] },
    { id: 'pago-unico', entity: 'Payment', effect: ['unique'] },
  ]);
});

// 每一条都可执行时，这条判据一声不吭 —— 报的是「声明了但没人执行」。
test('a validation key whose every rule executes reports nothing', () => {
  const { blocks } = predictableRefusals({
    entities: [{ name: 'Caja', fields: [] }],
    rules: {
      validation: {
        a: { type: 'validation', entity: 'Caja', effect: { refuse: 'record.x < 0' } },
      },
    },
  });
  assert.equal(blocks.some(candidate => candidate.rule === 'validation-rule-is-prose'), false);
});
