import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SENSITIVE_HEADER = /(?:^|_)(?:id|name|email|phone|mobile|address|account|card|passport|identity|ssn)(?:$|_)/iu;
const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const PHONE_VALUE = /^\+?[\d\s()-]{7,}$/u;
// `2025-06-16` is digits and dashes and ten characters long, so it matched PHONE_VALUE
// and every date column in every attached file came back `[REDACTED]`. The date format
// is the single thing a mapping author most needs to see in a sample row -- whether the
// ledger says `2025-06-16`, `20250702` or `1.16` decides which field it can be mapped
// onto -- and redaction hid exactly that while claiming the file had been read.
const DATE_VALUE = /^\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?$|^\d{1,2}[-/.]\d{1,2}$|^\d{8}$/u;

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Exported so a caller can scan every row of every mapped file when the import throws.
// `materializeTabularImport` stops at the first offending row, which is correct for an
// import and wrong for a report: a 24-file attachment failed one row at a time across
// five rounds of a measured run.
export function parseCsv(text) {
  // Excel writes a UTF-8 BOM, and every CSV a Chinese-language user attaches has one.
  // Left in, it fuses onto the first header: the column is `\uFEFF序号`, not `序号`, and
  // `sourceRecord['序号']` is `undefined` for every row in the file. A mapping author
  // cannot see the difference -- the character is zero-width -- so the mapping reads
  // correct, `mappedIdentity` returns '' for all 987 rows, and the importer reports
  // "row 693 lacks 序号" against a column that is populated in every row. One recorded
  // run rewrote `identityColumns` twice against that message before it was killed.
  // Stripped here, at the one place both the profiler and the importer parse through,
  // because a BOM is never a column name and never data.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field.length === 0) quoted = true;
    else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field.replace(/\r$/u, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/u, ''));
    rows.push(row);
  }
  return rows.filter(candidate => candidate.some(value => value.length > 0));
}

async function csvPaths(root) {
  const output = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) output.push(absolute);
    }
  }
  await visit(root);
  return output.sort((left, right) => left.localeCompare(right, 'en'));
}

function inferType(values) {
  const populated = values.filter(value => value !== '');
  if (populated.length === 0) return 'empty';
  if (populated.every(value => /^-?(?:\d+|\d*\.\d+)$/u.test(value))) return 'number';
  if (populated.every(value => /^(?:true|false|yes|no)$/iu.test(value))) return 'boolean';
  if (populated.every(value => !Number.isNaN(Date.parse(value)) && /[-/:T]/u.test(value))) return 'date';
  return 'string';
}

function redact(header, value) {
  if (value === '') return '';
  if (DATE_VALUE.test(value)) return value.length > 120 ? `${value.slice(0, 117)}...` : value;
  if (SENSITIVE_HEADER.test(header) || EMAIL_VALUE.test(value) || PHONE_VALUE.test(value)) {
    return '[REDACTED]';
  }
  return value.length > 120 ? `${value.slice(0, 117)}...` : value;
}

// A spreadsheet's header row is not a set of keys, and a `fieldMap` is a JSON object.
//
// Three shapes break that assumption, and all three are in every real export. A header
// carries leading spaces Excel put there (` 月份`). Two columns share a name — a roster
// with 入职日期 twice, an inventory with 购买数量（9.9）twice. And a trailing block of
// columns has no name at all: one measured archive had nine blank headers in one file and
// eighteen in another.
//
// Keyed verbatim, the first two lose data in silence. `Object.fromEntries` keeps the last
// pair, so the *first* 入职日期 column's values are gone from every row and no guard can
// see it: `unmappedHeaders` asks whether each header is a `fieldMap` key, both copies of a
// duplicate name answer yes to the same entry, and the product ships a column the source
// filled and the app does not have. The third is worse than lossy — it is inexpressible.
// Nine columns named `""` are one JSON key, so no mapping exists that imports more than
// one of them, and the author cannot write a legal answer.
//
// So the names are made distinct here, once, at the one place both the profiler and the
// importer read a table: trimmed, blanks named by position, repeats suffixed. The profile
// prints these names and the mapping is written against them, which is what makes the file
// describable. Measured on the run this comes from: the operator worked this out, rewrote
// all 24 CSVs by hand to do exactly this renaming, invalidated the import receipt doing so,
// re-profiled, and then re-keyed every entry of a 500-line mapping because the trim had
// moved them too — three `redomain`s and roughly nineteen minutes of a thirty-one minute
// run, for a rename this function does in a millisecond.
export function normalizeHeaders(rawHeaders) {
  const seen = new Map();
  const names = [];
  const renamed = [];
  let blanks = 0;
  for (const raw of rawHeaders) {
    const trimmed = String(raw ?? '').trim();
    const base = trimmed || `unnamed_${blanks += 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    const name = count === 1 ? base : `${base}_${count}`;
    names.push(name);
    if (name !== String(raw ?? '')) renamed.push({ from: String(raw ?? ''), to: name });
  }
  // A mapping already on disk was written against the raw names, and a run that has one is
  // mid-flight. Aliased rather than migrated -- but only where the raw name is unambiguous,
  // because aliasing a name two columns share is the defect above wearing the fix's clothes.
  const ambiguous = new Set(
    rawHeaders.filter((raw, index) => rawHeaders.indexOf(raw) !== index).map(String),
  );
  const aliases = new Map();
  for (const [index, raw] of rawHeaders.entries()) {
    const key = String(raw ?? '');
    if (key === names[index] || ambiguous.has(key) || key.trim() === '') continue;
    aliases.set(key, names[index]);
  }
  return { names, renamed, aliases };
}

/** One CSV as the table every reader of it should see: distinct column names, and the rows. */
export function tableOf(text) {
  const [rawHeaders = [], ...rows] = parseCsv(text);
  const { names, renamed, aliases } = normalizeHeaders(rawHeaders);
  return { headers: names, rawHeaders, rows, renamed, aliases };
}

export function rowsAsObjects(headers, rows, aliases = null) {
  return rows.map(values => {
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
    // The raw name resolves to the same cell, so a mapping written before this normalization
    // keeps importing. Never the other way round: a normalized name is what the profile
    // prints, and it always wins.
    if (aliases) {
      for (const [raw, name] of aliases) {
        if (!Object.hasOwn(record, raw)) record[raw] = record[name] ?? '';
      }
    }
    return record;
  });
}

/** Whether a column is accounted for, under the name the profile prints or the raw one. */
export function columnIsMapped(source, name, rawName) {
  const fieldMap = source?.fieldMap ?? {};
  return Object.hasOwn(fieldMap, name) || (rawName !== undefined && Object.hasOwn(fieldMap, rawName));
}

export async function summarizeTabularInput({ inputRoot, sampleLimit = 5 }) {
  const resolvedRoot = path.resolve(inputRoot);
  const boundedSampleLimit = Math.max(3, Math.min(5, Number(sampleLimit) || 5));
  const files = [];
  for (const absolutePath of await csvPaths(resolvedRoot)) {
    const bytes = await readFile(absolutePath);
    const { headers, rows, renamed, aliases } = tableOf(bytes.toString('utf8'));
    const objects = rowsAsObjects(headers, rows, aliases);
    files.push({
      path: path.relative(resolvedRoot, absolutePath).split(path.sep).join('/'),
      sha256: digest(bytes),
      rowCount: rows.length,
      headers,
      // Printed because the name in the mapping now differs from the name in Excel, and a
      // reader who cannot see why will "correct" it back and meet the unmapped-column guard.
      ...(renamed.length > 0 ? { renamedColumns: renamed } : {}),
      columns: headers.map(header => {
        const values = objects.map(record => record[header] ?? '');
        return {
          name: header,
          nonEmpty: values.filter(Boolean).length,
          empty: values.filter(value => !value).length,
          distinctCount: new Set(values.filter(Boolean)).size,
          inferredType: inferType(values),
          sensitive: SENSITIVE_HEADER.test(header),
        };
      }),
      samples: objects.slice(0, boundedSampleLimit).map(record => Object.fromEntries(
        headers.map(header => [header, redact(header, record[header] ?? '')]),
      )),
    });
  }
  return {
    schemaVersion: 1,
    policy: 'model-context-summary-only',
    sampleLimit: boundedSampleLimit,
    fileCount: files.length,
    totalRows: files.reduce((sum, file) => sum + file.rowCount, 0),
    files,
  };
}

function requireMapping(mapping) {
  if (mapping?.schemaVersion !== 1 || !Array.isArray(mapping.sources) || mapping.sources.length === 0) {
    throw new Error('TABULAR_MAPPING_INVALID: schemaVersion 1 and sources are required');
  }
  return mapping;
}

// The identity a record is filed under, from one column or several joined.
//
// One column is not always enough on real data. A purchase ledger's most identifying
// column is the item name, and the same item is bought in March and again in June --
// `validateFixturePlan` rejects the pair, correctly, because two records that cannot be
// told apart are two records nobody can act on. `identityColumns` says which columns
// together make the row unique, and the join is recorded rather than guessed.
// A name for `identityColumns` is looked up in the row first and in `constants` second,
// so a fact about the *file* can be part of the identity.
//
// Without that half, two files feeding one entity can be impossible to tell apart in the
// mapping language: a measured run mapped `monthly-expense-2025.csv` and
// `monthly-expense-2026.csv` onto one 月度费用, both carrying 月份 = 1月…12月, and no
// combination of source columns makes those 32 rows distinct — the year is in the file
// name and in no column. `constants` already existed for exactly that kind of fact ("a
// department, a currency, a source tag") and could not reach the identity, so the only
// exit the run found was to write a synthetic unique column into every CSV and make it
// the sole identity. That is how `beverages.csv:2` ended up printed as a record's name on
// every surface of a delivered product. With this, the mapping says
// `constants: {"year": "2025"}, identityColumns: ["year", " 月份"]` and the record is
// called `2025 · 1月`.
export function identityColumnsOf(source) {
  return Array.isArray(source?.identityColumns) && source.identityColumns.length > 0
    ? source.identityColumns
    : [source?.idColumn];
}

/** The identity, and — when there is none — which of the named columns was empty. */
export function identityParts(sourceRecord, source) {
  const columns = identityColumnsOf(source);
  const parts = columns.map(column => String(
    sourceRecord?.[column] ?? source?.constants?.[column] ?? '',
  ).trim());
  const missing = columns.filter((_, index) => parts[index] === '');
  if (missing.length > 0) return { id: '', missing };
  return { id: parts.join(source?.identityJoin ?? ' · '), missing };
}

export function mappedIdentity(sourceRecord, source) {
  return identityParts(sourceRecord, source).id;
}

// What to do about a row that produced no identity, said in the direction the join runs.
//
// The join is an AND: every named column has to be filled, or the row has no identity at
// all. Every refusal here used to end "Widen `identityColumns`", which is the opposite
// instruction -- each column added can only remove rows from the set that qualifies. A
// measured run followed it literally, went from `23 of 33 row(s) have no 位置 + 物品名称 +
// 品牌` to `33 of 33 row(s) have no` a thirteen-column join, and paid two round trips of
// about two and a half minutes each to learn that the advice ran backwards. So the column
// that is actually empty is named, and the fix is stated as what it is: drop that column
// out of the identity, or replace the set with columns the file fills on every row.
export function identityShortfall(
  source, blankColumns = [], candidate = null, { identityRepeats = false, entity = '' } = {},
) {
  const empty = blankColumns.length > 0
    ? `${blankColumns.join(', ')} is empty on those rows`
    : 'one of those columns is empty on those rows';
  // The answer, not a pointer to where the answer can be looked up.
  //
  // This used to end "the profile's per-column `nonEmpty` count is what says which those
  // are" — true, and a lookup into a document the reader has already been told not to print
  // in full. `identityCandidates` computes it from the file that is open at this moment, so
  // the refusal names the columns this file actually fills on every row and, where one
  // exists, a set that is already distinct. Measured on a 24-file attachment: ten files
  // refused at once, every one of them for this reason, and the reader had to open ten
  // profiles to answer ten messages that each had the answer in hand.
  const answer = candidate?.identityColumns?.length > 0
    ? `This file fills ${candidate.alwaysFilled.join(', ')} on every row, and `
      + `\`"identityColumns": ${JSON.stringify(candidate.identityColumns)}\` is distinct across `
      + `all ${candidate.rows} of them. `
    : candidate?.alwaysFilled?.length > 0
      // No combination of this file's always-filled columns is distinct, and the remedy this
      // used to name — "the identity needs a `constants` key beside them" — **cannot work**.
      // A constant holds the same value on every row of the file, so joining it to a set that
      // already collides collides identically; it tells two *files* apart and never two rows
      // of one. Measured on a 24-file archive: the run was given that sentence for eight
      // files, wrote a constant for each, and one of them (`"constants": {"date": "雪糕采购
      // 记录"}`) overwrote the ledger's real 日期 column with a label. Then it gave up.
      //
      // What does work is saying the rows may repeat: `primaryFieldRepeats` on the entity,
      // which `planProblems` already honours — a purchase ledger genuinely has two rows of
      // the same item on the same day, and the identity's job there is to name the record,
      // not to be unique.
      ? `This file fills ${candidate.alwaysFilled.join(', ')} on every row, and no combination `
        + 'of them is distinct. A `constants` key does not fix that — it holds the same value '
        + 'on every row of this file, so it tells two files apart and never two rows of one. '
        + (identityRepeats
          ? `${entity || 'This entity'} already declares \`primaryFieldRepeats\`, so the identity `
            + 'does not have to be distinct: point `identityColumns` at whichever of those '
            + 'columns names the record best on a list. '
          : `Declare \`primaryFieldRepeats: true\` on ${entity || 'this entity'} in the payload `
            + '(a purchase ledger really does hold two rows of the same item on the same day), '
            + 'then point `identityColumns` at whichever of those columns names the record best. '
            + 'That declaration is a `redomain` after `scaffold`, which is why it is named here '
            + 'rather than after the import. ')
      : '';
  return `The join needs every column it names to be filled, and ${empty}. ${answer}Take that `
    + 'column out of `identityColumns`, or name columns this file fills on every row. '
    + '`identityColumns` may also name a '
    + '`constants` key, which is how two files feeding one entity are told apart when only '
    + 'the file name carries the difference. Do not add a synthetic unique column to the '
    + 'source: its value becomes the record\'s name on every list, card and dialog.';
}

/**
 * The identity this file can actually supply, read off the file itself.
 *
 * `alwaysFilled` is every column with a value on every row — the only columns a join may
 * name, because the join is an AND. `identityColumns` is the shortest of those that is
 * distinct across every row, or `[]` when no combination of them is: a greedy walk, widest
 * column first, capped at three, because a four-column identity is a value nobody can read
 * on a card and the honest answer past that point is a `constants` key.
 *
 * Never suggests a column the file leaves blank anywhere, which is the mistake the message
 * this feeds exists to correct.
 */
export function identityCandidates(headers, records, { limit = 3 } = {}) {
  const rows = records.length;
  if (rows === 0) return { rows, alwaysFilled: [], identityColumns: [] };
  const filled = header => records.every(record => String(record?.[header] ?? '').trim() !== '');
  const alwaysFilled = headers.filter(filled);
  const distinctOf = columns => new Set(
    records.map(record => columns.map(column => String(record?.[column] ?? '').trim()).join('\u0000')),
  ).size;
  // Widest first: a column with more distinct values gets the join to unique in fewer terms.
  const ranked = [...alwaysFilled].sort((left, right) => distinctOf([right]) - distinctOf([left]));
  const chosen = [];
  for (const column of ranked) {
    if (chosen.length >= limit) break;
    chosen.push(column);
    if (distinctOf(chosen) === rows) return { rows, alwaysFilled, identityColumns: chosen };
  }
  return { rows, alwaysFilled, identityColumns: [] };
}

// Which columns the mapping accounts for. A value of `null` is a column the author
// looked at and decided not to import; a column absent from `fieldMap` entirely is one
// nobody looked at, and that is what the unmapped-headers guard is for. Collapsing the
// two -- letting an omission mean "skip" -- is how a spreadsheet's real 单价 column
// ends up silently absent from a product whose every gate passed.
// The contract's value for a source value, when the mapping declares a translation.
// An unlisted value passes through: a `valueMap` is a set of corrections, not an
// allow-list, and silently blanking what it does not mention would lose real data.
export function mappedValue(source, field, value) {
  const table = source?.valueMap?.[field];
  if (!table || typeof table !== 'object') return value;
  return Object.hasOwn(table, value) ? table[value] : value;
}

function mappedColumns(source) {
  return Object.entries(source?.fieldMap ?? {})
    .filter(([, field]) => typeof field === 'string' && field.length > 0);
}

/**
 * One file's rows as records, plus the rows that carry no identity.
 *
 * Extracted so that the import and the *report about* the import read the file the same
 * way. They need opposite behaviour on a bad row — the import must refuse to write
 * anything from a mapping that does not hold, while the report has to get past that row
 * to find out what else is wrong — and the way that difference was expressed before was
 * that the report did not exist: a run learned about row 693, fixed it, and learned about
 * the missing lifecycle state on the next round trip. Eleven rounds on one attachment.
 *
 * So the difference lives at the call site (throw on `blank`, or collect it) and the
 * mapping itself has one implementation. A second copy of these twenty lines is a second
 * answer to "what does this column become", which is the question the whole file is about.
 */
export function mappedRecords(source, headers, rows, aliases = null) {
  const imported = mappedColumns(source);
  const relativePath = String(source?.path ?? '');
  const records = [];
  const blank = [];
  const blankColumns = new Set();
  const sourceRecords = rowsAsObjects(headers, rows, aliases);
  for (const [rowIndex, sourceRecord] of sourceRecords.entries()) {
    const { id, missing } = identityParts(sourceRecord, source);
    if (!id) {
      blank.push(rowIndex + 2);
      for (const column of missing) blankColumns.add(column);
      continue;
    }
    records.push({
      entity: source.entity,
      id,
      ...(source.ownerIdColumn && sourceRecord[source.ownerIdColumn]
        ? { ownerId: sourceRecord[source.ownerIdColumn] }
        : {}),
      data: {
        ...(source.constants && typeof source.constants === 'object' ? source.constants : {}),
        ...Object.fromEntries(imported.map(([column, field]) => [
          field,
          // A spreadsheet's vocabulary is not the contract's. A real acceptance column
          // holds 是/否 and the entity declares 已验收/待验收; without a translation the
          // only mappings that pass are the ones that throw the column away, and the
          // status every page filters on comes from a constant instead of the data.
          mappedValue(source, field, sourceRecord[column] ?? ''),
        ])),
      },
      source: { file: relativePath, row: rowIndex + 2 },
    });
  }
  // Carried out with the refusal rather than left for the caller to recompute: all three
  // callers of `identityShortfall` need it, this loop is already reading the rows, and the
  // one that did not have it printed a refusal telling the reader to go and look the answer
  // up in the profile.
  return {
    records,
    blank,
    blankColumns: [...blankColumns],
    identityCandidate: blank.length > 0 ? identityCandidates(headers, sourceRecords) : null,
  };
}

export async function materializeTabularImport({ inputRoot, appRoot, mapping }) {
  const resolvedInputRoot = path.resolve(inputRoot);
  const resolvedAppRoot = path.resolve(appRoot);
  const importRoot = path.join(resolvedAppRoot, 'industry/offline-data');
  const sourceCopyRoot = path.join(importRoot, 'source');
  const recordsPath = path.join(importRoot, 'records.ndjson');
  const normalized = requireMapping(mapping);
  const records = [];
  const sources = [];
  for (const source of normalized.sources) {
    const relativePath = String(source?.path ?? '');
    const absolutePath = path.resolve(resolvedInputRoot, relativePath);
    if (absolutePath !== resolvedInputRoot && !absolutePath.startsWith(`${resolvedInputRoot}${path.sep}`)) {
      throw new Error(`TABULAR_MAPPING_INVALID: source escapes input root: ${relativePath}`);
    }
    const hasIdentity = Boolean(source?.idColumn)
      || (Array.isArray(source?.identityColumns) && source.identityColumns.length > 0);
    if (!source.entity || !hasIdentity || !source.fieldMap || typeof source.fieldMap !== 'object') {
      throw new Error(`TABULAR_MAPPING_INVALID: incomplete source mapping: ${relativePath}`);
    }
    const bytes = await readFile(absolutePath);
    const { headers, rawHeaders, rows, aliases } = tableOf(bytes.toString('utf8'));
    const unmappedHeaders = headers
      .filter((header, index) => !columnIsMapped(source, header, String(rawHeaders[index] ?? '')));
    if (unmappedHeaders.length > 0) {
      throw new Error(
        `TABULAR_MAPPING_INVALID: ${relativePath} omits source columns: ${unmappedHeaders.join(', ')}. `
        + 'Map each to an entity field, or to null to record that it is deliberately not imported.',
      );
    }
    // Same mapping the dry report reads, opposite behaviour on a bad row: nothing may be
    // written from a mapping that does not hold, so the first one still throws, with the
    // message it has always thrown.
    const mapped = mappedRecords({ ...source, path: relativePath }, headers, rows, aliases);
    if (mapped.blank.length > 0) {
      throw new Error(`TABULAR_IMPORT_INVALID: ${relativePath} row ${mapped.blank[0]} lacks `
        + `${identityColumnsOf(source).join(' + ')}. `
        + identityShortfall(source, mapped.blankColumns, mapped.identityCandidate));
    }
    records.push(...mapped.records);
    const targetCopy = path.join(sourceCopyRoot, relativePath);
    await mkdir(path.dirname(targetCopy), { recursive: true });
    await cp(absolutePath, targetCopy);
    sources.push({ path: relativePath, entity: source.entity, rowCount: rows.length, sha256: digest(bytes) });
  }
  await mkdir(importRoot, { recursive: true });
  const recordBytes = Buffer.from(
    records.map(record => JSON.stringify(record)).join('\n') + (records.length ? '\n' : ''),
  );
  await writeFile(recordsPath, recordBytes);
  const receipt = {
    schemaVersion: 1,
    status: 'materialized',
    sourceRows: sources.reduce((sum, source) => sum + source.rowCount, 0),
    importedRows: records.length,
    recordAsset: 'industry/offline-data/records.ndjson',
    recordAssetSha256: digest(recordBytes),
    sources,
  };
  await mkdir(path.join(resolvedAppRoot, '.manus'), { recursive: true });
  await writeFile(
    path.join(resolvedAppRoot, '.manus/offline-data-import-receipt.json'),
    `${JSON.stringify(receipt, null, 2)}\n`,
  );
  return receipt;
}

async function readJsonIfExists(target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// `only` scopes the check to the files a mapping covers.
//
// An attachment holds files for parts of the business the app does not model -- a
// 24-file 归档.zip against a two-entity domain is the normal case, not the exception.
// Checked against the whole summary, such a run fails with `row counts differ:
// summary=39, source=35`, which reads as data loss and is not. Scoping it keeps the
// property that matters -- every row of every file the mapping *claims* is imported --
// and leaves "is this file claimed at all" to the caller, which is the only place that
// can tell a deliberate omission from a forgotten one.
export async function verifyTabularDataImport({ appRoot, only = null }) {
  const resolvedAppRoot = path.resolve(appRoot);
  const summary = await readJsonIfExists(path.join(resolvedAppRoot, '.manus/tabular-data-summary.json'));
  if (!summary) return { status: 'not-required', rows: 0 };
  return verifyImportReceipt(resolvedAppRoot, only ? scopedSummary(summary, only) : summary);
}

function scopedSummary(summary, only) {
  const scope = new Set(only);
  const files = (summary.files ?? []).filter(file => scope.has(file.path));
  return {
    ...summary,
    files,
    fileCount: files.length,
    totalRows: files.reduce((sum, file) => sum + file.rowCount, 0),
  };
}

async function verifyImportReceipt(resolvedAppRoot, summary) {
  const receipt = await readJsonIfExists(
    path.join(resolvedAppRoot, '.manus/offline-data-import-receipt.json'),
  );
  const problems = [];
  if (receipt?.status !== 'materialized') problems.push('materialized receipt is missing');
  if (receipt?.sourceRows !== summary.totalRows || receipt?.importedRows !== summary.totalRows) {
    problems.push(`row counts differ: summary=${summary.totalRows}, source=${receipt?.sourceRows}, imported=${receipt?.importedRows}`);
  }
  const receiptSources = new Map((receipt?.sources ?? []).map(source => [source.path, source]));
  for (const file of summary.files ?? []) {
    const source = receiptSources.get(file.path);
    if (!source || source.sha256 !== file.sha256 || source.rowCount !== file.rowCount) {
      problems.push(`source receipt differs: ${file.path}`);
    }
  }
  if (typeof receipt?.recordAsset !== 'string' || !receipt.recordAsset) {
    problems.push('complete record asset is missing from receipt');
  } else {
    try {
      const recordAssetPath = path.resolve(resolvedAppRoot, receipt.recordAsset);
      if (!recordAssetPath.startsWith(`${resolvedAppRoot}${path.sep}`)) {
        problems.push('record asset escapes app root');
      } else {
        const recordBytes = await readFile(recordAssetPath);
        const recordLines = recordBytes.toString('utf8').split('\n').filter(Boolean);
        if (digest(recordBytes) !== receipt.recordAssetSha256) {
          problems.push('complete record asset hash differs from receipt');
        }
        if (recordLines.length !== summary.totalRows) {
          problems.push(`complete record asset rows differ: expected=${summary.totalRows}, actual=${recordLines.length}`);
        }
        for (const [index, line] of recordLines.entries()) {
          try {
            JSON.parse(line);
          } catch {
            problems.push(`complete record asset contains invalid JSON at line ${index + 1}`);
            break;
          }
        }
      }
    } catch (error) {
      if (error?.code === 'ENOENT') problems.push('complete record asset file is missing');
      else throw error;
    }
  }
  if (problems.length > 0) {
    throw new Error(`TABULAR_IMPORT_RECEIPT_INVALID:\n${problems.join('\n')}`);
  }
  return { status: 'passed', rows: summary.totalRows, files: summary.fileCount ?? summary.files?.length ?? 0 };
}

async function main() {
  const [command, firstPath, secondPath, thirdPath] = process.argv.slice(2);
  if (command === 'summarize' && firstPath && secondPath && !thirdPath) {
    const result = await summarizeTabularInput({ inputRoot: firstPath });
    await mkdir(path.dirname(path.resolve(secondPath)), { recursive: true });
    await writeFile(path.resolve(secondPath), `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ status: 'summarized', output: path.resolve(secondPath), files: result.fileCount, rows: result.totalRows })}\n`);
    return;
  }
  if (command === 'materialize' && firstPath && secondPath && thirdPath) {
    const mapping = JSON.parse(await readFile(path.resolve(secondPath), 'utf8'));
    const result = await materializeTabularImport({ inputRoot: firstPath, mapping, appRoot: thirdPath });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  throw new Error('Usage: tabular-data-pipeline.mjs summarize <input-root> <summary.json> | materialize <input-root> <mapping.json> <app-root>');
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await main();
