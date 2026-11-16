// 一个「已经播过种的产品」在磁盘上的样子 —— 两批测试共用的那一份。
//
// 原先这套 harness 只长在 `seed-replay.test.mjs` 里。`smoke` 侧的回放要证的是同一件事的
// 另一半（按下删除之后，命令自己有没有把那一行放回去），需要的正是同一个产品：应用自己的
// `demo-fixtures.ts` 算出计划、`actor-subject.ts` 决定谁能写、`database.ts` 建表。
// 在第二个文件里再抄一份，就是这个仓库注释里反复点名的那种漂移 —— 两份播种判据，
// 上游一改只会改到其中一份。
import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { SEED_KEY_PREFIX } from '../scripts/lib/seed-replay.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const ADAPTER = 'ProviderAdapters/local-sqlite/server/manus-domain';
const REAL = {
  fixtures: await sharedFile(ADAPTER, 'demo-fixtures.ts'),
  authority: await sharedFile(ADAPTER, 'actor-subject.ts'),
  // 播种器读它来跑契约声明的 `record_created` 赋值步骤(slug / 单号 / 二维码地址)。
  // 它自己没有任何 import,所以复制这一个文件就够。
  workflowValues: await sharedFile(ADAPTER, 'workflow-values.ts'),
  accountSignIn: await sharedFile(ADAPTER, 'account-sign-in.ts'),
  database: await sharedFile(ADAPTER, 'database.ts'),
  // `database.ts` 是按 `DATABASE_PROVIDER` 选后端的门面，这两个是它的静态依赖：方言翻译与
  // 同步桥。这一档跑的是默认的 local-sqlite，两个文件里没有一行会执行 —— 但 import 要解析
  // 得开，所以它们跟着 `database.ts` 一起拷。
  sqlDialect: await sharedFile(ADAPTER, 'sql-dialect.ts'),
  sqlBridge: await sharedFile(ADAPTER, 'sql-bridge.ts'),
  // `database.ts` 的 exec 用它把平台建表挡在远端库之外(见那个文件的注释),所以拷贝子集要带上。
  mysqlSchema: await sharedFile(ADAPTER, 'mysql-schema.ts'),
};

/** `database.ts` 与它的两个静态依赖，拷进同一个目录。 */
async function copyDatabaseModule(dir) {
  await copyFile(REAL.database, path.join(dir, 'database.ts'));
  await copyFile(REAL.sqlDialect, path.join(dir, 'sql-dialect.ts'));
  await copyFile(REAL.sqlBridge, path.join(dir, 'sql-bridge.ts'));
  await copyFile(REAL.mysqlSchema, path.join(dir, 'mysql-schema.ts'));
}

// 一个中性的两实体领域：这批测试要证的是「计划与库的对账」，与行业无关，
// 所以名字、字段、语言都不该参与判定。
export const DOMAIN_PLAN = {
  schemaVersion: 1,
  audience: 'tob',
  contractDigest: 'digest-for-tests',
  authorization: { defaultRole: 'admin' },
  policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
  entities: [
    {
      name: 'Asset',
      label: '资产',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', sourceType: 'text', logicalType: 'text', nullable: false },
        { name: 'location', label: '位置', sourceType: 'text', logicalType: 'text', nullable: true },
      ],
    },
    {
      name: 'Inspection',
      label: '巡检',
      primaryField: 'title',
      fields: [
        { name: 'title', label: '标题', sourceType: 'text', logicalType: 'text', nullable: false },
      ],
    },
  ],
};

export const FIXTURE_PLAN = {
  schemaVersion: 1,
  mode: 'ai-authored-data',
  entities: [
    {
      entity: 'Asset',
      identityField: 'name',
      mode: 'initial-data',
      records: [
        { name: '一号机组', location: 'A 区' },
        { name: '二号机组', location: 'B 区' },
        { name: '三号机组', location: 'C 区' },
      ],
    },
    {
      entity: 'Inspection',
      identityField: 'title',
      mode: 'initial-data',
      records: [{ title: '首次巡检' }, { title: '复检' }],
    },
  ],
};

// 空库模板：schema 来自应用自己的 `database.ts`，不是这里重打的一份 DDL。
// `APP_DATA_DIR` 是它自己的开关，导入即建表；WAL 先 checkpoint 掉，拷一个文件才是完整的库。
const SCHEMA_TEMPLATE = await (async () => {
  const dir = await scratchDir('seed-replay-schema-');
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'schema', type: 'module' }));
  await copyDatabaseModule(dir);
  process.env.APP_DATA_DIR = path.join(dir, 'data');
  const { domainDatabase } = await import(path.join(dir, 'database.ts'));
  domainDatabase.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  delete process.env.APP_DATA_DIR;
  return path.join(dir, 'data/app.sqlite');
})();

export async function appRoot({ plan = FIXTURE_PLAN, domain = DOMAIN_PLAN, database = true } = {}) {
  const root = await scratchDir('seed-replay-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  await mkdir(path.join(root, '.data'), { recursive: true });
  // 生成应用自己就是 `"type": "module"`；少了它 Node 把 `.ts` 当 CommonJS 读，
  // 类型擦除还没轮到就先在 `export` 上炸掉。
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'probe', type: 'module' }));
  await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(domain));
  if (plan) await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(plan));
  await copyFile(REAL.fixtures, path.join(root, 'server/manus-domain/demo-fixtures.ts'));
  await copyFile(REAL.authority, path.join(root, 'server/manus-domain/actor-subject.ts'));
  await copyFile(REAL.workflowValues, path.join(root, 'server/manus-domain/workflow-values.ts'));
  // `demo-fixtures.ts` reads the account tables off `account-sign-in.ts` (账号表必播种).
  await copyFile(REAL.accountSignIn, path.join(root, 'server/manus-domain/account-sign-in.ts'));
  await writeFile(
    path.join(root, 'server/manus-domain/types.ts'),
    ['DomainActor', 'DomainEntity', 'DomainField', 'DomainPlan', 'StoredDomainRecord']
      .map(name => `export type ${name} = unknown;\n`).join(''),
  );
  if (database) await copyFile(SCHEMA_TEMPLATE, path.join(root, '.data/app.sqlite'));
  return root;
}

export function open(root) {
  const db = new DatabaseSync(path.join(root, '.data/app.sqlite'));
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

// 服务端启动后留下的样子，用最朴素的 SQL 写出来 —— setup 不该借用被测模块的判断。
export function seedRow(db, { entity, id, data, ownerId = 'system-initial-data', version = 1 }) {
  db.prepare(
    'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at)'
    + ' VALUES (?, ?, ?, NULL, ?, ?, 1, 1)',
  ).run(entity, id, ownerId, version, JSON.stringify(data));
  db.prepare(
    'INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail)'
    + " VALUES (?, ?, ?, 'seed-initial-data', 'system-initial-data', 1, '{}')",
  ).run(`${id}-seed`, entity, id);
}

// 计划会播出来的那批行，问的是应用自己的播种器。
export async function plannedRows(root) {
  const { buildDemoFixtures } = await import(path.join(root, 'server/manus-domain/demo-fixtures.ts'));
  const plan = JSON.parse(await readFile(path.join(root, 'industry/fixture-plan.json'), 'utf8'));
  return buildDemoFixtures(DOMAIN_PLAN, undefined, plan);
}

// 一个已经播过种、闸门也记过账的产品。
export async function seededApp(overrides = {}) {
  const root = await appRoot(overrides);
  const planned = await plannedRows(root);
  assert.ok(planned.length > 0, '这个领域一条记录都没播出来，后面的断言就什么都证明不了');
  const db = open(root);
  for (const row of planned) seedRow(db, row);
  db.prepare('INSERT INTO manus_seed_history (seed_key, applied_at) VALUES (?, 1)')
    .run(`${SEED_KEY_PREFIX}digest-for-tests:abcdef0123456789`);
  db.close();
  return { root, planned };
}

// `smoke` 的 delete 流留下的样子：记录没了，`seed-initial-data` 那条审计还在（审计是追加的），
// 外加一条 delete 审计。这两件事的组合正是「被删掉的种子行」与「从没播过的行」的分水岭。
export function smokeDeleted(root, { entity, id }) {
  const db = open(root);
  db.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run(entity, id);
  db.prepare(
    'INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail)'
    + " VALUES (?, ?, ?, 'delete', 'persona-admin', 2, '{}')",
  ).run(`${id}-smoke-delete`, entity, id);
  db.close();
}

// `smoke` 的 update 流留下的样子：第一个自由文本控件被填成 `QA-<Entity>-<epoch>`,
// 记录还在、`seed-initial-data` 审计还在,而 `version` 从 1 变成了 2 —— 最后这一下正是
// `initialDataReconciliation` 把它划进 `untouchable` 的那个判据。
export function smokeEdited(root, { entity, id }, field, sentinel) {
  const db = open(root);
  const before = JSON.parse(
    db.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id).data,
  );
  db.prepare('UPDATE manus_records SET data = ?, version = 2 WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...before, [field]: sentinel }), entity, id);
  db.close();
  return before[field];
}

export function rowsOf(root, entity) {
  const db = open(root);
  const rows = db.prepare('SELECT id, owner_id, version FROM manus_records WHERE entity = ? ORDER BY id')
    .all(entity);
  db.close();
  return rows;
}
