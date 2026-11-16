// 六条同一个病根:**能力装好了,声明没写**。
//
// 每一条都是「运行时机制已在、依赖已装、UI 已画,唯独契约里少一条声明」,于是交付出去的产品
// 有按钮没产物、有取消没理由、有私档没边界 —— 而每一道静态门都是绿的,因为没有一道门在问
// 「请求里说的那句话,契约里有没有对应的一条声明」。
//
// 分两类,两种手法:
//
//   推导没把请求里的话变成声明(U1 / U9 / U13 / U14 / U15) —— 修推导。
//     判据一律从**声明形状**读:装了哪个依赖、契约里有没有那个键、请求里有没有那句话。
//     没有实体名/字段名/行业名白名单 —— 那是这个仓库翻过四次车的那种病。
//
//   声明与组件能力矛盾(U20) —— 修校验,编译期拒绝。
//     `capabilityGaps` 的 `undrawable` 一直算得对,但它只在 `verify` 里报 warn,
//     而 `verify` 跑在 scaffold 之后:声明了却画不出来,应该在 `derive` 当场报错。
//
// 宁可漏报不可误报,这条对 U1 尤其致命:把不该收窄的实体标上 `scope` 会让整个列表空掉,
// 比不收窄更惨。所以每一条推导都配一条「不该响的时候必须沉默」的测试。

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

// `derive` 读的是 `forge/user-prompt.md`(`brief` 写下的那份),所以造一个真根目录,
// 走与生产逐字相同的读取路径。
async function rootWith(request, { packageJson = null } = {}) {
  const root = await scratchDir('nocode-decl-gaps-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request, 'utf8');
  if (packageJson) {
    await mkdir(path.join(root, 'generated-app'), { recursive: true });
    await writeFile(
      path.join(root, 'generated-app/package.json'),
      JSON.stringify(packageJson, null, 2),
      'utf8',
    );
  }
  return root;
}

const findingsFor = async (payload, request, options = {}) => derivePrecheck(
  await rootWith(request, options),
  JSON.stringify(payload),
  { allowFieldLoss: true },
);

const codesOf = findings => new Set(findings.map(finding => finding.code));
const findingWith = (findings, code) => findings.find(finding => finding.code === code) ?? null;

// ---------------------------------------------------------------------------
// U1 —— 只被 `access:"*"` 通配触达的私档,`scope` 无处可落
// ---------------------------------------------------------------------------
//
// 那道题的形状(逐字取自 `final-app-definition.json`):`QuoteArchive` 没有任何角色的
// `entities` 条目,只被两个 `access:"*"` 角色触达。判据 `NOCODE_OWNERSHIP_SCOPE_MISSING`
// 上一轮已经**精确点名**它且零误报 —— 缺的是这条判据只报 warn,而 warn 没人拦。
//
// 「宁可漏报」的那个理由(注入之后种子行归属是 `system-initial-data`,列表整个空掉)
// 已经不成立:`personaScopedOwnership`(`actor-subject.ts:507`)读的就是 `entities` 下的
// `rowScoped(policy)`,一个 `access:"*"` 角色在 `entities` 里写了 `scope:"own"` 之后,
// 播种器会把行**认领**给 `persona-<role>`。所以补上条目之后列表不空 —— 这也正是为什么
// `fix` 要求「先给这个实体写一条显式 grant,再让 scope 有地方待」。

const DEALER_PAYLOAD = Object.freeze({
  entities: [
    // 共享目录/人员表:谁都该看得见每一行。它们必须**不**被判为要收窄。
    { name: 'Product', label: '商品', fields: [{ name: 'title', type: 'text' }] },
    { name: 'Bayi', label: '经销商', fields: [{ name: 'title', type: 'text' }] },
    {
      name: 'Personnel',
      label: '员工',
      fields: [
        { name: 'fullName', type: 'text' },
        { name: 'branch', type: 'relation', relation: 'Bayi', required: true },
      ],
    },
    // 出事的那一个:PRD 说「仅属于创建者」,契约把归属写成普通 text,零个 relation。
    {
      name: 'QuoteArchive',
      label: '报价存档',
      fields: [
        { name: 'quoteNumber', type: 'text', required: true },
        { name: 'ownerId', label: '创建者', type: 'text', required: true },
      ],
    },
  ],
  roles: {
    defaultRole: 'Developer',
    roles: {
      Developer: { label: 'Developer', access: '*' },
      Kurucu: { label: 'Kurucu', access: '*' },
      Yonetici: {
        label: 'Yönetici',
        entities: { Product: { read: true }, Bayi: { read: true } },
      },
    },
  },
});

const DEALER_REQUEST = [
  '核心对象包括:用户、经销商(Bayi)、产品(Ürün)、销售(Satış)、报价存档(Teklif Arşivi)。',
  '用户属于某个经销商(branch_id),销售记录关联客户、产品和支付信息,报价存档仅属于创建者。',
  '- **报价存档(Teklif Arşivim)**:仅Kurucu和Developer可见,个人报价存档,包含新报价表单和报价列表。',
].join('\n');

test('U1 「每人只看自己的」在契约里无处可落时,`derive` 必须拒绝而不是只提醒', async () => {
  const findings = await findingsFor(DEALER_PAYLOAD, DEALER_REQUEST);
  const finding = findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.ok(finding, '这份契约上判据必须响 —— 它上一轮已经精确点名过这个实体');
  assert.equal(
    finding.severity,
    'block',
    '请求明说某个实体只属于某一个人,而契约里**一条 `scope` 都没有**,'
    + '于是收窄永远不生效、每个读得到它的角色都读到所有人的行。'
    + '只报 warn 等于不拦:实测那道题就是 warn 一路绿灯到交付,被判了一条 D0 major。'
    + `实际 severity 是 ${finding.severity}`,
  );
  assert.deepEqual(
    finding.andNoRoleScopesThese,
    ['QuoteArchive'],
    '拦下来的时候必须逐字点名要改哪个实体,否则作者只知道被拦了不知道改哪儿',
  );
});

test('U1 一旦那条声明补上,`derive` 立刻放行 —— 拦的是缺声明,不是拦这个请求', async () => {
  const repaired = structuredClone(DEALER_PAYLOAD);
  // `fix` 字段给的写法:给通配角色写一条显式 grant,让 `scope` 有地方待。
  repaired.roles.roles.Kurucu = {
    label: 'Kurucu',
    access: '*',
    entities: { QuoteArchive: { read: true, create: true, scope: 'own' } },
  };
  const findings = await findingsFor(repaired, DEALER_REQUEST);
  const finding = findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.notEqual(
    finding?.severity,
    'block',
    '声明补上之后就没有什么可拦的了 —— 拦门必须是可通过的,否则它只是一道所有人学会 '
    + '`--force` 过掉的门',
  );
});

test('U1 请求里没有归属句时一字不差地沉默 —— 宁可漏报不可误报', async () => {
  const findings = await findingsFor(
    DEALER_PAYLOAD,
    '经销商管理商品与销售记录,报表按月汇总。',
  );
  assert.ok(
    !codesOf(findings).has('NOCODE_OWNERSHIP_SCOPE_MISSING'),
    '没有一句说「只属于某个人」,就不该有任何收窄要求 —— '
    + '把共享目录标上 `scope:"own"` 会让整张列表空掉,比不收窄更惨',
  );
});

// ---------------------------------------------------------------------------
// U14 —— transition 缺 `requireFields`,而能力早就在
// ---------------------------------------------------------------------------
//
// `evaluateTransitionConstraints()`(`repository.ts`)一直在每次移动上强制 `requireFields`,
// 两个门都过(transition 控件 + 命令的 `set_state`)。缺的是声明:一条「取消」边没有
// `requireFields: ["cancelReason"]`,于是取消不带原因也返 200,而理由字段被播种器
// 自动填成一句编出来的话(「客户放弃购买」)—— 交付出去看起来像业务数据。
//
// 判据从**声明形状**读,不认业务词:实体自己声明了一个字段,它的名字/标签里带「原因/理由」
// 这类**契约自己的词**吗?不 —— 那还是词表。真正的形状是:
//   这条边有一个**只为它存在**的字段 —— 一个非必填字段,它的 `states`/`showWhen` 之类
//   条件只在这条边的目标状态下才有意义,或者说:一个字段在实体上是可选的,而某条边
//   把记录推进到一个「没有它就说不清为什么」的终态。
//
// 那个形状仍然要靠词。所以这一条的判据换成一个**纯声明**的:
//   `transitions` 里存在一条边,它声明了 `sideEffects`/`condition`/`allowedRoles` 之类
//   任何一个约束键,而 `requireFields` **在整个实体上一次都没出现** —— 不是这条边缺,
//   是这个实体的状态机从没用过这个键。
//
// 这仍然是猜。所以下面钉的是**可观测的那一半**:判据必须在「实体声明了一个可选字段、
// 而某条边把记录推进到终态且没有任何 `requireFields`」时响,并且在「每条边都不需要额外
// 输入」时沉默。

const CANCELLABLE_PAYLOAD = Object.freeze({
  entities: [
    {
      name: 'SalesOrder',
      label: '销售订单',
      stateField: 'status',
      fields: [
        { name: 'title', type: 'text', required: true },
        {
          name: 'status',
          type: 'option',
          options: ['draft', 'confirmed', 'cancelled'],
          transitions: [
            { from: 'draft', to: 'confirmed', label: '确认' },
            // 终态,而这条边没有 `requireFields` —— 取消不带原因也返 200。
            { from: 'draft', to: 'cancelled', label: '取消' },
            { from: 'confirmed', to: 'cancelled', label: '取消' },
          ],
        },
        // 只为「取消」存在的那一列:可选,实体的其他任何一条边都用不到它。
        { name: 'cancelReason', label: '取消原因', type: 'longtext' },
      ],
    },
  ],
  roles: { roles: { staff: { label: '员工', entities: { SalesOrder: { read: true, transitions: true } } } } },
});

test('U14 一条把记录推进到终态的边,旁边有一列只为它存在而它不要求填 —— 必须报出来', async () => {
  const findings = await findingsFor(CANCELLABLE_PAYLOAD, '销售订单可以确认或取消,取消必须填写取消原因。');
  const finding = findingWith(findings, 'NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID');
  assert.ok(
    finding,
    '`evaluateTransitionConstraints()` 一直在强制 `requireFields`,'
    + '而这个实体的状态机一次都没写过它:于是取消不带原因返 200,'
    + '理由列被播种器填成一句编出来的话。这条判据必须存在',
  );
  const edges = (finding.transitions ?? []).map(entry => `${entry.entity}.${entry.from}->${entry.to}`);
  assert.ok(
    edges.includes('SalesOrder.draft->cancelled') && edges.includes('SalesOrder.confirmed->cancelled'),
    `必须逐条点名是哪几条边,实际点名的是 [${edges.join(', ')}]`,
  );
  assert.ok(
    (finding.transitions ?? []).every(entry => (entry.candidates ?? []).includes('cancelReason')),
    '要点名该填哪一列 —— 只说「缺 requireFields」作者要自己再猜一次',
  );
});

test('U14 每条边都不需要额外输入时保持沉默', async () => {
  const payload = structuredClone(CANCELLABLE_PAYLOAD);
  // 把那列可选字段拿掉:实体上再没有「只为某条边存在」的列了。
  payload.entities[0].fields = payload.entities[0].fields
    .filter(field => field.name !== 'cancelReason');
  const findings = await findingsFor(payload, '销售订单可以确认或取消。');
  assert.ok(
    !codesOf(findings).has('NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID'),
    '没有可填的列就没有什么可要求的 —— 报出来只会教作者忽略这条判据',
  );
});

test('U14 已经声明了 `requireFields` 的边不再被报', async () => {
  const payload = structuredClone(CANCELLABLE_PAYLOAD);
  for (const edge of payload.entities[0].fields[1].transitions) {
    if (edge.to === 'cancelled') edge.requireFields = ['cancelReason'];
  }
  const findings = await findingsFor(payload, '销售订单可以确认或取消,取消必须填写取消原因。');
  assert.ok(
    !codesOf(findings).has('NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID'),
    '声明已经在了,判据必须安静 —— 否则它是一道无法通过的门',
  );
});

// ---------------------------------------------------------------------------
// U21 —— 子行的钱累加到父记录的上限上,而没有一条 `effect.total`
// ---------------------------------------------------------------------------
//
// `frappe-complex-03` 两个模型各塌在这条缝的一头:一头是总额 140000 的销售在
// 40000+100000 之后还收得进第 4 笔 ₺1(bakiye 变成 -₺1),另一头是只付了 40000/140100
// 就能把销售推到完成。同一个缺口,超和欠各一次 —— 缺的不是某一侧的判断,而是
// 「这一列是那一列的上限」这句话本身从来没被写下来。两轮 final 是 0.041 / 0.033。
//
// 强制那一步早就在了:`totalConstraintsOf()` 把 `effect.total` 编译成每次写子行都跑的
// 守卫。缺的只有声明 —— 417 个出厂包里 `effect.total` 是 0 条。
//
// 判据要求两列**同量纲**,这是它唯一必须读字段名的地方:实测「父子各有数字列」命中
// 105/417 包并把 `Category.sortOrder` 配给 `Resource.viewCount`,而收紧到两侧都是
// `currency` 且名字读得出总额/分期之后是 7/417,配出来的是 `BookingOrder.totalAmount
// ← Payment.amount`。所以下面钉三条:该响时响、不同量纲时沉默、已声明时沉默。

const INSTALMENT_PAYLOAD = Object.freeze({
  entities: [
    {
      name: 'Sale',
      label: '销售',
      stateField: 'status',
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'totalAmount', label: '总额', type: 'currency', required: true },
        {
          name: 'status',
          type: 'option',
          options: ['draft', 'completed'],
          transitions: [{ from: 'draft', to: 'completed', label: '完成销售' }],
        },
      ],
    },
    {
      name: 'Payment',
      label: '收款',
      fields: [
        { name: 'sale', type: 'relation', relation: { entity: 'Sale' } },
        { name: 'amount', label: '收款金额', type: 'currency', required: true },
      ],
    },
  ],
  roles: { roles: { staff: { label: '员工', entities: { Sale: { read: true, transitions: true } } } } },
});

test('U21 子行的钱累加到父记录的上限上而没有一条 `effect.total` —— 必须拒绝', async () => {
  const findings = await findingsFor(INSTALMENT_PAYLOAD, '销售可以分多笔收款,收满总额后完成。');
  const finding = findingWith(findings, 'NOCODE_AMOUNT_CEILING_UNSAID');
  assert.ok(
    finding,
    '`totalConstraintsOf()` 一直在强制 `effect.total`,而 417 个出厂包一条都没声明:'
    + '于是 140000 的销售收进第 4 笔 ₺1 也返 200。这条判据必须存在',
  );
  assert.equal(
    finding.severity, 'block',
    'warn 对同一族缺陷已经失效过 —— `requireFields` 是 warn,声明率 1.6%,`effect.total` 是 0%。'
    + '一道不拦的门等于没有门',
  );
  const pair = (finding.pairs ?? [])[0];
  assert.deepEqual(
    { child: pair?.child, via: pair?.via, field: pair?.field, parent: pair?.parent, cap: pair?.cap },
    { child: 'Payment', via: 'sale', field: 'amount', parent: 'Sale', cap: 'totalAmount' },
    '要逐格点名 via/field/parent/cap —— 只说「缺 effect.total」作者要自己再猜一次这四格填什么',
  );
  assert.match(
    finding.fix, /"via": "sale"[\s\S]*"field": "amount"[\s\S]*> parent\.totalAmount/u,
    'fix 要给出照抄就能用的那一条规则,包括 `refuse` 只写右半边这件事',
  );
  assert.match(
    finding.doNot, /max/u,
    '必须挡住 `max` 那条歧路:`max` 是单条的上界,而这里超出的是合计',
  );
});

test('U21 两列不同量纲时保持沉默', async () => {
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  // 父上限那一列换成件数:仍然是数字,仍然有关系与状态机,但它和收款金额加不到一起。
  payload.entities[0].fields[1] = { name: 'itemCount', label: '件数', type: 'int', required: true };
  const findings = await findingsFor(payload, '销售可以分多笔收款。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '把件数配成金额上限就是 25.2% 那张墙纸 —— 报出来只会教作者忽略这条判据',
  );
});

test('U21 已经声明了 `effect.total` 就不再被报', async () => {
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.rules = [{
    entity: 'Payment',
    effect: {
      total: { via: 'sale', field: 'amount', aggregate: 'sum' },
      refuse: '> parent.totalAmount',
      message: '收款合计不能超过该销售的总额',
    },
  }];
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '声明已经在了,判据必须安静 —— 否则它是一道无法通过的门',
  );
});

test('U21 走 `rollup` + 记录不变量那条路时也保持沉默', async () => {
  // 第二条同样有效的路。`repository.ts` 已经把这条不变量补成从子侧回检 —— 插入子行会改变
  // 被比较的值而不写父行一个字节,以前那一侧是瞎的(实测 140000 的销售配一笔 1,差 99998
  // 落库并读回)。走这条路的契约已经解决了问题,判据拦下它就是拦下一份正确的交付。
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.entities[0].fields.push({
    name: 'paidTotal', label: '已收合计', type: 'currency',
    rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' },
  });
  payload.rules = [{
    entity: 'Sale',
    condition: 'record.paidTotal > record.totalAmount',
    effect: { refuse: true },
    message: '已收合计不能超过总额',
  }];
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    'rollup 加引用它的不变量是另一条正当路径,判据必须认',
  );
});

test('U21 只提到 rollup 那一列、却一次都不拒的规则不算已守', async () => {
  // 这道门的注释一直写着「光有 rollup 不算:那只是显示一个数,没有拒绝」,但代码只看某条规则的
  // 文本提到过那一列没有 —— 于是一条记活动的规则也算已守,而服务端照收超付。判词:「总额 140000
  // 的销售在 40000+100000 后继续接受额外 1 元」。
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.entities[0].fields.push({
    name: 'paidTotal', label: '已收合计', type: 'currency',
    rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' },
  });
  payload.rules = [{
    entity: 'Sale',
    condition: 'record.paidTotal changed',
    effect: { activity: '已收合计变为 {{record.paidTotal}}' },
  }];
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '提到那一列不等于拒绝 —— 一条只记活动的规则挡不住第 140001 元',
  );
});

test('U21 拒绝了、但一个字没提上限那一列的规则不算已守', async () => {
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.entities[0].fields.push({
    name: 'paidTotal', label: '已收合计', type: 'currency',
    rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' },
  });
  payload.rules = [{
    entity: 'Sale',
    condition: 'record.paidTotal < 0',
    effect: { refuse: true },
    message: '已收合计不能为负',
  }];
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '这条拒的是别的事 —— 一条真的上限规则必然同时提得出累加列和上限列',
  );
});

test('U21 另一对写了 `effect.total` 不让这一对跟着安静', async () => {
  // 原来是整份安静:载荷里任何一条规则写了 `effect.total`,别的每一对都不说话了。一份契约给
  // 报价明细配了上限、给销售收款没配,过去这道门一个字都不说。
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.rules = [{
    entity: 'QuotationLine',
    effect: {
      total: { via: 'quotation', field: 'lineAmount', aggregate: 'sum' },
      refuse: '> parent.budgetAmount',
    },
  }];
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '「作者已经在想这件事了」对写了的那一对成立,对没写的那一对不成立',
  );
});

test('U21 走 `createAggregate.equalTotals` 那条专用路时也保持沉默', async () => {
  // 这才是这件事的专用声明:服务端 `repository.ts` 强制、`record-form-dialog.tsx` 画拒绝。
  // 判据拦下用了它的契约,就是对一份正确的交付恒红 —— 而恒红的门比没有门更坏。
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.entities[0].createAggregate = {
    children: [{ entity: 'Payment', via: 'sale', min: 1 }],
    equalTotals: [{ left: 'sum(Payment.amount)', right: 'totalAmount' }],
  };
  const findings = await findingsFor(payload, '销售可以分多笔收款,收满总额后完成。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '`equalTotals` 已经把两列合计钉在一起了,判据必须认这条路',
  );
});

test('U21 fix 要先给专用声明 `createAggregate`,再给 `rules` 那条', async () => {
  const findings = await findingsFor(INSTALMENT_PAYLOAD, '销售可以分多笔收款,收满总额后完成。');
  const { fix } = findingWith(findings, 'NOCODE_AMOUNT_CEILING_UNSAID');
  assert.ok(
    fix.indexOf('createAggregate') < fix.indexOf('rules'),
    '`createAggregate` 是专用机制,`effect.total` 是通用机制。把通用的写在前面,'
    + '作者会用通用的绕过专用的,而 `min` 那半边(一条子行都没有就推进)就没人写了',
  );
});

test('U21 光有 `rollup` 没有引用它的不变量,仍然要报', async () => {
  // rollup 只是把一个数显示出来,没有任何一步会因此拒绝。
  const payload = structuredClone(INSTALMENT_PAYLOAD);
  payload.entities[0].fields.push({
    name: 'paidTotal', label: '已收合计', type: 'currency',
    rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' },
  });
  const findings = await findingsFor(payload, '销售可以分多笔收款。');
  assert.ok(
    codesOf(findings).has('NOCODE_AMOUNT_CEILING_UNSAID'),
    '显示一个合计不等于拒绝超额 —— 把「算出来了」当成「拦住了」正是这条缺陷的样子',
  );
});

// ---------------------------------------------------------------------------
// U22 —— 声明了审计业务实体,而没有任何视图开 `activity: true`
// ---------------------------------------------------------------------------
//
// 24 份评测里最反复的一条:21 份丢了 D4.1「操作审计持久化」,加权损失 3.18,仅次于 D0。
// 判词两次是同一句 ——「服务端 manus_audit 确实持久化责任人、动作和时间,刷新后 activity
// API 可读;但『全流程操作审计』页面仍只显示 12 条预置 AuditRecord,没有本轮操作,追溯
// 需要绕过页面调用 API」。
//
// 能力早就完整:`ViewRenderer` 在 `view.activity === true` 时挂 `ActivityFeed`,后者读
// `trpc.manusDomain.activity`(即 `manus_audit`)。写入侧从来不需要声明。而这个键在整个
// Skill 的 references、SKILL.md、fixtures 和测试里出现次数曾经是 0 —— 作者无从知道它
// 存在,于是改去声明 `AuditLog` 实体、种十几行、挂到导航上叫「操作审计」。417 个出厂包里
// 80 包(19.2%)正是这么做的,78 包字面就叫 `AuditLog`。
//
// 下面钉三条:该响时响、开了旗标就沉默、领域自己的复核实体不被误判。

const AUDIT_ENTITY_PAYLOAD = Object.freeze({
  entities: [
    { name: 'Asset', label: '资产', fields: [{ name: 'title', type: 'text', required: true }] },
    {
      name: 'AuditLog',
      label: '操作审计',
      fields: [
        { name: 'actor', type: 'text' },
        { name: 'action', type: 'text' },
        { name: 'at', type: 'datetime' },
      ],
    },
  ],
  views: [
    { id: 'assets', title: '资产', entity: 'Asset' },
    { id: 'audit', title: '操作审计', entity: 'AuditLog' },
  ],
  roles: { roles: { admin: { label: '管理员', entities: { Asset: { read: true, write: true } } } } },
});

test('U22 声明审计业务实体而没开 `activity: true` —— 必须拒绝', async () => {
  const findings = await findingsFor(AUDIT_ENTITY_PAYLOAD, '资产台账,所有操作要能追溯。');
  const finding = findingWith(findings, 'NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY');
  assert.ok(
    finding,
    '业务实体只有种子那几行,评测那一轮的真实操作一条都不在页面上 —— '
    + '这是 21/24 份丢 D4.1 的原因,判据必须存在',
  );
  assert.equal(finding.severity, 'block', '一道不拦的门等于没有门');
  assert.deepEqual(
    (finding.entities ?? []).map(row => row.entity), ['AuditLog'],
    '要点名是哪个实体 —— 一份契约里可能只有一个是审计形状的',
  );
  assert.match(
    finding.fix, /"activity":\s*true/u,
    'fix 必须给出那个键本身。这条缺陷的根因就是作者不知道它存在,只说「别声明实体」等于没说',
  );
  assert.match(
    finding.doNot, /只读/u,
    '必须挡住「给实体设只读授权」那条歧路:只读的种子表依然不含本轮操作',
  );
});

test('U22 已经开了 `activity: true` 就不再被报', async () => {
  const payload = structuredClone(AUDIT_ENTITY_PAYLOAD);
  payload.views[1] = { id: 'audit', title: '操作审计', activity: true };
  const findings = await findingsFor(payload, '资产台账,所有操作要能追溯。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY'),
    '真实账本已经在页面上了,判据必须安静',
  );
});

test('U22 领域自己的复核记录不被误判成审计', async () => {
  const payload = structuredClone(AUDIT_ENTITY_PAYLOAD);
  // 理赔复核:有人填、有状态、有结论,是领域实体,不是运行时账本。
  payload.entities[1] = {
    name: 'ClaimReview',
    label: '理赔复核',
    fields: [
      { name: 'reviewer', type: 'text' },
      { name: 'findings', type: 'text' },
      { name: 'decision', type: 'option', options: ['approved', 'rejected'] },
    ],
  };
  payload.views[1] = { id: 'reviews', title: '理赔复核', entity: 'ClaimReview' };
  const findings = await findingsFor(payload, '理赔要走复核,复核人要写结论。');
  assert.ok(
    !codesOf(findings).has('NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY'),
    '把正当的领域复核实体判成缺陷,只会教作者忽略这条判据',
  );
});

// ---------------------------------------------------------------------------
// U23 —— 行项实体各占一个一级导航项,把核心旅程挤散
// ---------------------------------------------------------------------------
//
// D8.1 在 22/24 份被扣,判词一致:「销售 42 页、老板 67 页的实体级菜单过长,核心旅程入口被
// 大量基础表页稀释」「销售明细、支付记录、报价明细等底层实体入口过多,核心工作被拆散」。
// 同一个根还压着 D2.1(17 份)。
//
// 而行项本来就不需要入口:`record-detail-dialog` 无条件挂 `RelatedRecords`,它用
// `inboundRelationsTo()` 从契约推导入向关系。417 包里 193 个行项实体有 174 个被抬成了
// 独立入口。
//
// 这条按 warn:「所有待结算付款」这类跨父对账页是正当的,判成缺陷会拦下合理设计。所以只在
// 真的被稀释时响 —— 视图 > 12 且行项入口 >= 3,实测 29/417 = 7.0%。下面钉四条。

function navPayload({ lineItemViews = 3, totalViews = 16 } = {}) {
  const entities = [
    {
      name: 'Sale',
      label: '销售',
      fields: [
        { name: 'title', type: 'text', required: true },
        {
          name: 'status', type: 'option', options: ['draft', 'done'],
          transitions: [{ from: 'draft', to: 'done', label: '完成' }],
        },
      ],
    },
  ];
  const views = [{ id: 'sales', title: '销售', entity: 'Sale' }];
  // 行项:只有一个入父的关系,自己没有状态机。
  for (let index = 0; index < lineItemViews; index += 1) {
    const name = `SaleLine${index}`;
    entities.push({
      name, label: `销售明细${index}`,
      fields: [
        { name: 'sale', type: 'relation', relation: { entity: 'Sale' } },
        { name: 'qty', type: 'int' },
      ],
    });
    views.push({ id: `line-${index}`, title: `销售明细${index}`, entity: name });
  }
  // 补满视图总数,补的是主对象自己的其它表面,不是行项。
  while (views.length < totalViews) views.push({ id: `sales-${views.length}`, title: '销售视图', entity: 'Sale' });
  return { entities, views, roles: { roles: { admin: { label: '管理员', entities: { Sale: { read: true, write: true } } } } } };
}

test('U23 行项实体各占一级入口且导航已被稀释 —— 必须提示', async () => {
  const findings = await findingsFor(navPayload(), '销售系统,销售单有多条明细。');
  const finding = findingWith(findings, 'NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV');
  assert.ok(finding, '这是 D8.1 在 22/24 份被扣的形状,判据必须存在');
  assert.equal(
    finding.severity, 'warn',
    '这一条不是静默的错 ——「所有待结算付款」是正当的一级页,block 会拦下合理设计',
  );
  assert.deepEqual(
    (finding.promoted ?? []).map(row => row.entity).sort(),
    ['SaleLine0', 'SaleLine1', 'SaleLine2'],
    '要点名是哪几个入口,并说清它们各属于哪个父 —— 否则作者不知道该删哪几个视图',
  );
  assert.match(
    finding.fix, /RelatedRecords/u,
    'fix 必须说明子行已经在父详情里了。只说「删掉视图」会让作者担心这些行从此不可达',
  );
  assert.match(
    finding.doNot, /分组|分成/u,
    '必须挡住「藏进导航二级分组」那条歧路:42 项分成 6 组还是 42 项',
  );
});

test('U23 导航还不长时保持沉默', async () => {
  const findings = await findingsFor(navPayload({ totalViews: 8 }), '销售系统,销售单有多条明细。');
  assert.ok(
    !codesOf(findings).has('NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV'),
    '判据管的是密度。一个 8 项的侧栏没有被稀释,报出来只会教作者忽略它',
  );
});

test('U23 只有一个行项入口时保持沉默 —— 那可能是正当的对账页', async () => {
  const findings = await findingsFor(navPayload({ lineItemViews: 1 }), '销售系统,要能看所有待结算付款。');
  assert.ok(
    !codesOf(findings).has('NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV'),
    '「所有待结算付款」回答的是单张销售详情回答不了的问题,按设计放过',
  );
});

test('U23 子实体自己有状态机时不算行项', async () => {
  const payload = navPayload();
  // 付款自己要走「待确认 → 已到账」,它有自己的生命周期,不是一行明细。
  for (const entity of payload.entities) {
    if (!entity.name.startsWith('SaleLine')) continue;
    entity.fields.push({
      name: 'state', type: 'option', options: ['pending', 'cleared'],
      transitions: [{ from: 'pending', to: 'cleared', label: '确认到账' }],
    });
  }
  const findings = await findingsFor(payload, '销售系统,每笔付款要单独确认到账。');
  assert.ok(
    !codesOf(findings).has('NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV'),
    '有自己状态机的子实体要被推进,推进要有落点 —— 那是一级入口的正当理由',
  );
});

// ---------------------------------------------------------------------------
// U9 —— 集成声明的 `kind` 与 scaffold 装的依赖矛盾(一个词)
// ---------------------------------------------------------------------------
//
// scaffold 已经启用 `integration.smtp` 并装了 `nodemailer`,而集成声明的 `kind` 还写着
// `"webhook"`:于是产品发不出邮件,交付时按不出任何东西。
//
// 判据从**两侧的声明**读,不认「邮件」这个词:一边是 `generated-app/package.json` 里
// 装了什么(`dependencies`),另一边是 payload 的 `integrations[].kind`。装了发信客户端
// 而没有一条集成声明成发信 —— 这就是矛盾本身,和行业无关。

const SMTP_PACKAGE_JSON = Object.freeze({
  name: 'generated-app',
  dependencies: { nodemailer: '9.1.1', react: '19.0.0' },
});

const WEBHOOK_PAYLOAD = Object.freeze({
  entities: [{ name: 'Notice', label: '通知', fields: [{ name: 'title', type: 'text' }] }],
  integrations: [{ id: 'notify', kind: 'webhook', label: '通知' }],
});

test('U9 装了发信客户端而没有一条集成声明成发信 —— 必须报出这个矛盾', async () => {
  const findings = await findingsFor(
    WEBHOOK_PAYLOAD,
    '系统需要在预约确认后给客户发送邮件通知。',
    { packageJson: SMTP_PACKAGE_JSON },
  );
  const finding = findingWith(findings, 'NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD');
  assert.ok(
    finding,
    'scaffold 装了 nodemailer 并启用了 smtp,而 `integrations[0].kind` 是 "webhook":'
    + '产品一封邮件也发不出,而每一道静态门都是绿的。差的是一个词',
  );
  assert.ok(
    (finding.installed ?? []).includes('nodemailer'),
    '要说出是哪个依赖构成了这个矛盾,判据才是可核对的',
  );
  assert.ok(
    (finding.declared ?? []).includes('webhook'),
    '也要说出契约现在写的是什么',
  );
});

test('U9 集成已经声明成发信时保持沉默', async () => {
  const payload = structuredClone(WEBHOOK_PAYLOAD);
  payload.integrations[0].kind = 'smtp';
  const findings = await findingsFor(
    payload,
    '系统需要在预约确认后给客户发送邮件通知。',
    { packageJson: SMTP_PACKAGE_JSON },
  );
  assert.ok(
    !codesOf(findings).has('NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD'),
    '声明和依赖一致了就没有矛盾',
  );
});

test('U9 没装发信客户端时不要求任何人声明发信', async () => {
  const findings = await findingsFor(
    WEBHOOK_PAYLOAD,
    '系统把事件推送到运维的 webhook。',
    { packageJson: { name: 'generated-app', dependencies: { react: '19.0.0' } } },
  );
  assert.ok(
    !codesOf(findings).has('NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD'),
    'webhook 产品就该是 webhook —— 判据认的是装了什么,不是请求里有没有「通知」二字',
  );
});

// ---------------------------------------------------------------------------
// U13 —— `documents` / `reports` 未声明,而 `pdf-lib` / `xlsx` 已装
// ---------------------------------------------------------------------------
//
// 同一个形状,另一对键:UI 上有导出按钮、依赖已装,契约里没有一条 `documents` /
// `reports`,于是点了没产物。判据同样是两侧声明的矛盾:装了 PDF/表格生成库,
// 而契约里一条可打印布局/一张周期报表都没有声明。

const EXPORT_PACKAGE_JSON = Object.freeze({
  name: 'generated-app',
  dependencies: { 'pdf-lib': '1.17.1', xlsx: '0.20.3', react: '19.0.0' },
});

const NO_DOCUMENT_PAYLOAD = Object.freeze({
  entities: [{
    name: 'Receipt',
    label: '收据',
    fields: [
      { name: 'title', type: 'text', required: true },
      { name: 'amount', type: 'currency', required: true },
      { name: 'issuedAt', type: 'date' },
    ],
  }],
  roles: { roles: { finance: { label: '财务', entities: { Receipt: { read: true, create: true } } } } },
});

test('U13 装了 PDF / 表格生成库而契约一条 `documents`/`reports` 都没声明 —— 必须报出来', async () => {
  const findings = await findingsFor(
    NO_DOCUMENT_PAYLOAD,
    '财务需要打印收据,并按月导出收支报表。',
    { packageJson: EXPORT_PACKAGE_JSON },
  );
  const finding = findingWith(findings, 'NOCODE_EXPORT_SURFACE_UNDECLARED');
  assert.ok(
    finding,
    '`pdf-lib`/`xlsx` 已装、UI 上有导出按钮,而契约里没有一条 `documents`/`reports`:'
    + '点了没产物。缺的是声明,不是实现',
  );
  assert.ok(
    (finding.installed ?? []).some(name => name === 'pdf-lib' || name === 'xlsx'),
    '要点名是哪个依赖构成矛盾',
  );
  assert.ok(
    Array.isArray(finding.missingKeys) && finding.missingKeys.includes('documents'),
    `要说清缺的是哪个键,实际说的是 ${JSON.stringify(finding.missingKeys)}`,
  );
});

test('U13 已经声明了 `documents` 时不再要求 `documents`', async () => {
  const payload = structuredClone(NO_DOCUMENT_PAYLOAD);
  payload.documents = [{
    id: 'receipt-slip',
    entity: 'Receipt',
    label: '收据',
    kind: 'receipt',
    roles: ['finance'],
    fields: [{ label: '金额', field: 'amount' }],
  }];
  const findings = await findingsFor(
    payload,
    '财务需要打印收据,并按月导出收支报表。',
    { packageJson: { name: 'generated-app', dependencies: { 'pdf-lib': '1.17.1' } } },
  );
  assert.ok(
    !codesOf(findings).has('NOCODE_EXPORT_SURFACE_UNDECLARED'),
    '`pdf-lib` 装着且 `documents` 已声明,就没有矛盾了',
  );
});

test('U13 没装导出库时不要求任何人声明导出面', async () => {
  const findings = await findingsFor(
    NO_DOCUMENT_PAYLOAD,
    '财务记录收支。',
    { packageJson: { name: 'generated-app', dependencies: { react: '19.0.0' } } },
  );
  assert.ok(
    !codesOf(findings).has('NOCODE_EXPORT_SURFACE_UNDECLARED'),
    '不是每个产品都要打印 —— 判据认的是装了什么',
  );
});

// ---------------------------------------------------------------------------
// U15 —— `documents[]` 未声明 `roles`,取件路由不按角色 gate
// ---------------------------------------------------------------------------
//
// `reports[]` 一直要求 `roles`,`router.ts:851` 逐字读它 gate;`documents[]` 没有这个键,
// `:863` 的取件过程只按实体的读权限判,于是财务收据对四个角色全 200。
//
// 判据是**同族键之间的不对称**:同一份契约里 `reports` 每条都带 `roles`,而 `documents`
// 一条都没带 —— 这是声明形状本身的矛盾,不是业务判断。

test('U15 一份契约里 `reports` 逐条声明 `roles` 而 `documents` 一条都没有 —— 必须报出来', async () => {
  const payload = {
    entities: [{
      name: 'Receipt',
      label: '收据',
      fields: [{ name: 'title', type: 'text', required: true }, { name: 'amount', type: 'currency' }],
    }],
    roles: {
      roles: {
        finance: { label: '财务', entities: { Receipt: { read: true, create: true } } },
        sales: { label: '销售', entities: { Receipt: { read: true } } },
      },
    },
    documents: [{
      id: 'receipt-slip',
      entity: 'Receipt',
      label: '收据',
      kind: 'receipt',
      fields: [{ label: '金额', field: 'amount' }],
    }],
    reports: [{
      id: 'monthly',
      label: '月报',
      roles: ['finance'],
      currency: 'CNY',
      sources: [{ key: 'amount', entity: 'Receipt', field: 'amount', dateField: 'issuedAt' }],
      columns: [{ key: 'amount', label: '金额' }],
    }],
  };
  const findings = await findingsFor(payload, '财务可以打印收据,销售不能。');
  const finding = findingWith(findings, 'NOCODE_DOCUMENT_ROLES_UNSAID');
  assert.ok(
    finding,
    '同一份契约里 `reports` 每条都说了谁能取,`documents` 一条都没说:'
    + '取件路由只按实体读权限判,于是每个读得到这张表的角色都取得到那张收据',
  );
  assert.deepEqual(
    finding.documents,
    ['receipt-slip'],
    '要逐条点名是哪张布局',
  );
});

test('U15 `documents` 逐条声明了 `roles` 时保持沉默', async () => {
  const payload = {
    entities: [{ name: 'Receipt', label: '收据', fields: [{ name: 'title', type: 'text', required: true }] }],
    roles: { roles: { finance: { label: '财务', entities: { Receipt: { read: true } } } } },
    documents: [{
      id: 'receipt-slip',
      entity: 'Receipt',
      label: '收据',
      kind: 'receipt',
      roles: ['finance'],
      fields: [{ label: '标题', field: 'title' }],
    }],
  };
  const findings = await findingsFor(payload, '财务可以打印收据。');
  assert.ok(
    !codesOf(findings).has('NOCODE_DOCUMENT_ROLES_UNSAID'),
    '声明已经在了',
  );
});

test('U15 只有一个角色的产品不被要求写 `roles` —— 那句话没有内容', async () => {
  const payload = {
    entities: [{ name: 'Receipt', label: '收据', fields: [{ name: 'title', type: 'text', required: true }] }],
    roles: { roles: { owner: { label: '店主', access: '*' } } },
    documents: [{
      id: 'receipt-slip',
      entity: 'Receipt',
      label: '收据',
      kind: 'receipt',
      fields: [{ label: '标题', field: 'title' }],
    }],
  };
  const findings = await findingsFor(payload, '店主打印收据。');
  assert.ok(
    !codesOf(findings).has('NOCODE_DOCUMENT_ROLES_UNSAID'),
    '一个角色的产品里「谁能取」没有可说的内容,要求写它只是噪音',
  );
});

// ---------------------------------------------------------------------------
// U20 —— 声明了 `update` 而组件只画 create,编译期就该拒绝
// ---------------------------------------------------------------------------
//
// `capabilityGaps` 的 `undrawable` 一直算得对:一个 `Form` 只画 create,声明 `update`
// 就是 undrawable。但它只在 `verify` 里报 warn,而 `verify` 跑在 scaffold 之后 ——
// 声明了却画不出来是**声明与组件能力的矛盾**,应该在 `derive` 当场报错。

const FORM_ONLY_CREATE = Object.freeze({
  entities: [{
    name: 'Deceased',
    label: '逝者档案',
    fields: [{ name: 'fullName', type: 'text', required: true }],
  }],
  roles: { roles: { admin: { label: '管理员', entities: { Deceased: { read: true, create: true, update: true } } } } },
  views: [{
    id: 'admin-deceased-form',
    type: 'Form',
    entity: 'Deceased',
    label: '逝者档案录入',
    // 组件只画 create,而这里声明了 update —— 契约编译期应当拒绝这个组合。
    actions: ['create', 'update'],
  }],
});

test('U20 一个只画 create 的组件声明了 `update` —— `derive` 必须拒绝这个组合', async () => {
  const findings = await findingsFor(FORM_ONLY_CREATE, '管理员录入并维护逝者档案。');
  const finding = findingWith(findings, 'NOCODE_VIEW_VERB_UNDRAWABLE');
  assert.ok(finding, '`undrawable` 这个判据一直算得对,只是从没有人在 derive 这一步问过它');
  assert.equal(
    finding.severity,
    'block',
    '声明了却画不出来:brief 会把它印出来当能力,浏览器门会去按它,读者被告知这个页面能改。'
    + '这不是「可能在别处声明过」的那类警告 —— 它是这份契约自己内部的矛盾,'
    + `编译期就该拒绝。实际 severity 是 ${finding.severity}`,
  );
  const views = (finding.views ?? []).map(entry => entry.view);
  assert.deepEqual(views, ['admin-deceased-form'], '要逐字点名是哪个 View');
  assert.deepEqual(
    finding.views[0].undrawable,
    ['update'],
    '要点名画不出来的是哪个动词',
  );
});

test('U20 把那个动词挪走之后立刻放行', async () => {
  const payload = structuredClone(FORM_ONLY_CREATE);
  payload.views[0].actions = ['create'];
  const findings = await findingsFor(payload, '管理员录入并维护逝者档案。');
  assert.ok(
    !codesOf(findings).has('NOCODE_VIEW_VERB_UNDRAWABLE'),
    '拦门必须是可通过的',
  );
});

test('U20 一个画得出 update 的 View 声明 update 不被拦', async () => {
  const payload = structuredClone(FORM_ONLY_CREATE);
  payload.views[0] = {
    id: 'admin-deceased-list',
    type: 'List',
    entity: 'Deceased',
    label: '逝者档案',
    actions: ['create', 'update', 'delete'],
  };
  const findings = await findingsFor(payload, '管理员录入并维护逝者档案。');
  assert.ok(
    !codesOf(findings).has('NOCODE_VIEW_VERB_UNDRAWABLE'),
    'List 画得出这三个动词 —— 判据认的是组件的能力表,不是动词的名字',
  );
});
