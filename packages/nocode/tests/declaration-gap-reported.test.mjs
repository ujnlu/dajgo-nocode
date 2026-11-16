// 四个键:运行时有完整实现、契约里零声明。
//
// 这一族里每一条的两半都在这个文件里,而**第二半才是判据**:
//
//   ① 报告那一半 —— 请求点名了这个能力、而声明端没有,`toAuthor` 里要出现它,带运行时的形状。
//   ② 行为那一半 —— 作者照着那句话写下声明之后,声明**真的到了运行时**:不是「它在 payload 里」,
//      是 `compileDomainPlan` 编出来的那份 plan 上,运行时读的那个键在它该在的位置、是它该有的
//      形状。这一半是这组测试存在的理由:一个只测 payload 的断言对「白名单静默丢一个键」这个形状
//      完全免疫 —— 而那正是这个仓库刚刚在 `lookupField` 上翻过的车(commit `02eeffa8`),
//      payload 里那个键一直在,`compileField` 没抄它,那一列运行时永久显 `—`。
//
// 运行时那一半用的是**真的 `domain-plan.mjs`**,不是一份复刻的期望值。所以哪天有人在
// `compileField` / `compileEntity` / `compileDomainPlan` 的白名单里漏掉这四个键之一,红的是这里。
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { undeclaredDeclarations } from '../scripts/lib/capability-plan.mjs';
import { sharedFile } from './paths.mjs';

// `sharedFile()` 而不是 `../../../assets/...`:后者在仓库里对、在装好的技能里全错,而
// `package-completeness` 那道门盯的就是这个 —— 语料在包里是 `vendor/dajgo-forge/` 下面。
const { compileDomainPlan } = await import(
  pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')).href);

// 请求原文自带,不读仓外的 `/tmp` —— 这一族判据的输入就是一句散文,不需要整份 PRD。
// 四句都是 complex-saas-01 §7 / §2 / §3 / §6 的原文。
const CASE_TEXT = [
  '管理员可以生成月度和年度总收入报表,以及利润和欠款报告。',
  '已删除的文件仅 Admin 可以查看,完全删除也仅 Admin 可以执行。',
  '每位患者有唯一编号,由系统自动生成,格式为 PMP 加日期加唯一编号。',
  '两分钟无操作后需要重新输入 PIN 才能继续。',
].join('\n');

// 一份**最小**的域,只为了让 `compileDomainPlan` 能跑:两个实体、两个角色。四个键各自加在它
// 该在的位置上,别的什么都不加 —— 断言要能指着一个键说「就是它到了/没到」。
//
// 形状是 `compileDomainPlan` 自己的入参(它读的是 `contract.app`),不是 `derive` 的 payload:
// 这一半测的就是「编译器读不读这个键」,所以要喂给它它真正接的那个形状。
function minimalApp(overrides = {}) {
  return {
    name: 'Probe',
    locale: 'zh',
    roles: { defaultRole: 'admin', localDemoRole: 'admin',
      roles: { admin: { label: '管理员', access: true }, staff: { label: '员工', access: true } } },
    entities: [
      { name: 'Invoice', label: '发票', primaryField: 'code',
        fields: [
          { name: 'code', label: '编号', type: 'text', required: true },
          { name: 'amount', label: '金额', type: 'currency' },
          { name: 'issuedOn', label: '开票日期', type: 'date' },
        ] },
      { name: 'Cost', label: '成本', primaryField: 'title',
        fields: [
          { name: 'title', label: '名称', type: 'text', required: true },
          { name: 'amount', label: '金额', type: 'currency' },
          { name: 'spentOn', label: '发生日期', type: 'date' },
        ] },
    ],
    views: [{ id: 'invoice-list', label: '发票', type: 'list', entity: 'Invoice' }],
    ...overrides,
  };
}

function appContract(app) {
  return { app, audience: 'tob' };
}

function entityIn(plan, name) {
  return plan.entities.find(entity => entity.name === name);
}

test('请求点名了这四个能力而声明端没有,`toAuthor` 逐个报出来并带运行时的形状', () => {
  const text = CASE_TEXT;
  const gaps = undeclaredDeclarations(text, minimalApp());
  assert.deepEqual(gaps.map(gap => gap.key), ['reports', 'deletion', 'autonumber', 'pinIdle'],
    'complex-saas-01 的请求四条全都点名过,一条都不该被咽掉');
  for (const gap of gaps) {
    assert.ok(gap.where.length > 0, `${gap.key} 要指回请求自己那一句,不能只报一个键名`);
    assert.ok(gap.shape.length > 0, `${gap.key} 要带运行时要求的形状`);
  }
  // 形状里必须有运行时**真的**会去读的那个子键 —— 报一个键名而不报它必需的那一半,作者写完
  // 仍然是不通的:`autonumberFormat` 缺席时 `repository.ts` 根本不碰预留表。
  const shapeOf = key => gaps.find(gap => gap.key === key).shape;
  assert.match(shapeOf('reports'), /dateField/u);
  assert.match(shapeOf('deletion'), /managerRoles/u);
  assert.match(shapeOf('autonumber'), /autonumberFormat/u);
  assert.match(shapeOf('pinIdle'), /scrypt-v1/u);
});

test('声明已经在场时这条判据无话可说 —— 不重复报,也不盖掉作者写的东西', () => {
  const text = CASE_TEXT;
  const declared = minimalApp({
    reports: [{ id: 'r', label: '月报', roles: ['admin'], currency: 'CNY',
      sources: [{ key: 'revenue', entity: 'Invoice', field: 'amount', dateField: 'issuedOn' }],
      columns: [{ key: 'revenue', label: '收入' }] }],
    evalAccess: { passcode: 'x', loginPath: '/sign-in', accounts: [{ identifier: 'a@b.test', role: 'admin' }],
      pinHash: 'scrypt-v1$salt$digest', idleMs: 120_000 },
  });
  declared.entities[0].deletion = { mode: 'soft', managerRoles: ['admin'] };
  declared.entities[0].fields[0].type = 'autonumber';
  declared.entities[0].fields[0].autonumberFormat = { prefix: 'INV', padding: 4 };
  assert.deepEqual(undeclaredDeclarations(text, declared).map(gap => gap.key), []);
});

test('没点名过的请求上一条都不报 —— 判据不替作者决定要不要回收站', () => {
  const quiet = '一个记账本。员工登记支出,管理员查看列表。就这些。';
  assert.deepEqual(undeclaredDeclarations(quiet, minimalApp()).map(gap => gap.key), []);
});

// 「查看月度日历」不是一张报表。第一版判据用「期间词 × 查看」,`frappe-light-c-only-02` 因此
// 命中过 —— 这条把那个实测出来的假阳性钉住。
test('期间词单独在场不算报表 —— 一个月度日历不是一张月报', () => {
  const calendar = '技师可以查看月度日历,按天看当天要做的检验。';
  assert.deepEqual(undeclaredDeclarations(calendar, minimalApp()).map(gap => gap.key), []);
});

// —— 行为那一半:声明真的到了运行时 ——

test('`reports` 到得了 plan:期间报表引擎读的那几个键逐个在位', () => {
  const plan = compileDomainPlan(appContract(minimalApp({
    reports: [{ id: 'profit', label: '利润', roles: ['admin'], currency: 'CNY',
      sources: [
        { key: 'revenue', entity: 'Invoice', field: 'amount', dateField: 'issuedOn' },
        { key: 'expense', entity: 'Cost', field: 'amount', dateField: 'spentOn' },
      ],
      columns: [{ key: 'revenue', label: '收入' }, { key: 'expense', label: '支出' },
        { key: 'profit', label: '利润', formula: 'revenue - expense' }] }],
  })));
  assert.equal(plan.reports.length, 1, '`app.reports` 要编译进 plan —— 空数组就是 `manusDomain.report` 的 BAD_REQUEST');
  const report = plan.reports[0];
  assert.equal(report.id, 'profit');
  assert.deepEqual(report.roles, ['admin'], '角色要到运行时,否则报表对谁都开');
  // `buildPeriodReport` 缺 `dateField` 会抛 `Period source needs a business date`,
  // 所以白名单抄掉它等于把报表编译成一个必然运行时失败的声明。
  assert.deepEqual(report.sources.map(source => source.dateField), ['issuedOn', 'spentOn']);
  assert.deepEqual(report.sources.map(source => source.entity), ['Invoice', 'Cost']);
  assert.equal(report.columns.find(column => column.key === 'profit').formula, 'revenue - expense',
    '派生列的公式要到运行时,否则那一列永远是 0');
});

test('`deletion` 到得了 plan:`mode` 和 `managerRoles` 都在 —— 少一个就是回收站对谁都开', () => {
  const app = minimalApp();
  app.entities[0].deletion = { mode: 'soft', managerRoles: ['admin'] };
  const plan = compileDomainPlan(appContract(app));
  const invoice = entityIn(plan, 'Invoice');
  assert.equal(invoice.deletion?.mode, 'soft', '软删除没到 plan,`remove` 就是硬删,`manus_trash` 永久 0 行');
  // `repository.ts:3757` 就是拿这个数组和 `actor.role` 比。猜宽一格 = 回收站里的记录对不该
  // 看见的角色可见,而这条 PRD 的原文是「已删除文件**仅** Admin 可查看」。
  assert.deepEqual(invoice.deletion.managerRoles, ['admin']);
  assert.equal(entityIn(plan, 'Cost').deletion, undefined, '没声明的实体不该被顺手加上回收站');
});

test('`autonumber` 到得了 plan:`autonumberFormat` 是必需的那一半', () => {
  const app = minimalApp();
  app.entities[0].fields[0].type = 'autonumber';
  app.entities[0].fields[0].autonumberFormat = { prefix: 'INV', date: 'YYYYMMDD', padding: 4, separator: '' };
  const plan = compileDomainPlan(appContract(app));
  const code = entityIn(plan, 'Invoice').fields.find(field => field.name === 'code');
  assert.equal(code.sourceType, 'autonumber', '这一列要被标成服务端赋值,否则仍然由人来填');
  // `repository.ts:1948-1949`:`sourceType === 'autonumber'` **且** `autonumberFormat` 在,
  // 才写 `manus_autonumber_reservations`。白名单抄掉 format 这一列会静默退回人工填写。
  assert.deepEqual(code.autonumberFormat, { prefix: 'INV', date: 'YYYYMMDD', padding: 4, separator: '' });
});

test('`pinHash` 到得了 plan,`idleMs` 跟着它 —— 空闲重锁问的是第二个因子要不要重问', () => {
  const armed = compileDomainPlan(appContract(minimalApp({
    evalAccess: { passcode: 'EvalOnly!2026', loginPath: '/sign-in',
      accounts: [{ identifier: 'a@b.test', role: 'admin' }],
      pinHash: 'scrypt-v1$salt$digest', idleMs: 120_000, credentialAdminRoles: ['admin'] },
  })));
  // `router.ts:49` 的 `pinRequired` 只看 `pinHash`,`router.ts:276` 的 `idleMs` 挂在
  // `pinRequired` 上。这不是错误接线:没有第二个因子就没有「重问」这回事。所以这两个键要
  // 一起到,少了 `pinHash` 那道闸门从未 arm —— 而 `idleMs` 单独在场也 arm 不了它。
  assert.equal(armed.evalAccess.pinHash, 'scrypt-v1$salt$digest');
  assert.equal(armed.evalAccess.idleMs, 120_000);
  assert.deepEqual(armed.evalAccess.credentialAdminRoles, ['admin']);

  const noPin = compileDomainPlan(appContract(minimalApp({
    evalAccess: { passcode: 'EvalOnly!2026', loginPath: '/sign-in',
      accounts: [{ identifier: 'a@b.test', role: 'admin' }] },
  })));
  assert.equal(noPin.evalAccess.pinHash, undefined);
  assert.equal(noPin.evalAccess.idleMs, undefined,
    '没有 PIN 的门不该凭空长出一个空闲重锁 —— 那会把一扇不要 PIN 的门锁死');
});
