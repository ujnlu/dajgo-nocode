// The attachment's real columns, read at `brief` — the last moment the domain is still one
// payload.
//
// `brief` already finds the attachment: `request-stack.mjs` matches the filename in the
// request's own prose and prints where to go next. What it never did is open it. So the
// `derive` payload — the one authoring turn this flow has — is written blind to the columns
// the product is supposed to hold, and every column-shaped fact discovered afterwards costs
// a `redomain`: the app moves aside, the seed plan is re-planned, the mapping is lost.
//
// Measured on a 24-file archive, 2,478 rows. Three `redomain`s, and all three were column
// shapes that were on disk before the first command ran:
//
//   * an inventory sheet with twenty-six 购买数量（<date>） columns, authored as one field
//   * two roster columns both called 入职日期, and an ice-cream sheet with 在职人数 twice
//   * nine unnamed trailing columns in one file and eighteen in another
//
// That run took 31m35s against a 15-minute budget, of which 2m28s was commands. The
// attachment stage alone — thirteen `data` invocations and those three `redomain`s — was
// nineteen of the thirty-one minutes. None of it was the domain being hard; it was the
// domain being authored against a guess and corrected three times against the file.
//
// What this prints is deliberately not the profile. The profile is ~16k tokens and is
// truncated by the harness (that measurement is `data-profile.mjs`'s reason to exist); what
// an author needs to declare fields is the column *names*, which is a few hundred tokens and
// is paid once. The whole document still lands on disk at `forge/data-profile.json`, which
// is where `data` puts it later and where the skill already tells readers to look.
import { access, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Where the brief-time copy of the attachment is staged, relative to the run root. */
export const PREVIEW_DIR = 'forge/attachment-preview';
export const PROFILE_PATH = 'forge/data-profile.json';

// The request's prose runs into the filename with no separator -- 「请基于档案-原始备份.zip」
// is one unbroken run in Chinese -- so `attachmentFiles` deliberately over-captures rather
// than guessing which leading characters are a verb. The disk settles it: try the phrase,
// then the same phrase with one leading character removed, and stop at the first one that
// exists. An absolute path, which is what a file-mention actually carries, matches at the
// first try; a prose prefix is trimmed a character at a time and costs nothing but `access`.
export function attachmentCandidates(phrase, { limit = 40 } = {}) {
  const text = String(phrase ?? '');
  const candidates = [];
  for (let start = 0; start < Math.min(text.length, limit); start += 1) {
    const candidate = text.slice(start);
    if (candidate.length > 0) candidates.push(candidate);
  }
  return candidates;
}

export async function resolveAttachment(phrase, { cwd = process.cwd(), exists } = {}) {
  const present = exists ?? (async target => access(target).then(() => true, () => false));
  for (const candidate of attachmentCandidates(phrase)) {
    const resolved = path.isAbsolute(candidate) ? candidate : path.resolve(cwd, candidate);
    if (await present(resolved)) return resolved;
  }
  return null;
}

const REPEATED = /_(\d+)$/u;
const UNNAMED = /^unnamed_\d+$/u;

/**
 * The compact inventory: what to declare fields for, and the three shapes that used to cost
 * a `redomain` each, named per file.
 *
 * Bounded on purpose. A file wider than `perFile` prints its first columns and its count —
 * the rest is in the profile on disk, and a payload author reading forty names has already
 * learned the shape.
 */
export function columnInventory(summary, { perFile = 40, files: fileLimit = 40 } = {}) {
  const files = Array.isArray(summary?.files) ? summary.files : [];
  const inventory = files.slice(0, fileLimit).map(file => {
    const names = (Array.isArray(file?.columns) ? file.columns : []).map(column => column?.name);
    // `unnamed_2` ends in `_2` and is not a repeat of anything. Counted in both places it
    // reads as twice the missing fields, which is a worse guess than the one being fixed.
    const repeated = names.filter(name => REPEATED.test(String(name ?? '')) && !UNNAMED.test(String(name ?? '')));
    // A column that holds nothing in any row is not a column.
    //
    // The profile counts `nonEmpty` per column and this block never read it, so a
    // spreadsheet export's trailing padding was reported as `unnamedColumns: 9` — nine
    // fields the author was told to declare, five of which have no value on any of the 105
    // rows. Measured on the archive this failed on: `beverage-statistics.csv` is 17 columns
    // of which 5 are `empty 0/105`, and declaring them is how an entity becomes "mostly
    // numbered placeholder fields" — which `derive` then reports as a bucket, against an
    // author who was following this block's own instruction.
    //
    // Named ones count too: a header with nothing under it produces the same permanently
    // blank column on screen, which is the `column-always-blank` degrade said in another
    // voice.
    // An explicit zero, never an absent count. `?? 0` would read a summary that carries no
    // fill statistics as "every column is empty" and drop every field the author needs —
    // the loudest possible failure from the safest-looking default.
    const empty = (Array.isArray(file?.columns) ? file.columns : [])
      .filter(column => column?.nonEmpty === 0)
      .map(column => column?.name);
    const emptySet = new Set(empty);
    const unnamed = names.filter(name => UNNAMED.test(String(name ?? '')) && !emptySet.has(name));
    return {
      path: file?.path,
      rows: file?.rowCount,
      columnCount: names.length,
      columns: names.slice(0, perFile),
      ...(names.length > perFile ? { columnsOmitted: names.length - perFile } : {}),
      // Said per file rather than left for the reader to spot in a list of 38 names. Each
      // of these is a field the payload needs and would not otherwise have.
      ...(repeated.length > 0 ? { repeatedNames: repeated } : {}),
      ...(unnamed.length > 0 ? { unnamedColumns: unnamed.length } : {}),
      // Reported by name rather than by count: the author has to write `null` for each one
      // in `fieldMap`, and a count would send them back to the profile for the names.
      ...(empty.length > 0
        ? { emptyColumns: empty.slice(0, perFile), ...(empty.length > perFile ? { emptyColumnsOmitted: empty.length - perFile } : {}) }
        : {}),
    };
  });
  return {
    files: inventory,
    ...(files.length > fileLimit ? { filesOmitted: files.length - fileLimit } : {}),
    totals: {
      files: files.length,
      rows: files.reduce((sum, file) => sum + (file?.rowCount ?? 0), 0),
      columns: inventory.reduce((sum, file) => sum + file.columnCount, 0),
    },
  };
}

async function stage(attachment, into) {
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  if (!/\.zip$/iu.test(attachment)) {
    await cp(attachment, /\.(?:csv|tsv)$/iu.test(attachment)
      ? path.join(into, path.basename(attachment))
      : into, { recursive: true });
    return;
  }
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  await promisify(execFile)('unzip', ['-q', '-o', attachment, '-d', into], { maxBuffer: 64 * 1024 * 1024 });
  await rm(path.join(into, '__MACOSX'), { recursive: true, force: true });
}

/**
 * Profile every attachment the request named, or `null` when none of them is on disk.
 *
 * Fails soft at every step. `brief` is the cheapest stage in the flow and a request that
 * mentions a filename which is not there — a PRD quoting an example, a path from another
 * machine — must still get its brief. The old note (confirm the path, then `nocode data`)
 * is what a caller falls back to, and it is still correct.
 */
export async function attachmentInventory(root, namedIn, { cwd = process.cwd(), summarize } = {}) {
  const phrases = Array.isArray(namedIn) ? namedIn : [];
  const resolved = [];
  for (const phrase of phrases) {
    const found = await resolveAttachment(phrase, { cwd });
    if (found && !resolved.includes(found)) resolved.push(found);
  }
  if (resolved.length === 0) return null;
  const into = path.join(root, PREVIEW_DIR);
  try {
    for (const attachment of resolved) await stage(attachment, into);
    const read = summarize ?? await (async () => {
      const { assetPaths } = await import('./lib/assets.mjs');
      const { scripts } = await assetPaths();
      const { summarizeTabularInput } = await import(path.join(scripts, 'tabular-data-pipeline.mjs'));
      return summarizeTabularInput;
    })();
    const summary = await read({ inputRoot: into, sampleLimit: 3 });
    if (!summary?.fileCount) return null;
    await writeFile(path.join(root, PROFILE_PATH), `${JSON.stringify(summary, null, 2)}\n`)
      .catch(() => {});
    return { read: resolved, inventory: columnInventory(summary) };
  } catch {
    // An unreadable archive, a missing `unzip`, a directory of PDFs. None of these is a
    // reason for `brief` to fail, and the fallback note names the command that reports the
    // real cause with the whole stage's error handling behind it.
    return null;
  }
}

/** The attachment block, with the columns folded in when they could be read. */
export function withAttachmentColumns(attachment, profiled) {
  if (!profiled) return attachment;
  return {
    ...attachment,
    readFromDisk: profiled.read,
    columns: profiled.inventory,
    profilePath: PROFILE_PATH,
    // The reason this is printed at `brief` and not left to `data`, said where the decision
    // is taken. `derive` is one authoring turn; `redomain` is the price of a second.
    AUTHOR_AGAINST_THESE: 'These are the product\'s real columns, and `derive` is the one '
      + 'turn that declares fields for them. Declare one field per column the product should '
      + 'hold — a column found after `scaffold` costs a `redomain`, which moves the app '
      + 'aside, re-plans the seed and drops the mapping. Three shapes cost one each on the '
      + 'run this was measured on, and all three are named above: `repeatedNames` is a '
      + 'column whose name occurs twice and needs a *second* field (the values differ — one '
      + 'roster carried two 入职日期); `unnamedColumns` are real columns with no header and '
      + 'need fields of their own; and a run of columns sharing a prefix (购买数量（1.19）, '
      + '购买数量（1.20）, …) is that many fields, not one.\n'
      + '`emptyColumns` are the opposite and want no field at all: they hold no value on any '
      + 'row, so a field for one is a column blank on every record and an entity that reads '
      + 'as a bucket. Map each to `null` in `fieldMap` when the mapping is written — that is '
      + 'what `null` is for, and it is the whole answer for a spreadsheet export\'s trailing '
      + 'padding.\n'
      + 'And a file that is its own ledger is its own entity. Folding several of them into '
      + 'one generic record with `field1`…`field7` and `extra1`…`extra9` is the cheap way '
      + 'through this block and it is paid for on screen: measured on this same 24-file '
      + 'archive, one run declared an entity per ledger and shipped 35 destinations named '
      + '雪糕采购 / 礼盒库存 / 团建费用 / 心愿单, and the next folded them into 3 buckets and '
      + 'shipped 17, whose columns read 原始字段1 / 原始扩展列3. The rows import either way '
      + 'and every gate passes either way — the difference is whether the navigation names '
      + 'the business or names the importer. Bucket only what the business itself keeps in '
      + 'one ledger.',
    note: 'This profile is for reading columns. It locks nothing: `nocode data <root> <the '
      + 'file>` re-stages and re-profiles from the original path, and that is the profile '
      + '`--apply` checksums against. Clean the source files before *that* one.',
  };
}
