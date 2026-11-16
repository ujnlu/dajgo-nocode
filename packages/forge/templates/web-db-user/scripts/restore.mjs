#!/usr/bin/env node
// Put a backup back.
//
//   node scripts/restore.mjs                       # lists what there is to restore
//   node scripts/restore.mjs 2026-09-11T14-32-05-118Z  # by stamp
//   node scripts/restore.mjs /path/to/file.sqlite  # or by path
//
// **Stop the app first.** A restore replaces `app.sqlite` under a running process, which
// keeps its own open handle and its own page cache — the process would go on serving the
// old database and then write it back over the new one. This script cannot detect that
// reliably (there is no lock file to look at), so it refuses without `--yes` and says so
// here rather than discovering it afterwards.
//
// Nothing is deleted. The current database is moved aside to
// `app.sqlite.replaced-<stamp>` (with its `-wal`/`-shm`), and the current attachments to
// `files.replaced-<stamp>/`, so a restore of the wrong backup is itself undoable.

import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { dataRoot, listBackups, stamp } from './backup.mjs';

function parseArguments(argv) {
  const options = { target: null, yes: false, skipFiles: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--yes' || argument === '-y') { options.yes = true; continue; }
    if (argument === '--skip-files') { options.skipFiles = true; continue; }
    if (argument === '--help' || argument === '-h') {
      process.stdout.write(`Usage: node scripts/restore.mjs <stamp|path> [--yes] [--skip-files]

  <stamp|path>   a backup stamp (2026-09-11T14-32-05-118Z) or a path to a .sqlite file
  --yes          proceed; without it the script only reports what it would do
  --skip-files   restore the database only, leaving the current attachments in place

Stop the app before restoring, and start it again afterwards.
`);
      process.exit(0);
    }
    if (argument.startsWith('-')) throw new Error(`Unknown argument: ${argument}`);
    if (options.target) throw new Error('Give one backup, not two');
    options.target = argument;
  }
  return options;
}

/** A stamp names a backup in the data directory; anything with a separator is a path. */
export function resolveBackup(target, root = dataRoot()) {
  if (!target) return null;
  const backupsRoot = path.join(root, 'backups');
  const direct = /[\\/]/u.test(target) || target.endsWith('.sqlite')
    ? path.resolve(target)
    : path.join(backupsRoot, `${target}.sqlite`);
  if (!existsSync(direct)) return null;
  const base = direct.replace(/\.sqlite$/u, '');
  return { database: direct, files: `${base}-files`, name: path.basename(direct) };
}

function moveAside(target, suffix) {
  if (!existsSync(target)) return null;
  const parked = `${target}.replaced-${suffix}`;
  renameSync(target, parked);
  return parked;
}

export function runRestore(options) {
  const root = dataRoot();
  const backup = resolveBackup(options.target, root);
  if (!backup) {
    const available = listBackups(path.join(root, 'backups'));
    const lines = available.length === 0
      ? ['No backups in ' + path.join(root, 'backups') + '. Run: node scripts/backup.mjs']
      : ['Backups in ' + path.join(root, 'backups') + ':', ...available.map(item =>
        `  ${item.name.replace(/\.sqlite$/u, '')}   ${(item.bytes / 1048576).toFixed(1)} MB   ${new Date(item.at).toISOString()}`)];
    throw new Error(`${options.target ? `No backup named ${options.target}.\n\n` : ''}${lines.join('\n')}`);
  }

  const database = path.join(root, 'app.sqlite');
  const files = path.join(root, 'files');
  const willRestoreFiles = !options.skipFiles && existsSync(backup.files);

  if (!options.yes) {
    return {
      dryRun: true,
      from: backup.database,
      wouldReplace: database,
      wouldReplaceFiles: willRestoreFiles ? files : null,
      note: 'Nothing was changed. Stop the app, then run the same command with --yes.',
    };
  }

  const suffix = stamp();
  mkdirSync(root, { recursive: true });
  // The WAL and the shared-memory index belong to the database being replaced. Leaving
  // them next to a restored file is how a restore ends up serving a mix of the two.
  const parked = {
    database: moveAside(database, suffix),
    wal: moveAside(`${database}-wal`, suffix),
    shm: moveAside(`${database}-shm`, suffix),
    files: null,
  };
  cpSync(backup.database, database);

  let restoredFiles = 0;
  if (willRestoreFiles) {
    parked.files = moveAside(files, suffix);
    mkdirSync(files, { recursive: true });
    for (const entry of readdirSync(backup.files, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      cpSync(path.join(backup.files, entry.name), path.join(files, entry.name));
      restoredFiles += 1;
    }
  }

  return {
    dryRun: false,
    from: backup.database,
    database,
    databaseBytes: statSync(database).size,
    restoredFiles,
    parked,
    note: 'Start the app. Delete the .replaced-* copies once you are satisfied.',
  };
}

/** Used by the checks: undo a restore by putting the parked copies back. */
export function undoRestore(parked) {
  for (const [name, target] of Object.entries(parked ?? {})) {
    if (!target || !existsSync(target)) continue;
    const original = target.replace(/\.replaced-[^.]+$/u, '');
    rmSync(original, { force: true, recursive: true });
    renameSync(target, original);
    void name;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = runRestore(parseArguments(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
