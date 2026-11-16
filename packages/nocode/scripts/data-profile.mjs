// What `forge data`'s profile says, minus the part that is paid for and not read.
//
// Its own file for the reason `nav-fit.ts` and `approval-policy.ts` are: these are two
// decisions about an output, they are wrong in ways only a test catches, and `nocode.mjs`
// opens a child process on the first line of the branch that uses them.
//
// The measurement behind both. A run handed a 24-file archive profiled it three times. Each
// profile was ~16k tokens of `files[]` — every column name plus three sample rows per file —
// and each was truncated by the harness before the end. The run then dumped the same
// document to /tmp and parsed it with python to answer the question it had asked the profile
// for, which is the shape this file makes the default: the whole document on disk, the index
// on stdout.

/**
 * The profile with `files[]` reduced to an index, plus where the whole document went.
 *
 * `null` when there is nothing to compact — a result that is not a profile (an `--apply`
 * receipt, a refusal, anything forge changes later). The caller forwards those verbatim,
 * because a convenience must never be the reason a result is lost.
 */
// The two statuses `ingestRequest` answers with. A profile is recognised by what it says it
// is, never by a key it happens to carry: `files` was the whole test, and forge's own
// refusals are free to use that word too. One of them did — `data --apply` reporting the
// files a mapping accounts for — and this compacted the refusal as if it were a profile:
// every finding became `{}` in the reader's copy, and the caller below then wrote the
// compacted refusal over `forge/data-profile.json`, which is the document the mapping is
// written from. The run's next turn read a profile with no columns in it.
//
// Failing open is unchanged and is what makes this safe: anything not answering to these
// two statuses is `null`, and `nocode.mjs` forwards forge's stdout exactly as written.
const PROFILE_STATUS = new Set(['mapping-required', 'no-tabular-input']);

export function compactProfile(profile, { profilePath = 'forge/data-profile.json' } = {}) {
  if (!profile || typeof profile !== 'object' || !Array.isArray(profile.files)) return null;
  if (!PROFILE_STATUS.has(profile.status)) return null;
  return {
    ...profile,
    files: profile.files.map(file => ({
      path: file?.path,
      rows: file?.rows,
      // The count, not the names. The names are what a `fieldMap` is written from and they
      // are in the file on disk — one read of one file, rather than every column of every
      // file in every turn after this one.
      //
      // `columnDigests` is the key forge's `fileDigest` actually writes; it was renamed
      // there so that a payload author would stop copying the whole digest string in as a
      // column *label*, and this side kept reading `columns`. So the count was `undefined`
      // on every profile this ever compacted — the one number that says how much is waiting
      // in the file, missing, in the document whose whole job is to say that. `columns` is
      // still read for the summary-shaped input, which does carry it.
      columns: (Array.isArray(file?.columnDigests) ? file.columnDigests : file?.columns)?.length,
      // Kept inline: this is the answer to `identityColumns`, it is one short array per
      // file, and getting it wrong is the refusal that cost the measured run its first
      // three mapping rounds.
      uniqueColumns: file?.uniqueColumns,
    })),
    profilePath,
    readColumns: `Every column name and sample row is in \`${profilePath}\`, whole. Read one `
      + 'file out of it when writing that file\'s `fieldMap` — printing all of them here is '
      + '~16k tokens, is truncated by the harness, and is paid again by every turn after. '
      // 说出键名。不说的时候,读它的那一步得先猜:一次真实的运行用 python 打开这份文档、
      // 按 `headers` 取列名、拿到 KeyError 就停了 —— 而那正是键名。
      + 'Each file there carries `headers[]` (the names alone) beside `columnDigests[]` '
      + '(each name with its type and fill).',
  };
}

/**
 * The note for the one `--apply` refusal that is an ordering mistake rather than a mapping
 * one, or `null` for every other outcome.
 *
 * `--apply` re-reads each source file and compares it to the checksum the profile recorded.
 * The obvious working order — profile, see which rows are malformed, fix them, apply —
 * invalidates that checksum, and forge's message ("source receipt differs: beverages.csv"
 * ×5) names the symptom rather than the fix. The measured run met it, spent a round
 * discovering that re-zipping to /tmp and re-profiling was the answer, and never learned
 * that cleaning before the first profile avoids it entirely.
 */
export function receiptStaleNote(profile) {
  const detail = typeof profile?.detail === 'string' ? profile.detail : '';
  if (!detail.includes('RECEIPT_INVALID')) return null;
  return 'The files under `industry/offline-data/input` no longer match the profile taken of '
    + 'them, which means they were edited after profiling. Re-profile and apply again — '
    + '`nocode data <root> <the same zip, or that input dir>` then `nocode data <root> '
    + '--apply`. Clean the source files before the first profile and this does not happen.';
}
/**
 * The list columns the imported rows fill, put back on the surfaces a prediction took them
 * off of. The recomputed projection, or `null` when nothing moved.
 *
 * `scaffold` narrows every list to the columns the *seed generator* can fill
 * (`unfillable-fields.mjs`), and forge's `openShell` bakes that narrowing into
 * `client/src/contract.ts` before a single record exists. The prediction is sound about
 * generated records — measured 0 wrongly dropped over 781 fields — and blind to imported
 * ones: the generator answers for the field shapes its vocabulary knows, and an
 * attachment's columns are whatever the spreadsheet called them.
 *
 * Measured on a 24-file 档案 archive imported into `c1…c38` fields. One entity's columns
 * were 序号 / 购买日期 / 月份 / 名称 / 数量 / 价格; the prediction kept `[序号, 月份]` and
 * dropped the other four, every one of which carries a value on all 987 imported rows. The
 * delivered console drew a purchase ledger with no item name and no price, an asset roster
 * with no equipment, a price list with no price, and an inventory with nothing but the
 * device type — nine pages the person who asked for it reported as 「显示不全」 in a row.
 *
 * **Every static gate passed.** `projection-reach` compares the projection against the
 * contract, and they agreed with each other because the same prediction wrote both; neither
 * had read the records. That is the shape this closes, and `verify`'s own reading of the
 * other direction (`fixtures` gate) is the guard that keeps it closed.
 *
 * `fixtures --apply` already answers this from the plan on disk (`narrowEmptyColumns` →
 * `restored`). The attachment path never reaches it: `data --apply` writes the plan itself,
 * a later `fixtures --apply` over a settled product answers `not-required` before it looks
 * at any column, and SKILL.md's flow goes from `data --apply` to `verify`. So the same
 * function is asked here, by the command that just wrote the records — same file, same
 * guardrails: an authored entry still outranks it, a surface is never emptied, and only a
 * column the View already declared can come back.
 *
 * Never fatal. The rows are on disk whatever this answers; a resync that throws leaves
 * exactly the behaviour before it existed, which is the narrowing as predicted.
 */
export async function resyncImportedColumns(root) {
  try {
    const { narrowEmptyColumns } = await import('./fixtures.mjs');
    const { resolveAppRoot } = await import('./lib/app-root.mjs');
    return await narrowEmptyColumns(resolveAppRoot(root));
  } catch {
    return null;
  }
}

/**
 * One line naming what came back, or `null` when the resync changed nothing a reader sees.
 *
 * Only the restore is announced. A narrowing on this path is the ordinary case — an
 * attachment whose column is empty on every row — and it is already in the result under
 * `surfaceProjection.narrowed`; a column *reappearing* is a change to a delivered page and
 * is the half a run has to know about without opening the JSON.
 */
export function restoredColumnNote(projection) {
  const restored = projection?.restored ?? [];
  const columns = restored.reduce((sum, entry) => sum + (entry?.restored?.length ?? 0), 0);
  if (columns === 0) return null;
  return `${columns} column(s) the imported rows fill were predicted empty before the import `
    + `— back on ${restored.length} list surface(s)`;
}

/**
 * The source files the previous profile held and this one does not, or `null` when this
 * profile covers everything the last one did.
 *
 * A profile *replaces* the one before it, and nothing downstream ever asks about a file
 * that is not in the current one: `--apply` demands a `sources` entry or a `skip` for each
 * file **this** profile lists, `fixtures` plans the entities no source maps, and every gate
 * agrees with the narrower archive because the same profile wrote them all. So re-profiling
 * a hand-picked subdirectory is a way to take ledgers out of a product with nothing saying
 * so — and it is the move the documented working order invites, because cleaning a
 * spreadsheet's summary rows out invalidates the receipt and the obvious fix is to profile
 * a directory holding only the files being cleaned.
 *
 * Measured on the 24-file 行政费用 archive: `brief` profiled 24 files / 2,643 rows, the run
 * met `FIXTURE_PLAN_INVALID` on two blank rows, copied five files into a `clean-data/`
 * directory and profiled that. 19 files and ~2,490 rows left the product between one
 * command and the next; the delivered console held one entity per surviving file (10
 * entities, 13 views) where an earlier run over the same archive shipped an entity per
 * ledger and 35 destinations. Nothing in that run's output mentioned the other nineteen.
 *
 * Report, never refuse: cleaning the source files *is* the sanctioned order, and a run that
 * genuinely does not model a ledger is entitled to leave it out. What it is not entitled to
 * is doing it silently.
 */
export function narrowedProfileNote(previous, next) {
  const listed = value => (Array.isArray(value?.files) ? value.files : [])
    .filter(file => typeof file?.path === 'string' && file.path.trim() !== '');
  const name = file => file.path.split('/').pop();
  const before = listed(previous);
  const after = listed(next);
  // An empty new profile is not a narrowing, it is a profile that found nothing — forge
  // says that itself (`no-tabular-input`), and reporting 24 dropped files over it would
  // bury the sentence that explains why.
  if (before.length === 0 || after.length === 0) return null;
  const kept = new Set(after.map(name));
  const dropped = before.filter(file => !kept.has(name(file)));
  if (dropped.length === 0) return null;
  const rows = dropped.reduce((sum, file) => sum + (Number(file?.rows) || 0), 0);
  return {
    dropped: dropped.map(file => ({ path: file.path, rows: Number(file?.rows) || 0 })),
    droppedFiles: dropped.length,
    droppedRows: rows,
    detail: `${dropped.length} file(s) the previous profile held are not in this one, and `
      + `${rows} row(s) with them. This profile replaces that one: from here \`--apply\` `
      + 'accounts for the files listed above and nothing asks about the rest again, so those '
      + 'rows do not reach the product and no gate reports their absence.',
    decide: 'If they are this product\'s data, profile the whole set and account for each file '
      + 'in the mapping — a `sources` entry, or its name in `skip`, which is the record that '
      + 'this product does not model it. A file that is its own ledger is its own entity: '
      + 'dropping it here is dropping the page it would have had.',
  };
}

// 有值、却被 `fieldMap` 映射成 `null` 的列 —— 也就是「档案里有、产品里没有」的那一批。
//
// 映射规则强制每一列都要交代,所以丢一列从来不是疏忽,是一个决定;问题在于这个决定**做完就
// 无声无息了**:`--apply` 报的是入库了多少行,不是放弃了哪几列。实测一次交付之后,用户自己
// 发现的第一件事是「我原来有购买链接的,现在没了」—— 那一列在源文件里 filled 于大半行,在
// 映射里是一个 `null`,而从映射写完到交付,没有任何一处再提过它。
//
// 所以这里只报、不拦:`emptyColumns`(一行都没有值的)本来就该映射成 `null`,文档也是这么教的,
// 它们不在这份名单里;留下的是「这一列在档案里有 X/Y 行有值,而产品里查不到它」这一句话,
// 按有值的行数从多到少排。要么把它接到一个声明过的字段上(payload 里没有这个字段的话,那是
// 一次 `redomain` 的代价,现在知道比交付后知道便宜),要么保留这个 null 并在交付说明里说一句。
function columnFill(digest) {
  const tokens = String(digest ?? '').split(' ');
  const at = tokens.findIndex(token => /^\d+u$/u.test(token));
  if (at < 2) return null;
  const fill = /^(\d+)\/(\d+)$/u.exec(tokens[at - 1]);
  if (!fill) return null;
  return {
    column: tokens.slice(0, at - 2).join(' '),
    type: tokens[at - 2],
    nonEmpty: Number(fill[1]),
    rows: Number(fill[2]),
  };
}

export function droppedColumnNote(mapping, profile, { limit = 12 } = {}) {
  const files = new Map((profile?.files ?? []).map(file => [file?.path, file]));
  const dropped = [];
  for (const source of mapping?.sources ?? []) {
    const file = files.get(source?.path);
    if (!file) continue;
    const fills = new Map((file.columnDigests ?? [])
      .map(columnFill).filter(Boolean).map(row => [row.column, row]));
    for (const [column, field] of Object.entries(source?.fieldMap ?? {})) {
      if (field !== null) continue;
      const fill = fills.get(column);
      // 一行都没有值的列本来就该是 null —— 那是文档教的做法,不是一次损失。
      if (!fill || fill.nonEmpty === 0) continue;
      dropped.push({ file: source.path, column, type: fill.type, filled: `${fill.nonEmpty}/${fill.rows}` });
    }
  }
  if (dropped.length === 0) return null;
  dropped.sort((left, right) => Number(right.filled.split('/')[0]) - Number(left.filled.split('/')[0]));
  return {
    count: dropped.length,
    columns: dropped.slice(0, limit),
    ...(dropped.length > limit ? { omitted: dropped.length - limit } : {}),
    detail: `${dropped.length} source column(s) carry values on at least one row and were mapped to `
      + '`null`, so they are in the archive and nowhere in the product: '
      + dropped.slice(0, limit).map(row => `${row.file}.${row.column} (${row.filled})`).join(', ')
      + (dropped.length > limit ? `, +${dropped.length - limit} more` : '')
      + '. Columns that are empty on every row are not listed — those are what `null` is for.',
    decide: 'Each one is a decision this run already made, said out loud once so it can be checked: '
      + 'map it to a declared field if the product should hold it (a field the payload has not '
      + 'declared costs a `redomain`, which is cheaper now than after the hand-over), or keep the '
      + '`null` and say the column is not carried when handing the product over. A reader who opens '
      + 'the product looking for one of these finds it missing and has no way to tell a decision '
      + 'from a defect.',
  };
}
