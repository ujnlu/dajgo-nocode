// Every row the attachment holds is a row the product has.
//
// The model never reads them. `forge data <root> <file>` profiles the attachment into a
// summary carrying at most three redacted sample rows per file -- three, because that is
// enough to decide which column is the identity and what its values look like -- and
// `--apply` imports the rest straight from disk into the fixture plan. The rows never
// enter a context window, so the number of them costs nothing: 83 rows and 8,300 rows are
// the same prompt.
//
// What was missing was anything that checked. `applyIngest` gates its own run on the
// count, and nothing downstream ever compared the source to the seed again -- so a plan
// rewritten afterwards, an entity re-authored by `fixtures`, or an import that was simply
// never run all shipped the same way: a 员工名录 reading `共 3 条记录` over an 83-row
// spreadsheet, with every other gate passing because each was asking a different question.
//
// This asks the only question that catches it, from two files on disk and no model at
// all. It is silent when the numbers agree, which is the common case and costs one JSON
// read; it speaks only when the product is holding less than it was given.

import path from 'node:path';
import { readJson } from './read-json.mjs';

const SUMMARY = '.manus/tabular-data-summary.json';
const MAPPING = 'industry/data-mapping.json';
const PLAN = 'industry/fixture-plan.json';

export async function dataParity(appRoot) {
  const root = path.resolve(appRoot);
  const summary = await readJson(path.join(root, SUMMARY));
  // No attachment, nothing to be short of. Hand-authored fixtures are a different
  // question and `fixtures` owns it.
  if (!summary) return { gate: 'data', status: 'skip', detail: 'no attachment was profiled' };

  const rowsByFile = new Map((summary.files ?? [])
    .map(file => [String(file?.path ?? ''), Number(file?.rows ?? 0)]));
  const mapping = await readJson(path.join(root, MAPPING));
  if (!mapping) {
    return {
      gate: 'data',
      status: 'fail',
      detail: `an attachment was profiled and ${MAPPING} was never written, so none of its `
        + `${[...rowsByFile.values()].reduce((total, rows) => total + rows, 0)} row(s) reached the product`,
    };
  }

  // A file named in `skip` is a decision the mapping recorded; a file named nowhere is
  // caught by `forge data --apply` itself.
  const expected = new Map();
  for (const source of mapping.sources ?? []) {
    const entity = source?.entity;
    const rows = rowsByFile.get(String(source?.path ?? ''));
    if (!entity || !Number.isFinite(rows)) continue;
    expected.set(entity, (expected.get(entity) ?? 0) + rows);
  }
  if (expected.size === 0) {
    return { gate: 'data', status: 'skip', detail: 'the mapping imports no file into an entity' };
  }

  const plan = await readJson(path.join(root, PLAN));
  const seeded = new Map((plan?.entities ?? [])
    .map(entry => [entry.entity, (entry.records ?? []).length]));

  const short = [...expected]
    .map(([entity, rows]) => ({ entity, source: rows, seeded: seeded.get(entity) ?? 0 }))
    .filter(row => row.seeded < row.source);
  if (short.length === 0) {
    return {
      gate: 'data',
      status: 'pass',
      entities: expected.size,
      rows: [...expected.values()].reduce((total, rows) => total + rows, 0),
    };
  }
  return {
    gate: 'data',
    status: 'fail',
    short,
    detail: short
      .map(row => `${row.entity}: ${row.seeded} of ${row.source} row(s) seeded`)
      .join('; '),
    // The number is the whole diagnosis. A seed holding exactly the sample count is the
    // signature of the samples having been copied in as the data.
    ...(short.every(row => row.seeded > 0 && row.seeded <= 3)
      ? {
        SAMPLES_SHIPPED_AS_DATA: 'Every short entity holds three rows or fewer, which is '
          + 'the sample count `forge data` prints for reading. The samples were authored '
          + 'in as the product\'s data and the rest of the attachment was left behind.',
      }
      : {}),
    fix: 'forge data <root> --apply — it imports every row from '
      + 'industry/offline-data/input/ and gates itself on the count. The rows never pass '
      + 'through a prompt, so importing all of them costs exactly what importing three does.',
  };
}

// The other half: an attachment nobody ran `forge data` on at all.
//
// The parity gate above compares a profile against a seed, and it has nothing to compare
// when the profile was never made. A run that was handed a spreadsheet and went straight
// to `fixtures` leaves no trace in `.manus/` -- only the file itself, sitting where it was
// dropped. So this looks for the file. One directory read, reported only when it finds
// something, and never a throw: an unrelated archive beside an app is not a defect, and
// the run is the one that knows which it is.
const DATA_FILE = /\.(?:xlsx?|csv|tsv|numbers|zip)$/iu;
const SKIP_DIR = new Set([
  'node_modules', '.git', 'generated-app', 'industry', 'forge', '.manus', 'local-packs',
  'dist', 'build', '.next', 'coverage',
]);

export async function unprofiledDataFiles(appRoot) {
  const root = path.resolve(appRoot);
  const { readdir, stat } = await import('node:fs/promises');
  const summary = await readJson(path.join(root, SUMMARY));
  if (summary) return [];
  const found = [];
  const walk = async (dir, depth) => {
    if (depth > 2 || found.length >= 12) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.manus') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIR.has(entry.name)) await walk(full, depth + 1);
        continue;
      }
      if (!DATA_FILE.test(entry.name)) continue;
      const size = await stat(full).then(info => info.size, () => 0);
      found.push({ path: path.relative(root, full), bytes: size });
    }
  };
  await walk(root, 0);
  return found;
}
