// `scope: "own"` 声明了等于没声明 —— 它只在授权动词恰好是裸 `true` 时才被编译。
//
// 这是本仓库反复出现的同一种病的第四例(前三例:`validation.remoteOrigins` 死能力、
// `allowedRoles` 声明了等于没声明、`query.measures` 客户端死声明):**能力在、声明在、
// 中间那一步没接**。
//
// 实测证据(一份经销商销售控制台,四个角色):两个不同角色读到**同一 12 行**报价存档,
// `identicalSets: true`。上一轮为了排除「种子没区分所有者」这个解释,刻意把种子 `ownerId`
// 写成两个不同账号 —— **仍然读到同一 12 行**。所以坐实的是这条声明没有被编译成任何东西。
//
// 两处断裂,各是一条独立的路:
//
//   1. `scopedPermissionValue(policy, verb)` 只在 `value === true` 时折入 `scope`。
//      一份同时声明了**作用域维度**表达式(`record.branch == user.tenantId`)和
//      `scope: "own"` 的授权,`scope` 被整个丢掉 —— 于是「同一门店里别人的行」照旧可读。
//      这两个是**正交**的概念:一个按分区收窄,一个按人收窄,同时声明时应当**两重收窄**,
//      而不是二选一。
//
//   2. `access: "*"` 的角色在编译之前就短路成 `true`。报价存档那道题上两个角色都是
//      `access: "*"`,于是它们身上写什么 `scope` 都不起作用 —— 而 PRD 要的恰好是
//      「每人只看自己的报价」。`access: "*"` 是「实体级不设限」,不是「行级不设限」。
//
// 判据全部从契约声明里读:没有任何一处认识 `branch` / `ownerId` / `QuoteArchive` 这些词
// 本身,把它们换成任何别的名字结论必须一样。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { rowVisibility } from '../scripts/row-visibility.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);

// 契约声明的那两个名字。下面每一条断言都只从这两个常量里读它们。
const SCOPE_FIELD = 'branch';
const OWNER_FIELD = 'ownerId';

// ---------------------------------------------------------------------------------------
// 1. 编译端:`scope` 在动词不是裸 `true` 时也必须被折进去

test('`scope: "own"` 在授权写成表达式时也被编译,不是被静默丢掉', () => {
  const compiled = rules.scopedPermissionValue(
    { read: `record.${SCOPE_FIELD} == user.tenantId`, scope: 'own' },
    'read',
  );
  assert.equal(
    typeof compiled,
    'string',
    '按行限定的读授权编译出来必须还是一个可求值的串',
  );
  assert.notEqual(
    compiled,
    `record.${SCOPE_FIELD} == user.tenantId`,
    '`scope: "own"` 被整个丢掉了 —— 编译结果与没写 `scope` 时逐字符相同,'
      + '于是「同一分区里别人的行」照旧可读',
  );
});

test('维度收窄与所有者收窄是两重,不是二选一', () => {
  const grant = rules.scopedPermissionValue(
    { read: `record.${SCOPE_FIELD} == user.tenantId`, scope: 'own' },
    'read',
  );
  const actor = { id: 'u-1', role: 'clerk', tenantId: 'T-1' };
  const rows = [
    { id: 'mine-here', _ownerId: 'u-1', _tenantId: 'T-1', [SCOPE_FIELD]: 'T-1' },
    { id: 'theirs-here', _ownerId: 'u-2', _tenantId: 'T-1', [SCOPE_FIELD]: 'T-1' },
    { id: 'mine-elsewhere', _ownerId: 'u-1', _tenantId: 'T-2', [SCOPE_FIELD]: 'T-2' },
    { id: 'theirs-elsewhere', _ownerId: 'u-2', _tenantId: 'T-2', [SCOPE_FIELD]: 'T-2' },
  ];
  const visible = rows
    .filter(row => rules.scopedGrantAllows(grant, row, actor))
    .map(row => row.id);
  assert.deepEqual(
    visible,
    ['mine-here'],
    '同时声明维度与所有者时,只有「我的、且在我这个分区里的」那一行可读;'
      + `拿到 ${JSON.stringify(visible)}`,
  );
});

test('`scope: "own"` 认契约声明的所有者列,不只认盖过章的 `_ownerId`', () => {
  const grant = rules.scopedPermissionValue({ read: true, scope: 'own' }, 'read');
  const actor = { id: 'u-1', role: 'clerk' };
  // 一行从未被盖章、只有契约自己声明的那一列写着归属 —— 这是报价存档那道题上真实的形状
  // (`ownerId` 被写成普通 text 列,实体没有任何指向宿主的关系可继承作用域)。
  assert.equal(
    rules.scopedGrantAllows(grant, { id: 'a', [OWNER_FIELD]: 'u-1' }, actor),
    true,
    '记录自己写着归我,`scope: "own"` 就该认',
  );
  assert.equal(
    rules.scopedGrantAllows(grant, { id: 'b', [OWNER_FIELD]: 'u-2' }, actor),
    false,
    '记录自己写着归别人,`scope: "own"` 不许放行',
  );
});

// ---------------------------------------------------------------------------------------
// 2. `access: "*"` 不是「行级不设限」

test('`access: "*"` 的角色仍然受它自己声明的 `scope` 约束', () => {
  const held = rules.roleEntityGrant(
    { access: '*', entities: { Quote: { read: true, scope: 'own' } } },
    'Quote',
    'read',
  );
  assert.notEqual(
    held,
    true,
    '`access: "*"` 是实体级不设限;这个角色在这个实体上自己写了 `scope: "own"`,'
      + '那一条必须照旧编译 —— 否则「每人只看自己的」这条声明对它等于没写',
  );
  assert.equal(typeof held, 'string', '编译出来必须是一条可求值的按行限定');
  // 行为断言在下面第三条测试里。编译出的串长什么样是实现细节,钉它就等于在这里放一份
  // 会漂移的拷贝 —— 这个文件要抓的恰好是两份判据漂移的产物。
});

test('`access: "*"` 在没有声明 `scope` 的实体上照旧不设限', () => {
  const role = { access: '*', entities: { Quote: { read: true, scope: 'own' } } };
  assert.equal(
    rules.roleEntityGrant(role, 'Ledger', 'read'),
    true,
    '没声明的实体上不许因为这条修复变严 —— 那是把不设限角色变成半限',
  );
  assert.equal(
    rules.roleEntityGrant({ access: '*' }, 'Quote', 'read'),
    true,
    '一条 `entities` 都没写的 `access: "*"` 角色,行为必须与修复前逐字符相同',
  );
});

test('两个都声明了 `scope: "own"` 的 `access: "*"` 角色不再读到同一集合', () => {
  const role = { access: '*', entities: { Quote: { read: true, scope: 'own' } } };
  const grant = rules.roleEntityGrant(role, 'Quote', 'read');
  const rows = [
    { id: 'q1', [OWNER_FIELD]: 'founder' },
    { id: 'q2', [OWNER_FIELD]: 'founder' },
    { id: 'q3', [OWNER_FIELD]: 'developer' },
  ];
  const seenBy = who => rows
    .filter(row => rules.scopedGrantAllows(grant, row, { id: who, role: who }))
    .map(row => row.id);
  const founder = seenBy('founder');
  const developer = seenBy('developer');
  assert.notDeepEqual(
    founder, developer,
    '这就是实测那一幕:两个不同角色读到同一集合(`identicalSets: true`),'
      + `种子已经把所有者写成两个账号了 —— founder=${JSON.stringify(founder)} `
      + `developer=${JSON.stringify(developer)}`,
  );
  assert.deepEqual(founder, ['q1', 'q2']);
  assert.deepEqual(developer, ['q3']);
});

// ---------------------------------------------------------------------------------------
// 3. 行可见性门:同一条声明必须被这道门量到,而不是被 `access: "*"` 跳过

// 一棵最小的产物树。两个角色都是 `access: "*"` 且都在同一个实体上声明 `scope: "own"` ——
// 报价存档那道题真实的形状。
async function appWithOwnerScopedStar() {
  const root = await scratchDir('owner-scope-compiled-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  for (const file of ['account-sign-in.ts', 'actor-subject.ts', 'demo-fixtures.ts', 'types.ts', 'workflow-values.ts']) {
    await cp(path.join(DOMAIN, file), path.join(root, 'server/manus-domain', file));
  }
  const domainPlan = {
    contractDigest: 'owner-scope-compiled',
    entities: [
      {
        name: 'Quote',
        label: '报价',
        primaryField: 'code',
        fields: [
          { name: 'code', label: '编号', logicalType: 'text' },
          { name: OWNER_FIELD, label: '归属', logicalType: 'text' },
        ],
      },
    ],
    stateMachines: [],
    policies: [
      {
        kind: 'role',
        id: 'founder',
        definition: { access: '*', entities: { Quote: { read: true, scope: 'own' } } },
      },
      {
        kind: 'role',
        id: 'developer',
        definition: { access: '*', entities: { Quote: { read: true, scope: 'own' } } },
      },
    ],
  };
  const fixturePlan = {
    entities: [
      {
        entity: 'Quote',
        mode: 'initial-data',
        records: [
          { code: 'Q-1', [OWNER_FIELD]: 'persona-founder' },
          { code: 'Q-2', [OWNER_FIELD]: 'persona-founder' },
          { code: 'Q-3', [OWNER_FIELD]: 'persona-developer' },
          { code: 'Q-4', [OWNER_FIELD]: 'persona-developer' },
        ],
      },
    ],
  };
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(domainPlan));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(fixturePlan));
  return root;
}

test('行可见性门量到 `access: "*"` 角色身上声明的 `scope: "own"`', async () => {
  const root = await appWithOwnerScopedStar();
  const result = await rowVisibility(root);
  assert.equal(result.status, 'ok', JSON.stringify(result).slice(0, 300));
  const measured = result.measured.filter(row => row.entity === 'Quote');
  assert.equal(
    measured.length,
    2,
    '两个角色都声明了按行限定的读授权,门必须都量 —— `access: "*"` 只免除实体级检查,'
      + `不免除它自己写下的行级声明;量到 ${JSON.stringify(result.measured)}`,
  );
  for (const row of measured) {
    assert.ok(
      row.visible > 0 && row.visible < row.total,
      `${row.role} 读 ${row.entity}:该读到自己的、读不到别人的;`
        + `门报 ${row.visible}/${row.total}`,
    );
  }
  // 两个角色读到的**不是同一集合** —— 这就是实测那一幕的反面。
  const [a, b] = measured;
  assert.notEqual(
    a.visible + '/' + b.visible,
    `${a.total}/${b.total}`,
    '两个角色仍各读到全部行,`identicalSets` 那一幕没被修掉',
  );
});

// ---------------------------------------------------------------------------------------
// 4. 调用点全接上了 —— 上一轮的教训:只加可选参数、谁都没传,行为完全没变
//
// 「必要但不充分」的判定就是在这一层做出来的,所以这几条钉的是**接线**而不是判据:
// 判据已经被上面那七条钉住了。

test('服务端的两个读门都从同一个 `roleEntityGrant` 取授权,不各自判 `access: "*"`', async () => {
  const source = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  // `repository.ts` 进不了 `node --test`(它引邻居不带扩展名),所以钉源文本 —— 与
  // `state-edit-authority.test.mjs` 钉 `repository.update` 同一个理由。
  for (const gate of ['permissionFor', 'planPermissionAllowed']) {
    const body = source.match(
      new RegExp(`function ${gate}\\([\\s\\S]*?\\n\\}`, 'u'),
    )?.[0];
    assert.ok(body, `repository.ts 里找不到 ${gate}`);
    assert.match(
      body,
      /roleEntityGrant\(/u,
      `${gate} 还在自己判授权 —— \`scope\` 的折入(含 \`access: "*"\` 那一支)`
        + '住在 `roleEntityGrant` 里,不走它就等于这条声明对这道门等于没写',
    );
    assert.doesNotMatch(
      body,
      /access === '\*'/u,
      `${gate} 里还留着 \`access: "*"\` 短路 —— 那一支会在读到实体声明之前就返回 true`,
    );
  }
});

test('行可见性门也走同一个入口,并且要求应用导出它', async () => {
  const source = await readFile(
    path.join(import.meta.dirname, '../scripts/row-visibility.mjs'),
    'utf8',
  );
  assert.match(
    source,
    /rules\.roleEntityGrant\(/u,
    '门要调应用自己导出的 `roleEntityGrant` —— 门和服务端必须量同一条规则',
  );
  assert.match(
    source,
    /'roleEntityGrant'/u,
    '装载判据时要求这个导出:缺了就该报「量不了」,而不是静默按旧口径量',
  );
  assert.doesNotMatch(
    source,
    /definition\.access === '\*'\) continue/u,
    '门还在整条跳过 `access: "*"` 角色 —— 那正是这条声明被漏掉的地方',
  );
});

test('播种端也把行交给声明了按行作用域的 `access: "*"` 角色', async () => {
  const source = await readFile(path.join(DOMAIN, 'actor-subject.ts'), 'utf8');
  const body = source.match(
    /function personaScopedOwnership\([\s\S]*?\n\}\n/u,
  )?.[0];
  assert.ok(body, 'actor-subject.ts 里找不到 `personaScopedOwnership`');
  assert.doesNotMatch(
    body,
    /definition\.access === '\*'\) continue/u,
    '读门开始按 `scope: "own"` 收窄之后,交行那一半还跳过星号角色的话,'
      + '那个角色会读到 **0 行** —— 读写两半必须同时接,这正是上一轮'
      + '「必要但不充分」的形状',
  );
});

test('生成的行为测试探针也按同一口径读 `scope`', async () => {
  const source = await readFile(await sharedFile('scripts/compile-database-provider.mjs'), 'utf8');
  const body = source.match(/const scopeOf = [\s\S]*?;\n/u)?.[0];
  assert.ok(body, 'compile-database-provider.mjs 里找不到 `scopeOf`');
  assert.doesNotMatch(
    body,
    /access === '\*'/u,
    '探针还把 `access: "*"` 当成「没有 scope」—— 一个声明了 `scope: "tenant"` 的星号角色'
      + '拿不到租户,create 盖 null、紧接着的 get 被自己刚建的记录拒掉,生成出来的测试必红',
  );
});
