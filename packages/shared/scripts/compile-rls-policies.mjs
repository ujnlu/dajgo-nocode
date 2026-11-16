// The contract's authorization, compiled into Postgres row level security.
//
// 「完整 RLS」在这份实现里是 **两端都拦**,不是「把授权搬去库里、服务端不管了」:
//
//  - 服务端照旧走 `repository.ts`。审批、状态机、审计、`_ownerId` / `_tenantId` 的盖章、
//    字段级投影都在那儿,而它们里的大部分是 SQL 表达不出来的(一次审批要读三张表、写两张表,
//    并且顺序有意义)。
//  - 同一份契约在这里被编译成策略,连接时由适配器 `SET LOCAL app.user_id / app.role /
//    app.tenant_id`,于是库自己再拦一遍。服务端有 bug、或者有人拿 `supabase-js` 直连,
//    拦的是同一套规则。
//
// 被替换掉的是 `compile-database-provider.mjs` 里那段手写 SQL:它只有
// `owner_id = auth.uid()` 四条策略,和契约里的角色、租户、字段级授权毫无关系 —— 一个
// 「厨师只读菜单和订单」的契约在那段 SQL 下,厨师拿 anon key 直连能读完员工表。
//
// 判据的来源不是这份文件的想象,是 `ProviderAdapters/local-sqlite/server/manus-domain/`
// 里真的在跑的那套:`actor-subject.ts` 的 `roleEntityGrant` / `scopedPermissionValue` /
// `scopedGrantAllows` / `recordPermissionExpressionMatches` / `demoTenantIdentity`,以及
// `repository.ts` 的 `readableFieldsFor` / `writableFieldsFor`。每一条翻译规则下面都注了
// 它对应的是那边的哪一段;两边说的不是同一件事的时候,是这里错,不是那边错。

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const DEFAULT_ADAPTER_SERVER_ROOT = path.resolve(
  fileURLToPath(new URL('../ProviderAdapters/local-sqlite/server', import.meta.url)),
);

const VERBS = [
  { grant: 'read', command: 'select' },
  { grant: 'create', command: 'insert' },
  { grant: 'update', command: 'update' },
  { grant: 'delete', command: 'delete' },
];

// 领域行那张表。平台表是服务端的账本,客户端一行都不该看见 —— 见 `platformTablePoliciesSql`。
export const DOMAIN_TABLE = 'manus_records';

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// ---------------------------------------------------------------------------------------
// 平台表的 DDL:从适配器源码里抽,不手抄。
//
// 手抄一份 30 张表的 Postgres DDL,等于给这套东西加了第二份 schema,而两份 schema 只会在
// 第 31 张表被加进 SQLite 那一侧的时候分岔 —— 那时没有任何门会开口。所以这里读
// `server/manus-domain/*.ts` 与 `server/db.ts` 里真的在执行的 `CREATE TABLE IF NOT EXISTS`,
// 就地翻成 Postgres。少一张表就等于那张表上没有 RLS,所以 `compileRlsPolicies` 把抽到的
// 表名也一并交出来,测试拿它和源码里的 `CREATE TABLE` 对数。

// 这个目录里有一份**不是给本地库执行**的 DDL:`mysql-schema.ts` 是 MySQL 目标的建表目录,
// 由那一侧的 `db:push` 用,本地 SQLite 运行时一句都不跑。它和这里其余文件长得一样(同样是
// `CREATE TABLE IF NOT EXISTS manus_…`),所以按目录扫会把 MySQL 方言当成本地 schema 抽进来,
// 翻成 Postgres 时逐字带过去 —— 实测整份 SQL 在 `psql` 上语法错,一条策略都装不上。
// 判据是「本地运行时执行不执行它」,不是「文件名像不像」:这个目录里只有它一个是别的目标的目录。
const NOT_EXECUTED_LOCALLY = new Set(['mysql-schema.ts']);

function sourceFilesOf(serverRoot) {
  const domainRoot = path.join(serverRoot, 'manus-domain');
  const files = readdirSync(domainRoot)
    .filter(name => name.endsWith('.ts') && !NOT_EXECUTED_LOCALLY.has(name))
    .sort()
    .map(name => path.join(domainRoot, name));
  files.push(path.join(serverRoot, 'db.ts'));
  return files;
}

// `INTEGER NOT NULL DEFAULT ${MAX_ATTEMPTS}` —— 7 处,全是同一个文件里的数字常量。
// 解析不出来时**不静默**:留着 `${…}` 会让整段 SQL 在真库上语法错,所以这里抛。
function resolveInterpolations(fragment, source, file) {
  return fragment.replaceAll(/\$\{([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?\}/gu, (whole, root, key) => {
    if (key === undefined) {
      const match = new RegExp(`\\bconst\\s+${root}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\b`, 'u').exec(source);
      if (match) return match[1];
    } else {
      const object = new RegExp(`\\bconst\\s+${root}\\s*(?::[^=]*)?=\\s*\\{([\\s\\S]*?)\\}`, 'u').exec(source);
      const match = object && new RegExp(`\\b${key}\\s*:\\s*(-?\\d+(?:\\.\\d+)?)\\b`, 'u').exec(object[1]);
      if (match) return match[1];
    }
    throw new Error(`RLS_SCHEMA_UNRESOLVED_DEFAULT: ${whole} in ${path.basename(file)}`);
  });
}

// 括号配平地截一条语句 —— 不能截到第一个 `;`。
// `CREATE TABLE IF NOT EXISTS manus_health_probe (…)');` 在源码里是一句 `exec('…')`,
// 按分号截会把 `')` 一起收进来,那张表于是在真库上建不出来。
function balancedTail(source, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const character = source[index];
    if (character === '(') depth += 1;
    else if (character === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

/**
 * 去掉 JS/TS 的行注释与块注释,保留字符串与模板字面量里的内容(DDL 就住在那里面)。
 * 逐字符走一遍而不是用正则:一句 `// … 'x' …` 里的引号会让正则以为字符串开始了。
 */
function stripSourceComments(source) {
  let out = '';
  let quote = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (quote) {
      out += char;
      if (char === '\\') { out += next ?? ''; index += 1; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; out += char; continue; }
    if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
      out += '\n';
      continue;
    }
    if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      // 行数不变,后面的报错位置才对得上。
      out += (end < 0 ? source.slice(index) : source.slice(index, end + 2)).replaceAll(/[^\n]/gu, ' ');
      index = end < 0 ? source.length : end + 1;
      continue;
    }
    out += char;
  }
  return out;
}

export function extractSqliteSchema(serverRoot = DEFAULT_ADAPTER_SERVER_ROOT) {
  const tables = new Map();
  const indexes = new Map();
  for (const file of sourceFilesOf(serverRoot)) {
    let source;
    try { source = readFileSync(file, 'utf8'); } catch { continue; }
    // 注释先剔掉。这段扫的是「源码里真的在执行的 DDL」,而一句谈论 DDL 的注释长得和 DDL 一样 ——
    // 实测:`database.ts` 里一句解释「`manus_audit` 没有 rowid 列(webhook 首次扫描即报 Unknown
    // column)」被抽成了一张叫 `manus_` 的表,表体是那半句中文,整份 SQL 在 psql 上语法错、
    // 一条策略都装不上。注释不执行,所以它不该进 schema。
    source = stripSourceComments(source);
    const head = /CREATE\s+(TABLE|UNIQUE\s+INDEX|INDEX)\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_]\w*)/giu;
    let match;
    while ((match = head.exec(source)) !== null) {
      const kind = match[1].replaceAll(/\s+/gu, ' ').toUpperCase();
      const name = match[2];
      const open = source.indexOf('(', head.lastIndex);
      if (open < 0) continue;
      const close = balancedTail(source, open);
      if (close < 0) continue;
      if (kind === 'TABLE') {
        if (tables.has(name)) continue;
        tables.set(name, {
          name,
          source: path.basename(file),
          body: resolveInterpolations(source.slice(open + 1, close), source, file),
        });
        continue;
      }
      // 索引:`ON tbl(cols)` 之后还可能跟一个 `WHERE …`(部分唯一索引,两处)。
      const onMatch = /\bON\s+([A-Za-z_]\w*)\s*\(/iu.exec(source.slice(match.index, close + 1));
      if (!onMatch) continue;
      let tail = '';
      const rest = source.slice(close + 1);
      const where = /^\s*WHERE\s+([^;`'"]+?)\s*(?=[;`'")])/u.exec(rest);
      if (where) tail = ` where ${where[1].trim()}`;
      if (indexes.has(name)) continue;
      indexes.set(name, {
        name,
        unique: kind.startsWith('UNIQUE'),
        table: onMatch[1],
        columns: source.slice(match.index + onMatch.index + onMatch[0].length, close),
        where: tail,
      });
    }
  }
  return { tables: [...tables.values()], indexes: [...indexes.values()] };
}

// SQLite 的列类型翻成 Postgres 的。引号里的东西一个字都不碰 —— `DEFAULT '[]'`、
// `DEFAULT '{}'`、`DEFAULT 'pending'` 全是字符串字面量,替换到里面去会静默改掉默认值。
function translateOutsideStrings(fragment, translate) {
  return fragment
    .split(/('(?:[^']|'')*')/u)
    .map((part, index) => (index % 2 === 1 ? part : translate(part)))
    .join('');
}

const TYPE_MAP = [
  // 一行到底的自增主键。SQLite 写 `INTEGER PRIMARY KEY AUTOINCREMENT`,Postgres 没有这个词。
  [/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/giu, 'bigint generated by default as identity primary key'],
  [/\bINTEGER\b/gu, 'bigint'],
  [/\bTEXT\b/gu, 'text'],
  [/\bBLOB\b/gu, 'bytea'],
  [/\bREAL\b/gu, 'double precision'],
];

export function postgresTableSql(table) {
  const body = translateOutsideStrings(table.body, part => {
    let text = part;
    for (const [pattern, replacement] of TYPE_MAP) text = text.replace(pattern, replacement);
    return text;
  });
  // `manus_records.data` **留在 text**,不改成 jsonb。
  //
  // 试过改:jsonb 让策略写起来干净,但 `pg` 会把它解析成 JS 对象,而 `repository.ts` 里
  // 220 多处读的是 `JSON.parse(row.data)` —— 要么改那 220 处,要么在驱动里关掉 3802 的
  // type parser,而驱动是 `sql-bridge.ts` / `sql-worker.mjs`,是另一条车道的文件。
  // 一个跨文件的隐式约定(「这张表的这一列必须配一个 type parser」)只会在有人换驱动的
  // 那天被发现。所以策略里逐行 `data::jsonb`,而客户端从 `manus_records_readable` 视图
  // 读到的是真正的 jsonb —— 代价是每行一次解析,收益是这份 SQL 对驱动零假设。
  return `create table if not exists public.${table.name} (${body.replace(/\s+$/u, '')}\n);`;
}

export function postgresIndexSql(index) {
  return `create ${index.unique ? 'unique ' : ''}index if not exists ${index.name}\n  on public.${index.table} (${index.columns.trim().replaceAll(/\s+/gu, ' ')})${index.where};`;
}

// ---------------------------------------------------------------------------------------
// 契约 → 策略谓词。
//
// 授权值的形状与 `actor-subject.ts` 的 `roleEntityGrant` 交出来的一模一样:
// `true` / `false` / 一句表达式。表达式的文法是 `||` 分隔的析取,每个析取是 `&&` 分隔的
// 合取,子句是 `record.<字段> == user.id | user.subjectId | user.tenantId | "字面量"`,
// 外加 `scopedPermissionValue` 由 `scope: "tenant"` 折进去的裸词 `tenant`。

const CURRENT_ROLE = 'public.manus_current_role()';
const CURRENT_USER_ID = 'public.manus_current_user_id()';
const CURRENT_TENANT = 'public.manus_current_tenant_id()';
const CURRENT_SUBJECT = 'public.manus_current_subject_id()';
const CURRENT_SUBJECT_IDENTITY = 'public.manus_current_subject_identity()';

const CLAUSE = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*==\s*(user\.subjectId|user\.tenantId|user\.id|"([^"]*)"|'([^']*)'|(true|false|null|-?\d+(?:\.\d+)?))$/u;

// 一列的值,按 `recordPermissionExpressionMatches` 的读法:`ownerId` / `tenantId` 先读盖上去
// 的那一列,读不到再读 `data` 里同名的键。
const DATA_JSON = '(data::jsonb)';

function columnValue(field) {
  if (field === 'ownerId') return `coalesce(owner_id, ${DATA_JSON}->>'ownerId')`;
  if (field === 'tenantId') return `coalesce(tenant_id, ${DATA_JSON}->>'tenantId')`;
  return `${DATA_JSON}->>${sqlText(field)}`;
}

function literalPredicate(field, literal) {
  const value = columnValue(field);
  if (literal === 'null') return `(${DATA_JSON}->${sqlText(field)} is null or ${DATA_JSON}->${sqlText(field)} = 'null'::jsonb)`;
  if (literal === 'true' || literal === 'false') return `${value} = ${sqlText(literal)}`;
  // 数字那一侧照 `recordPermissionExpressionMatches` 的分支走:存的是 JSON 数字就按数值比,
  // 存的是字符串就按字符串比。`5` 和 `5.0` 在字符串上不相等,而在契约里它们是同一个值。
  return `(case when jsonb_typeof(${DATA_JSON}->${sqlText(field)}) = 'number'`
    + ` then (${value})::numeric = ${literal}`
    + ` else ${value} = ${sqlText(literal)} end)`;
}

function clausePredicate(clause, notes) {
  const match = CLAUSE.exec(clause.trim());
  if (!match) {
    // 翻不动的子句只能拒绝整条策略。「翻不动就放行」会把一条收窄写成一条放开,而这是
    // 这份文件唯一不能犯的错。
    notes.push(`untranslatable clause, policy withheld: ${clause.trim()}`);
    return null;
  }
  const field = match[1];
  if (match[2] === 'user.id') return `${columnValue(field)} = ${CURRENT_USER_ID}`;
  if (match[2] === 'user.subjectId') {
    // 两个引用都认 —— 关系列上存的可能是目标行的 id,也可能是它的 primaryField 值。
    // `recordPermissionExpressionMatches` 就是两个都比的。
    return `((${CURRENT_SUBJECT} is not null and ${columnValue(field)} = ${CURRENT_SUBJECT})`
      + ` or (${CURRENT_SUBJECT_IDENTITY} is not null and ${columnValue(field)} = ${CURRENT_SUBJECT_IDENTITY}))`;
  }
  if (match[2] === 'user.tenantId') {
    return `(${CURRENT_TENANT} is not null and (`
      + `public.manus_tenant_identity(${columnValue(field)}) = public.manus_tenant_identity(${CURRENT_TENANT})`
      + ` or public.manus_tenant_identity(tenant_id) = public.manus_tenant_identity(${CURRENT_TENANT})))`;
  }
  if (match[5] !== undefined) return literalPredicate(field, match[5]);
  return `${columnValue(field)} = ${sqlText(match[3] ?? match[4])}`;
}

const OWNER_PREDICATE = `(owner_id is not null and owner_id = ${CURRENT_USER_ID})`;
const TENANT_PREDICATE =
  `(tenant_id is not null and public.manus_tenant_identity(tenant_id)`
  + ` = public.manus_tenant_identity(${CURRENT_TENANT}))`;

/**
 * 一个授权值翻成一句 SQL 谓词,`null` = 这条策略不发(默认拒绝)。
 *
 * 逐条对着 `scopedGrantAllows` 走:
 *  - 裸词 `owner` / `tenant` 比的是盖上去的 `owner_id` / `tenant_id`;
 *  - `owner` / `tenant` 与表达式用 `&&` 连起来时,每一部分都要成立(两条收窄就是两条收窄);
 *  - 单独一条 `record.… == user.id` 的表达式,额外接受「这一行是我建的」—— 那边的
 *    `_ownerId` 回退,一字不差地在这里也有,否则同一条契约在服务端读得到、在库里读不到。
 */
export function grantPredicate(value, notes = []) {
  if (value === true) return 'true';
  if (typeof value !== 'string' || value.trim() === '') return null;
  const trimmed = value.trim();
  const parts = trimmed.split(/\s*&&\s*/u).map(part => part.trim()).filter(part => part !== '');
  if (parts.length > 1 && parts.some(part => part === 'owner' || part === 'tenant')) {
    const predicates = parts.map(part => grantPredicate(part, notes));
    if (predicates.some(predicate => predicate === null)) return null;
    return `(${predicates.join(' and ')})`;
  }
  if (trimmed.startsWith('record.')) {
    const disjunctions = trimmed.split(/\s*\|\|\s*/u);
    const compiled = [];
    for (const disjunction of disjunctions) {
      const clauses = disjunction.split(/\s*&&\s*/u).map(clause => clausePredicate(clause, notes));
      if (clauses.some(clause => clause === null)) return null;
      compiled.push(clauses.length === 1 ? clauses[0] : `(${clauses.join(' and ')})`);
    }
    const expression = compiled.length === 1 ? compiled[0] : `(${compiled.join(' or ')})`;
    if (!trimmed.includes('&&') && trimmed.includes('user.id')) {
      return `(${expression} or ${OWNER_PREDICATE})`;
    }
    return expression;
  }
  if (trimmed === 'tenant' || trimmed.includes('tenant')) return TENANT_PREDICATE;
  if (trimmed === 'owner' || trimmed.includes('owner')) return OWNER_PREDICATE;
  notes.push(`untranslatable grant, policy withheld: ${trimmed}`);
  return null;
}

// `actor-subject.ts` 的 `scopeClause` / `scopedPermissionValue` / `roleEntityGrant`,
// 重打一遍 —— `.mjs` 不能 import `.ts`。漂移由 `adapter-supabase-rls.test.mjs` 里那张
// 「同一张用例表喂两边」的表挡住,和 `ownIdentifierField` 是同一种安排。
function scopeClause(entityPolicy) {
  if (entityPolicy.scope === 'tenant') return 'tenant';
  if (entityPolicy.scope !== 'own') return null;
  const declared = entityPolicy.ownerField;
  const field = typeof declared === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(declared.trim())
    ? declared.trim()
    : 'ownerId';
  return `record.${field} == user.id`;
}

export function scopedPermissionValue(entityPolicy, permission) {
  const value = entityPolicy[permission] ?? false;
  if (permission === 'create') return value;
  const clause = scopeClause(entityPolicy);
  if (clause === null) return value;
  if (value === true) return clause;
  if (typeof value !== 'string' || value.trim() === '') return value;
  if (clause === 'tenant') return value.includes('tenant') ? value : `${value} && tenant`;
  return value.split(/\s*&&\s*/u).some(part => part.trim() === clause) ? value : `${value} && ${clause}`;
}

export function roleEntityGrant(role, entity, permission) {
  const entities = role?.entities;
  const entityPolicy = entities && typeof entities === 'object' ? entities[entity] : undefined;
  const declared = entityPolicy && typeof entityPolicy === 'object' ? entityPolicy : undefined;
  if (role?.access === '*') {
    if (!declared || scopeClause(declared) === null || permission === 'create') return true;
    return scopedPermissionValue({ ...declared, [permission]: true }, permission);
  }
  if (!declared) return false;
  return scopedPermissionValue(declared, permission);
}

// `repository.ts` 的 `readableFieldsFor` / `writableFieldsFor`,同样重打一遍。
// 契约里的键是 `readFields` 与 `updateFields`(不是 `readableFields`/`updatableFields`)。
function entityFieldList(role, entity, key) {
  if (role?.access === '*') return true;
  const entities = role?.entities;
  if (!entities || typeof entities !== 'object') return true;
  const entityPolicy = entities[entity];
  if (!entityPolicy || typeof entityPolicy !== 'object') return true;
  const declared = entityPolicy[key];
  if (!Array.isArray(declared)) return true;
  return declared.filter(name => typeof name === 'string' && name.length > 0);
}

// Postgres 的标识符上限是 63 字节。中文角色名、或者一个长实体名,都能顶破它 —— 顶破之后
// Postgres **不报错**,它默默截断,于是两条不同的策略同名,后一条 `create policy` 报 42710,
// 整份 SQL 停在那里。所以超长或非 ASCII 时换成带摘要的名字。
export function policyName(role, entity, verb) {
  const slug = value => String(value).replace(/[^A-Za-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').toLowerCase();
  const plain = `mr_${slug(role)}_${slug(entity)}_${verb}`;
  if (plain.length <= 63 && /^mr_[a-z0-9_]+$/u.test(plain)) return plain;
  const digest = createHash('sha256').update(`${role} ${entity} ${verb}`).digest('hex').slice(0, 10);
  return `mr_${digest}_${verb}`;
}

export function compileEntityPolicies(plan) {
  const notes = [];
  const entities = (plan?.entities ?? []).map(entity => entity.name).filter(name => typeof name === 'string');
  const roles = (plan?.policies ?? []).filter(policy => policy?.kind === 'role');
  const rows = [];
  for (const role of roles) {
    const definition = role.definition ?? {};
    for (const entity of entities) {
      for (const { grant, command } of VERBS) {
        const value = roleEntityGrant(definition, entity, grant);
        const local = [];
        const predicate = grantPredicate(value, local);
        for (const note of local) notes.push(`${role.id}/${entity}/${grant}: ${note}`);
        if (predicate === null) continue;
        rows.push({
          role: role.id,
          entity,
          grant,
          command,
          predicate,
          name: policyName(role.id, entity, command),
        });
      }
    }
  }
  return { policies: rows, notes };
}

export function compileFieldProjections(plan) {
  const roles = (plan?.policies ?? []).filter(policy => policy?.kind === 'role');
  const readable = [];
  const writable = [];
  for (const entity of plan?.entities ?? []) {
    const declared = (entity.fields ?? []).map(field => field.name).filter(name => typeof name === 'string');
    for (const role of roles) {
      const definition = role.definition ?? {};
      const read = entityFieldList(definition, entity.name, 'readFields');
      if (read !== true) {
        const allowed = new Set(read);
        const hidden = declared.filter(name => !allowed.has(name));
        if (hidden.length > 0) readable.push({ role: role.id, entity: entity.name, hidden, allowed: [...allowed] });
      }
      const write = entityFieldList(definition, entity.name, 'updateFields');
      if (write !== true) {
        const allowed = new Set(write);
        const frozen = declared.filter(name => !allowed.has(name));
        if (frozen.length > 0) writable.push({ role: role.id, entity: entity.name, frozen, allowed: [...allowed] });
      }
    }
  }
  return { readable, writable };
}

// ---------------------------------------------------------------------------------------
// 会话读数。
//
// 两个来源,一份答案:
//  - 服务端适配器直连,每个事务开头 `SET LOCAL app.user_id / app.role / app.tenant_id`;
//  - `supabase-js` 走 PostgREST,身份在 JWT 的 claims 里(`request.jwt.claims`)。
// 客户端**设不了** `app.*` 这些 GUC(PostgREST 只写 `request.*`),所以「这是不是服务端的
// 连接」这件事本身也是可信的 —— `manus_is_service()` 就靠它。

function sessionFunctionsSql(defaultRole) {
  return `-- 一个会话值:先看服务端 SET LOCAL 的 GUC,再看 JWT claim。
create or replace function public.manus_session_text(p_guc text, p_claim text)
returns text language plpgsql stable as $manus$
declare v text; c text;
begin
  v := nullif(current_setting(p_guc, true), '');
  if v is not null then return v; end if;
  begin
    c := current_setting('request.jwt.claims', true);
  exception when others then
    c := null;
  end;
  if c is null or c = '' then return null; end if;
  begin
    return nullif(c::jsonb ->> p_claim, '');
  exception when others then
    return null;
  end;
end $manus$;

create or replace function public.manus_current_role() returns text language sql stable as $manus$
  select coalesce(public.manus_session_text('app.role', 'app_role'), ${sqlText(defaultRole)})
$manus$;

create or replace function public.manus_current_user_id() returns text language sql stable as $manus$
  select public.manus_session_text('app.user_id', 'sub')
$manus$;

create or replace function public.manus_current_tenant_id() returns text language sql stable as $manus$
  select public.manus_session_text('app.tenant_id', 'app_tenant_id')
$manus$;

create or replace function public.manus_current_subject_id() returns text language sql stable as $manus$
  select public.manus_session_text('app.subject_id', 'app_subject_id')
$manus$;

create or replace function public.manus_current_subject_identity() returns text language sql stable as $manus$
  select public.manus_session_text('app.subject_identity', 'app_subject_identity')
$manus$;

-- 迁移、播种、保留期清扫这类没有「谁在操作」的事务。只有直连的服务端设得上这个 GUC ——
-- PostgREST 只写 \`request.*\`,所以一个 \`supabase-js\` 客户端无论带什么 JWT 都进不来。
create or replace function public.manus_is_service() returns boolean language sql stable as $manus$
  select coalesce(current_setting('app.service', true), '') = 'on'
$manus$;

-- \`demoTenantIdentity\` 的 SQL 版,和 \`actor-subject.ts\` 里那一份是同一个算法(FNV-1a
-- 32 位,base36)。存在的理由:行上的 \`tenant_id\` 已经被服务端归一化成 \`demo-tenant-<hash>\`,
-- 而一个 JWT 里带过来的租户可能还是原始的名字(一家旅行社的阿拉伯文全称)。裸比较在那种产品上
-- 让整个租户一行都读不到 —— 服务端那一侧为这件事修过一次,库这一侧不能再犯一遍。
create or replace function public.manus_tenant_identity(p_value text)
returns text language plpgsql immutable as $manus$
declare v text; h bigint := 2166136261; i int; digits text := ''; n bigint;
begin
  if p_value is null then return null; end if;
  v := btrim(p_value);
  if v = '' then return null; end if;
  if v ~ '^[A-Za-z0-9._-]+$' then return v; end if;
  for i in 1..length(v) loop
    h := h # ascii(substr(v, i, 1));
    h := (h * 16777619) & 4294967295;
  end loop;
  n := h;
  if n = 0 then return 'demo-tenant-0'; end if;
  while n > 0 loop
    digits := substr('0123456789abcdefghijklmnopqrstuvwxyz', (n % 36)::int + 1, 1) || digits;
    n := n / 36;
  end loop;
  return 'demo-tenant-' || digits;
end $manus$;`;
}

function rolesPreambleSql() {
  return `-- Supabase 上这三个角色已经存在;裸 Postgres(本地那个容器、自建实例)上没有,
-- 而少了它们下面每一条 grant 都会失败。所以建之前先问。
do $manus$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  -- 服务端 \`DATABASE_URL\` 应该连的那个角色。
  --
  -- **不能是 superuser,也不能是这些表的 owner** —— Postgres 对这两者直接跳过所有策略,
  -- 于是「库再拦一遍」变成一句空话,而没有任何东西会报错。\`force row level security\`
  -- 解决 owner 那一半,superuser 那一半只能由部署方不去用它。
  if not exists (select 1 from pg_roles where rolname = 'manus_server') then create role manus_server nologin noinherit; end if;
end $manus$;`;
}

function tablePrivilegesSql(tableNames) {
  const lines = ['grant usage on schema public to anon, authenticated, service_role, manus_server;'];
  for (const name of tableNames) {
    lines.push(`grant select, insert, update, delete on public.${name} to service_role, manus_server;`);
  }
  // 客户端只拿到领域表。平台表(审计、凭据、webhook 密钥、配额)一个 grant 都不给 ——
  // 就算策略写错了,`supabase-js` 也 select 不出来。
  lines.push(`grant select, insert, update, delete on public.${DOMAIN_TABLE} to anon, authenticated;`);
  return lines.join('\n');
}

function enableRlsSql(tableNames) {
  return tableNames
    .map(name => `alter table public.${name} enable row level security;\nalter table public.${name} force row level security;`)
    .join('\n');
}

// 平台表:只有服务端会话进得来。一条策略,不是四条 —— 「客户端一行都不该看见」是一句话,
// 拆成四条只会让人以为其中某一条是可以放宽的。
function platformTablePoliciesSql(tableNames) {
  return tableNames
    .filter(name => name !== DOMAIN_TABLE)
    .map(name => `drop policy if exists ${name}_service on public.${name};
create policy ${name}_service on public.${name}
  as permissive for all to public
  using (public.manus_is_service()) with check (public.manus_is_service());`)
    .join('\n');
}

function domainPoliciesSql(compiled) {
  const lines = [`drop policy if exists ${DOMAIN_TABLE}_service on public.${DOMAIN_TABLE};
-- 迁移与播种。这条不是「服务端的后门」:领域请求上适配器写的是 \`app.role = <契约角色>\`,
-- \`app.service\` 只在没有操作者的事务里打开(见适配器的 \`withServiceSession\`)。
create policy ${DOMAIN_TABLE}_service on public.${DOMAIN_TABLE}
  as permissive for all to public
  using (public.manus_is_service()) with check (public.manus_is_service());`];

  // 新建时盖的那两列必须和会话说的是同一个人 —— 否则一个 `supabase-js` 客户端可以直接
  // 插一行 `owner_id = '别人'`,把一条记录塞进别人的名下。服务端那一侧由
  // `resolveCreateAuthority` 盖章,这里是同一条规则的库侧。
  //
  // **只用在 insert 上。** update 曾经也带着它,而那是错的:一个「谁的单子都能改」的角色
  // (`update: true`,没有 scope)去改别人的行时,新行的 `owner_id` 当然不是他 —— 于是
  // 一条契约明明授了的写被库拒掉,报的还是 `row-level security policy`,读起来像授权配错。
  // update 上真正要防的是「把行改出自己的范围」,那有两半:留在范围里由下面的 `with check`
  // 复用同一个谓词管;`owner_id` / `tenant_id` 本身被改写,`with check` 看不见旧值,由
  // `manus_records_field_narrowing` 那个 before update 触发器管。
  const stamp = `(owner_id is null or owner_id = ${CURRENT_USER_ID})`
    + ` and (${CURRENT_TENANT} is null or tenant_id is null`
    + ` or public.manus_tenant_identity(tenant_id) = public.manus_tenant_identity(${CURRENT_TENANT}))`;

  for (const policy of compiled.policies) {
    const gate = `${CURRENT_ROLE} = ${sqlText(policy.role)} and entity = ${sqlText(policy.entity)}`;
    const head = `drop policy if exists ${policy.name} on public.${DOMAIN_TABLE};\ncreate policy ${policy.name} on public.${DOMAIN_TABLE}\n  as permissive for ${policy.command} to public`;
    if (policy.command === 'insert') {
      lines.push(`${head}\n  with check (${gate} and ${stamp});`);
      continue;
    }
    if (policy.command === 'update') {
      // `using` 决定哪些行改得动,`with check` 决定改完还站不站在原地 —— 少了后一半,
      // 一个只能改自己那一行的人可以把 `owner_id` 改成别人,一次性把行送出自己的范围。
      lines.push(`${head}\n  using (${gate} and (${policy.predicate}))\n  with check (${gate} and (${policy.predicate}));`);
      continue;
    }
    lines.push(`${head}\n  using (${gate} and (${policy.predicate}));`);
  }
  if (compiled.policies.length === 0) {
    lines.push('-- 这份契约没有任何角色被授予任何实体的任何动词。默认拒绝,所以这里没有策略。');
  }
  return lines.join('\n\n');
}

// 字段级读:RLS 是行级的。Postgres 有列级 `GRANT`,但领域字段全在一个 `jsonb` 里,不是列。
// 所以读侧用一个**裁剪函数 + 视图**表达 —— 视图 `security_invoker`,底下那张表的策略照旧
// 对调用者生效,视图只多做一件事:把这个角色读不到的键从 `data` 里删掉。
function readProjectionSql(readable) {
  const branches = readable
    .map(entry => `    when ${CURRENT_ROLE} = ${sqlText(entry.role)} and p_entity = ${sqlText(entry.entity)}`
      + `\n      then p_data - array[${entry.hidden.map(sqlText).join(', ')}]::text[]`)
    .join('\n');
  return `create or replace function public.manus_readable_data(p_entity text, p_data jsonb)
returns jsonb language sql stable as $manus$
  select case
${branches === '' ? '    when false then p_data' : branches}
    else p_data
  end
$manus$;

drop view if exists public.manus_records_readable;
create view public.manus_records_readable with (security_invoker = true) as
  select entity, id, owner_id, tenant_id, version,
         public.manus_readable_data(entity, data::jsonb) as data,
         created_at, updated_at
  from public.${DOMAIN_TABLE};
grant select on public.manus_records_readable to anon, authenticated, service_role, manus_server;`;
}

// 字段级写:这个**不是** RLS 能表达的 —— 一条 `with check` 看得见新行,看不见「这次改动
// 动了哪几个键」。所以写侧是一个 before update 触发器,逐键比 old/new。
// `repository.ts` 的 `writableFieldsFor` 拒绝的是同一批键。
function writeNarrowingSql(writable) {
  const branches = writable
    .map(entry => `  if public.manus_current_role() = ${sqlText(entry.role)} and new.entity = ${sqlText(entry.entity)} then
    foreach k in array array[${entry.frozen.map(sqlText).join(', ')}]::text[] loop
      if ((old.data::jsonb) -> k) is distinct from ((new.data::jsonb) -> k) then
        raise exception 'MANUS_FIELD_NOT_UPDATABLE: role % may not write %.%',
          public.manus_current_role(), new.entity, k using errcode = '42501';
      end if;
    end loop;
  end if;`)
    .join('\n');
  return `create or replace function public.manus_records_field_narrowing()
returns trigger language plpgsql as $manus$
declare k text;
begin
  if public.manus_is_service() then return new; end if;
  -- 范围列本身不许被改写。
  --
  -- with check 看得见新行,看不见旧行,所以「这一行原来是谁的」它答不了 —— 一个改得动
  -- 这一行的人,可以在同一次 update 里把 owner_id 或 tenant_id 换成别人,而新行照样
  -- 满足他自己那条策略(他只是不再拥有它了)。一次写就把记录送出了范围,并且没有
  -- 越权读写发生过,所以任何只看策略的检查都看不见它。这是两行比较的事,只有触发器做得到。
  if new.owner_id is distinct from old.owner_id then
    raise exception 'MANUS_SCOPE_NOT_REASSIGNABLE: role % may not move a row to another owner',
      public.manus_current_role() using errcode = '42501';
  end if;
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'MANUS_SCOPE_NOT_REASSIGNABLE: role % may not move a row to another tenant',
      public.manus_current_role() using errcode = '42501';
  end if;
${branches === '' ? '  -- 这份契约没有任何角色声明 updateFields,所以没有别的键要冻住。' : branches}
  return new;
end $manus$;

drop trigger if exists manus_records_field_narrowing on public.${DOMAIN_TABLE};
create trigger manus_records_field_narrowing
  before update on public.${DOMAIN_TABLE}
  for each row execute function public.manus_records_field_narrowing();`;
}

function markdown(plan, compiled, projections, tableNames, notes) {
  const roles = (plan?.policies ?? []).filter(policy => policy?.kind === 'role');
  const entities = (plan?.entities ?? []).map(entity => entity.name);
  const byRole = new Map();
  for (const policy of compiled.policies) {
    const key = `${policy.role} ${policy.entity}`;
    if (!byRole.has(key)) byRole.set(key, new Map());
    byRole.get(key).set(policy.grant, policy.predicate);
  }
  const cell = (role, entity, grant) => {
    const predicate = byRole.get(`${role} ${entity}`)?.get(grant);
    if (predicate === undefined) return '—';
    if (predicate === 'true') return '全部行';
    return `按范围<br><code>${predicate.replaceAll('|', '\\|').replaceAll('<', '&lt;')}</code>`;
  };
  const lines = [
    '# 行级安全策略(RLS)',
    '',
    `契约摘要 \`${plan?.contractDigest ?? 'unknown'}\`,由 \`scripts/compile-rls-policies.mjs\` 从领域契约编译。`,
    '这一份是给人核对的;真正装进库里的是同目录下的 `platform-database.sql`。',
    '',
    `默认角色(既没有 \`app.role\`、也没有 JWT claim 时):\`${plan?.authorization?.defaultRole ?? 'anon'}\`。`,
    '',
    '## 身份怎么进到库里',
    '',
    '| 会话 | 角色 | 用户 | 租户 |',
    '| --- | --- | --- | --- |',
    '| 服务端(`DATABASE_URL` 直连) | `SET LOCAL app.role` | `SET LOCAL app.user_id` | `SET LOCAL app.tenant_id` |',
    '| 客户端(`supabase-js` / PostgREST) | JWT `app_role` | JWT `sub` | JWT `app_tenant_id` |',
    '',
    '`app.service = on` 是没有操作者的事务(迁移、播种、保留期清扫)。PostgREST 写不了 `app.*`,',
    '所以客户端拿不到它。',
    '',
    '## 谁对哪个实体能做什么',
    '',
    '| 角色 | 实体 | 读 | 建 | 改 | 删 |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const role of roles) {
    for (const entity of entities) {
      lines.push(`| \`${role.id}\` | \`${entity}\` | ${cell(role.id, entity, 'read')} | ${cell(role.id, entity, 'create')} | ${cell(role.id, entity, 'update')} | ${cell(role.id, entity, 'delete')} |`);
    }
  }
  lines.push('', '「—」= 没有策略 = 拒绝。Postgres 的默认就是拒绝,所以这份表里没有一条 deny。', '');
  lines.push('## 字段级', '');
  if (projections.readable.length === 0 && projections.writable.length === 0) {
    lines.push('这份契约没有任何角色声明 `readFields` / `updateFields`,所以没有字段级裁剪。', '');
  } else {
    for (const entry of projections.readable) {
      lines.push(`- 读:\`${entry.role}\` 在 \`${entry.entity}\` 上只看得到 ${entry.allowed.map(name => `\`${name}\``).join('、') || '(无)'};`
        + `\`manus_records_readable\` 视图把 ${entry.hidden.map(name => `\`${name}\``).join('、')} 从 \`data\` 里删掉。`);
    }
    for (const entry of projections.writable) {
      lines.push(`- 写:\`${entry.role}\` 在 \`${entry.entity}\` 上只改得动 ${entry.allowed.map(name => `\`${name}\``).join('、') || '(无)'};`
        + `改到 ${entry.frozen.map(name => `\`${name}\``).join('、')} 会被触发器 \`manus_records_field_narrowing\` 拒(SQLSTATE 42501)。`);
    }
    lines.push('');
  }
  lines.push('## 平台表', '');
  lines.push('下面这些表 RLS 全开(并且 `force`),而且只有服务端会话(`app.service = on`)有策略;');
  lines.push('`anon` / `authenticated` 连 `GRANT` 都没有,所以 `supabase-js` 读不到一行:', '');
  lines.push(tableNames.filter(name => name !== DOMAIN_TABLE).map(name => `\`${name}\``).join('、'), '');
  lines.push('## 库里表达不出来的那些', '');
  lines.push('- **审批、状态机的边、审计落行、幂等键**:一次转移要读三张表、写两张表,并且顺序有意义。');
  lines.push('  这些留在 `repository.ts`。库这一侧只保证「这个角色本来就动不了这一行」。');
  lines.push('- **`sensitive` / `restricted` 的脱敏**:`publicRecord` 是按读者与这条记录的关系遮的,');
  lines.push('  不是按角色一刀切,`jsonb` 裁剪表达不了。客户端直连时这些列**不会**被遮 —— 需要遮的产品');
  lines.push('  不要把 anon key 发给浏览器。');
  lines.push('- **`parentScope`(子记录跟着父记录可见)**:要在策略里递归查父行,会让每一行读都变成一次子查询。');
  lines.push('  当前不编译,服务端照旧强制。');
  if (notes.length > 0) {
    lines.push('', '## 编译时的保留意见', '');
    for (const note of notes) lines.push(`- ${note}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 契约 → 一份完整的 `platform-database.sql` 与一份可读的 `rls-policies.md`。
 *
 * `initialData` 是调用方拼好的种子 SQL(`compile-database-provider.mjs` 里的
 * `initialDataSql`),原样接在最后。
 */
export function compileRlsPolicies({ plan, serverRoot = DEFAULT_ADAPTER_SERVER_ROOT, initialData = '' } = {}) {
  const schema = extractSqliteSchema(serverRoot);
  const tableNames = schema.tables.map(table => table.name);
  if (!tableNames.includes(DOMAIN_TABLE)) {
    throw new Error(`RLS_SCHEMA_INCOMPLETE: ${DOMAIN_TABLE} was not found under ${serverRoot}`);
  }
  const compiled = compileEntityPolicies(plan);
  const projections = compileFieldProjections(plan);
  const defaultRole = typeof plan?.authorization?.defaultRole === 'string' && plan.authorization.defaultRole !== ''
    ? plan.authorization.defaultRole
    : 'anon';
  const notes = [...compiled.notes];
  const defaultDefinition = (plan?.policies ?? [])
    .find(policy => policy?.kind === 'role' && policy.id === defaultRole)?.definition;
  if (defaultDefinition?.access === '*') {
    notes.push(`defaultRole \`${defaultRole}\` holds \`access: "*"\`, so an anonymous PostgREST request compiles to full access. Narrow the contract's defaultRole before an anon key ships.`);
  }

  const sql = `-- Generated from the accepted Manus domain contract by scripts/compile-rls-policies.mjs.
-- contract-digest: ${String(plan?.contractDigest ?? 'unknown').replaceAll("'", "''")}
-- policies: ${compiled.policies.length} across ${(plan?.policies ?? []).filter(policy => policy?.kind === 'role').length} roles
--           and ${(plan?.entities ?? []).length} entities; tables with RLS: ${tableNames.length}
--
-- 应用方式:Supabase SQL editor / \`supabase_execute_sql\` / \`psql -f\`。整份可重复执行。
-- 服务端的 \`DATABASE_URL\` 必须指向 \`manus_server\`(或另一个既非 superuser 也非表 owner 的
-- 角色),否则 Postgres 会跳过这里的每一条策略而不报任何错。

${rolesPreambleSql()}

-- ============================ 平台 schema ============================
${schema.tables.map(postgresTableSql).join('\n\n')}

${schema.indexes.map(postgresIndexSql).join('\n')}

-- ============================ 会话读数 ============================
${sessionFunctionsSql(defaultRole)}

-- ============================ 授权 ============================
${tablePrivilegesSql(tableNames)}

-- ============================ 打开 RLS ============================
${enableRlsSql(tableNames)}

-- ============================ 平台表策略 ============================
${platformTablePoliciesSql(tableNames)}

-- ============================ 领域行策略 ============================
${domainPoliciesSql(compiled)}

-- ============================ 字段级(读) ============================
${readProjectionSql(projections.readable)}

-- ============================ 字段级(写) ============================
${writeNarrowingSql(projections.writable)}
${initialData}
notify pgrst, 'reload schema';
`;

  return {
    sql,
    markdown: markdown(plan, compiled, projections, tableNames, notes),
    policies: compiled.policies,
    projections,
    tables: tableNames,
    notes,
  };
}
