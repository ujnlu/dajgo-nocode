// The fixture plan is what the product *declares* it was seeded with. `.data/app.sqlite`
// is what it actually holds. Nothing in this skill ever compared the two, and the one
// thing that can reconcile them — `ensureLocalInitialData` at server boot — is gated on a
// digest of the plan, so a review that puts a record back exactly as it was cannot reach
// it.
//
// That gate is why the documented recovery path was a silent no-op. `smoke`'s delete flow
// removes one seed record (the removal *is* the assertion), and both `smoke` and SKILL.md
// said to put it back with `fixtures --review` then `--apply --reviewed`. Six of eight
// acceptance products, six unrelated domains, reported the same thing in two shapes.
//
// Five reported the record never coming back: `--review` rebuilt the plan from
// `industry/fixture-plan.json` and so showed it still there, `--apply --reviewed` answered
// `status: ok` / `reseeded: N`, and the row stayed gone. One run repeated it three times
// before concluding the tool was lying; one rebuilt the whole app with `redomain` to get one
// row back; one deleted `.data/app.sqlite` and rebooted; one shipped a page graded 65 with a
// blocker for the emptiness the missing row left; one shipped the product a record short and
// said so in its own report. The sixth reported the mirror case — a review whose corrected
// values were in the plan file, `ok` on the command, and the browser still serving the old
// ones, because a running server had loaded them at boot. Nobody could have found the cause
// from the output, because every number in it was about files on disk.
//
// Two of those databases still carry it. Reconciling the eight delivered products names
// `Notification/initial-notification-1` and `Category/initial-category-2` — one of them in a
// product whose own report says it shipped a seed record short, the other in one that
// restored the *count* by hand-creating a replacement record.
//
// So: two halves, and the honest names for them.
//
//   reconcile — read both sides and say where they differ. A reviewer looking at a plan
//               that says three records while the list shows two has been shown the
//               difference, not left to notice it.
//   replay    — perform the difference against the live database, then read it back and
//               report what actually landed.
//
// The replay runs the app's *own* code, not a copy of it. `demo-fixtures.ts` builds the
// rows, `actor-subject.ts` decides which of them may be written (`initialDataReconciliation`)
// and with what authority (`initialDataAuthority`, `personaOwnershipPlan`), and the four
// statements that perform it are the constants that ship in the app. Those pure functions
// and SQL constants were extracted from `demo-seed.ts` for exactly this — its own comment
// says so: "exported so a test can run the ones that ship rather than a retyped copy of
// them". A fifth copy of this arithmetic living here would answer today's questions
// correctly and start drifting at the first upstream change, and drift between two copies
// of a seeding rule is a defect this repo has already paid for once.
//
// What is expressed here and nowhere else is the loop that runs the three lists, mirrored
// statement for statement from `ensureLocalInitialData`, and the decision to clear the
// digest gate afterwards rather than to recompute a new key: the boot path stays the
// authority on what the key is, and the next boot re-runs a reconciliation that this one
// has already made a no-op.
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The seed-history rows this replay invalidates. `demo-seed.ts` builds its key as
// `initial-data:<contractDigest>:<fixtureDigest>`; matching on the family prefix rather
// than on a recomputed key is what keeps the key's shape out of this file.
export const SEED_KEY_PREFIX = 'initial-data:';

const RECORDS_TABLE = 'manus_records';
const AUDIT_TABLE = 'manus_audit';
const HISTORY_TABLE = 'manus_seed_history';

// Mirrors `database.ts`: `APP_DATA_DIR` when it is set, otherwise `.data` beside the app.
// The server resolves it against its own working directory, which `preview` sets to the
// app root, so the two agree.
export function databaseFile(appRoot) {
  const dataRoot = process.env.APP_DATA_DIR
    ? path.resolve(process.env.APP_DATA_DIR)
    : path.join(appRoot, '.data');
  return path.join(dataRoot, 'app.sqlite');
}

const rowKey = row => `${row.entity}\u0000${row.id}`;

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

// The app's own modules, loaded off the app root rather than out of `assets/`. Both are
// importable under Node's type stripping because everything they take from a neighbour is
// a `type` import; `demo-seed.ts` is not, which is why the loop below lives here instead
// of being a call into it.
export async function loadSeedRuntime(appRoot) {
  const at = name => pathToFileURL(path.join(appRoot, 'server/manus-domain', name)).href;
  const [fixtures, authority] = await Promise.all([
    import(at('demo-fixtures.ts')),
    import(at('actor-subject.ts')),
  ]);
  if (typeof fixtures.buildDemoFixtures !== 'function') {
    throw new Error('server/manus-domain/demo-fixtures.ts exports no buildDemoFixtures');
  }
  for (const name of ['initialDataReconciliation', 'initialDataAuthority', 'personaOwnershipPlan',
    'SEEDED_ROWS_SQL', 'INITIAL_DATA_REFRESH_SQL', 'INITIAL_DATA_RETIRE_SQL',
    'PERSONA_RELEASE_SQL', 'PERSONA_CLAIM_SQL']) {
    if (authority[name] === undefined) {
      throw new Error(`server/manus-domain/actor-subject.ts exports no ${name}`);
    }
  }
  return { buildDemoFixtures: fixtures.buildDemoFixtures, ...authority };
}

/**
 * What the two sides say, and where they disagree. Pure, so the shape a caller reads is
 * testable without a database — and so the classification below is stated once.
 *
 * `work.inserts` is one list with two meanings, and they call for different words. A row
 * the audit has never heard of was never seeded: the plan grew, or nothing has booted yet.
 * A row the audit *did* seed and the table no longer holds was removed after seeding —
 * which is the case this module exists for, and the one a reviewer cannot see from the
 * plan.
 */
export function driftReport({ planned, seeded, everSeeded, work, rowsByEntity = new Map() }) {
  const present = new Set(seeded.map(rowKey));
  // `everSeeded` arrives as rows, not as keys: the separator is this file's business, and a
  // caller that had to reproduce it would be one more copy of a convention to drift from.
  const audited = new Set(everSeeded.map(rowKey));
  const missing = work.inserts.map(row => ({ entity: row.entity, id: row.id }));
  const removedSinceSeeded = missing.filter(row => audited.has(rowKey(row)));
  const neverSeeded = missing.filter(row => !audited.has(rowKey(row)));
  const declaredByEntity = new Map();
  for (const row of planned) {
    declaredByEntity.set(row.entity, (declaredByEntity.get(row.entity) ?? 0) + 1);
  }
  const entities = [...declaredByEntity.entries()]
    .map(([entity, declared]) => ({
      entity,
      declared,
      seeded: planned.filter(row => row.entity === entity && present.has(rowKey(row))).length,
      rows: rowsByEntity.get(entity) ?? 0,
    }))
    .filter(row => row.declared !== row.seeded)
    .sort((left, right) => (right.declared - right.seeded) - (left.declared - left.seeded));
  return {
    declared: planned.length,
    seeded: planned.filter(row => present.has(rowKey(row))).length,
    ...(removedSinceSeeded.length > 0 ? { removedSinceSeeded } : {}),
    ...(neverSeeded.length > 0 ? { neverSeeded } : {}),
    // Rows the seeder wrote that the plan has since stopped declaring. They render beside
    // the real records as rows nobody can account for, and the boot path retires them.
    ...(work.deletes.length > 0
      ? { unplanned: work.deletes.map(row => ({ entity: row.entity, id: row.id })) }
      : {}),
    // Edited since it was seeded, so neither a boot nor this replay will rewrite it — the
    // row belongs to whoever changed it. Said out loud because the alternative is a review
    // whose corrections silently do not reach some of the records it was written for.
    ...(work.untouchable.length > 0
      ? { notReplayable: work.untouchable.map(row => ({ entity: row.entity, id: row.id })) }
      : {}),
    ...(entities.length > 0 ? { entities: entities.slice(0, 20) } : {}),
    drifted: missing.length + work.deletes.length > 0,
  };
}

// Everything the reconciliation needs from the database, read in one place so the apply
// path can ask for it again afterwards and compare.
function readState(db, sql) {
  const seeded = db.prepare(sql.SEEDED_ROWS_SQL).all().map(row => ({
    entity: String(row.entity),
    id: String(row.id),
    ownerId: String(row.owner_id ?? ''),
    version: Number(row.version ?? 1),
    data: (() => {
      try { return JSON.parse(String(row.data)); } catch { return {}; }
    })(),
  }));
  // The audit is append-only and a delete does not remove the `seed-initial-data` row, so
  // it is the record of what was *ever* seeded — the only thing that distinguishes a row
  // somebody removed from a row that was never written.
  const everSeeded = db
    .prepare(`SELECT entity, record_id FROM ${AUDIT_TABLE} WHERE action = 'seed-initial-data'`)
    .all()
    .map(row => ({ entity: String(row.entity), id: String(row.record_id) }));
  const rowsByEntity = new Map(
    db.prepare(`SELECT entity, COUNT(*) AS rows FROM ${RECORDS_TABLE} GROUP BY entity`)
      .all()
      .map(row => [String(row.entity), Number(row.rows ?? 0)]),
  );
  return { seeded, everSeeded, rowsByEntity };
}

// Which mode the rows are in right now, read rather than assumed. Persona ownership is a
// property of the server process (`MANUS_TEST_PERSONAS`), not of the fixtures, and this
// module cannot ask a process that may not be running.
//
// A persona-owned row is sound evidence that the last boot had them on, because
// `reconcilePersonaOwnership` runs on *every* boot and outside the seed gate precisely so
// that switching them off releases the claims. So the database's own rows answer the
// question, and answering it any other way is what would flip a live product's row scoping
// underneath it: a row inserted here and left at `system-initial-data` is invisible to the
// persona holding its neighbours, and one claimed for a persona the server does not know is
// invisible to everyone.
function personasClaimed(db) {
  return Boolean(
    db.prepare(`SELECT 1 FROM ${RECORDS_TABLE} WHERE owner_id LIKE 'persona-%' LIMIT 1`).get(),
  );
}

/**
 * Compare the plan against the database, and — with `apply` — perform the difference.
 *
 * Never `ok` without evidence. A database that is not there, tables that are not there and
 * an app whose own seeding modules will not load are three different answers, and all three
 * used to arrive as the same silent success.
 */
export async function reconcileSeeds(appRoot, { apply = false } = {}) {
  const file = databaseFile(appRoot);
  const relative = path.relative(appRoot, file) || file;
  // Every recorded instance of this defect is on the local provider, which is the only one
  // with a runtime adapter — but the platform provider has its own path for the same job
  // (`refreshPlatformDatabaseInitialData` rewrites `.manus/platform-database.sql` on every
  // apply), and quietly reporting "nothing has been seeded yet" over it would be a third
  // wrong sentence about a database. Same predicate as upstream's, on the same manifest.
  const manifest = await readJson(path.join(appRoot, '.manus/provider-manifest.json'));
  if (manifest?.provider === 'supabase-postgres') {
    return {
      status: 'not-applicable',
      why: 'the platform database provider seeds from `.manus/platform-database.sql`, which '
        + '`nocode fixtures --apply` rewrites; there is no local database to replay into.',
    };
  }
  if (!await access(file).then(() => true, () => false)) {
    return {
      status: 'no-database',
      database: relative,
      why: 'nothing has been seeded yet — the plan is applied by the first `nocode preview` boot.',
    };
  }
  const [domainPlan, fixturePlan] = await Promise.all([
    readJson(path.join(appRoot, 'industry/domain-plan.json')),
    readJson(path.join(appRoot, 'industry/fixture-plan.json')),
  ]);
  if (!domainPlan || !fixturePlan) {
    return {
      status: 'blocked',
      database: relative,
      why: `no readable ${domainPlan ? 'industry/fixture-plan.json' : 'industry/domain-plan.json'}`
        + ' — there is nothing to reconcile the database against.',
    };
  }
  // A plan still carrying `pending` entries is not a plan: `buildDemoFixtures` abandons it
  // wholesale and falls back to bootstrap seeds, so its answer would be about something
  // else entirely. Same call `seedAgreement` makes.
  if ((fixturePlan.entities ?? []).some(entry => entry?.mode === 'pending')) {
    return {
      status: 'blocked',
      database: relative,
      why: 'the fixture plan still carries `pending` entries — run `nocode fixtures <root> --apply` first.',
    };
  }
  let sql;
  try {
    sql = await loadSeedRuntime(appRoot);
  } catch (error) {
    return {
      status: 'blocked',
      database: relative,
      why: `could not load the app's own seeding modules: ${String(error?.message ?? error).slice(0, 200)}`,
    };
  }
  let planned;
  try {
    planned = sql.buildDemoFixtures(domainPlan, undefined, fixturePlan) ?? [];
  } catch (error) {
    return {
      status: 'blocked',
      database: relative,
      why: `the app's seeder threw: ${String(error?.message ?? error).slice(0, 200)}`,
    };
  }

  const { DatabaseSync } = await import('node:sqlite');
  // `DatabaseSync` opens lazily, so a file that is not a database gets as far as the first
  // statement before saying so. Either way the answer is the same: a database that will not
  // answer is not a database that agrees with the plan, and this command has a status for
  // that. Throwing instead would end the `fixtures` command that called it.
  const db = new DatabaseSync(file);
  try {
    // The dev server holds this file while a preview is up. WAL lets a second writer in;
    // the timeout is what keeps a momentary overlap from being reported as a failure.
    db.exec('PRAGMA busy_timeout = 5000');
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name)),
    );
    for (const table of [RECORDS_TABLE, AUDIT_TABLE, HISTORY_TABLE]) {
      if (!tables.has(table)) {
        return {
          status: 'blocked',
          database: relative,
          why: `${relative} has no ${table} table — it is not a database this app's server wrote.`,
        };
      }
    }
    const before = readState(db, sql);
    const work = sql.initialDataReconciliation(planned, before.seeded);
    const drift = driftReport({ planned, ...before, work });
    if (!apply) {
      return {
        status: drift.drifted ? 'drifted' : 'in-sync',
        database: relative,
        ...drift,
        ...(drift.drifted
          ? {
            next: 'The plan and the database disagree. `nocode fixtures <root> --apply --reviewed` '
              + 'replays the plan into the database and reports what came back.',
          }
          : {}),
      };
    }

    const byKey = new Map(planned.map(row => [rowKey(row), row]));
    const insert = db.prepare(
      `INSERT OR IGNORE INTO ${RECORDS_TABLE} (entity, id, owner_id, tenant_id, version, data, created_at, updated_at)`
      + ' VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
    );
    const insertAudit = db.prepare(
      `INSERT OR IGNORE INTO ${AUDIT_TABLE} (id, entity, record_id, action, actor_id, at, detail)`
      + ' VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const refresh = db.prepare(sql.INITIAL_DATA_REFRESH_SQL);
    const retire = db.prepare(sql.INITIAL_DATA_RETIRE_SQL);
    const personas = personasClaimed(db);
    const timestamp = Date.now();
    // What each statement actually changed, rather than that it ran. `OR IGNORE` returning
    // zero rows is the one outcome that looks identical to success from the call site, and
    // reporting a write by its call is how this whole family of defects reads `ok`.
    const declinedInserts = [];
    const declinedRefreshes = [];
    let refreshed = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of work.inserts) {
        const fixture = byKey.get(rowKey(row));
        if (!fixture) continue;
        const authority = sql.initialDataAuthority(fixture.data, domainPlan.policies);
        const landed = insert.run(
          fixture.entity, fixture.id, authority.ownerId, authority.tenantId,
          JSON.stringify(fixture.data), timestamp, timestamp,
        );
        // A row already sitting on this id that this seeder never wrote is the operator's,
        // and `OR IGNORE` is what leaves it alone — `demo-seed.ts` says so in as many words.
        // The audit row follows the record rather than the attempt: stamping
        // `seed-initial-data` on a row this pass did not write would make the next
        // reconciliation treat somebody's own record as the demo's to overwrite, and would
        // blind the reading below to the one case it exists to catch.
        if (Number(landed.changes) === 0) {
          declinedInserts.push({ entity: fixture.entity, id: fixture.id });
          continue;
        }
        insertAudit.run(
          `${fixture.id}-seed`, fixture.entity, fixture.id, 'seed-initial-data',
          'system-initial-data', timestamp, JSON.stringify({ source: 'local-industry-baseline' }),
        );
      }
      for (const row of work.updates) {
        const fixture = byKey.get(rowKey(row));
        if (!fixture) continue;
        const authority = sql.initialDataAuthority(fixture.data, domainPlan.policies);
        const written = refresh.run(
          JSON.stringify(fixture.data), authority.ownerId, authority.tenantId, timestamp,
          row.entity, row.id, row.expectedOwnerId,
        );
        if (Number(written.changes) > 0) refreshed += 1;
        else declinedRefreshes.push({ entity: row.entity, id: row.id });
      }
      for (const row of work.deletes) retire.run(row.entity, row.id, row.expectedOwnerId);
      // The gate, cleared rather than re-stamped. Re-stamping would mean recomputing
      // `initialDataSeedKey` here, and the point of running the shipped functions is not to
      // hold a private copy of any of them. Clearing costs the next boot one reconciliation
      // that this one has already made a no-op, and leaves the boot path the authority on
      // what the key is.
      db.exec(`DELETE FROM ${HISTORY_TABLE} WHERE seed_key LIKE '${SEED_KEY_PREFIX}%'`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    // Ownership last, exactly as `ensureLocalInitialData` orders it: a row this pass just
    // inserted carries the seeded owner, and the claim is what puts it back under the
    // persona that was holding its neighbours.
    // The same four arguments the app's own boot path passes, and the last two are not
    // optional in practice.
    //
    // `personaOwnershipPlan` builds its `releases` from every fixture unconditionally and
    // its `claims` from `personaSubjectOwnership` / `personaScopedOwnership`, both of which
    // read the **row's own data** (`dataOf`) and the contract's entities to answer 「这一行
    // 是关于谁的」. Called without `data` and without `entities` it still releases every
    // claim and can compute none: `claimed: 0`, every row back to `system-initial-data`.
    //
    // Measured on an ar-SA incident console with two subject-bound roles: before `smoke`,
    // `assignee` and `reporter` each read 8 of 32 incidents; one `smoke` run later both read
    // **0**, and restarting `preview` did not bring them back — the seed gate says the
    // database is already seeded, so `reconcilePersonaOwnership` never re-claims. Only
    // deleting `.data/app.sqlite` restored it. Every static gate stayed green throughout:
    // `verify`'s `row-visibility` computes from the *plan*, not from the live rows.
    // 哪些角色是按行限定的 —— 读的是 `personaOwnershipPlan` 用的同一份 policies，
    // 所以这个名单和它认领的依据不会分叉。
    const scopedRoles = (domainPlan.policies ?? [])
      .filter(policy => policy?.kind === 'role')
      .filter(policy => Object.values(policy?.definition?.entities ?? {})
        .some(grant => grant && typeof grant === 'object'
          && ['read', 'update', 'delete'].some(verb => typeof grant[verb] === 'string' && grant[verb].trim() !== '')))
      .map(policy => policy.id);
    const ownership = sql.personaOwnershipPlan(
      domainPlan.policies,
      planned.map(row => ({
        entity: row.entity,
        id: row.id,
        seededOwnerId: sql.initialDataAuthority(row.data, domainPlan.policies).ownerId,
        // Carried so the plan can ask the row who it is about — `rowsNamingTheSubject`.
        data: row.data,
      })),
      personas,
      domainPlan.entities ?? [],
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      const release = db.prepare(sql.PERSONA_RELEASE_SQL);
      const claim = db.prepare(sql.PERSONA_CLAIM_SQL);
      for (const row of ownership.releases) release.run(row.ownerId, row.entity, row.id);
      for (const row of ownership.claims) claim.run(row.ownerId, row.entity, row.id, row.expectedOwnerId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    // Read back, and report what the database says rather than what the writes intended.
    // Every recorded instance of this defect family reported success from the return value
    // of a write; the only statement worth making here is the one taken afterwards.
    const after = readState(db, sql);
    const residual = driftReport({
      planned, ...after, work: sql.initialDataReconciliation(planned, after.seeded),
    });
    const refused = new Set(declinedInserts.map(rowKey));
    const restored = work.inserts.filter(row => !refused.has(rowKey(row))
      && after.seeded.some(seen => rowKey(seen) === rowKey(row)));
    // A declared record that did not land is the failure this command was reporting as
    // success. It is not `residual.drifted` alone that says so: an ignored insert can leave
    // a row of the same id in place, and a reading that only counted rows would call that
    // fine.
    const missed = work.inserts.filter(row => refused.has(rowKey(row))
      || !after.seeded.some(seen => rowKey(seen) === rowKey(row)));
    return {
      status: residual.drifted || missed.length > 0 ? 'incomplete' : 'replayed',
      database: relative,
      declared: residual.declared,
      seeded: residual.seeded,
      restored: restored.map(row => `${row.entity}/${row.id}`).slice(0, 20),
      ...(restored.length > 20 ? { restoredOmitted: restored.length - 20 } : {}),
      refreshed,
      ...(work.deletes.length > 0
        ? { retired: work.deletes.map(row => `${row.entity}/${row.id}`).slice(0, 20) }
        : {}),
      ...(residual.notReplayable ? { notReplayable: residual.notReplayable } : {}),
      ...(missed.length > 0
        ? {
          stillMissing: missed.map(row => `${row.entity}/${row.id}`).slice(0, 20),
          why: 'a record already sitting on that id was not written by this seeder, so it was '
            + 'left alone and the declared record has nowhere to land. Free the id, or change '
            + 'the plan.',
        }
        : {}),
      // Rows the plan declares and the refresh could not reach: a real login owns them now,
      // or a `version` past 1 says somebody edited them. Reported for the same reason as
      // `notReplayable` — a review whose corrections silently miss records is worse than one
      // that is refused.
      ...(declinedRefreshes.length > 0
        ? { notRefreshed: declinedRefreshes.map(row => `${row.entity}/${row.id}`).slice(0, 20) }
        : {}),
      // What the ownership pass did, not what it was for. `preserved` would be a claim
      // about an outcome the release half can legitimately contradict.
      personaOwnership: {
        testPersonas: personas,
        claimed: ownership.claims.length,
        // 一行都没认领，而契约里有按行限定的角色 —— 那些角色的每一页都会是空的。
        //
        // 上面那段注释把这件事量过了，但它只活在注释里：调用方拿到的是一个 `claimed: 0`，
        // 而 0 在「这个产品本来就没有按行限定的角色」和「有，但它们现在读不到任何东西」
        // 之间是分不开的。分开它需要的只是契约里已经有的那张表。
        //
        // 报的是「接下来会看到什么」，不是「刚才做了什么」：读的人下一步打开的就是那些页面。
        ...(ownership.claims.length === 0 && scopedRoles.length > 0
          ? {
            warning: `${scopedRoles.join(' / ')} 的读授权是按行限定的，而这一趟一行都没有`
              + '认领给它们：这些角色打开的每一页都会是空的。',
            fix: '删掉 `<app>/.data/app.sqlite` 再 `nocode preview <root>` —— 播种门看到'
              + '库里已经有数据就不会再认领一次，所以重启服务本身不够。',
          }
          : {}),
      },
      // Said because it is the half a caller cannot see. The rows are in the database the
      // running server reads per request, so a preview that is up serves them immediately;
      // the cleared gate is what makes the *next* boot agree rather than skip.
      note: 'Replayed into the live database through the app\'s own seeding rules, and read '
        + 'back afterwards. A running `preview` serves these rows without a restart.',
    };
  } catch (error) {
    return {
      status: 'blocked',
      database: relative,
      why: `${relative} would not answer: ${String(error?.message ?? error).slice(0, 200)}`,
    };
  } finally {
    // A handle that never opened has nothing to close, and a close that fails must not be
    // what the caller hears about instead of the answer above.
    try { db.close(); } catch { /* the answer is already computed */ }
  }
}

/**
 * Take back out the records this run put in.
 *
 * The replay above restores what `smoke` deleted and refreshes what it edited. The third
 * kind of drift it does not touch, on purpose and by its own statement: a record a `create`
 * flow wrote is not in the plan, so the seeder leaves it alone and it stays in the product.
 *
 * That sentence was true and the conclusion was wrong. What stays is a row named
 * `QA-Department-1788152708838`, on the first page of the entity the flow happened to pick,
 * in the product somebody is about to review. Measured on a delivered HR console, where an
 * acceptance review listed it beside the generator's own placeholders as evidence the data
 * was not real: 「存在 部门1号、面试轮次4号、QA-Department-* 等生成或测试残留」. The create
 * flow's assertion is the reload that found the row, and that assertion has already been
 * made and written down by the time this runs — keeping the row afterwards buys nothing and
 * costs the delivery.
 *
 * Symmetric with the delete flow, which is the argument for doing it here rather than
 * through the product: this module already owns this database for exactly this reason. Only
 * ids this run recorded creating, and only rows the seed history has never heard of — a row
 * the plan declares is not this run's to remove, whatever id it was handed.
 */
export async function removeCreatedRecords(appRoot, created) {
  const wanted = (created ?? []).filter(entry => entry?.entity && entry?.id);
  // 没有 id 的那些。`unprojected` 的定义就是「这个面画不回刚写的记录」,所以
  // `committedValueVisible` 读不到 id —— 但 `QA-<Entity>-<epoch>` sentinel 一定在那行里,
  // 它是本次运行生成的值,产品自己的数据里不会有。同一个值,`releaseEditedRecords` 也认,
  // 那边的注释写着「A `create` flow's own row lands here too and `removeCreatedRecords`
  // is what answers for that one」—— 这里补上它答应的那一半。
  const bySentinel = (created ?? []).filter(entry => entry?.entity && !entry?.id
    && typeof entry?.sentinel === 'string' && entry.sentinel);
  if (wanted.length === 0 && bySentinel.length === 0) return null;
  const file = databaseFile(appRoot);
  try { await access(file); } catch { return null; }
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const seeded = new Set(
      // The same row the seeder's own `SEEDED_ROWS_SQL` reads, matched on the same action
      // and the same column names. A retyped predicate is how the two would diverge.
      db.prepare(`SELECT entity, record_id FROM ${AUDIT_TABLE} WHERE action = 'seed-initial-data'`)
        .all()
        .map(row => rowKey({ entity: String(row.entity), id: String(row.record_id) })),
    );
    const removed = [];
    const kept = [];
    const remove = db.prepare(`DELETE FROM ${RECORDS_TABLE} WHERE entity = ? AND id = ?`);
    for (const entry of wanted) {
      if (seeded.has(rowKey(entry))) {
        kept.push(`${entry.entity}/${entry.id}`);
        continue;
      }
      if (remove.run(entry.entity, entry.id).changes > 0) removed.push(`${entry.entity}/${entry.id}`);
    }
    // 种子行绝不碰:一个 sentinel 也可能落在被改写过的种子行里(update 流那一半),
    // 那行归 `releaseEditedRecords` 还原,不归这里删。
    const holders = db.prepare(
      `SELECT entity, id FROM ${RECORDS_TABLE} WHERE entity = ? AND data LIKE ?`,
    );
    for (const entry of bySentinel) {
      for (const row of holders.all(entry.entity, `%${entry.sentinel}%`)) {
        const found = { entity: String(row.entity), id: String(row.id) };
        const key = `${found.entity}/${found.id}`;
        if (seeded.has(rowKey(found))) { if (!kept.includes(key)) kept.push(key); continue; }
        if (removed.includes(key)) continue;
        if (remove.run(found.entity, found.id).changes > 0) removed.push(key);
      }
    }
    return { removed, ...(kept.length > 0 ? { kept } : {}) };
  } catch (error) {
    return { status: 'blocked', why: `the QA record could not be removed: ${String(error?.message ?? error).slice(0, 200)}` };
  } finally {
    db.close();
  }
}

/**
 * Hand back the seed rows this run typed over, so the replay is allowed to refresh them.
 *
 * The comment above `removeCreatedRecords` says the replay "refreshes what it edited", and
 * that is the one sentence in this module that was never true. `initialDataReconciliation`
 * files a seeded row under `untouchable` the moment its `version` leaves 1, and an edit is
 * exactly what moves it — so `smoke`'s own update flow bumped the version, the replay then
 * declined to rewrite the row it had just changed, and the result said so under
 * `notReplayable` in a sentence nobody was asked to act on.
 *
 * What that shipped: a delivered 行政运营 console whose 2025年1月 月度费用 row read
 * `QA-MonthlyExpense-1788193196985` where its 月份 had been, on the page the acceptance
 * review opened first — 「当前数据里还残留 QA-MonthlyExpense-... 测试记录,替换了原始的
 * 2025年1月记录」. The create half of this had already been answered (`removeCreatedRecords`);
 * the update half is the same defect with the row left in place instead of added.
 *
 * The `version !== 1` rule itself is right and stays: a row a *person* edited belongs to
 * that person, and a replay that overwrote it would throw away the only work in the
 * database nobody can regenerate. What was missing is that this run knows which edits are
 * its own. Every value the update flow types is a `QA-<Entity>-<epoch>` sentinel it
 * generated, so the rows it touched are the seeded rows holding one — matched on the
 * sentinel rather than on a row id because an update flow never learns the id (only
 * `create` reads one back off the reload) and a retyped id is how the two would drift.
 *
 * Resetting the version rather than writing the old value back: the replay already knows
 * every field's planned value and rewrites the whole row, so it restores the columns this
 * run did not type into as well — and it is the one path whose result is read back and
 * reported, so a reset that did not take is visible instead of assumed.
 *
 * Only rows the seed history has heard of, for the same reason the removal is: a record
 * outside the plan has no planned value to be put back to.
 */
export async function releaseEditedRecords(appRoot, handles) {
  const wanted = [...new Set((handles ?? []).flatMap(value => typeof value === 'string' && value
    ? [value]
    : (typeof value?.sentinel === 'string' && value.sentinel ? [value.sentinel] : [])))];
  const direct = (handles ?? []).filter(value => value && typeof value === 'object'
    && typeof value.entity === 'string' && value.entity
    && typeof value.id === 'string' && value.id);
  if (wanted.length === 0 && direct.length === 0) return null;
  const file = databaseFile(appRoot);
  try { await access(file); } catch { return null; }
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const seeded = new Set(
      db.prepare(`SELECT entity, record_id FROM ${AUDIT_TABLE} WHERE action = 'seed-initial-data'`)
        .all()
        .map(row => rowKey({ entity: String(row.entity), id: String(row.record_id) })),
    );
    // `LIKE` with the sentinel as a parameter, over the row's stored JSON. The sentinel is
    // `QA-<Entity>-<epoch>` — generated here, present in no product's own data — so a
    // substring match over `data` cannot reach a row this run did not write.
    const holders = db.prepare(
      `SELECT entity, id, version FROM ${RECORDS_TABLE} WHERE data LIKE ?`,
    );
    const released = [];
    const reset = db.prepare(`UPDATE ${RECORDS_TABLE} SET version = 1 WHERE entity = ? AND id = ?`);
    const versionOf = db.prepare(
      `SELECT version FROM ${RECORDS_TABLE} WHERE entity = ? AND id = ?`,
    );
    for (const entry of direct) {
      if (!seeded.has(rowKey(entry))) continue;
      const row = versionOf.get(entry.entity, entry.id);
      if (!row || Number(row.version) === 1) continue;
      if (reset.run(entry.entity, entry.id).changes > 0) released.push(`${entry.entity}/${entry.id}`);
    }
    for (const sentinel of wanted) {
      for (const row of holders.all(`%${sentinel}%`)) {
        const entry = { entity: String(row.entity), id: String(row.id) };
        // Not seeded, so there is no planned value to restore it to. A `create` flow's own
        // row lands here too and `removeCreatedRecords` is what answers for that one.
        if (!seeded.has(rowKey(entry))) continue;
        // Already replayable. Nothing to release, and reporting it would claim this run
        // repaired something it did not touch.
        if (Number(row.version) === 1) continue;
        const key = `${entry.entity}/${entry.id}`;
        if (released.includes(key)) continue;
        if (reset.run(entry.entity, entry.id).changes > 0) released.push(key);
      }
    }
    return { released };
  } catch (error) {
    return {
      status: 'blocked',
      why: `the edited seed record could not be released: ${String(error?.message ?? error).slice(0, 200)}`,
    };
  } finally {
    db.close();
  }
}
