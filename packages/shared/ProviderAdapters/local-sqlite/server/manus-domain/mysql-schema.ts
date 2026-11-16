// The platform schema, written once in MySQL's own dialect.
//
// ## Why a MySQL file lives in the `local-sqlite` adapter
//
// Because it is cross-dialect machinery, not a SQLite implementation -- the same reason
// `sql-dialect.ts`, `sql-bridge.ts` and `sql-worker.mjs` are its neighbours here. None of
// those four run when `DATABASE_PROVIDER` is unset; all four are read by `database.ts`,
// which is the one file that has to decide, at boot, which backend it is talking to.
//
// The alternative was to keep this in `ProviderAdapters/mysql/`, and it does not work:
// `installDatabaseProvider` lays `local-sqlite` down whole and then copies the `mysql`
// overlay over the top, so the two directories are one directory in a generated app but
// two in this repository -- and `database.ts`, which lives here, cannot statically import
// a file that only exists over there. The overlay is for files that genuinely *differ*
// between the targets, and there is exactly one of those: `migrate.ts`, because `db:push`
// means "assert a local file's integrity" on SQLite and "provision a remote database" on
// MySQL. A schema that only one target reads is additive, not different, so it belongs in
// the shared directory where the code that reads it can see it.
//
// ## What it is for
//
// Every `manus_*` table in this adapter is created by the module that owns it, in SQLite
// dialect, at import time -- `manus_records` in `database.ts`, `manus_webhooks` in
// `webhooks.ts`, and so on for the twenty-odd others. That is fine while the driver is
// `node:sqlite`. It is not fine on MySQL, and not because of syntax alone: several of those
// declarations mean something different once MySQL parses them, and a few mean nothing at
// all. Rather than translate 30 `CREATE TABLE` statements at runtime and hope the
// translation is faithful, this module states the MySQL schema directly, applies it before
// any domain module runs, and lets the SQLite declarations that follow become no-ops --
// every one of them is `IF NOT EXISTS`, and the table already exists by then.
//
// What actually differs, and why each choice is the one that preserves behaviour:
//
//   * `TEXT PRIMARY KEY` is not a key in MySQL. InnoDB refuses a BLOB/TEXT column in a key
//     without a prefix length, so every keyed column becomes `VARCHAR(191)`. 191 is not
//     superstition: 191 * 4 bytes (utf8mb4) = 764, which fits the 767-byte per-column index
//     limit of pre-DYNAMIC row formats, and the composite keys here (`(entity, id)` at 1528
//     bytes, `manus_notifications_account` at 1544) stay well inside InnoDB's 3072-byte
//     index limit.
//
//   * Collation decides whether two ids are the same row. SQLite compares TEXT with BINARY;
//     MySQL's default utf8mb4 collation is case-insensitive, which would silently merge
//     `id='AB-1'` and `id='ab-1'` into one primary key and make `WHERE identifier = ?` match
//     an account the caller did not name. So every key, id, and identifier column carries
//     `COLLATE utf8mb4_bin`. Free text keeps the case-insensitive table default, which is
//     what SQLite's ASCII-folding `LIKE` does anyway -- search stays case-insensitive,
//     identity stays exact.
//
//   * SQLite's partial unique index (`... WHERE dedupe_key IS NOT NULL`) has no MySQL
//     equivalent and needs none: MySQL treats NULLs in a unique index as distinct, so a
//     plain `UNIQUE KEY (dedupe_key)` permits unlimited NULLs and one row per non-NULL key.
//     Same semantics, fewer moving parts.
//
//   * `rowid` is a real column here. `webhooks.ts` reads the audit log with
//     `SELECT rowid ... WHERE rowid > ? ORDER BY rowid ASC` -- that is its replay cursor,
//     and MySQL has no implicit rowid. `manus_audit` therefore declares
//     `rowid BIGINT AUTO_INCREMENT` with its own unique key (InnoDB only requires the
//     auto-increment column to lead *some* index, not the primary one), so those queries
//     run unchanged and keep their monotonic insertion order. `manus_outbox` declares one
//     for the same reason: `notifications.ts` mirrors the outbox on the same cursor, having
//     learnt that `(created_at, id)` cannot order two rows written in one millisecond when
//     the id carries a random suffix.
//
//   * Indexes are declared inline. MySQL 8 has no `CREATE INDEX IF NOT EXISTS`; putting the
//     keys in the `CREATE TABLE` makes the whole schema idempotent under one
//     `IF NOT EXISTS` and portable to both MySQL and MariaDB.
//
//   * Integer-typed epoch milliseconds become `BIGINT`, not `INT`: `Date.now()` passed
//     2^31 milliseconds in 1970 + 24 days, and an `INT` column would truncate every
//     timestamp the product writes.
//
// Columns added by later `ALTER TABLE` in the SQLite modules (`kind`/`options` on
// `manus_assistant_mcp_servers`, `credential_version` on `manus_credentials`, `schedule` on
// `manus_scheduled_runs`) are declared here from the start. Their guards read
// `PRAGMA table_info`, which the dialect layer maps onto `information_schema`; finding the
// column already present, they do nothing.

const TABLE_SUFFIX = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

/** Keys, ids and identifiers: exact, case-sensitive comparison, indexable. */
const KEY = 'VARCHAR(191) COLLATE utf8mb4_bin';

/** From `api-keys.ts`, `integrations.ts` and `retention.ts` -- the same literals their
 *  SQLite DDL interpolates, restated so this module has no imports to drift against. */
const DEFAULT_RATE_LIMIT_PER_MINUTE = 600;
const OUTBOX_MAX_ATTEMPTS = 5;
const RETENTION_TRASH_DAYS = 90;
const RETENTION_AUDIT_DAYS = 365;
const RETENTION_OUTBOX_DAYS = 90;
const RETENTION_ERROR_LOG_DAYS = 7;
const RETENTION_ORPHAN_FILE_DAYS = 30;

function table(name: string, body: string): string {
  return `CREATE TABLE IF NOT EXISTS \`${name}\` (\n${body}\n) ${TABLE_SUFFIX}`;
}

/**
 * Every platform table, in dependency-free order (there are no foreign keys; the domain
 * layer owns referential integrity, exactly as it does on SQLite).
 *
 * Returned as separate statements rather than one script: MySQL's protocol rejects
 * multiple statements per packet unless the connection opts in, and a per-statement list
 * is what lets a caller report which table failed.
 */
export function mysqlSchemaStatements(): string[] {
  return [
    // ---- records, audit, trash -------------------------------------------------------
    table('manus_records', `
  \`entity\` ${KEY} NOT NULL,
  \`id\` ${KEY} NOT NULL,
  \`owner_id\` ${KEY} NULL,
  \`tenant_id\` ${KEY} NULL,
  \`version\` INT NOT NULL DEFAULT 1,
  \`data\` LONGTEXT NOT NULL,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`entity\`, \`id\`),
  KEY \`manus_records_entity_updated\` (\`entity\`, \`updated_at\`),
  KEY \`manus_records_tenant\` (\`entity\`, \`tenant_id\`)`.trim()),

    table('manus_audit', `
  \`rowid\` BIGINT NOT NULL AUTO_INCREMENT,
  \`id\` ${KEY} NOT NULL,
  \`entity\` ${KEY} NOT NULL,
  \`record_id\` ${KEY} NOT NULL,
  \`action\` VARCHAR(191) NOT NULL,
  \`actor_id\` ${KEY} NOT NULL,
  \`at\` BIGINT NOT NULL,
  \`detail\` LONGTEXT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`manus_audit_rowid\` (\`rowid\`),
  KEY \`manus_audit_at\` (\`at\`, \`id\`),
  KEY \`manus_audit_entity_at\` (\`entity\`, \`at\`, \`id\`)`.trim()),

    table('manus_trash', `
  \`entity\` ${KEY} NOT NULL,
  \`id\` ${KEY} NOT NULL,
  \`snapshot\` LONGTEXT NOT NULL,
  \`deleted_by\` VARCHAR(191) NOT NULL,
  \`deleted_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`entity\`, \`id\`)`.trim()),

    table('manus_autonumber_reservations', `
  \`scope\` ${KEY} NOT NULL,
  \`value\` ${KEY} NOT NULL,
  PRIMARY KEY (\`scope\`, \`value\`)`.trim()),

    table('manus_eval_subjects', `
  \`identifier\` ${KEY} NOT NULL,
  \`entity\` ${KEY} NOT NULL,
  \`row_id\` ${KEY} NOT NULL,
  PRIMARY KEY (\`identifier\`)`.trim()),

    table('manus_seed_history', `
  \`seed_key\` ${KEY} NOT NULL,
  \`applied_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`seed_key\`)`.trim()),

    // ---- accounts and credentials ----------------------------------------------------
    table('manus_accounts', `
  \`id\` ${KEY} NOT NULL,
  \`identifier\` ${KEY} NOT NULL,
  \`display_name\` VARCHAR(255) NOT NULL DEFAULT '',
  \`email\` VARCHAR(255) NOT NULL DEFAULT '',
  \`role\` VARCHAR(191) NOT NULL,
  \`status\` VARCHAR(64) NOT NULL DEFAULT 'active',
  \`source\` VARCHAR(64) NOT NULL DEFAULT 'invite',
  \`password_hash\` VARCHAR(512) NOT NULL DEFAULT '',
  \`credential_version\` INT NOT NULL DEFAULT 1,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  \`last_sign_in_at\` BIGINT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`manus_accounts_identifier\` (\`identifier\`)`.trim()),

    table('manus_account_invites', `
  \`token_hash\` ${KEY} NOT NULL,
  \`account_id\` ${KEY} NOT NULL,
  \`created_by\` VARCHAR(191) NOT NULL,
  \`created_at\` BIGINT NOT NULL,
  \`expires_at\` BIGINT NOT NULL,
  \`accepted_at\` BIGINT NULL,
  PRIMARY KEY (\`token_hash\`),
  KEY \`manus_account_invites_account\` (\`account_id\`)`.trim()),

    table('manus_security_audit', `
  \`id\` ${KEY} NOT NULL,
  \`actor_id\` VARCHAR(191) NOT NULL,
  \`identifier\` VARCHAR(191) NOT NULL,
  \`action\` VARCHAR(191) NOT NULL,
  \`at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`)`.trim()),

    table('manus_credentials', `
  \`identifier\` ${KEY} NOT NULL,
  \`password_hash\` VARCHAR(512) NOT NULL,
  \`pin_hash\` VARCHAR(512) NOT NULL,
  \`credential_version\` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (\`identifier\`)`.trim()),

    table('manus_totp', `
  \`identifier\` ${KEY} NOT NULL,
  \`secret_ciphertext\` LONGTEXT NOT NULL,
  \`enabled\` INT NOT NULL DEFAULT 0,
  \`recovery_hashes\` VARCHAR(4096) NOT NULL DEFAULT '[]',
  \`last_step\` BIGINT NOT NULL DEFAULT 0,
  \`created_at\` BIGINT NOT NULL,
  \`confirmed_at\` BIGINT NULL,
  PRIMARY KEY (\`identifier\`)`.trim()),

    table('manus_api_keys', `
  \`id\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`key_hash\` ${KEY} NOT NULL,
  \`prefix\` VARCHAR(64) NOT NULL,
  \`role\` VARCHAR(191) NOT NULL,
  \`expires_at\` BIGINT NULL,
  \`enabled\` INT NOT NULL DEFAULT 1,
  \`rate_limit\` INT NOT NULL DEFAULT ${DEFAULT_RATE_LIMIT_PER_MINUTE},
  \`last_used_at\` BIGINT NULL,
  \`created_by\` VARCHAR(191) NOT NULL,
  \`created_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`manus_api_keys_key_hash\` (\`key_hash\`)`.trim()),

    // ---- webhooks --------------------------------------------------------------------
    table('manus_webhooks', `
  \`id\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`url\` VARCHAR(2048) NOT NULL,
  \`secret_ciphertext\` LONGTEXT NOT NULL,
  \`events\` VARCHAR(4096) NOT NULL DEFAULT '["*"]',
  \`enabled\` INT NOT NULL DEFAULT 1,
  \`failures\` INT NOT NULL DEFAULT 0,
  \`paused\` INT NOT NULL DEFAULT 0,
  \`created_by\` VARCHAR(191) NOT NULL,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  \`since_rowid\` BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (\`id\`)`.trim()),

    table('manus_webhook_deliveries', `
  \`id\` ${KEY} NOT NULL,
  \`event_id\` ${KEY} NOT NULL,
  \`webhook_id\` ${KEY} NOT NULL,
  \`event\` VARCHAR(191) NOT NULL,
  \`payload\` LONGTEXT NOT NULL,
  \`status\` VARCHAR(32) NOT NULL,
  \`attempts\` INT NOT NULL DEFAULT 0,
  \`next_at\` BIGINT NULL,
  \`response_status\` INT NULL,
  \`response_summary\` VARCHAR(1024) NULL,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`manus_webhook_deliveries_due\` (\`status\`, \`next_at\`),
  KEY \`manus_webhook_deliveries_webhook\` (\`webhook_id\`, \`created_at\`)`.trim()),

    table('manus_webhook_cursor', `
  \`id\` INT NOT NULL,
  \`audit_rowid\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`manus_webhook_cursor_singleton\` CHECK (\`id\` = 1)`.trim()),

    // ---- files, notifications, outbox ------------------------------------------------
    table('manus_files', `
  \`id\` ${KEY} NOT NULL,
  \`sha256\` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  \`mime\` VARCHAR(255) NOT NULL,
  \`size\` BIGINT NOT NULL,
  \`name\` VARCHAR(512) NOT NULL,
  \`location\` LONGTEXT NOT NULL,
  \`entity\` ${KEY} NULL,
  \`record_id\` ${KEY} NULL,
  \`field\` VARCHAR(191) NULL,
  \`created_by\` VARCHAR(191) NOT NULL,
  \`created_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`manus_files_sha256\` (\`sha256\`),
  KEY \`manus_files_record\` (\`entity\`, \`record_id\`)`.trim()),

    table('manus_notifications', `
  \`id\` ${KEY} NOT NULL,
  \`account_id\` ${KEY} NOT NULL,
  \`title\` VARCHAR(512) NOT NULL,
  \`body\` VARCHAR(4096) NOT NULL DEFAULT '',
  \`link\` VARCHAR(2048) NULL,
  \`kind\` VARCHAR(64) NOT NULL DEFAULT 'system',
  \`dedupe_key\` ${KEY} NULL,
  \`created_at\` BIGINT NOT NULL,
  \`read_at\` BIGINT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`manus_notifications_account\` (\`account_id\`, \`read_at\`, \`created_at\`, \`id\`),
  UNIQUE KEY \`manus_notifications_dedupe\` (\`dedupe_key\`)`.trim()),

    table('manus_notification_cursors', `
  \`source\` ${KEY} NOT NULL,
  \`at\` BIGINT NOT NULL DEFAULT 0,
  \`id\` VARCHAR(191) NOT NULL DEFAULT '',
  \`seq\` BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (\`source\`)`.trim()),

    table('manus_outbox', `
  \`rowid\` BIGINT NOT NULL AUTO_INCREMENT,
  \`id\` ${KEY} NOT NULL,
  \`integration\` VARCHAR(191) NOT NULL,
  \`kind\` VARCHAR(64) NOT NULL,
  \`adapter\` VARCHAR(191) NOT NULL DEFAULT '',
  \`dedupe_key\` ${KEY} NULL,
  \`title\` VARCHAR(512) NOT NULL,
  \`body\` LONGTEXT NOT NULL,
  \`payload\` VARCHAR(8192) NOT NULL DEFAULT '{}',
  \`status\` VARCHAR(32) NOT NULL DEFAULT 'pending',
  \`attempts\` INT NOT NULL DEFAULT 0,
  \`max_attempts\` INT NOT NULL DEFAULT ${OUTBOX_MAX_ATTEMPTS},
  \`next_attempt_at\` BIGINT NULL,
  \`last_error\` LONGTEXT NULL,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`manus_outbox_rowid\` (\`rowid\`),
  UNIQUE KEY \`manus_outbox_dedupe\` (\`dedupe_key\`),
  KEY \`manus_outbox_due\` (\`status\`, \`next_attempt_at\`)`.trim()),

    // ---- plans, subscription, retention ----------------------------------------------
    table('manus_plans', `
  \`id\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`seat_limit\` INT NULL,
  \`record_limit\` INT NULL,
  \`storage_limit_bytes\` BIGINT NULL,
  \`features\` VARCHAR(4096) NOT NULL DEFAULT '{}',
  \`price_note\` VARCHAR(255) NOT NULL DEFAULT '',
  \`sort_order\` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (\`id\`)`.trim()),

    table('manus_subscription', `
  \`id\` ${KEY} NOT NULL,
  \`plan_id\` VARCHAR(191) NOT NULL,
  \`status\` VARCHAR(32) NOT NULL DEFAULT 'active',
  \`expires_at\` BIGINT NULL,
  \`payment_adapter\` VARCHAR(64) NOT NULL DEFAULT 'manual',
  \`pending_change\` VARCHAR(4096) NULL,
  \`changed_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`)`.trim()),

    table('manus_retention', `
  \`id\` ${KEY} NOT NULL,
  \`trash_days\` INT NOT NULL DEFAULT ${RETENTION_TRASH_DAYS},
  \`audit_days\` INT NOT NULL DEFAULT ${RETENTION_AUDIT_DAYS},
  \`outbox_days\` INT NOT NULL DEFAULT ${RETENTION_OUTBOX_DAYS},
  \`error_log_days\` INT NOT NULL DEFAULT ${RETENTION_ERROR_LOG_DAYS},
  \`orphan_file_days\` INT NOT NULL DEFAULT ${RETENTION_ORPHAN_FILE_DAYS},
  \`last_sweep_at\` BIGINT NULL,
  \`last_sweep_detail\` VARCHAR(8192) NOT NULL DEFAULT '{}',
  \`updated_at\` BIGINT NOT NULL,
  \`updated_by\` VARCHAR(191) NOT NULL DEFAULT '',
  PRIMARY KEY (\`id\`)`.trim()),

    // ---- scheduling and idempotency --------------------------------------------------
    table('manus_scheduled_runs', `
  \`job_id\` ${KEY} NOT NULL,
  \`local_day\` VARCHAR(32) NOT NULL,
  \`daily_at\` VARCHAR(32) NOT NULL,
  \`timezone\` VARCHAR(64) NOT NULL,
  \`completed_at\` BIGINT NOT NULL,
  \`affected\` INT NOT NULL,
  \`schedule\` VARCHAR(255) NULL,
  PRIMARY KEY (\`job_id\`, \`local_day\`)`.trim()),

    table('manus_action_idempotency', `
  \`idempotency_key\` ${KEY} NOT NULL,
  \`fingerprint\` VARCHAR(191) NOT NULL,
  \`status\` VARCHAR(32) NOT NULL,
  \`result\` LONGTEXT NULL,
  \`created_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`idempotency_key\`)`.trim()),

    // ---- assistant -------------------------------------------------------------------
    table('manus_assistant_settings', `
  \`account_key\` ${KEY} NOT NULL,
  \`provider\` VARCHAR(191) NOT NULL,
  \`protocol\` VARCHAR(64) NOT NULL,
  \`base_url\` VARCHAR(1024) NOT NULL,
  \`model\` VARCHAR(255) NOT NULL,
  \`key_ciphertext\` LONGTEXT NOT NULL,
  \`key_hint\` VARCHAR(64) NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`account_key\`)`.trim()),

    table('manus_assistant_secret', `
  \`id\` INT NOT NULL,
  \`secret\` VARCHAR(255) NOT NULL,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`manus_assistant_secret_singleton\` CHECK (\`id\` = 1)`.trim()),

    table('manus_assistant_profiles', `
  \`id\` ${KEY} NOT NULL,
  \`account_key\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`provider\` VARCHAR(191) NOT NULL,
  \`protocol\` VARCHAR(64) NOT NULL,
  \`base_url\` VARCHAR(1024) NOT NULL,
  \`model\` VARCHAR(255) NOT NULL,
  \`key_ciphertext\` LONGTEXT NOT NULL,
  \`key_hint\` VARCHAR(64) NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`manus_assistant_profiles_account\` (\`account_key\`, \`updated_at\`)`.trim()),

    table('manus_assistant_active', `
  \`account_key\` ${KEY} NOT NULL,
  \`profile_id\` VARCHAR(191) NOT NULL,
  PRIMARY KEY (\`account_key\`)`.trim()),

    table('manus_assistant_skills', `
  \`id\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`description\` VARCHAR(2048) NOT NULL DEFAULT '',
  \`body\` LONGTEXT NOT NULL,
  \`enabled\` INT NOT NULL DEFAULT 1,
  \`allowed_roles\` VARCHAR(4096) NOT NULL DEFAULT '[]',
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`)`.trim()),

    table('manus_assistant_mcp_servers', `
  \`id\` ${KEY} NOT NULL,
  \`kind\` VARCHAR(32) NOT NULL DEFAULT 'http',
  \`name\` VARCHAR(255) NOT NULL,
  \`url\` VARCHAR(2048) NOT NULL,
  \`headers_ciphertext\` LONGTEXT NOT NULL,
  \`enabled\` INT NOT NULL DEFAULT 1,
  \`allowed_roles\` VARCHAR(4096) NOT NULL DEFAULT '[]',
  \`options\` VARCHAR(8192) NOT NULL DEFAULT '{}',
  \`updated_at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`)`.trim()),

    // ---- health and the template's own user table ------------------------------------
    table('manus_health_probe', `
  \`id\` INT NOT NULL,
  \`at\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`manus_health_probe_singleton\` CHECK (\`id\` = 1)`.trim()),

    // `server/db.ts` owns this one. It is here because it has the same problem as the rest
    // -- `INTEGER PRIMARY KEY AUTOINCREMENT` is SQLite-only spelling, and `open_id` is a
    // unique TEXT column that MySQL cannot index without a length.
    table('users', `
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`open_id\` ${KEY} NOT NULL,
  \`name\` VARCHAR(255) NULL,
  \`email\` VARCHAR(255) NULL,
  \`login_method\` VARCHAR(64) NULL,
  \`role\` VARCHAR(191) NOT NULL DEFAULT 'user',
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL,
  \`last_signed_in\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`users_open_id\` (\`open_id\`)`.trim()),
  ];
}

/**
 * The table names this module is authoritative for -- derived from the statements, so the
 * two can never disagree.
 */
export function mysqlSchemaTables(): string[] {
  return mysqlSchemaStatements().map(statement => {
    const match = /CREATE TABLE IF NOT EXISTS `([^`]+)`/u.exec(statement);
    if (!match) throw new Error(`Unparseable schema statement: ${statement.slice(0, 60)}`);
    return match[1];
  });
}

const OWNED = new Set(mysqlSchemaTables());

/**
 * Does this SQL, written by a domain module in SQLite dialect, declare a table or index
 * that `mysqlSchemaStatements()` has already created correctly?
 *
 * The facade uses this to drop such statements on the floor instead of translating them.
 * Translating would be the worse answer twice over: it would have to reproduce the
 * collation, width and key-prefix decisions documented at the top of this file, and it
 * would do so from a SQLite declaration that does not contain them.
 *
 * Deliberately narrow. It matches only `CREATE TABLE`/`CREATE INDEX` naming a table this
 * module owns; a product's own `CREATE TABLE` still reaches the dialect translator.
 */
export function isPlatformSchemaStatement(sql: string): boolean {
  const trimmed = sql.trim().replace(/;\s*$/u, '');
  const create = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?([A-Za-z0-9_]+)[`"']?/iu.exec(trimmed);
  if (create) return OWNED.has(create[1]);
  const index = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?[A-Za-z0-9_]+[`"']?\s+ON\s+[`"']?([A-Za-z0-9_]+)[`"']?/iu.exec(trimmed);
  if (index) return OWNED.has(index[1]);
  return false;
}

type SchemaExecutor = { exec(sql: string): void };

/**
 * Create everything, in order. Each statement is `IF NOT EXISTS`, so this is safe to run on
 * every boot and safe to run concurrently with another process doing the same.
 */
export function applyMysqlSchema(database: SchemaExecutor): void {
  for (const statement of mysqlSchemaStatements()) database.exec(statement);
}

/**
 * Split a script into statements, respecting quoting.
 *
 * `exec()` in the domain layer is handed whole scripts, not single statements -- the block
 * in `database.ts` declares six tables and three indexes in one call. Somebody has to cut
 * them apart before they reach a driver that takes one statement per round trip, and doing
 * it with `sql.split(';')` is the version that works until a product writes a default value
 * or a `LIKE` pattern containing a semicolon and then silently truncates its own schema.
 *
 * So: quote-aware. Single quotes, double quotes and backticks all suppress the separator,
 * with both SQL's doubled-quote escape (`''`) and MySQL's backslash escape recognised
 * inside them, and with line comments (`--`, `#`) and C-style block comments skipped whole.
 */
export function splitSqlStatements(script: string): string[] {
  const statements: string[] = [];
  let current = '';
  let index = 0;
  while (index < script.length) {
    const character = script[index];
    if (character === "'" || character === '"' || character === '`') {
      const quote = character;
      current += character;
      index += 1;
      while (index < script.length) {
        const inner = script[index];
        // Backslash escapes are MySQL's (and not standard SQL's), but the domain layer's
        // SQL is written for a driver that honours them, so they are honoured here too.
        if (inner === '\\' && quote !== '`' && index + 1 < script.length) {
          current += inner + script[index + 1];
          index += 2;
          continue;
        }
        if (inner === quote) {
          // A doubled quote is a literal quote, not the end of the string.
          if (script[index + 1] === quote) {
            current += inner + inner;
            index += 2;
            continue;
          }
          current += inner;
          index += 1;
          break;
        }
        current += inner;
        index += 1;
      }
      continue;
    }
    if ((character === '-' && script[index + 1] === '-') || character === '#') {
      const end = script.indexOf('\n', index);
      index = end === -1 ? script.length : end + 1;
      current += ' ';
      continue;
    }
    if (character === '/' && script[index + 1] === '*') {
      const end = script.indexOf('*/', index + 2);
      index = end === -1 ? script.length : end + 2;
      current += ' ';
      continue;
    }
    if (character === ';') {
      if (current.trim() !== '') statements.push(current.trim());
      current = '';
      index += 1;
      continue;
    }
    current += character;
    index += 1;
  }
  if (current.trim() !== '') statements.push(current.trim());
  return statements;
}

/**
 * The statements of `script` that still need running on MySQL: everything except the
 * SQLite-dialect declarations of tables this module already created.
 *
 * An empty array means the whole script was platform schema and the call is a no-op --
 * which is what happens on every boot for the twenty-odd `domainDatabase.exec` blocks that
 * open each domain module.
 */
export function stripPlatformSchema(script: string): string[] {
  return splitSqlStatements(script).filter(statement => !isPlatformSchemaStatement(statement));
}
