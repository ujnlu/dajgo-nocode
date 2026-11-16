import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { domainDatabase } from './database';
import {
  buildDemoFixtures,
  warnAboutDroppedRecords,
  type PlannedFixturePlan,
} from './demo-fixtures';
import { domainPlan } from './plan';
import {
  INITIAL_DATA_REFRESH_SQL,
  INITIAL_DATA_RETIRE_SQL,
  PERSONA_CLAIM_SQL,
  PERSONA_RELEASE_SQL,
  SEEDED_ROWS_SQL,
  initialDataAuthority,
  initialDataReconciliation,
  personaOwnershipPlan,
  personaTenantPlan,
} from './actor-subject';
// Both are pure functions of a record and both moved to `actor-subject.ts`, which
// opens no database -- so a static check can ask which tenant a row lands in without
// booting one. Re-exported here because this is the name every call site knows them by.
export { demoTenantIdentity, initialDataAuthority } from './actor-subject';

// A stored `data` column is JSON this process wrote; a row whose column somehow is not
// parseable is treated as carrying no ownership declaration rather than ending the boot,
// which is the same call `readInitialDataPlan` makes about a missing plan.
function parseRecordData(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function initialDataSeedKey(contractDigest: string, fixturePlan: PlannedFixturePlan) {
  const fixtureDigest = createHash('sha256')
    .update(JSON.stringify(fixturePlan))
    .digest('hex')
    .slice(0, 16);
  return `initial-data:${contractDigest}:${fixtureDigest}`;
}

export const INITIAL_DATA_PLAN_PATH = 'industry/fixture-plan.json';

// The fixture plan stays on disk rather than compiled into the bundle the way
// `plan.ts` is, because it is authored after the app is scaffolded and has to take
// effect on the next boot without a recompile. That makes it the one runtime read the
// server resolves against `process.cwd()`, and both ways it can go wrong used to end
// the process at import time with a bare stack: an unauthored or unshipped plan died
// on ENOENT, and `node dist/index.js` from anywhere but the app root died the same way
// on a path that looked correct in the trace. Neither is a reason to refuse to serve.
export function readInitialDataPlan(): PlannedFixturePlan | null {
  const resolved = path.resolve(process.cwd(), INITIAL_DATA_PLAN_PATH);
  let serialized: string;
  try {
    serialized = readFileSync(resolved, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    console.warn(
      `[manus-domain] no initial data seeded: ${INITIAL_DATA_PLAN_PATH} was not found at ${resolved}. `
        + 'It is resolved against the working directory, so start the app from the app root '
        + '(or set MANUS_INITIAL_DATA=0 to silence this).',
    );
    return null;
  }
  try {
    return JSON.parse(serialized) as PlannedFixturePlan;
  } catch (error) {
    throw new Error(
      `${INITIAL_DATA_PLAN_PATH} at ${resolved} is not valid JSON: ${(error as Error).message}`,
    );
  }
}

export function ensureLocalInitialData() {
  if (
    process.env.VITEST ||
    process.env.MANUS_INITIAL_DATA === '0'
  ) {
    return;
  }
  const fixturePlan = readInitialDataPlan();
  if (!fixturePlan) return;
  const fixtures = buildDemoFixtures(domainPlan, undefined, fixturePlan);
  warnAboutDroppedRecords(fixturePlan, fixtures, INITIAL_DATA_PLAN_PATH);
  if (fixtures.length === 0) return;
  // `OR IGNORE` is the guard, not the strategy. The reconciliation below only asks for an
  // insert when no *seeded* row holds that id; a record the operator created that happens
  // to sit on one keeps its place, because it is theirs and not this seeder's.
  const insert = domainDatabase.prepare(
    'INSERT OR IGNORE INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
  );
  const insertAudit = domainDatabase.prepare(
    'INSERT OR IGNORE INTO manus_audit (id, entity, record_id, action, actor_id, at, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const refresh = domainDatabase.prepare(INITIAL_DATA_REFRESH_SQL);
  const retire = domainDatabase.prepare(INITIAL_DATA_RETIRE_SQL);
  const authorityOf = fixtureAuthorityResolver(fixtures);
  const seed = () => {
    domainDatabase.exec('BEGIN IMMEDIATE');
    try {
      const seedKey = initialDataSeedKey(domainPlan.contractDigest, fixturePlan);
      const applied = domainDatabase
        .prepare('SELECT seed_key FROM manus_seed_history WHERE seed_key = ?')
        .get(seedKey);
      if (applied) {
        domainDatabase.exec('COMMIT');
        return;
      }
      const timestamp = Date.now();
      // Reconcile against what the last plan left, rather than inserting over it. The
      // digest above already says this plan differs from the one that seeded these rows,
      // and `INSERT OR IGNORE` answered that by keeping the rows the plan just replaced --
      // see `initialDataReconciliation`, which decides which of them are still the demo's
      // to rewrite.
      const seeded = (domainDatabase.prepare(SEEDED_ROWS_SQL).all() as Record<string, unknown>[])
        .map(row => ({
          entity: String(row.entity),
          id: String(row.id),
          ownerId: String(row.owner_id ?? ''),
          version: Number(row.version ?? 1),
          data: parseRecordData(row.data),
        }));
      const work = initialDataReconciliation(fixtures, seeded);
      // 这个库里有别的应用播下的种子行。
      //
      // 对账要退休的是「本计划不再要的行」，前提是库里只有本应用播过种。两个产品共用一个
      // `APP_DATA_DIR` 时前提不成立：另一半的种子行也在 `seeded` 里，也不在本计划里，于是
      // 每次启动都把对方的记录删干净 —— 实测运营侧播下的 Dish 2 条、ReservationOrder 5 条，
      // 在消费者侧启动后归零,而两边都返回成功、什么都不打印。
      //
      // 本应用契约里根本没有的实体是唯一能确指的证据:那些行只可能是别人写的。删除照旧执行,
      // 因为在只有一个应用的情况下它是对的;但它不再是无声的,而配方就写在这句话里。
      const foreign = work.deletes.filter(
        row => !domainPlan.entities.some(entity => entity.name === row.entity),
      );
      if (foreign.length > 0) {
        const entities = Array.from(new Set(foreign.map(row => row.entity))).join(', ');
        console.warn(
          `[manus-domain] retiring ${foreign.length} seeded record(s) of ${entities}, which this `
            + 'app does not declare. Another app is seeding into the same APP_DATA_DIR, and this '
            + 'boot is deleting its records. Two roots share a database by sharing the directory '
            + 'and letting exactly one of them seed: start the second with MANUS_INITIAL_DATA=0.',
        );
      }
      const byKey = new Map(fixtures.map(fixture => [`${fixture.entity}\u0000${fixture.id}`, fixture]));
      for (const row of work.inserts) {
        const fixture = byKey.get(`${row.entity}\u0000${row.id}`);
        if (!fixture) continue;
        const authority = authorityOf(fixture);
        insert.run(
          fixture.entity,
          fixture.id,
          authority.ownerId,
          authority.tenantId,
          JSON.stringify(fixture.data),
          timestamp,
          timestamp,
        );
        insertAudit.run(
          `${fixture.id}-seed`,
          fixture.entity,
          fixture.id,
          'seed-initial-data',
          'system-initial-data',
          timestamp,
          JSON.stringify({ source: 'local-industry-baseline' }),
        );
      }
      for (const row of work.updates) {
        const fixture = byKey.get(`${row.entity}\u0000${row.id}`);
        if (!fixture) continue;
        const authority = authorityOf(fixture);
        refresh.run(
          JSON.stringify(fixture.data),
          authority.ownerId,
          authority.tenantId,
          timestamp,
          row.entity,
          row.id,
          row.expectedOwnerId,
        );
      }
      for (const row of work.deletes) retire.run(row.entity, row.id, row.expectedOwnerId);
      if (work.untouchable.length > 0) {
        console.warn(
          `[manus-domain] ${work.untouchable.length} seeded record(s) were edited since they `
            + 'were seeded and keep the values they were edited to; the new fixture plan does '
            + 'not apply to them. Delete .data/app.sqlite to seed the plan from scratch.',
        );
      }
      domainDatabase
        .prepare('INSERT INTO manus_seed_history (seed_key, applied_at) VALUES (?, ?)')
        .run(seedKey, timestamp);
      domainDatabase.exec('COMMIT');
    } catch (error) {
      domainDatabase.exec('ROLLBACK');
      throw error;
    }
  };

  seed();
  bindDemoIdentity(fixtures);
  boundIdentityFingerprint = demoIdentityFingerprint();
}

/**
 * Stamp (or release) the personas' ownership of their subject rows, and fill the three
 * identity maps below (`demoDefaultOwners`, `demoPersonaSubjects`, `demoPersonaTenants`).
 *
 * Called on every boot **and** again whenever the rows change under a running server —
 * see `refreshDemoIdentityIfStale`. The maps used to be filled once, from the fixtures the
 * server booted with; `nocode preview` deliberately starts the server *before*
 * `fixtures --apply` (a URL five minutes earlier), so the boot saw a pending plan, seeded
 * nothing, and left every map empty. The apply then replayed 433 rows into the database from
 * outside this process — with `tenant_id` stamped — and this process kept binding every
 * persona to no tenant, so every `scope: "tenant"` read was false for every row: a product
 * whose 62 pages were all empty for all 8 roles, with `fixtures --apply` ok, `verify` ok,
 * `smoke` ok, and only a restart of the preview ever filling the pages. Measured 2026-09-09
 * on a hotel console, then reproduced on a 3-entity payload: 0/0/0 rows per role after the
 * apply on the same server, 2/3/6 after a restart.
 */
function bindDemoIdentity(fixtures: readonly DemoFixtureRow[]) {
  const authorityOf = fixtureAuthorityResolver(fixtures);
  const reconcilePersonaOwnership = () => {
    domainDatabase.exec('BEGIN IMMEDIATE');
    try {
      const release = domainDatabase.prepare(PERSONA_RELEASE_SQL);
      const claim = domainDatabase.prepare(PERSONA_CLAIM_SQL);
      const plan = personaOwnershipPlan(
        domainPlan.policies,
        fixtures.map(fixture => ({
          entity: fixture.entity,
          id: fixture.id,
          seededOwnerId: authorityOf(fixture).ownerId,
          // Carried so the plan can ask the row who it is about, rather than handing the
          // persona an arbitrary half of the entity. See `rowsNamingTheSubject`.
          data: fixture.data,
        })),
        process.env.MANUS_TEST_PERSONAS === '1',
        domainPlan.entities,
      );
      for (const row of plan.releases) release.run(row.ownerId, row.entity, row.id);
      for (const row of plan.claims) claim.run(row.ownerId, row.entity, row.id, row.expectedOwnerId);
      domainDatabase.exec('COMMIT');
      return plan;
    } catch (error) {
      domainDatabase.exec('ROLLBACK');
      throw error;
    }
  };

  const ownership = reconcilePersonaOwnership();
  // 每个角色的行最后归谁 —— `router.ts` 在没有身份提供方时读它，让那个演示身份站在种子行
  // 真正的归属上。两种模式给的是两个不同的答案，所以这里读的是刚刚执行过的那份计划，而不是
  // 重新推一遍：personas 打开时行被认领成 `persona-<role>`，关掉时行留在 `initialDataAuthority`
  // 盖的那个种子归属上（默认 `system-initial-data`）。少了这一步，`scope: "own"` 的实体对
  // 「没登录的来访者」永远是空的 —— 而这正是 `npm start` 出货的那个身份。
  demoDefaultOwners.clear();
  for (const row of ownership.claims) {
    const role = row.ownerId.startsWith('persona-') ? row.ownerId.slice('persona-'.length) : null;
    if (role) demoDefaultOwners.set(role, row.ownerId);
  }
  const seededOwners = new Set(
    fixtures.map(fixture => authorityOf(fixture).ownerId),
  );
  // 只在种子行口径唯一时才回答。多个种子归属意味着「这些行本来就分属不同的人」，随便挑一个
  // 会把演示身份放进别人的行里，那是比空列表更难发现的错。
  if (seededOwners.size === 1) {
    const seededOwner = Array.from(seededOwners)[0];
    for (const policy of domainPlan.policies) {
      if (policy.kind === 'role' && !demoDefaultOwners.has(policy.id)) {
        demoDefaultOwners.set(policy.id, seededOwner);
      }
    }
  }
  // 这一批行落在哪个租户里,以及哪个角色因此该站在那个租户里。行的租户是
  // `initialDataAuthority` 早就盖上的 `_tenantId`;缺的一直是「演示身份站在哪」——
  // `persona-<role>:<role>` 不带第三段,于是租户口径的授权对它每一行都为假。
  // 与归属一样放在 seed-history 闸门之外:它是这次启动的模式,不是这批行的属性。
  // 每个 subject 角色站在**哪条记录**上。`record.<字段> == user.subjectId` 的授权逐行拿它比,
  // 而 `persona-<role>:<role>` 这个头里没有记录 id —— 少了这一步,收窄过的页面在演示身份下
  // 一行都不显示。和上面的租户是同一件事的两个口径,所以放在一起、也一样放在 seed-history
  // 闸门之外:它是这次启动的模式,不是这批行的属性。
  demoPersonaSubjects.clear();
  for (const subject of ownership.subjects) {
    demoPersonaSubjects.set(subject.role, { id: subject.id, identity: subject.identity ?? null });
  }
  demoPersonaTenants.clear();
  for (const [role, tenant] of personaTenantPlan(
    domainPlan.policies,
    fixtures.map(fixture => ({
      entity: fixture.entity,
      id: fixture.id,
      tenantId: authorityOf(fixture).tenantId,
    })),
    ownership.subjects,
  )) {
    demoPersonaTenants.set(role, tenant);
  }
}

/**
 * Which owner and tenant a fixture lands under, resolved the way the boot-time seeder
 * resolves it. Shared by the seed itself and by `bindDemoIdentity`, which re-runs after the
 * rows changed under a running server and has to answer the same question the same way.
 */
function fixtureAuthorityResolver(fixtures: readonly DemoFixtureRow[]) {
  // The host layer this batch's child rows hang off.
  //
  // `initialDataAuthority` reads the scope out of a record's *own* columns, which answers
  // nothing for an entity that declares none -- a child hanging off a host by a required
  // reference. Those rows were stamped `_tenantId: null`, and null equals nobody in
  // `scopedGrantAllows`'s tenant comparison, so the entity fell back to no row limit: measured
  // 0/12 `Payment`, 0/6 `SaleItem`, 0/12 `QuoteArchive` on a console whose six other entities
  // were 100% stamped, and a role legitimately holding 23,230 reading 104,390.
  //
  // Resolved against the *fixtures* rather than the database, and by the same dual key the
  // relation values are written in: `buildPlannedFixtures` resolves a relation to the target's
  // identity string (its `primaryField` value), while a form's `Select` stores the target's row
  // id. Matching on id alone would find no host for any seeded row, and the inheritance would
  // silently not happen -- the shape of defect this whole file's comments are about. The
  // database is not consulted because the host row may not be inserted yet: this runs inside
  // the same transaction that inserts it.
  const fixtureHosts = {
    entities: domainPlan.entities,
    read: (entityName: string, reference: string) => {
      const entity = domainPlan.entities.find(candidate => candidate.name === entityName);
      const match = fixtures.find(fixture => fixture.entity === entityName
        && (fixture.id === reference
          || (entity ? fixture.data[entity.primaryField] === reference : false)));
      return match ? { ...match.data, id: match.id } : undefined;
    },
  };
  return (fixture: { entity: string; data: Record<string, unknown> }) =>
    initialDataAuthority(fixture.data, domainPlan.policies, { ...fixtureHosts, entityName: fixture.entity });
}

/** The fixture shape `buildDemoFixtures` returns, as `bindDemoIdentity` reads it. */
type DemoFixtureRow = ReturnType<typeof buildDemoFixtures>[number];

/**
 * What the identity maps were last computed against. The check is a handful of aggregates
 * over the two tables an out-of-process seeder touches — cheap enough to ask on a request —
 * and it moves on every way rows arrive without this process knowing: `fixtures --apply`
 * and `smoke`'s seed replay insert rows and refresh their `updated_at`, and rewrite the
 * seed-history key; a retire changes the count. Ownership claims do not touch `updated_at`,
 * and the value is re-read after binding anyway, so a bind never marks itself stale.
 */
function demoIdentityFingerprint(): string {
  try {
    const records = domainDatabase.prepare(
      'SELECT COUNT(*) AS n, COUNT(tenant_id) AS t, COUNT(DISTINCT tenant_id) AS dt, '
        + "COALESCE(MAX(updated_at), '') AS u, COALESCE(MAX(created_at), '') AS c FROM manus_records",
    ).get() as Record<string, unknown>;
    const history = domainDatabase.prepare(
      "SELECT COUNT(*) AS n, COALESCE(MAX(applied_at), '') AS a FROM manus_seed_history",
    ).get() as Record<string, unknown>;
    return JSON.stringify([records, history]);
  } catch {
    return 'unreadable';
  }
}

let boundIdentityFingerprint: string | null = null;
let lastStaleCheckAt = 0;
const STALE_CHECK_INTERVAL_MS = 250;

/**
 * Re-bind the demo identities when the rows under this server changed since they were last
 * computed. `router.ts` calls it on the way to resolving an actor, so a persona that reads
 * `demoPersonaTenants` / `demoPersonaSubjects` / `demoDefaultOwners` sees the rows that are
 * actually in the database, not the ones the process happened to boot with.
 *
 * Same gates as `ensureLocalInitialData`: under vitest or with initial data switched off
 * there is nothing to bind to. Reads the plan from disk again on purpose — the plan a
 * pending boot saw is not the plan the apply settled — and binds from that plan's fixtures
 * rather than from the database rows, so the bound is the same as at boot: only ids the
 * plan lists are ever claimed, and a real login's rows stay its own.
 */
export function refreshDemoIdentityIfStale(): void {
  if (process.env.VITEST || process.env.MANUS_INITIAL_DATA === '0') return;
  const now = Date.now();
  if (boundIdentityFingerprint !== null && now - lastStaleCheckAt < STALE_CHECK_INTERVAL_MS) return;
  lastStaleCheckAt = now;
  const current = demoIdentityFingerprint();
  if (current === boundIdentityFingerprint) return;
  const fixturePlan = readInitialDataPlan();
  const fixtures = fixturePlan ? buildDemoFixtures(domainPlan, undefined, fixturePlan) : [];
  if (fixtures.length > 0) bindDemoIdentity(fixtures);
  boundIdentityFingerprint = demoIdentityFingerprint();
}

/**
 * 每个租户口径角色在演示里站的租户,`router.ts` 绑定 persona 时读它。
 *
 * 空 map 是常态(绝大多数产品没有租户);只有 `MANUS_TEST_PERSONAS=1` 那条分支会用到它,
 * 真实登录走 OAuth,身份带不带租户不归这里决定。
 */
/**
 * 每个 subject 角色在演示里**就是**哪条记录,`router.ts` 绑定 persona 时读它。
 *
 * 空 map 是常态(绝大多数产品没有 subject 角色)。真实登录不经过这里 —— 从产品自己的账号记录
 * 进来的身份自己带着 `subjectId`(`account-sign-in.ts`)。
 */
export const demoPersonaSubjects = new Map<string, { id: string; identity: string | null }>();

export const demoPersonaTenants = new Map<string, string>();

/**
 * 每个角色的种子行最后归谁，`router.ts` 在没有身份提供方时读它。
 *
 * 与 `demoPersonaTenants` 一样，是这次启动的模式，不是这批行的属性：personas 开着是
 * `persona-<role>`，关掉是种子自己的归属。
 */
export const demoDefaultOwners = new Map<string, string>();

export const demoFixtureAuthority = initialDataAuthority;
export const ensureLocalDemoRecords = ensureLocalInitialData;
