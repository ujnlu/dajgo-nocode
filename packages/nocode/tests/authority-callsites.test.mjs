// 能力做好了,四个调用点一个都没接 —— 于是运行时行为一点没变。
//
// 这是同一条链的第三段。前两段:
//   1. `authority-scope-dimension`:盖章端复用 `scopeDimensionField`,行上确实有了 `branch`。
//   2. `authority-scope-extraction`:`initialDataAuthority(data, policies?)` 新增可选第二参,
//      从 `policies[].definition.subject.tenantField` 读契约声明的列名。
//
// 第二段那个参数是**可选**的,而所有调用点都没传。于是 `initialDataAuthority(fixture.data)`
// 仍然只看 `data.tenantId ?? data.tenant`,一份把这一维声明成 `branch` 的契约,
// 服务端播种时照旧把 `_tenantId` 盖成 null。单测绿了,应用没变。
//
// 这个文件量的是**接线**,不是判据:判据已经被 `authority-scope-extraction` 钉住了。
// 四处调用点各是应用一条真实路径的入口,少一处就少一条路径上的盖章:
//   - `demo-seed.ts` 的 insert / refresh / personaTenantPlan —— 服务端启动时真正写库那三处
//   - `row-visibility.mjs` —— `nocode verify` 的行可见性门
//   - `seed-replay.mjs` —— `nocode fixtures --apply` 的重放
//   - `repository.ts` 的 `applyCreateAuthorityFields` —— create 路径,新建记录的盖章
//
// 断言方式分两层:纯函数能直接跑的就跑(`applyCreateAuthorityFields`、`rowVisibility`),
// 跑不动的(`demo-seed.ts` 一 import 就开库)按源文本钉那一句调用 —— 与
// `state-edit-authority.test.mjs` 钉 `repository.update` 同一个理由。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdir, writeFile, cp } from 'node:fs/promises';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { rowVisibility } from '../scripts/row-visibility.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);
const REPOSITORY = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

// `repository.ts` import 不进 `node --test`(它引邻居不带扩展名),所以取出这一个函数的源文本
// 去型后在沙箱里跑 —— 跑的仍是**会出货的那一份**,而不是这里重抄一遍盖章规则。
// `declaredScopeFields` 是它从 `actor-subject.ts` 拿的那个真判据,原样注入。
function shippedCreateAuthority() {
  const body = REPOSITORY.match(
    /export function applyCreateAuthorityFields\([\s\S]*?\n\}/u,
  )?.[0];
  assert.ok(body, 'repository.ts 里找不到 `applyCreateAuthorityFields`');
  return runInNewContext(
    `${stripTypeScriptTypes(body.replace(/^export /u, ''))}\napplyCreateAuthorityFields`,
    { declaredScopeFields: rules.declaredScopeFields },
    { filename: path.join(DOMAIN, 'repository.ts') },
  );
}

// 一份把作用域维度声明成 `branch` 的契约。这是 frappe-complex-03 那份产物里真实的形状
// (`tenantField: "branch"`),但下面每一条断言都不认识 'branch' 这个词本身 —— 它只是
// 契约声明的那个名字,换成任何别的词结论要一样。
const SCOPE_FIELD = 'branch';
const rolePolicy = (id, tenantField = SCOPE_FIELD) => ({
  kind: 'role',
  id,
  definition: {
    subject: { entity: 'Personnel', roleField: 'role', tenantField },
    entities: { Sale: { read: `record.${tenantField} == user.tenantId` } },
  },
});

// ---------------------------------------------------------------------------------------
// 1. `demo-seed.ts` —— 服务端启动时真正写 `_tenantId` 的三处

test('demo-seed 的三处盖章都把契约传给了 `initialDataAuthority`', async () => {
  const source = await readFile(path.join(DOMAIN, 'demo-seed.ts'), 'utf8');
  // 这个文件 import 不进 `node --test`(它在 import 时就开数据库),所以钉的是源文本。
  // 一个不带第二参的调用就是一条盖不上章的路径。
  const bare = [...source.matchAll(/initialDataAuthority\(\s*([^)]*?)\s*\)/gu)]
    .map(match => match[1].trim())
    .filter(args => args && !/,/u.test(args));
  assert.deepEqual(
    bare,
    [],
    'demo-seed.ts 里还有不传契约的 `initialDataAuthority(...)` 调用 —— '
      + `这些路径上 \`_tenantId\` 仍会盖成 null:${JSON.stringify(bare)}`,
  );
  // 而且传的必须是这个文件自己 import 的那份契约,不是新造的一份。
  assert.match(
    source,
    /initialDataAuthority\([^)]*domainPlan\.policies[^)]*\)/u,
    'demo-seed.ts 要把它自己 import 的 `domainPlan.policies` 传进去',
  );
});

// ---------------------------------------------------------------------------------------
// 2. `row-visibility.mjs` —— `nocode verify` 的门。端到端跑,不看源文本。

// 一棵最小的产物树:这道门要的就是两份计划 + 应用自带的那两个 .ts。
async function appDeclaringScopeOn(tenantField) {
  const root = await scratchDir('authority-callsites-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  for (const file of ['account-sign-in.ts', 'actor-subject.ts', 'demo-fixtures.ts', 'types.ts', 'workflow-values.ts']) {
    await cp(path.join(DOMAIN, file), path.join(root, 'server/manus-domain', file));
  }
  const entities = [
    {
      name: 'Personnel',
      label: '员工',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', logicalType: 'text' },
        { name: 'role', label: '角色', logicalType: 'enum', options: [{ value: 'Yonetici' }] },
        { name: 'status', label: '状态', logicalType: 'enum', options: [{ value: '启用' }] },
        { name: tenantField, label: '网点', logicalType: 'text' },
      ],
    },
    {
      name: 'Sale',
      label: '销售',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '编号', logicalType: 'text' },
        { name: tenantField, label: '网点', logicalType: 'text' },
      ],
    },
  ];
  const domainPlan = {
    contractDigest: 'authority-callsites',
    entities,
    stateMachines: [],
    policies: [rolePolicy('Yonetici', tenantField)],
  };
  // 两个作用域,行数不同 —— `personaTenantPlan` 挑最忙的那个,所以答案是确定的。
  const scoped = value => ({ [tenantField]: value });
  const fixturePlan = {
    entities: [
      {
        entity: 'Personnel',
        mode: 'initial-data',
        records: [{ name: '张', role: 'Yonetici', status: '启用', ...scoped('T-1042') }],
      },
      {
        entity: 'Sale',
        mode: 'initial-data',
        records: [
          { code: 'SAL-1', ...scoped('T-1042') },
          { code: 'SAL-2', ...scoped('T-1042') },
          { code: 'SAL-3', ...scoped('T-2001') },
        ],
      },
    ],
  };
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(domainPlan));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(fixturePlan));
  return root;
}

test('契约声明的作用域列下,行可见性门不再报 0 行', async () => {
  const root = await appDeclaringScopeOn(SCOPE_FIELD);
  const result = await rowVisibility(root);
  assert.equal(result.status, 'ok', JSON.stringify(result).slice(0, 300));
  const sale = result.measured.find(row => row.entity === 'Sale');
  assert.ok(sale, `没量到 Sale:${JSON.stringify(result.measured)}`);
  // 这是修复前的症状:总行数 3,可见 0 —— 因为 `_tenantId` 盖成了 null,
  // 而 `record.branch == user.tenantId` 对每一行都是假。
  assert.ok(
    sale.visible > 0,
    `契约声明的作用域列有值,本作用域的行就该可读;门报的是 ${sale.visible}/${sale.total}`,
  );
  // 而且限定没被放宽:另一个作用域那一行不许被算进来。
  assert.equal(
    sale.visible,
    2,
    `本作用域两行可读、跳作用域一行不可读;拿到 ${sale.visible}/${sale.total}`,
  );
  assert.deepEqual(result.blind, [], `还有开局全空的页面:${JSON.stringify(result.blind)}`);
});

// ---------------------------------------------------------------------------------------
// 3. `seed-replay.mjs` —— `nocode fixtures --apply` 的重放,同一个断言方式

test('seed-replay 的两处盖章都把契约传给了 `initialDataAuthority`', async () => {
  const file = path.join(import.meta.dirname, '../scripts/lib/seed-replay.mjs');
  const source = await readFile(file, 'utf8');
  const bare = [...source.matchAll(/initialDataAuthority\(\s*([^)]*?)\s*\)/gu)]
    .map(match => match[1].trim())
    .filter(args => args && !/,/u.test(args));
  assert.deepEqual(
    bare,
    [],
    `seed-replay.mjs 里还有不传契约的调用:${JSON.stringify(bare)}`,
  );
  assert.match(
    source,
    /initialDataAuthority\([^)]*domainPlan\.policies[^)]*\)/u,
    'seed-replay.mjs 要把它读到的 `domainPlan.policies` 传进去',
  );
});

// ---------------------------------------------------------------------------------------
// 4. `repository.ts` 的 create 路径 —— 同一根因的另一半

test('create 也盖契约声明的那一列,而不只是 `tenantId`/`tenant`', () => {
  const applyCreateAuthorityFields = shippedCreateAuthority();

  const entity = {
    name: 'Sale',
    fields: [{ name: 'code' }, { name: SCOPE_FIELD }],
  };
  const actor = { id: 'u-1', role: 'Yonetici', tenantId: 'T-1042' };
  const stamped = applyCreateAuthorityFields(
    entity,
    { code: 'SAL-9' },
    actor,
    [rolePolicy('Yonetici')],
  );
  assert.equal(
    stamped[SCOPE_FIELD],
    'T-1042',
    '契约声明的作用域列在 create 时没被盖 —— 新建的记录会落在作用域外,'
      + `建完就看不见:${JSON.stringify(stamped)}`,
  );
});

test('create 盖章:契约没声明时 `tenantId`/`tenant` 的老口径逐字不变', () => {
  const applyCreateAuthorityFields = shippedCreateAuthority();
  const actor = { id: 'u-1', role: 'Yonetici', tenantId: 'T-7' };

  // 315 份契约把这一维写作 `tenant`/`tenantId` 且不声明 `tenantField`,它们一个都不许改口径。
  for (const policies of [undefined, [], [rolePolicy('Yonetici')]]) {
    assert.equal(
      applyCreateAuthorityFields({ name: 'A', fields: [{ name: 'tenantId' }] }, {}, actor, policies)
        .tenantId,
      'T-7',
    );
    assert.equal(
      applyCreateAuthorityFields({ name: 'A', fields: [{ name: 'tenant' }] }, {}, actor, policies)
        .tenant,
      'T-7',
    );
  }
  // 实体上没有那一列就不凭空造一列。
  const noColumn = applyCreateAuthorityFields(
    { name: 'Sale', fields: [{ name: 'code' }] }, { code: 'X' }, actor, [rolePolicy('Yonetici')],
  );
  assert.ok(!(SCOPE_FIELD in noColumn), JSON.stringify(noColumn));
  // 身份不带作用域时不盖 —— 盖一个 undefined 比不盖更糟。
  const noScope = applyCreateAuthorityFields(
    { name: 'Sale', fields: [{ name: SCOPE_FIELD }] }, { code: 'X' },
    { id: 'u-1', role: 'Yonetici' }, [rolePolicy('Yonetici')],
  );
  assert.ok(!(SCOPE_FIELD in noScope), JSON.stringify(noScope));
  // 提交里已经带了值就不覆盖:那是操作员填的,不是这里该替它决定的。
  const submitted = applyCreateAuthorityFields(
    { name: 'Sale', fields: [{ name: SCOPE_FIELD }] }, { [SCOPE_FIELD]: 'T-2001' },
    actor, [rolePolicy('Yonetici')],
  );
  assert.equal(submitted[SCOPE_FIELD], 'T-2001', JSON.stringify(submitted));
});

test('repository.create 真的把契约传给了盖章函数', async () => {
  const source = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  assert.match(
    source,
    /applyCreateAuthorityFields\([^)]*policies[^)]*\)/su,
    'repository.ts 调 `applyCreateAuthorityFields` 时没传契约 —— 声明的那一列在 create 时盖不上',
  );
});

test('一个叫 owner 的关系列不被盖成操作者 id：留空或盖本人的主体行，操作者选的值照旧', () => {
  const applyCreateAuthorityFields = shippedCreateAuthority();
  const entity = {
    name: 'Lead',
    fields: [{ name: 'name' }, { name: 'owner', relation: 'Member' }, { name: 'createdBy' }],
  };
  const persona = { id: 'persona-admin', role: 'admin' };
  const blank = applyCreateAuthorityFields(entity, { name: 'Padaria' }, persona, []);
  assert.equal(blank.owner, undefined, '一个 persona 不是 Member 的任何一行，盖上去只会让关系校验 400');
  assert.equal(blank.createdBy, 'persona-admin', '纯文本的归属列照旧盖创建者');
  const picked = applyCreateAuthorityFields(entity, { name: 'Padaria', owner: 'member-7' }, persona, []);
  assert.equal(picked.owner, 'member-7', '操作者选的负责人不被覆盖');
  const self = { id: 'member-3', role: 'gestor', subjectEntity: 'Member', subjectId: 'member-3' };
  const stamped = applyCreateAuthorityFields(entity, { name: 'Padaria' }, self, []);
  assert.equal(stamped.owner, 'member-3', '本人就是目标实体的一行时，留空的 owner 盖本人');
});
