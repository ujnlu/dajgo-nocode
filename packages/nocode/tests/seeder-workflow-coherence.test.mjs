// 播种器与「记录被创建时会发生什么」之间的两条断线。
//
// 两条都是同一种病：一条语义在运行时**已经有实现**，而播种器没有接上去,于是种子行和
// 通过 UI 新建的行是两个不同的产品。
//
// U19 —— `record_created` workflow 在播种器里从来不跑。
//
//   一份数字纪念馆的契约声明「每条新逝者记录都盖上 slug 与 qrCodeUrl」,写法是
//   `record_created` 触发 + 一个 `update_record` 步骤,值里是
//   `https://api.qrserver.com/...?data={{ $record.slug }}` 这种模板。
//   `repository.ts` 的 `applyCreateWorkflowValues` 在 create 路径上会执行它 ——
//   所以走表单新建的那条记录拿到了真二维码。而播种器 `buildDemoFixtures` 只读
//   `fixture-plan.json` 的字面值,workflow 一步不跑:6/6 种子行的 `qrCodeUrl` 躺着的是
//   造数器往 image 列里发的照片池人像照。同一个字段,两种语义,取决于这行是谁写的。
//
//   判据在声明里,不在字段名里:`plan.workflows[].trigger.type === 'record_created'`
//   加 `steps[].values`,与 `applyCreateWorkflowValues` 读的是同一份声明。
//
// U21 —— 「主体自己的登录标识」被当成「别人的隐私」剥掉。
//
//   播种器按 `sourceType ∈ {email, phone}` 无条件丢弃字段。这条阀门本身是对的:
//   凭空造一个人的联系方式,比一个开局为空的列坏得多。但它把一种情况判错了 ——
//   `Personnel · 员工` 是**登录主体**(`role.subject.entity` 指着它),`loginEmail` 是
//   `identifierFieldOf` 选出来的那一列,也就是交付说明印给评审照着输的那个登录标识。
//   剥掉它,整列全 null,评审照着纸输的账号在库里根本不存在。
//
//   区别写在声明里:哪个实体是账号表(`policies[kind:'role'].definition.subject.entity`),
//   以及那张表的哪一列是登录标识(`account-sign-in.ts` 的 `identifierFieldOf`,按**类型**
//   而不是按名字挑)。同一实体上的第二个联系渠道(`phone · 联系电话`)不是登录标识,照旧剥掉;
//   别的实体(`Customer · 客户`)上的邮箱是别人的联系方式,一个字都不放行。
import assert from 'node:assert/strict';
import test from 'node:test';
import { repoFile } from './paths.mjs';
import { pathToFileURL } from 'node:url';

const PROVIDER = 'assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/';
const runtime = await import(pathToFileURL(await repoFile(`${PROVIDER}demo-fixtures.ts`)).href).catch(() => null);
const { compileDomainPlan } = await import(pathToFileURL(await repoFile('assets/manus-web-dev/scripts/domain-plan.mjs')).href);

const skip = runtime ? false : '这个 Node 不做 TypeScript 类型擦除';

function seed(plan, fixturePlan) {
  const fixtures = runtime.buildDemoFixtures(plan, undefined, fixturePlan) ?? [];
  return new Map(fixtures.map(fixture => [fixture.id, fixture]));
}

// ── U19 ────────────────────────────────────────────────────────────────────────
// 一份纪念馆契约:`record_created` 盖 slug 与 qrCodeUrl,后者是一个带 `{{ … }}` 的模板。
const MEMORIAL = {
  audience: 'toc',
  app: {
    name: 'memorial',
    auth: { enabled: true, loginRequired: false },
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: {
          label: '管理员',
          entities: { MemorialDeceased: { read: true, create: true, update: true } },
        },
      },
    },
    entities: [{
      name: 'MemorialDeceased',
      label: '逝者纪念档案',
      primaryField: 'fullName',
      fields: [
        { name: 'fullName', label: '姓名', type: 'text' },
        { name: 'slug', label: '路径标识', type: 'text' },
        { name: 'qrCodeUrl', label: '二维码', type: 'image' },
        { name: 'memorialText', label: '生平与记忆文本', type: 'longText' },
      ],
    }],
    views: [{
      id: 'md', type: 'EntityList', entity: 'MemorialDeceased', columns: ['fullName', 'slug'],
    }],
    workflows: [{
      id: 'rule_MemorialDeceased_generate_identity',
      label: '逝者纪念档案 slug 与二维码生成',
      enabled: true,
      trigger: { type: 'record_created', entity: 'MemorialDeceased', phase: 'after_save' },
      steps: [{
        id: 'apply_identity',
        type: 'update_record',
        values: {
          slug: '{{ $record.fullName | slug }}',
          qrCodeUrl: 'https://api.qrserver.com/v1/create-qr-code/?data={{ $record.fullName | slug | urlencode }}',
        },
      }],
    }],
  },
};

const PORTRAIT = 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=800&q=60';

test('播种器执行 record_created workflow,workflow 赋值的列不再留着造数兜底值', { skip }, () => {
  const plan = compileDomainPlan(MEMORIAL);
  const rows = seed(plan, {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    entities: [{
      entity: 'MemorialDeceased',
      identityField: 'fullName',
      mode: 'initial-data',
      // 造数器往 image 列里发的是照片池里的人像照;slug 也是它按文本列发的占位串。
      records: [
        { fullName: 'João Batista da Silva', slug: '路径标识演示 1', qrCodeUrl: PORTRAIT, memorialText: '他在自家院子里种了四十年的芒果树。' },
        { fullName: '陈素英', slug: '路径标识演示 2', qrCodeUrl: PORTRAIT, memorialText: '她记得每个学生的名字。' },
      ],
    }],
  });

  const first = rows.get('initial-memorialdeceased-1');
  const second = rows.get('initial-memorialdeceased-2');
  assert.ok(first && second, '两条记录都应被播种');

  // workflow 盖的两列走的是模板求值,不是字面值。
  assert.equal(first.data.slug, 'joao-batista-da-silva');
  assert.equal(
    first.data.qrCodeUrl,
    'https://api.qrserver.com/v1/create-qr-code/?data=joao-batista-da-silva',
    'image 列不再是照片池里的人像照,而是这条记录自己的二维码地址',
  );
  // 每行各自求值,不是一份复制。CJK 的 slug 不被音译 —— `workflow-values.ts` 刻意如此。
  assert.equal(second.data.slug, '陈素英');
  assert.equal(
    second.data.qrCodeUrl,
    'https://api.qrserver.com/v1/create-qr-code/?data=%E9%99%88%E7%B4%A0%E8%8B%B1',
  );
  // workflow 没有提到的列一个字都没动。
  assert.equal(first.data.memorialText, '他在自家院子里种了四十年的芒果树。');
});

test('workflow 不涉及的实体与被停用的 workflow 都不改变任何一个字节', { skip }, () => {
  const disabled = structuredClone(MEMORIAL);
  disabled.app.workflows[0].enabled = false;
  const fixturePlan = {
    schemaVersion: 1,
    mode: 'ai-authored-data',
    entities: [{
      entity: 'MemorialDeceased',
      identityField: 'fullName',
      mode: 'initial-data',
      records: [{ fullName: 'João Batista da Silva', slug: '路径标识演示 1', qrCodeUrl: PORTRAIT }],
    }],
  };
  const rows = seed(compileDomainPlan(disabled), fixturePlan);
  const row = rows.get('initial-memorialdeceased-1');
  assert.equal(row.data.slug, '路径标识演示 1', '停用的 workflow 什么也不盖');
  assert.equal(row.data.qrCodeUrl, PORTRAIT);

  // 另一个触发类型(`record_command`)也不属于创建时刻。
  const commanded = structuredClone(MEMORIAL);
  commanded.app.workflows[0].trigger = { type: 'record_command', entity: 'MemorialDeceased', actionId: 'x' };
  commanded.app.actions = [{ id: 'x', label: '走一步', entity: 'MemorialDeceased' }];
  const other = seed(compileDomainPlan(commanded), fixturePlan).get('initial-memorialdeceased-1');
  assert.equal(other.data.slug, '路径标识演示 1', '命令触发的 workflow 不在创建时刻跑');
});

// ── U21 ────────────────────────────────────────────────────────────────────────
// 一份分店销售契约:`Personnel · 员工` 是登录主体(`subject.entity`),`loginEmail` 是
// `identifierFieldOf` 按类型挑出来的登录标识。`Customer · 客户` 不是任何角色的主体。
const BRANCH_SALES = {
  audience: 'tob',
  app: {
    name: 'branch-sales',
    auth: { enabled: true, loginRequired: true },
    roles: {
      defaultRole: 'Yonetici',
      roles: {
        Kurucu: {
          label: '创始人',
          access: '*',
          subject: { entity: 'Personnel', roleField: 'role' },
        },
        Yonetici: {
          label: '分店经理',
          entities: {
            Personnel: { read: true, create: true, update: true },
            Customer: { read: true, create: true, update: true },
          },
          subject: { entity: 'Personnel', roleField: 'role' },
        },
      },
    },
    entities: [
      {
        name: 'Personnel',
        label: '员工',
        primaryField: 'name',
        fields: [
          { name: 'name', label: '姓名', type: 'text' },
          { name: 'loginEmail', label: '登录邮箱', type: 'email', required: true },
          { name: 'phone', label: '联系电话', type: 'phone' },
          { name: 'initialPassword', label: '初始密码', type: 'text' },
          { name: 'role', label: '角色', type: 'text' },
        ],
      },
      {
        name: 'Customer',
        label: '客户',
        primaryField: 'name',
        fields: [
          { name: 'name', label: '姓名', type: 'text' },
          { name: 'email', label: '邮箱', type: 'email' },
          { name: 'phone', label: '联系电话', type: 'phone' },
        ],
      },
    ],
    views: [
      { id: 'pe', type: 'EntityList', entity: 'Personnel', columns: ['name', 'loginEmail'] },
      { id: 'cu', type: 'EntityList', entity: 'Customer', columns: ['name'] },
    ],
  },
};

const BRANCH_FIXTURES = {
  schemaVersion: 1,
  mode: 'ai-authored-data',
  entities: [
    {
      entity: 'Personnel',
      identityField: 'name',
      mode: 'initial-data',
      records: [{
        name: 'Ayşe Demir',
        loginEmail: 'ayse@example.com',
        phone: '+90 532 000 0000',
        initialPassword: 'Kurucu2468',
        role: 'Kurucu',
      }],
    },
    {
      entity: 'Customer',
      identityField: 'name',
      mode: 'initial-data',
      records: [{ name: '林美玲', email: 'meiling@example.com', phone: '+886 900 000 000' }],
    },
  ],
};

test('登录主体自己的登录标识被播种,而同一行上的第二个联系渠道照旧剥掉', { skip }, () => {
  const rows = seed(compileDomainPlan(BRANCH_SALES), BRANCH_FIXTURES);
  const person = rows.get('initial-personnel-1');
  assert.ok(person, '员工记录应被播种');
  assert.equal(
    person.data.loginEmail,
    'ayse@example.com',
    '这是交付说明印给评审照着输的那个登录标识,不是别人的联系方式',
  );
  assert.equal(person.data.phone, undefined, '同一行上的联系电话不是登录标识,照旧不入库');
});

test('别人的联系方式仍然不得被造 —— U21 的反向守门', { skip }, () => {
  const rows = seed(compileDomainPlan(BRANCH_SALES), BRANCH_FIXTURES);
  const customer = rows.get('initial-customer-1');
  assert.ok(customer, '客户记录本身仍被播种');
  assert.equal(customer.data.email, undefined, '客户不是任何角色的登录主体,邮箱一个字都不放行');
  assert.equal(customer.data.phone, undefined, '联系电话同样不放行');

  // 没有任何 `subject.entity` 声明的契约里,邮箱列一律照旧剥掉 —— 这条修法只在
  // 「契约自己说了这张表是账号表」时改变答案。
  const anonymous = structuredClone(BRANCH_SALES);
  for (const role of Object.values(anonymous.app.roles.roles)) delete role.subject;
  const stripped = seed(compileDomainPlan(anonymous), BRANCH_FIXTURES).get('initial-personnel-1');
  assert.equal(
    stripped.data.loginEmail,
    undefined,
    '契约没声明账号表时,`员工` 也只是一份别人的名册',
  );

  // `sensitive: true` 是作者显式画的红线,它压过一切 —— 即使这一列正好是登录标识。
  const sensitive = structuredClone(BRANCH_SALES);
  sensitive.app.entities[0].fields[1].sensitive = true;
  const hidden = seed(compileDomainPlan(sensitive), BRANCH_FIXTURES).get('initial-personnel-1');
  assert.equal(hidden.data.loginEmail, undefined, '`sensitive` 压过登录标识的放行');
});

test('bootstrap 种子路径也读同一条判据,不是只有计划路径', { skip }, () => {
  // 没有 fixture-plan 时走 `buildDemoFixtures` 的 bootstrap 分支。那条分支曾经因为
  // 「有一个必填的联系渠道字段」把整个实体丢掉 —— 而那个字段正是登录标识。
  const fixtures = runtime.buildDemoFixtures(compileDomainPlan(BRANCH_SALES)) ?? [];
  const person = fixtures.find(fixture => fixture.entity === 'Personnel');
  assert.ok(person, '登录主体实体不该因为它必须有一个登录标识而整个消失');
  assert.equal(typeof person.data.loginEmail, 'string');
  assert.ok(person.data.loginEmail.includes('@'), '兜底出来的登录标识仍然是一个可输入的标识');
  assert.equal(person.data.phone, undefined, 'bootstrap 也不造联系电话');

  const customer = fixtures.find(fixture => fixture.entity === 'Customer');
  assert.equal(customer?.data.email, undefined, 'bootstrap 也不造别人的邮箱');
});
