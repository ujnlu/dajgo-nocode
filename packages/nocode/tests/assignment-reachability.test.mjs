// 「保安复核得了新报告，可是交不到人手上」—— 一份交付的巡检控制台，验收判的 blocker
// (`core.workflow.security-assignment-unavailable`)，而当时二十几道静态门全绿。
//
// 那一幕逐字是：保安打开新报告、点复核，assignee 下拉里**只有他自己**；提交后服务端
// 403 missing assignedTo，报告停在 new，指定员工永远收不到。
//
// 每一道门当时问的都对：
//   - `navigation-access`：保安进得去那个视图 —— 是的。
//   - `relation-access`：保安读不读得到员工实体 —— 读得到，授权是按行表达式不是 `false`。
//   - `row-visibility`：保安在员工实体上读得到几行 —— 1 行，不是 0，`blind` 不收它。
//   - `smoke`：那条 transition 按得动吗 —— 按的是读得到全表的管理员，过了。
//
// 缺的是把这些答案乘起来的那一问：**下拉里那 1 行是不是就是他自己**。指派字段的语义天生是
// 「交给另一个人」，候选集里只有本人时它不是「少了点选项」，而是这一步不可完成。
//
// 判据不认字段名。那道题的界面是阿拉伯语，`assignee` / `处理人` 这类词表当场失效；而且
// 「申请人」在别的产品里就该是自己。用的是结构：目标实体是某个角色所是的实体、字段没被
// 服务端代填也没被规则赋值、这个角色读得到的目标行里没有一行不是它自己。
import assert from 'node:assert/strict';

// 门通过时是 `pass`,不是 `ok`。合法状态词由 forge 的 `machine-evidence.mjs` 的 `completeRows`
// 定死;这道门原来在成功分支返回 `'ok'`,于是 `validObservation` 对每一份产物都判假、
// `judge --business` 一律答 `unscored`,而 `verify` 自己是绿的。这三条断言当时钉住的正是那个
// 错值。`rowVisibility` 那两处的 `'ok'` 不动 —— 那是量测回执,不是门的行。
// 整类由 `own-gate-status-words-are-legal.test.mjs` 看着。
import test from 'node:test';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assignmentReachabilityGate, unassignable } from '../scripts/assignment-reachability.mjs';
import { rowVisibility } from '../scripts/row-visibility.mjs';
import { relationAccessGate } from '../scripts/relation-access.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');

// 员工目录：保安自己是其中一行，另外两行是别人 —— 有别人可指，才谈得上「指不到别人」。
const EMPLOYEES = [
  { name: 'Employee', label: '员工', primaryField: 'fullName', fields: [
    { name: 'fullName', label: '姓名', type: 'text', sourceType: 'text' },
  ] },
  { name: 'Report', label: '巡检报告', primaryField: 'title', fields: [
    { name: 'title', label: '标题', type: 'text', sourceType: 'text' },
    // 关系字段的形状按 `domain-plan` 的写法：`logicalType` + `relation`。
    { name: 'assignedTo', label: '处理人', type: 'text', sourceType: 'relation',
      logicalType: 'relation', relation: 'Employee' },
    { name: 'status', label: '状态', type: 'text', sourceType: 'text' },
  ] },
];

const FIXTURES = {
  schemaVersion: 1,
  mode: 'demo',
  entities: [
    { entity: 'Employee', mode: 'initial-data', records: [
      { fullName: '赵保安' }, { fullName: '李工' }, { fullName: '王工' },
    ] },
    { entity: 'Report', mode: 'initial-data', records: [
      { title: '一号门夜间巡检', status: 'new' },
    ] },
  ],
};

// 保安：自己是 Employee 里的一行，读员工只读得到自己那一行。
// 这条授权本身没错 —— 保安不该翻整本花名册；错的是同一个角色被要求把报告指给别人。
//
// 按 subject 写而不是 `record.id == user.id`：后者提到了 `user.id`，`scopedGrantAllows` 会为它
// 走 `_ownerId` 归属兜底，于是演示播种额外分给这个 persona 的员工行也变成可读 —— 下拉里就
// 真有别人了，那是另一种（正确的）局面。`user.subjectId` 只比 subject 那一行，不走兜底，
// 立得住「读得到的只有自己」这个前提。
const SECURITY_READS_ONLY_SELF = {
  kind: 'role',
  id: 'security',
  definition: {
    subject: { entity: 'Employee' },
    entities: {
      Employee: { read: 'record.id == user.subjectId' },
      Report: { read: true, create: true, update: true },
    },
  },
};

// 同一个意思的另一种拼写,实测结论**相反** —— 这条夹具存在的唯一目的是把它钉住。
//
// `record.id == user.id` 提到 `user.id`,于是落到 `scopedGrantAllows` 的 `_ownerId` 兜底,
// 而播种把两行都盖成了 `persona-security`(subject claim 一行 + identityScoped 分支又发一行),
// 所以它放行 2 行 —— 下拉里有别人,这道门**不该**报。2026-09-09 有一版静态判据正是照
// `actor-subject.ts` 的 "admits exactly one row" 把这个拼写判成 block,那句注释说的是表达式
// 语义、不是 persona 实际拿到几行,所以那一版会误拦。判据只能量,不能读字面。
const SECURITY_READS_VIA_OWNER_FALLBACK = {
  kind: 'role',
  id: 'security',
  definition: {
    subject: { entity: 'Employee' },
    entities: {
      Employee: { read: 'record.id == user.id' },
      Report: { read: true, create: true, update: true },
    },
  },
};

const MACHINE_NEEDS_ASSIGNEE = {
  entity: 'Report',
  transitions: [
    { from: 'new', to: 'under_review', allowedRoles: ['security'], requireFields: ['assignedTo'] },
  ],
};

async function appWith({ policies, stateMachines }) {
  const root = await scratchDir('nocode-assign-');
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  for (const file of ['account-sign-in.ts', 'actor-subject.ts', 'demo-fixtures.ts', 'types.ts', 'workflow-values.ts']) {
    await cp(path.join(DOMAIN, file), path.join(root, `server/manus-domain/${file}`));
  }
  // 生成的应用都是 ESM；少这一行，node 的类型擦除会把 `export` 报成语法错误，门就按
  // 「量不了」报 —— 那是临时目录的问题，不是被测规则的。
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify({
    audience: 'tob',
    entities: EMPLOYEES,
    policies,
    ...(stateMachines ? { stateMachines } : {}),
  }));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(FIXTURES));
  return root;
}

const ADMIN = { kind: 'role', id: 'admin', definition: { access: '*' } };

test('服务端要这一格、这个角色又只能指到自己 —— 门必须拦', async () => {
  const root = await appWith({
    policies: [ADMIN, SECURITY_READS_ONLY_SELF],
    stateMachines: [MACHINE_NEEDS_ASSIGNEE],
  });

  // 前提先立住：这个角色确实读得到 1 行而不是 0 行，否则断言的是 `row-visibility` 那件事。
  const measurement = await rowVisibility(root);
  assert.equal(measurement.status, 'ok', `量不了就断言不了：${measurement.why ?? ''}`);
  const employeeRow = measurement.measured.find(
    row => row.role === 'security' && row.entity === 'Employee');
  assert.ok(employeeRow, '保安在 Employee 上的按行授权没有被测到');
  assert.equal(employeeRow.visible, 1, '这一幕的前提是读得到恰好一行（自己）');
  assert.deepEqual(measurement.blind, [], 'blind 收了它的话，报的就不是这道门的事');

  // 这一条把叙述钉住：同一份夹具上，问「读不读得到」的那道门**不会**提到这一格。它没答错 ——
  // 保安确实读得到员工实体，`readable()` 对任何按行表达式都返回真。两道门问的是两件事。
  // （这份夹具没有 `client/src/contract.ts`，那道门会因为读不到契约而报别的错，所以断言的是
  // 「它报的不是这一格」而不是「它通过」。）
  const older = await relationAccessGate(root);
  assert.doesNotMatch(JSON.stringify(older.problems ?? older.detail ?? ''), /assignedTo/u,
    'relation-access 也点了这一格的话，这道门就是重复判据');

  const findings = unassignable(measurement.world);
  assert.equal(findings.length, 1, `期望恰好一条，拿到 ${JSON.stringify(findings)}`);
  assert.deepEqual(
    { role: findings[0].role, entity: findings[0].entity, field: findings[0].field,
      target: findings[0].target, blocking: findings[0].blocking },
    { role: 'security', entity: 'Report', field: 'assignedTo',
      target: 'Employee', blocking: true },
  );
  // 报出来的话要指到那条 transition —— 「填不出合法值」的依据就是它。
  assert.deepEqual(findings[0].transitions, ['new->under_review']);

  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'fail');
  assert.equal(gate.gate, 'assignment-reachability');
  assert.match(gate.problems.join('\n'), /security 写 Report\.assignedTo/u);
});

test('读得到别人时不报 —— 这道门拦的是候选集，不是授权收紧本身', async () => {
  const root = await appWith({
    policies: [ADMIN, {
      ...SECURITY_READS_ONLY_SELF,
      definition: {
        ...SECURITY_READS_ONLY_SELF.definition,
        // 保安读得到整本花名册：下拉里有别人，这一步填得出合法值。
        entities: { ...SECURITY_READS_ONLY_SELF.definition.entities, Employee: { read: true } },
      },
    }],
    stateMachines: [MACHINE_NEEDS_ASSIGNEE],
  });
  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'pass', `误报：${JSON.stringify(gate.problems ?? gate.detail)}`);
});

test('没有流转点名这一格时只报不拦 —— 产品可能本来就只让人给自己建记录', async () => {
  const root = await appWith({ policies: [ADMIN, SECURITY_READS_ONLY_SELF] });
  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'warn');
  assert.match(gate.problems.join('\n'), /security 写 Report\.assignedTo/u);
});

test('服务端代填的字段不算 —— 表单上没有这个下拉', async () => {
  const root = await appWith({
    policies: [ADMIN, {
      ...SECURITY_READS_ONLY_SELF,
      definition: {
        ...SECURITY_READS_ONLY_SELF.definition,
        entities: {
          ...SECURITY_READS_ONLY_SELF.definition.entities,
          // `actorFields` 是数组 —— `actor-subject.ts` 里 `Array.isArray(actorFields)` 取的就是它。
          Report: { ...SECURITY_READS_ONLY_SELF.definition.entities.Report, actorFields: ['assignedTo'] },
        },
      },
    }],
    stateMachines: [MACHINE_NEEDS_ASSIGNEE],
  });
  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'pass', `代填字段被当成用户要填的下拉：${JSON.stringify(gate.problems)}`);
});

test('规则会赋值的字段不算 —— 借的是 relation-access 那一份判据', async () => {
  const root = await appWith({
    policies: [ADMIN, SECURITY_READS_ONLY_SELF],
    stateMachines: [MACHINE_NEEDS_ASSIGNEE],
  });
  // 直接往 domain-plan 里补一条 assignment 规则；`assignedRelationFields` 认的是
  // `type: 'assignment'` + `effect.set`，两种 rules 形状都走同一个函数。
  const planPath = path.join(root, 'industry/domain-plan.json');
  const plan = JSON.parse(await (await import('node:fs/promises')).readFile(planPath, 'utf8'));
  plan.rules = [{ type: 'assignment', entity: 'Report', effect: { set: { assignedTo: 'x' } } }];
  await writeFile(planPath, JSON.stringify(plan));
  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'pass', `规则赋值的字段被当成用户要填的下拉：${JSON.stringify(gate.problems)}`);
});

test('量不了就说量不了，不编一个通过', async () => {
  const root = await scratchDir('nocode-assign-empty-');
  const gate = await assignmentReachabilityGate(root);
  assert.equal(gate.status, 'warn');
  assert.match(gate.detail, /无法核对/u);
});

test('`record.id == user.id` 不报 —— 实测放行 2 行,候选里有别人', async () => {
  const root = await appWith({
    policies: [ADMIN, SECURITY_READS_VIA_OWNER_FALLBACK],
    stateMachines: [MACHINE_NEEDS_ASSIGNEE],
  });
  const measurement = await rowVisibility(root);
  assert.equal(measurement.status, 'ok', `量不了就断言不了：${measurement.why ?? ''}`);
  const row = measurement.measured.find(r => r.role === 'security' && r.entity === 'Employee');
  assert.equal(row?.visible, 2,
    '前提:这个拼写走 `_ownerId` 兜底,播种盖了两行 —— 变成 1 的话下面那条断言就没意义了');

  assert.deepEqual(unassignable(measurement.world), [],
    '候选里有别人,这一格填得出合法值 —— 报它就是误拦一个正确的产品');
});
