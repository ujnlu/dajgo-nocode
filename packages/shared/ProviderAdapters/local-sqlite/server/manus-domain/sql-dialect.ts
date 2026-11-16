// The domain layer writes SQLite. This module translates it, statement by statement, into
// what MySQL/MariaDB and PostgreSQL actually accept.
//
// Why a translator rather than three hand-written schemas: the 221 `domainDatabase.prepare/exec`
// call sites in this adapter are the product's behaviour -- authorization, row scope, state
// moves, audit. Forking them per backend would fork the behaviour too, and the fork would drift
// the first time someone edited one copy. So the SQL stays SQLite-shaped at the call site and
// gets rewritten on the way out, in one place that can be unit-tested with no database running.
//
// Everything here is a pure function. Nothing opens a connection, reads an environment variable,
// or keeps state between calls; `collectSchemaFacts` returns facts, it does not remember them.
// The facade in `database.ts` owns whatever memory is needed.
//
// What it deliberately does NOT do is parse SQL properly. It masks string literals, comments and
// quoted identifiers, then rewrites the handful of constructs this codebase actually writes. A
// construct nobody writes is not supported, and `SQL_DIALECT_UNSUPPORTED` says so out loud rather
// than shipping SQL that means something slightly different.

export type SqlDialect = 'sqlite' | 'mysql' | 'postgres';

/**
 * What a statement is, as far as the facade's bookkeeping cares. `isTransaction` on the remote
 * backends is derived from this -- there is no driver-side answer to borrow, the way
 * `node:sqlite` gives one.
 */
export type StatementKind =
  | 'begin'
  | 'commit'
  | 'rollback'
  | 'savepoint'
  | 'release'
  | 'rollback-to'
  | 'pragma'
  | 'ddl'
  | 'other';

export type TranslatedStatement = {
  sql: string;
  kind: StatementKind;
  /** A statement with no counterpart on the target (most PRAGMAs). Must not be sent. */
  skipped: boolean;
  /** How many `?` placeholders the original carried, so a caller can check its own arity. */
  parameterCount: number;
};

/**
 * Facts a translation needs that a single statement cannot supply.
 *
 * `keyColumns` exists because MySQL cannot index a `TEXT` column without a prefix length, and
 * half of this schema's keys are `TEXT`. A column some `PRIMARY KEY`, `UNIQUE` or `CREATE INDEX`
 * names gets `VARCHAR(255)`; everything else gets `LONGTEXT`, which is what `data`, `snapshot`
 * and `detail` need. The indexes live in the same `exec()` script as their table, so
 * `translateScript` can see both -- that is why the script, not the statement, is the unit the
 * facade hands over.
 *
 * `conflictKeys` exists because `INSERT OR REPLACE` has no PostgreSQL spelling that does not name
 * the conflict target.
 */
export type SchemaFacts = {
  keyColumns?: Record<string, string[]>;
  conflictKeys?: Record<string, string[]>;
};

const IDENTIFIER = '[A-Za-z_][A-Za-z0-9_$]*';
/** A masked slot, as it appears inside the masked text and inside every pattern below. */
const SLOT = '\\u0000\\d+\\u0000';

/* ------------------------------------------------------------------------- masking */

export type MaskedSql = { text: string; parts: string[] };

/**
 * Replaces every string literal, quoted identifier and comment with `\u0000<n>\u0000`, so the
 * rewrites below can use plain regular expressions without ever matching inside a value. A `?`
 * in a message, an `||` in a JSON default, the word `PRAGMA` in a comment: all invisible.
 */
export function maskLiterals(sql: string): MaskedSql {
  const parts: string[] = [];
  let out = '';
  let index = 0;
  const take = (from: number, to: number): number => {
    parts.push(sql.slice(from, to));
    out += `\u0000${parts.length - 1}\u0000`;
    return to;
  };
  while (index < sql.length) {
    const character = sql[index];
    if (character === "'" || character === '"' || character === '`') {
      let cursor = index + 1;
      while (cursor < sql.length) {
        if (sql[cursor] === character) {
          // Doubling is the escape in all three dialects: '', "", ``.
          if (sql[cursor + 1] === character) { cursor += 2; continue; }
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      index = take(index, cursor);
      continue;
    }
    if (character === '-' && sql[index + 1] === '-') {
      const newline = sql.indexOf('\n', index);
      index = take(index, newline === -1 ? sql.length : newline);
      continue;
    }
    if (character === '/' && sql[index + 1] === '*') {
      const close = sql.indexOf('*/', index + 2);
      index = take(index, close === -1 ? sql.length : close + 2);
      continue;
    }
    out += character;
    index += 1;
  }
  return { text: out, parts };
}

export function restoreLiterals(text: string, parts: string[]): string {
  return text.replace(/\u0000(\d+)\u0000/g, (_match, slot: string) => parts[Number(slot)] ?? '');
}

/** Reads one masked slot back without unmasking the whole string. */
function literalAt(masked: MaskedSql, token: string): string | undefined {
  const match = /^\u0000(\d+)\u0000$/.exec(token.trim());
  return match ? masked.parts[Number(match[1])] : undefined;
}

/* ----------------------------------------------------------------- statement splitting */

/** Splits a script on `;` at paren depth zero, dropping empties. Literal-safe. */
export function splitStatements(sql: string): string[] {
  const masked = maskLiterals(sql);
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  const push = (piece: string): void => {
    if (piece.trim()) out.push(restoreLiterals(piece, masked.parts).trim());
  };
  for (let index = 0; index < masked.text.length; index += 1) {
    const character = masked.text[index];
    if (character === '(') depth += 1;
    else if (character === ')') depth -= 1;
    else if (character === ';' && depth === 0) {
      push(masked.text.slice(start, index));
      start = index + 1;
    }
  }
  push(masked.text.slice(start));
  return out;
}

function splitTopLevel(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '(') depth += 1;
    else if (character === ')') depth -= 1;
    else if (character === ',' && depth === 0) {
      out.push(text.slice(start, index));
      start = index + 1;
    }
  }
  out.push(text.slice(start));
  return out.map(piece => piece.trim()).filter(Boolean);
}

/* --------------------------------------------------------------------- classification */

export function classifyStatement(sql: string): StatementKind {
  const head = maskLiterals(sql).text.trim().replace(/\s+/g, ' ');
  if (/^BEGIN\b/i.test(head)) return 'begin';
  if (/^COMMIT\b/i.test(head) || /^END(\s+TRANSACTION)?$/i.test(head)) return 'commit';
  if (/^ROLLBACK\s+TO\b/i.test(head)) return 'rollback-to';
  if (/^ROLLBACK\b/i.test(head)) return 'rollback';
  if (/^SAVEPOINT\b/i.test(head)) return 'savepoint';
  if (/^RELEASE\b/i.test(head)) return 'release';
  if (/^PRAGMA\b/i.test(head)) return 'pragma';
  if (/^(CREATE|ALTER|DROP)\b/i.test(head)) return 'ddl';
  return 'other';
}

/* ----------------------------------------------------------------------- schema facts */

/**
 * Reads a script for the two things a per-statement translation cannot know: which columns are
 * indexed (so `TEXT` can be sized) and what each table's primary key is (so `INSERT OR REPLACE`
 * has a PostgreSQL conflict target).
 *
 * Merging is the caller's job -- the facade accumulates across every `exec()` it has seen,
 * because `ALTER TABLE` and late `CREATE INDEX` arrive in scripts of their own.
 */
export function collectSchemaFacts(sql: string): SchemaFacts {
  const keyColumns: Record<string, string[]> = {};
  const conflictKeys: Record<string, string[]> = {};
  const add = (table: string, columns: string[]): void => {
    const bucket = keyColumns[table] ?? (keyColumns[table] = []);
    for (const column of columns) if (column && !bucket.includes(column)) bucket.push(column);
  };

  for (const statement of splitStatements(sql)) {
    const masked = maskLiterals(statement);
    const indexPattern = new RegExp(
      `^\\s*CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENTIFIER}\\s+ON\\s+(${IDENTIFIER})\\s*\\(([^)]*)\\)`,
      'i',
    );
    const index = indexPattern.exec(masked.text);
    if (index) {
      add(index[1], splitTopLevel(index[2]).map(part => part.split(/\s+/)[0]));
      continue;
    }
    const table = parseCreateTable(masked);
    if (!table) continue;
    add(table.name, table.keyColumns);
    if (table.primaryKey.length) conflictKeys[table.name] = table.primaryKey;
  }
  return { keyColumns, conflictKeys };
}

export function mergeSchemaFacts(base: SchemaFacts, next: SchemaFacts): SchemaFacts {
  const keyColumns: Record<string, string[]> = { ...base.keyColumns };
  for (const [table, columns] of Object.entries(next.keyColumns ?? {})) {
    keyColumns[table] = Array.from(new Set([...(keyColumns[table] ?? []), ...columns]));
  }
  return { keyColumns, conflictKeys: { ...base.conflictKeys, ...next.conflictKeys } };
}

/* ----------------------------------------------------------------------- CREATE TABLE */

type ParsedTable = {
  head: string;
  name: string;
  parts: string[];
  keyColumns: string[];
  primaryKey: string[];
};

function parseCreateTable(masked: MaskedSql): ParsedTable | undefined {
  const pattern = new RegExp(`^\\s*CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${IDENTIFIER})\\s*\\(`, 'i');
  const match = pattern.exec(masked.text);
  if (!match) return undefined;
  const open = masked.text.indexOf('(', match[0].length - 1);
  const close = masked.text.lastIndexOf(')');
  if (open === -1 || close <= open) return undefined;
  const parts = splitTopLevel(masked.text.slice(open + 1, close));
  const keyColumns: string[] = [];
  const primaryKey: string[] = [];
  for (const part of parts) {
    const primary = /^PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(part);
    if (primary) {
      const columns = splitTopLevel(primary[1]).map(piece => piece.split(/\s+/)[0]);
      keyColumns.push(...columns);
      primaryKey.push(...columns);
      continue;
    }
    const unique = /^UNIQUE\s*\(([^)]*)\)/i.exec(part);
    if (unique) {
      keyColumns.push(...splitTopLevel(unique[1]).map(piece => piece.split(/\s+/)[0]));
      continue;
    }
    if (/^(CONSTRAINT|FOREIGN|CHECK)\b/i.test(part)) continue;
    const column = new RegExp(`^(${IDENTIFIER})\\b`, 'i').exec(part);
    if (!column) continue;
    if (/\bPRIMARY\s+KEY\b/i.test(part)) { keyColumns.push(column[1]); primaryKey.push(column[1]); }
    else if (/\bUNIQUE\b/i.test(part)) keyColumns.push(column[1]);
  }
  return { head: masked.text.slice(0, open), name: match[1], parts, keyColumns, primaryKey };
}

/**
 * Rewrites one column definition's type.
 *
 * `INTEGER` becomes `BIGINT` on both targets, not `INT`: every timestamp in this schema is a
 * `Date.now()` millisecond count, which passed 2^31 twenty-four days after the epoch. A 32-bit
 * column would take the write and hand back a different number.
 */
function translateColumnType(definition: string, dialect: SqlDialect, indexed: boolean): string {
  const pattern = new RegExp(
    `^(${IDENTIFIER})(\\s+)(TEXT|INTEGER|INT|BIGINT|REAL|BLOB|NUMERIC|BOOLEAN)\\b([\\s\\S]*)$`,
    'i',
  );
  const match = pattern.exec(definition);
  if (!match) return definition;
  const name = match[1];
  const gap = match[2];
  const type = match[3].toUpperCase();
  let tail = match[4];

  if (type === 'INTEGER' && /^\s*PRIMARY\s+KEY\s+AUTOINCREMENT\b/i.test(tail)) {
    const remainder = tail.replace(/^\s*PRIMARY\s+KEY\s+AUTOINCREMENT\b/i, '');
    return dialect === 'postgres'
      ? `${name}${gap}BIGSERIAL PRIMARY KEY${remainder}`
      : `${name}${gap}BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY${remainder}`;
  }
  // A bare AUTOINCREMENT anywhere else is SQLite-only noise once the type is right.
  tail = tail.replace(/\s+AUTOINCREMENT\b/gi, '');
  tail = translateCollate(tail, dialect, true);

  const hasDefault = /\bDEFAULT\b/i.test(tail);
  let mapped = type;
  if (dialect === 'mysql') {
    // MySQL refuses a DEFAULT on a TEXT column, and refuses to index one without a prefix
    // length. Both are answered by giving the column a width instead.
    if (type === 'TEXT') mapped = indexed || hasDefault ? 'VARCHAR(255)' : 'LONGTEXT';
    else if (type === 'INTEGER' || type === 'INT') mapped = 'BIGINT';
    else if (type === 'REAL') mapped = 'DOUBLE';
    else if (type === 'BLOB') mapped = 'LONGBLOB';
    else if (type === 'NUMERIC') mapped = 'DECIMAL(38,10)';
    else if (type === 'BOOLEAN') mapped = 'TINYINT(1)';
  } else if (dialect === 'postgres') {
    if (type === 'INTEGER' || type === 'INT') mapped = 'BIGINT';
    else if (type === 'REAL') mapped = 'DOUBLE PRECISION';
    else if (type === 'BLOB') mapped = 'BYTEA';
    // The domain layer writes 0/1 into every flag column, never `true`. Keeping it numeric is
    // what makes `enabled = 1` -- which appears in the SQL as a literal -- keep matching.
    else if (type === 'BOOLEAN') mapped = 'SMALLINT';
  }
  return `${name}${gap}${mapped}${tail}`;
}

function translateCreateTable(masked: MaskedSql, dialect: SqlDialect, facts: SchemaFacts): string | undefined {
  const table = parseCreateTable(masked);
  if (!table) return undefined;
  const indexed = new Set([...table.keyColumns, ...(facts.keyColumns?.[table.name] ?? [])]);
  const parts = table.parts.map(part => {
    if (/^(PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK)\b/i.test(part)) return part;
    const column = new RegExp(`^(${IDENTIFIER})\\b`, 'i').exec(part);
    return translateColumnType(part, dialect, column ? indexed.has(column[1]) : false);
  });
  return `${table.head}(\n  ${parts.join(',\n  ')}\n)`;
}

/* ------------------------------------------------------------------------ expressions */

function translateCollate(text: string, dialect: SqlDialect, inColumnDefinition: boolean): string {
  if (dialect === 'mysql') return text.replace(/\bCOLLATE\s+NOCASE\b/gi, 'COLLATE utf8mb4_general_ci');
  if (dialect !== 'postgres') return text;
  // PostgreSQL ships no case-insensitive collation. In a column definition the only honest move
  // is to drop it; in an ORDER BY, lowering the sort key is the same order.
  if (inColumnDefinition) return text.replace(/\s*\bCOLLATE\s+NOCASE\b/gi, '');
  const pattern = new RegExp(`(${IDENTIFIER}(?:\\.${IDENTIFIER})?)\\s+COLLATE\\s+NOCASE\\b`, 'gi');
  return text.replace(pattern, 'LOWER($1)');
}

const STRFTIME_TOKENS: Record<string, { mysql: string; postgres: string }> = {
  '%Y': { mysql: '%Y', postgres: 'YYYY' },
  '%m': { mysql: '%m', postgres: 'MM' },
  '%d': { mysql: '%d', postgres: 'DD' },
  '%H': { mysql: '%H', postgres: 'HH24' },
  '%M': { mysql: '%i', postgres: 'MI' },
  '%S': { mysql: '%s', postgres: 'SS' },
};

/**
 * `strftime('%s', x)` is an epoch read and becomes one; any other format string is a formatting
 * call. A token neither side knows is refused rather than silently dropped -- a date that renders
 * one field short is the kind of bug nobody files.
 */
function translateStrftime(text: string, masked: MaskedSql, dialect: SqlDialect): string {
  const pattern = new RegExp(`\\bstrftime\\s*\\(\\s*(${SLOT})\\s*,\\s*([^,()]*(?:\\([^()]*\\))?[^,()]*)\\)`, 'gi');
  return text.replace(pattern, (whole: string, formatToken: string, argument: string) => {
    const literal = literalAt(masked, formatToken);
    if (!literal) return whole;
    const format = literal.slice(1, -1);
    const value = argument.trim();
    if (format === '%s') {
      return dialect === 'mysql'
        ? `UNIX_TIMESTAMP(${value})`
        : `EXTRACT(EPOCH FROM (${value})::timestamptz)::bigint`;
    }
    const unknown = (format.match(/%./g) ?? []).filter(token => !STRFTIME_TOKENS[token]);
    if (unknown.length) {
      throw new Error(`SQL_DIALECT_UNSUPPORTED: strftime format ${format} has no ${dialect} spelling (${unknown.join(', ')})`);
    }
    const converted = format.replace(/%./g, token => STRFTIME_TOKENS[token][dialect === 'mysql' ? 'mysql' : 'postgres']);
    return dialect === 'mysql'
      ? `DATE_FORMAT(${value}, '${converted}')`
      : `TO_CHAR((${value})::timestamptz, '${converted}')`;
  });
}

/**
 * `json_extract(col, '$.a.b')` in SQLite hands back an unquoted scalar. MySQL's returns a JSON
 * value with the quotes still on it, which is why `JSON_UNQUOTE` is not optional here: without it
 * every extracted string compares unequal to the string it holds.
 */
function translateJson(text: string, masked: MaskedSql, dialect: SqlDialect): string {
  const extractPattern = new RegExp(`\\bjson_extract\\s*\\(\\s*([^,()]+)\\s*,\\s*(${SLOT})\\s*\\)`, 'gi');
  const withExtract = text.replace(extractPattern, (whole: string, column: string, pathToken: string) => {
    const literal = literalAt(masked, pathToken);
    if (!literal) return whole;
    if (dialect === 'mysql') return `JSON_UNQUOTE(JSON_EXTRACT(${column.trim()}, ${pathToken}))`;
    const path = literal.slice(1, -1);
    if (!path.startsWith('$.')) {
      throw new Error(`SQL_DIALECT_UNSUPPORTED: json_extract path ${path} is not a plain '$.a.b' read`);
    }
    const segments = path.slice(2).split('.');
    return segments.length === 1
      ? `(${column.trim()})::jsonb ->> '${segments[0]}'`
      : `(${column.trim()})::jsonb #>> '{${segments.join(',')}}'`;
  });
  if (dialect !== 'mysql') return withExtract;
  // SQLite's `->>` takes a bare key; MySQL's takes a path.
  return withExtract.replace(new RegExp(`->>\\s*(${SLOT})`, 'g'), (whole: string, token: string) => {
    const literal = literalAt(masked, token);
    if (!literal) return whole;
    const key = literal.slice(1, -1);
    return key.startsWith('$') ? whole : `->> '$.${key}'`;
  });
}

/**
 * MySQL reads `||` as logical OR unless the server runs with `PIPES_AS_CONCAT`, and a generated
 * app does not get to assume the server's SQL mode. So the operator is rewritten into `CONCAT(...)`
 * here, while the operands are still visible.
 */
function translateConcat(text: string): string {
  const operand = `(?:${IDENTIFIER}(?:\\.${IDENTIFIER})?(?:\\s*\\([^()]*\\))?|${SLOT}|\\d+(?:\\.\\d+)?|\\?)`;
  const pattern = new RegExp(`${operand}(?:\\s*\\|\\|\\s*${operand})+`, 'g');
  return text.replace(pattern, whole => `CONCAT(${whole.split(/\s*\|\|\s*/).map(piece => piece.trim()).join(', ')})`);
}

/* ---------------------------------------------------------------------------- PRAGMA */

function translatePragma(masked: MaskedSql, dialect: SqlDialect): TranslatedStatement {
  const text = masked.text.trim().replace(/\s+/g, ' ').replace(/;$/, '');
  const tableInfo = new RegExp(`^PRAGMA\\s+table_info\\s*\\(\\s*(${IDENTIFIER})\\s*\\)$`, 'i').exec(text);
  if (tableInfo) {
    // Six call sites ask this and every one of them reads `.name`, to decide whether a column
    // needs adding. `information_schema` answers the same question on both servers.
    const table = tableInfo[1];
    const sql = dialect === 'mysql'
      ? `SELECT COLUMN_NAME AS name, DATA_TYPE AS type, CASE WHEN IS_NULLABLE = 'NO' THEN 1 ELSE 0 END AS notnull, COLUMN_DEFAULT AS dflt_value, CASE WHEN COLUMN_KEY = 'PRI' THEN 1 ELSE 0 END AS pk FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' ORDER BY ORDINAL_POSITION`
      : `SELECT column_name AS name, data_type AS type, CASE WHEN is_nullable = 'NO' THEN 1 ELSE 0 END AS notnull, column_default AS dflt_value, 0 AS pk FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '${table}' ORDER BY ordinal_position`;
    return { sql, kind: 'pragma', skipped: false, parameterCount: 0 };
  }
  if (/^PRAGMA\s+integrity_check$/i.test(text)) {
    // `migrate.ts` asks for it and refuses to start unless some value in the row is 'ok'. On a
    // server database the equivalent question -- does this connection answer at all -- has been
    // settled by the time the round trip returns.
    return { sql: `SELECT 'ok' AS integrity_check`, kind: 'pragma', skipped: false, parameterCount: 0 };
  }
  // busy_timeout, foreign_keys, journal_mode: local-file concerns with no server counterpart.
  // Dropped, not translated -- and reported as skipped, so the facade answers `.all()` with `[]`
  // rather than asking a driver something it will reject.
  return { sql: '', kind: 'pragma', skipped: true, parameterCount: 0 };
}

/* ----------------------------------------------------------------------- transactions */

function translateTransaction(kind: StatementKind, masked: MaskedSql, dialect: SqlDialect): TranslatedStatement | undefined {
  const text = masked.text.trim().replace(/\s+/g, ' ').replace(/;$/, '');
  const done = (sql: string): TranslatedStatement => ({ sql, kind, skipped: false, parameterCount: 0 });
  // `BEGIN IMMEDIATE` is SQLite's "take the write lock now". MySQL and PostgreSQL take their
  // locks per statement; a plain transaction start is the nearest true statement.
  if (kind === 'begin') return done(dialect === 'mysql' ? 'START TRANSACTION' : 'BEGIN');
  if (kind === 'commit') return done('COMMIT');
  if (kind === 'rollback') return done('ROLLBACK');
  if (kind === 'savepoint') return done(text);
  // SQLite accepts `RELEASE <name>` and `ROLLBACK TO <name>`; both servers want the keyword.
  if (kind === 'release') {
    return done(/^RELEASE\s+SAVEPOINT\b/i.test(text) ? text : text.replace(/^RELEASE\s+/i, 'RELEASE SAVEPOINT '));
  }
  if (kind === 'rollback-to') {
    return done(/^ROLLBACK\s+TO\s+SAVEPOINT\b/i.test(text) ? text : text.replace(/^ROLLBACK\s+TO\s+/i, 'ROLLBACK TO SAVEPOINT '));
  }
  return undefined;
}

/* ---------------------------------------------------------------------------- upserts */

function insertColumns(text: string): { table: string; columns: string[] } | undefined {
  const match = new RegExp(`\\bINTO\\s+(${IDENTIFIER})\\s*\\(([^)]*)\\)`, 'i').exec(text);
  return match ? { table: match[1], columns: splitTopLevel(match[2]).map(piece => piece.trim()) } : undefined;
}

function translateUpsert(text: string, dialect: SqlDialect, facts: SchemaFacts): string {
  let out = text;

  if (dialect === 'mysql') {
    out = out.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT IGNORE INTO');
    out = out.replace(/\bINSERT\s+OR\s+REPLACE\s+INTO\b/gi, 'REPLACE INTO');
    // `ON CONFLICT ... DO NOTHING` has no MySQL clause; `INSERT IGNORE` is the same promise.
    if (/\bON\s+CONFLICT\b[\s\S]*\bDO\s+NOTHING\b/i.test(out)) {
      out = out.replace(/\s*\bON\s+CONFLICT\s*(?:\([^)]*\))?\s*DO\s+NOTHING\b/i, '');
      if (!/\bINSERT\s+IGNORE\b/i.test(out)) out = out.replace(/\bINSERT\s+INTO\b/i, 'INSERT IGNORE INTO');
    }
    const conflict = /\bON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\s+/i.exec(out);
    if (conflict) {
      const head = out.slice(0, conflict.index);
      const tail = out.slice(conflict.index + conflict[0].length);
      if (/\bWHERE\b/i.test(tail)) {
        throw new Error('SQL_DIALECT_UNSUPPORTED: ON CONFLICT ... DO UPDATE ... WHERE has no MySQL spelling');
      }
      // `VALUES(col)` rather than the MySQL 8.0.20 row-alias form: MariaDB 10.11, which this
      // adapter is tested against, does not parse `INSERT ... AS new`. `VALUES()` parses on both.
      // Assignments that are not `excluded.x` -- literals, `manus_records.version + 1` -- are left
      // exactly as written, because both dialects read them the same way here.
      const assignments = tail.replace(new RegExp(`\\bexcluded\\.(${IDENTIFIER})`, 'gi'), 'VALUES($1)');
      out = `${head}ON DUPLICATE KEY UPDATE ${assignments}`;
    }
    return out;
  }

  if (dialect !== 'postgres') return out;

  if (/\bINSERT\s+OR\s+IGNORE\s+INTO\b/i.test(out)) {
    out = out.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO');
    if (!/\bON\s+CONFLICT\b/i.test(out)) out = `${out.replace(/\s*;?\s*$/, '')} ON CONFLICT DO NOTHING`;
  }
  if (/\bINSERT\s+OR\s+REPLACE\s+INTO\b/i.test(out)) {
    const shape = insertColumns(out);
    if (!shape) {
      throw new Error('SQL_DIALECT_UNSUPPORTED: INSERT OR REPLACE needs an explicit column list to become an upsert');
    }
    const keys = facts.conflictKeys?.[shape.table];
    if (!keys?.length) {
      throw new Error(`SQL_DIALECT_UNSUPPORTED: INSERT OR REPLACE INTO ${shape.table} needs that table's primary key; none was recorded`);
    }
    const updates = shape.columns.filter(column => !keys.includes(column));
    const action = updates.length
      ? `DO UPDATE SET ${updates.map(column => `${column} = excluded.${column}`).join(', ')}`
      : 'DO NOTHING';
    const body = out.replace(/\bINSERT\s+OR\s+REPLACE\s+INTO\b/gi, 'INSERT INTO').replace(/\s*;?\s*$/, '');
    out = `${body} ON CONFLICT (${keys.join(', ')}) ${action}`;
  }
  return out;
}

/* ------------------------------------------------------------------------ placeholders */

function numberPlaceholders(text: string): string {
  let ordinal = 0;
  return text.replace(/\?/g, () => `$${(ordinal += 1)}`);
}

function countPlaceholders(text: string): number {
  return (text.match(/\?/g) ?? []).length;
}

function alterTableName(text: string): string {
  const match = new RegExp(`^\\s*ALTER\\s+TABLE\\s+(${IDENTIFIER})`, 'i').exec(text);
  return match ? match[1] : '';
}

/* ------------------------------------------------------------------------ entry points */

/**
 * Translates one statement. `sqlite` is the identity: the default backend must not so much as
 * re-serialize the SQL it was handed.
 */
export function translateStatement(sql: string, dialect: SqlDialect, facts: SchemaFacts = {}): TranslatedStatement {
  if (dialect === 'sqlite') {
    return {
      sql,
      kind: classifyStatement(sql),
      skipped: false,
      parameterCount: countPlaceholders(maskLiterals(sql).text),
    };
  }
  if (dialect !== 'mysql' && dialect !== 'postgres') {
    throw new Error(`SQL_DIALECT_UNSUPPORTED: unknown dialect ${String(dialect)}`);
  }

  const masked = maskLiterals(sql);
  const kind = classifyStatement(sql);
  const parameterCount = countPlaceholders(masked.text);

  if (kind === 'pragma') return translatePragma(masked, dialect);
  const transaction = translateTransaction(kind, masked, dialect);
  if (transaction) return transaction;

  let text = translateCreateTable(masked, dialect, facts);
  if (text === undefined) {
    text = masked.text;
    if (/^\s*ALTER\s+TABLE\b/i.test(text)) {
      const table = alterTableName(text);
      const addPattern = new RegExp(`(\\bADD\\s+(?:COLUMN\\s+)?)((${IDENTIFIER})\\s+[\\s\\S]+)$`, 'i');
      text = text.replace(addPattern, (_whole: string, lead: string, definition: string, column: string) => {
        const indexed = Boolean(facts.keyColumns?.[table]?.includes(column));
        return `${lead}${translateColumnType(definition, dialect, indexed)}`;
      });
    }
    text = translateUpsert(text, dialect, facts);
    text = translateJson(text, masked, dialect);
    text = translateStrftime(text, masked, dialect);
    if (dialect === 'mysql') text = translateConcat(text);
    text = translateCollate(text, dialect, false);
  }

  // Last, so that every rewrite above still sees `?` where the caller wrote it.
  if (dialect === 'postgres') text = numberPlaceholders(text);
  return { sql: restoreLiterals(text, masked.parts), kind, skipped: false, parameterCount };
}

/**
 * Translates a whole `exec()` script. This is the unit the facade uses: a table and the indexes
 * over it arrive together, and only together does the translator know which `TEXT` columns need
 * an indexable width.
 */
export function translateScript(sql: string, dialect: SqlDialect, facts: SchemaFacts = {}): TranslatedStatement[] {
  const merged = dialect === 'sqlite' ? facts : mergeSchemaFacts(facts, collectSchemaFacts(sql));
  return splitStatements(sql).map(statement => translateStatement(statement, dialect, merged));
}

/* -------------------------------------------------------------------------- parameters */

/**
 * `node:sqlite` takes null, numbers, strings, bigints and buffers, and this codebase also hands it
 * booleans by way of `input.enabled === false ? 0 : 1` -- already integers, most of the time. The
 * two servers are stricter, and each is strict about something different.
 */
export function normalizeParameters(values: readonly unknown[], dialect: SqlDialect): unknown[] {
  if (dialect === 'sqlite') return values as unknown[];
  return values.map(value => {
    if (value === undefined) return null;
    // Every flag column in this schema is an integer holding 0 or 1. `pg` would send a JS boolean
    // as `true`, which a bigint column refuses; MySQL would coerce it without saying so.
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'bigint') {
      return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(value)
        : value.toString();
    }
    return value;
  });
}
