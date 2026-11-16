#!/usr/bin/env node
// A backup you can take while the app is running.
//
//   npm run backup                 # or: node scripts/backup.mjs
//   node scripts/backup.mjs --keep 30
//   docker compose exec app node scripts/backup.mjs
//
// Why not `cp app.sqlite backup.sqlite`: the database runs in WAL mode, so at any moment
// part of the committed state lives in `app.sqlite-wal` and not in `app.sqlite`. A plain
// file copy of a live WAL database is a copy of a *torn* database — it restores, it opens,
// and it is missing the last however-many transactions. That failure is silent, which is
// the worst property a backup can have.
//
// So this uses SQLite's own online backup: `backup()` from `node:sqlite` where the runtime
// has it, and `VACUUM INTO` where it does not. Both read through the WAL and produce a
// single consistent file, without blocking writers for the duration.
//
// Attachments are copied too. They are content-addressed (`.data/files/<sha256>`) and
// never rewritten in place, so the copy is made with hard links where the filesystem
// allows it: a second backup of 4GB of attachments costs kilobytes, and deleting an old
// backup does not touch the bytes a newer one still points at.

import { cpSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_KEEP = 7;

function parseArguments(argv) {
  const options = { keep: Number(process.env.BACKUP_KEEP) || DEFAULT_KEEP, copyFiles: false, quiet: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--keep') { options.keep = Number(argv[index + 1]); index += 1; continue; }
    if (argument.startsWith('--keep=')) { options.keep = Number(argument.slice('--keep='.length)); continue; }
    if (argument === '--copy-files') { options.copyFiles = true; continue; }
    if (argument === '--quiet') { options.quiet = true; continue; }
    if (argument === '--help' || argument === '-h') {
      process.stdout.write(`Usage: node scripts/backup.mjs [--keep N] [--copy-files] [--quiet]

  --keep N        keep the N most recent backups (default ${DEFAULT_KEEP}, or $BACKUP_KEEP); 0 keeps all
  --copy-files    copy attachment bytes instead of hard-linking them
  --quiet         print only the backup path
`);
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${argument}`);
  }
  if (!Number.isFinite(options.keep) || options.keep < 0) throw new Error('--keep expects a non-negative number');
  return options;
}

export function dataRoot() {
  return process.env.APP_DATA_DIR ? path.resolve(process.env.APP_DATA_DIR) : path.resolve('.data');
}

// `2026-09-11T14-32-05-118Z` — sortable, and legal on every filesystem (no colons).
//
// The milliseconds are not decoration. With second resolution, two backups taken in the
// same second land on the same name, and the second one fails on its *attachments*
// (`linkSync` refuses an existing target, and the copy fallback then finds src and dest
// are the same inode) after having already overwritten the database — a half-written
// backup reported as an error. Measured, not imagined; it happened on the first run.
export function stamp(now = new Date()) {
  return now.toISOString().replace(/[:.]/gu, '-');
}

/** Hard-link a tree, falling back to a byte copy per file when the filesystem refuses. */
function linkTree(from, to) {
  mkdirSync(to, { recursive: true });
  let linked = 0;
  let copied = 0;
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      const nested = linkTree(source, target);
      linked += nested.linked;
      copied += nested.copied;
      continue;
    }
    if (!entry.isFile()) continue;
    if (existsSync(target)) continue;
    try { linkSync(source, target); linked += 1; }
    catch { cpSync(source, target); copied += 1; }
  }
  return { linked, copied };
}

function directoryBytes(root) {
  let total = 0;
  if (!existsSync(root)) return 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) { total += directoryBytes(target); continue; }
    try { total += statSync(target).size; } catch { /* gone between readdir and stat */ }
  }
  return total;
}

/** Backups are `<stamp>.sqlite` plus an optional `<stamp>-files/` beside it. */
export function listBackups(root = path.join(dataRoot(), 'backups')) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter(name => /^\d{4}-\d{2}-\d{2}T[\d-]+Z\.sqlite$/u.test(name))
    .sort()
    .reverse()
    .map(name => ({
      name,
      database: path.join(root, name),
      files: path.join(root, `${name.replace(/\.sqlite$/u, '')}-files`),
      at: statSync(path.join(root, name)).mtimeMs,
      bytes: statSync(path.join(root, name)).size,
    }));
}

/** Drop everything past the `keep` most recent. `keep: 0` keeps all of them. */
export function pruneBackups(keep, root = path.join(dataRoot(), 'backups')) {
  if (!keep || keep <= 0) return [];
  const removed = [];
  for (const backup of listBackups(root).slice(keep)) {
    rmSync(backup.database, { force: true });
    rmSync(backup.files, { force: true, recursive: true });
    removed.push(backup.name);
  }
  return removed;
}

async function copyDatabase(source, target) {
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite) throw new Error('This Node has no built-in node:sqlite (needs 22.13 or newer)');
  // Opened read-write on purpose. A read-only connection to a WAL database cannot
  // replay a `-wal` left behind by a process that was killed, so the "safe" flag is
  // exactly what would make a backup taken after a crash miss the last transactions.
  const database = new sqlite.DatabaseSync(source);
  try {
    if (typeof sqlite.backup === 'function') {
      // The online backup API: pages are copied under a read lock that writers can
      // interrupt, and it restarts rather than blocking them.
      await sqlite.backup(database, target);
      return 'backup()';
    }
    // Older runtimes: `VACUUM INTO` is the same guarantee in one statement — a consistent
    // snapshot of the committed state, written compacted.
    database.exec(`VACUUM INTO '${target.replace(/'/gu, "''")}'`);
    return 'VACUUM INTO';
  } finally {
    try { database.close(); } catch { /* already closed */ }
  }
}

export async function runBackup(options = {}) {
  const keep = options.keep ?? DEFAULT_KEEP;
  const root = dataRoot();
  const source = path.join(root, 'app.sqlite');
  if (!existsSync(source)) {
    throw new Error(`No database at ${source}. Set APP_DATA_DIR, or start the app once so it creates one.`);
  }
  const backupsRoot = path.join(root, 'backups');
  mkdirSync(backupsRoot, { recursive: true });
  const at = stamp();
  const target = path.join(backupsRoot, `${at}.sqlite`);
  const method = await copyDatabase(source, target);

  const filesSource = path.join(root, 'files');
  let files = null;
  if (existsSync(filesSource)) {
    const filesTarget = path.join(backupsRoot, `${at}-files`);
    files = options.copyFiles
      ? (cpSync(filesSource, filesTarget, { recursive: true }), { linked: 0, copied: readdirSync(filesTarget).length })
      : linkTree(filesSource, filesTarget);
    files.path = filesTarget;
    files.bytes = directoryBytes(filesTarget);
  }

  return {
    at,
    method,
    database: target,
    databaseBytes: statSync(target).size,
    files,
    pruned: pruneBackups(keep, backupsRoot),
    kept: listBackups(backupsRoot).length,
  };
}

// Only when run directly; importing this file (the tests do) must not write anything.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const result = await runBackup(options);
    if (options.quiet) {
      process.stdout.write(`${result.database}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      process.stdout.write(`\nRestore it with:  node scripts/restore.mjs ${result.at}\n`);
    }
  } catch (error) {
    process.stderr.write(`backup failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
