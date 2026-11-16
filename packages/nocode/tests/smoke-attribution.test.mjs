// 冒烟判据的归属：一条发现指名的实体，必须是它数到的那个控件真正属于的实体。
//
// 八份交付评审里，这一层出了三种互不相干的错判，三种都让一个正确的产物拿到 `blocked` 和
// 退出码 1，或者让报告写下一个假的组件名：
//
//   1. 多实体仪表盘：`withheld` 只数页面上的 create 控件个数、不追它属于哪个实体，于是把
//      `view.entities` 里任何一个未授权实体都算成越权控件。实测反证是页面上那一个新建控件
//      打开的标题是「新建支出」，而 admin 对 Expense 有 create 授权。
//   2. 详情按钮：`update` 选择器带着 `[data-record-detail-target]`——记录主字段那个「点开
//      看详情」的按钮，属于读的能力。任何一个行为正确的只读角色列表页都会 fail。
//   3. archetype：`subjectOf` 只读 `view.entities[0]`，而审计侧读的
//      `industry/final-app-definition.json` 里视图带的是 `entity`（单数）、实体挂在
//      `app.entities` 下。两个键都读错，Chart/Gallery/Attachments 一律降级成 Dashboard。
//
// 这三条都不是「更严格一点」能解决的，因为三条的错误方向都是**多报**。钉的是归属规则本身。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { canonicalKindFor, viewEntities } from '../scripts/archetype-map.mjs';
import { assetPaths } from '../scripts/lib/assets.mjs';
import { capabilitiesOf, mutationSubjects } from '../scripts/render-capabilities.mjs';
import {
  RECORD_ENTRY, SELECTORS, commitVerdict, refusalDetail, refusalsByScope, seedDrift, smokeFlows, refusedByRule } from '../scripts/smoke.mjs';

const IMAGE_ENTITY = {
  name: 'Photo',
  primaryField: 'caption',
  fields: [{ name: 'caption', type: 'text' }, { name: 'shot', type: 'image' }],
};

// 载荷侧真实的形状：视图用 `entity`（单数），实体挂在 `app` 下。
// `forge derive --help` 的 View 形状里根本没有 `entities` 这个键，所以照文档写载荷的人
// 不会写它——这正是这份契约必须长这样的原因。
const authored = {
  app: {
    audience: 'tob',
    entities: [IMAGE_ENTITY],
    views: [{ id: 'gallery', type: 'GalleryView', entity: 'Photo', route: '/g', actions: ['create'] }],
    roles: { admin: { entities: { Photo: { read: true, create: true } } } },
  },
};

test('读视图主体的只剩一份实现——三份互相抄的副本是这条缺陷的传播方式', async () => {
  const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
  for (const file of ['smoke.mjs', 'capability-coverage.mjs']) {
    const source = await readFile(path.join(root, 'scripts', file), 'utf8');
    assert.doesNotMatch(source, /function entitiesOf\(/u,
      `${file} 又抄了一份读实体的实现；archetype-map 那份修好之后它不会跟着修`);
    assert.match(source, /viewEntities/u);
  }
});

test('视图的主体两种拼法都读得出来，单数那种是载荷里唯一存在的', () => {
  assert.deepEqual(viewEntities({ entity: 'Photo' }), ['Photo']);
  assert.deepEqual(viewEntities({ entities: ['Photo'] }), ['Photo']);
  // 主体在前：编译期补出来的数组与作者写的单数一致时不能重复计数。
  assert.deepEqual(viewEntities({ entity: 'Photo', entities: ['Photo', 'Album'] }), ['Photo', 'Album']);
  assert.deepEqual(viewEntities({}), []);
});

test('作者按文档写出来的画廊，审计侧读出来还是画廊', () => {
  assert.equal(canonicalKindFor(authored.app.views[0], authored), 'Gallery');
  // 两个键各自都够把它打回去。主体读不出来 → 视图什么实体都没名，降到 Dashboard；
  // 实体挂在 `app` 下读不出来 → 名了主体却查不到字段，降到 List。修好的是「两个键都读」，
  // 任何一半退回去，上面那条断言就不再成立。
  assert.equal(canonicalKindFor({ ...authored.app.views[0], entity: undefined }, authored), 'Dashboard');
  assert.equal(canonicalKindFor(authored.app.views[0], { entities: [] }), 'List');
  // 编译后的扁平契约（`client/src/contract.ts`）是另一半调用方读的形状，同样要认得。
  assert.equal(
    canonicalKindFor({ id: 'gallery', archetype: 'GalleryView', entities: ['Photo'] },
      { entities: [IMAGE_ENTITY] }),
    'Gallery',
  );
});

test('意图确实达不到时仍然降级——修的是读键，不是把闸门拆了', () => {
  const noPicture = { app: { entities: [{ name: 'Photo', fields: [{ name: 'caption', type: 'text' }] }] } };
  assert.equal(canonicalKindFor(authored.app.views[0], noPicture), 'List');
});

test('多实体仪表盘上，create 控件属于主体实体，update/delete 属于每一张卡', () => {
  const dashboard = capabilitiesOf('Dashboard', 'tob');
  const named = ['Expense', 'Budget', 'Vendor'];
  assert.deepEqual(mutationSubjects(dashboard, 'create', named), ['Expense'],
    'dashboard-view.tsx 页头只画一个 CreateEntry，且每张卡都收到 creatable={false}');
  assert.deepEqual(mutationSubjects(dashboard, 'update', named), named);
  assert.deepEqual(mutationSubjects(dashboard, 'delete', named), named);
  // 其余每一种都只画 view.entities[0]，所以任何动词都只属于主体。
  for (const kind of ['List', 'Board', 'Calendar', 'Timeline', 'Gallery', 'Detail', 'Chart', 'Attachments', 'Form']) {
    for (const verb of ['create', 'update', 'delete']) {
      assert.deepEqual(mutationSubjects(capabilitiesOf(kind, 'tob'), verb, named), ['Expense'],
        `${kind} 的 ${verb} 不该被算到第二个实体头上`);
    }
  }
  // 只有一个实体的视图不受任何影响。
  assert.deepEqual(mutationSubjects(dashboard, 'create', ['Expense']), ['Expense']);
});

const composed = ({ views, roles }) => ({
  app: {
    audience: 'tob',
    entities: [{ name: 'Expense', fields: [{ name: 'title', type: 'text' }] },
      { name: 'Budget', fields: [{ name: 'title', type: 'text' }] }],
    roles,
    views,
  },
});

test('未授权动词那条不落在数不清归属的页面上', () => {
  // admin 对 Expense 有 create、对 Budget 没有。仪表盘上那一个新建控件是 Expense 的。
  const contract = composed({
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Expense: { read: true, create: true }, Budget: { read: true } } },
      },
    },
    views: [
      { id: 'dashboard', type: 'Dashboard', entities: ['Expense', 'Budget'], route: '/', actions: ['create'] },
      { id: 'budgets', type: 'List', entity: 'Budget', route: '/budgets', actions: ['create'] },
    ],
  });
  const { flows } = smokeFlows(contract, { max: 5 });
  const withheld = flows.find(flow => flow.kind === 'withheld');
  assert.ok(withheld, '边界流程仍然要有——修的是它落在哪一页，不是把它删掉');
  assert.equal(withheld.viewId, 'budgets',
    '仪表盘上数到的 create 控件数说不出它属于哪个实体，所以判据必须搬到说得出的那一页');
  assert.equal(withheld.entity, 'Budget');
  // 同一条错判的另一半：仪表盘的 create 也不该给次要实体排变更流程。
  assert.deepEqual(
    flows.filter(flow => flow.kind === 'mutation' && flow.viewId === 'dashboard').map(flow => flow.entity),
    ['Expense'],
  );
});

test('页面上只有一个实体时，页面级计数照旧成立', () => {
  const contract = composed({
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Expense: { read: true, create: true, update: true } } },
        viewer: { entities: { Expense: { read: true } } },
      },
    },
    views: [{ id: 'expenses', type: 'List', entity: 'Expense', route: '/e', actions: ['create', 'update'] }],
  });
  const withheld = smokeFlows(contract, { max: 5 }).flows.find(flow => flow.kind === 'withheld');
  assert.equal(withheld.role, 'viewer');
  assert.equal(withheld.viewId, 'expenses');
});

test('每条流程都带着它页面真正会画的组件名，边界流程也一样', () => {
  const { flows } = smokeFlows(authored, { max: 5 });
  assert.ok(flows.length > 0);
  for (const flow of flows) {
    assert.equal(flow.component, 'Gallery',
      '报告里的 component 一律错过一次：Gallery 被写成 Dashboard，`undrawable` 跟着报假阳性');
  }
});

test('记录入口不是变更控件——两份文件必须一直是同一个说法', async () => {
  const { scripts } = await assetPaths();
  const collector = await readFile(path.join(scripts, 'browser-qa-collector.mjs'), 'utf8');
  const declared = collector.match(/RECORD_ENTRY_SELECTOR = '([^']+)'/u);
  assert.ok(declared, 'collector 的 RECORD_ENTRY_SELECTOR 改名了，这条守卫要跟着走');
  const markers = declared[1].split(', ').map(one => one.trim());
  assert.ok(markers.length >= 3);
  for (const marker of markers) {
    assert.ok(RECORD_ENTRY.includes(marker), `smoke 少认一个记录入口标记：${marker}`);
    for (const verb of ['create', 'update', 'delete']) {
      assert.ok(!SELECTORS[verb].includes(marker),
        `${verb} 选择器里混进了记录入口 ${marker}——只读角色的列表页会因此必然误报`);
    }
  }
  // 真正的 update 控件仍然要认得出来：修法是收窄，不是把这条判据废掉。
  assert.ok(SELECTORS.update.includes('[data-business-action="update"]'));
  assert.ok(SELECTORS.update.includes('[data-business-capability="update"]'));
});

test('填表用的是 collector 自己的那几个函数，不是这里重抄一份', async () => {
  // 动态导入的代价是重命名不会在这里报错，而会在浏览器里跑到一半才报。所以在这里钉住。
  // 也正因为这几个函数是从 collector 拿的，「boolean 是 button[role=checkbox]」「image 是
  // input[type=file]」这类已经被真实产物纠正过一次的知识不需要在 nocode 里再学一遍。
  const { scripts } = await assetPaths();
  const collector = await import(path.join(scripts, 'browser-qa-collector.mjs'));
  for (const name of ['mutationControlMode', 'comboboxSelectionMode', 'mutationFieldValue',
    'boundedMutationSentinel', 'mutationFileAttachment', 'domainProceduresFromUrl',
    'refusedSubmitCause']) {
    assert.equal(typeof collector[name], 'function', `collector 不再导出 ${name}，smoke 的填表会在浏览器里才炸`);
  }
  // 这个模板真正会渲染出来的三种控件形态，都得被认出来。
  assert.equal(collector.mutationControlMode({ tagName: 'button', role: 'combobox', inputType: '' }), 'combobox');
  assert.equal(collector.mutationControlMode({ tagName: 'button', role: 'checkbox', inputType: '' }), 'check');
  assert.equal(collector.mutationControlMode({ tagName: 'input', role: '', inputType: 'file' }), 'attach');
  assert.deepEqual(collector.domainProceduresFromUrl('http://x/api/trpc/domain.create,domain.list'),
    ['domain.create', 'domain.list']);
});

test('create 的入口选择器不会去按表单自己的保存键', () => {
  // `FormActionBar` 有意给保存键打上 data-business-action="create"——浏览器 QA 就靠它找到
  // 表单的命令。于是在 `Form` 那种「整页就是表单」的表面上，create 选择器只匹配得到保存键，
  // 空表单按下去被浏览器的约束校验挡回来，读出来是 `inert-control`。
  const source = readFileSync(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const entry = source.match(/const CREATE_ENTRY = ([^;]+);/u);
  assert.ok(entry, 'CREATE_ENTRY 改名了');
  assert.match(entry[1], /:not\(\[type="submit"\]\)/u);
});

test('模板画 update 用的正是留在选择器里的那个标记', async () => {
  const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
  for (const file of ['entity-list-view.tsx', 'record-cards.tsx', 'record-agenda.tsx', 'dashboard-view.tsx']) {
    const source = await readFile(path.join(root, 'template-fragment/structures', file), 'utf8');
    assert.match(source, /action="update"/u,
      `${file} 不再画 action="update" 了——收窄后的选择器会在这个表面上报 control-absent`);
  }
});

// 提交判据：按下保存之后发生了什么，以及哪些情况**不是**缺陷。
test('产品自己的规则拒绝了假值：不是死按钮，判 inconclusive 而不是 create-refused', () => {
  // 理发店实测：电话必须 05 开头 11 位、PIN 四位、必须勾选同意 —— smoke 打进去的 QA 哨兵值被
  // 服务端 400 拒绝，表单把原因写在脸上。旧判法把它写成 create-refused 并 blocked 整趟。
  const base = {
    verb: 'create', submitted: true, refused: true, blockedControls: false, unfilled: [],
    visibleBeforeReload: false, visibleAfterReload: false,
  };
  assert.deepEqual(commitVerdict({ ...base, refusedByRule: true }),
    { status: 'skip', reason: 'create-refused-by-rule' });
  // 401/403 仍然是缺陷：契约授了 create 的角色被拒。
  assert.deepEqual(commitVerdict({ ...base, refusedByRule: false }),
    { status: 'fail', reason: 'create-refused' });
  assert.equal(refusedByRule([{ procedures: ['manusDomain.create'], status: 400 }], 'create'), true);
  assert.equal(refusedByRule([{ procedures: ['manusDomain.create'], status: 409 }], 'create'), true);
  assert.equal(refusedByRule([{ procedures: ['manusDomain.create'], status: 403 }], 'create'), false);
  assert.equal(refusedByRule([{ procedures: ['manusDomain.create'], status: 500 }], 'create'), false);
  assert.equal(refusedByRule([{ procedures: ['manusDomain.create'], status: 400 }, { procedures: ['manusDomain.create'], status: 403 }], 'create'), false, '混着 403 就不是规则拒绝');
  assert.equal(refusedByRule([{ procedures: ['manusDomain.list'], status: 400 }], 'create'), false, '读的 400 不是写的拒绝');
});

test('落库判据的分支顺序：先问重载后还在不在', () => {
  const base = {
    verb: 'create', submitted: true, refused: false, blockedControls: false, unfilled: [],
    visibleBeforeReload: false, visibleAfterReload: false,
  };
  assert.deepEqual(commitVerdict({ ...base, visibleAfterReload: true }),
    { status: 'pass', reason: 'committed' });
  // 重载后还在，就不再追问别的——包括 400。产物是对的。
  assert.equal(commitVerdict({ ...base, refused: true, visibleAfterReload: true }).status, 'pass');
});

test('填不满表单是这趟自己的短板，不是产物的缺陷', () => {
  const gap = commitVerdict({
    verb: 'create', submitted: false, refused: false, blockedControls: false,
    unfilled: ['ownerId'], visibleBeforeReload: false, visibleAfterReload: false,
  });
  assert.equal(gap.status, 'skip');
  assert.equal(gap.reason, 'pass-gap');
  // 浏览器自己拒了控件则相反：那是产物的。
  assert.equal(commitVerdict({
    verb: 'create', submitted: false, refused: false, blockedControls: true,
    unfilled: ['ownerId'], visibleBeforeReload: false, visibleAfterReload: false,
  }).finding ?? 'create-not-submitted', 'create-not-submitted');
});

test('服务端收下了、页面没画出来，判 inconclusive 而不是缺陷', () => {
  // 有界的仪表盘卡片、月份范围、没投影这一列、ToC 提交后读不回——四种正确的产物都长这样。
  const verdict = commitVerdict({
    verb: 'create', submitted: true, refused: false, blockedControls: false, unfilled: [],
    visibleBeforeReload: false, visibleAfterReload: false,
  });
  assert.equal(verdict.status, 'skip');
  assert.equal(verdict.reason, 'unprojected');
});

// 一次 400 归到哪一头。出处是一份真实交付的费用控制台:
//
//   fail create MonthlyExpense as operator — create-refused
//   「the server refused the save (manusDomain.list → HTTP 400; ×3) ... on values this
//    form itself accepted」
//
// 括号里三条全是 `list`,是**查询**;这趟按下的 `create` 答的是 200,根本不在括号里。这句话
// 每一个分句都是假的,而它把读者指向表单、校验和角色授权 —— 真正的缺陷是这一页读不出记录。
// 归属规则本身就是判据:`submitted` 用哪个正则认出「写发出去了」,「写被拒了」就得用同一个。
test('页面自己的读答 400,不能写成「服务端拒绝了这次保存」', () => {
  const answers = [
    { procedures: ['manusDomain.create'], status: 200 },
    { procedures: ['manusDomain.list'], status: 400 },
    { procedures: ['manusDomain.list'], status: 400 },
  ];
  assert.deepEqual(refusalsByScope(answers, 'create'), {
    mutation: [],
    read: ['manusDomain.list → HTTP 400', 'manusDomain.list → HTTP 400'],
  });
  // 写自己被拒仍然记在写头上。
  assert.deepEqual(
    refusalsByScope([{ procedures: ['manusDomain.create'], status: 403 }], 'create').mutation,
    ['manusDomain.create → HTTP 403'],
  );
  // tRPC 的批请求只答一个状态码,同一条 URL 里带着写的那次不能被同行的 list 洗白。
  assert.deepEqual(
    refusalsByScope([{ procedures: ['manusDomain.list', 'manusDomain.create'], status: 400 }], 'create'),
    { mutation: ['manusDomain.list,manusDomain.create → HTTP 400'], read: [] },
  );
  // 200 不是拒绝,认不出的动词不往写头上记。
  assert.deepEqual(refusalsByScope([{ procedures: ['manusDomain.create'], status: 200 }], 'create'),
    { mutation: [], read: [] });
  assert.deepEqual(refusalsByScope([{ procedures: ['manusDomain.create'], status: 400 }], 'delete'),
    { mutation: [], read: ['manusDomain.create → HTTP 400'] });
});

test('写入被拒时保留 tRPC 的业务错误，而不是只报 HTTP 400', () => {
  const body = JSON.stringify({
    error: { json: { message: 'ServiceVisit.workOrder is required', data: { code: 'BAD_REQUEST' } } },
  });
  assert.equal(refusalDetail(body), 'ServiceVisit.workOrder is required');
  assert.equal(refusalDetail('<html>proxy failure</html>'), 'proxy failure');
  assert.deepEqual(refusalsByScope([{
    procedures: ['manusDomain.create'], status: 400,
    detail: 'ServiceVisit.workOrder is required',
  }], 'create'), {
    mutation: ['manusDomain.create → HTTP 400 · ServiceVisit.workOrder is required'],
    read: [],
  });
});

test('读被拒是另一条发现,而且排在「写去哪儿了」的每一问之前', () => {
  const base = {
    verb: 'create', submitted: true, refused: false, readRefused: true, blockedControls: false,
    unfilled: [], visibleBeforeReload: false, visibleAfterReload: false,
  };
  assert.deepEqual(commitVerdict(base), { status: 'fail', reason: 'read-refused' });
  // 写本身也被拒时,写的那条在前 —— 修好读并不会让一次被拒的保存变成没发生。
  assert.equal(commitVerdict({ ...base, refused: true }).reason, 'create-refused');
  // 「画出来了又没了」和「收下了没画」在一张读不出东西的页面上都解释不了任何事,
  // 不许再借这两条往写头上记一笔。
  assert.equal(commitVerdict({ ...base, visibleBeforeReload: true }).reason, 'read-refused');
  // 重载后还在,读就没坏到能盖住这次成功。
  assert.equal(commitVerdict({ ...base, visibleAfterReload: true }).status, 'pass');
  // 默认不传等同于没有读被拒,原来的三条分支一字不动。
  assert.equal(commitVerdict({ ...base, readRefused: undefined }).reason, 'unprojected');
});

test('读被拒的那次写要进回放账,回放是它唯一的去处', () => {
  const drift = seedDrift([
    { kind: 'mutation', verb: 'create', status: 'fail', finding: 'read-refused' },
  ]);
  assert.ok(drift, '服务端收下了却读不回来的写,不能被当成「这趟什么都没写」');
  assert.equal(drift.unconfirmed, 1);
  assert.equal(drift.added, 0, '没有 id 就没有 pass,也就没有可单独删掉的记录');
  assert.match(drift.changes, /the server accepted and the page does not draw/u);
  // 被拒的保存仍然什么都没写。
  assert.equal(seedDrift([{ kind: 'mutation', verb: 'create', status: 'fail', finding: 'create-refused' }]), null);
});

test('画出来了、重载后没了，才是那个静默 200', () => {
  for (const verb of ['create', 'update']) {
    const verdict = commitVerdict({
      verb, submitted: true, refused: false, blockedControls: false, unfilled: [],
      visibleBeforeReload: true, visibleAfterReload: false,
    });
    assert.deepEqual(verdict, { status: 'fail', reason: `${verb}-not-persisted` });
  }
});

// 这一趟到底动了哪些数据 —— 归属规则与上面三条同源：数的是这条流程真正按下的那个动词。
test('数的是变更流程自己按下的动词，越权流程不算一次写入', () => {
  const drift = seedDrift([
    { kind: 'mutation', verb: 'delete', status: 'pass' },
    { kind: 'mutation', verb: 'create', status: 'pass' },
    { kind: 'withheld', verb: 'update', status: 'pass' },
  ]);
  assert.deepEqual(
    { removed: drift.removed, added: drift.added, edited: drift.edited, unconfirmed: drift.unconfirmed },
    { removed: 1, added: 1, edited: 0, unconfirmed: 0 },
  );
  // withheld 那条带的是它检查了「没被画出来」的动词，不是一次写入。
  assert.doesNotMatch(drift.changes, /changed one value/u);
  assert.match(drift.changes, /removed 1 seed record/u);
  assert.match(drift.changes, /wrote 1 record/u);
});

test('什么都没写就没有可回放的东西', () => {
  assert.equal(seedDrift([{ kind: 'mutation', verb: 'create', status: 'fail' }]), null);
  assert.equal(seedDrift([]), null);
});

// 「删除按钮不在页面上」和「页面上没有东西可删」是同一张截图。
//
// 出处是一份交付的费用控制台:`fail delete recurring-approvals as admin — control-absent`,
// 整趟 smoke 判 blocked。那一页是一个 query 限定的列表,谓词当期一条都不匹配,而 update /
// delete 的控件是挂在**行**上的 —— 一张空表画出 0 个删除键是正确的。选流那一侧只读契约
// (`view.actions` ∩ 这个 kind 画得出的动词),从来不问这一页有没有行。
//
// 行数这个函数本来就要数(`recordsBefore` 紧接着就在数),只是数在了那条 return 之后。
test('an empty page is not a missing control, and a page with rows still is', async () => {
  const { ROW_SCOPED_VERBS } = await import('../scripts/smoke.mjs');
  const source = readFileSync(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');

  // 挂在行上的动词才有这条豁免。新建入口在表头上,空表照样该画出来。
  assert.equal(ROW_SCOPED_VERBS.has('update'), true);
  assert.equal(ROW_SCOPED_VERBS.has('delete'), true);
  assert.equal(ROW_SCOPED_VERBS.has('transition'), true);
  assert.equal(ROW_SCOPED_VERBS.has('create'), false, '空表上没有新建入口仍然是缺陷');

  // 顺序就是这条缺陷本身:行数必须在报 `control-absent` **之前**数出来。
  const branch = source.slice(source.indexOf('if (count === 0 && !openAlready) {'));
  const counted = branch.indexOf('SELECTORS.record');
  const failed = branch.indexOf("finding: 'control-absent'");
  assert.ok(counted > 0 && counted < failed,
    '行数要在这条分支里、在报缺陷之前数出来——数在后面等于没数');

  // 空表报 skip 且说清怎么让它变得可按。
  assert.match(branch.slice(0, failed), /reason: 'no-records'/u);
  assert.match(branch.slice(0, failed), /nocode fixtures <root> --apply/u,
    '「这一页为什么是空的」是 fixtures 那一侧的问题,要指过去');

  // 有行还找不到控件时,消息要把行数说出来,否则读者仍然分不出这两种情形。
  assert.match(branch.slice(failed), /which is showing \$\{rows\} record\(s\)/u);

  // 「这一页是空的」和「这一页读不出东西」也是同一张截图,而空态那句话是一条**指令**:
  // 去播种。真实那趟里两页都收到了这条指令,同一份结果里的回放写着 2481/2481 已在库中。
  // 所以读被拒必须问在空态之前,否则读者照着做,做完还是这张截图。
  const refused = branch.indexOf("finding: 'records-unreadable'");
  const empty = branch.indexOf("reason: 'no-records'");
  assert.ok(refused > 0 && refused < empty,
    '读被拒要问在空态之前——问在后面等于把「去播种」发给一个根本读不出数据的页面');
  assert.match(branch.slice(0, refused), /rows === 0 && loadRefusals\.length > 0/u,
    '判据是这一页自己的读答了 4xx,不是别处的某次失败');
  // 而这条判据要有东西可读:进这一页的那次导航必须被监听。
  assert.match(source, /page\.on\('response', onLoadResponse\)/u);
  assert.match(source, /page\.off\('response', onLoadResponse\)/u,
    '监听器不摘掉会跟着这个 page 一路听到后面的流程里去');
});

test('读不出来的空页面不是一次写入——回放账上不能多出一条', () => {
  // `records-unreadable` 一个按钮都没按下去。它与 `read-refused` 是同一条缺陷的两头,
  // 但只有后者背后可能真有一行落了库,所以只有后者进账。
  assert.equal(seedDrift([
    { kind: 'mutation', verb: 'create', status: 'fail', finding: 'records-unreadable' },
  ]), null);
});

// 删除也可能被产品自己的规则拒掉（引用完整性 409）：那是规则在工作，不是死按钮。
test('a delete the product refused by its own rule is classified like a refused create', async () => {
  const { refusedByRule } = await import('../scripts/smoke.mjs');
  assert.equal(refusedByRule([{ procedures: ['manusDomain.remove'], status: 409 }], 'delete'), true);
  assert.equal(refusedByRule([{ procedures: ['manusDomain.remove'], status: 403 }], 'delete'), false, '403 是授权拒绝，不是规则');
  assert.equal(refusedByRule([{ procedures: ['manusDomain.list'], status: 409 }], 'delete'), false, '别的过程不算这次删除');
});
