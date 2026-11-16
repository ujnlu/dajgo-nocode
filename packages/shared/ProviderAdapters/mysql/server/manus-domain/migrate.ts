// `npm run db:push` on the MySQL target.
//
// The SQLite build's migrate script only asserts (`PRAGMA integrity_check`): the file it
// checks was created by importing `database.ts`, and by then every table already exists.
// MySQL cannot work that way. The database is remote, it is provisioned before the app is
// deployed rather than by it, and the twenty-odd `CREATE TABLE` blocks scattered through
// the domain modules are written in a dialect this server does not accept. So this script
// is where the schema is actually created -- run it once against a fresh database, and
// again after any upgrade, exactly like a migration tool.
//
// It then verifies, because "the statements did not error" is not the same claim as "the
// schema is there": it reads `information_schema` back and names any table that is
// missing. `PRAGMA table_info` has no MySQL spelling, and `information_schema.tables` is
// the replacement -- the same substitution the dialect layer makes for the column probes
// in `mcp-servers.ts` and `scheduled-jobs.ts`.
import { domainDatabase } from './database';
import { applyMysqlSchema, mysqlSchemaTables } from './mysql-schema';

applyMysqlSchema(domainDatabase);

const expected = mysqlSchemaTables();
const rows = domainDatabase
  .prepare(
    `SELECT TABLE_NAME AS name FROM information_schema.tables
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${expected.map(() => '?').join(',')})`,
  )
  .all(...expected) as Array<Record<string, unknown>>;

// MySQL's `information_schema` answers in whatever case the server was configured for, and
// mysql2 hands back the alias as written; normalise before comparing so a
// `lower_case_table_names=0` server and a `=1` server give the same verdict.
const present = new Set(rows.map(row => String(row.name ?? row.TABLE_NAME ?? '').toLowerCase()));
const missing = expected.filter(table => !present.has(table.toLowerCase()));
if (missing.length > 0) {
  throw new Error(`MySQL schema is incomplete; missing ${missing.join(', ')}`);
}

console.log(`MySQL schema is ready (${expected.length} tables).`);
