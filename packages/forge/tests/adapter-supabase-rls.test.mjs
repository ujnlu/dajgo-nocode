import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  compileEntityPolicies,
  compileRlsPolicies,
  extractSqliteSchema,
  grantPredicate,
  roleEntityGrant as compilerRoleEntityGrant,
  scopedPermissionValue as compilerScopedPermissionValue,
} from '../../shared/scripts/compile-rls-policies.mjs';

// 「完整 RLS」的判据只有一个:**同一条 SQL,换个角色就被拒**。
//
// 这个文件跑在真的 Postgres 上(docker 容器 `pgtest`,本机 5433)。理由是这套东西过去
// 被静态门骗过太多次 —— 一份 `create policy` 的文本长得对,和一条策略真的拦得住,是两件
// 完全不同的事,而它们之间隔着 Postgres 的四个「静默跳过」:
//
//   - 表的 owner 与 superuser **跳过所有策略**,不报错;
//   - `enable row level security` 不含 `force`,owner 照旧跳过;
//   - `SET LOCAL` 在事务外面是一句 warning 加什么都不做,策略于是拿默认角色去比;
//   - 一条 `update` 只写 `using` 不写 `with check`,改得动的人可以把行改出自己的范围。
//
// 四条里没有一条会在 SQL 的**文本**上留下痕迹。所以这里的每一条断言都是「这次查询回来
// 了几行 / 报了什么 SQLSTATE」,没有一条是对生成出来的 SQL 做正则。
//
// 连不上真库时整份 skip,并在跳过原因里说清 —— 假绿比红更贵。

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTERS = path.join(HERE, '../../shared/ProviderAdapters');
const SQLITE_DOMAIN = path.join(ADAPTERS, 'local-sqlite/server/manus-domain');
const SUPABASE_DOMAIN = path.join(ADAPTERS, 'supabase-postgres/server/manus-domain');

const CONTAINER = process.env.PGTEST_CONTAINER ?? 'pgtest';
const DATABASE = `rls_probe_${process.pid}`;
// 策略下的探针角色。既不是 superuser 也不是表的 owner —— 那两者会让这整份测试变成
// 一次「什么都没测」的全绿。
const PROBE_ROLE = 'manus_rls_probe';

function psql({ role = 'postgres', database = DATABASE, sql }) {
  return spawnSync(
    'docker',
    // `-q` 抹掉 BEGIN/SET/COMMIT 这些命令标签,留下的每一行都是一行结果 —— 否则
    // 「回来了几行」这个判据会把 psql 自己的回声算进去,而那正是这份测试唯一的判据。
    ['exec', '-i', CONTAINER, 'psql', '-q', '-U', role, '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAF|', '-f', '-'],
    { input: sql, encoding: 'utf8', timeout: 120000 },
  );
}

/** 成功时回行数组(每行按 `|` 切列);失败时抛,消息里带 Postgres 自己的话。 */
function query(options) {
  const result = psql(options);
  if (result.status !== 0) {
    throw new Error(`psql exited ${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
  }
  return result.stdout.split('\n').map(line => line.trim()).filter(line => line !== '').map(line => line.split('|'));
}

/** 期望被拒的那一半 —— 回 Postgres 的错误正文,没被拒时抛。 */
function refusal(options) {
  const result = psql(options);
  if (result.status === 0) {
    throw new Error(`expected a refusal, got a successful statement:\n${result.stdout}`);
  }
  return (result.stderr || '').trim();
}

function dockerReachable() {
  const probe = spawnSync('docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-tAc', 'select 1'], {
    encoding: 'utf8',
    timeout: 30000,
  });
  if (probe.error) return `docker exec failed: ${probe.error.message}`;
  if (probe.status !== 0) return `container ${CONTAINER} is not answering: ${(probe.stderr || '').trim()}`;
  return null;
}

const unreachable = dockerReachable();
const skip = unreachable
  ? `no real Postgres to test against (${unreachable}); start it with `
    + '`docker run --rm -d --name pgtest -e POSTGRES_PASSWORD=probe -p 5433:5432 postgres:16-alpine`'
  : false;

// ---------------------------------------------------------------------------------------
// 一份把所有会翻译的授权形状放在一起的契约。
//
// 每一条都对应编译器里的一个分支,而每一条也都是语料里真的出现过的写法:
//  - `chef`  ——「只读两张表」。最常见的一种,也是那段被替换掉的手写 SQL 完全表达不了的。
//  - `manager` —— `access: "*"`。
//  - `owner_scoped` —— `scope: "own"`,折出 `record.ownerId == user.id`。
//  - `branch` —— `scope: "tenant"`,折出裸词 `tenant`。
//  - `client` —— `record.client == user.subjectId`,「这一行指向的是不是我本人」。
//  - `annotator` —— `updateFields`,只改得动一列。
//  - `auditor` —— `readFields`,只看得见两列。
//  - `catalogue` —— `record.published == true`,字面量。
const PLAN = {
  schemaVersion: 1,
  contractDigest: 'rls-probe-contract',
  audience: 'tob',
  entities: [
    {
      name: 'Order',
      label: '订单',
      primaryField: 'title',
      fields: [
        { name: 'title', label: '标题', sourceType: 'text', logicalType: 'string', nullable: false },
        { name: 'note', label: '备注', sourceType: 'text', logicalType: 'string', nullable: true },
        { name: 'amount', label: '金额', sourceType: 'currency', logicalType: 'number', nullable: true },
        { name: 'client', label: '客户', sourceType: 'relation', logicalType: 'string', nullable: true },
        { name: 'published', label: '已发布', sourceType: 'boolean', logicalType: 'boolean', nullable: true },
      ],
    },
    {
      name: 'Staff',
      label: '员工',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', sourceType: 'text', logicalType: 'string', nullable: false },
        { name: 'salary', label: '薪资', sourceType: 'currency', logicalType: 'number', nullable: true },
      ],
    },
  ],
  actions: [],
  stateMachines: [],
  policies: [
    { kind: 'role', id: 'chef', definition: { entities: { Order: { read: true } } } },
    { kind: 'role', id: 'manager', definition: { access: '*' } },
    {
      kind: 'role',
      id: 'owner_scoped',
      definition: { entities: { Order: { read: true, create: true, update: true, delete: true, scope: 'own' } } },
    },
    {
      kind: 'role',
      id: 'branch',
      definition: { entities: { Order: { read: true, update: true, scope: 'tenant' } } },
    },
    {
      kind: 'role',
      id: 'client',
      definition: { entities: { Order: { read: 'record.client == user.subjectId' } } },
    },
    {
      kind: 'role',
      id: 'annotator',
      definition: { entities: { Order: { read: true, update: true, updateFields: ['note'] } } },
    },
    {
      kind: 'role',
      id: 'auditor',
      definition: { entities: { Staff: { read: true, readFields: ['name'] } } },
    },
    {
      kind: 'role',
      id: 'catalogue',
      definition: { entities: { Order: { read: 'record.published == true' } } },
    },
  ],
  workflows: [],
  authentication: { enabled: true, loginRequired: true },
  authorization: { defaultRole: 'chef', localDemoRole: 'chef', accessPolicy: 'closed' },
};

const compiled = compileRlsPolicies({ plan: PLAN });

// 播种。`app.service = 'on'` 是没有操作者的那种事务 —— 迁移与播种走这一档。
const SEED = `
begin;
select set_config('app.service', 'on', true);
insert into public.manus_records (entity,id,owner_id,tenant_id,version,data,created_at,updated_at) values
 ('Order','o-alice','user-alice','demo-tenant-north',1,'{"title":"Alice order","note":"a","amount":10,"client":"c-1","published":true}',1,1),
 ('Order','o-bob','user-bob','demo-tenant-south',1,'{"title":"Bob order","note":"b","amount":20,"client":"c-2","published":false}',1,1),
 ('Order','o-north','user-carol','demo-tenant-north',1,'{"title":"North order","note":"n","amount":30,"client":"c-1","published":false}',1,1),
 ('Staff','s-1',null,null,1,'{"name":"Alice","salary":9000}',1,1);
insert into public.manus_audit (id,entity,record_id,action,actor_id,at,detail)
  values ('a1','Order','o-alice','create','user-alice',1,'{}');
commit;
`;

test.before(async () => {
  if (skip) return;
  const admin = { role: 'postgres', database: 'postgres' };
  // 每次跑一个自己的库,跑完丢掉 —— 同一个容器上可能有别的会话在用。
  psql({ ...admin, sql: `drop database if exists ${DATABASE};` });
  query({ ...admin, sql: `create database ${DATABASE};` });
  query({ ...admin, sql: `do $$ begin
    if not exists (select 1 from pg_roles where rolname = '${PROBE_ROLE}') then
      create role ${PROBE_ROLE} login;
    end if;
  end $$;` });
  query({ sql: compiled.sql });
  // 探针角色拿的就是服务端该拿的那一份权限,一点不多。
  query({ sql: `grant manus_server to ${PROBE_ROLE};` });
  query({ sql: SEED });
});

test.after(() => {
  if (skip) return;
  psql({ role: 'postgres', database: 'postgres', sql: `drop database if exists ${DATABASE};` });
  // 角色是集群级的,可能有并行的会话正连着 —— 留着,下一次 `create role` 是幂等的。
});

/** 以某个契约角色的身份跑一段 —— 服务端适配器发的就是这几句 `set_config`。 */
function asRole(role, body, extra = {}) {
  // `SET LOCAL` 而不是 `set_config(...)`:两者等价,但前者不产生结果行,而这份测试数的
  // 就是结果行。适配器发的是后者(它可以和别的语句拼在一次往返里),形状一致。
  const settings = Object.entries({ 'app.role': role, ...extra })
    .map(([name, value]) => `set local ${name} = '${value}';`)
    .join('\n');
  return `begin;\n${settings}\n${body}\ncommit;`;
}

// ---------------------------------------------------------------------------------------
// 真库上的行为

test('the same select returns two entities for a restricted role and both for the star role', { skip }, () => {
  const listing = 'select entity, id from public.manus_records order by entity, id;';
  const chef = query({ role: PROBE_ROLE, sql: asRole('chef', listing, { 'app.user_id': 'user-chef' }) });
  const manager = query({ role: PROBE_ROLE, sql: asRole('manager', listing, { 'app.user_id': 'user-mgr' }) });

  // `chef` 的契约只说了 `Order: { read: true }`。员工表一行都不该出现。
  assert.deepEqual([...new Set(chef.map(row => row[0]))], ['Order']);
  assert.ok(chef.some(row => row[1] === 'o-alice'), 'chef reads Order rows');
  assert.ok(!chef.some(row => row[0] === 'Staff'), 'chef must not see a Staff row');
  // 同一条 SQL,换成 `access: "*"` 的角色 —— 员工表出现了。
  // 这就是「换个角色就被拒」的那一半反面,而两次查询的文本一个字都不差。
  assert.deepEqual([...new Set(manager.map(row => row[0]))], ['Order', 'Staff']);
  assert.ok(manager.length > chef.length, 'the star role reads strictly more rows than the restricted one');
});

test('a row-scoped role reads its own rows and nobody else\'s', { skip }, () => {
  const listing = "select id from public.manus_records where entity = 'Order' order by id;";
  const alice = query({ role: PROBE_ROLE, sql: asRole('owner_scoped', listing, { 'app.user_id': 'user-alice' }) });
  const bob = query({ role: PROBE_ROLE, sql: asRole('owner_scoped', listing, { 'app.user_id': 'user-bob' }) });
  assert.deepEqual(alice.flat(), ['o-alice']);
  assert.deepEqual(bob.flat(), ['o-bob']);
});

test('a tenant-scoped role cannot reach across tenants', { skip }, () => {
  const listing = "select id from public.manus_records where entity = 'Order' order by id;";
  const north = query({
    role: PROBE_ROLE,
    sql: asRole('branch', listing, { 'app.user_id': 'user-carol', 'app.tenant_id': 'demo-tenant-north' }),
  });
  const south = query({
    role: PROBE_ROLE,
    sql: asRole('branch', listing, { 'app.user_id': 'user-carol', 'app.tenant_id': 'demo-tenant-south' }),
  });
  assert.deepEqual(north.flat(), ['o-alice', 'o-north']);
  assert.deepEqual(south.flat(), ['o-bob']);

  // 同一个身份,把另一个租户的行**改**过来 —— `using` 那一半拦的就是这个。
  const moved = query({
    role: PROBE_ROLE,
    sql: asRole(
      'branch',
      "update public.manus_records set data = data || '{\"note\":\"crossed\"}' where entity = 'Order' and id = 'o-bob';"
      + "\nselect 'changed', count(*) from public.manus_records where entity='Order' and id='o-bob' and data like '%crossed%';",
      { 'app.user_id': 'user-carol', 'app.tenant_id': 'demo-tenant-north' },
    ),
  });
  assert.deepEqual(moved.at(-1), ['changed', '0'], 'a north-tenant session must not rewrite a south-tenant row');
});

test('an unauthorized insert is refused, and the same insert passes for a role that holds create', { skip }, () => {
  const insert = id => "insert into public.manus_records (entity,id,owner_id,version,data,created_at,updated_at) "
    + `values ('Order','${id}','user-x',1,'{"title":"probe"}',1,1);`;

  // `chef` 只有 read。同一条 insert:
  const denied = refusal({ role: PROBE_ROLE, sql: asRole('chef', insert('o-chef'), { 'app.user_id': 'user-x' }) });
  assert.match(denied, /row-level security policy/u);

  // `owner_scoped` 有 create —— 一个字都没改的同一条语句。
  const allowed = query({
    role: PROBE_ROLE,
    sql: asRole('owner_scoped', `${insert('o-scoped')}\nselect 'inserted';`, { 'app.user_id': 'user-x' }),
  });
  assert.deepEqual(allowed.flat(), ['inserted']);

  // 落下来的这一行,别的所有者读不到。
  const others = query({
    role: PROBE_ROLE,
    sql: asRole('owner_scoped', "select count(*) from public.manus_records where id = 'o-scoped';", { 'app.user_id': 'user-bob' }),
  });
  assert.deepEqual(others.flat(), ['0']);
});

test('an insert cannot stamp a row into somebody else\'s name', { skip }, () => {
  // 客户端直连时,`owner_id` 是请求自己填的一列。策略的 `with check` 是唯一挡住
  // 「把记录塞进别人名下」的东西 —— 服务端那一侧由 `resolveCreateAuthority` 盖章。
  const denied = refusal({
    role: PROBE_ROLE,
    sql: asRole(
      'owner_scoped',
      "insert into public.manus_records (entity,id,owner_id,version,data,created_at,updated_at) "
      + "values ('Order','o-forged','user-victim',1,'{\"title\":\"forged\"}',1,1);",
      { 'app.user_id': 'user-attacker' },
    ),
  });
  assert.match(denied, /row-level security policy/u);
});

test('a subject-scoped role sees only the rows that point at it', { skip }, () => {
  const listing = "select id from public.manus_records where entity = 'Order' order by id;";
  const first = query({
    role: PROBE_ROLE,
    sql: asRole('client', listing, { 'app.user_id': 'persona-client', 'app.subject_id': 'c-1' }),
  });
  const second = query({
    role: PROBE_ROLE,
    sql: asRole('client', listing, { 'app.user_id': 'persona-client', 'app.subject_id': 'c-2' }),
  });
  assert.deepEqual(first.flat(), ['o-alice', 'o-north']);
  assert.deepEqual(second.flat(), ['o-bob']);

  // 没有 subject 的身份读到的是**零行**,不是全部 —— 「谁也不是」不能因此拿到所有行。
  const anonymous = query({ role: PROBE_ROLE, sql: asRole('client', listing, { 'app.user_id': 'persona-client' }) });
  assert.deepEqual(anonymous.flat(), []);
});

test('a literal-valued grant filters on the value, not on ownership', { skip }, () => {
  const rows = query({
    role: PROBE_ROLE,
    sql: asRole('catalogue', "select id from public.manus_records where entity='Order' order by id;", { 'app.user_id': 'anyone' }),
  });
  assert.deepEqual(rows.flat(), ['o-alice']);
});

test('a field-narrowed role may write its one column and no other', { skip }, () => {
  const ok = query({
    role: PROBE_ROLE,
    sql: asRole(
      'annotator',
      "update public.manus_records set data = data::jsonb || '{\"note\":\"seen\"}' where entity='Order' and id='o-bob';"
      + "\nselect (data::jsonb)->>'note' from public.manus_records where entity='Order' and id='o-bob';",
      { 'app.user_id': 'user-annotator' },
    ),
  });
  assert.deepEqual(ok.flat(), ['seen']);

  const denied = refusal({
    role: PROBE_ROLE,
    sql: asRole(
      'annotator',
      "update public.manus_records set data = data::jsonb || '{\"amount\":999}' where entity='Order' and id='o-bob';",
      { 'app.user_id': 'user-annotator' },
    ),
  });
  assert.match(denied, /MANUS_FIELD_NOT_UPDATABLE/u);
  assert.match(denied, /amount/u);
});

test('a role that may edit a row still cannot hand it to somebody else', { skip }, () => {
  // 一次写就把记录送出自己的范围,而**没有**越权读写发生过:新行满足写它的人那条策略,
  // 他只是不再拥有它了。`with check` 看不见旧行,所以只看策略的检查看不见这件事。
  const owner = refusal({
    role: PROBE_ROLE,
    sql: asRole(
      'owner_scoped',
      "update public.manus_records set owner_id = 'user-bob' where entity='Order' and id='o-alice';",
      { 'app.user_id': 'user-alice' },
    ),
  });
  assert.match(owner, /MANUS_SCOPE_NOT_REASSIGNABLE/u);

  const tenant = refusal({
    role: PROBE_ROLE,
    sql: asRole(
      'branch',
      "update public.manus_records set tenant_id = 'demo-tenant-south' where entity='Order' and id='o-alice';",
      { 'app.user_id': 'user-carol', 'app.tenant_id': 'demo-tenant-north' },
    ),
  });
  assert.match(tenant, /MANUS_SCOPE_NOT_REASSIGNABLE/u);
});

test('the readable view drops the columns a role may not read', { skip }, () => {
  const auditor = query({
    role: PROBE_ROLE,
    sql: asRole('auditor', "select data from public.manus_records_readable where entity='Staff';", { 'app.user_id': 'user-auditor' }),
  });
  const parsed = JSON.parse(auditor.at(-1)[0]);
  assert.deepEqual(Object.keys(parsed).sort(), ['name']);
  assert.equal(parsed.salary, undefined, 'salary is outside the auditor\'s readFields');

  const manager = query({
    role: PROBE_ROLE,
    sql: asRole('manager', "select data from public.manus_records_readable where entity='Staff';", { 'app.user_id': 'user-mgr' }),
  });
  assert.equal(JSON.parse(manager.at(-1)[0]).salary, 9000, 'a star role keeps every column');
});

test('platform tables are invisible to every request that is not the server\'s own bookkeeping', { skip }, () => {
  const rows = query({
    role: PROBE_ROLE,
    sql: asRole('manager', 'select count(*) from public.manus_audit;', { 'app.user_id': 'user-mgr' }),
  });
  // `manager` 是 `access: "*"` —— 契约里最宽的角色,审计表照旧一行都读不到。
  assert.deepEqual(rows.flat(), ['0']);

  const service = query({ role: PROBE_ROLE, sql: "begin;\nset local app.service = 'on';\nselect count(*) from public.manus_audit;\ncommit;" });
  assert.deepEqual(service.flat(), ['1']);
});

test('a session that names no role at all falls back to the contract default, not to everything', { skip }, () => {
  // `supabase-js` 拿 anon key 直连、JWT 里没有 `app_role` 时走的就是这一档。
  const rows = query({ role: PROBE_ROLE, sql: 'select distinct entity from public.manus_records order by 1;' });
  assert.deepEqual(rows.flat(), ['Order'], 'the default role is `chef`, which reads Order and nothing else');
});

test('every table the adapter creates has row level security enabled and forced', { skip }, () => {
  const rows = query({
    sql: "select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c "
      + "join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relkind='r' order by 1;",
  });
  const unprotected = rows.filter(([, enabled, forced]) => enabled !== 't' || forced !== 't');
  assert.deepEqual(unprotected, [], 'a table without `force row level security` is one its owner walks straight through');
  assert.equal(rows.length, compiled.tables.length);
});

// ---------------------------------------------------------------------------------------
// 两份实现说的是不是同一件事

test('the compiled tenant identity matches the one the server computes', { skip }, async () => {
  const { tenantIdentity } = await import(path.join(SUPABASE_DOMAIN, 'rls-session.ts'));
  const samples = ['north', 'demo-tenant-north', '北方分店', 'Wakala AlNil', '  spaced name  ', 'a.b-c_d', ''];
  const values = samples.map(sample => `(${JSON.stringify(sample).replaceAll("'", "''").replace(/^"|"$/gu, "'")})`);
  const rows = query({
    sql: `select coalesce(public.manus_tenant_identity(v), '<null>') from (values ${values.join(',')}) as t(v);`,
  });
  const fromDatabase = rows.flat();
  const fromServer = samples.map(sample => tenantIdentity(sample) ?? '<null>');
  assert.deepEqual(fromDatabase, fromServer,
    'the row half is stamped by the server and the actor half may arrive raw from a JWT: '
    + 'two spellings of the same tenant is a tenant that reads nothing');
});

test('the compiler resolves a grant the same way the running adapter does', async () => {
  const actorSubject = await import(path.join(SQLITE_DOMAIN, 'actor-subject.ts'));
  // 同一张用例表喂两边。`.mjs` 不能 import `.ts`,所以编译器里有一份重打的
  // `roleEntityGrant` / `scopedPermissionValue` —— 漂移由这张表挡住。
  const cases = [
    [{ entities: { Order: { read: true } } }, 'Order', 'read'],
    [{ entities: { Order: { read: true } } }, 'Order', 'update'],
    [{ entities: { Order: { read: true } } }, 'Staff', 'read'],
    [{ access: '*' }, 'Order', 'delete'],
    [{ access: '*', entities: { Order: { scope: 'own' } } }, 'Order', 'read'],
    [{ access: '*', entities: { Order: { scope: 'own' } } }, 'Order', 'create'],
    [{ entities: { Order: { read: true, scope: 'own' } } }, 'Order', 'read'],
    [{ entities: { Order: { read: true, scope: 'own', ownerField: 'assignee' } } }, 'Order', 'read'],
    [{ entities: { Order: { read: true, scope: 'tenant' } } }, 'Order', 'read'],
    [{ entities: { Order: { read: 'record.branch == user.tenantId', scope: 'own' } } }, 'Order', 'read'],
    [{ entities: { Order: { read: 'record.branch == user.tenantId', scope: 'tenant' } } }, 'Order', 'read'],
    [{ entities: { Order: { create: true, scope: 'own' } } }, 'Order', 'create'],
    [{ entities: { Order: { read: 'record.client == user.subjectId' } } }, 'Order', 'read'],
  ];
  for (const [definition, entity, permission] of cases) {
    assert.deepEqual(
      compilerRoleEntityGrant(definition, entity, permission),
      actorSubject.roleEntityGrant(definition, entity, permission),
      `roleEntityGrant drifted on ${JSON.stringify(definition)} ${entity}.${permission}`,
    );
  }
  for (const [definition, entity, permission] of cases) {
    const policy = definition.entities?.[entity];
    if (!policy) continue;
    assert.deepEqual(
      compilerScopedPermissionValue(policy, permission),
      actorSubject.scopedPermissionValue(policy, permission),
      `scopedPermissionValue drifted on ${JSON.stringify(policy)} ${permission}`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// 编译器本身

test('a grant nobody can translate withholds the policy instead of widening it', () => {
  const notes = [];
  assert.equal(grantPredicate('record.owner ~= someFunction(user)', notes), null);
  assert.equal(grantPredicate(false), null);
  assert.equal(grantPredicate(undefined), null);
  assert.equal(grantPredicate(true), 'true');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /policy withheld/u);

  // 一条翻不动的合取子句要把**整条**策略拒掉。留下另一半等于把一条收窄写成一条放开。
  const partial = [];
  assert.equal(grantPredicate('record.a == user.id && record.b ~= x', partial), null);
});

test('a contract that grants a role nothing compiles to no policy for it, which is a refusal', () => {
  const { policies } = compileEntityPolicies(PLAN);
  const chef = policies.filter(policy => policy.role === 'chef');
  assert.deepEqual(chef.map(policy => `${policy.entity}.${policy.command}`), ['Order.select']);
  const staffForChef = policies.filter(policy => policy.role === 'chef' && policy.entity === 'Staff');
  assert.deepEqual(staffForChef, []);
});

test('every table the adapter declares reaches the compiled schema', () => {
  // 少一张表 = 那张表在 Postgres 上不存在,或者存在而没有 RLS。两种都不会在别处报错。
  const declared = new Set();
  const domainFiles = [
    ...readFileSync(path.join(SQLITE_DOMAIN, '../db.ts'), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/giu),
  ].map(match => match[1]);
  for (const name of domainFiles) declared.add(name);
  const schema = extractSqliteSchema(path.join(SQLITE_DOMAIN, '..'));
  for (const name of declared) {
    assert.ok(schema.tables.some(table => table.name === name), `${name} was not extracted`);
  }
  for (const table of schema.tables) {
    assert.match(compiled.sql, new RegExp(`create table if not exists public\\.${table.name}\\b`, 'u'));
    assert.match(compiled.sql, new RegExp(`alter table public\\.${table.name} enable row level security;`, 'u'));
    assert.match(compiled.sql, new RegExp(`alter table public\\.${table.name} force row level security;`, 'u'));
  }
  // SQLite 的类型词一个都不该留在 Postgres 的 DDL 里。
  assert.ok(!/\bAUTOINCREMENT\b/u.test(compiled.sql), 'AUTOINCREMENT is not Postgres');
  assert.ok(!compiled.sql.includes('${'), 'an unresolved template default would be a syntax error on the real database');
});

test('the readable digest names each role, entity and verb a human can check', () => {
  assert.match(compiled.markdown, /\| `chef` \| `Order` \| 全部行 \| — \| — \| — \|/u);
  assert.match(compiled.markdown, /\| `manager` \| `Staff` \| 全部行 \| 全部行 \| 全部行 \| 全部行 \|/u);
  assert.match(compiled.markdown, /auditor.*Staff.*name/u);
  assert.match(compiled.markdown, /annotator.*Order.*note/u);
});

test('a contract whose default role is the star role says so out loud', () => {
  const risky = { ...PLAN, authorization: { ...PLAN.authorization, defaultRole: 'manager' } };
  const output = compileRlsPolicies({ plan: risky });
  assert.ok(
    output.notes.some(note => note.includes('access: "*"')),
    'an anon PostgREST request would compile to full access and nothing else would report it',
  );
});
